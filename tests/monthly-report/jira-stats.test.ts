import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchStatRows, statRow, statsJql } from '../../src/monthly-report/jira-stats.ts';
import { loadJiraConfig } from '../../src/shared/config.ts';

test('the statistics window follows Ulaanbaatar midnight and includes a comparison month', () => {
	assert.match(statsJql(new Date('2026-11-30T16:00:00Z')), /created >= "2025-12-01"/);
});

test('invalid dates fail safely instead of crashing a later browser aggregation', () => {
	assert.throws(() => statRow({ key: 'DC-1', fields: { created: 'PRIVATE_INVALID_DATE' } }, { participantsField: 'customfield_10065', serviceDeskAdmins: [], statsExcluded: [] }),
		(error: Error) => /invalid date/.test(error.message) && !error.message.includes('PRIVATE'));
});

test('statistics request only metadata fields and reject results outside the three projects', async () => {
	const config = loadJiraConfig({ JIRA_BASE_URL: 'https://jira.example.test', JIRA_EMAIL: 'synthetic@example.test', JIRA_API_TOKEN: 'synthetic' });
	let fields: string[] = [];
	await assert.rejects(fetchStatRows(config, async (_url, init) => {
		fields = JSON.parse(String(init?.body)).fields;
		return Response.json({ issues: [{ key: 'OTHER-1', fields: { created: '2026-12-01T00:00:00Z' } }], isLast: true });
	}), /unexpected project/);
	// `comment` is requested for author ids only; statRow drops its text.
	assert.ok(!fields.some(field => ['summary', 'description'].includes(field)));
});
