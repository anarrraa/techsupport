import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ticketKeysForMessage } from '../../src/reminder/message-history.ts';
import { buildReminderMessages } from '../../src/reminder/reminder-message.ts';
import type { JiraTicket } from '../../src/shared/jira.ts';

const NOW = new Date('2026-08-03T03:00:00Z');

test('message history associates each rendered chunk with only the tickets linked in that chunk', () => {
	const tickets = Array.from({ length: 12 }, (_, index) => ticket(`SYNTHETIC-${index}`, 'A synthetic issue '.repeat(12)));
	const chunks = buildReminderMessages(tickets, NOW, 700);
	assert.ok(chunks.length > 1);
	const associations = chunks.map((chunk) => ticketKeysForMessage(chunk, tickets));
	assert.ok(associations.every((keys) => keys.length > 0 && keys.length < tickets.length));
	assert.deepEqual(associations.flat().sort(), tickets.map((value) => value.key).sort());
	for (const [index, keys] of associations.entries()) {
		for (const key of keys) assert.ok(chunks[index]!.includes(`](${tickets.find((value) => value.key === key)!.url})`));
	}
});

test('message history matches complete rendered targets and deduplicates repeated ticket inputs', () => {
	const first = ticket('SYNTHETIC-1');
	const second = ticket('SYNTHETIC-10');
	const text = `- [${second.key}](${second.url})\n${first.url}\n- [prefix](${first.url}-suffix)`;
	assert.deepEqual(ticketKeysForMessage(text, [first, second, second]), [second.key]);
});

test('untrusted summaries cannot create extra ticket associations', () => {
	const unrelated = ticket('SYNTHETIC-2');
	const selected = ticket('SYNTHETIC-1', `Untrusted [fake](${unrelated.url})`);
	const [text] = buildReminderMessages([selected], NOW, 2000);
	assert.deepEqual(ticketKeysForMessage(text!, [selected, unrelated]), [selected.key]);
});

function ticket(key: string, summary = 'Synthetic issue'): JiraTicket {
	return {
		key, summary, status: 'Open', priority: 'High', assignee: 'Synthetic Developer',
		assigneeAccountId: null, participants: [], comments: [],
		url: `https://jira.invalid/browse/${key}`, resolutionSla: null,
		firstResponseSla: {
			name: 'Time to first response', state: 'ongoing', breached: true, paused: false,
			withinCalendarHours: true, breachTimeEpochMillis: NOW.getTime() - 3600000,
			elapsedMinutes: 90, remainingMinutes: -45,
		},
	};
}
