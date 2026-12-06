import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchSpaces, saveSpace, SpaceRequestError } from '../../../src/shared/utils/spaces-requests.ts';

const input = {
  name: 'Demo', jql: 'project = DC', people: [], contacts: { L2: null, L3: null, L4: null, L5: null }, onCall: null, revision: 2,
};
const draft = { ...input, id: 'DC', projectKey: 'DC', revision: 3, updatedAt: '2026-11-17T00:00:00.000Z', status: 'draft', slaStatus: 'pending-review' };

test('space reads and saves use bounded requests and send the previously read revision', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetcher = (async (url, init) => {
    calls.push({ url: String(url), init });
    return Response.json(init?.method === 'PUT' ? draft : { spaces: [draft] });
  }) as typeof fetch;
  assert.deepEqual(await fetchSpaces(fetcher), [draft]);
  assert.deepEqual(await saveSpace('DC', input, fetcher), draft);
  assert.deepEqual(calls.map(call => call.url), ['/api/spaces', '/api/spaces/DC']);
  assert.equal(calls[0].init?.cache, 'no-store');
  assert.equal(calls[1].init?.method, 'PUT');
  assert.deepEqual(JSON.parse(String(calls[1].init?.body)), input);
  assert.equal(calls[1].init?.headers && (calls[1].init.headers as Record<string, string>)['Content-Type'], 'application/json');
  assert.ok(calls.every(call => call.init?.signal instanceof AbortSignal));
});

test('space errors retain authorization, conflict and availability statuses without echoing their bodies', async () => {
  for (const status of [401, 403, 409, 413, 500, 503]) {
    const fetcher = (async () => Response.json({ error: 'PRIVATE_DETAILS' }, { status })) as typeof fetch;
    for (const run of [() => fetchSpaces(fetcher), () => saveSpace('SHT', input, fetcher)]) {
      await assert.rejects(run, error => error instanceof SpaceRequestError && error.status === status && !error.message.includes('PRIVATE_DETAILS'));
    }
  }
});

test('space validation messages are shown only when short strings from a 400 response', async () => {
  const invalid = (body: unknown) => (async () => Response.json(body, { status: 400 })) as typeof fetch;
  await assert.rejects(saveSpace('APUT', input, invalid({ error: 'Duplicate person handle' })), error => error instanceof SpaceRequestError && error.message === 'Duplicate person handle');
  for (const body of [{ error: 'x'.repeat(301) }, { error: { input: 'PRIVATE_DETAILS' } }, {}]) {
    await assert.rejects(saveSpace('DC', input, invalid(body)), error => error instanceof SpaceRequestError && error.message === 'Space request failed');
  }
  await assert.rejects(saveSpace('DC', input, (async () => new Response('not json', { status: 400 })) as typeof fetch), error => error instanceof SpaceRequestError && error.status === 400);
});
