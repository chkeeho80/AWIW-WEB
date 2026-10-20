import test from 'node:test';
import assert from 'node:assert/strict';
import { createDirectorInspectionMemory } from '../backend/director-inspection-memory.mjs';

function fixture(controls = {}) {
  const requests = [], bindings = [], binding = { registryId: 'comfy:env', identity: 'installed-one' };
  const prepare = createDirectorInspectionMemory({ getEnvironment: id => ({ id }),
    validateExecutionBinding: async (id, value) => { bindings.push(value); if (controls.replaced && value) throw new Error('Installation replaced'); return binding; },
    isBusy: async () => Boolean(controls.busy), isTakeInspectionOwner: () => controls.owner !== false,
    request: async (env, path, options) => { requests.push({ env, path, options }); await controls.onRequest?.(path);
      return path === 'queue' ? controls.queue || { queue_running: [], queue_pending: [] } : {}; } });
  return { prepare, requests, bindings, binding };
}
test('the internal analyst handoff frees only idle captured Comfy models and records the installation', async () => {
  const f = fixture(), result = await f.prepare('env', { videoProjectId: 'owned-project', runId: 'owned-run' });
  assert.deepEqual(f.requests.map(item => item.path), ['queue', 'free']); assert.equal(result.environmentId, 'env');
  assert.deepEqual(f.requests[1].options, { method: 'POST', body: { unload_models: true, free_memory: true } });
  assert.deepEqual(result.executionBinding, f.binding); assert.equal(f.bindings.length, 3);
});
test('other native work, missing inspection ownership and uncertain queues fail before unloading', async () => {
  for (const controls of [{ busy: true }, { owner: false }, { queue: {} }, { queue: { queue_running: [['running']], queue_pending: [] } }, { queue: { queue_running: [], queue_pending: [['queued']] } }]) {
    const f = fixture(controls); await assert.rejects(f.prepare('env', { videoProjectId: 'owned-project', runId: 'owned-run' }), { code: 'director_inspection_memory_unavailable' });
    assert.ok(f.requests.every(item => item.path !== 'free'));
  }
});
test('cancellation, late native preparation or installation replacement after queue inspection never loads the analyst or frees the wrong process', async () => {
  for (const kind of ['cancel', 'busy', 'replace', 'owner']) {
    const controller = new AbortController(), controls = { onRequest(path) { if (path === 'queue') {
      if (kind === 'cancel') controller.abort(); if (kind === 'busy') controls.busy = true; if (kind === 'replace') controls.replaced = true; if (kind === 'owner') controls.owner = false;
    } } }, f = fixture(controls);
    await assert.rejects(f.prepare('env', { videoProjectId: 'owned-project', runId: 'owned-run', signal: controller.signal }));
    assert.ok(f.requests.every(item => item.path !== 'free'));
  }
});
