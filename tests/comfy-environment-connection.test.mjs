import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-environment-connection-'));
  const entered = defer(), release = defer(); let count = 0, fail = false;
  const server = http.createServer(async (req, res) => {
    if (req.url !== '/system_stats') { res.writeHead(404); res.end('{}'); return; }
    if (++count === 1) { entered.resolve(); await release.promise; }
    res.writeHead(fail && count === 1 ? 500 : 200, { 'Content-Type': 'application/json', Connection: 'close' });
    res.end(JSON.stringify(fail && count === 1 ? { error: 'stale provider failure' } : { system: { comfyui_version: 'test' }, devices: [] }));
  });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir: directory });
  t.after(async () => {
    release.resolve(); await service.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    const child = relative(tmpdir(), directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(directory, { recursive: true, force: true });
  });
  const url = `http://127.0.0.1:${server.address().port}/`;
  const item = (await service.environments.save({ name: 'Connection fixture', url, token: 'fixture-token' })).item;
  return { service, item, entered, release, fail() { fail = true; } };
}

test('late connection success cannot publish an old registration after a partial environment edit', async t => {
  const f = await fixture(t);
  const pending = f.service.execution.check(f.item.id);
  const rejected = assert.rejects(pending, error => error.statusCode === 409);
  await f.entered.promise;
  await f.service.environments.save({ id: f.item.id, name: 'Renamed connection' });
  f.release.resolve(); await rejected;
  const current = f.service.environments.get(f.item.id);
  assert.equal(current.name, 'Renamed connection'); assert.equal(current.connection, 'unchecked');
  assert.equal(current.hasToken, true); assert.equal(current.checkedAt, null);
  assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 0);
});

test('late provider failure cannot recreate a removed environment connection or its failure log', async t => {
  const f = await fixture(t); f.fail();
  const pending = f.service.execution.check(f.item.id);
  const rejected = assert.rejects(pending, error => error.statusCode === 409);
  await f.entered.promise; await f.service.environments.remove(f.item.id);
  f.release.resolve(); await rejected;
  assert.deepEqual(f.service.environments.list(), []);
  assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 0);
});

test('overlapping checks of one unchanged registration share a single probe and publish one status', async t => {
  const f = await fixture(t);
  const first = f.service.execution.check(f.item.id);
  await f.entered.promise; const second = f.service.execution.check(f.item.id);
  f.release.resolve(); const [one, two] = await Promise.all([first, second]);
  assert.equal(one.connection, 'connected'); assert.deepEqual(two, one);
  assert.deepEqual(f.service.environments.get(f.item.id), one);
  assert.equal((await f.service.execution.events({ environmentId: f.item.id })).items.length, 1);
});

test('shutdown cancels and drains an in-flight browser connection check without publishing its status', async t => {
  const f = await fixture(t);
  const pending = f.service.execution.check(f.item.id), rejected = assert.rejects(pending, error => error.statusCode === 409);
  await f.entered.promise; await f.service.close(); await rejected;
});

test('shutdown aborts a connection check held by the environment owner before draining that owner', async t => {
  const f = await fixture(t);
  const current = await f.service.environments.getSummary({ environmentId: f.item.id });
  const pending = f.service.environments.checkSummary({ environmentId: f.item.id, expectedRevision: current.revision });
  const rejected = assert.rejects(pending, error => error.statusCode === 409);
  await f.entered.promise;
  // The provider never replies until cleanup. Owner draining must first abort
  // its HTTP request, rather than wait for the transport timeout.
  const deadline = setTimeout(() => f.release.resolve(), 2000);
  t.after(() => clearTimeout(deadline));
  const started = performance.now();
  await f.service.close(); await rejected;
  assert.ok(performance.now() - started < 1500);
});
