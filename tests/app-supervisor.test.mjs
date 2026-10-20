import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { acquireAppLock, captureOwnedRuntimeRestarts, compactRuntimeRestarts,
  createAppSupervisor, createManagedActionRequest, restoreOwnedRuntimeRestarts } from '../backend/app-supervisor.mjs';

test('managed action callbacks resolve after IPC delivery and reject disconnected or failed delivery without leaking channel errors', async () => {
  let deliver, observed;
  const callback = createManagedActionRequest(message => { observed = message; return new Promise(resolve => { deliver = resolve; }); });
  let settled = false;
  const pending = callback('restart').then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false);
  assert.deepEqual(observed, { type: 'awiw:action', action: 'restart' });
  deliver(true); await pending; assert.equal(settled, true);
  for (const failed of [() => false, async () => false, () => { throw new Error('private channel details'); }, async () => { throw new Error('private channel details'); }]) {
    await assert.rejects(createManagedActionRequest(failed)('stop'), error => error.message === 'The server action could not be delivered.');
  }
  let invalidSent = false;
  await assert.rejects(createManagedActionRequest(() => { invalidSent = true; return true; })('kill'), TypeError);
  assert.equal(invalidSent, false);
});

function harness(options = {}) {
  const workers = [], inputs = [], diagnostics = [];
  const supervisor = createAppSupervisor({
    restartDelayMs: 0, ...options,
    onDiagnostic: item => diagnostics.push(item),
    spawnWorker(input) {
      const child = new EventEmitter();
      child.pid = 1000 + workers.length;
      child.sent = [];
      child.send = (message, callback) => { child.sent.push(message); callback?.(); };
      child.kill = () => { assert.fail('A managed shutdown must drain the worker, not kill it.'); };
      child.message = message => child.emit('message', { ...message, instanceId: input.instanceId });
      child.ready = () => child.message({ type: 'awiw:ready', port: 4173 });
      workers.push(child); inputs.push(input);
      return child;
    },
  });
  supervisor.start();
  return { supervisor, workers, inputs, diagnostics };
}

test('restart waits for cleanup acknowledgment and process exit before a replacement owns the stores', async () => {
  const { supervisor, workers, inputs } = harness();
  const first = workers[0]; first.ready();
  first.message({ type: 'awiw:action', action: 'restart' });
  assert.equal(supervisor.state, 'restarting');
  assert.deepEqual(first.sent, [{ type: 'awiw:shutdown', action: 'restart', instanceId: inputs[0].instanceId }]);
  assert.equal(workers.length, 1);
  const restore = [{ environmentId: 'owned-comfy', presetId: 'saved-preset', config: { memory: 'automatic', advancedArguments: '--vram-headroom 2' } }];
  first.message({ type: 'awiw:closed', action: 'restart', restore });
  assert.equal(workers.length, 1, 'cleanup alone must not start the replacement');
  first.emit('exit', 0, null);
  assert.equal(workers.length, 2);
  assert.notEqual(inputs[0].instanceId, inputs[1].instanceId);
  assert.deepEqual(inputs[1].restore, restore);
  restore[0].config.advancedArguments = '';
  assert.equal(inputs[1].restore[0].config.advancedArguments, '--vram-headroom 2', 'The private restart receipt owns an independent snapshot.');
  workers[1].ready();
  supervisor.stop();
  workers[1].message({ type: 'awiw:closed', action: 'stop' }); workers[1].emit('exit', 0, null);
  assert.equal((await supervisor.done).ok, true);
});

test('failed or unacknowledged cleanup cancels restart', async () => {
  for (const acknowledged of [false, true]) {
    const { supervisor, workers } = harness();
    workers[0].ready();
    workers[0].message({ type: 'awiw:action', action: 'restart' });
    if (acknowledged) workers[0].message({ type: 'awiw:closed', action: 'restart' });
    workers[0].emit('exit', acknowledged ? 1 : 0, null);
    assert.equal((await supervisor.done).ok, false);
    assert.equal(workers.length, 1);
  }
});

test('deliberate stop never triggers crash recovery, including cleanup failure', async () => {
  for (const code of [0, 1]) {
    const { supervisor, workers } = harness();
    workers[0].ready();
    workers[0].message({ type: 'awiw:action', action: 'stop' });
    if (code === 0) workers[0].message({ type: 'awiw:closed', action: 'stop' });
    workers[0].emit('exit', code, null);
    await supervisor.done;
    await delay(5);
    assert.equal(workers.length, 1);
    assert.equal(supervisor.crashRestarts, 0);
  }
});

test('stale IPC cannot affect a new worker and repeated clicks send one shutdown', async () => {
  const { supervisor, workers, inputs } = harness();
  const first = workers[0]; first.ready();
  first.emit('message', { type: 'awiw:action', action: 'stop', instanceId: randomUUID() });
  assert.equal(first.sent.length, 0);
  for (let count = 0; count < 3; count++) first.message({ type: 'awiw:action', action: 'restart' });
  assert.equal(first.sent.length, 1);
  first.message({ type: 'awiw:closed', action: 'restart' }); first.emit('exit', 0, null);
  first.emit('message', { type: 'awiw:action', action: 'stop', instanceId: inputs[0].instanceId });
  workers[1].ready();
  assert.equal(supervisor.state, 'running');
  supervisor.stop();
  workers[1].message({ type: 'awiw:closed', action: 'stop' }); workers[1].emit('exit', 0, null);
  await supervisor.done;
});

test('crash recovery has a fixed budget and never retries failed initialization', async () => {
  const { supervisor, workers, diagnostics } = harness({ maxCrashRestarts: 2 });
  for (let count = 0; count < 3; count++) {
    workers[count].ready(); workers[count].emit('exit', 1, null);
    if (count < 2) await delay(5);
  }
  assert.equal((await supervisor.done).ok, false);
  assert.equal(workers.length, 3);
  assert.equal(diagnostics.filter(item => item.type === 'crash-recovery').length, 2);
  const startup = harness();
  startup.workers[0].emit('exit', 1, null);
  assert.equal((await startup.supervisor.done).ok, false);
  await delay(5);
  assert.equal(startup.workers.length, 1);
});

test('external stop cancels a pending crash recovery and a stop during restart prevents replacement', async () => {
  const recovered = harness({ restartDelayMs: 50 });
  recovered.workers[0].ready(); recovered.workers[0].emit('exit', 1, null);
  await recovered.supervisor.stop();
  await delay(60);
  assert.equal(recovered.workers.length, 1);
  const restarting = harness();
  restarting.workers[0].ready();
  restarting.workers[0].message({ type: 'awiw:action', action: 'restart' });
  const done = restarting.supervisor.stop();
  restarting.workers[0].message({ type: 'awiw:closed', action: 'stop' }); restarting.workers[0].emit('exit', 0, null);
  assert.equal((await done).ok, true);
  assert.equal(restarting.workers.length, 1);
});

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), 'awiw-supervisor-'));
  t.after(async () => {
    assert.ok(resolve(path).startsWith(resolve(tmpdir()) + sep));
    await rm(path, { recursive: true, force: true });
  });
  return path;
}

test('concurrent launches obtain one data-directory owner and the loser reuses its nonce', async t => {
  const dataDir = await directory(t), projectRoot = resolve('.');
  const [first, second] = await Promise.all([1, 2].map(() => acquireAppLock({ dataDir, projectRoot, port: 4173 })));
  const owner = first.owned ? first : second, existing = first.owned ? second : first;
  assert.equal(owner.owned, true); assert.equal(existing.owned, false);
  assert.equal(existing.existing.supervisorId, owner.owner.supervisorId);
  assert.equal(JSON.parse(await readFile(owner.path, 'utf8')).supervisorId, owner.owner.supervisorId);
  await owner.release();
  const again = await acquireAppLock({ dataDir, projectRoot, port: 4173 });
  assert.equal(again.owned, true); await again.release();
});

test('stale owner reclamation rechecks identity, while a live reused PID is never killed or reclaimed', async t => {
  const dataDir = await directory(t), projectRoot = resolve('.');
  const first = await acquireAppLock({ dataDir, projectRoot, port: 4173 });
  const reusedPid = await acquireAppLock({ dataDir, projectRoot, port: 4173, processAlive: () => true });
  assert.equal(reusedPid.owned, false);
  const next = await acquireAppLock({ dataDir, projectRoot, port: 4173, processAlive: () => false });
  assert.equal(next.owned, true);
  assert.notEqual(next.owner.supervisorId, first.owner.supervisorId);
  await first.release();
  assert.equal(JSON.parse(await readFile(next.path, 'utf8')).supervisorId, next.owner.supervisorId);
  await next.release();
});

test('restart privately preserves owned live launch options without carrying process secrets, history or external sessions', async () => {
  const config = { memory: 'automatic', manager: 'enabled', attention: 'sage', previewMethod: 'auto', disableSmartMemory: false,
    outputDirectory: 'C:\\AWIW\\output', modelsDirectory: '', extraModelPathsConfigs: ['C:\\AWIW\\models.yaml'], advancedArguments: '--vram-headroom 2' };
  const expectedConfig = structuredClone(config);
  const states = [
    { id: 'owned', owned: true, state: 'running', presetId: 'preset-one', config, pid: 1234, command: ['secret-command'], error: 'private-error' },
    { id: 'external', owned: false, state: 'running', presetId: 'preset-two' },
    { id: 'stopped', owned: true, state: 'stopped', presetId: 'preset-three' },
    { id: 'unsaved', owned: true, state: 'running', presetId: '' },
    { id: 'starting', owned: true, state: 'starting-slow', presetId: 'preset-four' },
  ];
  const reads = [];
  const items = await captureOwnedRuntimeRestarts({
    listEnvironments: () => states.map(({ id }) => ({ id })),
    runtime: { readRuntime: async input => { reads.push(input); return { runtime: states.find(item => item.id === input.environmentId), history: [{ presetId: 'old', secret: 'history-secret' }], logs: { secret: 'log-secret' } }; } },
  });
  assert.deepEqual(items, [{ environmentId: 'owned', presetId: 'preset-one', config: expectedConfig }, { environmentId: 'starting', presetId: 'preset-four' }]);
  assert.ok(reads.every(input => Object.keys(input).join(',') === 'environmentId'));
  assert.doesNotMatch(JSON.stringify(items), /secret|private-error|1234/);
  config.advancedArguments = '';
  config.extraModelPathsConfigs.push('C:\\other.yaml');
  assert.deepEqual(items[0].config, expectedConfig);
  const starts = [], failures = [];
  await restoreOwnedRuntimeRestarts({ runtime: { async startRuntime(input) { starts.push(input); if (input.environmentId === 'owned') throw new Error('Preset removed.'); } } }, items, detail => failures.push(detail));
  assert.equal(starts.length, 2);
  assert.deepEqual(starts[0], { environmentId: 'owned', presetId: 'preset-one', config: expectedConfig });
  assert.deepEqual(starts[1], { environmentId: 'starting', presetId: 'preset-four', view: 'summary' });
  assert.equal(failures[0].environmentId, 'owned');
  assert.deepEqual(compactRuntimeRestarts([...items, items[0], { environmentId: '../unsafe', presetId: 'valid' }]), items);
});
