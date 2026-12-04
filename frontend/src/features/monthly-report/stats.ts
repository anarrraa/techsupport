import type { StatRow } from '@backend/monthly-report/jira-stats.ts';

export const PROJECTS = ['DC', 'SHT', 'APUT'] as const;
export const PROJECT_NAME: Record<string, string> = { DC: 'DC', SHT: 'Шунхлай', APUT: 'APU' };

// ponytail: Ulaanbaatar is UTC+8 with no DST, so a fixed shift gives its calendar month and day.
const ub = (iso: string) => new Date(Date.parse(iso) + 8 * 3_600_000).toISOString();
export const ubMonth = (iso: string) => ub(iso).slice(0, 7);
export const ubDate = (iso: string) => ub(iso).slice(0, 10);

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}
/** Share of rows whose Jira SLA was met, among rows that have that SLA. */
function coverage(rows: StatRow[], flag: 'firstResponseBreached' | 'resolutionBreached', state: 'firstResponseState' | 'resolutionState') {
  const measured = rows.filter(r => r[state] === 'completed' && typeof r[flag] === 'boolean');
  return {
    met: measured.length ? measured.filter(r => !r[flag]).length / measured.length : null,
    measured: measured.length,
    pending: rows.filter(r => r[state] === 'ongoing').length,
    missing: rows.filter(r => r[state] !== 'ongoing' && (r[state] !== 'completed' || typeof r[flag] !== 'boolean')).length,
  };
}

/** Counts for one slice of tickets in one month: created in it, resolved in it, open at its end. */
export function summarize(rows: StatRow[], month: string) {
  const created = rows.filter(r => ubMonth(r.created) === month);
  const resolved = rows.filter(r => r.resolved && ubMonth(r.resolved) === month);
  const minutes = resolved.flatMap(r => (r.resolutionMinutes === null ? [] : [r.resolutionMinutes]));
  const firstResponse = coverage(created, 'firstResponseBreached', 'firstResponseState');
  const resolution = coverage(resolved, 'resolutionBreached', 'resolutionState');
  return {
    created: created.length,
    resolved: resolved.length,
    openAtEnd: rows.filter(r => ubMonth(r.created) <= month && (!r.resolved || ubMonth(r.resolved) > month)).length,
    avgMinutes: mean(minutes),
    medianMinutes: median(minutes),
    timed: minutes.length,
    firstResponseMet: firstResponse.met,
    resolutionMet: resolution.met,
    firstResponse,
    resolution,
    resolutionBreaches: resolved.filter(r => r.resolutionBreached).length,
    laborHours: resolved.reduce((sum, r) => sum + (r.laborHours ?? 0), 0),
  };
}
export type Summary = ReturnType<typeof summarize>;

/** One summary per distinct value of `key` among tickets touching the month, most active first. */
export function breakdown(rows: StatRow[], month: string, key: (r: StatRow) => string | null, fallback: string) {
  const touching = rows.filter(r => ubMonth(r.created) === month || (r.resolved && ubMonth(r.resolved) === month) || r.open);
  return [...Map.groupBy(touching, r => key(r) ?? fallback)]
    .map(([name, list]) => ({ name, ...summarize(list, month) }))
    .sort((a, b) => b.resolved + b.created - (a.resolved + a.created));
}

/** Stable identities prevent equal display names from merging their work. */
export const assigneeKey = (row: StatRow) => row.assigneeAccountId ?? (row.assignee ? `name:${row.assignee}` : 'unassigned');
