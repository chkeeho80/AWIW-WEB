import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer, request as httpRequest } from 'node:http';
import { connect } from 'node:net';
import { once } from 'node:events';
import { createHttpLifecycle } from '../backend/http-lifecycle.mjs';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
async function listening(t, handler, options = {}) {
  let lifecycle;
  const server = createServer((request, response) => lifecycle.track(request, response, signal => handler(request, response, signal)));
  lifecycle = createHttpLifecycle(server, { graceMs: 30, diagnosticMs: 5_000, onDiagnostic() {}, ...options });
  t.after(() => lifecycle.drain());
  await listenForFetch(server);
  return { server, lifecycle, port: server.address().port };
}

test('HTTP drain closes idle keep-alive connections and shares its completion', async t => {
  const { lifecycle, server, port } = await listening(t, (_, response) => response.end('ready'));
  assert.equal(await (await fetch(`http://127.0.0.1:${port}/api/health`)).text(), 'ready');
  lifecycle.stop();
  const closing = lifecycle.drain();
  assert.equal(lifecycle.drain(), closing);
  await closing;
  assert.equal(server.listening, false);
  assert.deepEqual(lifecycle.snapshot(), []);
});

test('stalled responses are disconnected but handler finalizers drain before stores may close', async t => {
  const entered = deferred(), finalized = deferred(), diagnostics = [];
  let signal;
  const { lifecycle, port } = await listening(t, async (request, response, requestSignal) => {
    signal = requestSignal;
    response.writeHead(200); response.write('partial');
    entered.resolve();
    await once(response, 'close');
    // A media handler can still be closing its FileHandle after socket close.
    await finalized.promise;
  }, { onDiagnostic: details => diagnostics.push(details) });
  const client = httpRequest(`http://127.0.0.1:${port}/api/video?token=private`, response => response.resume());
  client.on('error', () => {}); client.end();
  t.after(() => client.destroy());
  await entered.promise;
  let finished = false;
  const closing = lifecycle.drain().then(() => { finished = true; });
  await once(signal, 'abort');
  assert.equal(finished, false);
  assert.equal(lifecycle.snapshot()[0].handlerPending, true);
  assert.equal(diagnostics[0].activeRequests[0].path, '/api/video');
  assert.ok(!JSON.stringify(diagnostics).includes('private'));
  finalized.resolve();
  await closing;
  assert.deepEqual(lifecycle.snapshot(), []);
});

test('incomplete uploads and pre-header connections cannot keep the server alive', async t => {
  const entered = deferred();
  const { lifecycle, port } = await listening(t, async (request, response) => {
    entered.resolve();
    try { for await (const chunk of request) void chunk; response.end(); } catch { /* disconnected upload */ }
  });
  const upload = connect(port, '127.0.0.1'), preHeader = connect(port, '127.0.0.1');
  upload.on('error', () => {}); preHeader.on('error', () => {});
  t.after(() => { upload.destroy(); preHeader.destroy(); });
  await Promise.all([once(upload, 'connect'), once(preHeader, 'connect')]);
  const disconnected = Promise.all([once(upload, 'close'), once(preHeader, 'close')]);
  upload.write('POST /api/save HTTP/1.1\r\nHost: localhost\r\nContent-Length: 10000\r\n\r\n{');
  preHeader.write('GET /');
  await entered.promise;
  await lifecycle.drain();
  await disconnected;
  assert.deepEqual(lifecycle.snapshot(), []);
});

test('a client disconnect does not erase the accepted mutation handler from the drain', async t => {
  const entered = deferred(), commit = deferred();
  let committed = false;
  const { lifecycle, port } = await listening(t, async (_, response) => {
    entered.resolve();
    await commit.promise;
    committed = true;
    if (!response.destroyed) response.end('saved');
  });
  const client = httpRequest({ host: '127.0.0.1', port, path: '/api/asset-moves/commit', method: 'POST' });
  client.on('error', () => {}); client.end();
  t.after(() => client.destroy());
  await entered.promise;
  const disconnected = new Promise(resolve => client.once('close', resolve)); client.destroy(); await disconnected;
  let drained = false;
  const closing = lifecycle.drain().then(() => { drained = true; });
  assert.equal(drained, false);
  assert.equal(lifecycle.snapshot().length, 1);
  commit.resolve(); await closing;
  assert.equal(committed, true);
  assert.deepEqual(lifecycle.snapshot(), []);
});

test('handler failure releases its socket and repeated shutdown diagnostics cannot throw', async t => {
  const entered = deferred(), fail = deferred();
  const { lifecycle, port } = await listening(t, async () => {
    entered.resolve(); await fail.promise; throw new Error('request finalizer failure');
  }, { onDiagnostic() { throw new Error('unavailable logger'); } });
  const client = httpRequest(`http://127.0.0.1:${port}/api/failing`);
  client.on('error', () => {}); client.end();
  t.after(() => client.destroy());
  await entered.promise;
  const closing = lifecycle.drain(); fail.resolve(); await closing;
  assert.deepEqual(lifecycle.snapshot(), []);
});
