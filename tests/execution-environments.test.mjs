import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile, rename } from 'node:fs/promises';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createExecutionEnvironmentManager } from '../backend/execution-environments.mjs';
import { normalizeExecutionEnvironment } from '../backend/execution-environments-contracts.mjs';

const clone = value => structuredClone(value);
const environment = (id, extra = {}) => ({ id, name: id, root: `C:/comfy-${id}`, python: `C:/comfy-${id}/python.exe`,
  url: 'http://127.0.0.1:8188/', ownership: 'external', profile: { id: 'tested', comfyVersion: 'one' }, ...extra });
async function fixture(t, { rows = [environment('one')], adapter = {}, options = {} } = {}) {
  const fixtureRoot = join(dirname(fileURLToPath(import.meta.url)), '..', '.development', 'test-data');
  await mkdir(fixtureRoot, { recursive: true });
  const prefix = join(fixtureRoot, 'awiw-execution-environments-'), directory = await mkdtemp(prefix);
  const source = { rows, observations: [], native: new Map(), cancelCalls: [] };
  const provider = {
    listEnvironments: () => clone(source.rows), listOperations: () => clone(source.observations),
    readOperation: receipt => source.native.get(receipt.owner.id) ?? null,
    cancelOperation: receipt => { source.cancelCalls.push(clone(receipt)); return {}; }, ...adapter,
  };
  const create = () => createExecutionEnvironmentManager({ dataDir: directory, adapters: { comfy: provider }, ...options });
  let manager = await create(); await manager.refresh();
  t.after(async () => {
    await manager.close();
    const offset = relative(fixtureRoot, directory);
    assert.ok(!isAbsolute(offset) && !offset.startsWith('..') && directory.startsWith(prefix));
    await rm(directory, { recursive: true, force: true });
  });
  return { source, provider, directory, get manager() { return manager; },
    async restart() { await manager.close(); manager = await create(); await manager.refresh(); return manager; } };
}
const acquire = (manager, fields = {}) => manager.acquire({ adapterId: 'comfy', environmentId: 'one', consumer: 'image', kind: 'generation', ...fields });
const rejects = (promise, code) => assert.rejects(promise, error => error.code === code);

test('grouped environment admission reserves all shared resources atomically and only its internal owner scope can exclude them', async t => {
  const f = await fixture(t, { rows: [environment('one'), environment('two')] });
  const group = await f.manager.acquireMany({ consumer: 'migration', kind: 'environment-mutation',
    environments: [{ adapterId: 'comfy', environmentId: 'one' }, { adapterId: 'comfy', environmentId: 'two' }] });
  assert.equal(group.leases.length, 2);
  assert.equal(f.manager.busy({ adapterId: 'comfy', environmentId: 'two' }), true);
  assert.equal(f.manager.busy({ adapterId: 'comfy', environmentId: 'two' }, { excludeOperationIds: group.leases.map(item => item.id) }), false);
  await rejects(acquire(f.manager), 'execution_environment_busy');
  await group.release({ status: 'complete' });
  const worker = await acquire(f.manager, { kind: 'worker' });
  await rejects(f.manager.acquireMany({ consumer: 'migration', kind: 'environment-mutation',
    environments: [{ adapterId: 'comfy', environmentId: 'one' }, { adapterId: 'comfy', environmentId: 'two' }] }), 'execution_environment_busy');
  assert.equal((await f.manager.listOperations({ reconcile: false })).items.filter(item => item.phase !== 'released').length, 1);
  await worker.release({ status: 'complete' });
});

test('an unreachable environment using independent resources does not block unrelated execution admission', async t => {
  const f = await fixture(t, { rows: [environment('one', { resourceKeys: ['machine:one:gpu'] }), environment('two', { resourceKeys: ['machine:two:gpu'] })],
    adapter: { listOperations: environment => { if (environment.environmentId === 'two') throw new Error('remote owner unreachable'); return []; } } });
  const lease = await acquire(f.manager);
  await lease.release({ status: 'complete' });
});

test('default environment selects the next execution and retains admitted installation/profile provenance', async t => {
  const f = await fixture(t, { rows: [environment('one'), environment('two', { ownership: 'internal' })] });
  assert.equal(f.manager.selection().registryId, 'comfy:two');
  const oldWork = await f.manager.bindNewWork();
  await f.manager.selectDefault({ adapterId: 'comfy', environmentId: 'one', revision: f.manager.selection().revision });
  assert.equal((await f.manager.bindNewWork()).environmentId, 'one');
  assert.equal(oldWork.environmentId, 'two');
  assert.equal(f.manager.assertBinding(oldWork).environmentId, 'two');
  f.source.rows[1].profile.comfyVersion = 'two';
  const listed = await f.manager.refresh();
  assert.equal(listed.items.find(row => row.id === 'comfy:two').profileHistory[0].profile.comfyVersion, 'one');
  assert.equal(oldWork.profile.comfyVersion, 'one');
  await f.restart();
  assert.equal(f.manager.selection().registryId, 'comfy:one');
  const staleRevision = f.manager.selection().revision - 1;
  await rejects(f.manager.selectDefault({ adapterId: 'comfy', environmentId: 'two', revision: staleRevision }), 'execution_selection_changed');
});

test('lost default is preserved as missing instead of choosing another engine for the next execution', async t => {
  const f = await fixture(t, { rows: [environment('one'), environment('two')] });
  f.source.rows.shift(); await f.manager.refresh();
  assert.equal(f.manager.selection().registryId, 'comfy:one');
  assert.equal(f.manager.selection().environment.availability, 'missing');
  await rejects(f.manager.bindNewWork(), 'execution_environment_unavailable');
  await f.manager.selectDefault({ registryId: 'comfy:two' });
  assert.equal((await f.manager.bindNewWork()).environmentId, 'two');
});

test('resource workers are registered but never become a creation default', async t => {
  const f = await fixture(t, { rows: [environment('helper', { ownership: 'internal', defaultEligible: false })] });
  assert.equal(f.manager.selection().registryId, '');
  await rejects(f.manager.selectDefault({ registryId: 'comfy:helper' }), 'execution_default_unavailable');
  f.source.rows.push(environment('one')); await f.manager.refresh();
  assert.equal(f.manager.selection().registryId, 'comfy:one');
  const worker = await acquire(f.manager, { environmentId: 'helper', kind: 'worker' });
  await worker.release();
});

test('resource owners can release their idle child before fresh observations, but cannot bypass active receipts', async t => {
  const events = [], f = await fixture(t);
  let worker, idle = false;
  f.manager.registerAdapter('local-ai', {
    listEnvironments: () => [environment('gpu', { defaultEligible: false, resourceKeys: ['gpu:shared'] })],
    beforeResourceAdmission: async candidate => {
      if (candidate.adapterId === 'local-ai') return;
      events.push('before'); assert.ok(candidate.resourceKeys.includes('gpu:shared'));
      if (idle) await worker.release({ status: 'complete' });
    },
    listOperations: () => { events.push('observed'); return []; },
  });
  f.source.rows[0].resourceKeys = ['gpu:shared']; await f.manager.refresh();
  worker = await f.manager.acquire({ adapterId: 'local-ai', environmentId: 'gpu', consumer: 'prompt-ai', kind: 'worker' });
  events.length = 0;
  await rejects(acquire(f.manager), 'execution_environment_busy');
  assert.deepEqual(events, ['before', 'observed']);
  assert.equal(f.manager.getOperation(worker.id).phase, 'reserved');
  idle = true; events.length = 0;
  const native = await acquire(f.manager);
  assert.deepEqual(events, ['before', 'observed']);
  assert.equal(f.manager.getOperation(worker.id).phase, 'released');
  await native.release();
});

test('a valid work binding cannot authorize a different environment selected for new work', async t => {
  const f = await fixture(t, { rows: [environment('one'), environment('two')] });
  const work = await f.manager.bindNewWork({ registryId: 'comfy:one' });
  await f.manager.selectDefault({ registryId: 'comfy:two' });
  await rejects(f.manager.acquire({ consumer: 'image', kind: 'generation', binding: work }), 'execution_binding_mismatch');
  await rejects(acquire(f.manager, { environmentId: 'two', binding: work }), 'execution_binding_mismatch');
  assert.deepEqual((await f.manager.listOperations({ reconcile: false })).items, []);
  const lease = await acquire(f.manager, { binding: work });
  assert.equal(lease.binding.registryId, work.registryId);
  await lease.release();
});

test('unsupported and uninspected capabilities remain distinct; inspection is explicit', async t => {
  let inspections = 0;
  const f = await fixture(t, { adapter: { inspectEnvironment() { inspections++; return { runtimeState: 'ready',
    capabilities: { python: 'supported', pose: { state: 'unsupported', reason: 'Extractor is absent.' } } }; } } });
  assert.deepEqual((await f.manager.capabilities({ registryId: 'comfy:one' })).capabilities, {});
  assert.equal(inspections, 0);
  await rejects(acquire(f.manager, { capabilities: ['python'] }), 'execution_capability_unknown');
  await f.manager.capabilities({ registryId: 'comfy:one' }, { refresh: true });
  await rejects(acquire(f.manager, { capabilities: ['pose'] }), 'execution_capability_unsupported');
  const lease = await acquire(f.manager, { capabilities: ['python'] }); await lease.release();
  assert.equal(inspections, 1);
});

test('all consumers of one environment are gated while native Comfy queued submissions remain compatible', async t => {
  const f = await fixture(t), first = await acquire(f.manager), second = await acquire(f.manager, { consumer: 'video' });
  assert.notEqual(first.id, second.id);
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }, { kind: 'generation' }), false);
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }), true);
  await rejects(acquire(f.manager, { consumer: 'maintenance', kind: 'environment-mutation' }), 'execution_environment_busy');
  await rejects(acquire(f.manager, { consumer: 'python-worker', kind: 'worker' }), 'execution_environment_busy');
  await first.release(); await second.release();
  const mutation = await acquire(f.manager, { consumer: 'maintenance', kind: 'environment-mutation' });
  await rejects(acquire(f.manager), 'execution_environment_busy'); await mutation.release();
});

test('concurrent admissions and different environments sharing a GPU cannot both start independent workers', async t => {
  const f = await fixture(t, { rows: [environment('one', { resourceKeys: ['host:gpu'] }), environment('two', { resourceKeys: ['host:gpu'] })] });
  const outcomes = await Promise.allSettled([
    acquire(f.manager, { kind: 'worker' }), acquire(f.manager, { environmentId: 'two', kind: 'worker' }),
  ]);
  assert.equal(outcomes.filter(item => item.status === 'fulfilled').length, 1);
  assert.equal(outcomes.find(item => item.status === 'rejected').reason.code, 'execution_environment_busy');
  const lease = outcomes.find(item => item.status === 'fulfilled').value;
  assert.equal(f.manager.busy({ registryId: lease.binding.registryId }, { excludeOperationId: lease.id }), false);
  await lease.release();
  const first = await acquire(f.manager);
  await rejects(acquire(f.manager, { environmentId: 'two' }), 'execution_environment_busy'); await first.release();
});

test('Python executable identity also protects consumers registered under different environments', async t => {
  const f = await fixture(t, { rows: [environment('one', { python: 'C:/shared/python.exe' }), environment('two', { python: 'C:/shared/python.exe' })] });
  const first = await acquire(f.manager);
  await rejects(acquire(f.manager, { environmentId: 'two', kind: 'environment-mutation' }), 'execution_environment_busy');
  await first.release();
});

test('native ownership stays authoritative, counts once, and releases only on confirmed completion', async t => {
  const f = await fixture(t), lease = await acquire(f.manager, { kind: 'worker' });
  f.source.native.set('prompt-one', { status: 'running' });
  f.source.observations = [{ id: 'prompt-one', promptId: 'prompt-one', kind: 'generation', status: 'running' }];
  await lease.attachOwner({ kind: 'prompt', id: 'prompt-one' });
  await f.manager.acquire({ registryId: 'comfy:one', consumer: 'child', kind: 'preparation', parentOperationId: lease.id }).then(child => child.release());
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }, { excludeOperationId: lease.id }), false, 'An observed owner must not duplicate its own admission.');
  const stored = JSON.parse(await readFile(join(f.directory, 'execution-environments.json'), 'utf8'));
  assert.equal(stored.operations.find(row => row.id === lease.id).status, undefined, 'Native job status has one writer.');
  f.source.native.set('prompt-one', { status: 'complete' }); await f.manager.reconcile(lease.id);
  assert.equal(f.manager.getOperation(lease.id).phase, 'released');
  assert.equal(f.manager.getOperation(lease.id).outcome.source, 'owner');
});

test('untracked native canvas generations allow queueing but block environment maintenance', async t => {
  const f = await fixture(t);
  f.source.observations = [{ id: 'canvas', kind: 'generation', status: 'running' }];
  const lease = await acquire(f.manager); await lease.release();
  await rejects(acquire(f.manager, { kind: 'environment-mutation' }), 'execution_environment_busy');
});

test('different owner kinds sharing an ID remain separate for observation and completion', async t => {
  const f = await fixture(t), lease = await acquire(f.manager, { kind: 'worker' });
  await lease.attachOwner({ kind: 'worker', id: 'same-owner-id' });
  f.source.observations = [{ id: 'same-owner-id', kind: 'generation', status: 'running',
    owner: { kind: 'prompt', id: 'same-owner-id' } }];
  await rejects(f.manager.acquire({ registryId: 'comfy:one', consumer: 'child', kind: 'preparation',
    parentOperationId: lease.id }), 'execution_environment_busy');
  assert.equal(await f.manager.observeOwner({ adapterId: 'comfy', environmentId: 'one',
    owner: { kind: 'prompt', id: 'same-owner-id' }, status: 'complete' }), 0);
  assert.equal(f.manager.getOperation(lease.id).phase, 'attached');
  await rejects(f.manager.observeOwner({ adapterId: 'comfy', environmentId: 'one',
    owner: { kind: 'worker', id: 'same-owner-id', adapterId: 'another' }, status: 'complete' }), 'execution_owner_mismatch');
  assert.equal(await f.manager.observeOwner({ adapterId: 'comfy', environmentId: 'one',
    owner: { kind: 'worker', id: 'same-owner-id' }, status: 'complete' }), 1);
  assert.equal(f.manager.getOperation(lease.id).phase, 'released');
  f.source.observations = [];
});

test('restart retains unconfirmed reservations and never automatically replays or cancels them', async t => {
  const f = await fixture(t), lease = await acquire(f.manager); await f.restart();
  assert.equal(f.manager.getOperation(lease.id).phase, 'reconciliation-required');
  await rejects(acquire(f.manager), 'execution_environment_busy');
  await rejects(f.manager.cancel(lease.id), 'execution_cancel_unavailable');
  assert.equal(f.source.cancelCalls.length, 0);
  f.provider.reconcileOperation = () => ({ exists: false, confirmed: true });
  await f.manager.reconcile(lease.id);
  assert.equal(f.manager.getOperation(lease.id).outcome.status, 'interrupted');
  const next = await acquire(f.manager); await next.release();
});

test('restart recovers attached native work through its existing owner and leaves unknown work blocked', async t => {
  const f = await fixture(t), lease = await acquire(f.manager);
  await lease.attachOwner({ kind: 'prompt', id: 'live-prompt' });
  await f.restart();
  await f.manager.reconcile(); assert.equal(f.manager.getOperation(lease.id).phase, 'reconciliation-required');
  f.source.native.set('live-prompt', { status: 'queued' }); await f.manager.reconcile();
  assert.equal(f.manager.getOperation(lease.id).phase, 'attached');
  const queued = await acquire(f.manager); await queued.release();
  f.source.native.set('live-prompt', { status: 'canceled' }); await f.manager.reconcile();
  assert.equal(f.manager.getOperation(lease.id).phase, 'released');
});

test('environment replacement does not redirect old work or cancellation into the new installation', async t => {
  const f = await fixture(t), work = await f.manager.bindNewWork(), lease = await acquire(f.manager);
  await lease.attachOwner({ kind: 'prompt', id: 'old-prompt' });
  f.source.rows[0].root = 'C:/replacement'; await f.manager.refresh();
  assert.throws(() => f.manager.assertBinding(work), error => error.code === 'execution_binding_changed');
  await rejects(f.manager.cancel(lease.id), 'execution_binding_changed');
  assert.equal(f.source.cancelCalls.length, 0);
  f.source.native.set('old-prompt', { status: 'complete' }); await f.manager.reconcile();
  assert.equal(f.manager.getOperation(lease.id).phase, 'reconciliation-required', 'The new installation cannot confirm an old owner.');
});

test('cancel delegates only the immutable recorded owner and an acknowledgement alone cannot release its resources', async t => {
  const f = await fixture(t), lease = await acquire(f.manager);
  f.source.native.set('original', { status: 'running' }); await lease.attachOwner({ kind: 'prompt', id: 'original' });
  await f.manager.handle({ method: 'POST', path: `/api/execution/operations/${lease.id}/cancel`, body: { pid: 'wrong', environmentId: 'two', owner: { kind: 'prompt', id: 'other' } } });
  assert.equal(f.source.cancelCalls[0].owner.id, 'original');
  assert.equal(f.source.cancelCalls[0].environmentId, 'one');
  assert.equal(f.manager.getOperation(lease.id).phase, 'attached');
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }), true);
  f.source.native.set('original', { status: 'canceled' }); await f.manager.reconcile();
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }), false);
});

test('HTTP contracts expose selection/capabilities without allowing caller-owned registration or native process actions', async t => {
  const f = await fixture(t);
  const list = await f.manager.handle({ method: 'GET', path: '/api/execution/environments' });
  assert.equal(list.data.items[0].ownership, 'external');
  assert.equal((await f.manager.handle({ method: 'GET', path: '/api/execution/environments/default' })).data.appliesTo, 'new-execution');
  assert.deepEqual((await f.manager.handle({ method: 'GET', path: '/api/execution/environments/comfy:one/capabilities' })).data.capabilities, {});
  await rejects(f.manager.handle({ method: 'POST', path: '/api/execution/environments', body: { ownership: 'internal' } }), 'method_not_allowed');
  assert.equal(await f.manager.handle({ method: 'GET', path: '/api/unrelated' }), null);
});

test('failed durable admission publishes no receipt or resource reservation', async t => {
  let rejectWrites = false;
  const f = await fixture(t, { options: { stateStoreFs: { writeFile: (...args) => {
    if (rejectWrites) return Promise.reject(new Error('Disk full')); return writeFile(...args);
  }, rename } } });
  rejectWrites = true;
  await assert.rejects(acquire(f.manager), /Disk full/);
  assert.equal(f.manager.busy({ registryId: 'comfy:one' }), false);
  assert.deepEqual((await f.manager.listOperations({ reconcile: false })).items, []);
  rejectWrites = false;
  const lease = await acquire(f.manager); await lease.release();
});

test('environment provenance snapshots omit endpoint credentials and reject accessor metadata', () => {
  const row = normalizeExecutionEnvironment('comfy', environment('one', { url: 'https://secret:token@example.org/path?key=secret' }));
  assert.equal(JSON.stringify(row).includes('secret'), false);
  let invoked = false;
  const malicious = { id: 'one', get root() { invoked = true; return 'C:/private'; } };
  assert.throws(() => normalizeExecutionEnvironment('comfy', malicious), /plain JSON execution fields/);
  assert.equal(invoked, false);
});
