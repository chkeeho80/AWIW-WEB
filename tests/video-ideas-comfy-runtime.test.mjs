import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { createVideoIdeasComfyRuntime, VIDEO_IDEAS_COMFY_RECIPE_ID, VIDEO_IDEAS_COMFY_OUTPUT_ID, IMAGE_REMIX_COMFY_RECIPE_ID, IMAGE_REMIX_COMFY_OUTPUT_ID } from '../backend/video-ideas-comfy-runtime.mjs';
import { videoPromptFixtureSchemas } from './helpers/comfy-video-prompt-fixture.mjs';

const schema = { type: 'object', properties: { plan: { type: 'string', minLength: 1 } }, required: ['plan'], additionalProperties: false };
const messages = [{ role: 'system', content: 'Keep these exact planning instructions. 한글도 보존.' }, { role: 'user', content: 'An authored idea: "stay still".' }];
function gate() { let release, enter; return { wait: new Promise(resolve => { release = resolve; }), release, started: new Promise(resolve => { enter = resolve; }), enter }; }
async function until(check) { for (let index = 0; index < 100; index++) { if (await check()) return; await pause(2); } assert.fail('Fixture did not reach its expected state.'); }
function fixture(t, options = {}) {
  const schemas = videoPromptFixtureSchemas(); schemas.TextGenerate = schemas.TextGenerateLTX2Prompt; delete schemas.TextGenerateLTX2Prompt;
  schemas.ImageBatch = { python_module: 'nodes', input: { required: { image1: ['IMAGE'], image2: ['IMAGE'] } }, output: ['IMAGE'] };
  const state = { schemas, environment: { id: 'env-one' }, connected: true, requests: [], sources: [], uploads: [], submits: [], polls: [], cancels: [],
    job: { status: 'complete', text: '{"plan":"Authored result"}' }, hold: null, cancelHold: null, ...options };
  const runtime = createVideoIdeasComfyRuntime({ pollMs: 1, timeoutMs: 1000,
    getEnvironment(id) { if (id !== state.environment.id) throw Object.assign(new Error('Unknown environment'), { statusCode: 404 }); return state.environment; },
    async check() { return { connection: state.connected ? 'connected' : 'disconnected' }; },
    async request(env, path, options) { state.requests.push({ env, path, options }); if (state.catalogHold) { state.catalogHold.enter(); await state.catalogHold.wait; } return state.schemas; },
    sources: { async get(env, id) { state.sources.push({ env, id }); if (!['start', 'end'].includes(id)) throw Object.assign(new Error('Unknown owned image'), { statusCode: 404 }); return { id, width: 100, height: 100 }; },
      async upload(env, id) { state.uploads.push({ env, id }); if (state.uploadHold) { state.uploadHold.enter(); await state.uploadHold.wait; } return `awiw_video_inputs/${id}.png`; } },
    async submit(env, body) { state.submits.push({ env, body }); if (state.hold) { state.hold.enter(); await state.hold.wait; } return state.receipt || { prompt_id: 'owned-prompt', job: { promptId: 'owned-prompt' } }; },
    async getJob(env, id) { state.polls.push({ env, id }); if (state.pollHold) { state.pollHold.enter(); await state.pollHold.wait; } if (state.pollError) throw state.pollError; return state.job; },
    async cancelJob(env, id) { state.cancels.push({ env, id }); if (state.cancelHold) { state.cancelHold.enter(); await state.cancelHold.wait; } return { cancelled: true }; },
    ...(options.runtime || {}),
  });
  t.after(async () => { for (const key of ['hold', 'catalogHold', 'uploadHold', 'pollHold', 'cancelHold']) state[key]?.release(); await runtime.close(); });
  return { state, runtime, async input(overrides = {}) { return { environmentId: 'env-one', modelId: (await runtime.status('env-one')).models[0].id, messages: structuredClone(messages), schema: structuredClone(schema), maxTokens: 2048, ...overrides }; } };
}

test('catalog exposes every registered loader file without architecture or extension filtering', async t => {
  const f = fixture(t), files = f.state.schemas.CLIPLoader.input.required.clip_name[0];
  files.push('t5xxl_fp16.safetensors', 'clip_l.safetensors', 'mmproj-gemma4-e4b.gguf', 'custom/qwen-text.gguf',
    'experimental/encoder.weights', 'gemma4_e4b.safetensors', '../gemma_3_12b_it.safetensors',
    'C:/private/gemma_3_12b_it.safetensors', 'https://private/gemma_3_12b_it.safetensors', 'nested/gemma_3_12b_it.safetensors', files[0]);
  const first = await f.runtime.status('env-one'), second = await f.runtime.status('env-one');
  assert.equal(first.ready, true); assert.equal(first.models.length, 11); assert.deepEqual(first, second);
  for (const model of first.models) {
    assert.match(model.id, /^comfy-te-[a-f0-9]{32}$/); assert.equal(model.environmentId, 'env-one'); assert.equal(model.provider, 'comfy');
    assert.equal(model.installed, true); assert.equal(model.available, true); assert.equal(model.vision.installed, true); assert.equal(model.supportsEndingFrame, true);
    assert.equal(model.name, model.filename); assert.equal(model.compatibility, 'unverified'); assert.equal(model.loader, 'CLIPLoader');
  }
  first.models[0].name = 'mutated'; assert.notEqual((await f.runtime.status('env-one')).models[0].name, 'mutated');
  f.state.environment = { id: 'env-two' }; assert.notEqual((await f.runtime.status('env-two')).models[0].id, second.models[0].id);
  f.state.connected = false; assert.deepEqual((await f.runtime.status('env-two')).models, []); assert.equal((await f.runtime.status('env-two')).ready, false);
});

test('GGUF loader choices extend the complete inventory while duplicate filenames retain the native loader', async t => {
  const f = fixture(t), existing = await f.runtime.status('env-one');
  f.state.schemas.ClipLoaderGGUF = structuredClone(f.state.schemas.CLIPLoader);
  f.state.schemas.ClipLoaderGGUF.python_module = 'custom_nodes.gguf';
  f.state.schemas.ClipLoaderGGUF.input.required.clip_name[0].push('custom/qwen-trial.gguf', 'projector.gguf');
  const catalog = await f.runtime.status('env-one'); assert.equal(catalog.models.length, 6);
  assert.equal(catalog.models[0].id, existing.models[0].id); assert.equal(catalog.models[0].loader, 'CLIPLoader');
  const selected = catalog.models.find(model => model.filename === 'custom/qwen-trial.gguf');
  assert.equal(selected.loader, 'ClipLoaderGGUF'); assert.equal(selected.available, true); assert.equal(selected.compatibility, 'unverified');
  await f.runtime.generate(await f.input({ modelId: selected.id }));
  assert.equal(f.state.submits[0].body.prompt['1'].class_type, 'ClipLoaderGGUF');
  assert.equal(f.state.submits[0].body.prompt['1'].inputs.clip_name, selected.filename);
  f.state.schemas.ClipLoaderGGUF.input.required.unrecognized = ['STRING'];
  const unavailable = (await f.runtime.status('env-one')).models.find(model => model.id === selected.id);
  assert.equal(unavailable.available, false);
  await assert.rejects(f.runtime.generate(await f.input({ modelId: selected.id })), { code: 'comfy-ai-unavailable' });
  assert.equal(f.state.submits.length, 1);
  delete f.state.schemas.ClipLoaderGGUF;
  await assert.rejects(f.runtime.generate(await f.input({ modelId: selected.id })), { code: 'comfy-ai-model-unavailable' });
});

test('text planning preserves system/user text and schema, uses neutral native TextGenerate, and returns validated JSON', async t => {
  const f = fixture(t), input = await f.input(), generating = f.runtime.generate(input);
  input.messages[0].content = 'Caller mutation'; input.schema.required.push('evil');
  assert.equal(f.runtime.isPreparing('env-one'), true);
  assert.deepEqual(await generating, { plan: 'Authored result' }); assert.equal(f.runtime.isPreparing(), false);
  const { body } = f.state.submits[0];
  assert.equal(body.name, 'Video · AI planning'); assert.equal(body.imageRemix, undefined);
  assert.equal(body.videoIdeas.recipeId, VIDEO_IDEAS_COMFY_RECIPE_ID); assert.equal(body.videoIdeas.outputNodeId, VIDEO_IDEAS_COMFY_OUTPUT_ID);
  assert.equal(body.prompt['3'].class_type, 'TextGenerate'); assert.equal(body.prompt['3'].inputs.prompt, messages[1].content);
  assert.ok(body.prompt['0'].inputs.value.startsWith(messages[0].content)); assert.ok(body.prompt['0'].inputs.value.endsWith(JSON.stringify(schema)));
  assert.deepEqual(body.prompt['3'].inputs.system_prompt, ['0', 0]); assert.equal(body.prompt['3'].inputs.use_default_template, true);
  assert.equal(body.prompt['3'].inputs.max_length, 2048); assert.deepEqual(body.prompt['4'].inputs.source, ['3', 0]);
  assert.equal(body.prompt['2'], undefined); assert.equal(body.prompt['3'].inputs.image, undefined); assert.equal(f.state.uploads.length, 0);
  assert.equal(body.prompt['1'].inputs.clip_name, body.videoIdeas.settings.model); assert.equal(body.prompt['1'].inputs.type, 'ltxv');
  assert.ok(!JSON.stringify(body).includes('TextGenerateLTX2Prompt'));
});

test('image purpose shares the registered native model inventory and records its own recipe and task name', async t => {
  const video = fixture(t), image = fixture(t, { runtime: { purpose: 'image-remix' } });
  image.state.schemas.CLIPLoader.input.required.clip_name[0].push('custom/qwen-text.gguf', 'research/encoder.weights');
  video.state.schemas = structuredClone(image.state.schemas);
  const catalog = await image.runtime.status('env-one');
  assert.deepEqual(catalog, await video.runtime.status('env-one'));
  const selected = catalog.models.find(model => model.filename === 'custom/qwen-text.gguf');
  const input = await image.input({ modelId: selected.id, sourceId: 'start' });
  assert.deepEqual(await image.runtime.generate(input), { plan: 'Authored result' });
  const { body } = image.state.submits[0];
  assert.equal(body.name, 'Image · AI remix'); assert.equal(body.videoIdeas, undefined);
  assert.equal(body.imageRemix.recipeId, IMAGE_REMIX_COMFY_RECIPE_ID); assert.equal(body.imageRemix.outputNodeId, IMAGE_REMIX_COMFY_OUTPUT_ID);
  assert.equal(IMAGE_REMIX_COMFY_RECIPE_ID, 'awiw-image-remix-ai-v1'); assert.notEqual(IMAGE_REMIX_COMFY_RECIPE_ID, VIDEO_IDEAS_COMFY_RECIPE_ID);
  assert.deepEqual(body.imageRemix.settings, { modelId: selected.id, model: selected.filename, sourceId: 'start' });
  assert.deepEqual(body.prompt[IMAGE_REMIX_COMFY_OUTPUT_ID].inputs.source, ['3', 0]);
  assert.equal(body.prompt['3'].class_type, 'TextGenerate'); assert.deepEqual(body.prompt['3'].inputs.image, ['2', 0]);
  assert.deepEqual(image.state.sources, [{ env: 'env-one', id: 'start' }]); assert.deepEqual(image.state.uploads, image.state.sources);
  await assert.rejects(image.runtime.generate({ ...input, lastSourceId: 'end' }), { code: 'invalid-generation' });
  assert.equal(image.state.submits.length, 1);
});

test('unknown native generation purposes are rejected instead of changing job attribution', () => {
  const callback = () => {};
  for (const purpose of ['arbitrary', '__proto__', null, {}]) assert.throws(() => createVideoIdeasComfyRuntime({ purpose,
    getEnvironment: callback, request: callback, check: callback, submit: callback, getJob: callback, cancelJob: callback,
  }), TypeError);
});

test('starting and ending frames use owned current sources and ordered ImageBatch with valid graph links', async t => {
  const f = fixture(t), input = await f.input({ sourceId: 'start', lastSourceId: 'end' });
  input.messages[1].content = [{ type: 'text', text: 'Start text.' }, { type: 'image_url', image_url: { url: 'https://never-fetch.invalid/private-image' } }, { type: 'text', text: 'End text.' }];
  await f.runtime.generate(input);
  assert.deepEqual(f.state.sources.map(value => value.id), ['start', 'end']); assert.deepEqual(f.state.uploads.map(value => value.id), ['start', 'end']);
  const { prompt, graph, videoIdeas } = f.state.submits[0].body;
  assert.equal(prompt['2'].inputs.image, 'awiw_video_inputs/start.png'); assert.equal(prompt['5'].inputs.image, 'awiw_video_inputs/end.png');
  assert.deepEqual(prompt['6'].inputs, { image1: ['2', 0], image2: ['5', 0] }); assert.deepEqual(prompt['3'].inputs.image, ['6', 0]);
  assert.equal(prompt['3'].inputs.prompt, 'Start text.\nEnd text.'); assert.ok(!JSON.stringify(prompt).includes('never-fetch'));
  assert.deepEqual(videoIdeas.settings.sourceId, 'start'); assert.equal(videoIdeas.settings.lastSourceId, 'end');
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  for (const link of graph.links) { assert.ok(nodes.get(link[1]).order < nodes.get(link[3]).order); assert.equal(nodes.get(link[3]).inputs[link[4]].link, link[0]); }
  assert.equal(nodes.get(3).type, 'TextGenerate'); assert.equal(nodes.get(4).type, 'PreviewAny');
});

test('one image requires no batch node and excludes unrelated or stale caller model identities', async t => {
  const f = fixture(t), input = await f.input({ sourceId: 'start' }); delete f.state.schemas.ImageBatch;
  assert.equal((await f.runtime.status('env-one')).models[0].supportsEndingFrame, false);
  await f.runtime.generate(input); assert.deepEqual(f.state.submits[0].body.prompt['3'].inputs.image, ['2', 0]);
  await assert.rejects(f.runtime.generate({ ...input, lastSourceId: 'end' }), { code: 'comfy-ai-vision-unavailable' });
  await assert.rejects(f.runtime.generate({ ...input, modelId: 'gemma_3_12b_it.safetensors' }), { code: 'comfy-ai-model-unavailable' });
  f.state.schemas.CLIPLoader.input.required.clip_name[0] = ['gemma4_e4b_it_fp8_scaled.safetensors'];
  await assert.rejects(f.runtime.generate(input), { code: 'comfy-ai-model-unavailable' });
  assert.equal(f.state.submits.length, 1); assert.equal(f.state.uploads.length, 1);
});

test('environment, source, message and schema validation happen before uploads or submission', async t => {
  const f = fixture(t), input = await f.input({ sourceId: 'start' });
  const badInputs = [
    { environmentId: 'other-env' }, { environmentId: 'https://remote.invalid' }, { sourceId: 'C:/private.png' },
    { sourceId: 'https://remote.invalid/image.png' }, { sourceId: 'unknown-owned' }, { lastSourceId: 'unknown-owned' }, { sourceId: false }, { lastSourceId: 0 },
    { sourceId: '', lastSourceId: 'end' }, { schema: { type: 'array' } }, { schema: { type: 'object', properties: [] } },
    { maxTokens: 40000 }, { messages: [{ role: 'user', content: 7 }] }, { prompt: 'unsupported raw input' },
  ];
  for (const patch of badInputs) await assert.rejects(f.runtime.generate({ ...input, ...patch }));
  await assert.rejects(f.runtime.generate({ ...input, sourceId: '', messages: [{ role: 'user', content: [{ type: 'text', text: 'Image' }, { type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }] }] }), { code: 'invalid-source' });
  assert.equal(f.state.uploads.length, 0); assert.equal(f.state.submits.length, 0);
});

test('missing or incompatible native nodes fail before side effects and mark models unavailable', async t => {
  for (const mutate of [
    nodes => { delete nodes.TextGenerate; }, nodes => { delete nodes.LoadImage; }, nodes => { delete nodes.TextGenerate.input.optional.image; },
    nodes => { nodes.TextGenerate.python_module = 'custom_nodes.other'; }, nodes => { nodes.TextGenerate.input.required.unrecognized = ['STRING']; },
    nodes => { nodes.CLIPLoader.input.required.type = [['stable_diffusion']]; }, nodes => { nodes.PreviewAny.input.required.source = ['IMAGE']; },
  ]) {
    const f = fixture(t), input = await f.input({ sourceId: 'start' }); mutate(f.state.schemas);
    const status = await f.runtime.status('env-one'); assert.equal(status.ready, false); assert.equal(status.models[0].available, false);
    await assert.rejects(f.runtime.generate(input), { code: 'comfy-ai-unavailable' }); assert.equal(f.state.uploads.length, 0); assert.equal(f.state.submits.length, 0);
  }
});

test('structured output accepts one optional JSON fence and rejects malformed, truncated or schema-invalid text', async t => {
  const f = fixture(t), input = await f.input();
  f.state.job.text = '```json\n{"plan":"Fenced result"}\n```'; assert.deepEqual(await f.runtime.generate(input), { plan: 'Fenced result' });
  for (const text of ['{"plan":', '{}', '{"plan":""}', '{"plan":"ok","extra":true}', '[]', 'prefix {"plan":"x"}', '{"plan":"a"}{"plan":"b"}', 'x'.repeat(131073)]) {
    f.state.job.text = text; await assert.rejects(f.runtime.generate(input), { code: 'invalid-ai-output', statusCode: 422 });
  }
  f.state.job = { status: 'complete', suggestion: '{"plan":"Untrusted other slot"}' };
  await assert.rejects(f.runtime.generate(input), { code: 'invalid-ai-output' }); assert.equal(f.state.cancels.length, 0);
});

test('pre-cancelled generation and cancellation during upload never submit or cancel unrelated jobs', async t => {
  const f = fixture(t), input = await f.input({ sourceId: 'start' }), controller = new AbortController(); controller.abort();
  await assert.rejects(f.runtime.generate({ ...input, signal: controller.signal }), { statusCode: 499 }); assert.equal(f.state.uploads.length, 0);
  f.state.uploadHold = gate(); const active = new AbortController(), pending = f.runtime.generate({ ...input, signal: active.signal });
  const rejected = assert.rejects(pending, { statusCode: 499 }); await f.state.uploadHold.started; active.abort(); f.state.uploadHold.release(); await rejected;
  assert.equal(f.state.submits.length, 0); assert.equal(f.state.cancels.length, 0);
});

test('cancellation during submission waits for ownership receipt then cancels only that confirmed prompt', async t => {
  const f = fixture(t), input = await f.input(), controller = new AbortController(); f.state.hold = gate(); f.state.cancelHold = gate();
  const pending = f.runtime.generate({ ...input, signal: controller.signal }), rejected = assert.rejects(pending, { statusCode: 499 });
  await f.state.hold.started; controller.abort(); assert.equal(f.state.cancels.length, 0); f.state.hold.release(); await f.state.cancelHold.started;
  assert.deepEqual(f.state.cancels, [{ env: 'env-one', id: 'owned-prompt' }]); assert.equal(f.runtime.isPreparing(), true);
  f.state.cancelHold.release(); await rejected; assert.equal(f.state.polls.length, 0); assert.equal(f.runtime.isPreparing(), false);
});

test('polling cancellation and timeout cancel the owned job once without returning late text', async t => {
  const f = fixture(t, { job: { status: 'running' } }), input = await f.input(), controller = new AbortController();
  const pending = f.runtime.generate({ ...input, signal: controller.signal }), rejected = assert.rejects(pending, { statusCode: 499 });
  await until(() => f.state.polls.length > 0); controller.abort(); await rejected; assert.equal(f.state.cancels.length, 1);
  const timed = fixture(t, { runtime: { timeoutMs: 20 }, job: { status: 'running' } });
  await assert.rejects(timed.runtime.generate(await timed.input()), { code: 'generation-timeout', statusCode: 504 }); assert.equal(timed.state.cancels.length, 1);
});

test('close aborts admitted work, drains late submissions and cancellation, and blocks later calls', async t => {
  const f = fixture(t), input = await f.input(); f.state.hold = gate(); f.state.cancelHold = gate();
  const pending = f.runtime.generate(input), rejected = assert.rejects(pending, { statusCode: 499 }); await f.state.hold.started;
  let finished = false; const closing = f.runtime.close(); assert.equal(f.runtime.close(), closing); void closing.then(() => { finished = true; });
  await assert.rejects(f.runtime.status('env-one'), { statusCode: 503 }); await assert.rejects(f.runtime.generate(input), { statusCode: 503 });
  await pause(2); assert.equal(finished, false); f.state.hold.release(); await f.state.cancelHold.started; assert.equal(finished, false);
  f.state.cancelHold.release(); await rejected; await closing; assert.equal(finished, true); assert.equal(f.state.cancels.length, 1);
});

test('late catalog and job results after close cannot cause upload, submit or successful publication', async t => {
  const f = fixture(t), input = await f.input({ sourceId: 'start' }); f.state.catalogHold = gate();
  const pending = f.runtime.generate(input), rejected = assert.rejects(pending, { statusCode: 499 }); await f.state.catalogHold.started;
  const closing = f.runtime.close(); f.state.catalogHold.release(); await rejected; await closing; assert.equal(f.state.uploads.length, 0); assert.equal(f.state.submits.length, 0);
  const other = fixture(t), otherInput = await other.input(); other.state.pollHold = gate();
  const next = other.runtime.generate(otherInput), noLateOutput = assert.rejects(next, { statusCode: 499 }); await other.state.pollHold.started;
  const end = other.runtime.close(); other.state.pollHold.release(); await noLateOutput; await end; assert.equal(other.state.cancels.length, 1);
});

test('unknown receipts never poll; mismatched jobs only cancel this request owned prompt', async t => {
  const f = fixture(t), input = await f.input();
  for (const receipt of [{ prompt_id: 'http://foreign.invalid' }, { prompt_id: 'first', job: { promptId: 'different' } }, {}]) {
    f.state.receipt = receipt; await assert.rejects(f.runtime.generate(input), { code: 'invalid-comfy-receipt', statusCode: 502 });
  }
  assert.equal(f.state.polls.length, 0); assert.equal(f.state.cancels.length, 0);
  f.state.receipt = { prompt_id: 'owned-prompt' };
  for (const job of [{ status: 'complete', promptId: 'foreign', text: '{"plan":"wrong"}' }, { status: 'complete', environmentId: 'other-env', text: '{"plan":"wrong"}' }]) {
    f.state.job = job; await assert.rejects(f.runtime.generate(input), { code: 'invalid-comfy-job' });
  }
  f.state.job = { status: 'failed', error: 'private path from native log' };
  await assert.rejects(f.runtime.generate(input), error => error.code === 'comfy-ai-generation-failed' && !error.message.includes('private path'));
  f.state.job = { status: 'canceled' }; await assert.rejects(f.runtime.generate(input), { statusCode: 499 });
  assert.deepEqual(f.state.cancels, [{ env: 'env-one', id: 'owned-prompt' }, { env: 'env-one', id: 'owned-prompt' }]);
});

test('poll transport errors and unknown states cancel and drain only the confirmed nonterminal job', async t => {
  const f = fixture(t), input = await f.input();
  f.state.pollError = Object.assign(new Error('Fixture transport failed'), { statusCode: 502 }); f.state.cancelHold = gate();
  let settled = false; const pending = f.runtime.generate(input); void pending.then(() => { settled = true; }, () => { settled = true; });
  const rejected = assert.rejects(pending, f.state.pollError); await f.state.cancelHold.started; await pause(2);
  assert.equal(settled, false); assert.equal(f.runtime.isPreparing(), true); assert.deepEqual(f.state.cancels, [{ env: 'env-one', id: 'owned-prompt' }]);
  f.state.cancelHold.release(); await rejected; assert.equal(f.runtime.isPreparing(), false);
  f.state.pollError = null; f.state.job = { status: 'unknown' };
  await assert.rejects(f.runtime.generate(input), { code: 'invalid-comfy-job' }); assert.equal(f.state.cancels.length, 2);
  f.state.job = { status: 'complete', text: 'invalid JSON' };
  await assert.rejects(f.runtime.generate(input), { code: 'invalid-ai-output' }); assert.equal(f.state.cancels.length, 2);
});
