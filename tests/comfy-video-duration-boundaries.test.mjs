import assert from 'node:assert/strict';
import test from 'node:test';
import { compileVideoWorkflow, inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { createComfyVideoService } from '../backend/comfy-video-service.mjs';
import { videoFixtureSchemas, videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';
import { h3FixtureSchemas, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';

// These tests exercise schema admission and graph compilation, never a model,
// HTTP generation, or a claim that a particular duration fits a real GPU.
const GiB = 1024 ** 3;
const recipe = (schemas, id = 'ltx23', connection = {}) => inspectVideoCatalog({ schemas, connection }).recipes.find(row => row.id === id);
const build = (schemas, settings = {}) => compileVideoWorkflow({ schemas, settings: { ...videoFixtureSettings(), generateAudio: false, ...settings }, sourceImage: 'awiw_video_inputs/registered.png' });
const nodes = (result, type) => Object.entries(result.prompt).filter(([, row]) => row.class_type === type);
const bounds = (schemas, node, input) => schemas[node].input.required[input][1];

test('native frame envelopes and audio intersections are independent of 8, 12, 16, or 32 GiB GPU capacity', () => {
  const schemas = h3FixtureSchemas();
  const expected = {
    ltx23: { min: 1, max: 16377, step: 8, offset: 1 },
    'wan22-i2v': { min: 1, max: 16381, step: 4, offset: 1 },
    'minimax-h3': { min: 124, max: 362, step: 17, offset: 5 },
  };
  for (const [id, frames] of Object.entries(expected)) {
    const baseline = recipe(schemas, id);
    assert.deepEqual(baseline.limits.frames, frames, id);
    assert.equal(baseline.durationLimits.scope, id === 'minimax-h3' ? 'training-policy' : 'technical-node-range');
    for (const capacity of [8, 12, 16, 32]) {
      const connection = { system: { system: { ram_total: 64 * GiB, ram_free: 40 * GiB }, devices: [
        { type: 'cuda', index: 0, name: 'Selected test GPU', vram_total: capacity * GiB, vram_free: (capacity - 1) * GiB },
      ] } };
      const actual = recipe(schemas, id, connection);
      assert.deepEqual(actual.limits, baseline.limits, `${id}: ${capacity} GiB cannot redefine a native input envelope`);
      assert.deepEqual(actual.durationLimits, baseline.durationLimits);
      assert.equal(actual.available, baseline.available);
    }
  }
  assert.deepEqual(recipe(schemas).limits.framesWithAudio, { min: 1, max: 993, step: 8, offset: 1 });
});

test('LTX 15- and 20-second frame requests reach silent and joint-audio graphs without shortening or time-window substitution', () => {
  const schemas = videoFixtureSchemas();
  for (const frames of [361, 481]) for (const generateAudio of [false, true]) for (const memoryMode of ['balanced', 'conservative']) {
    const settings = { frames, fps: 24, seed: 41, generateAudio, memoryMode }, before = structuredClone(settings);
    const result = build(schemas, settings);
    assert.deepEqual(settings, before);
    assert.equal(result.settings.frames, frames);
    assert.equal(result.settings.fps, 24);
    assert.equal(result.durationSeconds, frames / 24);
    assert.equal(nodes(result, 'EmptyLTXVLatentVideo')[0][1].inputs.length, frames);
    assert.equal(nodes(result, 'LTXVConditioning')[0][1].inputs.frame_rate, 24);
    assert.equal(nodes(result, 'CreateVideo')[0][1].inputs.fps, 24);
    assert.equal(nodes(result, 'SamplerCustomAdvanced').length, 1, 'Lower-memory decoding does not substitute several generation windows');
    const audio = nodes(result, 'LTXVEmptyLatentAudio');
    assert.equal(audio.length, generateAudio ? 1 : 0);
    if (generateAudio) {
      assert.equal(audio[0][1].inputs.frames_number, frames);
      assert.equal(audio[0][1].inputs.frame_rate, 24);
      assert.equal(nodes(result, 'LTXVConcatAVLatent').length, 1);
    }
  }
});

test('the LTX audio node maximum intersects the video grid while silent compilation retains a 60-second request', () => {
  const schemas = videoFixtureSchemas(), ltx = recipe(schemas);
  assert.equal(bounds(schemas, 'LTXVEmptyLatentAudio', 'frames_number').max, 1000);
  assert.equal(ltx.limits.framesWithAudio.max, 993);
  assert.throws(() => build(schemas, { frames: 1441, fps: 24, generateAudio: true }), error => error.code === 'invalid_video_settings' && /Frames/.test(error.message));
  const silent = build(schemas, { frames: 1441, fps: 24 });
  assert.equal(silent.settings.frames, 1441);
  assert.equal(silent.durationSeconds, 1441 / 24);
  assert.equal(nodes(silent, 'EmptyLTXVLatentVideo')[0][1].inputs.length, 1441);
  assert.equal(nodes(silent, 'LTXVEmptyLatentAudio').length, 0);
  // The final aligned point below 1000 is admitted; the next grid point is not.
  assert.equal(build(schemas, { frames: 993, generateAudio: true }).settings.frames, 993);
  assert.throws(() => build(schemas, { frames: 1001, generateAudio: true }), error => error.code === 'invalid_video_settings');
});

test('server preparation rejects an excessive audio length before any source, model inspection, output, or submit side effect', async t => {
  const schemas = videoFixtureSchemas(), requests = [];
  const unexpected = () => { throw new Error('Duration admission must precede this side effect.'); };
  const service = createComfyVideoService({
    getEnvironment: id => ({ id, url: 'http://fixture.invalid/' }),
    check: async () => ({ id: 'fixture', connection: 'connected', checkedAt: new Date().toISOString(), system: { system: {}, devices: [] } }),
    request: async (environment, path) => { requests.push(path); assert.equal(path, 'object_info'); return schemas; },
    submit: unexpected,
    sources: { handle: async () => null, get: unexpected, upload: unexpected, close: async () => {} },
  });
  t.after(() => service.close());
  const settings = { ...videoFixtureSettings(), frames: 1441, fps: 24, generateAudio: true };
  await assert.rejects(service.handle({ method: 'POST', path: '/api/comfy/environments/fixture/video/prepare', body: { settings } }),
    error => error.statusCode === 400 && error.code === 'invalid_video_settings' && /Frames/.test(error.message));
  assert.deepEqual(requests, ['object_info']);
  const silent = await service.preflight('fixture', { settings: { ...settings, generateAudio: false } });
  assert.equal(silent.settings.frames, 1441);
  assert.equal(silent.durationSeconds, 1441 / 24);
  assert.deepEqual(requests, ['object_info', 'object_info']);
});

test('a connected node with a smaller maximum lowers both silent and audio admission instead of retaining a stale limit', () => {
  const schemas = videoFixtureSchemas();
  bounds(schemas, 'EmptyLTXVLatentVideo', 'length').max = 321;
  bounds(schemas, 'WanImageToVideo', 'length').max = 321;
  for (const id of ['ltx23', 'wan22-i2v']) {
    assert.equal(recipe(schemas, id).limits.frames.max, 321);
    const settings = { ...videoFixtureSettings(id), frames: 321 };
    assert.equal(build(schemas, settings).settings.frames, 321);
    assert.throws(() => build(schemas, { ...settings, frames: id === 'ltx23' ? 329 : 325 }), error => error.code === 'invalid_video_settings');
  }
  assert.equal(recipe(schemas).limits.framesWithAudio.max, 321);
  assert.equal(build(schemas, { frames: 321, generateAudio: true }).settings.frames, 321);
  assert.throws(() => build(schemas, { frames: 361, generateAudio: true }), error => error.code === 'invalid_video_settings');
  bounds(schemas, 'EmptyLTXVLatentVideo', 'length').max = 320;
  assert.equal(recipe(schemas).limits.frames.max, 313, 'The technical maximum is aligned downward to 8n+1');
});

test('audio frame-rate bounds intersect integer playback settings without restricting silent generation', () => {
  const schemas = videoFixtureSchemas();
  Object.assign(bounds(schemas, 'LTXVEmptyLatentAudio', 'frame_rate'), { min: 16.1, max: 20.9 });
  const ltx = recipe(schemas);
  assert.deepEqual(ltx.limits.fpsWithAudio, { min: 17, max: 20 });
  assert.deepEqual(ltx.limits.fps, { min: 8, max: 60 });
  assert.equal(build(schemas, { frames: 361, fps: 20, generateAudio: true }).settings.fps, 20);
  assert.throws(() => build(schemas, { frames: 361, fps: 24, generateAudio: true }), error => error.code === 'invalid_video_settings' && /Frame rate/.test(error.message));
  assert.equal(build(schemas, { frames: 361, fps: 24, generateAudio: false }).settings.fps, 24);
  Object.assign(bounds(schemas, 'LTXVEmptyLatentAudio', 'frame_rate'), { min: 70, max: 90 });
  assert.equal(recipe(schemas).audioSupport.available, false);
  assert.equal(recipe(schemas).limits.fpsWithAudio, null);
  assert.equal(recipe(schemas).available, true);
  assert.throws(() => build(schemas, { generateAudio: true }));
});

test('H3 retains its trained-range policy even when the native node accepts much longer lengths', () => {
  const schemas = h3FixtureSchemas();
  const h3 = recipe(schemas, 'minimax-h3');
  assert.deepEqual(h3.limits.frames, { min: 124, max: 362, step: 17, offset: 5 });
  assert.equal(h3.durationLimits.nativeFrames.max, 3600);
  assert.equal(h3.durationLimits.scope, 'training-policy');
  assert.deepEqual(h3.limits.framesWithAudio, h3.limits.frames);
  assert.equal(compileVideoWorkflow({ schemas, settings: h3FixtureSettings({ frames: 362, fps: 24, generateAudio: false }) }).settings.frames, 362);
  for (const frames of [107, 379, 1433]) assert.throws(() => compileVideoWorkflow({ schemas, settings: h3FixtureSettings({ frames, fps: 24, generateAudio: false }) }), error => error.code === 'invalid_video_settings');
  bounds(schemas, 'MiniMaxH3ImageToVideo', 'length').max = 300;
  assert.deepEqual(recipe(schemas, 'minimax-h3').limits.frames, { min: 124, max: 294, step: 17, offset: 5 });
});

test('H3 reference duration follows its own node envelope without changing the first/last-frame recipe', () => {
  const schemas = h3RefFixtureSchemas();
  Object.assign(bounds(schemas, 'MiniMaxH3ReferenceToVideo', 'length'), { min: 150, max: 300 });
  assert.deepEqual(recipe(schemas, 'minimax-h3-ref2va').limits.frames, { min: 158, max: 294, step: 17, offset: 5 });
  assert.deepEqual(recipe(schemas, 'minimax-h3').limits.frames, { min: 124, max: 362, step: 17, offset: 5 });
  Object.assign(bounds(schemas, 'MiniMaxH3ReferenceToVideo', 'length'), { min: 295, max: 300 });
  assert.equal(recipe(schemas, 'minimax-h3-ref2va').available, false, 'A nonempty numeric interval may contain no point on the H3 frame grid');
  assert.equal(recipe(schemas, 'minimax-h3-ref2va').limits.frames, null);
  assert.equal(recipe(schemas, 'minimax-h3').available, true);
});

test('missing or malformed native length bounds disable admission rather than inventing an unlimited envelope', () => {
  const invalid = [
    spec => { delete spec[1].max; },
    spec => { delete spec[1].min; },
    spec => { spec[1].max = Infinity; },
    spec => { spec[1].max = '16384'; },
    spec => { spec[1].min = spec[1].max + 1; },
    spec => { spec[1].step = 0; },
    spec => { spec[0] = 'STRING'; },
  ];
  for (const change of invalid) for (const [id, node] of [['ltx23', 'EmptyLTXVLatentVideo'], ['wan22-i2v', 'WanImageToVideo']]) {
    const schemas = videoFixtureSchemas();
    change(schemas[node].input.required.length);
    const selected = recipe(schemas, id);
    assert.equal(selected.available, false, id);
    assert.equal(selected.limits.frames, null, id);
    assert.throws(() => build(schemas, videoFixtureSettings(id)), error => error.code === 'video_setup_required');
  }
  const absent = videoFixtureSchemas(); delete absent.EmptyLTXVLatentVideo.input.required.length;
  assert.equal(recipe(absent).available, false);
  assert.equal(recipe(absent).limits.frames, null);
});

test('unknown audio numeric bounds disable audio only and cannot borrow the silent video envelope', () => {
  for (const input of ['frames_number', 'frame_rate']) for (const invalid of [undefined, Infinity, '1000', -1]) {
    const schemas = videoFixtureSchemas(), spec = bounds(schemas, 'LTXVEmptyLatentAudio', input);
    if (invalid === undefined) delete spec.max; else spec.max = invalid;
    const ltx = recipe(schemas);
    assert.equal(ltx.available, true);
    assert.equal(ltx.audioSupport.available, false);
    assert.equal(ltx.limits.framesWithAudio, null);
    assert.equal(ltx.limits.fpsWithAudio, null);
    assert.equal(build(schemas, { frames: 1441 }).settings.frames, 1441);
    assert.throws(() => build(schemas, { generateAudio: true }));
  }
});
