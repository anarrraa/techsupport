import assert from 'node:assert/strict';
import test from 'node:test';
import { messages } from '../../../src/features/reminder-history/history.ts';
import type { MessageDelivery } from '../../../../src/reminder/message-history.ts';

const chunk = (overrides: Partial<MessageDelivery> = {}): MessageDelivery => ({
  id: 'chunk-a', runId: 'synthetic-run', attemptedAt: '2026-12-01T01:00:00Z', transport: 'bot',
  recipientName: 'Synthetic recipient', recipientObjectId: 'person-a', kind: 'first-response', level: 1,
  ticketKeys: ['DEMO-1'], messageText: 'Synthetic message', status: 'delivered', failureReason: null,
  chunkIndex: 0, chunkCount: 2, ...overrides,
});

test('a truncated read cannot describe a partial message as fully delivered', () => {
  const [partial] = messages([chunk()]);
  assert.equal(partial.incomplete, true);
  const [full] = messages([chunk({ chunkIndex: 1, messageText: 'Second' }), chunk()]);
  assert.equal(full.incomplete, false);
  assert.equal(full.text, 'Synthetic message\n\nSecond');
});

test('equal recipient names stay separate and failed chunks retain failure state', () => {
  const list = messages([chunk(), chunk({ id: 'chunk-b', recipientObjectId: 'person-b', status: 'failed', failureReason: 'writes-blocked' })]);
  assert.equal(list.length, 2);
  assert.notEqual(list[0].recipientId, list[1].recipientId);
  assert.equal(list.find(m => m.recipientId === 'person-b')?.failure, 'writes-blocked');
});
