import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, rename } from 'node:fs/promises';
import { writeFileSync, renameSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { createComfyRuntimeHttpHandler } from '../backend/comfy-runtime-http.mjs';

async function fixture(t, options = {}) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-runtime-operations-'));
  const root = join(temp, 'ComfyUI'), dir = join(temp, 'state');
  await mkdir(join(root, 'comfy'), { recursive: true });
  await mkdir(join(dir, 'runtime-logs'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# No process may execute this fixture.');
  await writeFile(join(root, 'comfy', 'cli_args.py'), 'parser.add_argument("--cpu")');
  const environments = new Map([
    ['first', { id: 'first', name: 'First', root, python: process.execPath, url: 'http://127.0.0.1:1/' }],
    ['second', { id: 'second', name: 'Second', root, python: process.execPath, url: 'http://127.0.0.1:2/' }],
  ]);
  const runs = [
    { id: 'first-run', environmentId: 'first', name: 'First', state: 'stopped', config: { memory: 'cpu' }, logSequence: 1 },
    { id: 'second-run', environmentId: 'second', name: 'Second', state: 'stopped', config: {}, logSequence: 1 },
  ];
  await writeFile(join(dir, 'runtime.json'), JSON.stringify({ environments: {}, runs }));
  for (const run of runs) {
    await writeFile(join(dir, 'runtime-logs', `${run.id}.jsonl`), JSON.stringify({ seq: 1, stream: 'stdout', text: run.name + ' saved output' }) + '\n');
    await writeFile(join(dir, 'runtime-logs', `${run.id}.log`), run.name + ' downloadable output');
  }
  const service = await createComfyRuntime({ dir, getEnv: id => environments.get(id), spawnProcess() { assert.fail('This test must never launch a process.'); }, ...options });
  t.after(async () => { await service.close(); await rm(temp, { recursive: true, force: true }); });
  const http = (action, { environmentId = 'first', method = 'GET', body, query, signal } = {}) => service.handle({ method, path: `/api/comfy/environments/${environmentId}/${action}`, body, query, signal });
  return { temp, root, dir, environments, service, operations: service.operations, http };
}

test('runtime operations are frozen promises and direct snapshots match HTTP without writable aliases', async t => {
  const f = await fixture(t);
  assert.equal(Object.isFrozen(f.operations), true);
  const pending = f.operations.readRuntime({ environmentId: 'first' });
  assert.ok(pending instanceof Promise);
  const direct = await pending;
  assert.deepEqual(direct, (await f.http('runtime')).data);
  direct.runtime.config.memory = 'changed'; direct.history[0].name = 'changed'; direct.logs.entries[0].text = 'changed';
  const reread = await f.operations.readRuntime({ environmentId: 'first' });
  assert.equal(reread.runtime.config.memory, 'cpu');
  assert.equal(reread.history[0].name, 'First');
  assert.equal(reread.logs.entries[0].text, 'First saved output');
});

test('log reads retain GET/POST body precedence and reject sessions from another environment', async t => {
  const f = await fixture(t);
  const read = await f.operations.readRuntimeLogs({ environmentId: 'first', runId: 'first-run' });
  for (const method of ['GET', 'POST']) assert.deepEqual((await f.http('runtime/logs', { method, body: { runId: 'first-run' }, query: new URLSearchParams({ runId: 'second-run' }) })).data, read);
  await assert.rejects(f.operations.readRuntimeLogs({ environmentId: 'first', runId: 'second-run' }), { statusCode: 404 });
  await assert.rejects(f.http('runtime/logs', { query: { runId: 'second-run' } }), { statusCode: 404 });
});

test('log download passes an explicitly owned FileHandle and preserves the HTTP file contract', async t => {
  const f = await fixture(t);
  const direct = await f.operations.openRuntimeLog({ environmentId: 'first', runId: 'first-run' });
  try {
    assert.equal(direct.mime, 'text/plain; charset=utf-8');
    assert.equal(direct.downloadName, 'comfy-first-run.log');
    assert.equal(await direct.handle.readFile('utf8'), 'First downloadable output');
  } finally { await direct.handle.close(); }
  const response = await f.http('runtime/log-file', { query: new URLSearchParams({ runId: 'first-run' }) });
  try { assert.equal(await response.file.handle.readFile('utf8'), 'First downloadable output'); }
  finally { await response.file.handle.close(); }
  await assert.rejects(f.operations.openRuntimeLog({ environmentId: 'first', runId: 'second-run' }), { statusCode: 404 });
});

test('preset saves snapshot input and environment before awaiting and HTTP path owns the environment', async t => {
  const f = await fixture(t);
  const input = { environmentId: 'first', action: 'save', name: 'Accepted', config: { memory: 'cpu' } };
  const accepted = f.operations.updateLaunchPreset(input);
  input.name = 'Modified'; input.config.memory = 'unknown';
  const environment = f.environments.get('first'), savedRoot = environment.root;
  environment.root = join(f.temp, 'missing');
  const saved = await accepted;
  environment.root = savedRoot;
  assert.equal(saved.presets.at(-1).name, 'Accepted');
  assert.equal(saved.config.memory, 'cpu');
  saved.presets.at(-1).config.memory = 'changed';
  assert.equal((await f.operations.readLaunchOptions({ environmentId: 'first' })).config.memory, 'cpu');
  await f.http('launch-options/presets', { method: 'POST', body: { environmentId: 'second', action: 'save', name: 'Path owned', config: { memory: 'cpu' } } });
  assert.equal((await f.operations.readLaunchOptions({ environmentId: 'first' })).presets.at(-1).name, 'Path owned');
  assert.equal((await f.operations.readLaunchOptions({ environmentId: 'second' })).presets.length, 1);
});

test('direct and HTTP mutations share locks and ownership guards', async t => {
  const f = await fixture(t);
  const saved = f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'CPU', config: { memory: 'cpu' } });
  await assert.rejects(f.http('launch-options/preview', { method: 'POST', body: { config: {} } }), { statusCode: 409 });
  await saved;
  await assert.rejects(f.operations.stopRuntime({ environmentId: 'first' }), /does not own/);
  await assert.rejects(f.operations.restartRuntime({ environmentId: 'first' }), /started by AWIW/);
  await assert.rejects(f.http('runtime/stop', { method: 'POST', body: {} }), /does not own/);
});

test('an options read keeps its preset, selection and configuration consistent across a concurrent delete', async t => {
  const f = await fixture(t, { stateStoreFs: {
    async writeFile(...args) { writeFileSync(...args); },
    async rename(...args) { renameSync(...args); },
  } });
  const saved = await f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'CPU snapshot', config: { memory: 'cpu' } });
  const id = saved.selectedPresetId;
  // This delete commits in microtasks, while the read is inspecting files.
  // The read must retain one complete preference revision throughout.
  const deleted = f.operations.updateLaunchPreset({ environmentId: 'first', action: 'delete', id });
  const pendingRead = f.operations.readLaunchOptions({ environmentId: 'first' });
  await deleted;
  const read = await pendingRead;
  assert.equal(read.selectedPresetId, id);
  assert.equal(read.config.memory, 'cpu');
  assert.equal(read.presets.find(item => item.id === id)?.config.memory, 'cpu');
  const latest = await f.operations.readLaunchOptions({ environmentId: 'first' });
  assert.equal(latest.selectedPresetId, 'default');
  assert.equal(latest.config.memory, 'automatic');
  assert.equal(latest.presets.length, 1);
});

test('preset persistence failure restores live selection and cannot leak into a later successful save', async t => {
  let rejectSave = false;
  const f = await fixture(t, { stateStoreFs: { writeFile, rename: async (...args) => {
    if (rejectSave) throw Object.assign(new Error('Fixture disk full'), { code: 'ENOSPC' });
    return rename(...args);
  } } });
  const before = await f.operations.readLaunchOptions({ environmentId: 'first' });
  rejectSave = true;
  await assert.rejects(f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'Unsaved', config: { memory: 'cpu' } }), /disk full/);
  assert.deepEqual(await f.operations.readLaunchOptions({ environmentId: 'first' }), before);
  rejectSave = false;
  await f.operations.updateLaunchPreset({ environmentId: 'second', action: 'select', id: 'default' });
  const persisted = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8'));
  assert.equal(persisted.environments.first.presets.length, 0);
  assert.equal(persisted.environments.first.selectedPresetId, 'default');
});

test('shutdown drains admitted preset saves after caller abort and rejects every later runtime operation', async t => {
  let pauseWrites = false, entered, release;
  const entry = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { stateStoreFs: { rename, async writeFile(...args) {
    if (pauseWrites) { entered(); await gate; }
    return writeFile(...args);
  } } });
  pauseWrites = true;
  const controller = new AbortController();
  const accepted = f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'Committed despite disconnect', config: { memory: 'cpu' } }, { signal: controller.signal });
  await entry;
  controller.abort();
  let completed = false;
  const closed = f.service.close().then(() => { completed = true; });
  assert.equal(f.service.close(), f.service.close());
  for (const operation of Object.values(f.operations)) await assert.rejects(operation({ environmentId: 'first' }), { statusCode: 503 });
  await assert.rejects(f.http('runtime'), { statusCode: 503 });
  await assert.rejects(f.http('runtime/unknown'), { statusCode: 503 });
  await Promise.resolve(); assert.equal(completed, false);
  release();
  const result = await accepted;
  await closed;
  assert.equal(result.presets.at(-1).name, 'Committed despite disconnect');
  assert.equal(JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8')).environments.first.presets.at(-1).name, 'Committed despite disconnect');
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/other' }), null);
});

test('a concurrent environment checkpoint cannot publish a preset candidate whose write failed', async t => {
  let entered, release, failingCandidate = false;
  const entry = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { stateStoreFs: {
    async writeFile(file, data, options) {
      if (JSON.parse(data).environments.first?.presets.some(preset => preset.name === 'Never committed')) {
        failingCandidate = true; entered(); await gate;
      }
      await writeFile(file, data, options);
    },
    async rename(...args) {
      if (failingCandidate) { failingCandidate = false; throw Object.assign(new Error('First environment disk failure'), { code: 'ENOSPC' }); }
      return rename(...args);
    },
  } });
  const first = f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'Never committed', config: { memory: 'cpu' } });
  const firstRejected = assert.rejects(first, /First environment disk failure/);
  await entry;
  const second = f.operations.updateLaunchPreset({ environmentId: 'second', action: 'save', name: 'Second committed', config: {} });
  assert.equal((await f.operations.readLaunchOptions({ environmentId: 'first' })).presets.length, 1, 'Reads cannot see an uncommitted candidate.');
  release();
  await firstRejected; await second;
  const persisted = JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8'));
  assert.equal(persisted.environments.first.presets.length, 0);
  assert.equal(persisted.environments.first.selectedPresetId, 'default');
  assert.equal(persisted.environments.second.presets[0].name, 'Second committed');
  assert.equal((await f.operations.readLaunchOptions({ environmentId: 'first' })).presets.length, 1);
});

test('parent shutdown closes admission while already accepted saves finish under the owner drain', async t => {
  let stopping = false, pauseWrites = false, entered, release;
  const entry = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { isClosing: () => stopping, stateStoreFs: { rename, async writeFile(...args) {
    if (pauseWrites) { entered(); await gate; }
    return writeFile(...args);
  } } });
  pauseWrites = true;
  const accepted = f.operations.updateLaunchPreset({ environmentId: 'first', action: 'save', name: 'Accepted by parent', config: { memory: 'cpu' } });
  await entry;
  stopping = true;
  for (const operation of Object.values(f.operations)) await assert.rejects(operation({ environmentId: 'first' }), { statusCode: 503 });
  await assert.rejects(f.http('runtime'), { statusCode: 503 });
  const closed = f.service.close();
  release();
  assert.equal((await accepted).presets.at(-1).name, 'Accepted by parent');
  await closed;
  assert.equal(JSON.parse(await readFile(join(f.dir, 'runtime.json'), 'utf8')).environments.first.presets.at(-1).name, 'Accepted by parent');
});

test('plain input and abort validation reject without executing accessors or launching a process', async t => {
  const f = await fixture(t), controller = new AbortController(); controller.abort();
  await assert.rejects(f.operations.readRuntime({ environmentId: 'first' }, { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.http('runtime', { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.http('runtime/stop', { method: 'POST', body: {}, signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(f.operations.readRuntime({ environmentId: 'first' }, { signal: 'wrong' }), { statusCode: 400 });
  await assert.rejects(f.operations.readRuntime({ environmentId: 'missing' }), { statusCode: 404 });
  await assert.rejects(f.operations.readRuntime([]), { statusCode: 400 });
  await assert.rejects(f.operations.readRuntime({ environmentId: 'first', runId: {} }), { statusCode: 400 });
  let accessed = false;
  await assert.rejects(f.operations.startRuntime({ environmentId: 'first', get config() { accessed = true; return {}; } }), { statusCode: 400 });
  assert.equal(accessed, false);
  const cyclic = { environmentId: 'first' }; cyclic.config = cyclic;
  await assert.rejects(f.operations.previewLaunchOptions(cyclic), { statusCode: 400 });
});

test('HTTP adapter retains unsupported methods and launch 202 envelopes without mixing transport into operations', async () => {
  const calls = [];
  const operation = name => async input => { calls.push({ name, input }); return { accepted: true }; };
  const operations = Object.fromEntries(['startRuntime', 'restartRuntime', 'stopRuntime', 'readRuntime'].map(name => [name, operation(name)]));
  const handle = createComfyRuntimeHttpHandler({ operations, assertAvailable() {}, assertEnvironment: operation('assertEnvironment') });
  for (const [action, operationName, status] of [['runtime/start', 'startRuntime', 202], ['runtime/restart', 'restartRuntime', 202], ['runtime/stop', 'stopRuntime', undefined]]) {
    const result = await handle({ method: 'POST', path: '/api/comfy/environments/path-id/' + action, body: { environmentId: 'injected', presetId: 'saved' } });
    assert.equal(result.status, status);
    assert.equal(calls.at(-1).name, operationName);
    assert.equal(calls.at(-1).input.environmentId, 'path-id');
  }
  await assert.rejects(handle({ method: 'DELETE', path: '/api/comfy/environments/path-id/runtime' }), { statusCode: 405 });
  assert.equal(await handle({ method: 'GET', path: '/api/unrelated' }), null);
});
