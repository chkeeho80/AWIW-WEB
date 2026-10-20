import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import os from 'node:os';
import path from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { createVideoIdeasService, normalizeVideoIdeasInput, normalizeVideoIdeasRevisionInput, normalizeVideoIdeasOutput, videoIdeasTooSimilar, videoIdeasSchema } from '../backend/video-ideas.mjs';
import { validateLocalAiOutput } from '../backend/local-ai-runtime.mjs';

const input = { environmentId: 'env-local', projectId: 'project-one', sceneId: 'scene-one', recipeId: 'wan22-i2v', mode: 'text', sourceId: '', idea: 'A red cup beside a window', prompt: '', duration: 49 / 16, language: 'English' };
const result = () => ({ candidates: [
  { approachId: 'action', title: 'A cup lifted', summary: 'A small hand lifts the cup and returns it.', motion: 'A hand grips the handle and raises the cup before setting it down.', camera: 'A stationary medium close view follows no camera path.', beats: [{ phase: 'start', description: 'The cup rests by the window.' }, { phase: 'middle', description: 'The cup rises with the hand.' }, { phase: 'end', description: 'The cup returns to the table.' }], prompt: 'A red ceramic cup rests beside a window. A hand gently lifts its handle, holds it briefly in the sunlight and places it back on the wooden table. The camera remains still in a medium close view.' },
  { approachId: 'camera', title: 'Around the cup', summary: 'An orbit reveals the ceramic handle.', motion: 'The cup and table stay motionless throughout.', camera: 'A shallow rightward orbit reveals the curved handle and window behind.', beats: [{ phase: 'start', description: 'The rim fills the initial view.' }, { phase: 'middle', description: 'The camera glides around the curved body.' }, { phase: 'end', description: 'The handle comes into view.' }], prompt: 'At rim level, a red ceramic cup sits motionless on a table near a window. A shallow rightward camera orbit reveals the curved handle and the window behind the cup, creating gentle parallax while keeping the same quiet scene.' },
  { approachId: 'atmosphere', title: 'Rain and reflections', summary: 'Raindrops scatter changing light on the table.', motion: 'Water droplets slide down the glass while soft reflections ripple.', camera: 'A locked wide composition holds the cup and rainy window.', beats: [{ phase: 'start', description: 'Cloudy reflections cover the table.' }, { phase: 'middle', description: 'Rain streams across the window.' }, { phase: 'end', description: 'A soft glow appears through the clouds.' }], prompt: 'A red ceramic cup stands by a rainy window in a locked wide composition. Droplets trace the glass as dim cloud reflections ripple across the tabletop. The sky gradually brightens, leaving a soft glow around the unchanged cup.' },
] });
// This controlled output exercises request/persistence plumbing. It is not a
// model-quality oracle and never demonstrates generated video fidelity.
const personActionResult = () => ({ candidates: [
  { approachId: 'action', title: 'Turn to face the viewer', summary: 'The woman turns her shoulders and finishes looking toward the camera.', motion: 'She slowly turns her shoulders to face the viewer, then raises her chin and settles.', camera: 'The camera holds a medium-full composition.',
    beats: [{ phase: 'start', description: 'She begins in the pose shown by the starting image.' }, { phase: 'middle', description: 'Her shoulders rotate toward the viewer while she raises her chin.' }, { phase: 'end', description: 'She faces the viewer with her chin raised and holds the finished pose.' }],
    prompt: 'Starting from the woman and black coat shown in the image, she turns her shoulders toward the viewer, raises her chin and settles into a forward-facing pose. The camera holds a medium-full composition as her hair follows the turn and settles.' },
  { approachId: 'camera', title: 'Step forward and stop', summary: 'The woman advances two small steps and finishes closer to the viewer.', motion: 'She takes two deliberate steps forward and stops, allowing the coat to settle behind her.', camera: 'A gentle backward tracking movement keeps her framed while she advances.',
    beats: [{ phase: 'start', description: 'She stands at the distance and pose visible in the starting frame.' }, { phase: 'middle', description: 'She advances two small steps as the camera tracks backward.' }, { phase: 'end', description: 'She stops closer to the original foreground and the coat settles behind her.' }],
    prompt: 'The woman in the black coat begins in the source image pose, takes two small deliberate steps forward and comes to a clear stop. Her coat trails the steps and settles as the camera gently tracks backward to keep her framed, ending with her standing nearer the original foreground.' },
  { approachId: 'atmosphere', title: 'Brush the hair aside', summary: 'The woman clears the hair from her face, glances aside and returns her gaze.', motion: 'She lifts her visible hand to brush hair from her face, glances left and returns her gaze forward.', camera: 'A slight push-in supports the hand movement and returning gaze.',
    beats: [{ phase: 'start', description: 'She begins with her hair falling across her face in the original pose.' }, { phase: 'middle', description: 'She brushes the hair aside with her visible hand and glances left.' }, { phase: 'end', description: 'Her hand lowers and her gaze returns forward with her face now clear.' }],
    prompt: 'Beginning with the woman and black coat from the source image, she raises her visible hand, brushes the hair aside from her face and glances left. She lowers the hand and returns her gaze forward, finishing with her face clear. A slight camera push-in follows the action without changing the subject or setting.' },
] });
const koreanResult = () => {
  const value = result();
  const displays = [
    ['컵의 작은 움직임', '컵이 천천히 기울었다가 제자리로 돌아와요.', '컵의 몸체가 부드럽게 한 번 기울어요.', '고정된 가까운 구도를 유지해요.', ['창가에 컵이 놓여 있어요.', '컵이 부드럽게 기울어요.', '컵이 처음 위치로 돌아와요.']],
    ['손잡이를 찾아서', '카메라가 컵 주위를 돌아 손잡이를 보여 줘요.', '컵과 테이블은 그대로 머물러요.', '오른쪽으로 원을 그리며 손잡이를 드러내요.', ['컵의 가장자리가 보여요.', '카메라가 둥근 몸체를 따라 이동해요.', '컵 손잡이가 화면에 드러나요.']],
    ['비와 반사빛', '빗방울이 유리창을 따라 흐르며 빛을 바꿔요.', '유리창의 물방울이 내려가고 반사빛이 흔들려요.', '컵과 창문을 담은 넓은 구도를 고정해요.', ['흐린 빛이 탁자에 비쳐요.', '빗방울이 창문을 따라 흘러요.', '구름 사이로 은은한 빛이 들어와요.']],
  ];
  value.candidates.forEach((candidate, index) => {
    const [title, summary, motion, camera, beats] = displays[index];
    Object.assign(candidate, { title, summary, motion, camera }); candidate.beats.forEach((beat, beatIndex) => { beat.description = beats[beatIndex]; });
  });
  return value;
};
const localizedDisplay = output => ({ candidates: output.candidates.map(({ prompt, ...candidate }) => candidate) });
const modelIds = { action: 'plan1', camera: 'plan2', atmosphere: 'plan3' };
const forModel = output => !output?.candidates ? output : ({ ...output, candidates: output.candidates.map(candidate => ({ ...candidate, approachId: modelIds[candidate.approachId] || candidate.approachId })) });
const forRequest = (args, output) => ({ candidates: output.candidates.filter(candidate => args.schema.properties.candidates.items.properties.approachId.enum.includes(modelIds[candidate.approachId] || candidate.approachId)) });
const revisionInput = (run, candidate = run.candidates[1], patch = {}) => ({
  baseRunId: run.id, candidateId: candidate.id, instruction: 'Keep the camera fixed and reduce the movement.',
  ...Object.fromEntries(['environmentId', 'projectId', 'sceneId', 'recipeId', 'mode', 'sourceId', 'duration', 'includeAudio', 'language'].map(key => [key, run.input[key]])),
  ...(run.input.continuation ? { continuation: true } : {}),
  ...(run.input.lastSourceId ? { lastSourceId: run.input.lastSourceId } : {}),
  ...patch,
});
const state = { ready: true, selectedModelIds: ['writer', 'vision'], models: [{ id: 'writer', installed: true }, { id: 'vision', installed: true, vision: { installed: true } }], runtime: { installed: true } };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
async function until(read, predicate = run => !['queued', 'running'].includes(run.status)) {
  for (let index = 0; index < 300; index++) { const run = await read(); if (predicate(run)) return run; await tick(); }
  throw new Error('Video ideas did not reach the expected state.');
}
function runtimeFixture(respond = () => result(), status = state) {
  return { calls: [], closeCalls: 0, async status() { return structuredClone(status); }, async generate(args) { this.calls.push(args); return forModel(await respond(args, this.calls.length)); }, async close() { this.closeCalls++; } };
}
async function fixture(t, runtime = runtimeFixture(), options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-video-ideas-'));
  let service = await createVideoIdeasService({ dataDir, runtime, ...options });
  t.after(async () => { await service?.close(); assert.ok(path.resolve(dataDir).startsWith(path.resolve(os.tmpdir()) + path.sep)); await rm(dataDir, { recursive: true, force: true }); });
  return { dataDir, runtime, get service() { return service; }, async restart(change) { await service.close(); service = null; await change?.(); service = await createVideoIdeasService({ dataDir, runtime, ...options }); } };
}

test('explicit plans and revisions can try an unverified Comfy encoder without assuming vision support or changing defaults', async t => {
  const calls = [], environments = [], reads = [];
  const model = { id: 'comfy-te-custom', name: 'custom/qwen-text.safetensors', filename: 'custom/qwen-text.safetensors', provider: 'comfy', compatibility: 'unverified', environmentId: input.environmentId, installed: true, available: true, supportsEndingFrame: true };
  const textEncoderRuntime = {
    async status(environmentId) { environments.push(environmentId); return { ready: true, models: [structuredClone(model)] }; },
    async generate(args) { calls.push(args); return forModel(forRequest(args, personActionResult())); },
  };
  const local = runtimeFixture(() => result(), { ready: false, models: [], runtime: { installed: false, fallbackInstalled: false } });
  const png = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#aa3322' } }).png().toBuffer();
  const f = await fixture(t, local, { textEncoderRuntime, readSourceImage: async (...args) => { reads.push(args); return { buffer: png, name: 'Current starting image.png' }; } });
  const status = await f.service.status(input.environmentId);
  assert.equal(status.imageModelId, ''); assert.equal(status.imageReady, false);
  assert.deepEqual(status.runtime.models, [model]);
  const body = { ...input, modelId: model.id, mode: 'image', sourceId: 'current-source', idea: '' };
  const queued = await f.service.start(body), run = await until(() => f.service.read(queued.id));
  assert.equal(run.status, 'complete'); assert.equal(local.calls.length, 0);
  assert.equal(run.input.modelProvider, 'comfy'); assert.equal(run.input.modelFilename, model.filename);
  assert.equal(run.input.modelName, model.name);
  assert.equal(calls[0].environmentId, body.environmentId); assert.equal(calls[0].sourceId, 'current-source');
  assert.ok(calls[0].messages.at(-1).content.some(part => part.type === 'image_url'));
  const revised = await f.service.revise(revisionInput(run, run.candidates[1], { modelId: model.id }));
  const revision = await until(() => f.service.read(revised.id));
  assert.equal(revision.status, 'complete'); assert.equal(revision.candidates.length, 1);
  assert.equal(calls[1].modelId, model.id); assert.equal(calls[1].sourceId, 'current-source');
  assert.deepEqual(reads, [[input.environmentId, 'current-source'], [input.environmentId, 'current-source']]);
  model.name = 'Renamed current encoder'; await f.restart();
  assert.equal(f.service.read(run.id).input.modelName, run.input.modelName);
  assert.ok(environments.every(id => id === input.environmentId));
});

test('Unavailable, foreign-environment and ending-incompatible text encoders fail before source reads and generation', async t => {
  let catalog = { ready: true, models: [{ id: 'comfy-te-gemma', provider: 'comfy', environmentId: input.environmentId, installed: true, available: true, vision: { installed: true }, supportsEndingFrame: false }] };
  const calls = [], reads = [], local = runtimeFixture();
  const textEncoderRuntime = { async status() { return structuredClone(catalog); }, async generate(args) { calls.push(args); return forModel(result()); } };
  const f = await fixture(t, local, { textEncoderRuntime, readSourceImage: (...args) => { reads.push(args); throw new Error('Should not read an image'); } });
  const body = { ...input, recipeId: 'minimax-h3', mode: 'image', sourceId: 'first', lastSourceId: 'last', modelId: 'comfy-te-gemma' };
  await assert.rejects(f.service.start(body), error => error.statusCode === 400 && /both.*frames/.test(error.message));
  catalog.models[0].environmentId = 'different-environment';
  await assert.rejects(f.service.start({ ...body, lastSourceId: '' }), error => error.statusCode === 409);
  catalog = { ready: false, models: [], reason: 'ComfyUI is offline.' };
  await assert.rejects(f.service.start({ ...body, lastSourceId: '' }), error => error.statusCode === 409 && error.message === catalog.reason);
  const status = await f.service.status(input.environmentId);
  assert.equal(status.textModelId, 'writer'); assert.equal(status.imageModelId, 'vision');
  assert.equal(status.textReady, true); assert.equal(status.imageReady, true);
  assert.equal(status.textEncoders.ready, false);
  assert.deepEqual(calls, []); assert.deepEqual(reads, []); assert.deepEqual(local.calls, []);
  assert.deepEqual(f.service.activityJobs(), []);
});

test('native video ideas and revisions execute on the current target while retaining original image and project context', async t => {
  const catalogs = [], reads = [], copies = [], calls = [];
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#aa3322' } }).png().toBuffer();
  const bindingFor = environmentId => ({ adapterId: 'comfy', environmentId, identity: environmentId + '-installation' });
  const native = {
    async status(environmentId) {
      catalogs.push(environmentId);
      if (environmentId === input.environmentId) throw Error('Original engine offline');
      return { ready: true, models: [{ id: 'comfy-te-' + environmentId, environmentId, provider: 'comfy', compatibility: 'unverified', installed: true, available: true, supportsEndingFrame: true }] };
    },
    async generate(args) { calls.push(args); return forModel(forRequest(args, personActionResult())); },
    async captureExecutionBinding(environmentId, supplied) {
      const binding = bindingFor(environmentId);
      if (supplied && supplied.identity !== binding.identity) throw Object.assign(Error('Installation changed'), { statusCode: 409, code: 'execution_binding_changed' });
      return binding;
    },
  };
  const f = await fixture(t, runtimeFixture(), { textEncoderRuntime: native,
    readSourceImage: async (owner, sourceId) => { reads.push([owner, sourceId]); return { buffer: png, name: sourceId + '.png' }; },
    sources: { async clone(owner, sourceId, target) { copies.push([owner, sourceId, target]); return { id: target + '-' + sourceId }; } },
  });
  const body = { ...input, recipeId: 'minimax-h3', mode: 'image', sourceId: 'first', lastSourceId: 'last', executionEnvironmentId: 'live', executionBinding: bindingFor('live'), modelId: 'comfy-te-live' };
  const queued = await f.service.start(body), base = await until(() => f.service.read(queued.id));
  assert.equal(base.status, 'complete'); assert.equal(base.input.environmentId, input.environmentId); assert.equal(base.input.executionEnvironmentId, 'live');
  assert.equal(base.input.sourceId, 'first'); assert.equal(base.input.lastSourceId, 'last');
  assert.equal(calls[0].environmentId, 'live'); assert.equal(calls[0].sourceId, 'live-first'); assert.equal(calls[0].lastSourceId, 'live-last');
  assert.deepEqual(calls[0].executionBinding, bindingFor('live'));
  const next = await f.service.revise(revisionInput(base, undefined, { executionEnvironmentId: 'replacement', executionBinding: bindingFor('replacement'), modelId: 'comfy-te-replacement' }));
  const revised = await until(() => f.service.read(next.id));
  assert.equal(revised.status, 'complete'); assert.equal(revised.input.environmentId, input.environmentId);
  assert.equal(calls[1].environmentId, 'replacement'); assert.equal(calls[1].sourceId, 'replacement-first'); assert.equal(calls[1].lastSourceId, 'replacement-last');
  assert.deepEqual(reads, [[input.environmentId, 'first'], [input.environmentId, 'last'], [input.environmentId, 'first'], [input.environmentId, 'last']]);
  assert.deepEqual(copies, [[input.environmentId, 'first', 'live'], [input.environmentId, 'last', 'live'], [input.environmentId, 'first', 'replacement'], [input.environmentId, 'last', 'replacement']]);
  assert.deepEqual(catalogs, ['live', 'replacement']); assert.deepEqual(f.service.read(base.id), base);
  await assert.rejects(f.service.revise(revisionInput(base, undefined, { executionEnvironmentId: 'replacement', sourceId: 'changed-image' })), { code: 'video-ideas-revision-context-changed' });
  await assert.rejects(f.service.start({ ...body, executionBinding: { ...bindingFor('live'), identity: 'old-installation' } }), { code: 'execution_binding_changed' });
  assert.equal(calls.length, 2); assert.equal(reads.length, 4);
});

test('cancelling native video ideas retains the admitted target and installation after selection changes', async t => {
  const gate = deferred(), calls = [], binding = { adapterId: 'comfy', environmentId: 'admitted', identity: 'admitted-installation' };
  const native = {
    async status(environmentId) { return { models: [{ id: 'native-model', environmentId, provider: 'comfy', installed: true, available: true }] }; },
    async captureExecutionBinding(environmentId, supplied) { assert.equal(environmentId, 'admitted'); if (supplied) assert.deepEqual(supplied, binding); return structuredClone(binding); },
    async generate(args) { calls.push(args); gate.resolve(); return new Promise((resolve, reject) => args.signal.addEventListener('abort', () => reject(args.signal.reason), { once: true })); },
  };
  const f = await fixture(t, runtimeFixture(), { textEncoderRuntime: native });
  const requested = { ...input, executionEnvironmentId: 'admitted', executionBinding: structuredClone(binding), modelId: 'native-model' };
  const queued = await f.service.start(requested); await gate.promise;
  requested.executionEnvironmentId = 'replacement'; requested.executionBinding.identity = 'replacement-installation';
  f.service.cancel(queued.id); const finished = await until(() => f.service.read(queued.id));
  assert.equal(finished.status, 'canceled'); assert.equal(finished.input.environmentId, input.environmentId);
  assert.equal(finished.input.executionEnvironmentId, 'admitted'); assert.deepEqual(finished.input.executionBinding, binding);
  assert.equal(calls.length, 1); assert.equal(calls[0].environmentId, 'admitted'); assert.deepEqual(calls[0].executionBinding, binding);
});

test('Text encoder catalog lookup is optional and environment-scoped; its failure does not block app-managed AI', async t => {
  const environments = [];
  const f = await fixture(t, runtimeFixture(), { textEncoderRuntime: { async status(id) { environments.push(id); throw new Error('Native catalog unavailable'); } } });
  assert.equal((await f.service.status()).textEncoders, undefined); assert.deepEqual(environments, []);
  await assert.rejects(f.service.status('../foreign'), error => error.statusCode === 400);
  const queried = await f.service.handle({ method: 'GET', path: '/api/video/ideas/status', query: new URLSearchParams({ environmentId: input.environmentId }) });
  assert.equal(queried.data.textEncoders.reason, 'Native catalog unavailable'); assert.equal(queried.data.textReady, true);
  const queued = await f.service.start(input), run = await until(() => f.service.read(queued.id));
  assert.equal(run.status, 'complete'); assert.equal(run.input.modelId, 'writer');
  assert.deepEqual(environments, [input.environmentId, input.environmentId]);
});

test('video idea input is bounded, context-only and snapshots the actual duration without reading stale text images', () => {
  const value = normalizeVideoIdeasInput(input); assert.deepEqual(value, { ...input, includeAudio: false });
  for (const patch of [{ idea: '', prompt: '' }, { duration: 0 }, { duration: 121 }, { duration: NaN }, { includeAudio: 'true' }, { includeAudio: 1 }, { includeAudio: null }, { includeAudio: {} }, { language: 'ko' }, { file: 'C:\\private.png' }, { mode: 'text', sourceId: 'edit-one' }, { mode: 'image', sourceId: '' }, { mode: 'image', sourceId: 'https://other/image.png' }, { sourceId: '../private' }, { idea: 'x'.repeat(4001) }, { prompt: 'x'.repeat(16001) }, { projectId: '../project' }]) assert.throws(() => normalizeVideoIdeasInput({ ...input, ...patch }), error => error.statusCode === 400);
  for (const includeAudio of [false, true]) assert.equal(normalizeVideoIdeasInput({ ...input, includeAudio }).includeAudio, includeAudio);
  assert.equal(normalizeVideoIdeasInput({ ...input, mode: 'image', sourceId: 'edit-one', idea: '' }).sourceId, 'edit-one');
  assert.equal(normalizeVideoIdeasInput({ ...input, recipeId: 'ltx23', duration: 49 / 24 }).duration, 49 / 24);
});

test('video revisions accept only bounded feedback and context, never caller-authored base prompts', () => {
  const body = { ...input, baseRunId: 'video_ai_one', candidateId: 'video_idea_one', instruction: '  Fix the camera.  ' };
  delete body.idea; delete body.prompt;
  const normalized = normalizeVideoIdeasRevisionInput(body);
  assert.equal(normalized.instruction, 'Fix the camera.'); assert.equal(normalized.prompt, '');
  assert.equal(normalized.operation, 'revision'); assert.equal(normalized.includeAudio, false);
  for (const patch of [{ instruction: '' }, { instruction: ' ' }, { instruction: 'x'.repeat(2001) }, { instruction: null }, { baseRunId: '../old' }, { candidateId: 'https://other/plan' }, { prompt: 'Old scene' }, { idea: 'Unrelated image' }, { sourceId: 'stale', mode: 'text' }, { includeAudio: 'true' }]) assert.throws(() => normalizeVideoIdeasRevisionInput({ ...body, ...patch }), error => error.statusCode === 400);
});

test('H3 ending-frame ideas analyze both owned images and reject changed ending context before inference', async t => {
  const first = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#ff2200' } }).png().toBuffer();
  const last = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#0022ff' } }).png().toBuffer();
  const reads = [], f = await fixture(t, runtimeFixture(args => forRequest(args, result())), {
    readSourceImage: async (environmentId, sourceId) => {
      reads.push([environmentId, sourceId]);
      if (!['first-frame', 'last-frame'].includes(sourceId)) throw Object.assign(new Error('Wrong image owner'), { statusCode: 404 });
      return { buffer: sourceId === 'first-frame' ? first : last, name: sourceId + '.png' };
    },
  });
  const body = { ...input, recipeId: 'minimax-h3', mode: 'image', sourceId: 'first-frame', lastSourceId: 'last-frame', idea: '', duration: 124 / 24, includeAudio: true };
  for (const patch of [{ lastSourceId: '../private' }, { lastSourceId: 'https://other/end.png' }, { recipeId: 'ltx23' }, { mode: 'text', sourceId: '' }]) assert.throws(() => normalizeVideoIdeasInput({ ...body, ...patch }), { statusCode: 400 });
  const initial = await f.service.start(body), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.input.lastSourceId, 'last-frame'); assert.equal(run.input.lastSourceName, 'last-frame.png');
  assert.deepEqual(reads, [[input.environmentId, 'first-frame'], [input.environmentId, 'last-frame']]);
  const call = f.runtime.calls[0], parts = call.messages[1].content;
  assert.deepEqual(parts.slice(1).map(part => part.type === 'text' ? part.text : part.type), ['STARTING FRAME', 'image_url', 'ENDING FRAME', 'image_url']);
  assert.notEqual(parts[2].image_url.url, parts[4].image_url.url);
  assert.match(call.messages[0].content, /MiniMax H3 Base/); assert.match(call.messages[0].content, /required final visual state/);
  assert.match(call.messages[0].content, /synchronized with visible events/);
  assert.doesNotMatch(JSON.stringify(f.service.read(run.id)), /data:image|base64/);
  await assert.rejects(f.service.revise(revisionInput(run, undefined, { lastSourceId: 'different-end' })), error => error.statusCode === 409 && error.code === 'video-ideas-revision-context-changed');
  assert.equal(f.runtime.calls.length, 1);
  const revision = await f.service.revise(revisionInput(run)), revised = await until(() => f.service.read(revision.id));
  assert.equal(revised.status, 'complete'); assert.equal(f.runtime.calls[1].messages[1].content.filter(part => part.type === 'image_url').length, 2);
  await f.restart(); assert.equal(f.service.read(run.id).input.lastSourceId, 'last-frame');
  await assert.rejects(f.service.start({ ...body, lastSourceId: 'other-owner' }), { statusCode: 404 });
  assert.equal(f.runtime.calls.length, 2);
});

test('continuation source context is preserved and changed continuation cannot revise an earlier plan', async t => {
  for (const continuation of [null, 'true', 1, {}]) assert.throws(() => normalizeVideoIdeasInput({ ...input, continuation }), error => error.statusCode === 400);
  assert.deepEqual(normalizeVideoIdeasInput({ ...input, continuation: false }), normalizeVideoIdeasInput(input));
  const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture(args => forRequest(args, result())), { readSourceImage: async () => ({ buffer, name: 'Separately chosen frame.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'separate-image', continuation: true, idea: '' });
  const base = await until(() => f.service.read(initial.id));
  assert.equal(base.status, 'complete'); assert.equal(base.input.continuation, true); assert.equal(base.input.sourceId, 'separate-image');
  await assert.rejects(f.service.revise(revisionInput(base, undefined, { continuation: false })), error => error.statusCode === 409 && error.code === 'video-ideas-revision-context-changed');
  assert.equal(f.runtime.calls.length, 1);
  const revised = await f.service.revise(revisionInput(base)), run = await until(() => f.service.read(revised.id));
  assert.equal(run.status, 'complete'); assert.equal(run.input.continuation, true); assert.equal(run.candidates.length, 1);
});

test('Ref2VA ideas analyze the ordered owned reference bytes without treating them as starting or ending frames', async t => {
  const red=await sharp({create:{width:8,height:8,channels:3,background:'#ff0000'}}).png().toBuffer();
  const blue=await sharp({create:{width:8,height:8,channels:3,background:'#0000ff'}}).png().toBuffer();
  const reads=[],f=await fixture(t,runtimeFixture(args=>forRequest(args,result())),{readSourceImage:async(owner,id)=>{
    reads.push([owner,id]);if(!['ref-red','ref-blue'].includes(id))throw Object.assign(Error('Wrong reference owner'),{statusCode:404});
    return {buffer:id==='ref-red'?red:blue,name:id+'.png'};
  }});
  const body={...input,recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',referenceSourceIds:['ref-red','ref-blue'],idea:'',prompt:''};
  const normalized=normalizeVideoIdeasInput(body);assert.deepEqual(normalized.referenceSourceIds,body.referenceSourceIds);
  for(const patch of [{referenceSourceIds:[]},{referenceSourceIds:['ref-red','ref-red']},{referenceSourceIds:['../private']},{referenceSourceIds:['https://other/image.png']},
    {referenceSourceIds:Array.from({length:10},(_,i)=>'ref-'+i)},{referenceSourceIds:null},{sourceId:'ref-red'},{lastSourceId:'ref-blue'},{recipeId:'minimax-h3'},{mode:'text'}]){
    assert.throws(()=>normalizeVideoIdeasInput({...body,...patch}),{statusCode:400});
  }
  const queued=await f.service.start(body),run=await until(()=>f.service.read(queued.id));
  assert.equal(run.status,'complete');assert.equal(f.runtime.calls.length,1);assert.equal(run.input.modelId,'vision');
  assert.deepEqual(reads,[[input.environmentId,'ref-red'],[input.environmentId,'ref-blue']]);
  const call=f.runtime.calls[0],pictures=call.messages.slice(2);
  assert.equal(pictures.length,2);assert.match(pictures[0].content[0].text,/<Picture 1>/);assert.match(pictures[1].content[0].text,/<Picture 2>/);
  for(const [index,picture] of pictures.entries()){
    const decoded=await sharp(Buffer.from(picture.content[1].image_url.url.split(',')[1],'base64')).raw().toBuffer();
    assert.ok(index===0?decoded[0]>decoded[2]:decoded[2]>decoded[0]);assert.equal(picture.content.length,2);
  }
  assert.match(call.messages[0].content,/MiniMax H3 Ref2VA/);assert.match(call.messages[0].content,/not a sequence of frames/);
  assert.match(call.messages[0].content,/one coherent continuous video scene/);assert.ok(!JSON.stringify(run).includes('data:image'));
  assert.deepEqual(run.input.referenceSourceIds,['ref-red','ref-blue']);assert.deepEqual(run.input.referenceNames,['ref-red.png','ref-blue.png']);
  await assert.rejects(f.service.revise(revisionInput(run,undefined,{referenceSourceIds:['ref-blue','ref-red']})),{code:'video-ideas-revision-context-changed'});
  assert.equal(f.runtime.calls.length,1);
  const revised=await f.service.revise(revisionInput(run,undefined,{referenceSourceIds:['ref-red','ref-blue']}));
  assert.equal((await until(()=>f.service.read(revised.id))).status,'complete');assert.equal(f.runtime.calls.length,2);
  await f.restart();assert.deepEqual(f.service.read(run.id).input.referenceSourceIds,['ref-red','ref-blue']);
  await assert.rejects(f.service.start({...body,referenceSourceIds:['ref-red','foreign-ref']}),{statusCode:404});assert.equal(f.runtime.calls.length,2);
});

test('Ref2VA native planning transfers all nine references in order while the app AI image budget stays six',async t=>{
  const ids=Array.from({length:9},(_,i)=>'reference-'+(i+1)),reads=[],copies=[],calls=[];
  const buffer=await sharp({create:{width:8,height:8,channels:3,background:'#234567'}}).png().toBuffer();
  const native={async status(environmentId){return {ready:true,models:[{id:'native-ref',provider:'comfy',environmentId,installed:true,available:true,compatibility:'unverified',supportsEndingFrame:true}]};},
    async generate(args){calls.push(args);return forModel(forRequest(args,result()));}};
  const f=await fixture(t,runtimeFixture(),{textEncoderRuntime:native,readSourceImage:async(owner,id)=>{reads.push([owner,id]);return {buffer,name:id+'.png'};},
    sources:{async clone(owner,id,target){copies.push([owner,id,target]);return {id:target+'-'+id};}}});
  const body={...input,recipeId:'minimax-h3-ref2va',mode:'reference',sourceId:'',idea:'',referenceSourceIds:ids};
  await assert.rejects(f.service.start(body),error=>error.statusCode===400&&/at most six/.test(error.message));
  assert.equal(reads.length,0);assert.equal(f.runtime.calls.length,0);assert.equal(f.service.activityJobs().length,0);
  const initial=await f.service.start({...body,modelId:'native-ref',executionEnvironmentId:'live'}),run=await until(()=>f.service.read(initial.id));
  assert.equal(run.status,'complete');assert.equal(calls.length,1);assert.equal(f.runtime.calls.length,0);
  assert.deepEqual(reads,ids.map(id=>[input.environmentId,id]));assert.deepEqual(copies,ids.map(id=>[input.environmentId,id,'live']));
  assert.deepEqual(calls[0].referenceSourceIds,ids.map(id=>'live-'+id));assert.equal(calls[0].sourceId,'');assert.equal(calls[0].lastSourceId,'');
  assert.equal(calls[0].messages.filter(message=>Array.isArray(message.content)).length,9);
  assert.deepEqual(run.input.referenceSourceIds,ids);assert.equal(run.input.environmentId,input.environmentId);
});

test('selected-plan revision uses only the saved chosen candidate and accepts current pacing/audio before chained revision', async t => {
  const f = await fixture(t, runtimeFixture(args => forRequest(args, result())));
  const created = await f.service.start({ ...input, prompt: 'An unrelated old scene prompt must never reach the revision.' });
  const base = await until(() => f.service.read(created.id)), chosen = base.candidates[1];
  const response = await f.service.handle({ method: 'POST', path: '/api/video/ideas/revisions', body: revisionInput(base, chosen, { duration: 2.04, includeAudio: true }) });
  assert.equal(response.status, 202); assert.equal(response.data.run.kind, 'revision');
  const run = await until(() => f.service.read(response.data.run.id));
  assert.equal(run.status, 'complete'); assert.equal(run.input.operation, 'revision'); assert.equal(run.input.baseRunId, base.id);
  assert.equal(run.input.candidateId, chosen.id); assert.equal(run.input.prompt, chosen.prompt);
  assert.equal(run.completedStages, 1); assert.equal(run.totalStages, 1); assert.equal(run.candidates.length, 1); assert.equal(run.candidates[0].approachId, chosen.approachId);
  assert.notEqual(run.candidates[0].id, chosen.id); assert.deepEqual(f.service.read(base.id), base);
  const call = f.runtime.calls[1], data = JSON.parse(call.messages[1].content);
  assert.deepEqual(call.schema.properties.candidates.items.properties.approachId.enum, ['plan2']); assert.equal(call.schema.properties.candidates.minItems, 1); assert.equal(call.unloadAfter, true);
  assert.deepEqual(data.selectedPlan, { ...chosen, approachId: 'plan2' }); assert.equal(data.revisionInstruction, 'Keep the camera fixed and reduce the movement.');
  assert.equal(data.durationSeconds, 2.04); assert.equal(data.includeAudio, true);
  assert.doesNotMatch(JSON.stringify(call.messages), /An unrelated old scene/);
  assert.match(call.messages[0].content, /overrides the selected plan action, camera, stillness/); assert.match(call.messages[0].content, /current 2.04-second duration/); assert.match(call.messages[0].content, /Audio generation: enabled/);
  const next = await f.service.revise(revisionInput(run, run.candidates[0], { instruction: 'Keep everything else, but make the light dim slowly.' }));
  const chained = await until(() => f.service.read(next.id));
  assert.equal(chained.status, 'complete'); assert.equal(chained.input.baseRunId, run.id); assert.equal(chained.input.prompt, run.candidates[0].prompt);
  await f.restart(); assert.deepEqual(f.service.read(run.id), run); assert.equal((await f.service.status()).runs.find(item => item.id === run.id).kind, 'revision');
});

test('revisions reject stale image, scene, owner and forged candidate identity before any local inference', async t => {
  const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123' } }).png().toBuffer();
  const reads = [], f = await fixture(t, runtimeFixture(args => forRequest(args, result())), { readSourceImage: async (...args) => { reads.push(args); return { buffer, name: 'Current image.png' }; } });
  const created = await f.service.start({ ...input, mode: 'image', sourceId: 'current-image', idea: '' });
  const base = await until(() => f.service.read(created.id)), originalReads = structuredClone(reads);
  for (const patch of [{ sourceId: 'previous-image' }, { environmentId: 'another-owner' }, { projectId: 'another-project' }, { sceneId: 'another-scene' }, { recipeId: 'another-recipe' }, { mode: 'text', sourceId: '' }]) await assert.rejects(f.service.revise(revisionInput(base, undefined, patch)), error => error.statusCode === 409 && error.code === 'video-ideas-revision-context-changed');
  await assert.rejects(f.service.revise(revisionInput(base, undefined, { candidateId: 'video_idea_not-owned' })), error => error.statusCode === 404);
  await assert.rejects(f.service.revise(revisionInput(base, undefined, { baseRunId: 'video_ai_missing' })), error => error.statusCode === 404);
  assert.equal(f.runtime.calls.length, 1); assert.deepEqual(reads, originalReads); assert.deepEqual(f.service.read(base.id), base);
  const revised = await f.service.revise(revisionInput(base)), run = await until(() => f.service.read(revised.id));
  assert.equal(run.status, 'complete'); assert.deepEqual(reads, [[input.environmentId, 'current-image'], [input.environmentId, 'current-image']]);
  assert.ok(f.runtime.calls[1].messages[1].content.find(part => part.type === 'image_url'));
});

test('malformed selected-plan revision gets one retry and stable failure without partial plans or raw output', async t => {
  const f = await fixture(t, runtimeFixture((args, count) => {
    if (count === 1) return result();
    throw Object.assign(new Error('Invalid structured revision'), { code: 'invalid-ai-output', rawOutput: 'Private malformed model text' });
  }));
  const created = await f.service.start(input), base = await until(() => f.service.read(created.id));
  const revised = await f.service.revise(revisionInput(base)), run = await until(() => f.service.read(revised.id));
  assert.equal(run.status, 'failed'); assert.equal(run.errorCode, 'video-ideas-revision-output-exhausted'); assert.equal(f.runtime.calls.length, 3);
  assert.equal(run.diversityRepairAttempts, 0); assert.equal(run.correctionAttempted, true); assert.deepEqual(run.candidates, []);
  assert.deepEqual(f.service.read(base.id), base); assert.doesNotMatch(JSON.stringify(run), /Private malformed model text/);
  const retry = JSON.parse(f.runtime.calls[2].messages[1].content); assert.match(retry.correction, /Invalid structured revision/); assert.deepEqual(retry.selectedPlan, { ...base.candidates[1], approachId: 'plan2' });
});

test('a corrected revision can override a previous still camera and preserves only exact authored quoted speech', async t => {
  const revisedOutput = { candidates: [result().candidates[1]] };
  revisedOutput.candidates[0].approachId = 'action';
  revisedOutput.candidates[0].prompt += ' The person says "다시 만나자.".';
  const f = await fixture(t, runtimeFixture((args, count) => {
    if (count === 1) return result();
    if (count === 2) return { candidates: result().candidates };
    return revisedOutput;
  }));
  const created = await f.service.start(input), base = await until(() => f.service.read(created.id));
  const initial = await f.service.revise(revisionInput(base, base.candidates[0], { instruction: 'Move the camera around the cup. The person says "다시 만나자.".' }));
  const run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 1); assert.equal(run.correctionAttempted, true); assert.equal(f.runtime.calls.length, 3);
  assert.equal(run.candidates[0].prompt, revisedOutput.candidates[0].prompt);
  const bad = structuredClone(revisedOutput); bad.candidates[0].prompt += ' The person says "만든 대사".';
  assert.throws(() => normalizeVideoIdeasOutput(bad, run.input, ['action']), error => error.code === 'video-ideas-prompt-language');
});

test('image revision can localize one display candidate without rewriting its saved English prompt', async t => {
  const buffer = await sharp({ create: { width: 8, height: 8, channels: 3, background: '#123' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture((args, count) => count === 3 ? forRequest(args, localizedDisplay(koreanResult())) : forRequest(args, result())), { readSourceImage: async () => ({ buffer, name: 'Current image.png' }) });
  const created = await f.service.start({ ...input, mode: 'image', sourceId: 'current-image', idea: '' }), base = await until(() => f.service.read(created.id));
  const initial = await f.service.revise(revisionInput(base, undefined, { language: 'Korean' })), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 1); assert.equal(run.candidates[0].prompt, result().candidates[1].prompt);
  assert.match(run.candidates[0].title, /[가-힣]/); assert.equal(run.correctionModelId, 'writer'); assert.equal(f.runtime.calls.length, 3);
  assert.equal(f.runtime.calls[2].schema.properties.candidates.minItems, 1); assert.equal(f.runtime.calls[2].schema.properties.candidates.items.properties.prompt, undefined);
  assert.match(f.runtime.calls[2].messages[0].content, /ONE revised video plan/);
});

test('canceling a revision retains busy ownership until inference drains and publishes no late candidate', async t => {
  const pending = deferred(), f = await fixture(t, runtimeFixture((args, count) => count === 1 ? result() : pending.promise));
  const created = await f.service.start(input), base = await until(() => f.service.read(created.id));
  const initial = await f.service.revise(revisionInput(base));
  await until(() => f.service.read(initial.id), run => run.status === 'running');
  const canceled = f.service.cancel(initial.id); assert.equal(canceled.cancelRequested, true); assert.equal(f.runtime.calls[1].signal.aborted, true);
  await assert.rejects(f.service.revise(revisionInput(base)), error => error.statusCode === 409);
  pending.resolve({ candidates: [result().candidates[1]] });
  const run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'canceled'); assert.deepEqual(run.candidates, []); assert.deepEqual(f.service.read(base.id), base);
  await f.restart(); assert.equal(f.service.read(run.id).status, 'canceled'); assert.equal(f.runtime.closeCalls, 0);
});

test('structured concepts require distinct practical motion/camera and ordered qualitative phases', () => {
  const original = result(); validateLocalAiOutput(original, videoIdeasSchema);
  assert.equal(normalizeVideoIdeasOutput(original).length, 3);
  assert.throws(() => normalizeVideoIdeasOutput(original, { language: 'Korean' }), /display description in Korean/);
  assert.throws(() => normalizeVideoIdeasOutput(original, { language: 'Korean' }), error => error.code === 'video-ideas-display-language' && /action\.title/.test(error.message) && /atmosphere\.end/.test(error.message));
  assert.equal(normalizeVideoIdeasOutput(koreanResult(), { language: 'Korean' }).length, 3);
  const repeated = result(); repeated.candidates[1] = { ...repeated.candidates[0], approachId: 'camera', title: 'Another title' };
  assert.equal(videoIdeasTooSimilar(repeated.candidates[0], repeated.candidates[1]), true);
  assert.throws(() => normalizeVideoIdeasOutput(repeated), error => error.code === 'video-ideas-duplicate-concepts' && error.validationFields.includes('action.prompt') && error.conflictingApproachIds.includes('camera'));
  const renamed = result(); renamed.candidates[1].motion = renamed.candidates[0].motion; renamed.candidates[1].camera = renamed.candidates[0].camera; renamed.candidates[1].beats = structuredClone(renamed.candidates[0].beats);
  assert.throws(() => normalizeVideoIdeasOutput(renamed), error => error.code === 'video-ideas-duplicate-concepts');
  for (const mutate of [value => value.candidates.pop(), value => value.candidates[0].beats.reverse(), value => value.candidates[0].prompt = '컵이 움직인다', value => value.candidates[0].duration = 7, value => value.candidates[0].summary = 'x'.repeat(30)]) {
    const malformed = result(); mutate(malformed); assert.throws(() => normalizeVideoIdeasOutput(malformed), error => error.statusCode === 422);
  }
});

test('shared authored action and fixed camera do not hide real timing or environment alternatives under a long repeated scene prefix', () => {
  const shared = 'A young man sits in a neon-lit room by a rainy window, surrounded by the same desk, keyboard, softly lit monitors and stationary furniture. The camera remains completely fixed while he leans forward and then reaches toward the keyboard. ';
  const context = { ...input, idea: '', prompt: shared.repeat(10), duration: 10.04, includeAudio: true };
  const output = result();
  const details = [
    ['He leans and reaches in one smoothly accelerating movement.', 'He settles quickly with his hand resting on the keyboard.'],
    ['He slowly leans, pauses to study the screen, then reaches toward the keyboard.', 'He holds his hand just above the keys as the pause resolves.'],
    ['He leans and reaches as rain reflections gradually brighten across the existing window.', 'He rests his hand on the keyboard while the window reflections slowly fade.'],
  ];
  output.candidates.forEach((candidate, index) => {
    candidate.motion = 'He leans forward and then reaches toward the keyboard.';
    candidate.camera = 'The camera remains completely fixed.';
    candidate.beats = [{ phase: 'start', description: 'He sits in the starting pose beside the rainy window.' }, { phase: 'middle', description: details[index][0] }, { phase: 'end', description: details[index][1] }];
    candidate.prompt = shared.repeat(8) + details[index].join(' ');
  });
  assert.equal(normalizeVideoIdeasOutput(output, context).length, 3);
  assert.equal(videoIdeasTooSimilar(output.candidates[0], output.candidates[1], context), false);

  const environment = structuredClone(output);
  environment.candidates[1].beats[0] = structuredClone(environment.candidates[0].beats[0]);
  environment.candidates[1].beats[2] = structuredClone(environment.candidates[0].beats[2]);
  environment.candidates[1].beats[1].description = 'Existing neon reflections ripple across the rainy glass before dimming.';
  environment.candidates[1].prompt = shared.repeat(8) + 'Existing neon reflections ripple across the rainy glass before dimming while the required lean and reach unfold.';
  assert.equal(normalizeVideoIdeasOutput(environment, context).length, 3);
  const samePrompt = structuredClone(output); samePrompt.candidates[1].prompt = samePrompt.candidates[0].prompt;
  assert.throws(() => normalizeVideoIdeasOutput(samePrompt, context), error => error.code === 'video-ideas-duplicate-concepts');
});

test('renamed concepts, a cosmetic prompt tail or one paraphrased end beat never count as a new development', () => {
  const shared = 'The young man slowly leans forward and then reaches toward the keyboard. The camera stays fixed.';
  const original = result().candidates[0];
  Object.assign(original, { motion: 'The young man slowly leans forward and then reaches toward the keyboard.', camera: 'The camera stays fixed.', prompt: shared,
    beats: [{ phase: 'start', description: 'He sits upright beside the desk.' }, { phase: 'middle', description: 'He leans forward and reaches toward the keys.' }, { phase: 'end', description: 'He finishes the reach and rests his hand on the keyboard.' }] });
  const renamed = { ...structuredClone(original), approachId: 'camera', title: 'An intimate take', summary: 'A different mood.', prompt: shared + ' This is an intimate continuous take.' };
  renamed.beats[2].description = 'His fingers settle onto the keys at the end of the movement.';
  for (const tail of ['This is an intimate continuous take.', 'Finally, this is an intimate continuous take.', 'The steady rain continues unchanged in the background.']) {
    renamed.prompt = shared + ' ' + tail;
    assert.equal(videoIdeasTooSimilar(original, renamed, { ...input, prompt: shared }), true, tail);
  }
  const output = result(); output.candidates[0] = original; output.candidates[1] = renamed;
  assert.throws(() => normalizeVideoIdeasOutput(output, { ...input, prompt: shared }), error => error.code === 'video-ideas-duplicate-concepts');
});

test('English generation prompts allow only exact authored quoted speech, never translated narrative or invented dialogue', () => {
  const authored = { ...input, idea: '대사는 "안녕, 반가워!" 그대로 유지해줘.', prompt: 'The person whispers “조심해.”.' };
  const output = result();
  output.candidates[0].prompt += ' The person says "안녕, 반가워!".';
  output.candidates[1].prompt += " The person whispers '조심해.'.";
  output.candidates[2].prompt += ' The person says “안녕, 반가워!”.';
  assert.deepEqual(normalizeVideoIdeasOutput(output, authored).map(candidate => candidate.prompt), output.candidates.map(candidate => candidate.prompt));
  const reject = (prompt, context = authored) => {
    const malformed = result(); malformed.candidates[0].prompt = prompt;
    assert.throws(() => normalizeVideoIdeasOutput(malformed, context), error => error.statusCode === 422 && error.code === 'video-ideas-prompt-language' && error.validationFields[0] === 'action.prompt');
  };
  reject(output.candidates[0].prompt + ' 카메라는 고정된다.');
  reject(result().candidates[0].prompt + ' The person says "새로 만든 대사".');
  reject(result().candidates[0].prompt + ' The person says "안녕, 반가워".');
  reject(result().candidates[0].prompt + ' The person says 안녕, 반가워!');
  reject(result().candidates[0].prompt + ' The person says "오른쪽".', { ...input, idea: '카메라 방향은 "오른쪽"으로 고정.' });
  reject(result().candidates[0].prompt + ' The person says "안녕".', { ...input, idea: '대사는 안녕.' });
  reject('"Hello 안녕"', { ...input, idea: '대사는 "Hello 안녕".' });
  assert.throws(() => normalizeVideoIdeasOutput(output), error => error.code === 'video-ideas-prompt-language');
});

test('one efficient local batch uses the selected writer, preserves input and exposes ready candidates through the exact API', async t => {
  const events = [], f = await fixture(t, runtimeFixture(), { onActivity: event => events.push(event) });
  const response = await f.service.handle({ method: 'POST', path: '/api/video/ideas/runs', body: input });
  assert.equal(response.status, 202); assert.equal(response.data.run.status, 'queued');
  const run = await until(() => f.service.read(response.data.run.id));
  assert.equal(run.status, 'complete'); assert.equal(run.completedStages, 3); assert.equal(run.totalStages, 3);
  assert.deepEqual(run.candidates.map(candidate => candidate.approachId), ['action', 'camera', 'atmosphere']);
  assert.ok(run.candidates.every(candidate => candidate.status === 'ready' && /^video_idea_/.test(candidate.id)));
  assert.equal(run.input.duration, input.duration); assert.equal(run.input.prompt, input.prompt); assert.equal(run.input.modelId, 'writer');
  assert.equal(f.runtime.calls.length, 1); const call = f.runtime.calls[0]; assert.equal(call.unloadAfter, true); assert.equal(call.modelId, 'writer');
  assert.match(call.messages[0].content, /qualitative start\/middle\/end/); assert.match(call.messages[0].content, /ENGLISH/);
  assert.equal(typeof call.messages[1].content, 'string'); assert.equal(JSON.parse(call.messages[1].content).durationSeconds, input.duration);
  assert.equal(run.input.includeAudio, false); assert.equal(JSON.parse(call.messages[1].content).includeAudio, false);
  assert.match(call.messages[0].content, /Audio generation: disabled/);
  assert.equal((await f.service.handle({ method: 'GET', path: '/api/video/ideas/runs/' + run.id })).data.run.id, run.id);
  const status = (await f.service.handle({ method: 'GET', path: '/api/video/ideas/status' })).data;
  assert.equal(status.textReady, true); assert.equal(status.imageReady, true); assert.equal(status.activeRun, null); assert.equal(status.runs[0].input.sceneId, input.sceneId);
  assert.equal(f.service.activityJobs()[0].completedStages, 3); assert.ok(events.every(event => event.kind === 'video-ai'));
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/music/ai/status' }), null);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/video/ideas/runs/../secret' }), error => error.statusCode === 404);
  await f.restart(); assert.deepEqual(f.service.read(run.id).candidates, run.candidates); assert.equal(f.runtime.calls.length, 1); assert.equal(f.runtime.closeCalls, 0);
});

test('starting images are read by owned source identity, decoded and actually attached to vision inference without persisted bytes', async t => {
  const buffer = await sharp({ create: { width: 1200, height: 600, channels: 3, background: '#b22' } }).png().withMetadata().toBuffer();
  const reads = [], imageInput = { ...input, mode: 'image', sourceId: 'edit-owned', idea: '', includeAudio: true, language: 'Korean' };
  const f = await fixture(t, runtimeFixture(() => koreanResult()), { readSourceImage: async (...args) => { reads.push(args); return { buffer, name: 'C:\\private\\cup.png' }; } });
  const initial = await f.service.start(imageInput), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.deepEqual(reads, [[input.environmentId, 'edit-owned']]); assert.equal(run.input.sourceName, 'cup.png');
  const call = f.runtime.calls[0]; assert.equal(call.modelId, 'vision'); assert.equal(call.unloadAfter, true);
  assert.match(call.messages[0].content, /actual attached image/); assert.match(call.messages[0].content, /in Korean/);
  const parts = call.messages[1].content; assert.deepEqual(parts.map(part => part.type), ['text', 'image_url']);
  assert.equal(JSON.parse(parts[0].text).includeAudio, true); assert.equal(run.input.includeAudio, true);
  assert.match(call.messages[0].content, /Audio generation: enabled/);
  assert.match(call.messages[0].content, /authored action/);
  const image = Buffer.from(parts[1].image_url.url.split(',')[1], 'base64'), metadata = await sharp(image).metadata();
  assert.equal(metadata.width, 1024); assert.equal(metadata.height, 512); assert.equal(metadata.format, 'jpeg'); assert.equal(metadata.exif, undefined);
  const db = new DatabaseSync(path.join(f.dataDir, 'video-ideas.sqlite3')); const payload = db.prepare('SELECT payload FROM video_idea_runs WHERE id=?').get(run.id).payload; db.close();
  assert.doesNotMatch(payload, /base64|data:image|private/); assert.equal(JSON.parse(payload).input.sourceId, 'edit-owned');
});

test('a blank ten-second image brief requests three finished action stories instead of freezing the source pose into camera or lighting slots', async t => {
  const buffer = await sharp({ create: { width: 16, height: 24, channels: 3, background: '#987' } }).png().toBuffer();
  const expected = personActionResult(), f = await fixture(t, runtimeFixture(() => expected), { readSourceImage: async () => ({ buffer, name: 'Current starting frame.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-current-person', idea: '', prompt: '', duration: 241 / 24 });
  const run = await until(() => f.service.read(initial.id)), call = f.runtime.calls[0], policy = call.messages[0].content;
  assert.equal(run.status, 'complete'); assert.equal(f.runtime.calls.length, 1);
  assert.equal(run.input.idea, ''); assert.equal(run.input.prompt, ''); assert.equal(run.input.duration, 241 / 24);
  assert.deepEqual(JSON.parse(call.messages[1].content[0].text), { idea: '', currentPrompt: '', durationSeconds: 241 / 24, includeAudio: false });
  assert.equal(call.messages[1].content[1].type, 'image_url');
  assert.deepEqual(call.schema.properties.candidates.items.properties.approachId.enum, ['plan1', 'plan2', 'plan3']);
  assert.match(policy, /plan1: PLAN 1.*plan2: PLAN 2.*plan3: PLAN 3/s);
  assert.doesNotMatch(policy, /action: PLAN 1|camera: PLAN 2|atmosphere: PLAN 3/);
  assert.match(policy, /(?:opening|starting) frame/i);
  assert.match(policy, /(?:initial|opening|starting).{0,100}(?:not|rather than).{0,100}(?:freeze|frozen|fixed|whole clip|entire clip)|(?:not|does not).{0,100}(?:freeze|frozen).{0,100}(?:clip|pose)/is);
  assert.match(policy, /(?:labels|routing|compatibility)/i);
  assert.match(policy, /(?:every|each|all three).{0,100}(?:concept|candidate|plan).{0,150}(?:action|development|progression)/is);
  assert.match(policy, /(?:action|progression|development).{0,180}(?:end state|outcome|payoff|result|completion)/is);
  assert.match(policy, /(?:every|each) prompt.{0,100}(?:actual|same|consistent).{0,100}(?:action|development).{0,100}(?:end state|outcome).{0,100}beats/is);
  assert.doesNotMatch(policy, /SUBJECT ACTION:|CAMERA AND OBSERVATION:|ATMOSPHERIC PROGRESSION:/);
  assert.deepEqual(run.candidates.map(candidate => candidate.approachId), ['action', 'camera', 'atmosphere']);
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), expected.candidates.map(candidate => candidate.prompt));
  assert.deepEqual(run.candidates.map(candidate => candidate.beats), expected.candidates.map(candidate => candidate.beats));
});

test('unknown model plan identities get a bounded retry without entering legacy saved candidate slots', async t => {
  const malformed = personActionResult(); malformed.candidates[1].approachId = 'plan4';
  const f = await fixture(t, runtimeFixture(() => malformed));
  const started = await f.service.start(input), run = await until(() => f.service.read(started.id));
  assert.equal(run.status, 'failed'); assert.equal(run.errorCode, 'video-ideas-output-exhausted');
  assert.equal(f.runtime.calls.length, 2); assert.deepEqual(run.candidates, []);
  assert.ok(f.runtime.calls.every(call => call.schema.properties.candidates.items.properties.approachId.enum.join(',') === 'plan1,plan2,plan3'));
});

test('a three-second image brief requests one action that completes rather than three events or an indefinite micro-movement', async t => {
  const buffer = await sharp({ create: { width: 16, height: 24, channels: 3, background: '#987' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture(() => personActionResult()), { readSourceImage: async () => ({ buffer, name: 'Current starting frame.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-current-person', idea: '', prompt: '', duration: 49 / 24 });
  const run = await until(() => f.service.read(initial.id)), policy = f.runtime.calls[0].messages[0].content;
  assert.equal(run.status, 'complete'); assert.equal(run.input.duration, 49 / 24);
  assert.match(policy, /(?:at most|up to) three seconds/i);
  assert.match(policy, /(?:ONE|single).{0,120}(?:action|movement).{0,150}(?:complet|finish|end state|result)/is);
  assert.match(policy, /not three separate events/i);
  assert.match(policy, /qualitative start\/middle\/end/);
  assert.match(policy, /(?:no|not|never).{0,80}(?:exact timestamp|timestamp control)/i);
});

test('static-object briefs permit a finished camera or supported physical process while protecting the subject and illustrated background', async t => {
  const buffer = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#b22' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture(), { readSourceImage: async () => ({ buffer, name: 'Cup beside a printed backdrop.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-current-cup', idea: '', prompt: '', duration: 241 / 24 });
  const run = await until(() => f.service.read(initial.id)), policy = f.runtime.calls[0].messages[0].content;
  assert.equal(run.status, 'complete');
  assert.match(policy, /object-only scene.{0,180}physical process.{0,180}camera reveal.{0,100}resulting view/is);
  assert.match(policy, /(?:plausible|supported|visible).{0,80}(?:physical|process|cause)/is);
  assert.match(policy, /(?:not|never|do not).{0,110}(?:invent|add|fabricat).{0,100}(?:hand|arm|people|person)/is);
  assert.match(policy, /(?:painted|printed|illustrated|decorative).{0,150}(?:static|unchanged|fixed|consistent)/is);
  assert.match(policy, /(?:payoff|end state|outcome|result|complete)/i);
});

test('image-plan revision preserves source identity at the opening frame while allowing the requested completed action to change the pose', async t => {
  const buffer = await sharp({ create: { width: 16, height: 24, channels: 3, background: '#987' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture(args => forRequest(args, personActionResult())), { readSourceImage: async () => ({ buffer, name: 'Current starting frame.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-current-person', idea: '', prompt: '', duration: 241 / 24 });
  const base = await until(() => f.service.read(initial.id)), instruction = 'Have her turn to the viewer and finish by raising her chin. Keep the camera fixed.';
  const revised = await f.service.revise(revisionInput(base, base.candidates[0], { instruction }));
  const run = await until(() => f.service.read(revised.id)), call = f.runtime.calls[1], policy = call.messages[0].content;
  assert.equal(run.status, 'complete'); assert.equal(run.candidates.length, 1); assert.equal(run.input.sourceId, base.input.sourceId);
  assert.equal(run.input.instruction, instruction); assert.deepEqual(f.service.read(base.id), base);
  assert.equal(JSON.parse(call.messages[1].content[0].text).revisionInstruction, instruction);
  assert.equal(call.messages[1].content[1].type, 'image_url');
  assert.match(policy, /(?:opening|starting) frame/i);
  assert.match(policy, /(?:not|does not).{0,100}(?:freeze|frozen|fix).{0,100}(?:clip|pose)|(?:initial|opening|starting).{0,100}(?:not|rather than).{0,100}(?:freeze|frozen|fixed|whole clip|entire clip)/is);
  assert.match(policy, /overrides the selected plan action, camera, stillness/);
  assert.match(policy, /(?:camera still|camera fixed).{0,100}does not mean.{0,100}subject still/i);
  assert.match(policy, /(?:action|development|progression).{0,180}(?:end state|outcome|payoff|result|completion)/is);
  assert.match(policy, /(?:prompt).{0,180}(?:progression|action)|(?:progression|action).{0,180}(?:prompt)/is);
});

test('audio policy follows the scene snapshot while preserving authored motion, stillness and explicit speech or music', async t => {
  const authored = { ...input, idea: 'Keep the person still and the camera fixed.',
    prompt: 'The person says "안녕" over the requested violin music. The camera must stay fixed.', duration: 2.5 };
  for (const includeAudio of [false, true]) {
    const events = [], f = await fixture(t, runtimeFixture(() => {
      const output = result(); output.candidates.forEach(candidate => { candidate.prompt += ' The person says "안녕".'; }); return output;
    }), { onActivity: event => events.push(event) });
    const request = { ...authored, includeAudio }, initial = await f.service.start(request);
    request.prompt = 'A later draft'; request.includeAudio = !includeAudio;
    initial.input.prompt = 'A returned-object edit'; initial.input.includeAudio = !includeAudio;
    const run = await until(() => f.service.read(initial.id)), call = f.runtime.calls[0];
    assert.equal(run.status, 'complete'); assert.equal(call.modelId, 'writer');
    assert.ok(run.candidates.every(candidate => candidate.prompt.includes('"안녕"')));
    assert.deepEqual(JSON.parse(call.messages[1].content), { idea: authored.idea, currentPrompt: authored.prompt,
      durationSeconds: authored.duration, includeAudio });
    const policy = call.messages[0].content;
    assert.match(policy, includeAudio ? /Audio generation: enabled\. Add only brief sound cues relevant to the visible action or setting/ : /Audio generation: disabled\. Add no new sound, ambience, dialogue, lyrics or music descriptions/);
    assert.match(policy, /Preserve explicitly authored dialogue, sound or music directions even when audio is disabled/);
    assert.match(policy, /Keep supplied dialogue literal without adding extra speech/);
    assert.match(policy, /Authored action, sequence, timing, pace, stillness and camera directions/);
    assert.match(policy, /Preserve those constraints in all three concepts/);
    assert.match(policy, /Keep requested stillness still and a requested static camera static/);
    assert.match(policy, /(?:standing pose|description of appearance).{0,100}not an authored stillness constraint/i);
    assert.match(policy, /(?:user has not requested stillness).{0,100}every candidate/i);
    assert.match(policy, /never fabricate a hand, motor, collision or new prop/i);
    assert.match(policy, /Painted, printed and decorative backgrounds are not independent actors/);
    assert.match(policy, /Ambient wind or changing light is supporting detail, not the main action/);
    assert.match(policy, /at most three seconds/);
    if (includeAudio) assert.match(policy, /Never invent dialogue, lyrics or music unless explicitly authored/);
    events[0].data.input.includeAudio = !includeAudio;
    (await f.service.status()).runs[0].input.includeAudio = !includeAudio;
    assert.equal(f.service.read(run.id).input.includeAudio, includeAudio);
    await f.restart(); assert.equal(f.service.read(run.id).input.includeAudio, includeAudio);
    assert.equal(f.service.read(run.id).input.prompt, authored.prompt);
  }
});

test('image display localization keeps exact Korean dialogue in English prompts without rerunning vision', async t => {
  const buffer = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#b22' } }).png().toBuffer();
  const grounded = result(); grounded.candidates.forEach(candidate => { candidate.prompt += ' The person says "안녕".'; });
  const f = await fixture(t, runtimeFixture((args, count) => count === 1 ? grounded : localizedDisplay(koreanResult())),
    { readSourceImage: async () => ({ buffer, name: 'cup.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-owned', language: 'Korean', idea: '대사는 "안녕" 그대로 유지해줘.' });
  const run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.correctionModelId, 'writer');
  assert.equal(f.runtime.calls.length, 2); assert.equal(f.runtime.calls[0].modelId, 'vision'); assert.equal(f.runtime.calls[1].modelId, 'writer');
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), grounded.candidates.map(candidate => candidate.prompt));
  await f.restart(); assert.deepEqual(f.service.read(run.id).candidates.map(candidate => candidate.prompt), grounded.candidates.map(candidate => candidate.prompt));
});

test('source ownership, invalid image bytes and missing vision capability reject before AI starts or history is created', async t => {
  const owned = await fixture(t, runtimeFixture(), { readSourceImage: async () => { throw Object.assign(new Error('Wrong environment owner'), { statusCode: 404 }); } });
  await assert.rejects(owned.service.start({ ...input, mode: 'image', sourceId: 'edit-other' }), /Wrong environment owner/);
  assert.equal(owned.runtime.calls.length, 0); assert.equal(owned.service.activityJobs().length, 0);
  const invalid = await fixture(t, runtimeFixture(), { readSourceImage: async () => ({ buffer: Buffer.from('<svg/>'), name: 'invalid.svg' }) });
  await assert.rejects(invalid.service.start({ ...input, mode: 'image', sourceId: 'edit-invalid' }), /readable still image/); assert.equal(invalid.runtime.calls.length, 0);
  const unavailable = await fixture(t, runtimeFixture(undefined, { ...state, models: [{ id: 'writer', installed: true }] }));
  assert.equal((await unavailable.service.status()).textReady, true); assert.equal((await unavailable.service.status()).imageReady, false);
  await assert.rejects(unavailable.service.start({ ...input, mode: 'image', sourceId: 'edit-owned' }), /image analysis model/);
  const notReady = await fixture(t, runtimeFixture(undefined, { ready: false, selectedModelIds: ['writer'], models: [{ id: 'writer', installed: false }] }));
  await assert.rejects(notReady.service.start(input), /Prepare/); assert.equal(notReady.runtime.calls.length, 0);
});

test('Korean image display leakage uses one installed writer localization without reattaching the image or rewriting grounded prompts', async t => {
  const buffer = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#b22' } }).png().toBuffer();
  const source = { readSourceImage: async () => ({ buffer, name: 'cup.png' }) }, request = { ...input, mode: 'image', sourceId: 'edit-owned', idea: '', prompt: '', language: 'Korean' };
  const localized = await fixture(t, runtimeFixture((args, count) => count === 1 ? result() : localizedDisplay(koreanResult())), source);
  const initial = await localized.service.start(request), run = await until(() => localized.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.input.modelId, 'vision'); assert.equal(run.correctionModelId, 'writer'); assert.equal(run.correctionAttempted, true); assert.equal(localized.runtime.calls.length, 2);
  const [vision, writer] = localized.runtime.calls; assert.equal(vision.modelId, 'vision'); assert.ok(Array.isArray(vision.messages[1].content)); assert.equal(writer.modelId, 'writer'); assert.equal(typeof writer.messages[1].content, 'string');
  assert.ok(writer.messages.every(message => typeof message.content === 'string')); assert.doesNotMatch(JSON.stringify(writer.messages), /data:image|image_url/); assert.equal(writer.unloadAfter, true);
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), result().candidates.map(candidate => candidate.prompt));
  assert.deepEqual(JSON.parse(writer.messages[1].content).candidates, forModel({ candidates: normalizeVideoIdeasOutput(result()) }).candidates);
  assert.equal(writer.schema.properties.candidates.items.properties.prompt, undefined); assert.ok(!writer.schema.properties.candidates.items.required.includes('prompt')); validateLocalAiOutput(forModel(localizedDisplay(koreanResult())), writer.schema);
  assert.deepEqual(run.validationFailures.map(failure => failure.code), ['video-ideas-display-language']); assert.ok(run.validationFailures[0].fields.includes('action.title')); assert.doesNotMatch(JSON.stringify(run.validationFailures), /ceramic|red cup|base64/);
  assert.equal(run.input.duration, request.duration); await localized.restart(); assert.equal(localized.service.read(run.id).correctionModelId, 'writer');

  const altered = await fixture(t, runtimeFixture((args, count) => { const output = count === 1 ? result() : koreanResult(); if (count === 2) output.candidates[0].prompt += ' A new person enters.'; return output; }), source);
  const badInitial = await altered.service.start(request), bad = await until(() => altered.service.read(badInitial.id));
  assert.equal(bad.status, 'failed'); assert.equal(bad.errorCode, 'video-ideas-output-exhausted'); assert.match(bad.error, /AI couldn't finish/); assert.deepEqual(bad.candidates, []); assert.equal(altered.runtime.calls.length, 2);

  const stillEnglish = await fixture(t, runtimeFixture((args, count) => count === 1 ? result() : localizedDisplay(result())), source);
  const englishInitial = await stillEnglish.service.start(request), failure = await until(() => stillEnglish.service.read(englishInitial.id));
  assert.equal(failure.status, 'failed'); assert.equal(stillEnglish.runtime.calls.length, 2); assert.equal(failure.correctionModelId, 'writer'); assert.equal(failure.errorCode, 'video-ideas-output-exhausted'); assert.ok(failure.validationFailures.at(-1).fields.includes('action.title'));
});

test('display-only localization preserves every grounded English prompt even when the writer naturally translates all output text', async t => {
  const buffer = await sharp({ create: { width: 16, height: 16, channels: 3, background: '#b22' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture((args, count) => {
    if (count === 1) return result();
    const translated = localizedDisplay(koreanResult()); validateLocalAiOutput(forModel(translated), args.schema);
    assert.equal(args.schema.properties.candidates.items.additionalProperties, false);
    assert.match(args.messages[0].content, /OMIT the prompt field entirely/); return translated;
  }), { readSourceImage: async () => ({ buffer, name: 'cup.png' }) });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'edit-owned', idea: '', prompt: '', language: 'Korean' }), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(f.runtime.calls.length, 2); assert.equal(run.correctionModelId, 'writer');
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), result().candidates.map(candidate => candidate.prompt));
  assert.ok(run.candidates.every(candidate => [candidate.title, candidate.summary, candidate.motion, candidate.camera, ...candidate.beats.map(beat => beat.description)].every(value => /[가-힣]/u.test(value))));
});

test('an overlapping batch replaces only the conflicting concept and duplicated output gets at most two diversity repairs', async t => {
  const repeated = result(); repeated.candidates[1] = { ...repeated.candidates[0], approachId: 'camera' };
  const f = await fixture(t, runtimeFixture((args, count) => count === 1 ? repeated : forRequest(args, result())));
  const initial = await f.service.start(input), complete = await until(() => f.service.read(initial.id));
  assert.equal(complete.status, 'complete'); assert.equal(complete.correctionAttempted, true); assert.equal(f.runtime.calls.length, 2);
  assert.equal(complete.diversityRepairAttempts, 1); assert.equal(complete.errorCode, '');
  assert.match(f.runtime.calls[1].messages[1].content, /overlapping concepts/);
  const correction = JSON.parse(f.runtime.calls[1].messages[1].content);
  assert.deepEqual(correction.replaceApproachIds, ['plan2']); assert.deepEqual(correction.retainedConcepts.map(candidate => candidate.approachId), ['plan1', 'plan3']);
  assert.ok(correction.previousCandidates.every(candidate => !Object.hasOwn(candidate, 'prompt')));
  assert.deepEqual(f.runtime.calls[1].schema.properties.candidates.items.properties.approachId.enum, ['plan2']);
  assert.equal(f.runtime.calls[1].schema.properties.candidates.minItems, 1);
  assert.deepEqual(complete.validationFailures[0].conflictingApproachIds, ['action', 'camera']);
  assert.deepEqual(complete.candidates[0].prompt, repeated.candidates[0].prompt);
  assert.deepEqual(complete.candidates[2].prompt, repeated.candidates[2].prompt);
  const failed = await fixture(t, runtimeFixture(args => forRequest(args, repeated)));
  const bad = await failed.service.start(input), failure = await until(() => failed.service.read(bad.id));
  assert.equal(failure.status, 'failed'); assert.deepEqual(failure.candidates, []); assert.equal(failed.runtime.calls.length, 3);
  assert.equal(failure.diversityRepairAttempts, 2); assert.equal(failure.errorCode, 'video-ideas-diversity-exhausted');
  assert.match(failure.error, /AI couldn't create three different video plans/); assert.doesNotMatch(failure.error, /required|must return|prepare.*concept/i);
  assert.ok(failure.validationFailures.every(item => item.code === 'video-ideas-duplicate-concepts'));
  assert.doesNotMatch(JSON.stringify(failure.validationFailures), /ceramic|Rain and reflections|previousCandidates|prompt\":/);
  assert.equal((await failed.service.status()).runs[0].errorCode, 'video-ideas-diversity-exhausted');
  await failed.restart(); assert.equal(failed.service.read(bad.id).errorCode, 'video-ideas-diversity-exhausted');
});

test('two diversity replacements keep the same image and context, then get a separate display localization attempt', async t => {
  const repeated = result(); repeated.candidates[1] = { ...repeated.candidates[0], approachId: 'camera' };
  const reads = [], buffer = await sharp({ create: { width: 16, height: 12, channels: 3, background: '#b22' } }).png().toBuffer();
  const f = await fixture(t, runtimeFixture((args, count) => {
    if (count <= 2) return forRequest(args, repeated);
    if (count === 3) return forRequest(args, result());
    return localizedDisplay(koreanResult());
  }), { readSourceImage: async (...args) => { reads.push(args); return { buffer, name: 'cup.png' }; } });
  const request = { ...input, idea: '', mode: 'image', sourceId: 'edit-owned', language: 'Korean', includeAudio: true };
  const initial = await f.service.start(request), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(run.diversityRepairAttempts, 2); assert.equal(f.runtime.calls.length, 4);
  assert.deepEqual(reads, [[input.environmentId, request.sourceId]]);
  assert.deepEqual(f.runtime.calls.map(call => call.modelId), ['vision', 'vision', 'vision', 'writer']);
  const images = f.runtime.calls.slice(0, 3).map(call => call.messages[1].content[1].image_url.url);
  assert.ok(images.every(value => value === images[0]));
  for (const call of f.runtime.calls.slice(0, 3)) {
    const data = JSON.parse(call.messages[1].content[0].text); assert.equal(data.currentPrompt, request.prompt); assert.equal(data.includeAudio, true); assert.equal(data.durationSeconds, request.duration);
  }
  assert.ok(f.runtime.calls[3].messages.every(message => typeof message.content === 'string'));
  assert.deepEqual(run.candidates.map(candidate => candidate.prompt), result().candidates.map(candidate => candidate.prompt));
});

test('runtime schema rejection gets one bounded correction while repeated rejection and transport failures stay honest', async t => {
  const rejection = () => Object.assign(new Error('The local AI model returned invalid structured output.'), { code: 'invalid-ai-output', statusCode: 422, rawOutput: 'secret'.repeat(10000) });
  const repaired = await fixture(t, runtimeFixture((args, count) => { if (count === 1) throw rejection(); return result(); }));
  const initial = await repaired.service.start(input), complete = await until(() => repaired.service.read(initial.id));
  assert.equal(complete.status, 'complete'); assert.equal(complete.correctionAttempted, true); assert.equal(repaired.runtime.calls.length, 2);
  const correction = JSON.parse(repaired.runtime.calls[1].messages[1].content); assert.match(correction.correction, /invalid structured output/); assert.deepEqual(correction.previousCandidates, []);
  assert.doesNotMatch(JSON.stringify(complete), /secret|rawOutput/);
  const failed = await fixture(t, runtimeFixture(() => { throw rejection(); }));
  const failedInitial = await failed.service.start(input), bad = await until(() => failed.service.read(failedInitial.id));
  assert.equal(bad.status, 'failed'); assert.equal(failed.runtime.calls.length, 2); assert.equal(bad.correctionAttempted, true); assert.deepEqual(bad.candidates, []); assert.doesNotMatch(JSON.stringify(bad), /secret|rawOutput/);
  assert.equal(bad.errorCode, 'video-ideas-output-exhausted'); assert.match(bad.error, /AI couldn't finish valid video plans/);
  const transport = await fixture(t, runtimeFixture(() => { throw Object.assign(new Error('Engine disconnected'), { code: 'ai-generation-failed' }); }));
  const transportInitial = await transport.service.start(input), disconnected = await until(() => transport.service.read(transportInitial.id));
  assert.equal(disconnected.status, 'failed'); assert.equal(transport.runtime.calls.length, 1); assert.equal(disconnected.correctionAttempted, undefined);
  assert.equal(disconnected.error, 'Engine disconnected'); assert.equal(disconnected.errorCode, 'ai-generation-failed');
});

test('the request snapshots caller edits while readiness awaits and only one start reserves the service', async t => {
  const gate = deferred(), runtime = runtimeFixture(); runtime.status = () => gate.promise;
  const f = await fixture(t, runtime), source = { ...input, includeAudio: true }, waiting = f.service.start(source);
  source.idea = 'Changed later'; source.sceneId = 'scene-other'; source.duration = 7; source.includeAudio = false;
  await assert.rejects(f.service.start(input), /already being composed/); gate.resolve(structuredClone(state));
  const initial = await waiting, run = await until(() => f.service.read(initial.id));
  assert.equal(run.input.idea, input.idea); assert.equal(run.input.sceneId, input.sceneId); assert.equal(run.input.duration, input.duration);
  assert.equal(run.input.includeAudio, true); assert.equal(JSON.parse(runtime.calls[0].messages[1].content).includeAudio, true);
});

test('canceling actual inference drains the request, ignores late output and keeps the saved source snapshot', async t => {
  const gate = deferred(), runtime = runtimeFixture(() => gate.promise), f = await fixture(t, runtime);
  const initial = await f.service.start(input); await until(() => f.service.read(initial.id), run => run.status === 'running');
  const canceled = (await f.service.handle({ method: 'POST', path: '/api/video/ideas/runs/' + initial.id + '/cancel' })).data.run;
  assert.equal(canceled.cancelRequested, true); assert.equal(runtime.calls[0].signal.aborted, true);
  await assert.rejects(f.service.start(input), /already being composed/); gate.resolve(result());
  const run = await until(() => f.service.read(initial.id)); assert.equal(run.status, 'canceled'); assert.deepEqual(run.candidates, []); assert.equal(run.input.idea, input.idea);
  await f.restart(); assert.equal(f.service.read(initial.id).status, 'canceled'); assert.equal(runtime.closeCalls, 0);
});

test('canceling a targeted diversity repair preserves busy ownership and never publishes late replacements', async t => {
  const gate = deferred(), repeated = result(); repeated.candidates[1] = { ...repeated.candidates[0], approachId: 'camera' };
  const runtime = runtimeFixture((args, count) => count === 1 ? repeated : gate.promise), f = await fixture(t, runtime);
  const request = { ...input, idea: '', prompt: 'A cup rests by a window. Keep the camera static.', duration: 10.04, includeAudio: true };
  const initial = await f.service.start(request);
  const repairing = await until(() => f.service.read(initial.id), run => run.phase === 'repairing' && runtime.calls.length === 2);
  assert.equal(repairing.diversityRepairAttempts, 1); assert.deepEqual(repairing.candidates, []);
  const canceled = f.service.cancel(initial.id); assert.equal(canceled.cancelRequested, true); assert.equal(runtime.calls[1].signal.aborted, true);
  await assert.rejects(f.service.start(input), /already being composed/);
  gate.resolve(forRequest(runtime.calls[1], result()));
  const run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'canceled'); assert.deepEqual(run.candidates, []); assert.equal(run.errorCode, '');
  assert.equal(run.input.prompt, request.prompt); assert.equal(run.input.duration, request.duration); assert.equal(run.input.includeAudio, true);
  assert.equal(runtime.calls.length, 2); await f.restart(); assert.equal(f.service.read(initial.id).status, 'canceled');
});

test('shutdown waits for pending inference and readiness, restores interrupted records and never closes the shared runtime', async t => {
  const gate = deferred(), f = await fixture(t, runtimeFixture(() => gate.promise));
  const initial = await f.service.start(input); await until(() => f.service.read(initial.id), run => run.status === 'running');
  const closing = f.service.close(); assert.equal(f.service.close(), closing); assert.equal(f.runtime.calls[0].signal.aborted, true);
  let finished = false; closing.then(() => { finished = true; }); await tick(); assert.equal(finished, false); gate.resolve(result()); await closing;
  await f.restart(); assert.equal(f.service.read(initial.id).status, 'interrupted'); assert.equal(f.runtime.closeCalls, 0); assert.equal(f.runtime.calls.length, 1);
  await f.restart(() => {
    const db = new DatabaseSync(path.join(f.dataDir, 'video-ideas.sqlite3')), row = db.prepare('SELECT payload FROM video_idea_runs WHERE id=?').get(initial.id), run = JSON.parse(row.payload);
    run.status = 'running'; run.phase = 'composing'; db.prepare('UPDATE video_idea_runs SET status=?,payload=? WHERE id=?').run(run.status, JSON.stringify(run), run.id); db.close();
  });
  assert.equal(f.service.read(initial.id).status, 'interrupted'); assert.equal(f.runtime.calls.length, 1);
  const ready = deferred(), runtime = runtimeFixture(); runtime.status = () => ready.promise;
  const pending = await fixture(t, runtime), starting = pending.service.start(input), stopped = pending.service.close(); ready.resolve(state);
  await assert.rejects(starting, /stopping/); await stopped; assert.equal(runtime.calls.length, 0);
});

test('terminal video idea history stays bounded without replaying or changing scenes', async t => {
  const f = await fixture(t);
  for (let index = 0; index < 43; index++) { const initial = await f.service.start({ ...input, sceneId: 'scene-' + index }); await until(() => f.service.read(initial.id)); }
  assert.equal(f.service.activityJobs().length, 40); assert.equal((await f.service.status()).runs.length, 40); assert.equal(f.runtime.calls.length, 43);
  await f.restart(); assert.equal(f.service.activityJobs().length, 40); assert.equal(f.runtime.calls.length, 43);
  const bytes = await readFile(path.join(f.dataDir, 'video-ideas.sqlite3')); assert.ok(bytes.length > 0);
});

test('video planner model selection is bounded and defaults stay compatible with existing requests', async t => {
  assert.equal(normalizeVideoIdeasInput({ ...input, modelId: 'writer-2' }).modelId, 'writer-2');
  assert.equal(Object.hasOwn(normalizeVideoIdeasInput(input), 'modelId'), false);
  for (const modelId of ['', null, 1, [], '../model', 'https://example/model', 'x'.repeat(121)]) {
    assert.throws(() => normalizeVideoIdeasInput({ ...input, modelId }), error => error.statusCode === 400);
  }
  const f = await fixture(t), status = await f.service.status();
  assert.equal(status.textModelId, 'writer'); assert.equal(status.imageModelId, 'vision');
  const initial = await f.service.start(input), run = await until(() => f.service.read(initial.id));
  assert.equal(run.input.modelId, 'writer'); assert.equal(run.input.modelName, 'writer');
});

test('explicit local writer choice reaches inference and immutable history without altering shared preferences', async t => {
  const catalog = { ...structuredClone(state), models: [...structuredClone(state.models), { id: 'writer-2', name: 'Second writer', installed: true }] };
  const f = await fixture(t, runtimeFixture(() => result(), catalog));
  const initial = await f.service.start({ ...input, modelId: 'writer-2' }), run = await until(() => f.service.read(initial.id));
  assert.equal(run.status, 'complete'); assert.equal(f.runtime.calls[0].modelId, 'writer-2');
  assert.equal(run.input.modelName, 'Second writer');
  assert.deepEqual((await f.service.status()).runtime.selectedModelIds, ['writer', 'vision']);
  catalog.models.at(-1).name = 'Renamed writer';
  assert.equal((await f.service.status()).runs[0].input.modelName, 'Second writer');
  await f.restart(); assert.equal(f.service.read(run.id).input.modelName, 'Second writer');
});

test('image planning and selected-plan revision honor compatible explicit model choices', async t => {
  const catalog = { ...structuredClone(state), models: [...structuredClone(state.models), { id: 'vision-2', name: 'Second vision model', installed: true, vision: { installed: true } }] };
  const buffer = await sharp({ create: { width: 32, height: 24, channels: 3, background: '#b22' } }).png().toBuffer();
  const reads = [], f = await fixture(t, runtimeFixture(args => forRequest(args, result()), catalog), {
    readSourceImage: async (...args) => { reads.push(args); return { buffer, name: 'cup.png' }; },
  });
  const initial = await f.service.start({ ...input, mode: 'image', sourceId: 'cup', modelId: 'vision-2' });
  const base = await until(() => f.service.read(initial.id));
  assert.equal(base.status, 'complete'); assert.equal(base.input.modelId, 'vision-2');
  const revised = await f.service.revise(revisionInput(base, base.candidates[1], { modelId: 'vision' }));
  const finished = await until(() => f.service.read(revised.id));
  assert.equal(finished.status, 'complete'); assert.equal(finished.input.modelId, 'vision');
  assert.deepEqual(f.runtime.calls.map(call => call.modelId), ['vision-2', 'vision']);
  assert.deepEqual(reads, [[input.environmentId, 'cup'], [input.environmentId, 'cup']]);
  assert.equal(f.service.read(base.id).input.modelId, 'vision-2');
});

test('unknown, unprepared and incompatible choices fail before image reads or inference', async t => {
  const catalog = { ...structuredClone(state), models: [...structuredClone(state.models),
    { id: 'missing', installed: false }, { id: 'missing-projector', installed: true, vision: { installed: false } },
  ] };
  let reads = 0; const f = await fixture(t, runtimeFixture(() => result(), catalog), {
    readSourceImage: async () => { reads++; throw new Error('Should not read an image'); },
  });
  for (const [mode, modelId, statusCode] of [['text', 'unknown', 400], ['text', 'missing', 409], ['image', 'writer', 400], ['image', 'missing-projector', 409]]) {
    await assert.rejects(f.service.start({ ...input, mode, sourceId: mode === 'image' ? 'cup' : '', modelId }), error => error.statusCode === statusCode);
  }
  assert.equal(reads, 0); assert.equal(f.runtime.calls.length, 0); assert.deepEqual((await f.service.status()).runs, []);
});
