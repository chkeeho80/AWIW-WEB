import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-comfy-health-'));
  const calls = [], releases = [];
  let body = { system: { comfyui_version: 'fixture' }, devices: [] }, code = 200, nextHeld = null, upgrades = 0;
  const server = http.createServer(async (req, res) => {
    let requestBody = ''; for await (const chunk of req) requestBody += chunk;
    calls.push({ url: req.url, method: req.method, headers: req.headers, body: requestBody });
    const held = nextHeld; nextHeld = null;
    if (held) { held.entered.resolve(); await held.release.promise; }
    res.writeHead(req.url === '/system_stats' ? code : 404, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify(body));
  });
  server.on('upgrade', (_req, socket) => { upgrades++; socket.destroy(); });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir: directory });
  t.after(async () => {
    releases.forEach(release => release.resolve()); await service.close();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    const child = relative(tmpdir(), directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(directory, { recursive: true, force: true });
  });
  const item = (await service.environments.save({ name: 'Health fixture', url: `http://127.0.0.1:${server.address().port}/`, token: 'fixture-token' })).item;
  const read = (id = item.id, method = 'GET') => service.handle({ method, path: `/api/comfy/environments/${encodeURIComponent(id)}/health` });
  return { service, item, calls, read, get upgrades() { return upgrades; },
    setResponse(value, status = 200) { body = value; code = status; },
    hold() { const held = { entered: defer(), release: defer() }; nextHeld = held; releases.push(held.release); return held; },
    stored: () => readFile(join(directory, 'comfy', 'state.json'), 'utf8'),
  };
}

test('health reads actual system_stats without changing stored connection, logs, jobs, workflows or opening a websocket', async t => {
  const f = await fixture(t), stored = await f.stored();
  const online = (await f.read()).data;
  assert.deepEqual(Object.keys(online).sort(), ['checkedAt', 'environmentId', 'status']);
  assert.equal(online.environmentId, f.item.id); assert.equal(online.status, 'online'); assert.ok(Number.isFinite(Date.parse(online.checkedAt)));
  f.setResponse({ system: 'Not ComfyUI', devices: [] }); assert.equal((await f.read()).data.status, 'offline');
  f.setResponse({ error: 'Provider unavailable' }, 503); assert.equal((await f.read()).data.status, 'offline');
  f.setResponse({ system: {}, devices: [] }); assert.equal((await f.read()).data.status, 'online');
  assert.ok(f.calls.every(call => call.url === '/system_stats' && call.method === 'GET' && call.body === ''
    && call.headers.authorization === 'Bearer fixture-token' && call.headers['comfy-usage-source'] === 'AWIW-WEB'));
  const current = f.service.environments.get(f.item.id);
  assert.equal(current.connection, 'unchecked'); assert.equal(current.checkedAt, null); assert.equal(current.websocket, false);
  assert.equal(f.upgrades, 0); assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 0);
  assert.equal(await f.stored(), stored);
});

test('health rejects writes and invalid or missing registrations before any provider request', async t => {
  const f = await fixture(t);
  await assert.rejects(f.read(f.item.id, 'POST'), error => error.statusCode === 405);
  await assert.rejects(f.read('missing'), error => error.statusCode === 404);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/environments/%E0%A4/health' }), error => error.statusCode === 400);
  assert.equal(f.calls.length, 0);
});

test('simultaneous health reads share one probe and late results cannot validate an edited or removed environment', async t => {
  const f = await fixture(t), held = f.hold();
  const first = f.read(), rejected = assert.rejects(first, error => error.statusCode === 409);
  await held.entered.promise; const second = f.read(), secondRejected = assert.rejects(second, error => error.statusCode === 409);
  await f.service.environments.save({ id: f.item.id, name: 'Renamed health fixture' });
  held.release.resolve(); await Promise.all([rejected, secondRejected]); assert.equal(f.calls.length, 1);
  assert.equal((await f.read()).data.status, 'online'); assert.equal(f.calls.length, 2);
  const removed = f.hold(), pending = f.read(), stale = assert.rejects(pending, error => error.statusCode === 409);
  await removed.entered.promise; await f.service.environments.remove(f.item.id); removed.release.resolve(); await stale;
  assert.deepEqual(f.service.environments.list(), []);
  assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 0);
});

test('shutdown aborts and drains a pending health probe without waiting for a provider response', async t => {
  const f = await fixture(t), held = f.hold();
  const pending = f.read(), rejected = assert.rejects(pending, error => error.statusCode === 503);
  await held.entered.promise; const started = performance.now();
  await f.service.close(); await rejected;
  assert.ok(performance.now() - started < 1500);
  await assert.rejects(f.read(), error => error.statusCode === 503);
});

test('an unresponsive health endpoint finishes at the short probe timeout and leaves no connection side effects', async t => {
  const f = await fixture(t), held = f.hold();
  const pending = f.read(); await held.entered.promise; const started = performance.now();
  assert.equal((await pending).data.status, 'offline');
  assert.ok(performance.now() - started < 4500);
  assert.equal(f.service.environments.get(f.item.id).connection, 'unchecked');
  assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 0);
});
