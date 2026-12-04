import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import test from 'node:test';
import { createApp, type SupportFile } from '../../src/backend/server.ts';
import { db, disconnect } from '../../src/backend/db.ts';

test('PostgreSQL report generation replaces bytes, survives reconnect and deletes through HTTP', {
	skip: !process.env.TEST_DATABASE_URL,
}, async () => {
	const previous = process.env.DATABASE_URL;
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	const config = `review-${randomUUID()}`;
	const server = createApp(undefined, async () => ({ [config]: {
		client: 'Synthetic client', groups: [{ name: 'Demo', systems: '*rest' }], sections: { Demo: 'improvements' },
	} })).listen(0, '127.0.0.1');
	try {
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address && typeof address !== 'string');
		const base = `http://127.0.0.1:${address.port}`;
		const render = (summary: string) => fetch(`${base}/api/support-reports?config=${config}&from=2026-09&to=2026-09&group=0&filename=demo.csv`, {
			method: 'POST', body: `Issue key,Summary,System,Priority,Request Type,Status,Created,Resolved at\nDEMO-1,${summary},Demo,Medium,Demo,Open,2026-09-01 10:00,\n`,
		});
		const first = await render('Synthetic first version');
		assert.equal(first.status, 200);
		const id = Number(first.headers.get('X-Support-File'));
		const firstBytes = Buffer.from(await first.arrayBuffer());
		const next = await render('Synthetic replacement');
		assert.equal(Number(next.headers.get('X-Support-File')), id);
		const bytes = Buffer.from(await next.arrayBuffer());
		assert.notDeepEqual(bytes, firstBytes);
		const list = await (await fetch(`${base}/api/support-reports/files`)).json() as SupportFile[];
		assert.equal(list.filter(file => file.config === config).length, 1);
		await disconnect();
		const read = await fetch(`${base}/api/support-reports/files/${id}`);
		assert.equal(read.headers.get('Cache-Control'), 'no-store');
		assert.deepEqual(Buffer.from(await read.arrayBuffer()), bytes);
		assert.equal((await fetch(`${base}/api/support-reports/files/${id}`, { method: 'DELETE' })).status, 204);
		assert.equal((await fetch(`${base}/api/support-reports/files/${id}`)).status, 404);
	} finally {
		server.closeAllConnections();
		await new Promise<void>(resolve => server.close(() => resolve()));
		try { await db().supportReportFile.deleteMany({ where: { config } }); }
		finally {
			await disconnect();
			if (previous === undefined) delete process.env.DATABASE_URL;
			else process.env.DATABASE_URL = previous;
		}
	}
});
