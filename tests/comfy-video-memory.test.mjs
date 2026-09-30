import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyVideoMemory } from '../backend/comfy-video-memory.mjs';

function fixture({ busy = false, queue = { queue_running: [], queue_pending: [] }, free } = {}) {
  const requests = [];
  const service = createComfyVideoMemory({ getEnvironment(id) { assert.equal(id, 'env'); return { id }; }, isBusy: () => busy,
    async request(env, path, options) { requests.push({ path, options }); if (path === 'queue') return queue; if (free) await free(); return {}; } });
  return { service, requests };
}
test('memory release asks the selected idle Comfy process to unload, without interruption', async () => {
  const f = fixture(); assert.deepEqual(await f.service.release('env'), { requested: true, reason: 'requested' });
  assert.deepEqual(f.requests.map(r => r.path), ['queue', 'free']);
  assert.deepEqual(f.requests[1].options, { method: 'POST', body: { unload_models: true, free_memory: true } });
});

test('shared memory release route uses the same queue guard for Music and other composers', async () => {
  const idle = fixture();
  assert.equal((await idle.service.handle({ method: 'POST', path: '/api/comfy/environments/env/memory/release' })).status, 200);
  const busy = fixture({ busy: true });
  assert.equal((await busy.service.handle({ method: 'POST', path: '/api/comfy/environments/env/memory/release' })).status, 409);
  assert.equal(busy.requests.length, 0);
});
test('queued, running and preparing work prevent release, including manual endpoint', async () => {
  for (const options of [{ busy: true }, { queue: { queue_running: [[0, 'job']], queue_pending: [] } }, { queue: { queue_running: [], queue_pending: [[0, 'next']] } }]) {
    const f = fixture(options), result = await f.service.handle({ method: 'POST', path: '/api/comfy/environments/env/video/memory/release' });
    assert.equal(result.status, 409); assert.equal(result.data.reason, 'busy'); assert.equal(f.requests.some(r => r.path === 'free'), false);
  }
});
test('unknown queue state never implies idle and simultaneous requests share one unload', async () => {
  await assert.rejects(fixture({ queue: {} }).service.release('env'), /did not confirm/);
  let resume; const gate = new Promise(resolve => { resume = resolve; });
  const f = fixture({ free: () => gate }), a = f.service.release('env'), b = f.service.release('env');
  resume(); await Promise.all([a, b]); assert.equal(f.requests.filter(r => r.path === 'free').length, 1);
});
