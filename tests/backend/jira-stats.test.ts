import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { Server } from 'node:http';
import test from 'node:test';
import { createApp } from '../../src/backend/server.ts';
import { signCookie, type AuthConfig } from '../../src/backend/auth.ts';
import type { StatRow } from '../../src/monthly-report/jira-stats.ts';

const auth: AuthConfig = { tenantId: '00000000-0000-4000-8000-000000000001', clientId: 'synthetic', clientSecret: 'synthetic',
  superadminEmail: 'admin@example.test', sessionSecret: 'x'.repeat(32), publicUrl: 'https://app.example.test' };
const headers = { cookie: `session=${signCookie(auth.sessionSecret, { typ: 'session', name: 'Synthetic', email: auth.superadminEmail }, 60)}` };
const app = (pull: () => Promise<StatRow[]>) => createApp(undefined, async () => ({}), undefined, auth, undefined, 'missing', undefined, undefined, undefined, undefined, undefined, pull);

async function serve(application: ReturnType<typeof app>, run: (url: string, server: Server) => Promise<void>) {
  const server = application.listen(0, '127.0.0.1');
  try {
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    await run(`http://127.0.0.1:${address.port}`, server);
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}

test('concurrent refreshes share one pull and subsequent reads use its successful result', async () => {
  let pulls = 0;
  let release!: (rows: StatRow[]) => void;
  await serve(app(() => { pulls++; return new Promise(resolve => { release = resolve; }); }), async (url, server) => {
    let requests = 0;
    server.prependListener('request', () => { if (++requests === 3) queueMicrotask(() => release([])); });
    const responses = await Promise.all(Array.from({ length: 3 }, () => fetch(`${url}/api/jira-stats?fresh=1`, { headers })));
    assert.equal(pulls, 1);
    for (const response of responses) {
      assert.equal(response.status, 200);
      assert.match(response.headers.get('cache-control')!, /no-store/);
      assert.deepEqual((await response.json() as { rows: StatRow[] }).rows, []);
    }
    assert.equal((await fetch(`${url}/api/jira-stats`, { headers })).status, 200);
    assert.equal(pulls, 1);
  });
});

test('Jira failures are sanitized, never cached, and cannot trigger staff login', async () => {
  let pulls = 0;
  await serve(app(async () => { if (++pulls === 1) throw Object.assign(new Error('PRIVATE_PROVIDER_DETAILS'), { status: 401 }); return []; }), async url => {
    const failed = await fetch(`${url}/api/jira-stats`, { headers });
    assert.equal(failed.status, 502);
    assert.deepEqual(await failed.json(), { error: 'Jira statistics unavailable' });
    assert.match(failed.headers.get('cache-control')!, /no-store/);
    assert.equal((await fetch(`${url}/api/jira-stats`, { headers })).status, 200);
    assert.equal(pulls, 2);
  });
});

test('statistics refuse anonymous access and malformed refresh parameters before pulling', async () => {
  let pulls = 0;
  await serve(app(async () => { pulls++; return []; }), async url => {
    const anonymous = await fetch(`${url}/api/jira-stats`);
    assert.equal(anonymous.status, 401);
    assert.match(anonymous.headers.get('cache-control')!, /no-store/);
    assert.equal((await fetch(`${url}/api/jira-stats?fresh=no`, { headers })).status, 400);
    assert.equal(pulls, 0);
  });
});
