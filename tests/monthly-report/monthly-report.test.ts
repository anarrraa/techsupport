import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { JiraTicket, SlaCycle } from '../../src/shared/jira.ts';
import {
	aggregateMonth,
	monthRange,
	toSnapshotRows,
	type SnapshotRow,
} from '../../src/monthly-report/monthly-report.ts';
import { statRow, statsJql } from '../../src/monthly-report/jira-stats.ts';

const AT = new Date('2026-10-01T02:00:00Z');

test('a snapshot keeps JSM figures and drops every free-text and personal field', () => {
	const [row] = toSnapshotRows([ticket()], AT);
	assert.deepEqual(row, {
		capturedAt: AT,
		ticketKey: 'SYNTHETIC-1',
		priority: 'High',
		status: 'Waiting',
		firstResponseState: 'ongoing',
		firstResponseBreached: true,
		firstResponsePaused: false,
		firstResponseElapsed: 45,
		firstResponseRemaining: -15,
		resolutionState: null,
		resolutionBreached: null,
		resolutionPaused: null,
		resolutionElapsed: null,
		resolutionRemaining: null,
	});
	assert.doesNotMatch(JSON.stringify(row), /Synthetic (summary|Developer)|comment/);
});

test('months parse to UTC half-open ranges and reject anything else', () => {
	assert.deepEqual(monthRange('2026-12'), {
		start: new Date('2026-12-01T00:00:00Z'),
		end: new Date('2027-01-01T00:00:00Z'),
	});
	for (const bad of ['2026-13', '2026-1', '202610', '2026-10-01', '']) {
		assert.equal(monthRange(bad), null, bad);
	}
});

test('each ticket counts once, as its latest snapshot reported it', () => {
	const rows: SnapshotRow[] = [
		row('A-1', 'High', '2026-10-01T02:00:00Z', false, false),
		row('A-1', 'High', '2026-10-02T02:00:00Z', true, false), // later: breached
		row('A-2', 'Low', '2026-10-01T02:00:00Z', true, true),
		row('A-3', 'Low', '2026-10-03T02:00:00Z', false, null),
	];
	assert.deepEqual(aggregateMonth('2026-10', rows), {
		month: '2026-10',
		snapshots: 4,
		coverage: { firstCapturedAt: '2026-10-01T02:00:00.000Z', lastCapturedAt: '2026-10-03T02:00:00.000Z', capturedDays: 3 },
		firstResponseKnown: 3, firstResponseMissing: 0, resolutionKnown: 2, resolutionMissing: 1,
		tickets: 3,
		firstResponseBreached: 2,
		resolutionBreached: 1,
		firstResponseBreachRate: 2 / 3,
		resolutionBreachRate: 1 / 3,
		byPriority: Object.assign(Object.create(null), {
			High: { tickets: 1, firstResponseBreached: 1, resolutionBreached: 0 },
			Low: { tickets: 2, firstResponseBreached: 1, resolutionBreached: 1 },
		}),
	});
});

test('an empty month reports no rate rather than zero', () => {
	const metrics = aggregateMonth('2026-10', []);
	assert.equal(metrics.tickets, 0);
	assert.equal(metrics.firstResponseBreachRate, null);
});

function row(
	key: string,
	priority: string,
	at: string,
	firstResponseBreached: boolean,
	resolutionBreached: boolean | null,
): SnapshotRow {
	return {
		...toSnapshotRows([ticket({ key, priority, resolutionSla: null })], new Date(at))[0]!,
		firstResponseBreached,
		resolutionBreached,
	};
}

function ticket(overrides: Partial<JiraTicket> = {}): JiraTicket {
	const firstResponseSla: SlaCycle = {
		name: 'First response',
		state: 'ongoing',
		breached: true,
		paused: false,
		withinCalendarHours: true,
		breachTimeEpochMillis: AT.getTime() - 15 * 60_000,
		elapsedMinutes: 45,
		remainingMinutes: -15,
	};
	return {
		key: 'SYNTHETIC-1',
		summary: 'Synthetic summary',
		status: 'Waiting',
		priority: 'High',
		assignee: 'Synthetic Developer',
		assigneeAccountId: 'synthetic-account',
		participants: [{ accountId: 'synthetic-account', displayName: 'Synthetic Developer' }],
		comments: [{ authorDisplayName: 'x', authorIsVendor: false, createdEpochMillis: 0 }],
		url: 'https://jira.invalid/browse/SYNTHETIC-1',
		firstResponseSla,
		resolutionSla: null,
		...overrides,
	};
}


test('early years do not map into 1900 and boundaries remain UTC', () => {
	assert.equal(monthRange('0001-01')?.start.toISOString(), '0001-01-01T00:00:00.000Z');
	assert.equal(monthRange('0099-12')?.end.toISOString(), '0100-01-01T00:00:00.000Z');
	assert.equal(monthRange('9999-12')?.end.getUTCFullYear(), 10000);
	assert.equal(monthRange('0000-01'), null);
});

test('coverage uses all in-month observations while known flags use latest tickets only', () => {
	const rows = [
		row('A-1', 'High', '2026-09-30T23:59:59Z', true, true),
		row('A-1', 'High', '2026-10-01T00:00:00Z', true, true),
		{ ...row('A-1', 'High', '2026-10-02T00:00:00Z', false, null), firstResponseBreached: null },
		row('A-2', 'Low', '2026-10-02T01:00:00Z', false, false),
		row('A-3', 'Low', '2026-11-01T00:00:00Z', true, true),
	];
	const metrics = aggregateMonth('2026-10', rows);
	assert.equal(metrics.snapshots, 3);
	assert.equal(metrics.tickets, 2);
	assert.deepEqual(metrics.coverage, { firstCapturedAt: '2026-10-01T00:00:00.000Z', lastCapturedAt: '2026-10-02T01:00:00.000Z', capturedDays: 2 });
	assert.equal(metrics.firstResponseKnown, 1);
	assert.equal(metrics.firstResponseMissing, 1);
	assert.equal(metrics.resolutionKnown, 1);
	assert.equal(metrics.resolutionMissing, 1);
	assert.equal(metrics.firstResponseBreached, 0);
});

test('dashboard stat rows keep Jira SLA values and drop ticket text', () => {
	const row = statRow({ key: 'SHT-7', fields: {
		summary: 'PRIVATE_SUMMARY', created: '2026-11-02T09:00:00.000+0800', resolutiondate: null,
		status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } } as never, priority: { name: 'High' },
		assignee: { displayName: 'Synthetic Agent' },
		comment: { comments: [
			{ author: { accountId: 'staff-1', displayName: 'Synthetic Developer', accountType: 'atlassian' } },
			{ author: { accountId: 'client-1', displayName: 'PRIVATE_CLIENT', accountType: 'customer' }, body: 'PRIVATE_COMMENT' },
		] },
		customfield_10071: { completedCycles: [{ breached: false, elapsedTime: { millis: 7_200_000 } }], ongoingCycle: { breached: true } },
		customfield_10072: { completedCycles: [{ breached: false, elapsedTime: { millis: 60_000 } }] },
		customfield_10010: { requestType: { name: 'Bug' } }, customfield_10210: { value: 'POS' }, customfield_10796: 1.5,
		customfield_10065: [
			{ accountId: 'staff-2', displayName: 'Synthetic Participant', accountType: 'atlassian' },
			{ accountId: 'admin-1', displayName: 'Synthetic Admin', accountType: 'atlassian' },
			{ accountId: 'client-2', displayName: 'PRIVATE_PARTICIPANT', accountType: 'customer' },
		],
	} as never }, { participantsField: 'customfield_10065', serviceDeskAdmins: ['admin-1'], statsExcluded: [] });
	assert.deepEqual(row, {
		key: 'SHT-7', project: 'SHT', created: '2026-11-02T09:00:00.000+0800', resolved: null, status: 'In Progress', open: true,
		priority: 'High', type: 'Bug', system: 'POS', laborHours: 1.5,
		people: [{ id: 'staff-2', name: 'Synthetic Participant', admin: false }, { id: 'admin-1', name: 'Synthetic Admin', admin: true }],
		firstResponseBreached: false, firstResponseState: 'completed', resolutionBreached: true, resolutionState: 'ongoing', resolutionMinutes: null,
	});
	assert.ok(!JSON.stringify(row).includes('PRIVATE'));
	// No staff participant: the last staff commenter, the customer's later comment notwithstanding.
	const fallback = statRow({ key: 'DC-8', fields: { created: '2026-11-02T09:00:00.000+0800', comment: { comments: [
		{ author: { accountId: 'staff-1', displayName: 'Synthetic Developer', accountType: 'atlassian' } },
		{ author: { accountId: 'client-1', displayName: 'Client', accountType: 'customer' } },
	] } } as never }, { participantsField: 'customfield_10065', serviceDeskAdmins: [], statsExcluded: [] });
	assert.deepEqual(fallback.people, [{ id: 'staff-1', name: 'Synthetic Developer', admin: false }]);
	// An excluded participant falls through to the next person.
	const excluded = statRow({ key: 'DC-9', fields: { created: '2026-11-02T09:00:00.000+0800',
		customfield_10065: [{ accountId: 'staff-3', displayName: 'Excluded', accountType: 'atlassian' }],
		assignee: { accountId: 'staff-4', displayName: 'Synthetic Assignee', accountType: 'atlassian' },
	} as never }, { participantsField: 'customfield_10065', serviceDeskAdmins: [], statsExcluded: ['staff-3'] });
	assert.deepEqual(excluded.people, [{ id: 'staff-4', name: 'Synthetic Assignee', admin: false }]);
	assert.match(statsJql(new Date('2026-01-15T00:00:00Z')), /^project in \(DC, SHT, APUT\) AND \(created >= "2025-01-01" OR resolved >= "2025-01-01" OR resolution is EMPTY\)/);
});
