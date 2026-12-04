import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { fetchOk, MAX_RETRY_DELAY_MS, MAX_RESPONSE_BYTES } from '../../src/shared/http.ts';

test('retries rate limits using Retry-After', async () => {
	let calls = 0;
	const sleeps: number[] = [];
	const fetchImpl: typeof fetch = async () => {
		calls += 1;
		return calls === 1
			? new Response('', { status: 429, headers: { 'retry-after': '2' } })
			: Response.json({ ok: true });
	};

	const response = await fetchOk(
		'https://example.com',
		{},
		{ timeoutMs: 1_000, maxRetries: 1 },
		fetchImpl,
		async (milliseconds) => {
			sleeps.push(milliseconds);
		},
	);
	assert.equal(response.status, 200);
	assert.equal(calls, 2);
	assert.deepEqual(sleeps, [2_000]);
});

for (const [kind, retryAfter] of [
	['numeric', '999999'],
	['date', 'Wed, 31 Dec 9999 23:59:59 GMT'],
] as const) {
	test(`caps excessive ${kind} Retry-After values`, async () => {
		let calls = 0;
		const sleeps: number[] = [];
		const fetchImpl: typeof fetch = async () => {
			calls += 1;
			return calls === 1
				? new Response('', { status: 429, headers: { 'retry-after': retryAfter } })
				: Response.json({ ok: true });
		};

		await fetchOk(
			'https://example.com',
			{},
			{ timeoutMs: 1_000, maxRetries: 1 },
			fetchImpl,
			async (milliseconds) => {
				sleeps.push(milliseconds);
			},
		);
		assert.deepEqual(sleeps, [MAX_RETRY_DELAY_MS]);
	});
}

test('does not retry permanent failures', async () => {
	let calls = 0;
	const fetchImpl: typeof fetch = async () => {
		calls += 1;
		return new Response('', { status: 401, statusText: 'Unauthorized' });
	};

	await assert.rejects(
		fetchOk('https://example.com', {}, { timeoutMs: 1_000, maxRetries: 2 }, fetchImpl),
		/401 Unauthorized/,
	);
	assert.equal(calls, 1);
});

test('surfaces the final retryable failure', async () => {
	let calls = 0;
	const fetchImpl: typeof fetch = async () => {
		calls += 1;
		return new Response('', { status: 503, statusText: 'Unavailable' });
	};

	await assert.rejects(
		fetchOk(
			'https://example.com',
			{},
			{ timeoutMs: 1_000, maxRetries: 1 },
			fetchImpl,
			async () => {},
		),
		/503 Unavailable/,
	);
	assert.equal(calls, 2);
});

test('reports request timeouts without leaking response content', async () => {
	const fetchImpl: typeof fetch = async (_input, init) =>
		await new Promise<Response>((_resolve, reject) => {
			init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
		});

	await assert.rejects(
		fetchOk('https://example.com', {}, { timeoutMs: 1, maxRetries: 0 }, fetchImpl),
		/timed out after 1ms/,
	);
});

test('bounds a successful response body after headers have arrived', async () => {
	let cancelled = false;
	const fetchImpl: typeof fetch = async () => new Response(new ReadableStream({
		start(controller) { controller.enqueue(new TextEncoder().encode('{')); },
		cancel() { cancelled = true; },
	}));
	await assert.rejects(fetchOk('https://example.test', {}, { timeoutMs: 10, maxRetries: 0 }, fetchImpl), /timed out/);
	assert.equal(cancelled, true);
});

test('rejects an oversized body without retrying it', async () => {
	let calls = 0;
	await assert.rejects(fetchOk('https://example.test', {}, { timeoutMs: 1000, maxRetries: 2 }, async () => {
		calls++;
		return new Response(new Uint8Array(MAX_RESPONSE_BYTES + 1));
	}), /byte limit/);
	assert.equal(calls, 1);
});

test('reads only a bounded diagnostic prefix from an endless error response', async () => {
	await assert.rejects(fetchOk('https://example.test', {}, { timeoutMs: 1000, maxRetries: 0 }, async () =>
		new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('x'.repeat(3000))); } }), { status: 403 }),
	), (e: Error & { body?: string }) => e.body?.length === 500);
});

test('real HTTP headers followed by a stalled body cannot bypass the request timeout', async () => {
	let headersSent = false;
	const server = createServer((_req, res) => {
		res.writeHead(200, { 'Content-Type': 'application/json' });
		res.write('{"value":');
		headersSent = true;
	});
	server.listen(0, '127.0.0.1');
	try {
		await once(server, 'listening');
		const address = server.address();
		assert.ok(address && typeof address !== 'string');
		await assert.rejects(fetchOk(`http://127.0.0.1:${address.port}`, {}, { timeoutMs: 200, maxRetries: 0 }), /timed out/);
		assert.equal(headersSent, true);
	} finally {
		server.closeAllConnections();
		await new Promise<void>(resolve => server.close(() => resolve()));
	}
});

test('a permanent authentication failure is not retried when its diagnostic body stalls', async () => {
	let requests = 0;
	await assert.rejects(fetchOk('https://example.test', {}, { timeoutMs: 10, maxRetries: 2 }, async () => {
		requests++;
		return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('partial')); } }), { status: 401 });
	}), /401/);
	assert.equal(requests, 1);
});
