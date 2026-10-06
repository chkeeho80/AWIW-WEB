import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import sharp from 'sharp';
import { createComfyService } from '../backend/comfy.mjs';
import { createVideoIdeasService, videoIdeasSchema } from '../backend/video-ideas.mjs';
import { createVideoIdeasComfyRuntime } from '../backend/video-ideas-comfy-runtime.mjs';
import { videoPromptFixtureSchemas } from './helpers/comfy-video-prompt-fixture.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const completed = outputs => ({ status: { completed: true, status_str: 'success', messages: [
  ['execution_start', { timestamp: Date.parse('2026-10-05T00:00:00Z') }],
  ['execution_success', { timestamp: Date.parse('2026-10-05T00:00:03Z') }],
] }, outputs });
const objectSchema = { type: 'object', properties: { description: { type: 'string', minLength: 5, maxLength: 200 } }, required: ['description'], additionalProperties: false };
const messages = [{ role: 'system', content: 'Describe a neutral object in one JSON object.' }, { role: 'user', content: 'A ceramic cup rests on a table.' }];
const output = value => ({ '3': { text: ['Thinking is not a model answer.'] }, '4': { text: [JSON.stringify(value)] }, '99': { text: ['An unrelated preview is not a model answer.'] } });

async function until(read, predicate = Boolean) {
  for (let attempt = 0; attempt < 150; attempt++) { const value = await read(); if (predicate(value)) return value; await pause(5); }
  assert.fail('The fake native planning job did not reach the expected state.');
}

async function fixture(t, { result = () => output({ description: 'A ceramic cup rests on a table.' }), executionError = '' } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-ideas-native-'));
  const schemas = videoPromptFixtureSchemas();
  schemas.TextGenerate = structuredClone(schemas.TextGenerateLTX2Prompt);
  schemas.TextGenerate.python_module = 'comfy_extras.nodes_textgen'; schemas.TextGenerate.output = ['STRING', 'STRING'];
  schemas.ImageBatch = { python_module: 'nodes', input: { required: { image1: ['IMAGE', {}], image2: ['IMAGE', {}] } }, output: ['IMAGE'] };
  schemas.CLIPLoader.input.required.clip_name[0].push('custom/qwen-text.gguf', 'research/t5-encoder.weights');
  const requests = [], posted = [], records = {}, sourceCalls = [], planners = [], sockets = [];
  const queued = new Set(['foreign-pending']), running = new Set(['foreign-running']);
  const originalWebSocket = globalThis.WebSocket;
  globalThis.WebSocket = class extends EventTarget {
    readyState = 1;
    constructor() { super(); sockets.push(this); }
    close() { this.readyState = 3; }
    emit(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
  };
  let service, environment;
  const remote = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost'), chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks)) : undefined;
    requests.push({ path: url.pathname, method: req.method, body });
    res.setHeader('Content-Type', 'application/json');
    const reply = value => res.end(JSON.stringify(value));
    if (url.pathname === '/system_stats') return reply({ system: { comfyui_version: 'fixture' }, devices: [] });
    if (url.pathname === '/object_info') return reply(schemas);
    if (url.pathname === '/prompt') {
      const id = 'native-plan-' + (posted.length + 1); posted.push(body);
      const values = result(body, id);
      if (executionError) records[id] = { status: { completed: false, status_str: 'error', messages: [['execution_error', { exception_message: executionError }]] }, outputs: {} };
      else if (values) records[id] = completed(values); else queued.add(id);
      return reply({ prompt_id: id, number: posted.length });
    }
    if (url.pathname === '/queue') return reply({ queue_running: [...running].map(id => [1, id]), queue_pending: [...queued].map(id => [2, id]) });
    if (url.pathname.startsWith('/history')) { const id = url.pathname.split('/')[2]; return reply(id ? records[id] ? { [id]: records[id] } : {} : records); }
    if (/^\/api\/jobs\/[^/]+\/cancel$/.test(url.pathname)) { const id = decodeURIComponent(url.pathname.split('/')[3]); queued.delete(id); running.delete(id); return reply({ cancelled: true }); }
    res.statusCode = 404; reply({});
  });
  t.after(async () => {
    try { for (const planner of planners) await planner.close(); await service?.close(); }
    finally {
      globalThis.WebSocket = originalWebSocket;
      remote.closeAllConnections(); if (remote.listening) await new Promise(done => remote.close(done));
      assert.equal(dirname(resolve(directory)), resolve(tmpdir())); assert.ok(basename(directory).startsWith('awiw-video-ideas-native-'));
      await rm(directory, { recursive: true, force: true });
    }
  });
  await listenForFetch(remote);
  service = await createComfyService({ dataDir: directory, serviceFactories: {
    videoIdeasRuntime: options => createVideoIdeasComfyRuntime({ ...options, pollMs: 5, timeoutMs: 2000 }),
    videoSources: () => ({
      async get(environmentId, sourceId) {
        sourceCalls.push(['get', environmentId, sourceId]);
        if (environmentId !== environment.id || !['source-current', 'source-ending'].includes(sourceId)) throw Object.assign(new Error('The image is not owned by this environment.'), { statusCode: 404 });
        return { id: sourceId };
      },
      async upload(environmentId, sourceId) { sourceCalls.push(['upload', environmentId, sourceId]); return 'awiw_video_inputs/' + sourceId + '.png'; },
      async handle() { return null; }, async close() {},
    }),
  } });
  environment = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Native planning fixture', url: 'http://127.0.0.1:' + remote.address().port } })).data;
  const base = '/api/comfy/environments/' + environment.id;
  const call = (suffix, body, method = body === undefined ? 'GET' : 'POST') => service.handle({ method, path: base + suffix, body });
  const generate = async patch => {
    const catalog = await service.videoIdeasRuntime.status(environment.id);
    return service.videoIdeasRuntime.generate({ environmentId: environment.id, modelId: catalog.models[0].id, messages, schema: objectSchema, maxTokens: 512, ...patch });
  };
  return { directory, service, environment, schemas, requests, posted, records, queued, running, sourceCalls, sockets, call, generate,
    stored: async () => JSON.parse(await readFile(join(directory, 'comfy/state.json'), 'utf8')),
    async planner(options) { const planner = await createVideoIdeasService({ dataDir: directory, textEncoderRuntime: service.videoIdeasRuntime, ...options }); planners.push(planner); return planner; },
  };
}

test('native planning uses the current Comfy text encoder and registered image nodes, with owned PreviewAny output', async t => {
  const f = await fixture(t), catalog = await f.service.videoIdeasRuntime.status(f.environment.id);
  assert.equal(catalog.ready, true); assert.equal(catalog.models.length, 6);
  assert.deepEqual(catalog.models.map(model => model.filename), f.schemas.CLIPLoader.input.required.clip_name[0]);
  assert.ok(catalog.models.every(model => model.compatibility === 'unverified'));
  const model = catalog.models.find(item => item.filename === 'gemma_3_12B_it_fp8_scaled.safetensors');
  assert.match(model.id, /^comfy-te-[a-f0-9]+$/); assert.equal(model.provider, 'comfy'); assert.equal(model.environmentId, f.environment.id);
  assert.equal(model.available, true); assert.equal(model.installed, true); assert.equal(model.vision.installed, true); assert.equal(model.supportsEndingFrame, true);
  const expected = { description: 'A ceramic cup rests on a table.' };
  assert.deepEqual(await f.generate({ modelId: model.id, sourceId: 'source-current', lastSourceId: 'source-ending' }), expected);
  const prompt = f.posted[0].prompt;
  assert.equal(prompt['1'].class_type, 'CLIPLoader'); assert.equal(prompt['1'].inputs.clip_name, model.filename); assert.equal(prompt['1'].inputs.type, 'ltxv');
  assert.equal(prompt['3'].class_type, 'TextGenerate'); assert.equal(prompt['3'].inputs.thinking, false); assert.deepEqual(prompt['3'].inputs.system_prompt, ['0', 0]);
  assert.equal(prompt['4'].class_type, 'PreviewAny'); assert.deepEqual(prompt['4'].inputs.source, ['3', 0]);
  assert.equal(prompt['2'].inputs.image, 'awiw_video_inputs/source-current.png'); assert.equal(prompt['5'].inputs.image, 'awiw_video_inputs/source-ending.png');
  assert.equal(prompt['6'].class_type, 'ImageBatch'); assert.deepEqual(prompt['6'].inputs, { image1: ['2', 0], image2: ['5', 0] }); assert.deepEqual(prompt['3'].inputs.image, ['6', 0]);
  assert.deepEqual(f.sourceCalls, [['get', f.environment.id, 'source-current'], ['get', f.environment.id, 'source-ending'], ['upload', f.environment.id, 'source-current'], ['upload', f.environment.id, 'source-ending']]);
  const job = (await f.stored()).jobs.find(item => item.promptId === 'native-plan-1');
  assert.equal(job.origin, 'composer-video-ideas'); assert.equal(job.recipeId, 'video-ai-text-encoder'); assert.equal(job.outputNodeId, '4'); assert.equal(job.status, 'complete');
  assert.deepEqual(JSON.parse(job.text), expected); assert.equal(job.settings.modelId, model.id); assert.equal(job.settings.model, model.filename); assert.equal(job.settings.sourceId, 'source-current');
  assert.deepEqual(job.prompt, prompt); assert.deepEqual(job.graph, f.posted[0].extra_data.extra_pnginfo.workflow);
  const before = f.requests.length;
  for (const route of ['/video/prompt-assist/jobs/native-plan-1', '/video/jobs/native-plan-1', '/image/jobs/native-plan-1', '/music/jobs/native-plan-1']) await assert.rejects(f.call(route), error => error.statusCode === 404);
  await assert.rejects(f.call('/video/prompt-assist/jobs/native-plan-1/cancel', {}), error => error.statusCode === 404);
  assert.equal(f.requests.length, before, 'A legacy or foreign-origin route cannot read or cancel the new native job');
});

test('installed custom Qwen and T5 filenames can be tried without rewriting the planning request or selecting a fallback', async t => {
  const f = await fixture(t), catalog = await f.service.videoIdeasRuntime.status(f.environment.id), originalMessages = structuredClone(messages);
  for (const [index, filename] of ['custom/qwen-text.gguf', 'research/t5-encoder.weights'].entries()) {
    const model = catalog.models.find(item => item.filename === filename);
    assert.ok(model, 'Every installed safe loader filename is offered even before architecture compatibility is known');
    assert.equal(model.compatibility, 'unverified'); assert.equal(model.environmentId, f.environment.id);
    assert.deepEqual(await f.generate({ modelId: model.id, messages: originalMessages }), { description: 'A ceramic cup rests on a table.' });
    const prompt = f.posted[index].prompt;
    assert.equal(prompt['1'].inputs.clip_name, filename); assert.equal(prompt['1'].inputs.type, 'ltxv');
    assert.equal(prompt['3'].class_type, 'TextGenerate'); assert.equal(prompt['3'].inputs.prompt, originalMessages[1].content);
    assert.equal(prompt['0'].inputs.value, originalMessages[0].content + '\n\nReturn exactly one JSON object matching this JSON Schema, without commentary:\n' + JSON.stringify(objectSchema));
    assert.deepEqual(prompt['4'].inputs.source, ['3', 0]);
    const stored = (await f.stored()).jobs.find(job => job.promptId === 'native-plan-' + (index + 1));
    assert.equal(stored.settings.modelId, model.id); assert.equal(stored.settings.model, filename);
  }
  assert.equal(f.posted.length, 2); assert.deepEqual(originalMessages, messages); assert.deepEqual(f.sourceCalls, []);
});

test('native planning refuses missing designated output and stale loader/source choices before any fallback inference', async t => {
  const f = await fixture(t, { result: () => ({ '3': { text: [JSON.stringify({ description: 'Do not use the raw generator result.' })] }, '99': { text: [JSON.stringify({ description: 'Do not use an unrelated preview.' })] } }) });
  await assert.rejects(f.generate(), error => error.code === 'invalid-ai-output');
  assert.equal((await f.stored()).jobs[0].text, null); assert.equal(f.posted.length, 1);
  const model = (await f.service.videoIdeasRuntime.status(f.environment.id)).models[0];
  f.schemas.CLIPLoader.input.required.clip_name[0] = ['gemma4_e4b_it_fp8_scaled.safetensors'];
  await assert.rejects(f.generate({ modelId: model.id }), error => error.code === 'comfy-ai-model-unavailable');
  await assert.rejects(f.generate({ sourceId: 'source-not-owned' }), error => error.statusCode === 404);
  assert.equal(f.posted.length, 1, 'A stale model or foreign image never submits another native prompt');
  assert.equal(f.sourceCalls.some(([action]) => action === 'upload'), false);
});

test('aborting native planning cancels only its exact queued Comfy job and leaves unrelated work intact', async t => {
  const f = await fixture(t, { result: () => null }), controller = new AbortController();
  const pending = f.generate({ signal: controller.signal });
  const rejected = assert.rejects(pending, error => error.code === 'generation-cancelled');
  await until(() => f.requests.some(request => request.path === '/history/native-plan-1'));
  controller.abort(); await rejected;
  const mutations = f.requests.filter(request => request.method === 'POST' && request.path !== '/prompt');
  assert.deepEqual(mutations, [{ path: '/api/jobs/native-plan-1/cancel', method: 'POST', body: {} }]);
  assert.equal(f.queued.has('foreign-pending'), true); assert.equal(f.running.has('foreign-running'), true); assert.equal(f.queued.has('native-plan-1'), false);
  assert.equal(f.requests.some(request => request.path === '/interrupt' || request.path === '/queue' && request.method === 'POST'), false);
  assert.equal((await f.stored()).jobs.find(job => job.promptId === 'native-plan-1').status, 'canceled');
});

test('native planning waits for owned PreviewAny history after an early WebSocket execution success', async t => {
  const f = await fixture(t, { result: () => null }), schema = structuredClone(videoIdeasSchema);
  schema.properties.candidates.items.properties.approachId.enum = ['plan1', 'plan2', 'plan3'];
  let settled = false;
  const pending = f.generate({ schema, maxTokens: 3500 });
  pending.then(() => { settled = true; }, () => { settled = true; });
  const historyReads = () => f.requests.filter(request => request.path === '/history/native-plan-1').length;
  await until(historyReads);
  f.queued.delete('native-plan-1');
  f.sockets.at(-1).emit('execution_success', { prompt_id: 'native-plan-1', timestamp: Date.parse('2026-10-05T00:00:03Z') });
  const before = historyReads();
  await until(() => settled || historyReads() >= before + 2);
  assert.equal(settled, false, 'Execution success without published output must neither complete nor reject structured planning');
  const waiting = (await f.stored()).jobs.find(job => job.promptId === 'native-plan-1');
  assert.equal(waiting.status, 'complete'); assert.equal(Boolean(waiting.outputsFinalized), false); assert.equal(waiting.text ?? null, null);
  f.records['native-plan-1'] = completed(output(plans()));
  assert.deepEqual(await pending, plans());
  const finalized = (await f.stored()).jobs.find(job => job.promptId === 'native-plan-1');
  assert.equal(finalized.outputsFinalized, true); assert.deepEqual(JSON.parse(finalized.text), plans());
  assert.equal(f.posted.length, 1, 'Delayed history must not submit a replacement inference');
  assert.equal(f.requests.some(request => request.path.endsWith('/cancel')), false);
});

// Controlled neutral output validates integration and persistence, not model quality.
const plans = () => ({ candidates: [
  { approachId: 'plan1', title: 'A cup lifted', summary: 'A hand lifts the cup and returns it.', motion: 'A hand grips the handle and raises the cup before setting it down.', camera: 'A stationary medium close view keeps the cup centered.', beats: [{ phase: 'start', description: 'The cup rests by the window.' }, { phase: 'middle', description: 'The cup rises with the hand.' }, { phase: 'end', description: 'The cup returns to the table.' }], prompt: 'A red ceramic cup rests beside a window. A hand gently lifts its handle, holds it briefly in the sunlight and places it back on the wooden table. The camera remains still in a medium close view.' },
  { approachId: 'plan2', title: 'Around the cup', summary: 'An orbit reveals the ceramic handle.', motion: 'The cup and table stay motionless throughout.', camera: 'A shallow rightward orbit reveals the curved handle and window behind.', beats: [{ phase: 'start', description: 'The rim fills the initial view.' }, { phase: 'middle', description: 'The camera glides around the curved body.' }, { phase: 'end', description: 'The handle comes into view.' }], prompt: 'At rim level, a red ceramic cup sits motionless on a table near a window. A shallow rightward camera orbit reveals the curved handle and the window behind the cup, creating gentle parallax while keeping the same quiet scene.' },
  { approachId: 'plan3', title: 'Rain and reflections', summary: 'Raindrops scatter changing light on the table.', motion: 'Water droplets slide down the glass while soft reflections ripple.', camera: 'A locked wide composition holds the cup and rainy window.', beats: [{ phase: 'start', description: 'Cloudy reflections cover the table.' }, { phase: 'middle', description: 'Rain streams across the window.' }, { phase: 'end', description: 'A soft glow appears through the clouds.' }], prompt: 'A red ceramic cup stands by a rainy window in a locked wide composition. Droplets trace the glass as dim cloud reflections ripple across the tabletop. The sky gradually brightens, leaving a soft glow around the unchanged cup.' },
] });

test('Video AI model selection completes three plans through Comfy while the managed AI runtime is unavailable', async t => {
  const f = await fixture(t, { result: () => output(plans()) });
  const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123456' } }).png().toBuffer();
  const sourceReads = [], managedCalls = [];
  const runtime = { async status() { return { ready: false, models: [], selectedModelIds: [], runtime: { installed: false } }; }, async generate(args) { managedCalls.push(args); throw new Error('The managed runtime must not run for a Comfy model selection.'); } };
  const planner = await f.planner({ runtime, readSourceImage: async (environmentId, sourceId) => { sourceReads.push([environmentId, sourceId]); return { buffer, name: 'Current cup.png' }; } });
  const status = await planner.status(f.environment.id), model = status.runtime.models.find(item => item.provider === 'comfy');
  assert.equal(status.runtime.ready, false); assert.equal(status.textEncoders.ready, true); assert.equal(status.imageReady, false); assert.equal(status.imageModelId, '');
  const input = { environmentId: f.environment.id, projectId: 'project-one', sceneId: 'scene-one', recipeId: 'wan22-i2v', mode: 'image', sourceId: 'source-current', idea: 'A red ceramic cup beside a window.', prompt: '', duration: 49 / 16, language: 'English' };
  await assert.rejects(planner.start(input), error => error.statusCode === 409);
  assert.equal(f.posted.length, 0, 'An unverified encoder cannot become the automatic image model');
  assert.deepEqual(sourceReads, []); assert.deepEqual(f.sourceCalls, []); assert.deepEqual(managedCalls, []);
  const initial = await planner.start({ ...input, modelId: model.id });
  const run = await until(() => planner.read(initial.id), value => !['queued', 'running'].includes(value.status));
  assert.equal(run.status, 'complete', run.error); assert.equal(run.candidates.length, 3); assert.equal(run.completedStages, 3);
  assert.equal(run.input.modelProvider, 'comfy'); assert.equal(run.input.modelId, model.id); assert.equal(run.input.modelFilename, model.filename); assert.equal(run.input.modelName, model.name);
  assert.equal(run.input.sourceName, 'Current cup.png'); assert.deepEqual(sourceReads, [[f.environment.id, 'source-current']]); assert.deepEqual(managedCalls, []);
  assert.deepEqual(run.candidates.map(candidate => candidate.approachId), ['action', 'camera', 'atmosphere']);
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), plans().candidates.map(candidate => candidate.prompt));
  assert.equal(f.posted.length, 1); assert.equal(f.posted[0].prompt['1'].inputs.clip_name, model.filename);
  const schemaText = f.posted[0].prompt['0'].inputs.value;
  assert.match(schemaText, /plan1/); assert.match(schemaText, /plan2/); assert.match(schemaText, /plan3/);
  assert.equal((await f.stored()).jobs.find(job => job.promptId === 'native-plan-1').origin, 'composer-video-ideas');
});

test('an incompatible installed encoder leaves the scene and prompt in planning history with its filename and no fallback', async t => {
  const f = await fixture(t, { executionError: 'The fixture encoder cannot generate text with this loader.' }), managedCalls = [];
  const runtime = {
    async status() { return { ready: true, selectedModelIds: ['managed-writer'], runtime: { installed: true }, models: [{ id: 'managed-writer', installed: true }] }; },
    async generate(args) { managedCalls.push(args); throw new Error('A native model failure must not silently change the selected model.'); },
  };
  const planner = await f.planner({ runtime }), status = await planner.status(f.environment.id);
  const model = status.runtime.models.find(item => item.filename === 'research/t5-encoder.weights');
  assert.ok(model); assert.equal(model.compatibility, 'unverified');
  const input = { environmentId: f.environment.id, projectId: 'project-retained', sceneId: 'scene-retained', recipeId: 'wan22-i2v', mode: 'text', sourceId: '', modelId: model.id,
    idea: 'A ceramic cup beside a rainy window.', prompt: 'The red cup stays on the table while rain runs down the glass.', duration: 49 / 16, language: 'English' };
  const initial = await planner.start(input), run = await until(() => planner.read(initial.id), value => !['queued', 'running'].includes(value.status));
  assert.equal(run.status, 'failed'); assert.equal(run.errorCode, 'comfy-ai-generation-failed'); assert.ok(run.error.includes(model.filename), run.error);
  assert.deepEqual(run.candidates, []); assert.equal(run.input.modelId, model.id); assert.equal(run.input.modelFilename, model.filename); assert.equal(run.input.modelProvider, 'comfy');
  for (const field of ['projectId', 'sceneId', 'recipeId', 'idea', 'prompt', 'duration']) assert.equal(run.input[field], input[field]);
  const saved = (await planner.status()).runs.find(item => item.id === initial.id);
  assert.equal(saved.status, 'failed'); assert.equal(saved.input.prompt, input.prompt); assert.equal(saved.input.sceneId, input.sceneId); assert.equal(saved.error, run.error);
  assert.equal(f.posted.length, 1); assert.equal(f.posted[0].prompt['1'].inputs.clip_name, model.filename); assert.deepEqual(managedCalls, []);
  const child = (await f.stored()).jobs.find(job => job.promptId === 'native-plan-1');
  assert.equal(child.origin, 'composer-video-ideas'); assert.equal(child.status, 'failed'); assert.equal(child.settings.model, model.filename);
});
