import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createApp } from '../../src/backend/server.ts';
import { signCookie, type AuthConfig } from '../../src/backend/auth.ts';
import { db, disconnect, reminderSpaces } from '../../src/backend/db.ts';
import { defaultSpace, SPACE_IDS, SpaceConflictError, type SpaceDraft, type SpaceId, type SpaceInput, type SpaceStore } from '../../src/spaces/spaces.ts';

const auth: AuthConfig = {
	tenantId: '00000000-0000-4000-8000-000000000001', clientId: 'test-app', clientSecret: 'synthetic-secret',
	superadminEmail: 'admin@example.test', sessionSecret: 's'.repeat(32), publicUrl: 'https://app.example.test',
};
const members = {
	has: async (email: string) => email === 'staff@example.test', list: async () => ['staff@example.test'],
	add: async () => { throw new Error('Space save must not grant login'); },
	remove: async () => { throw new Error('Space save must not change login'); },
};
const session = (email: string) => `session=${signCookie(auth.sessionSecret, { typ: 'session', name: 'Synthetic user', email }, 60)}`;
const admin = { cookie: session(auth.superadminEmail), origin: auth.publicUrl, 'content-type': 'application/json' };
const reportStore = { check: async () => {}, read: async () => [] };

function input(space = defaultSpace('DC')): SpaceInput {
	const { name, jql, people, contacts, onCall, revision } = space;
	return { name, jql, people, contacts, onCall, revision };
}

function memorySpaces(): SpaceStore & { reads: number; writes: number } {
	const rows = new Map<SpaceId, SpaceDraft>();
	return {
		reads: 0, writes: 0,
		async list() { this.reads++; return SPACE_IDS.map(id => rows.get(id) ?? defaultSpace(id)); },
		async save(id, data) {
			this.writes++;
			if ((rows.get(id)?.revision ?? 0) !== data.revision) throw new SpaceConflictError();
			const saved: SpaceDraft = { ...defaultSpace(id), ...data, revision: data.revision + 1, updatedAt: new Date().toISOString() };
			rows.set(id, saved);
			return saved;
		},
	};
}

function app(spaces: SpaceStore, config: AuthConfig | null = auth) {
	return createApp(reportStore, undefined, undefined, config, undefined, '/nonexistent-space-test-ui', members, spaces);
}

async function withServer(application: ReturnType<typeof createApp>, run: (base: string) => Promise<void>) {
	const server = application.listen(0, '127.0.0.1');
	try {
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address && typeof address !== 'string');
		await run(`http://127.0.0.1:${address.port}`);
	} finally {
		server.closeAllConnections();
		await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
	}
}

test('only the superadmin can read private space settings or submit changes', async () => {
	const spaces = memorySpaces();
	await withServer(app(spaces), async base => {
		for (const [headers, status] of [[{}, 401], [{ cookie: session('staff@example.test') }, 403]] as const) {
			for (const method of ['GET', 'PUT']) {
				const result = await fetch(`${base}/api/spaces${method === 'PUT' ? '/DC' : ''}`, { method, headers });
				assert.equal(result.status, status);
				assert.equal(result.headers.get('cache-control'), 'no-store');
			}
		}
		assert.equal(spaces.reads, 0);
		assert.equal(spaces.writes, 0);
		const result = await fetch(`${base}/api/spaces`, { headers: admin });
		assert.equal(result.status, 200);
		const body = await result.json() as { spaces: SpaceDraft[] };
		assert.deepEqual(body.spaces.map(s => s.id), ['DC', 'SHT', 'APUT']);
		assert.ok(body.spaces.every(s => s.revision === 0 && s.updatedAt === null && s.status === 'draft'));
		assert.equal(spaces.writes, 0, 'reading defaults must not seed the database');
	});
});

test('same-origin draft saves preserve independent settings and do not grant application login', async () => {
	const spaces = memorySpaces();
	await withServer(app(spaces), async base => {
		const settings = input();
		settings.people = [{ handle: 'p-one', name: 'Synthetic person', email: 'Person@Example.test', jiraAccountId: null, entraObjectId: null }];
		settings.contacts.L2 = 'p-one';
		const result = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: JSON.stringify(settings) });
		assert.equal(result.status, 200);
		const saved = await result.json() as SpaceDraft;
		assert.equal(saved.revision, 1);
		assert.equal(saved.people[0].email, 'person@example.test');
		assert.equal(saved.slaStatus, 'pending-review');
		assert.equal(saved.status, 'draft');
		assert.equal(saved.contacts.L2, 'p-one');
		const all = (await (await fetch(`${base}/api/spaces`, { headers: admin })).json() as { spaces: SpaceDraft[] }).spaces;
		assert.equal(all[0].people.length, 1);
		assert.equal(all[1].people.length, 0);
		assert.equal(all[2].people.length, 0);
		const stale = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: JSON.stringify(settings) });
		assert.equal(stale.status, 409);
	});
});

test('cross-origin and absent-origin changes are refused before reaching storage', async () => {
	const spaces = memorySpaces();
	await withServer(app(spaces), async base => {
		for (const origin of ['https://other.example.test', undefined]) {
			const headers: Record<string, string> = { cookie: admin.cookie, 'content-type': 'application/json' };
			if (origin) headers.origin = origin;
			const result = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers, body: JSON.stringify(input()) });
			assert.equal(result.status, 403);
		}
		assert.equal(spaces.writes, 0);
	});
});

test('invalid, dangling, oversized and activation inputs are rejected without echoing private data', async () => {
	const spaces = memorySpaces();
	await withServer(app(spaces), async base => {
		const marker = 'PRIVATE_SPACE_VALUE';
		const bad = [
			{ ...input(), enabled: true },
			{ ...input(), contacts: { ...input().contacts, L3: marker } },
			{ ...input(), people: [{ handle: marker, name: marker, email: marker, jiraAccountId: null, entraObjectId: null }] },
			{ ...input(), jql: marker.repeat(400) },
		];
		for (const body of bad) {
			const result = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: JSON.stringify(body) });
			assert.equal(result.status, 400);
			assert.ok(!(await result.text()).includes(marker));
		}
		assert.equal((await fetch(`${base}/api/spaces/OTHER`, { method: 'PUT', headers: admin, body: JSON.stringify(input()) })).status, 404);
		const huge = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: JSON.stringify({ jql: 'x'.repeat(140_000) }) });
		assert.equal(huge.status, 413);
		const malformed = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: '{PRIVATE_SPACE_VALUE' });
		assert.equal(malformed.status, 400);
		assert.ok(!(await malformed.text()).includes(marker));
		assert.equal(spaces.writes, 0);
	});
});

test('database failures are visible and neither reveal private errors nor manufacture defaults', async () => {
	const marker = 'PRIVATE_DATABASE_CONNECTION';
	const fail = async (): Promise<never> => { throw new Error(marker); };
	await withServer(app({ list: fail, save: fail }), async base => {
		const read = await fetch(`${base}/api/spaces`, { headers: admin });
		assert.equal(read.status, 503);
		assert.deepEqual(await read.json(), { error: 'Space database unavailable' });
		const save = await fetch(`${base}/api/spaces/DC`, { method: 'PUT', headers: admin, body: JSON.stringify(input()) });
		assert.equal(save.status, 503);
		assert.ok(!(await save.text()).includes(marker));
	});
});

test('loopback development can configure drafts without login', async () => {
	await withServer(app(memorySpaces(), null), async base => {
		assert.equal((await fetch(`${base}/api/spaces`)).status, 200);
		assert.equal((await fetch(`${base}/api/spaces/APUT`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input(defaultSpace('APUT'))) })).status, 200);
	});
});

test('sent reminder history is admin-only, bounded and never cached', async () => {
	const asked: Date[] = [];
	const sent = { id: 'd1', runId: 'r1', attemptedAt: '2026-12-01T01:00:00.000Z', transport: 'bot', recipientName: 'Synthetic', recipientObjectId: null,
		kind: 'escalation', level: 2, ticketKeys: ['DEMO-1'], messageText: 'text', status: 'delivered', failureReason: null, chunkIndex: 0, chunkCount: 1 };
	const history = { since: async (start: Date) => { asked.push(start); return [sent]; } };
	const application = createApp(reportStore, undefined, undefined, auth, undefined, '/nonexistent-space-test-ui', members, memorySpaces(), undefined, undefined, history);
	await withServer(application, async base => {
		const url = `${base}/api/reminder-deliveries`;
		assert.equal((await fetch(url)).status, 401);
		assert.equal((await fetch(url, { headers: { cookie: session('staff@example.test') } })).status, 403);
		assert.equal((await fetch(`${url}?days=91`, { headers: admin })).status, 400);
		assert.equal(asked.length, 0);
		const ok = await fetch(`${url}?days=7`, { headers: admin });
		assert.equal(ok.headers.get('cache-control'), 'no-store');
		assert.deepEqual(await ok.json(), { deliveries: [sent], truncated: false });
		assert.ok(Math.abs(Date.now() - 7 * 86_400_000 - asked[0].getTime()) < 60_000);
	});
});

test('PostgreSQL persists three independent drafts and atomically refuses concurrent replacement', {
	skip: !process.env.TEST_DATABASE_URL,
}, async () => {
	const previous = process.env.DATABASE_URL;
	process.env.DATABASE_URL = process.env.TEST_DATABASE_URL;
	const testName = `Synthetic space integration ${Date.now()}`;
	try {
		assert.equal(await db().reminderSpace.count(), 0, 'Use a disposable database without existing space settings');
		await withServer(app(reminderSpaces, null), async base => {
			const initial = await reminderSpaces.list();
			assert.equal(await db().reminderSpace.count(), 0, 'GET/defaults do not write');
			for (const draft of initial) {
				const saved = await reminderSpaces.save(draft.id, { ...input(draft), name: `${testName} ${draft.id}` });
				assert.equal(saved.revision, 1);
				assert.equal(saved.status, 'draft');
			}
			const read = await reminderSpaces.list();
			assert.deepEqual(read.map(s => s.id), [...SPACE_IDS]);
			assert.ok(read.every(s => s.updatedAt !== null && s.name.startsWith(testName)));
			const body = input(read[0]);
			const updates = await Promise.all(['statusCategory != Done', 'priority = High'].map(jql => fetch(`${base}/api/spaces/DC`, {
				method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, jql }),
			})));
			assert.deepEqual(updates.map(r => r.status).sort(), [200, 409]);
			assert.equal((await reminderSpaces.list())[0].revision, 2);
			await assert.rejects(reminderSpaces.save('DC', input(defaultSpace('DC'))), SpaceConflictError);
			assert.equal((await reminderSpaces.list())[1].revision, 1);
			assert.equal((await reminderSpaces.list())[2].revision, 1);
		});
	} finally {
		try { await db().reminderSpace.deleteMany({ where: { name: { startsWith: testName } } }); }
		finally {
			await disconnect();
			if (previous === undefined) delete process.env.DATABASE_URL;
			else process.env.DATABASE_URL = previous;
		}
	}
});
