import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyExecutionAdapter } from '../backend/comfy-execution-adapter.mjs';

function fixture() {
  const calls = { queue: [], history: [], cancel: [] }, state = { jobs: [], rows: [] };
  const comfy = { activityJobs: () => state.jobs, listEnvironments: () => state.rows,
    execution: { queue: async id => { calls.queue.push(id); return { items: [] }; },
      history: async (id, promptId) => { calls.history.push({ id, promptId }); return []; },
      cancel: async (id, input) => { calls.cancel.push({ id, ...input }); return { status: 'canceled' }; } } };
  let migration;
  return { calls, state, adapter: createComfyExecutionAdapter({ comfy, migration: () => migration }),
    useMigration: service => { migration = service; } };
}

test('internal ownership requires AWIW provenance rather than a caller-shaped managed flag', async () => {
  const f=fixture();f.state.rows=[{id:'external',setup:{managed:true,origin:'other'}},{id:'managed',setup:{managed:true,origin:'awiw',installationId:'managed-install'}},{id:'ordinary'}];
  const rows=await f.adapter.listEnvironments();
  assert.deepEqual(rows.map(row=>({id:row.id,ownership:row.ownership})),[{id:'external',ownership:'external'},{id:'managed',ownership:'internal'},{id:'ordinary',ownership:'external'}]);
});

test('lazy migration owner handles both attached and pre-owner admission without native prompt calls', async () => {
  const f = fixture(), receipt = { consumer: 'comfy-migration', environmentId: 'old', kind: 'environment-mutation', groupId: 'group', owner: { kind: 'migration', id: 'review' } };
  assert.equal(await f.adapter.readOperation(receipt), null);
  assert.equal(await f.adapter.reconcileOperation({ ...receipt, owner: undefined }), null);
  const observed = [];
  f.useMigration({ reconcileExecutionOperation: value => { observed.push(value); return { exists: false, confirmed: true }; } });
  assert.deepEqual(await f.adapter.readOperation(receipt), { exists: false, confirmed: true });
  assert.deepEqual(await f.adapter.reconcileOperation({ ...receipt, owner: undefined }), { exists: false, confirmed: true });
  assert.equal(observed.length, 2); assert.deepEqual(f.calls, { queue: [], history: [], cancel: [] });
});

test('an absent prompt remains unconfirmed and never inherits migration recovery proof', async () => {
  const f = fixture(); let migrationReads = 0;
  f.useMigration({ reconcileExecutionOperation: () => { migrationReads++; return { exists: false, confirmed: true }; } });
  const result = await f.adapter.readOperation({ consumer: 'image', environmentId: 'old', kind: 'generation', owner: { kind: 'prompt', id: 'missing-prompt' } });
  assert.deepEqual(result, { exists: false, confirmed: false }); assert.equal(migrationReads, 0);
  assert.deepEqual(f.calls.queue, ['old']); assert.deepEqual(f.calls.history, [{ id: 'old', promptId: 'missing-prompt' }]);
});

test('cancellation forwards only prompt owners to Comfy and delegates migration exclusively to its service', async () => {
  const f = fixture(), migrationCancels = [];
  f.useMigration({ cancelExecutionOperation: receipt => {
    if (receipt.owner?.kind !== 'migration') return null;
    migrationCancels.push(receipt); return { status: 'running' };
  } });
  assert.deepEqual(await f.adapter.cancelOperation({ environmentId: 'old', owner: { kind: 'migration', id: 'review' } }), { status: 'running' });
  assert.equal(migrationCancels.length, 1); assert.equal(f.calls.cancel.length, 0);
  await assert.rejects(f.adapter.cancelOperation({ environmentId: 'old', owner: { kind: 'worker', id: 'arbitrary-worker' } }), error => error.code === 'execution_cancel_unavailable');
  await assert.rejects(f.adapter.cancelOperation({ environmentId: 'old' }), error => error.code === 'execution_cancel_unavailable');
  assert.equal(f.calls.cancel.length, 0);
  assert.deepEqual(await f.adapter.cancelOperation({ environmentId: 'old', owner: { kind: 'prompt', id: 'confirmed-prompt' } }), { status: 'canceled' });
  assert.deepEqual(f.calls.cancel, [{ id: 'old', promptId: 'confirmed-prompt' }]); assert.equal(migrationCancels.length, 1);
});
