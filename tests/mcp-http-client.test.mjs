import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';

const secret = 'private-provider-detail token=fixture-secret https://private.invalid';
const response = value => Response.json(value);
const safeError = status => error => {
  assert.equal(error.statusCode, status);
  assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-secret|private\.invalid|private-provider/);
  assert.equal(error.cause, undefined); return true;
};
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('configuration accepts explicit HTTP loopback addresses and rejects ambiguous, remote or privileged URL forms', async () => {
  for (const url of ['http://127.0.0.1:4173', 'http://localhost:4173/', 'http://[::1]:4173']) {
    let actual;
    const client = createAwiwHttpClient({ url, fetchImpl: async target => { actual = target; return response({ okay: true }); } });
    assert.deepEqual(await client.request({ path: '/api/health' }), { okay: true });
    assert.equal(new URL(actual).hostname, url.includes('::1') ? '[::1]' : '127.0.0.1'); await client.close();
  }
  for (const url of ['https://127.0.0.1:4173', 'http://example.com', 'http://192.168.0.1:4173', 'http://127.0.0.2:4173', 'http://127.1:4173',
    'http://2130706433:4173', 'http://127.0.0.1.evil.invalid:4173', 'http://user:password@127.0.0.1:4173', 'http://127.0.0.1:4173/api',
    'http://127.0.0.1:4173/?x=1', 'http://127.0.0.1:4173/#x', 'http://127.0.0.1:4173/..', ' http://127.0.0.1:4173', 'http://127.0.0.1:0', 'http://127.0.0.1:99999']) {
    assert.throws(() => createAwiwHttpClient({ url }), safeError(400));
  }
  for (const limits of [{ timeoutMs: 0 }, { maxResponseBytes: Infinity }, { maxResponseBytes: 33_000_000 }, { fetchImpl: {} }]) assert.throws(() => createAwiwHttpClient(limits), safeError(400));
});

test('unsafe paths and structured queries fail offline before a request is sent', async () => {
  let calls = 0;
  const client = createAwiwHttpClient({ fetchImpl: async () => { calls++; return response({}); } });
  for (const path of ['/api', '/', '/system_stats', 'http://127.0.0.1:4173/api/x', '//evil.invalid/api/x', '/api/../settings',
    '/api/a/./b', '/api/%2e%2e/settings', '/api/%252e%252e/settings', '/api/%2f%2fevil.invalid', '/api/http:remote', '/api/a\\b',
    '/api/a%255cb', '/api/a?x=1', '/api/a#x', '/api/a\n', '/api/a%2500', '/api/a%zz']) {
    await assert.rejects(client.request({ path }), safeError(400));
  }
  for (const query of [{ q: '\n' }, { q: ['array'] }, { q: Infinity }, { q: {} }]) {
    await assert.rejects(client.request({ path: '/api/models', query }), safeError(400));
  }
  await assert.rejects(client.request({ path: '/api/models', query: { q: 'x'.repeat(8192) } }), safeError(400));
  assert.equal(calls, 0); await client.close();
});

test('opaque query values and URI encoded node names preserve colon, spaces and Unicode safely', async () => {
  const seen = [], client = createAwiwHttpClient({ fetchImpl: async target => { seen.push(new URL(target)); return response({ okay: true }); } });
  const query = { after: '2026-10-01T12:34:00Z', q: 'CheckpointLoader:../https://example.com?a=1#x', pathText: 'a\\b', percent: '%00 literal' };
  await client.request({ path: '/api/activity', query });
  for (const [key, value] of Object.entries(query)) assert.equal(seen[0].searchParams.get(key), value);
  for (const name of ['Load Image (Example)', '한국어 노드', 'Comfy::Node']) {
    const path = '/api/comfy/node-types/' + encodeURIComponent(name);
    await client.request({ path }); assert.equal(decodeURIComponent(seen.at(-1).pathname.split('/').at(-1)), name);
  }
  await assert.rejects(client.request({ path: '/api/comfy/node-types/Load Image' }), safeError(400)); await client.close();
});

test('request snapshots are detached, marker/content headers are fixed and query remains structured', async () => {
  let request;
  const client = createAwiwHttpClient({ fetchImpl: async (url, options) => { request = { url, options }; return response({ nested: { value: 1 } }); } });
  const body = { settings: { enabled: true }, values: ['one', 2] }, query = { q: 'calm music', limit: 2, enabled: false };
  const pending = client.request({ method: 'POST', path: '/api/settings', body, query });
  body.settings.enabled = false; body.values.push('changed'); query.q = 'changed';
  const result = await pending;
  assert.deepEqual(JSON.parse(request.options.body), { settings: { enabled: true }, values: ['one', 2] });
  assert.equal(new URL(request.url).searchParams.get('q'), 'calm music');
  assert.equal(request.options.headers['x-awiw-request'], '1'); assert.equal(request.options.headers['Content-Type'], 'application/json');
  assert.equal(request.options.redirect, 'manual'); result.nested.value = 9;
  assert.deepEqual(await client.request({ path: '/api/settings', query: undefined, body: undefined }), { nested: { value: 1 } });
  assert.equal(request.options.headers['Content-Type'], undefined); await client.close();
});

test('getters, symbols, nonplain values and serialization hooks are rejected without running them', async () => {
  let called = 0, fetched = 0;
  const client = createAwiwHttpClient({ fetchImpl: async () => { fetched++; return response({}); } });
  const accessor = {}; Object.defineProperty(accessor, 'value', { enumerable: true, get() { called++; return 1; } });
  const hooks = { toJSON() { called++; return {}; } }, circular = {}; circular.self = circular;
  const symbol = {}; symbol[Symbol('private')] = 1;
  const proxy = new Proxy({}, { getPrototypeOf() { called++; throw new Error(secret); }, ownKeys() { called++; throw new Error(secret); } });
  for (const body of [accessor, hooks, circular, symbol, proxy, new Date(), new Map(), { value: undefined }, { value: NaN }]) await assert.rejects(client.request({ method: 'POST', path: '/api/settings', body }), safeError(400));
  for (const request of [Object.assign(Object.create({ path: '/api/x' }), {}), { path: '/api/x', authorization: 'secret' }]) await assert.rejects(client.request(request), safeError(400));
  const options = {}; Object.defineProperty(options, 'signal', { enumerable: true, get() { called++; return undefined; } });
  await assert.rejects(client.request({ path: '/api/x' }, options), safeError(400));
  await assert.rejects(client.request({ path: '/api/x' }, { signal: {} }), safeError(400));
  assert.equal(called, 0); assert.equal(fetched, 0); await client.close();
});

test('request body byte limits measure UTF-8 rather than characters and reject invalid method/body offline', async () => {
  let calls = 0; const client = createAwiwHttpClient({ fetchImpl: async () => { calls++; return response({}); } });
  await assert.rejects(client.request({ method: 'POST', path: '/api/settings', body: { text: '한'.repeat(1_200_000) } }), safeError(413));
  await assert.rejects(client.request({ method: 'GET', path: '/api/settings', body: {} }), safeError(400));
  await assert.rejects(client.request({ method: 'CONNECT', path: '/api/settings' }), safeError(400));
  const deep = {}; let part = deep;
  for (let index = 0; index < 70; index++) { part.next = {}; part = part.next; }
  await assert.rejects(client.request({ method: 'POST', path: '/api/settings', body: deep }), safeError(400));
  assert.equal(calls, 0); await client.close();
});

test('chunked Unicode JSON is decoded intact and returned values have no response object dependency', async () => {
  const bytes = Buffer.from(JSON.stringify({ title: '한국어 음악 🎵', values: [1, false] }));
  const wire = new Response(new ReadableStream({ start(controller) { for (const byte of bytes) controller.enqueue(Uint8Array.of(byte)); controller.close(); } }), { headers: { 'content-type': 'application/json; charset=utf-8' } });
  const client = createAwiwHttpClient({ fetchImpl: async () => wire });
  assert.deepEqual(await client.request({ path: '/api/music' }), { title: '한국어 음악 🎵', values: [1, false] });
  assert.equal(wire.body.locked, false); await client.close();
});

test('declared and streamed response sizes are bounded and disposal failures do not expose details', async () => {
  for (const declared of [true, false]) {
    let cancelled = 0;
    const wire = new Response(new ReadableStream({ start(controller) { if (!declared) controller.enqueue(Buffer.alloc(33)); }, cancel() { cancelled++; throw new Error(secret); } }),
      { headers: { 'content-type': 'application/json', ...(declared ? { 'content-length': '33' } : {}) } });
    const client = createAwiwHttpClient({ maxResponseBytes: 32, fetchImpl: async () => wire });
    await assert.rejects(client.request({ path: '/api/settings' }), safeError(502));
    assert.equal(cancelled, 1); assert.equal(wire.body.locked, false); await client.close();
  }
});

test('HTTP statuses are preserved using stable generic errors without reading provider details', async () => {
  for (const status of [400, 401, 403, 404, 409, 429, 500, 503]) {
    let cancelled = 0;
    const wire = new Response(new ReadableStream({ cancel() { cancelled++; } }), { status, headers: { 'content-type': 'text/html' } });
    const client = createAwiwHttpClient({ fetchImpl: async () => wire });
    await assert.rejects(client.request({ path: '/api/settings' }), safeError(status)); assert.equal(cancelled, 1); await client.close();
  }
});

test('redirects, binary results, invalid UTF-8/JSON and malformed content length fail safely', async () => {
  const cases = [
    new Response(secret, { status: 302, headers: { location: 'https://private.invalid' } }),
    new Response(secret, { headers: { 'content-type': 'video/mp4' } }),
    new Response(secret, { headers: { 'content-type': 'application/json' } }),
    new Response(Buffer.from([0x22, 0xff, 0x22]), { headers: { 'content-type': 'application/json' } }),
    new Response('{}', { headers: { 'content-type': 'application/json', 'content-length': '-2' } }),
  ];
  for (const wire of cases) {
    const client = createAwiwHttpClient({ fetchImpl: async () => wire });
    await assert.rejects(client.request({ path: '/api/test' }), safeError(502)); assert.equal(wire.body.locked, false); await client.close();
  }
});

test('untrusted transport and stream failures are sanitized even when they carry statusCode', async () => {
  for (const failure of [new TypeError(secret), Object.assign(new Error(secret), { statusCode: 401 })]) {
    let client = createAwiwHttpClient({ fetchImpl: async () => { throw failure; } });
    await assert.rejects(client.request({ path: '/api/test' }), safeError(502)); await client.close();
    client = createAwiwHttpClient({ fetchImpl: async () => new Response(new ReadableStream({ start(controller) { controller.error(failure); } }), { headers: { 'content-type': 'application/json' } }) });
    await assert.rejects(client.request({ path: '/api/test' }), safeError(502)); await client.close();
  }
});

test('one cancelled caller leaves concurrent requests intact and removes caller listeners', async () => {
  const first = deferred(), second = deferred(), started = deferred(); let calls = 0, firstSignal;
  const client = createAwiwHttpClient({ fetchImpl: async (_url, options) => {
    if (++calls === 1) { firstSignal = options.signal; started.resolve(); return first.promise; } return second.promise;
  } });
  const caller = new AbortController(); let adds = 0, removes = 0;
  const add = caller.signal.addEventListener.bind(caller.signal), remove = caller.signal.removeEventListener.bind(caller.signal);
  caller.signal.addEventListener = (...args) => { adds++; return add(...args); };
  caller.signal.removeEventListener = (...args) => { removes++; return remove(...args); };
  const rejected = assert.rejects(client.request({ path: '/api/first' }, { signal: caller.signal }), safeError(499));
  const remaining = client.request({ path: '/api/second' }); await started.promise;
  caller.abort(new Error(secret)); await rejected;
  assert.equal(firstSignal.aborted, true); assert.equal(adds, 1); assert.equal(removes, 1);
  second.resolve(response({ preserved: true })); assert.deepEqual(await remaining, { preserved: true });
  let lateCancelled = 0; first.resolve(new Response(new ReadableStream({ cancel() { lateCancelled++; } }), { headers: { 'content-type': 'application/json' } }));
  await new Promise(resolve => setImmediate(resolve)); assert.equal(lateCancelled, 1); await client.close();
});

test('pre-aborted requests never fetch, fetch timeout returns 504 even when transport ignores cancellation', { timeout: 2000 }, async () => {
  let calls = 0, observedSignal;
  const client = createAwiwHttpClient({ timeoutMs: 15, fetchImpl: (_url, options) => { calls++; observedSignal = options.signal; return new Promise(() => {}); } });
  const caller = new AbortController(); caller.abort(new Error(secret));
  await assert.rejects(client.request({ path: '/api/test' }, { signal: caller.signal }), safeError(499)); assert.equal(calls, 0);
  await assert.rejects(client.request({ path: '/api/test' }), safeError(504)); assert.equal(observedSignal.aborted, true); await client.close();
});

test('body cancellation and timeout release owned readers when transport ignores signals', { timeout: 2000 }, async () => {
  for (const mode of ['caller', 'timeout']) {
    const started = deferred(); let cancelled = 0;
    const wire = new Response(new ReadableStream({ pull() { started.resolve(); }, cancel() { cancelled++; } }, { highWaterMark: 0 }), { headers: { 'content-type': 'application/json' } });
    const client = createAwiwHttpClient({ timeoutMs: mode === 'timeout' ? 15 : 1000, fetchImpl: async () => wire });
    const caller = new AbortController(), rejected = assert.rejects(client.request({ path: '/api/test' }, { signal: caller.signal }), safeError(mode === 'caller' ? 499 : 504));
    await started.promise; if (mode === 'caller') caller.abort(new Error(secret)); await rejected;
    assert.equal(cancelled, 1); assert.equal(wire.body.locked, false); await client.close();
  }
});

test('close aborts pending requests, drains them once, and rejects new requests with 503', async () => {
  const started = deferred(); let calls = 0, signal;
  const client = createAwiwHttpClient({ fetchImpl: (_url, options) => { calls++; signal = options.signal; started.resolve(); return new Promise(() => {}); } });
  const rejected = assert.rejects(client.request({ path: '/api/test' }), safeError(503)); await started.promise;
  const closing = client.close(); assert.equal(closing, client.close()); await rejected; await closing;
  assert.equal(signal.aborted, true);
  await assert.rejects(client.request({ path: '/api/new' }), safeError(503)); assert.equal(calls, 1);
});

test('actual loopback HTTP requests carry mutation markers and redirects never reach their target', async t => {
  const seen = []; let followed = 0;
  const server = http.createServer(async (request, reply) => {
    if (request.url === '/api/redirect') { reply.writeHead(302, { Location: '/api/target' }); reply.end(secret); return; }
    if (request.url === '/api/target') followed++;
    let body = ''; for await (const chunk of request) body += chunk;
    seen.push({ headers: request.headers, method: request.method, url: request.url, body });
    reply.writeHead(200, { 'Content-Type': 'application/json' }); reply.end(JSON.stringify({ okay: true }));
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const client = createAwiwHttpClient({ url: `http://127.0.0.1:${server.address().port}` }); t.after(() => client.close());
  assert.deepEqual(await client.request({ method: 'POST', path: '/api/settings', query: { q: 'safe text' }, body: { enabled: true } }), { okay: true });
  assert.equal(seen[0].headers['x-awiw-request'], '1'); assert.equal(seen[0].headers['content-type'], 'application/json');
  assert.equal(seen[0].url, '/api/settings?q=safe+text'); assert.deepEqual(JSON.parse(seen[0].body), { enabled: true });
  await assert.rejects(client.request({ path: '/api/redirect' }), safeError(502)); assert.equal(followed, 0);
});
