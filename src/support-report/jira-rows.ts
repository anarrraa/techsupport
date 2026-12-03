// Client support report rows straight from Jira, in the same header-keyed shape as an uploaded export.
// Staff download them as a workbook, fill the manual columns, and upload it back (prd-support-report.md).
import type { JiraConfig } from '../shared/config.ts';
import type { Fetch } from '../shared/http.ts';
import { fetchIssuePages, type JiraIssue } from '../shared/jira.ts';
import type { ClientConfig, Period, Row } from './support-report.ts';

/** Filled by staff in the downloaded workbook; Jira has no field for them. */
export const MANUAL_COLUMNS = ['Хэтэрсэн хоног', 'Нийт', 'Давтан', 'Дараах төлбөрт цаг', 'Тайлбар', 'Хасах'];

const MAX_ROWS = 5_000;
const STANDARD =['summary', 'status', 'priority', 'reporter', 'assignee', 'created', 'resolutiondate'];

/** The base JQL narrowed to tickets created by the period's end that were created in it or still open at its start. */
export function periodJql(base: string, { from, to }: Period): string {
	if (/\border\s+by\b/i.test(base)) throw new Error('Support report JQL must not contain ORDER BY');
	const [y, m] = to.split('-').map(Number);
	const end = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 10);
	const start = `${from}-01`;
	return `(${base}) AND created < "${end}" AND (created >= "${start}" OR resolved is EMPTY OR resolved >= "${start}") ORDER BY key`;
}

// ponytail: Ulaanbaatar is UTC+8 with no DST; dates become wall-clock-in-UTC like the upload reader's.
function wallClock(value: unknown): Date | null {
	const ms = typeof value === 'string' ? Date.parse(value) : NaN;
	return Number.isFinite(ms) ? new Date(ms + 8 * 3_600_000) : null;
}

type Sla = { completedCycles?: { elapsedTime?: { millis?: number } }[]; ongoingCycle?: { elapsedTime?: { millis?: number } } };

/** A Jira field value as one sheet cell: option/user/org objects by name, request types by name, SLAs as elapsed minutes. */
function cell(value: unknown): unknown {
	if (value === null || value === undefined) return null;
	if (Array.isArray(value)) return value.map(cell).filter((v) => v !== null).join(', ') || null;
	if (typeof value !== 'object') return value;
	const o = value as Record<string, unknown>;
	if ('requestType' in o) return (o.requestType as { name?: string } | undefined)?.name ?? null;
	if ('completedCycles' in o || 'ongoingCycle' in o) {
		const millis = ((o as Sla).completedCycles?.[0] ?? (o as Sla).ongoingCycle)?.elapsedTime?.millis;
		return millis === undefined ? null : Math.round(millis / 60_000);
	}
	return o.value ?? o.name ?? o.displayName ?? null;
}

export function issueRow(issue: JiraIssue, columns: Record<string, string>): Row {
	const f = issue.fields as Record<string, unknown>;
	const row: Row = {
		'Issue key': issue.key,
		Summary: f.summary ?? null,
		Reporter: cell(f.reporter),
		Assignee: cell(f.assignee),
		Priority: cell(f.priority),
		Status: cell(f.status),
		Created: wallClock(f.created),
		'Resolved at': wallClock(f.resolutiondate),
	};
	for (const [header, field] of Object.entries(columns)) row[header] = cell(f[field]);
	for (const header of MANUAL_COLUMNS) row[header] ??= null;
	return row;
}

export async function fetchSupportRows(jira: JiraConfig, config: ClientConfig, period: Period, fetchImpl: Fetch = fetch): Promise<Row[]> {
	if (!config.jira) throw new Error(`Support report config for ${config.client} has no jira section`);
	const { jql, columns } = config.jira;
	// Own bound: JIRA_MAX_RESULTS sizes the reminder scan, not a quarter of tickets.
	const { values, truncated } = await fetchIssuePages(
		{ ...jira, jql: periodJql(jql, period), maxResults: MAX_ROWS, pageSize: 100 }, fetchImpl, undefined, [...STANDARD, ...Object.values(columns)],
	);
	if (truncated) throw new Error(`Jira returned more than ${MAX_ROWS} tickets for the period`);
	return values.map((issue) => issueRow(issue, columns));
}
