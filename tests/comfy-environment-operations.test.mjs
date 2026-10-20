import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rename, rm, appendFile, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyCatalog } from '../backend/comfy-catalog.mjs';
import { createComfyStateCommit } from '../backend/comfy-state-commit.mjs';
import { createAtomicStateStore } from '../backend/atomic-state-store.mjs';
import { inspectComfyInstallation } from '../backend/comfy-inspection.mjs';
import { createComfyEnvironmentMcpHttpHandler } from '../backend/comfy-environment-mcp-http.mjs';

const status = code => error => error.statusCode === code;
const deferred = () => { let resolveWait; const promise = new Promise(done => { resolveWait = done; }); return { promise, resolve: resolveWait }; };
const fixedTime = Date.parse('2026-10-02T00:00:00.000Z');
async function fixture(t, { seeded = true } = {}) {
  const base = await mkdtemp(join(tmpdir(), 'awiw-environment-owner-')), root = join(base, 'ComfyUI'), python = join(base, 'fixture-python.exe');
  await mkdir(join(root, 'custom_nodes'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# No fixture installation is executed.');
  await writeFile(join(root, 'comfyui_version.py'), '__version__ = "fixture-1"');
  await writeFile(join(root, 'start.bat'), 'PRIVATE_SCRIPT_DO_NOT_EXECUTE');
  await writeFile(python, 'This selected executable is only inspected as a file.');
  const original = { id: randomUUID(), clientId: 'PRIVATE_CLIENT', token: 'PRIVATE_TOKEN', name: 'Saved installation',
    root, python, url: 'http://127.0.0.1:8188/', createdAt: '2026-10-01T00:00:00.000Z', kind: 'retained-kind' };
  const state = { environments: seeded ? [original] : [], workflows: [{ id: 'keep-workflow', prompt: { '1': { class_type: 'Fixture', inputs: {} } } }],
    jobs: [{ id: 'keep-history', environmentId: original.id, status: 'complete' }] };
  const statePath = join(base, 'state.json'); await writeFile(statePath, JSON.stringify(state, null, 2));
  const live = new Map(), observers = [], owners = [];
  let failure = false, beforeWrite = null, inspector = inspectComfyInstallation, clock = fixedTime, externalBusy = false, writes = 0, inspections = 0;
  let checker = async item => { live.set(item.id, { connection: 'disconnected', checkedAt: new Date(clock).toISOString(), error: 'PRIVATE_CONNECTION_ERROR', websocket: false }); };
  const store = createAtomicStateStore({ path: statePath, initialState: state, fs: {
    async writeFile(path, bytes, options) {
      writes++; if (beforeWrite) await beforeWrite(JSON.parse(bytes));
      if (failure) throw Object.assign(new Error('PRIVATE_DISK_ERROR'), { code: 'ENOSPC' });
      await writeFile(path, bytes, options);
    }, rename,
  } });
  const bridge = createComfyStateCommit({ getState: () => state, initialCommitted: structuredClone(state),
    saveSnapshot: candidate => store.save(candidate) });
  function owner() {
    const catalog = createComfyCatalog({ getState: () => state, save: bridge.save, commitEnvironments: bridge.commitEnvironments,
      getEnvironment: id => state.environments.find(row => row.id === id),
      publicEnvironment: item => { const { token, clientId, ...value } = item; return { ...value, ...live.get(item.id), hasToken: Boolean(token) }; },
      live, isEnvironmentBusy: () => externalBusy, onEnvironmentRegistered: item => observers.push(item),
      setupInstallationInspector: input => { inspections++; return inspector(input); },
      setupSystemInspector: async () => ({ platform: process.platform, arch: process.arch, cpu: { name: 'Fixture CPU', cores: 8 },
        memory: { totalBytes: 16 * 1024 ** 3 }, gpus: [{ name: 'Fixture GPU', vendor: 'nvidia', vramBytes: null, driverVersion: null }],
        storage: { path: base, totalBytes: 100, freeBytes: 20 }, recommendation: { private: 'PRIVATE_SYSTEM_GUIDE' },
        issues: [{ code: 'gpu-memory-unavailable', message: 'PRIVATE_SYSTEM_ERROR' }] }),
      checkEnvironment: item => checker(item),
      now: () => clock,
    }); owners.push(catalog); return catalog;
  }
  const catalog = owner(), operations = catalog.environments;
  t.after(async () => {
    await Promise.all(owners.map(item => item.close())); await bridge.flush(); await store.flush();
    assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep)); assert.ok(base.includes('awiw-environment-owner-'));
    await rm(base, { recursive: true, force: true });
  });
  return { base, root, python, original, state, statePath, live, observers, catalog, operations, bridge, owner,
    disk: async () => JSON.parse(await readFile(statePath, 'utf8')),
    setFailure: value => { failure = value; }, setBeforeWrite: value => { beforeWrite = value; },
    setInspector: value => { inspector = value; }, setCheck: value => { checker = value; }, setClock: value => { clock = value; }, setBusy: value => { externalBusy = value; },
    get writes() { return writes; }, get inspections() { return inspections; },
  };
}
const get = f => f.operations.getSummary({ environmentId: f.original.id });
async function review(f) { return f.operations.inspectSummary({ path: f.root, python: f.python }); }
const creation = (item, extras = {}) => ({ mode: 'create', reviewId: item.reviewId, reviewDigest: item.reviewDigest,
  expectedCatalogRevision: item.catalogRevision, requestId: randomUUID(), name: 'New local installation', port: 8189, ...extras });

test('legacy partial edits preserve paths, private identity and unrelated registry state until durable publication', async t => {
  const f = await fixture(t), old = structuredClone(f.original), entered = deferred(), gate = deferred();
  t.after(() => gate.resolve()); f.setBeforeWrite(async () => { entered.resolve(); await gate.promise; });
  const saving = f.operations.save({ id: old.id, name: 'Renamed only' });
  await entered.promise;
  assert.equal(f.catalog.environmentBusy(old.id), true); assert.deepEqual(f.state.environments[0], old);
  assert.deepEqual((await f.disk()).environments[0], old);
  await assert.rejects(f.operations.save({ id: old.id, name: 'Overlapping edit' }), status(409));
  await assert.rejects(f.operations.remove(old.id), status(409));
  gate.resolve(); assert.equal((await saving).created, false);
  assert.deepEqual(f.state.environments[0], { ...old, name: 'Renamed only' });
  assert.deepEqual((await f.disk()).environments, f.state.environments);
  await f.operations.save({ id: old.id, root: '', python: '', token: '' });
  assert.equal(f.state.environments[0].root, ''); assert.equal(f.state.environments[0].python, ''); assert.equal(f.state.environments[0].token, '');
  assert.equal(f.state.environments[0].clientId, old.clientId); assert.equal(f.state.environments[0].createdAt, old.createdAt);
  assert.equal(f.state.jobs[0].id, 'keep-history'); assert.equal(f.state.workflows[0].id, 'keep-workflow');
});

test('public registration cannot forge managed storage ownership and replacement removes trusted ownership', async t => {
  const f = await fixture(t, { seeded: false });
  const setup = { managed: true, origin: 'awiw', installationId: 'trusted-install' };
  const registration = { root: f.root, python: f.python, name: 'External fixture', setup, ownership: 'internal' };
  const external = await f.operations.registerLocal(registration);
  assert.equal(external.item.setup, undefined);assert.equal(f.state.environments[0].setup, undefined);
  const owned = await f.operations.registerLocal({ ...registration, id: external.item.id }, { setup });
  assert.deepEqual(owned.item.setup, setup);
  await f.operations.save({ id: owned.item.id, name: 'Renamed owned', setup: { managed: false, installationId: 'forged' } });
  assert.deepEqual(f.state.environments[0].setup, setup);
  const replacementPython = join(f.base, 'replacement-python.exe');await writeFile(replacementPython, 'Inspected fixture only');
  const replaced = await f.operations.registerLocal({ ...registration, id: owned.item.id, python: replacementPython });
  assert.equal(replaced.item.id, owned.item.id);assert.equal(replaced.item.setup, undefined);
  assert.equal((await f.disk()).environments[0].setup, undefined);
});

test('failed create, edit and removal preserve catalog memory, connections, callbacks and the committed file', async t => {
  const f = await fixture(t), old = structuredClone(f.state), bytes = await readFile(f.statePath, 'utf8');
  let closed = 0; f.live.set(f.original.id, { ws: { close() { closed++; } } }); f.setFailure(true);
  for (const operation of [() => f.operations.save({ name: 'Failed create', url: 'http://127.0.0.1:8189/' }),
    () => f.operations.save({ id: f.original.id, name: 'Failed edit' }), () => f.operations.remove(f.original.id)]) {
    await assert.rejects(operation(), { code: 'ENOSPC' }); assert.deepEqual(f.state, old);
    assert.equal(await readFile(f.statePath, 'utf8'), bytes); assert.equal(closed, 0); assert.equal(f.observers.length, 0);
  }
  f.setFailure(false); await f.operations.remove(f.original.id);
  assert.equal(closed, 1); assert.equal(f.live.has(f.original.id), false); assert.equal(f.state.jobs.length, 1);
});

test('simultaneous registrations re-inspect in one queue and cannot register the same canonical installation twice', async t => {
  const f = await fixture(t, { seeded: false }), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  const alias = join(f.base, 'installation-alias'); await symlink(f.root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  let scans = 0; f.setInspector(async input => { scans++; if (scans === 1) { entered.resolve(); await gate.promise; } return inspectComfyInstallation(input); });
  const first = f.operations.registerLocal({ root: f.root, python: f.python, name: 'First' }); await entered.promise;
  const second = f.operations.registerLocal({ root: alias, python: f.python, name: 'Second' });
  gate.resolve(); const results = await Promise.allSettled([first, second]);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].reason.statusCode, 409);
  assert.equal(scans, 2); assert.equal(f.state.environments.length, 1); assert.equal((await f.disk()).environments.length, 1);
});

test('pending registration reserves an existing environment before inspection and drains across owner close', async t => {
  const f = await fixture(t), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  f.setInspector(async input => { entered.resolve(); await gate.promise; return inspectComfyInstallation(input); });
  const registering = f.operations.registerLocal({ id: f.original.id, root: f.root, python: f.python, name: 'Admitted before close' });
  await entered.promise; assert.equal(f.catalog.environmentBusy(f.original.id), true);
  const closing = f.catalog.close(); assert.equal(f.catalog.close(), closing); let finished = false; closing.then(() => { finished = true; });
  await assert.rejects(f.operations.save({ id: f.original.id, name: 'After close' }), status(503));
  assert.throws(() => f.operations.list(), status(503)); await Promise.resolve(); assert.equal(finished, false);
  gate.resolve(); assert.equal((await registering).item.name, 'Admitted before close'); await closing;
  assert.equal((await f.disk()).environments[0].name, 'Admitted before close');
});

test('private identity or catalog changes during inspection invalidate a pending edit before writing', async t => {
  const f = await fixture(t), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  f.setInspector(async input => { entered.resolve(); await gate.promise; return inspectComfyInstallation(input); });
  const saving = f.operations.registerLocal({ id: f.original.id, root: f.root, python: f.python, name: 'Stale' });
  await entered.promise; f.state.environments[0] = { ...f.original, token: 'Externally replaced token' }; gate.resolve();
  await assert.rejects(saving, status(409)); assert.equal(f.writes, 0); assert.equal(f.observers.length, 0);
  assert.equal((await f.disk()).environments[0].token, 'PRIVATE_TOKEN');
});

test('bounded get/check/system summaries expose no paths, credentials, raw errors, scripts or recommendation', async t => {
  const f = await fixture(t), before = await get(f);
  const checked = await f.operations.checkSummary({ environmentId: f.original.id, expectedRevision: before.revision });
  assert.equal(checked.connection, 'disconnected'); assert.equal(checked.hasError, true); assert.equal(checked.revision, before.revision);
  const system = await f.operations.systemSummary({}), inspected = await review(f);
  for (const value of [before, checked, system, inspected]) {
    const text = JSON.stringify(value); assert.ok(Buffer.byteLength(text) < 32 * 1024);
    for (const privateText of [f.base, 'PRIVATE_TOKEN', 'PRIVATE_CLIENT', 'PRIVATE_SCRIPT', 'PRIVATE_SYSTEM', 'PRIVATE_CONNECTION'])
      assert.equal(text.includes(privateText), false);
  }
  assert.equal(inspected.installation.scriptCount, 1); assert.equal(inspected.installation.hasPython, true);
  assert.equal(system.storage.path, undefined); assert.equal(system.recommendation, undefined);
  assert.equal(f.writes, 0);
});

test('connection checks are observations while runtime actions remain busy and accepted checks drain during close', async t => {
  const f = await fixture(t), before = await get(f), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  f.setBusy(true); f.setCheck(async () => { entered.resolve(); await gate.promise; });
  const checking = f.operations.checkSummary({ environmentId: f.original.id, expectedRevision: before.revision });
  await entered.promise; assert.equal(f.catalog.environmentBusy(f.original.id), false);
  await assert.rejects(f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: before.revision, settings: { name: 'Busy' } }), status(409));
  const closing = f.catalog.close(); let finished = false; closing.then(() => { finished = true; });
  await Promise.resolve(); assert.equal(finished, false);
  await assert.rejects(f.operations.checkSummary({ environmentId: f.original.id, expectedRevision: before.revision }), status(503));
  gate.resolve(); assert.equal((await checking).revision, before.revision); await closing; assert.equal(f.writes, 0);
});

test('a connection observation rejects a private environment replacement during its awaited probe', async t => {
  const f = await fixture(t), before = await get(f), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  f.setCheck(async () => { entered.resolve(); await gate.promise; });
  const checking = f.operations.checkSummary({ environmentId: f.original.id, expectedRevision: before.revision });
  await entered.promise; f.state.environments[0] = { ...f.original, token: 'Replaced while checking' }; gate.resolve();
  await assert.rejects(checking, status(409)); assert.equal(f.writes, 0);
});

test('safe inspections and registration rechecks enforce local paths without changing browser inspection defaults', async t => {
  const f = await fixture(t, { seeded: false }), calls = [];
  f.setInspector(async input => { calls.push(input); return inspectComfyInstallation(input); });
  await f.operations.inspectInstallation({ path: f.root, python: f.python });
  assert.equal(calls[0].localOnly, undefined);
  const inspected = await review(f); await f.operations.registerSummary(creation(inspected));
  assert.equal(calls[1].localOnly, true); assert.equal(calls[2].localOnly, true);
  assert.equal(Object.hasOwn(inspected, 'localOnly'), false);
});

test('files disappearing between inspection and review identity produce a fixed error without private paths', async t => {
  const f = await fixture(t);
  f.setInspector(async input => { const result = await inspectComfyInstallation(input); await rm(f.python); return result; });
  await assert.rejects(review(f), error => error.statusCode === 409 && !error.message.includes(f.base)
    && error.message === 'The inspected installation became unavailable. Inspect it again.');
  assert.equal(f.writes, 0);
});

test('safe name and exact local port edits preserve retained fields and reject stale private/catalog revisions', async t => {
  const f = await fixture(t), before = await get(f), old = structuredClone(f.original);
  const edited = await f.operations.updateSummary({ environmentId: old.id, expectedRevision: before.revision, settings: { name: 'Safe rename', port: 8190 } });
  assert.equal(edited.endpoint.port, 8190); assert.equal(edited.hasToken, true);
  for (const key of ['clientId', 'token', 'root', 'python', 'kind', 'createdAt']) assert.equal(f.state.environments[0][key], old[key]);
  await assert.rejects(f.operations.updateSummary({ environmentId: old.id, expectedRevision: before.revision, settings: { name: 'Stale' } }), status(409));
  f.state.environments[0].token = 'Different private token';
  await assert.rejects(f.operations.removeSummary({ environmentId: old.id, expectedRevision: edited.revision }), status(409));
  const refreshed = await get(f); f.state.environments.push({ ...old, id: randomUUID(), name: 'Unrelated registration' });
  await assert.rejects(f.operations.checkSummary({ environmentId: old.id, expectedRevision: refreshed.revision }), status(409));
});

test('remote rename preserves URL/token without a probe while remote or prefixed port edits are rejected', async t => {
  const f = await fixture(t); f.state.environments[0].url = 'https://unresolved-fixture.invalid/prefix/';
  const before = await get(f), edited = await f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: before.revision, settings: { name: 'Remote renamed' } });
  assert.equal(edited.local, false); assert.equal(edited.hasToken, true); assert.equal(f.state.environments[0].url, 'https://unresolved-fixture.invalid/prefix/');
  await assert.rejects(f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: edited.revision, settings: { port: 8190 } }), status(400));
  f.state.environments[0].url = 'http://127.0.0.1:8188/prefix/';
  await assert.rejects(f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: (await get(f)).revision, settings: { port: 8190 } }), status(400));
});

test('strict safe fields reject hidden edits, malformed identities and nested getters without evaluating hooks', async t => {
  const f = await fixture(t), before = await get(f); let hooks = 0;
  const dangerous = {}; Object.defineProperty(dangerous, 'name', { enumerable: true, get() { hooks++; return 'Evaluated'; } });
  for (const settings of [{ token: 'inject' }, { root: f.root }, { python: f.python }, {}, { port: '8188' }, { name: '\u200bhidden' }, { name: '\ud800' }, dangerous, Object.create({ name: 'Inherited' })])
    await assert.rejects(f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: before.revision, settings }), status(400));
  for (const environmentId of ['constructor', '../escape', 'hasOwnProperty', 123]) {
    await assert.rejects(f.operations.getSummary({ environmentId }), status(typeof environmentId === 'string' && !environmentId.includes('/') ? 404 : 400));
  }
  assert.equal(hooks, 0); assert.equal(f.writes, 0);
  f.state.environments[0].name = { private: 'PRIVATE_MALFORMED', data: 'x'.repeat(100000) };
  await assert.rejects(get(f), status(502));
});

test('inspected registration uses a durable caller UUID and repeat recovery cannot create another environment', async t => {
  const f = await fixture(t, { seeded: false }), inspected = await review(f), input = creation(inspected);
  const registered = await f.operations.registerSummary(input);
  assert.equal(registered.environmentId, input.requestId); assert.equal(registered.hasToken, false); assert.equal(registered.local, true);
  assert.equal(f.state.environments.length, 1); assert.equal((await f.disk()).environments[0].id, input.requestId);
  await assert.rejects(f.operations.registerSummary(input), status(409));
  assert.deepEqual(await f.owner().environments.getSummary({ environmentId: input.requestId }), registered);
  await assert.rejects(f.operations.registerSummary({ ...input, requestId: randomUUID() }), status(409));
  const receipt = await f.operations.removeSummary({ environmentId: input.requestId, expectedRevision: registered.revision });
  assert.equal(receipt.removed, true); assert.notEqual(receipt.catalogRevision, registered.catalogRevision);
  assert.equal(f.state.workflows.length, 1); assert.equal(f.state.jobs.length, 1);
});

test('registration update reuses the original record and preserves its private token and creation identity', async t => {
  const f = await fixture(t), inspected = await review(f), before = await get(f);
  const registered = await f.operations.registerSummary({ mode: 'update', reviewId: inspected.reviewId, reviewDigest: inspected.reviewDigest,
    expectedCatalogRevision: inspected.catalogRevision, environmentId: f.original.id, expectedRevision: before.revision, name: 'Reviewed update', port: 8195 });
  assert.equal(registered.hasToken, true); assert.equal(registered.endpoint.port, 8195);
  assert.equal(f.state.environments[0].clientId, 'PRIVATE_CLIENT'); assert.equal(f.state.environments[0].createdAt, before.createdAt);
  assert.equal(f.state.environments.length, 1);
});

test('review TTL, capacity, catalog changes and Python file replacement require a fresh inspection', async t => {
  const f = await fixture(t, { seeded: false }), expired = await review(f);
  f.setClock(fixedTime + 600001); await assert.rejects(f.operations.registerSummary(creation(expired)), status(409));
  const changed = await review(f); await appendFile(f.python, 'Changed executable identity');
  await assert.rejects(f.operations.registerSummary(creation(changed)), status(409));
  const current = await review(f); await f.operations.save({ name: 'Different registry row', url: 'http://127.0.0.1:9000/' });
  await assert.rejects(f.operations.registerSummary(creation(current)), status(409));
  f.setClock(fixedTime + 1200002);
  for (let index = 0; index < 24; index++) await review(f);
  await assert.rejects(review(f), status(429));
});

test('network, device, drive-relative and control paths are rejected before inspection, including poisoned canonical results', async t => {
  const f = await fixture(t);
  for (const path of ['relative', '\\\\server\\share\\ComfyUI', '\\\\?\\C:\\ComfyUI', '//server/share', f.root + '\u200b', f.root + '\0', ...(process.platform === 'win32' ? ['/rooted', '\\rooted', 'C:relative'] : [])])
    await assert.rejects(f.operations.inspectSummary({ path }), status(400));
  assert.equal(f.inspections, 0);
  f.setInspector(async () => ({ root: '\\\\server\\share\\ComfyUI', installationType: 'manual', python: { exists: false }, customNodes: { total: 0 } }));
  await assert.rejects(review(f), status(400)); assert.equal(f.writes, 0);
});

test('review expiration during storage restores the exact committed checkpoint and publishes no registration', async t => {
  const f = await fixture(t, { seeded: false }), inspected = await review(f), input = creation(inspected);
  const before = await readFile(f.statePath, 'utf8'), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  let calls = 0; f.setBeforeWrite(async () => { if (++calls === 1) { entered.resolve(); await gate.promise; } });
  const registering = f.operations.registerSummary(input); await entered.promise;
  f.setClock(fixedTime + 600001); gate.resolve(); await assert.rejects(registering, status(409));
  assert.equal(await readFile(f.statePath, 'utf8'), before); assert.equal(f.state.environments.length, 0); assert.equal(f.observers.length, 0);
  await assert.rejects(f.operations.getSummary({ environmentId: input.requestId }), status(404));
});

test('a failed reviewed registration retains its review and durable UUID for an explicit retry', async t => {
  const f = await fixture(t, { seeded: false }), inspected = await review(f), input = creation(inspected);
  const before = await readFile(f.statePath, 'utf8'); f.setFailure(true);
  await assert.rejects(f.operations.registerSummary(input), { code: 'ENOSPC' });
  assert.equal(f.state.environments.length, 0); assert.equal(await readFile(f.statePath, 'utf8'), before); assert.equal(f.observers.length, 0);
  await assert.rejects(f.operations.getSummary({ environmentId: input.requestId }), status(404));
  f.setFailure(false); const result = await f.operations.registerSummary(input);
  assert.equal(result.environmentId, input.requestId); assert.equal((await f.disk()).environments.length, 1);
});

test('a private identity replacement while a candidate is being stored rolls back before socket cleanup or publication', async t => {
  const f = await fixture(t), before = await readFile(f.statePath, 'utf8'), entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  let calls = 0, socketsClosed = 0; f.live.set(f.original.id, { ws: { close() { socketsClosed++; } } });
  f.setBeforeWrite(async () => { if (++calls === 1) { entered.resolve(); await gate.promise; } });
  const saving = f.operations.save({ id: f.original.id, name: 'Stale candidate' }); await entered.promise;
  f.state.environments[0] = { ...f.original, clientId: 'Replaced private client ID' }; gate.resolve();
  await assert.rejects(saving, status(409)); assert.equal(await readFile(f.statePath, 'utf8'), before);
  assert.equal(f.state.environments[0].name, 'Saved installation'); assert.equal(f.state.environments[0].clientId, 'Replaced private client ID');
  assert.equal(f.observers.length, 0); assert.equal(socketsClosed, 0);
});

test('safe HTTP routes enforce exact method, query, data-descriptor body and route-owned environment selection', async t => {
  const f = await fixture(t), handler = createComfyEnvironmentMcpHttpHandler({ operations: f.operations });
  const path = '/api/comfy/environment-management/mcp/' + f.original.id;
  assert.equal((await handler({ method: 'GET', path })).data.environmentId, f.original.id);
  for (const query of [new URLSearchParams('ignored=1'), { ignored: true }, []])
    await assert.rejects(handler({ method: 'GET', path, query }), status(400));
  await assert.rejects(handler({ method: 'PUT', path, body: {} }), status(405));
  await assert.rejects(handler({ method: 'GET', path: path + '/check' }), status(405));
  await assert.rejects(handler({ method: 'POST', path: path + '/update', body: { environmentId: f.original.id } }), status(400));
  await assert.rejects(handler({ method: 'POST', path: '/api/comfy/environment-management/mcp/system', body: { path: f.root } }), status(400));
  await assert.rejects(handler({ method: 'GET', path: '/api/comfy/environment-management/mcp/%ZZ' }), status(400));
  assert.equal(await handler({ method: 'GET', path: '/api/unrelated' }), null);
});

test('owner busy and shutdown admission also cover bounded requests and awaited inspections', async t => {
  const f = await fixture(t), before = await get(f); f.setBusy(true);
  await assert.rejects(f.operations.updateSummary({ environmentId: f.original.id, expectedRevision: before.revision, settings: { name: 'Busy' } }), status(409));
  await assert.rejects(f.operations.removeSummary({ environmentId: f.original.id, expectedRevision: before.revision }), status(409));
  f.setBusy(false); const entered = deferred(), gate = deferred(); t.after(() => gate.resolve());
  f.setInspector(async input => { entered.resolve(); await gate.promise; return inspectComfyInstallation(input); });
  const inspecting = review(f); await entered.promise; const closing = f.catalog.close();
  await assert.rejects(get(f), status(503)); await assert.rejects(f.operations.systemSummary({}), status(503));
  gate.resolve(); assert.equal((await inspecting).installation.hasPython, true); await closing;
});
