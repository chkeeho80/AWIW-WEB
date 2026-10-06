import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyImageService } from '../backend/comfy-image-service.mjs';
import { createVideoIdeasComfyRuntime, IMAGE_REMIX_COMFY_RECIPE_ID, IMAGE_REMIX_COMFY_OUTPUT_ID } from '../backend/video-ideas-comfy-runtime.mjs';
import { videoPromptFixtureSchemas } from './helpers/comfy-video-prompt-fixture.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const answer = { description: 'A red ceramic cup beside a window.' };
const schema = { type: 'object', properties: { description: { type: 'string', minLength: 5 } }, required: ['description'], additionalProperties: false };
const messages = [{ role: 'system', content: 'Keep the subject and change the setting. 한글 보존.' }, { role: 'user', content: 'Describe this cup.' }];
const outputs = value => ({ '3': { text: ['Thinking must stay private.'] }, '4': { text: [JSON.stringify(value)] }, '99': { text: ['An unrelated preview.'] } });
const completed = values => ({ status: { completed: true, status_str: 'success', messages: [['execution_success', { timestamp: Date.now() }]] }, outputs: values });
function gate() { let release, enter; return { wait: new Promise(done => { release = done; }), release, started: new Promise(done => { enter = done; }), enter }; }
async function until(check) { for (let attempt = 0; attempt < 150; attempt++) { if (await check()) return; await pause(5); } assert.fail('The native image fixture did not reach the expected state.'); }

async function fixture(t, { result = () => outputs(answer), foreignJobs = true, imageRemix = () => null } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-image-remix-native-'));
  const schemas = videoPromptFixtureSchemas(); schemas.TextGenerate = schemas.TextGenerateLTX2Prompt; delete schemas.TextGenerateLTX2Prompt;
  schemas.CLIPLoader.input.required.clip_name[0].push('custom/qwen-text.gguf', 'research/encoder.weights');
  schemas.ClipLoaderGGUF = structuredClone(schemas.CLIPLoader); schemas.ClipLoaderGGUF.python_module = 'custom_nodes.gguf';
  schemas.ClipLoaderGGUF.input.required.clip_name[0] = ['custom/native-only.gguf'];
  const state = { requests: [], posted: [], records: {}, sourceCalls: [], queued: new Set(foreignJobs ? ['foreign-pending'] : []),
    running: new Set(foreignJobs ? ['foreign-running'] : []), sockets: [], uploadHold: null, sourceClosed: false, imageOptions: null };
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super(); state.sockets.push(this); }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  let service, environment;
  const remote = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    state.requests.push({ path: url.pathname, method: req.method, body });
    res.setHeader('Content-Type', 'application/json'); const reply = value => res.end(JSON.stringify(value));
    if (url.pathname === '/system_stats') return reply({ system: { comfyui_version: 'fixture' }, devices: [] });
    if (url.pathname === '/object_info') return reply(schemas);
    if (url.pathname === '/prompt') {
      const id = 'native-remix-' + (state.posted.length + 1); state.posted.push(body);
      const values = result(body, id); if (values) state.records[id] = completed(values); else state.queued.add(id);
      return reply({ prompt_id: id, number: state.posted.length });
    }
    if (url.pathname === '/queue') return reply({ queue_running: [...state.running].map(id => [1, id]), queue_pending: [...state.queued].map(id => [2, id]) });
    if (url.pathname.startsWith('/history')) { const id = url.pathname.split('/')[2]; return reply(id ? state.records[id] ? { [id]: state.records[id] } : {} : state.records); }
    if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) { const id = decodeURIComponent(url.pathname.split('/')[3]); state.queued.delete(id); state.running.delete(id); return reply({ cancelled: true }); }
    res.statusCode = 404; reply({});
  });
  const create = () => createComfyService({ dataDir: directory, imageRemix, serviceFactories: {
    image: options => { state.imageOptions = options; return createComfyImageService(options); },
    imageRemixRuntime: options => createVideoIdeasComfyRuntime({ ...options, pollMs: 5, timeoutMs: 2000 }),
    videoSources: () => ({
      async get(environmentId, sourceId) {
        state.sourceCalls.push(['get', environmentId, sourceId]);
        if (environmentId !== environment.id || sourceId !== 'owned-source') throw Object.assign(new Error('Image is not owned by this environment.'), { statusCode: 404 });
        return { id: sourceId };
      },
      async upload(environmentId, sourceId) {
        state.sourceCalls.push(['upload', environmentId, sourceId]); if (state.uploadHold) { state.uploadHold.enter(); await state.uploadHold.wait; }
        return 'awiw_video_inputs/' + sourceId + '.png';
      },
      async handle() { return null; }, async close() { state.sourceClosed = true; },
    }),
  } });
  t.after(async () => {
    try { state.uploadHold?.release(); await service?.close(); }
    finally {
      globalThis.WebSocket = originalWebSocket; remote.closeAllConnections(); if (remote.listening) await new Promise(done => remote.close(done));
      assert.equal(dirname(resolve(directory)), resolve(tmpdir())); assert.ok(basename(directory).startsWith('awiw-image-remix-native-'));
      await rm(directory, { recursive: true, force: true });
    }
  });
  await listenForFetch(remote); service = await create();
  environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Image remix fixture', url: 'http://127.0.0.1:' + remote.address().port } })).data;
  const statePath = join(directory, 'comfy/state.json'), stored = async () => JSON.parse(await readFile(statePath, 'utf8'));
  return { state, schemas, environment, get service() { return service; }, stored,
    async generate(patch) { const catalog = await service.imageRemixRuntime.status(environment.id); return service.imageRemixRuntime.generate({ environmentId: environment.id,
      modelId: catalog.models[0].id, sourceId: 'owned-source', messages, schema, maxTokens: 512, ...patch }); },
    async reopenWithJobs(jobs) { await service.close(); const saved = await stored(); saved.jobs = jobs; await writeFile(statePath, JSON.stringify(saved)); service = await create(); },
  };
}

test('Image AI remix owns its native task and preserves model names and designated output provenance', async t => {
  const f = await fixture(t), catalog = await f.service.imageRemixRuntime.status(f.environment.id);
  assert.deepEqual(catalog, await f.service.videoIdeasRuntime.status(f.environment.id));
  assert.ok(catalog.models.every(model => model.name === model.filename && model.compatibility === 'unverified'));
  const model = catalog.models.find(item => item.filename === 'custom/native-only.gguf');
  assert.equal(model.loader, 'ClipLoaderGGUF'); assert.deepEqual(await f.generate({ modelId: model.id }), answer);
  const prompt = f.state.posted[0].prompt;
  assert.equal(prompt['1'].class_type, 'ClipLoaderGGUF'); assert.equal(prompt['1'].inputs.clip_name, model.filename);
  assert.equal(prompt['3'].class_type, 'TextGenerate'); assert.equal(prompt['3'].inputs.prompt, messages[1].content);
  assert.equal(prompt['0'].inputs.value, messages[0].content + '\n\nReturn exactly one JSON object matching this JSON Schema, without commentary:\n' + JSON.stringify(schema));
  assert.deepEqual(prompt['3'].inputs.image, ['2', 0]); assert.deepEqual(prompt[IMAGE_REMIX_COMFY_OUTPUT_ID].inputs.source, ['3', 0]);
  assert.deepEqual(f.state.sourceCalls, [['get', f.environment.id, 'owned-source'], ['upload', f.environment.id, 'owned-source']]);
  const job = (await f.stored()).jobs[0];
  assert.equal(job.name, 'Image · AI remix'); assert.equal(job.origin, 'composer-image-remix'); assert.equal(job.recipeId, IMAGE_REMIX_COMFY_RECIPE_ID);
  assert.equal(job.outputNodeId, IMAGE_REMIX_COMFY_OUTPUT_ID); assert.equal(job.settings.modelId, model.id); assert.equal(job.settings.model, model.filename);
  assert.equal(job.settings.sourceId, 'owned-source'); assert.equal(job.settings.lastSourceId, undefined); assert.deepEqual(JSON.parse(job.text), answer);
  assert.deepEqual(job.prompt, prompt); assert.deepEqual(job.graph, f.state.posted[0].extra_data.extra_pnginfo.workflow);
  for (const route of ['/video/jobs/native-remix-1', '/video/prompt-assist/jobs/native-remix-1', '/image/jobs/native-remix-1']) {
    await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/environments/' + f.environment.id + route }), { statusCode: 404 });
  }
});

test('image native history only accepts the exact known origin, recipe and output graph', async t => {
  const f = await fixture(t); await f.generate(); const base = (await f.stored()).jobs[0];
  const mutations = [
    job => {}, job => { job.recipeId = 'video-ai-text-encoder'; }, job => { job.outputNodeId = '99'; },
    job => { job.prompt['4'].class_type = 'OtherPreview'; }, job => { job.prompt['4'].inputs.source = ['3', 1]; },
    job => { job.prompt['3'].class_type = 'TextGenerateLTX2Prompt'; }, job => { job.origin = 'composer-video-ideas'; }, job => { delete job.origin; },
  ];
  const jobs = mutations.map((mutate, index) => {
    const job = structuredClone(base); job.id = job.promptId = 'seeded-remix-' + index; job.status = 'queued'; job.outputsFinalized = false;
    delete job.text; mutate(job); f.state.records[job.promptId] = completed(outputs(answer)); return job;
  });
  await f.reopenWithJobs(jobs);
  for (const job of jobs) await f.service.execution.history(f.environment.id, job.promptId);
  const saved = await f.stored(); assert.deepEqual(JSON.parse(saved.jobs[0].text), answer);
  for (const job of saved.jobs.slice(1)) assert.equal(job.text ?? null, null, job.promptId);
  assert.equal(f.state.posted.length, 1);
});

test('image native generation refuses untrusted previews and stale model/source identities without a fallback', async t => {
  let values = outputs(answer); const f = await fixture(t, { result: () => values });
  for (const text of [undefined, [JSON.stringify(answer), JSON.stringify(answer)], [7], ['bad\0text'], ['x'.repeat(131073)]]) {
    values = { '3': { text: [JSON.stringify(answer)] }, '99': { text: [JSON.stringify(answer)] }, ...(text === undefined ? {} : { '4': { text } }) };
    await assert.rejects(f.generate(), { code: 'invalid-ai-output' }); assert.equal((await f.stored()).jobs.at(-1).text, null);
  }
  const model = (await f.service.imageRemixRuntime.status(f.environment.id)).models[0], submitted = f.state.posted.length;
  f.schemas.CLIPLoader.input.required.clip_name[0] = ['replacement-encoder.weights'];
  await assert.rejects(f.generate({ modelId: model.id }), { code: 'comfy-ai-model-unavailable' });
  await assert.rejects(f.generate({ sourceId: 'foreign-source' }), { statusCode: 404 });
  assert.equal(f.state.posted.length, submitted); assert.equal(f.state.requests.some(request => request.path.endsWith('/cancel')), false);
});

test('image native cancellation targets only its owned queued job', async t => {
  const f = await fixture(t, { result: () => null }), controller = new AbortController();
  const pending = f.generate({ signal: controller.signal }), rejected = assert.rejects(pending, { code: 'generation-cancelled' });
  await until(() => f.state.requests.some(request => request.path === '/history/native-remix-1')); controller.abort(); await rejected;
  assert.deepEqual(f.state.requests.filter(request => request.method === 'POST' && request.path !== '/prompt'), [
    { path: '/api/jobs/native-remix-1/cancel', method: 'POST', body: {} },
  ]);
  assert.equal(f.state.queued.has('foreign-pending'), true); assert.equal(f.state.running.has('foreign-running'), true);
  assert.equal(f.state.queued.has('native-remix-1'), false); assert.equal((await f.stored()).jobs[0].status, 'canceled');
});

test('image native output waits for finalized designated history after early execution success', async t => {
  const f = await fixture(t, { result: () => null }); let settled = false;
  const pending = f.generate(); pending.then(() => { settled = true; }, () => { settled = true; });
  const historyReads = () => f.state.requests.filter(request => request.path === '/history/native-remix-1').length;
  await until(historyReads); f.state.queued.delete('native-remix-1');
  f.state.sockets.at(-1).emit('execution_success', { prompt_id: 'native-remix-1', timestamp: Date.now() });
  const before = historyReads(); await until(() => settled || historyReads() >= before + 2); assert.equal(settled, false);
  f.state.records['native-remix-1'] = completed(outputs(answer)); assert.deepEqual(await pending, answer);
  assert.equal((await f.stored()).jobs[0].outputsFinalized, true); assert.equal(f.state.posted.length, 1);
});

test('image native preparation participates in busy checks and shutdown drains it before shared sources close', async t => {
  const f = await fixture(t, { foreignJobs: false }); f.state.uploadHold = gate();
  const pending = f.generate(), rejected = assert.rejects(pending, { code: 'generation-cancelled' }); await f.state.uploadHold.started;
  assert.equal(f.service.imageRemixRuntime.isPreparing(f.environment.id), true); assert.equal(f.service.videoIdeasRuntime.isPreparing(f.environment.id), false);
  assert.equal(await f.service.isImageEditPromptBusy(f.environment.id), true);
  let finished = false; const closing = f.service.close(); closing.then(() => { finished = true; });
  await pause(10); assert.equal(finished, false); assert.equal(f.state.sourceClosed, false);
  f.state.uploadHold.release(); await rejected; await closing; assert.equal(f.state.sourceClosed, true); assert.equal(f.state.posted.length, 0);
  await assert.rejects(f.service.imageRemixRuntime.status(f.environment.id), { code: 'runtime-closed' });
  await assert.rejects(f.service.videoIdeasRuntime.status(f.environment.id), { code: 'runtime-closed' });
});

test('image service resolves current remix provenance and refuses proof when its feature service is absent', async t => {
  let current = null; const f = await fixture(t, { imageRemix: () => current }), proof = { runId: 'run-one', candidateId: 'candidate-one' };
  assert.throws(() => f.state.imageOptions.resolveRemixProvenance(f.environment.id, proof, 'Selected prompt'), { statusCode: 409 });
  const calls = []; current = { resolveProvenance(...args) { calls.push(args); return { kind: 'image-remix' }; } };
  assert.deepEqual(await f.state.imageOptions.resolveRemixProvenance(f.environment.id, proof, 'Selected prompt'), { kind: 'image-remix' });
  assert.deepEqual(calls, [[f.environment.id, proof, 'Selected prompt']]);
});

test('closing the image runtime independently preserves Video native status and execution ownership', async t => {
  const f = await fixture(t); await f.service.imageRemixRuntime.close();
  await assert.rejects(f.service.imageRemixRuntime.status(f.environment.id), { code: 'runtime-closed' });
  const catalog = await f.service.videoIdeasRuntime.status(f.environment.id); assert.equal(catalog.ready, true);
  assert.deepEqual(await f.service.videoIdeasRuntime.generate({ environmentId: f.environment.id, modelId: catalog.models[0].id, messages, schema, maxTokens: 512 }), answer);
  const job = (await f.stored()).jobs[0]; assert.equal(job.origin, 'composer-video-ideas'); assert.equal(job.recipeId, 'video-ai-text-encoder');
  assert.equal(job.name, 'Video · AI planning'); assert.deepEqual(f.state.sourceCalls, []);
});

test('failure to create the image runtime rolls back the Video runtime before shared source ownership', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-image-remix-native-rollback-')), closed = [];
  t.after(async () => { assert.equal(dirname(resolve(directory)), resolve(tmpdir())); assert.ok(basename(directory).startsWith('awiw-image-remix-native-rollback-')); await rm(directory, { recursive: true, force: true }); });
  const failure = new Error('Image runtime initialization failed.');
  let sourcesClosed = false;
  await assert.rejects(createComfyService({ dataDir: directory, serviceFactories: {
    videoSources: () => ({ async close() { if (!sourcesClosed) { sourcesClosed = true; closed.push('sources'); } } }),
    videoIdeasRuntime: () => ({ async close() { closed.push('video'); } }),
    imageRemixRuntime: options => { assert.equal(options.purpose, 'image-remix'); throw failure; },
  } }), failure);
  assert.deepEqual(closed, ['video', 'sources']);
});
