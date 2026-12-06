import assert from 'node:assert/strict';
import test from 'node:test';
import { credit, breakdown, summarize } from '../../../src/features/monthly-report/stats.ts';
import { ubMonth } from '../../../src/shared/utils/format.ts';
import type { StatRow } from '../../../../src/monthly-report/jira-stats.ts';

function row(overrides: Partial<StatRow> = {}): StatRow {
  return { key: 'DEMO-1', project: 'DC', created: '2026-11-02T09:00:00+0800', resolved: null,
    status: 'Open', open: true, priority: 'Medium', type: 'Demo', people: [{ id: 'account-a', name: 'Synthetic Agent', admin: false }],
    system: 'Demo', laborHours: null, firstResponseBreached: false, firstResponseState: 'ongoing',
    resolutionBreached: null, resolutionState: null, resolutionMinutes: null, ...overrides };
}

test('pending and missing SLA cycles are disclosed rather than counted as met', () => {
  const summary = summarize([
    row(), row({ firstResponseState: null, firstResponseBreached: null }),
    row({ firstResponseState: 'completed', firstResponseBreached: false }),
    row({ firstResponseState: 'completed', firstResponseBreached: true }),
  ], '2026-11');
  assert.equal(summary.firstResponseMet, 0.5);
  assert.deepEqual(summary.firstResponse, { met: 0.5, measured: 2, pending: 1, missing: 1 });
  assert.equal(summarize([row()], '2026-11').firstResponseMet, null);
});

test('carryover-only people appear and equal display names remain distinct', () => {
  const people = breakdown(credit([
    row({ created: '2026-10-01T00:00:00Z' }),
    row({ people: [{ id: 'account-b', name: 'Synthetic Agent', admin: false }] }),
  ], 'nobody'), '2026-11', r => r.person.id, 'unassigned');
  assert.equal(people.length, 2);
  assert.equal(people.find(p => p.name === 'account-a')?.openAtEnd, 1);
  assert.equal(people.find(p => p.name === 'account-a')?.created, 0);
});

test('calendar counts use Ulaanbaatar boundaries and only JSM durations', () => {
  assert.equal(ubMonth('2026-11-30T16:00:00Z'), '2026-12');
  const summary = summarize([
    row({ resolved: '2026-11-03T00:00:00Z', resolutionState: 'completed', resolutionBreached: false, resolutionMinutes: 120 }),
    row({ resolved: '2026-11-10T00:00:00Z' }),
  ], '2026-11');
  assert.equal(summary.avgMinutes, 120);
  assert.equal(summary.timed, 1);
  assert.equal(summary.resolved, 2);
});
