import { defineWorkflow } from '@flue/runtime';
import * as v from 'valibot';
import { randomUUID } from 'node:crypto';
import reminderWriter from '../agents/reminder-writer.ts';
import { generateReminderIntro } from '../reminder/reminder-intro.ts';
import { loadConfig, type AppConfig } from '../shared/config.ts';
import { windowDecision } from '../shared/delivery-windows.ts';
import { planDirectMessages } from '../escalation/direct-messages.ts';
import { dueLevel, selectEscalations, severityFor } from '../escalation/escalation.ts';
import { loadEscalationConfig } from '../escalation/escalation-config.ts';
import {
	highestNotified,
	readEscalationState,
	recordNotified,
	writeEscalationState,
} from '../escalation/escalation-state.ts';
import { fetchTickets, type JiraTicket } from '../shared/jira.ts';
import { buildReminderMessages } from '../reminder/reminder-message.ts';
import {
	createRunJournal,
	type DirectMessagesObserved,
	type EscalationObserved,
	type JournalSink,
	type RunJournal,
} from '../reminder/run-journal.ts';
import { elapsedSinceRaisedMinutes, selectReminderTickets } from '../reminder/sla.ts';
import { createBotSender, TeamsDeliveryError } from '../shared/teams-bot.ts';
import { postToChannel } from '../shared/teams-webhook.ts';
import { MAX_MESSAGE_HISTORY_RECORDS, ticketKeysForMessage, type MessageDeliveryRecord } from '../reminder/message-history.ts';
import { ExternalRequestError } from '../shared/http.ts';

export interface JiraTeamsReminderOutput {
	scanned: number;
	ticketCount: number;
	messageCount: number;
	notified: boolean;
	developerCount: number;
	/** Direct messages delivered, or that would have been, in dry-run. */
	directMessageCount: number;
	/** Requests that crossed a new contractual escalation level this run. */
	escalationCount: number;
}

interface WorkflowDependencies {
	fetchTickets: typeof fetchTickets;
	buildReminderMessages: typeof buildReminderMessages;
	postToChannel: typeof postToChannel;
	loadEscalationConfig: typeof loadEscalationConfig;
	readEscalationState: typeof readEscalationState;
	writeEscalationState: typeof writeEscalationState;
	createBotSender: typeof createBotSender;
	captureSnapshot: (tickets: JiraTicket[], capturedAt: Date) => Promise<unknown>;
	captureMessageDeliveries: (records: MessageDeliveryRecord[]) => Promise<unknown>;
}

interface RunJiraTeamsReminderOptions {
	config: AppConfig;
	log: JournalSink;
	now?: Date;
	generateIntro?: (input: string, signal: AbortSignal) => Promise<string>;
	dependencies?: Partial<WorkflowDependencies>;
}

const defaultDependencies: WorkflowDependencies = {
	fetchTickets,
	buildReminderMessages,
	postToChannel,
	loadEscalationConfig,
	readEscalationState,
	writeEscalationState,
	createBotSender,
	captureMessageDeliveries: async (records) => {
		if (!process.env.DATABASE_URL) return;
		const { captureMessageDeliveries, disconnect } = await import('../backend/db.ts');
		try {
			await captureMessageDeliveries(records);
		} finally {
			await disconnect();
		}
	},
	// Opt-in by DATABASE_URL, and loaded lazily so a run without a database never
	// touches Prisma (for-agents/prd-monthly-dashboard.md).
	captureSnapshot: async (tickets, capturedAt) => {
		if (!process.env.DATABASE_URL) return;
		const { captureSnapshot, disconnect } = await import('../backend/db.ts');
		try {
			await captureSnapshot(tickets, capturedAt);
		} finally {
			await disconnect();
		}
	},
};

export default defineWorkflow({
	agent: reminderWriter,
	output: v.object({
		scanned: v.number(),
		ticketCount: v.number(),
		messageCount: v.number(),
		notified: v.boolean(),
		developerCount: v.number(),
		directMessageCount: v.number(),
		escalationCount: v.number(),
	}),

	async run({ harness, log }) {
		return runJiraTeamsReminder({
			config: loadConfig(),
			log,
			generateIntro: async (input, signal) => {
				const response = await (await harness.session()).prompt(input, { signal });
				return response.text;
			},
		});
	},
});

export async function runJiraTeamsReminder(
	options: RunJiraTeamsReminderOptions,
): Promise<JiraTeamsReminderOutput> {
	const dependencies = { ...defaultDependencies, ...options.dependencies };
	const runId = randomUUID();
	const history: MessageDeliveryRecord[] = [];
	let overflowed = false;
	const recordDelivery = (record: MessageDeliveryRecord) => {
		if (history.length >= MAX_MESSAGE_HISTORY_RECORDS) {
			overflowed = true;
			return;
		}
		history.push(record);
	};
	try {
		return await runWithHistory(options, dependencies, runId, recordDelivery);
	} catch (error) {
		// Provider errors retain bodies for internal classification, never for public workflow output.
		if (error instanceof ExternalRequestError) throw new Error(`External request failed (${error.status})`);
		throw error;
	} finally {
		// Preserve successful chunks even if a later send or escalation-state write
		// throws. History failure must never change the reminder's result or retry it.
		if (!options.config.reminder.dryRun && history.length > 0) {
			if (overflowed) {
				options.log.warn('Message history exceeded the run limit; history not saved');
			} else {
				try {
					await dependencies.captureMessageDeliveries(history);
				} catch {
					options.log.warn('Message history persistence failed; reminders unaffected');
				}
			}
		}
	}
}

async function runWithHistory(
	options: RunJiraTeamsReminderOptions,
	dependencies: WorkflowDependencies,
	runId: string,
	recordDelivery: (record: MessageDeliveryRecord) => void,
): Promise<JiraTeamsReminderOutput> {
	const { config, log, generateIntro } = options;
	const jira = await dependencies.fetchTickets(config.jira);
	const now = options.now ?? new Date();
	const selection = selectReminderTickets(
		jira.tickets,
		now,
		config.reminder.repeatMinutes,
		config.reminder.deliveryWindowMinutes,
	);
	const developerCount = new Set(selection.due.map((ticket) => ticket.assignee)).size;

	const journal = createRunJournal(log);
	journal.selection({
		scanned: jira.scanned,
		withoutSla: jira.withoutSla,
		withoutResolutionSla: jira.withoutResolutionSla,
		truncated: jira.truncated,
		due: selection.due.length,
		ineligible: selection.ineligible,
		suppressedOutsideCalendar: selection.suppressedOutsideCalendar,
		waitingForNextWindow: selection.waitingForNextWindow,
	});

	// A run that GitHub started at three in the morning must not wake anyone.
	// The schedule decides when a run happens; this decides whether it delivers,
	// which is the only half of it GitHub cannot make late.
	const window = windowDecision(now, {
		windows: config.reminder.windows,
		timeZone: config.reminder.timeZone,
	});
	journal.window(window);

	// A dashboard outage must not cost anyone a reminder. Log fixed text only;
	// provider error names and messages may contain private row data.
	try {
		await dependencies.captureSnapshot(jira.tickets, now);
	} catch {
		log.warn('Snapshot capture failed; reminders unaffected');
	}

	if (jira.scanned === 0) {
		log.warn('Jira search returned 0 issues; no reminders sent — check JIRA_JQL if unexpected');
		return {
			scanned: 0, ticketCount: 0, messageCount: 0, notified: false,
			developerCount: 0, directMessageCount: 0, escalationCount: 0,
		};
	}

	// The channel post needs a webhook; without one the bot transport carries the
	// run on its own and the aggregate-only model intro is never requested.
	// Dry-run still reports, at any hour, so the trace and a manual check work
	// outside working time.
	const mayDeliver = window.deliver || config.reminder.dryRun;

	let messages: string[] = [];
	if (mayDeliver && !config.reminder.escalationSeedOnly && selection.due.length > 0 && config.teamsWebhookUrl) {
		const intro = await generateReminderIntro({
			ticketCount: selection.due.length,
			developerCount,
			priorities: countBy(selection.due.map((ticket) => ticket.priority)),
		}, {
			enabled: config.reminder.useLlmIntro,
			timeoutMs: config.reminder.introTimeoutMs,
			generate: generateIntro,
		});
		journal.intro(intro);

		messages = dependencies.buildReminderMessages(
			selection.due,
			now,
			config.reminder.maxMessageChars,
			intro.text,
		);
		if (!config.reminder.dryRun) {
			let delivered = 0;
			try {
				for (const [chunkIndex, messageText] of messages.entries()) {
					const attemptedAt = new Date();
					let status: MessageDeliveryRecord['status'] = 'failed';
					try {
						await dependencies.postToChannel(messageText, config.teamsWebhookUrl, config.http);
						delivered += 1;
						status = 'delivered';
					} finally {
						recordDelivery({
							runId, attemptedAt, transport: 'channel', recipientName: null, recipientObjectId: null,
							kind: 'first-response', level: null, ticketKeys: ticketKeysForMessage(messageText, selection.due),
							messageText, status, failureReason: status === 'failed' ? 'channel-error' : null,
							chunkIndex, chunkCount: messages.length,
						});
					}
				}
			} finally {
				// Reported even when a send throws, so a partial delivery is visible.
				journal.delivery({ messages: messages.length, delivered, dryRun: false });
			}
		} else {
			journal.delivery({ messages: messages.length, dryRun: true });
		}
	}

	const bot = mayDeliver
		? await runBotDelivery({
			config,
			dependencies,
			journal,
			tickets: jira.tickets,
			withoutResolutionSla: jira.withoutResolutionSla,
			withoutParticipants: jira.withoutParticipants,
			due: selection.due,
			now,
			runId,
			recordDelivery,
		})
		: { directMessageCount: 0, escalationCount: 0 };

	return {
		scanned: jira.scanned,
		ticketCount: selection.due.length,
		messageCount: messages.length,
		notified:
			!config.reminder.dryRun && (messages.length > 0 || bot.directMessageCount > 0),
		developerCount,
		directMessageCount: bot.directMessageCount,
		escalationCount: bot.escalationCount,
	};
}

interface BotDeliveryInput {
	runId: string;
	recordDelivery: (record: MessageDeliveryRecord) => void;
	config: AppConfig;
	dependencies: WorkflowDependencies;
	journal: RunJournal;
	tickets: JiraTicket[];
	withoutResolutionSla: number;
	withoutParticipants: number;
	due: JiraTicket[];
	now: Date;
}

/**
 * The personal-bot transport: a first-response reminder to each breaching
 * assignee, plus the contract's L2-L5 escalation for requests that stay
 * unresolved. Skipped entirely when the bot is not configured, so the channel
 * reminder keeps working on its own.
 */
async function runBotDelivery(
	input: BotDeliveryInput,
): Promise<{ directMessageCount: number; escalationCount: number }> {
	const { config, dependencies, journal, tickets, due, now, runId, recordDelivery } = input;
	if (!config.bot) return { directMessageCount: 0, escalationCount: 0 };
	if (tickets.length > 0 && input.withoutResolutionSla === tickets.length) {
		throw new Error(
			`JSM SLA metric "${config.jira.resolutionSlaName}" drives the escalation clock but `
				+ `was not found on any of ${tickets.length} Jira tickets`,
		);
	}
	// First-response reminders route through participants alone, so this field
	// now carries the same weight for delivery as the SLA metric does, and gets
	// the same fail-visibly treatment (`AGENTS.md`). A renamed custom field
	// would otherwise report "Delivered 0 direct message(s)" and exit 0.
	if (tickets.length > 0 && input.withoutParticipants === tickets.length) {
		throw new Error(
			`No Jira ticket carries a vendor participant in field "${config.jira.participantsField}" `
				+ `across all ${tickets.length} scanned tickets — check JIRA_PARTICIPANTS_FIELD`,
		);
	}

	const escalationConfig = await dependencies.loadEscalationConfig(config.escalation.configFile);
	const state = await dependencies.readEscalationState(config.escalation.stateFile);
	const escalations = selectEscalations(tickets, (key) => highestNotified(state, key));
	// Built key by key rather than through countBy, whose Record<string, number>
	// would satisfy the journal's narrow type and reopen the hole it closes.
	const byLevel: EscalationObserved['byLevel'] = {};
	for (const candidate of escalations) {
		const key = String(candidate.level) as '2' | '3' | '4' | '5';
		byLevel[key] = (byLevel[key] ?? 0) + 1;
	}
	journal.escalation({ candidates: escalations.length, byLevel });

	if (config.reminder.escalationSeedOnly) {
		if (config.reminder.dryRun) {
			throw new Error('ESCALATION_SEED_ONLY writes state, so it cannot run with REMINDER_DRY_RUN');
		}
		// Seeding records the **highest** mark already behind each request, not
		// the next rung. Ordinary runs step one level at a time, so seeding with
		// the next rung would hand out the whole backlog one level per run
		// instead of suppressing it, which is the opposite of what this is for.
		for (const ticket of tickets) {
			const severity = severityFor(ticket.priority);
			if (!severity) continue;
			const highest = dueLevel(severity, elapsedSinceRaisedMinutes(ticket.resolutionSla));
			if (highest !== null) recordNotified(state, ticket.key, highest);
		}
		await dependencies.writeEscalationState(config.escalation.stateFile, state);
		// The escalation event above already reported what was recorded; nothing
		// was addressed to anyone, so there is no delivery to journal.
		return { directMessageCount: 0, escalationCount: escalations.length };
	}

	const plan = planDirectMessages({
		due,
		escalations,
		config: escalationConfig,
		now,
		maxChars: config.reminder.maxMessageChars,
		allowlist: config.bot.recipientAllowlist,
	});
	const totalMessages = plan.messages.reduce((total, planned) => total + planned.messages.length, 0);
	const observed = {
		recipients: plan.messages.length,
		messages: totalMessages,
		unmappedRecipients: plan.unmappedRecipients,
		missingOnCall: plan.missingOnCall,
		suppressedByAllowlist: plan.suppressedByAllowlist,
	};

	if (config.reminder.dryRun) {
		journal.directMessages({ ...observed, delivered: 0, dryRun: true, failures: {} });
		return { directMessageCount: totalMessages, escalationCount: escalations.length };
	}

	const sender = await dependencies.createBotSender(config.bot);
	const failures: DirectMessagesObserved['failures'] = {};
	// A level is notified only when every leg carrying it was delivered. The
	// off-hours rule sends one candidate to several people, and recording the
	// level from whichever leg happened to succeed marked it notified for the
	// contact who never received it — losing that rung permanently.
	const delivered_ = new Set<string>();
	const failedTickets = new Set<string>(plan.incompleteEscalations);
	let delivered = 0;
	try {
		for (const planned of plan.messages) {
			try {
				for (const [chunkIndex, messageText] of planned.messages.entries()) {
					const attemptedAt = new Date();
					try {
						await sender.send({ entraObjectId: planned.entraObjectId, text: messageText });
						delivered += 1;
					} catch (error) {
						recordDelivery({
							runId, attemptedAt, transport: 'bot', recipientName: planned.recipientName,
							recipientObjectId: planned.entraObjectId, kind: planned.kind, level: planned.level,
							ticketKeys: planned.ticketKeysByMessage[chunkIndex] ?? [], messageText,
							status: 'failed', failureReason: error instanceof TeamsDeliveryError ? error.reason : 'other',
							chunkIndex, chunkCount: planned.messages.length,
						});
						throw error;
					}
					recordDelivery({
						runId, attemptedAt, transport: 'bot', recipientName: planned.recipientName,
						recipientObjectId: planned.entraObjectId, kind: planned.kind, level: planned.level,
						ticketKeys: planned.ticketKeysByMessage[chunkIndex] ?? [], messageText,
						status: 'delivered', failureReason: null, chunkIndex, chunkCount: planned.messages.length,
					});
				}
				for (const record of planned.records) delivered_.add(record.ticketKey);
			} catch (error) {
				const reason = error instanceof TeamsDeliveryError ? error.reason : 'other';
				failures[reason] = (failures[reason] ?? 0) + 1;
				// Any failed leg makes the whole level unrecorded, so the contact
				// who was missed is reached next run.
				for (const record of planned.records) failedTickets.add(record.ticketKey);
			}
		}
	} finally {
		for (const planned of plan.messages) {
			for (const record of planned.records) {
				if (delivered_.has(record.ticketKey) && !failedTickets.has(record.ticketKey)) {
					recordNotified(state, record.ticketKey, record.level);
				}
			}
		}
		await dependencies.writeEscalationState(config.escalation.stateFile, state);
		journal.directMessages({ ...observed, delivered, dryRun: false, failures });
	}

	// One unreachable recipient must not fail the run: the others keep their
	// reminder, and the failed legs stay unrecorded so the next run retries them.
	// Every leg failing is a configuration problem (app not in the catalog,
	// writes blocked, wrong tenant), and exiting 0 on "delivered 0" would hide it.
	const failed = Object.values(failures).reduce((total, count) => total + count, 0);
	if (failed > 0 && delivered === 0) {
		const reasons = Object.entries(failures)
			.map(([reason, count]) => `${reason}:${count}`)
			.join(' ');
		throw new Error(`All ${failed} direct-message recipient(s) failed (${reasons})`);
	}
	return { directMessageCount: delivered, escalationCount: escalations.length };
}

function countBy(values: string[]): Record<string, number> {
	const counts: Record<string, number> = Object.create(null) as Record<string, number>;
	for (const value of values) counts[value] = (counts[value] ?? 0) + 1;
	return counts;
}
