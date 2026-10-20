import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join, relative, isAbsolute } from 'node:path';
import { createComfyVideoUpscaleService } from '../backend/comfy-video-upscale-service.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const schemas = JSON.parse(readFileSync(new URL('./fixtures/comfy-video-upscale-schemas.json', import.meta.url), 'utf8'));
const settings = { engine: 'seedvr2', model: 'SeedVR2\\seedvr2_7b_fp8_e4m3fn.safetensors', vae: 'seedvr2_ema_vae_fp16.safetensors', scale: 2 };
async function fixture(t, { replaceAt = '' } = {}) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs');
  const directory = await mkdtemp(join(parent, 'awiw-upscale-binding-')), inputPath = join(directory, 'window.mkv');
  await writeFile(inputPath, 'Owned staged video fixture');
  const current = { adapterId: 'comfy', environmentId: 'running', identity: 'original-installation' };
  const calls = { validations: [], requests: [], submissions: [], jobs: [], outputs: [], canceled: [] };
  const replace = () => { current.identity = 'replacement-installation'; };
  const service = createComfyVideoUpscaleService({
    getEnvironment: id => { assert.equal(id, 'running'); return { id, url: 'http://127.0.0.1:8188/' }; },
    validateExecutionBinding: async (id, supplied) => {
      calls.validations.push({ id, supplied: structuredClone(supplied) });
      if (supplied && supplied.identity !== current.identity)
        throw Object.assign(new Error('The admitted installation changed.'), { statusCode: 409, code: 'execution_binding_changed' });
      return structuredClone(current);
    },
    check: async () => ({ connection: 'connected' }),
    request: async (environment, path, options) => {
      calls.requests.push({ id: environment.id, path });
      if (replaceAt === path) replace();
      if (path === 'object_info') return structuredClone(schemas);
      if (path === 'queue') return { queue_running: [], queue_pending: [] };
      if (path === 'upload/image') return { name: options.formData.get('image').name,
        subfolder: options.formData.get('subfolder'), type: options.formData.get('type') };
      assert.fail('Unexpected native request: ' + path);
    },
    submit: async (environment, body) => {
      calls.submissions.push({ id: environment.id, body });
      if (replaceAt === 'submit') replace();
      return { prompt_id: 'admitted-window' };
    },
    getJob: async (id, promptId) => { calls.jobs.push({ id, promptId }); return { status: 'complete',
      files: [{ nodeId: '13', filename: 'ComfyUI_temp_video_00001_.mp4', type: 'temp' }] }; },
    resolveOutput: async (id, promptId, index) => { calls.outputs.push({ id, promptId, index }); return { path: join(directory, 'output.mp4') }; },
    cancelJob: async (id, promptId) => { calls.canceled.push({ id, promptId }); },
  });
  t.after(async () => {
    await service.close();
    const child = relative(parent, directory); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(directory, { recursive: true, force: true });
  });
  const process = () => service.processWindow('running', { inputPath, sourceWidth: 384, sourceHeight: 256,
    width: 768, height: 512, fps: 24, frameCount: 5, settings });
  return { service, calls, process, replace, current };
}

test('video upscale retains its reviewed running installation throughout upload, submission and output retrieval', async t => {
  const f = await fixture(t), supplied = structuredClone(f.current);
  await f.service.run('running', async () => { supplied.identity = 'caller-edited-draft'; return f.process(); }, undefined,
    { executionBinding: supplied });
  assert.equal(f.calls.submissions.length, 1);
  assert.equal(f.calls.submissions[0].body.executionBinding.identity, 'original-installation');
  assert.ok(f.calls.validations.every(call => call.id === 'running' && call.supplied?.identity === 'original-installation'));
  assert.equal(f.calls.outputs[0].id, 'running'); assert.equal(f.service.busy('running'), false);
});

test('a stale video upscale binding is rejected before inspecting or uploading into a replacement installation', async t => {
  const f = await fixture(t), supplied = structuredClone(f.current); f.replace();
  await assert.rejects(f.service.run('running', f.process, undefined, { executionBinding: supplied }),
    error => error.code === 'execution_binding_changed');
  assert.deepEqual(f.calls.requests, []); assert.deepEqual(f.calls.submissions, []);
  assert.equal(f.service.busy('running'), false);
});

test('replacement during upscale inspection or staging prevents any native window upload', async t => {
  const inspected = await fixture(t, { replaceAt: 'object_info' });
  await assert.rejects(inspected.service.run('running', inspected.process), error => error.code === 'execution_binding_changed');
  assert.ok(inspected.calls.requests.every(call => call.path !== 'upload/image'));
  const staged = await fixture(t);
  await assert.rejects(staged.service.run('running', () => { staged.replace(); return staged.process(); }),
    error => error.code === 'execution_binding_changed');
  assert.ok(staged.calls.requests.every(call => call.path !== 'upload/image'));
  assert.deepEqual(staged.calls.submissions, []);
});

test('replacement after upload prevents submission and after submission cannot poll or cancel a different installation', async t => {
  const uploaded = await fixture(t, { replaceAt: 'upload/image' });
  await assert.rejects(uploaded.service.run('running', uploaded.process), error => error.code === 'execution_binding_changed');
  assert.deepEqual(uploaded.calls.submissions, []);
  const submitted = await fixture(t, { replaceAt: 'submit' });
  await assert.rejects(submitted.service.run('running', submitted.process), error => error.code === 'execution_binding_changed');
  assert.equal(submitted.calls.submissions.length, 1);
  assert.deepEqual(submitted.calls.jobs, []); assert.deepEqual(submitted.calls.canceled, []);
  assert.equal(submitted.service.busy('running'), false);
});
