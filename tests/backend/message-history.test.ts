import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { captureMessageDeliveries, db, disconnect } from '../../src/backend/db.ts';
import { MAX_MESSAGE_HISTORY_RECORDS, MESSAGE_HISTORY_BATCH_SIZE, type MessageDeliveryRecord } from '../../src/reminder/message-history.ts';

test('an empty message history never opens a database connection', async () => {
	assert.equal(await captureMessageDeliveries([]), 0);
});

test('message history rejects a run over the explicit limit before touching the database', async () => {
	const records = Array.from({ length: MAX_MESSAGE_HISTORY_RECORDS + 1 }, () => record('synthetic-run'));
	await assert.rejects(captureMessageDeliveries(records), /per-run record limit/);
});

// Explicit opt-in only. The application's DATABASE_URL is never a test target.
test('Postgres stores exact attempted message chunks and supports recipient lookup across batches', {
	skip: !process.env.TEST_DATABASE_URL,
}, async () => {
	const previous = process.env.DATABASE_URL;
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	const runId = randomUUID();
	const rows = Array.from({ length: MESSAGE_HISTORY_BATCH_SIZE + 1 }, (_, index) => ({
		...record(runId),
		chunkIndex: index,
		chunkCount: MESSAGE_HISTORY_BATCH_SIZE + 1,
		messageText: `Synthetic rendered chunk ${index}\n- [SYNTHETIC-1](https://jira.invalid/browse/SYNTHETIC-1)`,
		...(index === 1 ? { status: 'failed' as const, failureReason: 'writes-blocked' } : {}),
	}));
	try {
		assert.equal(await captureMessageDeliveries(rows), rows.length);
		const stored = await db().reminderDelivery.findMany({
			where: { runId, recipientObjectId: rows[0]!.recipientObjectId },
			orderBy: { chunkIndex: 'asc' },
			take: MESSAGE_HISTORY_BATCH_SIZE + 2,
		});
		assert.equal(stored.length, rows.length);
		assert.deepEqual(stored.map(({ id, ...row }) => row), rows);
		assert.ok(stored.every((row) => typeof row.id === 'string' && row.id.length > 0));
	} finally {
		try { await db().reminderDelivery.deleteMany({ where: { runId } }); }
		finally {
			await disconnect();
			if (previous === undefined) delete process.env.DATABASE_URL;
			else process.env.DATABASE_URL = previous;
		}
	}
});

function record(runId: string): MessageDeliveryRecord {
	return {
		runId, attemptedAt: new Date('2026-11-17T08:00:00Z'), transport: 'bot',
		recipientName: 'Synthetic Developer', recipientObjectId: '11111111-1111-4111-8111-111111111111',
		kind: 'first-response', level: 1, ticketKeys: ['SYNTHETIC-1'],
		messageText: 'Synthetic message', status: 'delivered', failureReason: null,
		chunkIndex: 0, chunkCount: 1,
	};
}
