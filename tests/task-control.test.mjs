import test from 'node:test';
import assert from 'node:assert/strict';
import { createTaskController } from '../backend/task-control.mjs';

function fixture() {
  const calls = [];
  const method = name => async (...args) => { calls.push({ name, args }); return { requested: true }; };
  const handle = name => ({ handle: async request => { calls.push({ name, args: [request] }); return { data: { requested: true } }; } });
  const controller = createTaskController({ library: { pauseScan: method('scan.pause'), resumeScan: method('scan.resume') },
    gallery: { pauseSource: method('gallery.pause'), resumeSource: method('gallery.resume') },
    civitai: { operations: { changeSourceSync: method('sync'), cancelJob: method('download.cancel'), retryJob: method('download.retry') } },
    modelHub: { operations: { cancelDownload: method('hub.cancel'), retryDownload: method('hub.retry') } },
    components: handle('hash'), comfy: { ...handle('sequence'), execution: { cancel: method('owned.cancel') }, management: { cancelJob: method('management.cancel') } },
    promptReferences: handle('references'), promptAi: handle('prompt'), musicAi: handle('music'), radioAi: handle('radio'), videoIdeas: handle('video'), imageRemix: handle('image-remix'), director: handle('director') });
  const run = (action, url, body = {}) => controller({ action, currentControl: { action, url, body, method: 'POST' } });
  return { calls, run, controller };
}
test('task dispatcher reuses known owners with reconstructed target and action only', async () => {
  const f = fixture();
  for (const [action, url, body, owner] of [
    ['pause', '/api/model-sources/source-one/pause', { apiKey: 'discard' }, 'scan.pause'],
    ['resume', '/api/gallery/sources/source-one/resume', {}, 'gallery.resume'],
    ['resume', '/api/civitai/source-sync/source-one', { action: 'retry', unknown: true }, 'sync'],
    ['cancel', '/api/civitai/jobs/job-one/cancel', {}, 'download.cancel'],
    ['retry', '/api/comfy/model-hub/jobs/job-one/retry', {}, 'hub.retry'],
    ['pause', '/api/components/hashes', { action: 'pause', jobId: 'hash-one', workflow: {} }, 'hash'],
    ['cancel', '/api/comfy/environments/env-one/cancel', { promptId: 'prompt-one', interrupt: true }, 'owned.cancel'],
    ['cancel', '/api/comfy/environments/env-one/cancel-job', { jobId: 'job-one' }, 'management.cancel'],
    ['cancel', '/api/comfy/environments/env-one/video/projects/project-one/stop', {}, 'sequence'],
    ['cancel', '/api/music/ai/runs/run-one/cancel', { prompt: 'discard' }, 'music'],
    ['cancel', '/api/radio/ai/runs/run-one/cancel', {}, 'radio'],
    ['cancel', '/api/video/ideas/runs/run-one/cancel', { prompt: 'discard' }, 'video'],
    ['cancel', '/api/director/projects/project-one/cancel-ai', { prompt: 'discard' }, 'director'],
    ['cancel', '/api/image/remix/runs/run-one/cancel', { prompt: 'discard' }, 'image-remix'],
    ['cancel', '/api/prompts/ai/runs/run-one/cancel', {}, 'prompt'],
    ['cancel', '/api/prompts/references/jobs/run-one/cancel', {}, 'references'],
  ]) {
    await f.run(action, url, body); assert.equal(f.calls.at(-1).name, owner);
  }
  assert.deepEqual(f.calls.find(call => call.name === 'sync').args[0], { sourceIds: ['source-one'], action: 'retry' });
  assert.deepEqual(f.calls.find(call => call.name === 'owned.cancel').args, ['env-one', { promptId: 'prompt-one' }]);
  assert.deepEqual(f.calls.find(call => call.name === 'hash').args[0].body, { action: 'pause', jobId: 'hash-one' });
});
test('unsupported stored controls cannot make arbitrary requests or interrupt another Comfy job', async () => {
  const f = fixture();
  for (const url of ['http://localhost:8188/interrupt', '/api/comfy/environments/env-one/runtime/stop',
    '/api/model-sources/../pause', '/api/model-sources/source%2Fother/pause', '/api/civitai/settings', '/api/music/ai/runs/run-one/cancel?x=1']) {
    await assert.rejects(f.run('pause', url), { statusCode: 409 });
  }
  await assert.rejects(f.run('cancel', '/api/comfy/environments/env-one/cancel', { promptId: '../not-owned' }), { statusCode: 409 });
  await assert.rejects(f.controller({ action: 'pause', currentControl: { action: 'resume', method: 'POST', url: '/api/model-sources/source-one/pause' } }), { statusCode: 409 });
  assert.deepEqual(f.calls, []);
});
test('pre-aborted task control has no owner effect', async () => {
  const f = fixture(), controller = new AbortController(); controller.abort();
  await assert.rejects(f.controller({ action: 'pause', currentControl: { action: 'pause', method: 'POST', url: '/api/model-sources/source-one/pause' }, signal: controller.signal }), { statusCode: 499 });
  assert.deepEqual(f.calls, []);
});

test('removed video narration controls cannot dispatch to an obsolete owner',async()=>{
  const f=fixture();
  for(const url of ['/api/comfy/environments/env-one/video/narrations/narration-one/save','/api/comfy/environments/env-one/video/narrations/narration-one/cancel']){
    await assert.rejects(f.run('cancel',url),{statusCode:409});
    await assert.rejects(f.run('retry',url),{statusCode:409});
  }
  assert.deepEqual(f.calls,[]);
});

test('external Director operations cannot route through legacy planning or arbitrary stored task controls', async () => {
  const f = fixture();
  for (const url of ['/api/director/mcp/projects/work-one/operations/operation-one/cancel',
    '/api/director/mcp/projects/work-one/generate-shot', '/api/director/projects/work-one/operations/operation-one/cancel'])
    await assert.rejects(f.run('cancel', url, { operationId: 'operation-one', expectedRevision: 1 }), { statusCode: 409 });
  assert.deepEqual(f.calls, []);
  await f.run('cancel', '/api/director/projects/work-one/cancel-ai', { operationId: 'discard', requestId: 'discard' });
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0].name, 'director');
  assert.deepEqual(f.calls[0].args[0].body, {});
  assert.equal(f.calls[0].args[0].path, '/api/director/projects/work-one/cancel-ai');
});
