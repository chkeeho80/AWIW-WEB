import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { graphFor } from '../backend/comfy-composer-graph.mjs';
import { H3_RELAY_REVISION } from '../backend/comfy-h3-relay-workflow.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

// Only the native submit/result ownership boundary is under test. The Relay
// compiler and endpoint-media preparation have their separate contract tests.
const schemas = {
  H3RelayGenerateShot: { input: { required: { prompt: ['STRING', { default: '' }] } }, output: ['VIDEO'], output_node: true },
  SaveVideo: { input: { required: { video: ['VIDEO'], filename_prefix: ['STRING', { default: 'AWIW' }] } }, output: [], output_node: true },
};
const prompt = { '1': { class_type: 'H3RelayGenerateShot', inputs: { prompt: 'Continue the accepted shot.' } },
  '2': { class_type: 'SaveVideo', inputs: { video: ['1', 0], filename_prefix: 'AWIW/Director/take' } } };
const receipt = () => ({ engine: 'h3-relay', revision: H3_RELAY_REVISION, runName: 'awiw_owned_take',
  continuationMode: 'accepted-video-endpoint', exactDelivery: true, contextFrames: 18, rawFrames: 260,
  historyFrames: 18, expectedDeliveredFrames: 240, expectedDurationSeconds: 10, outputNodeId: '2',
  acceptedVideo: { video: `awiw_relay_history/accepted_${'a'.repeat(64)}.mp4`, endFrame: 240, sha256: 'a'.repeat(64), sourceId: 'job:env:previous:0' } });
const permanent = { filename: 'director_take.mp4', subfolder: 'AWIW/Director', type: 'output' };

async function fixture(t, { saved = true, extraTemporarySave = false } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-relay-results-')), nativeRequests = []; let nativeSubmitted, videoOptions, service;
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'); nativeRequests.push(url.pathname + url.search);
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    res.setHeader('content-type', 'application/json');
    if (url.pathname === '/system_stats') return res.end(JSON.stringify({ system: { comfyui_version: 'fixture' }, devices: [] }));
    if (url.pathname === '/object_info') return res.end(JSON.stringify(schemas));
    if (url.pathname === '/prompt') { nativeSubmitted = JSON.parse(Buffer.concat(chunks)); return res.end(JSON.stringify({ prompt_id: 'relay-owned-result', number: 1 })); }
    if (url.pathname === '/queue') return res.end(JSON.stringify({ queue_running: [], queue_pending: [] }));
    if (url.pathname.startsWith('/history')) return res.end(JSON.stringify({ 'relay-owned-result': {
      prompt: [1, 'relay-owned-result', prompt], status: { completed: true, status_str: 'success' }, outputs: {
        '1': { videos: [{ filename: 'relay_internal_preview.mp4', subfolder: 'relay', type: 'temp' }] },
        ...(saved ? { '2': { videos: [...(extraTemporarySave ? [{ filename: 'transient_save_preview.mp4', type: 'temp' }] : []), permanent] } } : {}),
      },
    } }));
    if (url.pathname === '/view') { res.setHeader('content-type', 'video/mp4'); return res.end(url.searchParams.get('filename') === permanent.filename ? 'permanent-film-bytes' : 'temporary-preview-bytes'); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  const create = () => createComfyService({ dataDir, serviceFactories: { video: options => { videoOptions = options; return createComfyVideoService(options); } } });
  service = await create();
  const environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments',
    body: { name: 'Relay result fixture', url: `http://127.0.0.1:${server.address().port}` } })).data;
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(dataDir, { recursive: true, force: true }); });
  return { environment, nativeRequests,
    get service() { return service; }, get nativeSubmitted() { return nativeSubmitted; },
    async submit(relay = receipt(), admission = {}) {
      return videoOptions.submit(videoOptions.getEnvironment(environment.id), { prompt, graph: graphFor(prompt, schemas), name: 'Director owned Relay take',
        video: { recipeId: 'minimax-h3-ref2va', settings: { frames: 243, fps: 24, output: { format: 'mp4' } },
          preparationTimings: { totalMs: 20, inputMs: 5, catalogMs: 15 }, relay, outputNodeId: '2', durationSeconds: 10 }, ...admission });
    },
    getJob() { return service.videos.getJob(environment.id, 'relay-owned-result'); },
    async output(index = 0) { return service.execution.output(environment.id, { promptId: 'relay-owned-result', index }); },
    async state() { return JSON.parse(await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8')); },
    async restart() { await service.close(); service = await create(); },
  };
}

test('native submission durably records Relay receipt, SaveVideo node and authored length without caller aliasing', async t => {
  const f = await fixture(t), original = receipt(), expected = structuredClone(original), result = await f.submit(original);
  assert.equal(result.job.outputNodeId, '2'); assert.deepEqual(result.job.relay, expected); assert.equal(result.job.durationSeconds, 10);
  assert.equal(result.job.origin, 'composer-video'); assert.equal(result.job.recipeId, 'minimax-h3-ref2va');
  original.acceptedVideo.sha256 = 'b'.repeat(64); original.runName = 'awiw_changed_after_dispatch';
  result.job.relay.acceptedVideo.endFrame = 1;
  const recorded = (await f.state()).jobs.find(item => item.promptId === 'relay-owned-result');
  assert.deepEqual(recorded.relay, expected); assert.equal(recorded.outputNodeId, '2'); assert.equal(recorded.durationSeconds, 10);
  assert.deepEqual(recorded.preparationTimings, { totalMs: 20, inputMs: 5, catalogMs: 15 });
  assert.deepEqual(f.nativeSubmitted.prompt, prompt);
});

test('owned polling keeps only permanent designated SaveVideo results despite preceding Relay previews', async t => {
  const f = await fixture(t, { extraTemporarySave: true }), expected = receipt(); await f.submit(expected);
  const job = await f.getJob();
  assert.equal(job.status, 'complete'); assert.equal(job.outputsFinalized, true);
  assert.deepEqual(job.relay, expected); assert.equal(job.outputNodeId, '2'); assert.equal(job.durationSeconds, 10);
  assert.equal(job.files.length, 1); assert.equal(job.files[0].filename, permanent.filename);
  assert.equal(job.files[0].nodeId, '2'); assert.equal(job.files[0].type, 'output'); assert.equal(job.files[0].index, 0);
  assert.match(job.files[0].url, /index=0$/);
  const output = await f.output();
  try { assert.equal(output.file.mime, 'video/mp4'); assert.equal((await output.file.handle.readFile()).toString(), 'permanent-film-bytes'); }
  finally { await output.file.handle.close(); }
  const persisted = (await f.state()).jobs[0]; assert.deepEqual(persisted.relay, expected); assert.equal(persisted.files[0].filename, permanent.filename);
  await f.restart();
  const recovered = await f.getJob(); assert.deepEqual(recovered.relay, expected); assert.equal(recovered.outputNodeId, '2');
  assert.equal(recovered.status, 'complete'); assert.equal(recovered.files.length, 1); assert.equal(recovered.files[0].filename, permanent.filename);
});

test('the first owned output read resolves permanent SaveVideo rather than a raw-history temporary preview', async t => {
  const f = await fixture(t); await f.submit();
  const output = await f.output();
  try { assert.equal((await output.file.handle.readFile()).toString(), 'permanent-film-bytes'); }
  finally { await output.file.handle.close(); }
  await assert.rejects(f.output(1), { statusCode: 404 });
});

test('an internal Relay preview alone cannot become a finished Director take or an owned output', async t => {
  const f = await fixture(t, { saved: false }); await f.submit();
  const job = await f.getJob(); assert.equal(job.status, 'complete'); assert.equal(job.outputsFinalized, true); assert.deepEqual(job.files, []);
  assert.equal(job.relay.engine, 'h3-relay'); assert.equal(job.outputNodeId, '2');
  await assert.rejects(f.output(), { statusCode: 404 });
  assert.equal(f.nativeRequests.some(path => path.startsWith('/view')), false);
});

test('the execution lease retains Director cancellation admission before any native dispatch', async t => {
  const f = await fixture(t), binding = { adapterId: 'comfy', environmentId: f.environment.id, registryId: 'comfy:' + f.environment.id, identity: 'test-installation' };
  const releases = [];
  f.service.attachExecutionManager({ refresh: async () => {}, selection: () => ({ environment: null }), busy: () => false,
    bindingForEnvironment: () => structuredClone(binding), assertBinding: () => structuredClone(binding),
    acquire: async () => ({ id: 'lease-fixture', binding, attachOwner: async () => {}, release: async value => releases.push(value) }), observeOwner: async () => {} });
  const reason = Object.assign(Error('Director preparation was canceled.'), { name: 'AbortError' }); let checked = 0;
  await assert.rejects(f.submit(receipt(), { assertExecutionAdmission: async () => { checked++; throw reason; } }), error => error === reason);
  assert.equal(checked, 1); assert.equal(f.nativeRequests.includes('/prompt'), false);
  assert.deepEqual(releases, [{ status: 'failed' }]); assert.deepEqual((await f.state()).jobs, []);
});
