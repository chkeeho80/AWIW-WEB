import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createComfyVideoUpscaleService } from '../backend/comfy-video-upscale-service.mjs';

const fixtureSchemas = JSON.parse(readFileSync(new URL('./fixtures/comfy-video-upscale-schemas.json', import.meta.url), 'utf8'));
const settings = { engine: 'seedvr2', model: 'SeedVR2\\seedvr2_7b_fp8_e4m3fn.safetensors', vae: 'seedvr2_ema_vae_fp16.safetensors', scale: 2 };
const nativeFiles = () => [{ nodeId: '1', filename: 'uploaded_source.mkv', type: 'input' },
  { nodeId: '13', filename: 'ComfyUI_temp_video_00001_.mp4', type: 'temp' }];
async function until(condition) { for (let index = 0; index < 100; index++) { if (condition()) return; await pause(2); } assert.fail('Expected native service state was not reached.'); }

async function fixture(t, overrides = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-native-video-upscale-')), inputPath = join(directory, 'bounded.mkv');
  await writeFile(inputPath, 'isolated mock video bytes');
  const calls = { requests: [], submissions: [], polls: [], resolutions: [], cancellations: [] };
  const environment = { id: 'env', baseUrl: 'http://127.0.0.1:8188/' };
  const service = createComfyVideoUpscaleService({
    getEnvironment: id => { assert.equal(id, 'env'); return environment; },
    check: async () => ({ connection: 'connected' }),
    request: async (target, path, options) => {
      calls.requests.push({ target, path, options });
      if (path === 'object_info') return structuredClone(fixtureSchemas);
      if (path === 'queue') return { queue_running: [], queue_pending: [] };
      if (path === 'upload/image') return { name: options.formData.get('image').name,
        subfolder: options.formData.get('subfolder'), type: options.formData.get('type') };
      throw new Error('Unexpected native request: ' + path);
    },
    submit: async (target, payload) => { calls.submissions.push({ target, payload }); return { prompt_id: 'owned-window' }; },
    getJob: async (id, promptId) => { calls.polls.push({ id, promptId }); return { status: 'complete', files: nativeFiles() }; },
    resolveOutput: async (id, promptId, index) => { calls.resolutions.push({ id, promptId, index }); return { path: join(directory, 'owned-cached.mp4') }; },
    cancelJob: async (id, promptId) => { calls.cancellations.push({ id, promptId }); },
    pollMs: 1, timeoutMs: 50,
    ...overrides,
  });
  t.after(async () => { await service.close(); await rm(directory, { recursive: true, force: true }); });
  const window = signal => ({ inputPath, sourceWidth: 384, sourceHeight: 256, width: 768, height: 512,
    fps: 24, frameCount: 5, settings: { ...settings }, signal });
  return { service, calls, window, directory };
}

test('public catalog and validation expose only the installed native engine without executing it', async t => {
  const f = await fixture(t), catalog = await f.service.catalog('env');
  assert.equal(catalog.ready, true); assert.equal(catalog.engines[0].id, 'seedvr2');
  assert.deepEqual(await f.service.validate('env', settings), settings);
  for (const value of [{ ...settings, scale: 4 }, { ...settings, engine: 'other' }, { ...settings, graph: {} },
    { ...settings, model: 'unrelated-model.safetensors' }, { ...settings, vae: 'ema_vae_fp16.safetensors' }]) {
    await assert.rejects(f.service.validate('env', value), error => [400, 409].includes(error.statusCode));
  }
  assert.equal(f.calls.submissions.length, 0);
  assert.ok(f.calls.requests.every(call => call.path === 'object_info'));
});

test('a window uploads only its staged bytes and resolves its exact terminal temporary result', async t => {
  const f = await fixture(t);
  await f.service.run('env', () => f.service.processWindow('env', f.window()));
  const submission = f.calls.submissions[0].payload, outputNodeId = submission.videoUpscale.outputNodeId;
  assert.equal(submission.prompt[outputNodeId].class_type, 'VideoTrim');
  assert.equal(submission.videoUpscale.settings.seed, 0);
  const upload = f.calls.requests.find(call => call.path === 'upload/image').options.formData;
  assert.equal(upload.get('type'), 'input'); assert.equal(upload.get('subfolder'), 'awiw_video_upscale_inputs');
  assert.match(upload.get('image').name, /^[A-Za-z0-9_-]+\.mkv$/);
  assert.equal(await upload.get('image').text(), 'isolated mock video bytes');
  assert.deepEqual(f.calls.resolutions, [{ id: 'env', promptId: 'owned-window', index: 1 }]);
  assert.equal(f.service.busy('env'), false);
  assert.equal(f.calls.cancellations.length, 0);
});

test('matching output node alone does not authorize an input file or a different video container', async t => {
  const files = [
    { nodeId: '13', filename: 'input.mp4', type: 'input' },
    { nodeId: '13', filename: 'ComfyUI_temp_video_00002_.webm', type: 'temp' },
    { nodeId: '13', filename: 'ComfyUI_temp_video_00003_.mp4', type: 'temp' },
  ];
  const f = await fixture(t, { getJob: async () => ({ status: 'complete', files }) });
  await f.service.run('env', () => f.service.processWindow('env', f.window()));
  assert.equal(f.calls.resolutions[0].index, 2);
});

test('a missing terminal output fails without reading other native job outputs', async t => {
  const f = await fixture(t, { getJob: async () => ({ status: 'complete', files: [nativeFiles()[0]] }) });
  await assert.rejects(f.service.run('env', () => f.service.processWindow('env', f.window())), error => error.statusCode === 502);
  assert.equal(f.calls.resolutions.length, 0);
  assert.equal(f.calls.cancellations.length, 0);
  assert.equal(f.service.busy('env'), false);
});

test('a finalized empty result fails promptly but incomplete output finalization is polled', async t => {
  const missing = await fixture(t, { getJob: async () => ({ status: 'complete', files: [], outputsFinalized: true }) });
  await assert.rejects(missing.service.run('env', () => missing.service.processWindow('env', missing.window())), error => error.statusCode === 502);
  assert.equal(missing.calls.resolutions.length, 0);
  assert.equal(missing.calls.cancellations.length, 0);
  assert.equal(missing.service.busy('env'), false);
  let polls = 0;
  const pending = await fixture(t, { getJob: async () => ++polls === 1
    ? { status: 'complete', files: [], outputsFinalized: false }
    : { status: 'complete', files: nativeFiles(), outputsFinalized: true } });
  await pending.service.run('env', () => pending.service.processWindow('env', pending.window()));
  assert.equal(polls, 2);
  assert.equal(pending.calls.resolutions.length, 1);
});

test('canceling a running window targets only its recorded owned prompt and releases the session', async t => {
  let entered = false;
  const f = await fixture(t, { getJob: async () => { entered = true; return { status: 'running', files: [] }; } });
  const controller = new AbortController(), run = f.service.run('env', () => f.service.processWindow('env', f.window(controller.signal)), controller.signal);
  const rejected = assert.rejects(run, error => error.statusCode === 499);
  await until(() => entered); controller.abort(); await rejected;
  assert.deepEqual(f.calls.cancellations, [{ id: 'env', promptId: 'owned-window' }]);
  assert.equal(f.calls.resolutions.length, 0);
  assert.equal(f.service.busy('env'), false);
});

test('session reservation blocks a second request during asynchronous connection inspection', async t => {
  let release; const connected = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { check: () => connected });
  const first = f.service.run('env', async () => 'first');
  await assert.rejects(f.service.run('env', async () => 'second'), error => error.statusCode === 409);
  assert.equal(f.service.busy('env'), true);
  release({ connection: 'connected' }); assert.equal(await first, 'first');
  assert.equal(f.service.busy('env'), false);
});

test('shutdown cancels only active owned work and waits for session cleanup', async t => {
  let entered = false;
  const f = await fixture(t, { getJob: async () => { entered = true; return { status: 'running', files: [] }; } });
  const run = f.service.run('env', () => f.service.processWindow('env', f.window()));
  const rejected = assert.rejects(run, error => error.statusCode === 503);
  await until(() => entered); await f.service.close(); await rejected;
  assert.deepEqual(f.calls.cancellations, [{ id: 'env', promptId: 'owned-window' }]);
  assert.equal(f.service.busy('env'), false);
  await assert.rejects(f.service.catalog('env'), error => error.statusCode === 503);
});

test('shutdown aborts and drains a session operation between native windows without a caller signal', async t => {
  let entered = false, sessionSignal;
  const f = await fixture(t);
  const run = f.service.run('env', signal => {
    sessionSignal = signal;
    assert.ok(signal instanceof AbortSignal);
    entered = true;
    return new Promise((resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  });
  const rejected = assert.rejects(run, error => error.statusCode === 503);
  await until(() => entered);
  await f.service.close(); await rejected;
  assert.equal(sessionSignal.aborted, true);
  assert.equal(f.service.busy('env'), false);
  assert.equal(f.calls.submissions.length, 0);
  assert.equal(f.calls.cancellations.length, 0);
});

test('busy native queue and pre-aborted requests submit no work', async t => {
  const f = await fixture(t, { request: async (environment, path) => path === 'object_info' ? structuredClone(fixtureSchemas)
    : { queue_running: [[1, 'unrelated-external-prompt']], queue_pending: [] } });
  await assert.rejects(f.service.run('env', async () => 'never'), error => error.statusCode === 409);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.service.run('env', async () => 'never', controller.signal), error => error.statusCode === 499);
  assert.equal(f.calls.submissions.length, 0);
  assert.equal(f.calls.cancellations.length, 0);
  assert.equal(f.service.busy('env'), false);
});
