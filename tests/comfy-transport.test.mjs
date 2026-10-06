import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as delay } from 'node:timers/promises';
import { createComfyTransport, validateComfyUrl } from '../backend/comfy-transport.mjs';

async function fixture(t, handler, options = {}) {
  const requests = [], logs = [];
  const server = createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    const recorded = { method: req.method, path: req.url, headers: req.headers, body: Buffer.concat(chunks) };
    requests.push(recorded);
    handler(req, res, recorded);
  });
  await listenForFetch(server);
  const transport = createComfyTransport({ log: (...args) => logs.push(args), ...options });
  const environment = { id: 'mock-environment', url: `http://127.0.0.1:${server.address().port}/base///`, token: 'fixture-secret' };
  t.after(async () => { transport.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { ...transport, environment, requests, logs, server };
}

const json = (res, payload, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(payload)); };
const rejects = (promise, statusCode, message) => assert.rejects(promise, error => error.statusCode === statusCode && error.message === message);

test('URL validation keeps loopback, path normalization and unsafe address restrictions', async () => {
  assert.equal((await validateComfyUrl('http://127.0.0.1:8188/base///')).href, 'http://127.0.0.1:8188/base/');
  assert.equal((await validateComfyUrl('http://localhost:8188')).href, 'http://localhost:8188/');
  assert.equal((await validateComfyUrl('http://[::1]:8188')).href, 'http://[::1]:8188/');
  assert.equal((await validateComfyUrl('https://example.invalid/comfy', { resolveDns: false })).href, 'https://example.invalid/comfy/');
  for (const value of ['bad address', 'file:///private', 'ftp://localhost', 'http://user:secret@localhost', 'http://localhost/?token=x', 'http://localhost/#fragment']) await assert.rejects(validateComfyUrl(value), { statusCode: 400 });
  for (const value of ['http://169.254.169.254', 'http://metadata.google.internal', 'http://0.0.0.0', 'http://0.1.2.3', 'http://224.0.0.1', 'http://[::]', 'http://[fe80::1]', 'http://[ff02::1]', 'http://[::ffff:127.0.0.1]']) {
    await rejects(validateComfyUrl(value, { resolveDns: false }), 400, 'This network address cannot be used for a ComfyUI connection.');
  }
});

test('JSON transport preserves subpath, method, exact body, authentication and usage headers', async t => {
  const f = await fixture(t, (req, res, recorded) => json(res, { received: JSON.parse(recorded.body.toString()) }));
  const originalFetch = globalThis.fetch; let fetchCalls = 0;
  t.mock.method(globalThis, 'fetch', (...args) => { fetchCalls++; return originalFetch(...args); });
  const body = { prompt: { '1': { inputs: { text: '밤바다 "NaN"' } } }, client_id: 'client' };
  assert.deepEqual(await f.request(f.environment, '/prompt?mode=exact', { method: 'POST', body }), { received: body });
  assert.equal(f.requests[0].path, '/base/prompt?mode=exact');
  assert.equal(f.requests[0].method, 'POST');
  assert.equal(f.requests[0].headers.authorization, 'Bearer fixture-secret');
  assert.equal(f.requests[0].headers['comfy-usage-source'], 'AWIW-WEB');
  assert.equal(f.requests[0].headers['content-type'], 'application/json');
  assert.equal(f.requests[0].body.toString(), JSON.stringify(body));
  assert.equal(fetchCalls, 1, 'the default transport resolves the current fetch at request time');
  assert.deepEqual(f.logs, []);
});

test('binary and empty responses retain original bytes, MIME and empty object behavior', async t => {
  const bytes = Buffer.from([0, 137, 80, 255]);
  const f = await fixture(t, (req, res) => { if (req.url.endsWith('/empty')) { res.writeHead(204); res.end(); } else { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end(bytes); } });
  assert.deepEqual(await f.request(f.environment, 'view', { binary: true }), { buffer: bytes, type: 'image/png' });
  assert.deepEqual(await f.request(f.environment, 'empty'), {});
});

test('redirects are rejected without contacting the destination or forwarding credentials', async t => {
  const f = await fixture(t, (req, res) => { if (req.url.endsWith('/redirect')) { res.writeHead(302, { Location: '/redirect-target' }); res.end(); } else json(res, { leaked: true }); });
  await rejects(f.request(f.environment, 'redirect'), 502, 'ComfyUI redirected this request. Configure its final address directly.');
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].path, '/base/redirect');
  assert.deepEqual(f.logs, []);
});

test('upstream errors preserve status mapping, node details and one environment-scoped log', async t => {
  const details = { '2': { errors: ['Missing input'] } };
  const f = await fixture(t, (req, res) => {
    if (req.url.endsWith('/bad')) return json(res, { error: { message: 'Bad workflow' }, node_errors: details }, 400);
    if (req.url.endsWith('/structured')) return json(res, { error: { code: 'failure' } }, 500);
    res.writeHead(403, { 'Content-Type': 'text/plain' }); res.end('Forbidden');
  });
  await assert.rejects(f.request(f.environment, 'bad', { binary: true }), error => error.statusCode === 400 && error.upstreamStatus === 400 && error.message === 'Bad workflow' && assert.deepEqual(error.details, details) === undefined);
  await assert.rejects(f.request(f.environment, 'structured'), error => error.statusCode === 502 && error.upstreamStatus === 500 && error.message === '{"code":"failure"}');
  await assert.rejects(f.request(f.environment, 'denied'), error => error.statusCode === 502 && error.upstreamStatus === 403 && error.message === 'ComfyUI returned HTTP 403.');
  assert.deepEqual(f.logs, [['mock-environment', 'error', 'Bad workflow', details], ['mock-environment', 'error', '{"code":"failure"}', undefined], ['mock-environment', 'error', 'ComfyUI returned HTTP 403.', undefined]]);
});

test('invalid successful JSON and disconnected requests retain transport error semantics', async t => {
  const f = await fixture(t, (req, res) => { if (req.url.endsWith('/disconnect')) return req.socket.destroy(); res.end('invalid JSON'); });
  await rejects(f.request(f.environment, 'invalid'), 502, 'ComfyUI returned an invalid response.');
  await rejects(f.request(f.environment, 'disconnect'), 502, 'ComfyUI could not be reached at its configured address.');
  assert.deepEqual(f.logs, []);
});

test('advertised JSON and binary response limits reject before reading an oversized body', async t => {
  const f = await fixture(t, (req, res) => { const size = req.url.endsWith('/json') ? 20 * 1024 * 1024 + 1 : req.url.endsWith('/binary') ? 256 * 1024 * 1024 + 1 : 33; res.writeHead(200, { 'Content-Length': size }); res.end('{}'); });
  for (const [path, options] of [['json', {}], ['binary', { binary: true, maxBytes: 1024 ** 3 }], ['custom', { binary: true, maxBytes: 32 }]]) await rejects(f.request(f.environment, path, options), 502, 'The ComfyUI response is too large.');
});

test('chunked binary responses enforce caller limits while JSON ignores binary-only maxBytes', async t => {
  const f = await fixture(t, (req, res) => { if (req.url.endsWith('/chunks')) { res.writeHead(200); res.write(Buffer.alloc(8)); res.end(Buffer.alloc(8)); } else json(res, { text: 'a'.repeat(64) }); });
  await rejects(f.request(f.environment, 'chunks', { binary: true, maxBytes: 12 }), 502, 'The ComfyUI response is too large.');
  assert.deepEqual(await f.request(f.environment, 'json', { maxBytes: 1 }), { text: 'a'.repeat(64) });
});

test('multipart image uploads preserve allowed fields and generated boundary headers', async t => {
  const f = await fixture(t, (req, res) => json(res, { name: 'uploaded.png' }));
  const data = new FormData(); data.set('image', new Blob(['exact image bytes'], { type: 'image/png' }), 'upload.png'); data.set('type', 'input'); data.set('subfolder', 'awiw/edit'); data.set('overwrite', 'false');
  assert.deepEqual(await f.request(f.environment, 'upload/image', { method: 'POST', formData: data }), { name: 'uploaded.png' });
  assert.match(f.requests[0].headers['content-type'], /^multipart\/form-data; boundary=/);
  assert.equal(f.requests[0].headers.authorization, 'Bearer fixture-secret');
  assert.match(f.requests[0].body.toString(), /exact image bytes/);
  assert.match(f.requests[0].body.toString(), /name="subfolder"\r\n\r\nawiw\/edit/);
});

test('multipart rejects unsupported routes, fields, missing images and oversized data before HTTP', async t => {
  const f = await fixture(t, (req, res) => json(res, {}));
  const image = () => { const data = new FormData(); data.set('image', new Blob(['image']), 'input.png'); return data; };
  for (const [path, options] of [['other', { method: 'POST', formData: image() }], ['upload/image', { method: 'GET', formData: image() }], ['upload/image', { method: 'POST', body: {}, formData: image() }], ['upload/image', { method: 'POST', formData: {} }]]) await rejects(f.request(f.environment, path, options), 400, 'Only editing image uploads can use multipart requests.');
  const extra = image(); extra.set('unexpected', 'value');
  await rejects(f.request(f.environment, 'upload/image', { method: 'POST', formData: extra }), 400, 'Unexpected editing upload field.');
  const missing = new FormData(); missing.set('image', 'not a Blob');
  await rejects(f.request(f.environment, 'upload/image', { method: 'POST', formData: missing }), 413, 'The editing image is too large to upload.');
  const oversized = new FormData(), chunk = new Blob([Buffer.alloc(1024 * 1024)]); oversized.set('image', new Blob(Array(65).fill(chunk)), 'large.png');
  await rejects(f.request(f.environment, 'upload/image', { method: 'POST', formData: oversized }), 413, 'The editing image is too large to upload.');
  assert.equal(f.requests.length, 0);
});

test('JSON timeout aborts stalled requests while binary transfers use the separate timeout', async t => {
  const f = await fixture(t, (req, res) => { if (req.url.endsWith('/binary')) void delay(100).then(() => { if (!res.destroyed) { res.writeHead(200, { 'Content-Type': 'image/png' }); res.end('image'); } }); }, { requestTimeoutMs: 35, transferTimeoutMs: 1000 });
  await rejects(f.request(f.environment, 'stall'), 502, 'The ComfyUI request timed out.');
  assert.equal((await f.request(f.environment, 'binary', { binary: true })).buffer.toString(), 'image');
  assert.deepEqual(f.logs, []);
});

test('close aborts every in-flight response, is idempotent and rejects new requests', { timeout: 5000 }, async t => {
  let started; const ready = new Promise(resolve => { started = resolve; }); let count = 0;
  const f = await fixture(t, (req, res) => { res.writeHead(200); res.write('partial'); if (++count === 2) started(); });
  const first = rejects(f.request(f.environment, 'first', { binary: true }), 502, 'The ComfyUI request timed out.');
  const second = rejects(f.request(f.environment, 'second', { binary: true }), 502, 'The ComfyUI request timed out.');
  await ready; f.close(); f.close(); await Promise.all([first, second]);
  await rejects(f.request(f.environment, 'after-close'), 503, 'ComfyUI services are shutting down.');
  assert.equal(f.requests.length, 2);
});

test('owning lifecycle guard and shutdown during URL validation prevent any HTTP dispatch', async t => {
  let closing = true;
  const f = await fixture(t, (req, res) => json(res, {}), { isClosing: () => closing });
  await rejects(f.request(f.environment, 'already-closing'), 503, 'ComfyUI services are shutting down.');
  closing = false;
  const pending = f.request(f.environment, 'validation-race'); f.close();
  await rejects(pending, 503, 'ComfyUI services are shutting down.');
  assert.equal(f.requests.length, 0);
});
