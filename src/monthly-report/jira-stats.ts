// Monthly statistics for the three support projects, straight from Jira (user request 2026-12-04).
// Durations and breach flags are Jira Service Management's own SLA values; nothing here recomputes them.
// Rows carry no summary or comment text.
import type { JiraConfig } from '../shared/config.ts';
import type { Fetch } from '../shared/http.ts';
import { fetchIssuePages, type JiraIssue } from '../shared/jira.ts';
import { SPACE_IDS } from '../spaces/spaces.ts';

/** zerotech JSM field ids, checked 2026-12-04 via /rest/api/3/field. */
const FIELD = {
	resolutionSla: 'customfield_10071',
	firstResponseSla: 'customfield_10072',
	requestType: 'customfield_10010',
	system: 'customfield_10210',
	laborHours: 'customfield_10796',
} as const;
const FIELDS = ['status', 'priority', 'assignee', 'created', 'resolutiondate', ...Object.values(FIELD)];
export const MAX_STAT_ROWS = 10_000;

export interface StatRow {
	key: string;
	project: string;
	created: string;
	resolved: string | null;
	status: string;
	open: boolean;
	priority: string | null;
	type: string | null;
	assignee: string | null;
	assigneeAccountId: string | null;
	system: string | null;
	laborHours: number | null;
	/** Jira SLA: breached flag of the latest cycle, elapsed working time of the completed one. null = no such SLA. */
	firstResponseBreached: boolean | null;
	firstResponseState: 'completed' | 'ongoing' | null;
	resolutionBreached: boolean | null;
	resolutionState: 'completed' | 'ongoing' | null;
	resolutionMinutes: number | null;
}

type Cycle = { breached?: boolean; elapsedTime?: { millis?: number } };
type Sla = { completedCycles?: Cycle[]; ongoingCycle?: Cycle };

function sla(value: unknown) {
	const s = (value ?? {}) as Sla;
	const done = s.completedCycles?.at(-1);
	const cycle = s.ongoingCycle ?? done;
	return {
		state: s.ongoingCycle ? 'ongoing' as const : done ? 'completed' as const : null,
		breached: typeof cycle?.breached === 'boolean' ? cycle.breached : null,
		minutes: !s.ongoingCycle && typeof done?.elapsedTime?.millis === 'number' && Number.isFinite(done.elapsedTime.millis) && done.elapsedTime.millis >= 0
			? Math.round(done.elapsedTime.millis / 60_000) : null,
	};
}

const named = (value: unknown) => {
	const o = value as { value?: unknown; name?: unknown; displayName?: unknown; requestType?: { name?: unknown } } | null;
	const name = o?.requestType?.name ?? o?.value ?? o?.name ?? o?.displayName;
	return typeof name === 'string' ? name : null;
};

export function statRow(issue: JiraIssue): StatRow {
	const f = issue.fields as Record<string, unknown>;
	const resolution = sla(f[FIELD.resolutionSla]);
	const status = f.status as { name?: string; statusCategory?: { key?: string } } | undefined;
	const hours = f[FIELD.laborHours];
	if (typeof f.created !== 'string' || !Number.isFinite(Date.parse(f.created))
		|| (f.resolutiondate != null && (typeof f.resolutiondate !== 'string' || !Number.isFinite(Date.parse(f.resolutiondate))))) {
		throw new Error('Jira statistics contain an invalid date');
	}
	const firstResponse = sla(f[FIELD.firstResponseSla]);
	return {
		key: issue.key,
		project: issue.key.split('-')[0],
		created: String(f.created),
		resolved: typeof f.resolutiondate === 'string' ? f.resolutiondate : null,
		status: status?.name ?? '—',
		open: status?.statusCategory?.key !== 'done',
		priority: named(f.priority),
		type: named(f[FIELD.requestType]),
		assignee: named(f.assignee),
		assigneeAccountId: issue.fields.assignee?.accountId ?? null,
		system: named(f[FIELD.system]),
		laborHours: typeof hours === 'number' ? hours : null,
		firstResponseBreached: firstResponse.breached,
		firstResponseState: firstResponse.state,
		resolutionBreached: resolution.breached,
		resolutionState: resolution.state,
		resolutionMinutes: resolution.minutes,
	};
}

/** Twelve visible months plus their comparison month, and unresolved carryover. */
export function statsJql(now = new Date()): string {
	const local = new Date(now.getTime() + 8 * 3_600_000);
	const start = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - 12, 1)).toISOString().slice(0, 10);
	return `project in (${SPACE_IDS.join(', ')}) AND (created >= "${start}" OR resolved >= "${start}" OR resolution is EMPTY) ORDER BY key`;
}

export async function fetchStatRows(jira: JiraConfig, fetchImpl: Fetch = fetch, now = new Date()): Promise<StatRow[]> {
	const { values, truncated } = await fetchIssuePages(
		{ ...jira, jql: statsJql(now), maxResults: MAX_STAT_ROWS, pageSize: 100, maxSearchPages: MAX_STAT_ROWS / 100 }, fetchImpl, undefined, FIELDS,
	);
	if (truncated) throw new Error(`Jira returned more than ${MAX_STAT_ROWS} tickets for the statistics window`);
	const rows = values.map(statRow);
	if (rows.some(row => !SPACE_IDS.some(project => project === row.project))) throw new Error('Jira statistics contain an unexpected project');
	return rows;
}
