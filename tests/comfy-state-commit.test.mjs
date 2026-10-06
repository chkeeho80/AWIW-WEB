import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyStateCommit } from '../backend/comfy-state-commit.mjs';

const defer = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
function fixture(write) {
  const state = { environments: [{ id: 'old' }], jobs: [{ status: 'queued' }], workflows: [] };
  const initial = structuredClone(state), saves = [];
  const service = createComfyStateCommit({ getState: () => state, initialCommitted: initial,
    saveSnapshot: async value => { saves.push(structuredClone(value)); await write?.(value, saves.length); } });
  return { state, initial, saves, service };
}

test('job and workflow writes queued during an environment commit retain the new registration and latest records', async () => {
  const entered = defer(), release = defer();
  const f = fixture(async (_value, index) => { if (index === 1) { entered.resolve(); await release.promise; } });
  const changed = f.service.commitEnvironments([{ id: 'new' }]); await entered.promise;
  assert.deepEqual(f.state.environments, [{ id: 'old' }], 'uncommitted registration is not visible');
  f.state.jobs[0].status = 'complete'; const jobSave = f.service.save();
  f.state.workflows.push({ id: 'workflow' }); const workflowSave = f.service.save();
  release.resolve(); await Promise.all([changed, jobSave, workflowSave]);
  assert.deepEqual(f.saves.at(-1), { environments: [{ id: 'new' }], jobs: [{ status: 'complete' }], workflows: [{ id: 'workflow' }] });
  assert.deepEqual(f.state, f.saves.at(-1));
});

test('failed storage never publishes a candidate and later shared-state saving uses the previous registration', async () => {
  const f = fixture(async (_value, index) => { if (index === 1) throw new Error('disk unavailable'); });
  await assert.rejects(f.service.commitEnvironments([{ id: 'new' }]), /disk unavailable/);
  assert.deepEqual(f.state.environments, f.initial.environments);
  f.state.jobs[0].status = 'complete'; await f.service.save();
  assert.deepEqual(f.saves.at(-1).environments, f.initial.environments);
  assert.equal(f.saves.at(-1).jobs[0].status, 'complete');
});

test('late identity changes restore the exact successful checkpoint before the next queued save', async () => {
  const entered = defer(), release = defer(); let valid = true;
  const f = fixture(async (_value, index) => { if (index === 1) { entered.resolve(); await release.promise; } });
  const changed = f.service.commitEnvironments([{ id: 'new' }], { guard: () => { if (!valid) throw new Error('identity changed'); } });
  const rejected = assert.rejects(changed, /identity changed/); await entered.promise;
  f.state.jobs[0].status = 'complete'; valid = false; const saved = f.service.save();
  release.resolve(); await rejected; await saved;
  assert.deepEqual(f.saves[1], f.initial, 'rollback uses committed records, including the original jobs');
  assert.deepEqual(f.saves[2].environments, f.initial.environments);
  assert.equal(f.saves[2].jobs[0].status, 'complete');
});

test('failed checkpoint recovery reports both errors and keeps the candidate out of memory', async () => {
  let valid = true;
  const f = fixture(async (_value, index) => { if (index === 1) valid = false; else throw new Error('recovery unavailable'); });
  await assert.rejects(f.service.commitEnvironments([{ id: 'new' }], { guard: () => { if (!valid) throw new Error('identity changed'); } }),
    error => error instanceof AggregateError && error.errors.length === 2 && /identity changed/.test(error.cause.message));
  assert.deepEqual(f.state.environments, f.initial.environments);
});

test('bursts of progress writes retain the latest records with one pending shared snapshot', async () => {
  const entered = defer(), release = defer();
  const f = fixture(async (_value, index) => { if (index === 1) { entered.resolve(); await release.promise; } });
  const first = f.service.save(); await entered.promise;
  const pending = [];
  for (let progress = 1; progress <= 100; progress++) {
    f.state.jobs[0].progress = progress; pending.push(f.service.save());
  }
  assert.equal(new Set(pending).size, 1, 'consecutive queued callers share one save outcome');
  release.resolve(); await Promise.all([first, ...pending]);
  assert.equal(f.saves.length, 2); assert.equal(f.saves.at(-1).jobs[0].progress, 100);
});

test('environment commits keep pending general saves on separate sides of the publication boundary', async () => {
  const entered = defer(), release = defer();
  const f = fixture(async (_value, index) => { if (index === 1) { entered.resolve(); await release.promise; } });
  const first = f.service.save(); await entered.promise;
  const before = f.service.save();
  const changed = f.service.commitEnvironments([{ id: 'new' }]);
  const after = f.service.save();
  assert.notEqual(before, after);
  f.state.jobs[0].status = 'complete'; release.resolve();
  await Promise.all([first, before, changed, after]);
  assert.deepEqual(f.saves.map(value => value.environments[0].id), ['old', 'old', 'new', 'new']);
  assert.equal(f.saves.at(-1).jobs[0].status, 'complete');
});

test('a failed shared progress batch rejects every waiter and a later batch saves the current records', async () => {
  const entered = defer(), release = defer(), failure = new Error('storage full');
  const f = fixture(async (_value, index) => {
    if (index === 1) { entered.resolve(); await release.promise; }
    if (index === 2) throw failure;
  });
  const first = f.service.save(); await entered.promise;
  const two = f.service.save(), three = f.service.save();
  const outcomes = Promise.allSettled([two, three]);
  release.resolve(); await first;
  assert.deepEqual(await outcomes, [{ status: 'rejected', reason: failure }, { status: 'rejected', reason: failure }]);
  f.state.jobs[0].status = 'complete'; await f.service.save();
  assert.equal(f.saves.length, 3); assert.equal(f.saves.at(-1).jobs[0].status, 'complete');
});
