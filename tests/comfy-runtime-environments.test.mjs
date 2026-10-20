import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyRuntimeEnvironmentReader } from '../backend/comfy-runtime-environments.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const row = (id, preferred = false) => ({ id, name: id, url: `http://127.0.0.1:${id === 'preferred' ? 8189 : 8188}/`,
  defaultForNewWork: preferred, executionBinding: { environmentId: id, identity: 'installation-' + id } });
const health = (id, status) => ({ environmentId: id, status, checkedAt: '2026-10-07T09:00:00.000Z' });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

test('a live registered runtime supplies new work while the saved default and historical bindings remain unchanged', async () => {
  const environments = [row('preferred', true), row('running')], original = structuredClone(environments);
  const read = createComfyRuntimeEnvironmentReader({ getEnvironments: () => environments,
    publicEnvironment: value => structuredClone(value), readHealth: id => health(id, id === 'running' ? 'online' : 'offline') });
  const rows = await read();
  assert.equal(rows.find(value => value.currentForNewWork).id, 'running');
  assert.equal(rows[0].defaultForNewWork, true); assert.equal(rows[1].defaultForNewWork, false);
  assert.equal(rows[0].runtimeState, 'offline'); assert.equal(rows[1].runtimeState, 'ready');
  assert.equal(rows[1].runtimeCheckedAt, '2026-10-07T09:00:00.000Z');
  assert.deepEqual(rows[0].executionBinding, original[0].executionBinding);
  assert.deepEqual(environments, original);
});

test('a reachable default wins among live registrations and no offline registration is marked current', async () => {
  const environments = [row('running'), row('preferred', true)]; let online = true;
  const read = createComfyRuntimeEnvironmentReader({ getEnvironments: () => environments,
    publicEnvironment: value => value, readHealth: id => health(id, online ? 'online' : 'offline'), cacheMs: 0 });
  assert.equal((await read()).find(value => value.currentForNewWork).id, 'preferred');
  online = false;
  assert.ok((await read()).every(value => !value.currentForNewWork && value.runtimeState === 'offline'));
});

test('simultaneous consumers share short runtime observations and an expired success cannot survive a failed refresh', async () => {
  const environments = [row('running')], first = deferred(); let clock = 0, calls = 0, answer = first.promise;
  const read = createComfyRuntimeEnvironmentReader({ getEnvironments: () => environments,
    publicEnvironment: value => value, now: () => clock, cacheMs: 2000,
    readHealth: () => { calls++; return answer; } });
  const one = read(), two = read(); first.resolve(health('running', 'online'));
  assert.equal((await one)[0].currentForNewWork, true); await two; assert.equal(calls, 1);
  clock = 1999; await read(); assert.equal(calls, 1);
  clock = 2000; answer = health('running', 'offline');
  const offline = await read(); assert.equal(calls, 2);
  assert.equal(offline[0].runtimeState, 'offline'); assert.equal(offline[0].currentForNewWork, false);
  clock = 4000; answer = Promise.reject(new Error('Probe unavailable'));
  await assert.rejects(read(), /Probe unavailable/);
  answer = health('running', 'online'); assert.equal((await read())[0].currentForNewWork, true);
  assert.equal(calls, 4, 'Failed observations do not fall back to an older cached result.');
});

test('editing or removing a registration during a runtime probe cannot mark its replacement ready', async () => {
  let environments = [row('running')], answer = deferred();
  const read = createComfyRuntimeEnvironmentReader({ getEnvironments: () => environments,
    publicEnvironment: value => value, readHealth: () => answer.promise });
  const pending = read(); environments = [{ ...environments[0], url: 'http://127.0.0.1:8190/' }];
  answer.resolve(health('running', 'online'));
  await assert.rejects(pending, error => error.statusCode === 409);
  answer = deferred(); const next = read(); answer.resolve(health('running', 'offline'));
  assert.equal((await next)[0].currentForNewWork, false);
  answer = deferred(); environments = [{ ...environments[0], name: 'Changed again' }];
  const removed = read(); environments = []; answer.resolve(health('running', 'online'));
  await assert.rejects(removed, error => error.statusCode === 409);
  assert.deepEqual(await read(), []);
});

test('the Comfy registration HTTP catalog probes registered servers without rewriting defaults or creating connection side effects', async t => {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs');
  const directory = await mkdtemp(join(parent, 'awiw-comfy-runtime-list-'));
  const calls = [], servers = []; let service, preferred;
  for (const online of [false, true]) {
    const server = http.createServer((request, response) => {
      calls.push({ url: request.url, online });
      response.writeHead(online ? 200 : 503, { 'Content-Type': 'application/json', Connection: 'close' });
      response.end(JSON.stringify(online ? { system: { comfyui_version: 'fixture' }, devices: [] } : { error: 'Stopped fixture' }));
    });
    server.on('upgrade', () => assert.fail('Runtime discovery must not open a Comfy websocket.'));
    servers.push(server); await listenForFetch(server);
  }
  t.after(async () => {
    await service?.close();
    for (const server of servers) { server.closeAllConnections(); await new Promise(done => server.close(done)); }
    const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(directory, { recursive: true, force: true });
  });
  service = await createComfyService({ dataDir: directory });
  const saved = [];
  for (const [index, server] of servers.entries()) saved.push((await service.environments.save({ name: 'Registered ' + index,
    url: `http://127.0.0.1:${server.address().port}/` })).item);
  preferred = saved[0].id;
  service.attachExecutionManager({ refresh: async () => {},
    selection: () => ({ environment: { adapterId: 'comfy', environmentId: preferred } }),
    bindingForEnvironment: ({ environmentId }) => ({ adapterId: 'comfy', environmentId, identity: 'recorded-' + environmentId }) });
  const file = join(directory, 'comfy', 'state.json'), before = await readFile(file, 'utf8');
  const list = () => service.handle({ method: 'GET', path: '/api/comfy/environments' });
  const first = (await list()).data.items;
  assert.equal(first.find(value => value.currentForNewWork).id, saved[1].id);
  assert.equal(first.find(value => value.defaultForNewWork).id, preferred);
  assert.ok(first.every(value => value.connection === 'unchecked' && !value.websocket));
  assert.ok(first.every(value => value.executionBinding.identity === 'recorded-' + value.id));
  await list(); assert.equal(calls.length, 2); assert.ok(calls.every(value => value.url === '/system_stats'));
  assert.equal(await readFile(file, 'utf8'), before);
  assert.deepEqual((await service.execution.events({ environmentId: preferred })).items, []);
});
