import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AppConfig } from '../../src/shared/config.ts';
import { parseWindows } from '../../src/shared/delivery-windows.ts';
import type { EscalationConfig } from '../../src/escalation/escalation-config.ts';
import type { EscalationState } from '../../src/escalation/escalation-state.ts';
import type { JiraFetchResult, JiraTicket, SlaCycle } from '../../src/shared/jira.ts';
import { TeamsDeliveryError, type DirectMessage } from '../../src/shared/teams-bot.ts';
import { runJiraTeamsReminder } from '../../src/workflows/jira-teams-reminder.ts';
import type { MessageDeliveryRecord } from '../../src/reminder/message-history.ts';

const NOW = new Date('2026-08-03T03:00:00.000Z');

test('history stores exact accepted channel and bot bodies with the intended recipient and requests', async () => {
	const result = await run({ config: config({ bot: true }) });
	assert.equal(result.historyWrites, 1);
	assert.equal(result.history.length, 2);
	const channel = result.history.find(record => record.transport === 'channel')!;
	const bot = result.history.find(record => record.transport === 'bot')!;
	assert.equal(channel.status, 'delivered');
	assert.equal(channel.recipientObjectId, null);
	assert.equal(channel.recipientName, null);
	assert.equal(bot.messageText, result.sent[0]?.text);
	assert.equal(bot.recipientObjectId, DEV);
	assert.equal(bot.recipientName, 'Synthetic Developer');
	assert.equal(bot.kind, 'first-response');
	assert.equal(bot.level, 1);
	assert.deepEqual(channel.ticketKeys, ['SYNTHETIC-1']);
	assert.deepEqual(bot.ticketKeys, ['SYNTHETIC-1']);
	assert.equal(channel.runId, bot.runId);
	assert.ok(bot.attemptedAt instanceof Date);
	assert.equal(bot.chunkIndex, 0);
	assert.equal(bot.chunkCount, 1);
	assert.equal(bot.failureReason, null);
	assert.doesNotMatch(JSON.stringify({ logs: result.logs, attributes: result.attributes, output: result.output }), /Synthetic summary|Synthetic Developer|11111111-1111-4111-8111-111111111111/);
});

test('a later failed channel chunk preserves accepted chunks and does not claim unattempted chunks', async () => {
	const history: MessageDeliveryRecord[] = [];
	await assert.rejects(run({
		buildMessages: () => ['accepted body', 'failed body', 'never attempted body'],
		post: async text => { if (text === 'failed body') throw new Error('private provider error'); },
		captureMessages: async records => { history.push(...records); },
	}), /private provider error/);
	assert.deepEqual(history.map(record => [record.messageText, record.status, record.chunkIndex, record.chunkCount, record.failureReason]), [
		['accepted body', 'delivered', 0, 3, null],
		['failed body', 'failed', 1, 3, 'channel-error'],
	]);
});

test('a failed bot send stores the exact attempt and a fixed reason even when all recipients fail', async () => {
	const history: MessageDeliveryRecord[] = [];
	await assert.rejects(run({
		config: config({ bot: true, webhook: false }),
		failSend: () => new TeamsDeliveryError('writes-blocked', 'private provider details'),
		captureMessages: async records => { history.push(...records); },
	}), /All 1 direct-message recipient/);
	assert.equal(history.length, 1);
	assert.equal(history[0]?.status, 'failed');
	assert.equal(history[0]?.failureReason, 'writes-blocked');
	assert.equal(history[0]?.recipientObjectId, DEV);
	assert.match(history[0]?.messageText ?? '', /Synthetic summary/);
	assert.doesNotMatch(JSON.stringify(history), /private provider details/);
});

test('history survives an escalation-state write failure after a successful send', async () => {
	const history: MessageDeliveryRecord[] = [];
	await assert.rejects(run({
		config: config({ bot: true, webhook: false }),
		stateWriteError: new Error('state unavailable'),
		captureMessages: async records => { history.push(...records); },
	}), /state unavailable/);
	assert.equal(history.length, 1);
	assert.equal(history[0]?.status, 'delivered');
});

test('database history failures preserve delivery and expose no message or connection details', async () => {
	const baseline = await run({ config: config({ bot: true }) });
	const failed = await run({
		config: config({ bot: true }),
		captureMessages: async () => { throw new Error('PRIVATE database password and message'); },
	});
	assert.deepEqual(failed.output, baseline.output);
	assert.deepEqual(failed.sent, baseline.sent);
	assert.match(failed.logs.join('\n'), /Message history persistence failed; reminders unaffected/);
	assert.doesNotMatch(JSON.stringify({logs:failed.logs,attributes:failed.attributes}), /PRIVATE|password|Synthetic summary|Synthetic Developer/);
});

test('dry-run, seed-only, empty, outside-window and withheld recipients never write message history', async () => {
	for (const options of [
		{ config: config({ bot: true, dryRun: true }) },
		{ config: config({ bot: true, seedOnly: true }), post: async () => { assert.fail('seed-only must not post to the channel'); } },
		{ config: config({ bot: true }), tickets: [] },
		{ config: config({ bot: true }), now: new Date('2026-09-08T19:00:00Z') },
		{ config: config({ bot: true, webhook: false, allowlist: ['lead'] }) },
	]) {
		const result = await run(options);
		assert.equal(result.historyWrites, 0);
		assert.deepEqual(result.history, []);
	}
});

test('a partially delivered bot message preserves per-chunk status and actual ticket associations', async () => {
	const settings = config({ bot: true, webhook: false });
	settings.reminder.maxMessageChars = 1000;
	const tickets = Array.from({length:12}, (_,index) => ticket({
		key: `SYNTHETIC-${index+1}`, url:`https://jira.invalid/browse/SYNTHETIC-${index+1}`,
		summary: 'Synthetic long summary '.repeat(20),
	}));
	let attempts = 0;
	const result = await run({
		config: settings, tickets,
		failSend: () => ++attempts === 2 ? new TeamsDeliveryError('writes-blocked', 'synthetic') : null,
	});
	assert.equal(result.history.length, 2);
	assert.deepEqual(result.history.map(record=>record.status), ['delivered','failed']);
	assert.equal(result.history[0]?.messageText, result.sent[0]?.text);
	assert.ok(result.history[0]!.chunkCount > 2);
	for (const record of result.history) {
		assert.ok(record.ticketKeys.length > 0);
		assert.ok(record.ticketKeys.length < tickets.length);
		for (const key of record.ticketKeys) assert.ok(record.messageText.includes(`](https://jira.invalid/browse/${key})`));
	}
	assert.equal(result.history[1]?.failureReason, 'writes-blocked');
});

test('every scanned ticket is offered to snapshot capture at the run instant', async () => {
	const captured: { keys: string[]; at: Date }[] = [];
	await run({
		tickets: [ticket(), ticket({ key: 'SYNTHETIC-2' })],
		capture: async (tickets, at) => {
			captured.push({ keys: tickets.map((value) => value.key), at });
		},
	});
	assert.deepEqual(captured, [{ keys: ['SYNTHETIC-1', 'SYNTHETIC-2'], at: NOW }]);
});

test('a failing snapshot capture changes nothing about the reminder run', async () => {
	const baseline = await run({ config: config({ bot: true }) });
	const failed = await run({
		config: config({ bot: true }),
		capture: async () => {
			throw new Error('row SYNTHETIC-1 Synthetic summary');
		},
	});
	assert.deepEqual(failed.output, baseline.output);
	assert.deepEqual(failed.sent, baseline.sent);
	const logs = failed.logs.join('\n');
	assert.match(logs, /Snapshot capture failed; reminders unaffected/);
	assert.doesNotMatch(logs, /Synthetic summary/);
});

test('a run GitHub delayed into the night delivers nothing', async () => {
	// The schedule cannot be trusted to be punctual — past runs were 45 to 489
	// minutes late — so the run happening is not the same as the run delivering.
	const posts: string[] = [];
	const result = await run({
		config: config({ bot: true }),
		now: new Date('2026-09-08T19:00:00Z'), // 03:00 Wednesday in Ulaanbaatar
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.deepEqual(posts, []);
	assert.deepEqual(result.sent, []);
	assert.equal(result.output.notified, false);
	assert.match(result.logs.join('\n'), /Local time 03:00: outside window, sending nothing/);
});

test('a dry run still reports outside working hours', async () => {
	// Otherwise npm run trace and a manual check only work between 09:00 and 18:00.
	const result = await run({
		config: config({ bot: true, dryRun: true }),
		now: new Date('2026-09-08T19:00:00Z'),
	});
	assert.ok(result.output.scanned > 0);
	assert.deepEqual(result.sent, []);
});

test('does not post to Teams when no ticket is due', async () => {
	const posts: string[] = [];
	const result = await run({
		tickets: [ticket({ firstResponseSla: { ...ticket().firstResponseSla!, breached: false } })],
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.deepEqual(posts, []);
	assert.deepEqual(result.output, {
		scanned: 1,
		ticketCount: 0,
		messageCount: 0,
		notified: false,
		developerCount: 0,
		directMessageCount: 0,
		escalationCount: 0,
	});
});

test('an empty production queue warns and succeeds without channel or bot delivery', async () => {
	const result = await run({
		tickets: [],
		config: config({ dryRun: false, bot: true }),
		post: async () => { assert.fail('empty queue must not post'); },
	});
	assert.equal(result.output.scanned, 0);
	assert.equal(result.output.notified, false);
	assert.equal(result.output.directMessageCount, 0);
	assert.deepEqual(result.sent, []);
	assert.ok(result.logs.some((line) => line.includes('Jira search returned 0 issues')));
});

test('dry-run skips Teams and exposes aggregate-only logs, model input, and output', async () => {
	const privateTicket = ticket({
		key: 'PRIVATE-42',
		summary: 'Private customer summary',
		status: 'Private status',
		assignee: 'Private Developer',
		url: 'https://jira.invalid/browse/PRIVATE-42',
	});
	const posts: string[] = [];
	let modelInput = '';
	const result = await run({
		tickets: [privateTicket],
		config: config({ dryRun: true, useLlmIntro: true }),
		generateIntro: async (input) => {
			modelInput = input;
			return 'Aggregate intro';
		},
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.deepEqual(posts, []);
	assert.deepEqual(result.output, {
		scanned: 1,
		ticketCount: 1,
		messageCount: 1,
		notified: false,
		developerCount: 1,
		directMessageCount: 0,
		escalationCount: 0,
	});
	assert.deepEqual(JSON.parse(modelInput), {
		ticketCount: 1,
		developerCount: 1,
		priorities: { High: 1 },
	});
	const observableText = JSON.stringify({
		logs: result.logs,
		attributes: result.attributes,
		output: result.output,
		modelInput,
	});
	for (const privateValue of [
		privateTicket.key,
		privateTicket.summary,
		privateTicket.status,
		privateTicket.assignee,
		privateTicket.url,
	]) {
		assert.doesNotMatch(observableText, new RegExp(privateValue.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
	}
});

test('posts message chunks in order', async () => {
	const posts: string[] = [];
	await run({
		buildMessages: () => ['chunk one', 'chunk two', 'chunk three'],
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.deepEqual(posts, ['chunk one', 'chunk two', 'chunk three']);
});

test('surfaces a Teams delivery failure', async () => {
	await assert.rejects(
		run({
			post: async () => {
				throw new Error('synthetic Teams failure');
			},
		}),
		/synthetic Teams failure/,
	);
});

test('falls back to deterministic copy and delivers when Gemini fails', async () => {
	const posts: string[] = [];
	const result = await run({
		config: config({ useLlmIntro: true }),
		generateIntro: async () => {
			throw new Error('PRIVATE-42');
		},
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.equal(posts.length, 1);
	assert.match(posts[0] ?? '', /SLA хугацаа хэтэрсэн/);
	assert.match(result.logs.join('\n'), /fell back to the deterministic opener: error/);
	assert.ok(result.attributes.some((entry) => entry.errorName === 'Error'));
	assert.doesNotMatch(JSON.stringify({ logs: result.logs, attributes: result.attributes }), /PRIVATE-42/);
});

test('escapes a model intro exactly once', async () => {
	const posts: string[] = [];
	await run({
		config: config({ useLlmIntro: true }),
		generateIntro: async () => 'Сануулга *чухал* [одоо]',
		post: async (message) => {
			posts.push(message);
		},
	});

	const message = posts[0] ?? '';
	assert.match(message, /Сануулга \\\*чухал\\\* \\\[одоо\\\]/);
	assert.doesNotMatch(message, /\\\\/);
});

test('still delivers when the intro times out', async () => {
	const posts: string[] = [];
	const result = await run({
		config: config({ useLlmIntro: true, timeoutMs: 10 }),
		generateIntro: (_input, signal) => new Promise((_resolve, reject) => {
			signal.addEventListener('abort', () => reject(signal.reason), { once: true });
		}),
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.equal(posts.length, 1);
	assert.match(posts[0] ?? '', /SLA хугацаа хэтэрсэн/);
	assert.match(result.logs.join('\n'), /fell back to the deterministic opener: timeout/);
	assert.ok(result.attributes.some((entry) => entry.errorName === 'TimeoutError'));
});

test('direct-messages the assignee alongside the channel post', async () => {
	const posts: string[] = [];
	const result = await run({
		config: config({ bot: true }),
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.equal(posts.length, 1);
	assert.deepEqual(result.sent.map((message) => message.entraObjectId), [DEV]);
	assert.match(result.sent[0]?.text ?? '', /Сайн байна уу, Synthetic Developer\./);
	assert.equal(result.output.directMessageCount, 1);
	assert.equal(result.output.notified, true);
});

test('delivers direct messages with no channel webhook configured', async () => {
	const posts: string[] = [];
	const result = await run({
		config: config({ bot: true, webhook: false }),
		post: async (message) => {
			posts.push(message);
		},
	});

	assert.deepEqual(posts, []);
	assert.equal(result.output.messageCount, 0);
	assert.equal(result.output.directMessageCount, 1);
	assert.equal(result.output.notified, true);
});

test('dry-run sends no direct message and logs counts only', async () => {
	const result = await run({
		config: config({ bot: true, dryRun: true }),
		tickets: [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 10_000 }) })],
	});

	assert.deepEqual(result.sent, []);
	assert.equal(result.saved, null);
	assert.ok(result.output.directMessageCount > 0);
	assert.equal(result.output.notified, false);
	const observable = JSON.stringify({ logs: result.logs, attributes: result.attributes, output: result.output });
	for (const secret of ['SYNTHETIC-1', 'Synthetic Developer', 'Synthetic summary', DEV, LEAD]) {
		assert.ok(!observable.includes(secret), `dry-run output must not contain ${secret}`);
	}
});

test('escalates a crossed level once and records it', async () => {
	// The synthetic ticket is High priority: L2 falls due at 8 working hours.
	const tickets = [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 8 * 60 }) })];
	const first = await run({ config: config({ bot: true }), tickets });

	assert.equal(first.output.escalationCount, 1);
	assert.deepEqual(first.saved, { 'SYNTHETIC-1': 2 });
	assert.ok(first.sent.some((message) => message.entraObjectId === LEAD));
	assert.match(
		first.sent.find((message) => message.entraObjectId === LEAD)?.text ?? '',
		/2-р түвшний сануулга/,
	);

	const second = await run({ config: config({ bot: true }), tickets, state: first.saved ?? {} });
	assert.equal(second.output.escalationCount, 0);
	assert.deepEqual(second.sent.map((message) => message.entraObjectId), [DEV]);
});

test('a failed leg leaves the level unrecorded so the missed contact is reached next run', async () => {
	// High priority, 8 working hours: L2 is due, and L2 is the lead. If the
	// lead's message fails, nothing may be recorded — recording from a sibling
	// leg marked the level notified for someone who never received it.
	const tickets = [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 8 * 60 }) })];
	const savedOut: { value: EscalationState | null } = { value: null };
	const result = await run({
		config: config({ bot: true }),
		tickets,
		savedOut,
		failSend: (message) =>
			message.entraObjectId === LEAD ? new TeamsDeliveryError('other', 'refused') : null,
	});
	// The developer is still reminded: one person's failure costs nobody else
	// their reminder, so the run does not fail.
	assert.ok(result.sent.some((message) => message.entraObjectId === DEV));
	assert.match(result.logs.join('\n'), /1 recipient\(s\) failed/);
	// The state was still written — that is deliberate, so partial progress
	// survives — but this level is absent from it.
	assert.deepEqual(savedOut.value, {}, 'a failed leg must leave the level unrecorded');
});

test('records the level when every leg delivered', async () => {
	const tickets = [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 8 * 60 }) })];
	const result = await run({ config: config({ bot: true }), tickets });
	assert.deepEqual(result.saved, { 'SYNTHETIC-1': 2 });
});

test('a partially failing recipient is counted and never named', async () => {
	const result = await run({
		config: config({ bot: true }),
		tickets: [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 8 * 60 }) })],
		failSend: (message) =>
			message.entraObjectId === LEAD
				? new TeamsDeliveryError('not-installed', 'bot is not installed')
				: null,
	});
	assert.equal(result.output.directMessageCount, 1);
	assert.match(result.logs.join('\n'), /1 recipient\(s\) failed/);
	const observable = JSON.stringify({ logs: result.logs, attributes: result.attributes });
	for (const secret of [LEAD, 'bot is not installed']) {
		assert.ok(!observable.includes(secret), `a failure must not name its recipient: ${secret}`);
	}
});

test('fails the run when every recipient fails, which a configuration problem causes', async () => {
	await assert.rejects(
		run({
			config: config({ bot: true }),
			failSend: () => new TeamsDeliveryError('not-in-catalog', 'app is not in the catalog'),
		}),
		/All \d+ direct-message recipient\(s\) failed \(not-in-catalog:\d+\)/,
	);
});

test('fails visibly when no ticket carries a vendor participant', async () => {
	// First-response reminders route through participants alone, so a renamed
	// custom field would otherwise report "Delivered 0 direct message(s)" and
	// exit 0 — the same silence the SLA-metric guard exists to prevent.
	await assert.rejects(
		run({ config: config({ bot: true }), tickets: [ticket({ participants: [] })] }),
		/No Jira ticket carries a vendor participant in field "customfield_10065"/,
	);
});

test('fails visibly when no ticket carries the escalation clock', async () => {
	await assert.rejects(
		run({ config: config({ bot: true }), tickets: [ticket({ resolutionSla: null })] }),
		/drives the escalation clock but was not found on any of 1 Jira tickets/,
	);
});

test('the staged rollout gate keeps escalation out of everyone else\'s chat', async () => {
	const result = await run({
		config: config({ bot: true, allowlist: [DEV] }),
		// High priority: L2 falls due at 8 working hours, and L2 is the lead.
		tickets: [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 8 * 60 }) })],
	});

	assert.deepEqual(result.sent.map((message) => message.entraObjectId), [DEV]);
	assert.deepEqual(result.saved, {});
	assert.match(result.logs.join('\n'), /Staged rollout withheld 1 recipient/);
});

test('seeds escalation state without notifying anyone', async () => {
	const result = await run({
		config: config({ bot: true, seedOnly: true }),
		// High priority: L4 falls due at 25 working hours.
		tickets: [ticket({ resolutionSla: resolutionCycle({ elapsedMinutes: 25 * 60 }) })],
	});

	assert.deepEqual(result.sent, []);
	// The highest mark behind the request, not the next rung: seeding exists to
	// suppress the backlog, and recording L2 here would deliver L3, L4 and L5
	// one run at a time instead.
	assert.deepEqual(result.saved, { 'SYNTHETIC-1': 4 });
	assert.equal(result.output.escalationCount, 1);
	assert.equal(result.output.directMessageCount, 0);
});

test('refuses to seed state during a dry run', async () => {
	await assert.rejects(
		run({ config: config({ bot: true, seedOnly: true, dryRun: true }) }),
		/cannot run with REMINDER_DRY_RUN/,
	);
});

interface RunOptions {
	tickets?: JiraTicket[];
	config?: AppConfig;
	now?: Date;
	generateIntro?: (input: string, signal: AbortSignal) => Promise<string>;
	buildMessages?: () => string[];
	post?: (message: string) => Promise<void>;
	escalationConfig?: EscalationConfig;
	state?: EscalationState;
	failSend?: (message: DirectMessage) => Error | null;
	/** Receives the persisted state even when the run throws. */
	savedOut?: { value: EscalationState | null };
	capture?: (tickets: JiraTicket[], capturedAt: Date) => Promise<unknown>;
	captureMessages?: (records: MessageDeliveryRecord[]) => Promise<unknown>;
	stateWriteError?: Error;
}

async function run(options: RunOptions = {}) {
	const logs: string[] = [];
	const attributes: Record<string, unknown>[] = [];
	const sent: DirectMessage[] = [];
	const history: MessageDeliveryRecord[] = [];
	let historyWrites = 0;
	let saved: EscalationState | null = null;
	const tickets = options.tickets ?? [ticket()];
	const output = await runJiraTeamsReminder({
		config: options.config ?? config(),
		now: options.now ?? NOW,
		generateIntro: options.generateIntro,
		log: {
			info: (message, attrs) => {
				logs.push(message);
				if (attrs) attributes.push(attrs);
			},
			warn: (message, attrs) => {
				logs.push(message);
				if (attrs) attributes.push(attrs);
			},
		},
		dependencies: {
			fetchTickets: async (): Promise<JiraFetchResult> => ({
				tickets,
				scanned: tickets.length,
				withoutSla: 0,
				withoutResolutionSla: tickets.filter((value) => value.resolutionSla === null).length,
				withoutParticipants: tickets.filter((value) => value.participants.length === 0).length,
				truncated: false,
			}),
			...(options.buildMessages ? { buildReminderMessages: options.buildMessages } : {}),
			postToChannel: async (message) => options.post?.(message),
			loadEscalationConfig: async () => options.escalationConfig ?? directory(),
			readEscalationState: async () => options.state ?? {},
			writeEscalationState: async (_path, value) => {
				if (options.stateWriteError) throw options.stateWriteError;
				saved = { ...value };
				if (options.savedOut) options.savedOut.value = { ...value };
			},
			// Never the real one: a developer's exported DATABASE_URL must not see test rows.
			captureSnapshot: options.capture ?? (async () => {}),
			captureMessageDeliveries: async records => {
				historyWrites += 1;
				await options.captureMessages?.(records);
				history.push(...records);
			},
			createBotSender: async () => ({
				send: async (message) => {
					const failure = options.failSend?.(message);
					if (failure) throw failure;
					sent.push(message);
				},
			}),
		},
	});
	return { logs, attributes, output, sent, saved, history, historyWrites };
}

const DEV = '11111111-1111-4111-8111-111111111111';
const LEAD = '22222222-2222-4222-8222-222222222222';

function directory(): EscalationConfig {
	return {
		people: {
			dev: { name: 'Synthetic Developer', entraObjectId: DEV, jiraAccountId: 'synthetic-account' },
			lead: { name: 'Synthetic Lead', entraObjectId: LEAD, jiraAccountId: 'synthetic-lead' },
		},
		projects: { SYNTHETIC: { L2: 'lead', L3: 'lead', L4: 'lead', L5: 'lead' } },
	};
}

function resolutionCycle(overrides: Partial<SlaCycle> = {}): SlaCycle {
	return {
		name: 'Time to resolution',
		state: 'ongoing',
		breached: true,
		paused: false,
		withinCalendarHours: true,
		breachTimeEpochMillis: null,
		elapsedMinutes: 0,
		remainingMinutes: null,
		...overrides,
	};
}

function config(
	overrides: {
		dryRun?: boolean;
		useLlmIntro?: boolean;
		timeoutMs?: number;
		bot?: boolean;
		webhook?: boolean;
		seedOnly?: boolean;
		allowlist?: string[] | null;
	} = {},
): AppConfig {
	const http = { timeoutMs: overrides.timeoutMs ?? 1_000, maxRetries: 0 };
	return {
		http,
		jira: {
			baseUrl: 'https://jira.invalid',
			email: 'synthetic@example.invalid',
			apiToken: 'synthetic-token',
			jql: 'project = SYNTHETIC',
			pageSize: 10,
			maxResults: 10,
			maxSearchPages: 1,
			slaPageSize: 10,
			maxSlaPages: 1,
			slaConcurrency: 1,
			firstResponseSlaName: 'First response',
			resolutionSlaName: 'Time to resolution',
			participantsField: 'customfield_10065',
			serviceDeskAdmins: [],
			statsExcluded: [],
			http,
		},
		teamsWebhookUrl: overrides.webhook === false ? null : 'https://teams.invalid/webhook',
		bot: overrides.bot
			? {
				appId: '11111111-2222-3333-4444-555555555555',
				tenantId: '99999999-8888-7777-6666-555555555555',
				appPassword: 'synthetic-secret',
				appExternalId: '11111111-2222-3333-4444-555555555555',
				graphClientId: '11111111-2222-3333-4444-555555555555',
				graphClientSecret: 'synthetic-secret',
				serviceUrl: 'https://smba.invalid/teams',
				recipientAllowlist: overrides.allowlist ?? null,
				http,
			}
			: null,
		escalation: {
			configFile: 'tests/fixtures/escalation.json',
			stateFile: 'tests/fixtures/state.json',
		},
		reminder: {
			// The test clock is 11:00 Monday in Ulaanbaatar, inside the morning window.
			windows: parseWindows('09:00-12:00,14:00-18:00'),
			timeZone: 'Asia/Ulaanbaatar',
			repeatMinutes: 60,
			deliveryWindowMinutes: 15,
			useLlmIntro: overrides.useLlmIntro ?? false,
			introTimeoutMs: overrides.timeoutMs ?? 1_000,
			dryRun: overrides.dryRun ?? false,
			maxMessageChars: 12_000,
			escalationSeedOnly: overrides.seedOnly ?? false,
		},
	};
}

function ticket(overrides: Partial<JiraTicket> = {}): JiraTicket {
	return {
		key: 'SYNTHETIC-1',
		summary: 'Synthetic summary',
		status: 'Waiting',
		priority: 'High',
		assignee: 'Synthetic Developer',
		assigneeAccountId: 'synthetic-account',
		comments: [],
		url: 'https://jira.invalid/browse/SYNTHETIC-1',
		firstResponseSla: {
			name: 'First response',
			state: 'ongoing',
			breached: true,
			paused: false,
			withinCalendarHours: true,
			breachTimeEpochMillis: NOW.getTime() - 60 * 60_000,
			elapsedMinutes: 60,
			remainingMinutes: null,
		},
		participants: [{ accountId: 'synthetic-account', displayName: 'Synthetic Developer' }],
		resolutionSla: resolutionCycle(),
		...overrides,
	};
}
