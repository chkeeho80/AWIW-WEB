import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createServer } from 'node:net';
import { createComfyManagement } from '../backend/comfy-management.mjs';

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-update-status-')), root = join(dir, 'ComfyUI');
  await mkdir(root); await writeFile(join(root, 'main.py'), '# fixture');
  let activity = { runtime: { state: 'running', owned: true, pid: 123 }, consoleBusy: false }, reviewCount = 0, checkCount = 0, pauseReview = null;
  const env = { id: 'test', root, python: '', url: 'http://127.0.0.1:1' };
  const service = await createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log: () => {},
    getEnvironmentActivity: () => activity,
    createOperations: () => ({ inventory: async () => ({ root, core: {}, nodes: [] }), check: async () => { checkCount++; return { rows: [] }; },
      review: async (_, body, plan) => { reviewCount++; if (pauseReview) await pauseReview; plan.description = 'Fixture preview'; plan.targets = []; }, execute: async () => {} }) });
  const call = (action, body) => service.handle({ path: '/api/comfy/environments/test/' + action, method: body ? 'POST' : 'GET', body });
  t.after(async () => { await service.close(); await rm(dir, { recursive: true, force: true }); });
  return { service, env, call, counts: () => ({ reviewCount, checkCount }), setActivity: value => { activity = value; }, pause: promise => { pauseReview = promise; } };
}

test('running Comfy allows update previews and checks, exposes accurate ownership, and blocks apply and installation actions', async t => {
  const f = await fixture(t);
  for (const endpoint of ['management', 'jobs']) {
    const data = (await f.call(endpoint)).data;
    assert.deepEqual(data.runtime, { state: 'running', owned: true, pid: 123 });
    assert.equal(data.operation.canReview, true); assert.equal(data.operation.canApply, false);
    assert.equal(data.operation.blocker.code, 'runtime_running');
  }
  for (const kind of ['core-update', 'nodes-update', 'git-update']) {
    const plan = (await f.call('review', { kind, names: ['fixture'] })).data;
    assert.equal(plan.operation.blocker.kind, 'runtime', 'own review lock must not become the blocker');
    assert.equal(plan.canApply, false); assert.equal(plan.applyBlocker.code, 'runtime_running');
    await assert.rejects(f.call('apply', { planId: plan.id }), error => error.statusCode === 409 && error.code === 'runtime_running');
  }
  await f.call('update-check', {}); assert.equal(f.counts().checkCount, 1);
  await assert.rejects(f.call('review', { kind: 'node-remove' }), error => error.code === 'runtime_running');
  await assert.rejects(f.call('review', { kind: 'node-registry-install' }), error => error.code === 'runtime_running');
  f.setActivity({ runtime: { state: 'starting', owned: false, pid: null }, consoleBusy: false });
  assert.equal((await f.call('jobs')).data.operation.canApply, false);
  f.setActivity({ runtime: { state: 'starting-slow', owned: true, pid: 123 }, consoleBusy: false });
  assert.equal((await f.call('jobs')).data.operation.canApply, false);
});

test('review and check cannot overlap, and a busy console has a distinct actionable blocker', async t => {
  const f = await fixture(t); let release;
  f.pause(new Promise(resolve => { release = resolve; }));
  const first = f.call('review', { kind: 'core-update' });
  try {
    assert.equal(f.service.hasActiveAction('test'), true);
    await assert.rejects(f.call('review', { kind: 'nodes-update' }), error => error.code === 'management_busy');
    await assert.rejects(f.call('update-check', {}), error => error.code === 'management_busy');
    assert.equal((await f.call('jobs')).data.operation.canReview, false);
    const summary = await f.service.handle({ method: 'GET', path: '/api/comfy/environments/test/management/mcp/jobs',
      query: new URLSearchParams() });
    assert.equal(summary.data.operation.canReview, false);
    assert.equal(summary.data.operation.blocker.code, 'management_busy');
  } finally { release(); await first; }
  assert.equal(f.service.hasActiveAction('test'), false); assert.equal(f.counts().reviewCount, 1);
  f.setActivity({ runtime: { state: 'running', owned: true, pid: 123 }, consoleBusy: true });
  await assert.rejects(f.call('review', { kind: 'core-update' }), error => error.code === 'console_busy');
  await assert.rejects(f.call('update-check', {}), error => error.code === 'console_busy');
});

test('apply rechecks a runtime started after review and independently checks the actual listening port', async t => {
  const f = await fixture(t);
  f.setActivity({ runtime: { state: 'stopped', owned: false, pid: null }, consoleBusy: false });
  const plan = (await f.call('review', { kind: 'core-update' })).data;
  assert.equal(plan.operation.blocker, null); assert.equal(plan.canApply, true);
  f.setActivity({ runtime: { state: 'running', owned: true, pid: 456 }, consoleBusy: false });
  await assert.rejects(f.call('apply', { planId: plan.id }), error => error.code === 'runtime_running');
  f.setActivity({ runtime: { state: 'stopped', owned: false, pid: null }, consoleBusy: false });
  const listener = createServer(); await new Promise(resolve => listener.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => listener.close(resolve)));
  f.env.url = `http://127.0.0.1:${listener.address().port}`;
  const external = (await f.call('review', { kind: 'nodes-update' })).data;
  assert.equal(external.canApply, false); assert.equal(external.operation.runtime.owned, false);
  for (const endpoint of ['management', 'jobs']) assert.equal((await f.call(endpoint)).data.operation.blocker.code, 'runtime_running');
  await assert.rejects(f.call('apply', { planId: external.id }), error => error.code === 'runtime_running');
});
