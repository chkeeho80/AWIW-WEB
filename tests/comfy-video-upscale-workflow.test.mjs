import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compileVideoUpscaleWorkflow, inspectVideoUpscaleCatalog, VIDEO_UPSCALE_LIMITS } from '../backend/comfy-video-upscale-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';

// Sanitized input/output contracts from installed ComfyUI 0.38.0 at
// 6b747c0428c343e1417219641db93a4fb7cb69ae. No inference runs in these tests.
const fixture = JSON.parse(readFileSync(new URL('./fixtures/comfy-video-upscale-schemas.json', import.meta.url), 'utf8'));
const schemas = () => structuredClone(fixture);
const source = overrides => ({ filename: 'awiw_video_upscale_inputs/owned_chunk_00001.mp4', width: 384, height: 256, fps: 24, frameCount: 5, ...overrides });
const compile = (settings = {}, schema = schemas(), sourceVideo = source()) =>
  compileVideoUpscaleWorkflow({ schemas: schema, settings, sourceVideo });
const node = (result, type) => Object.values(result.prompt).find(entry => entry.class_type === type);

test('catalog selects explicitly named installed SeedVR2 weights and VAE with bounded public defaults', () => {
  const catalog = inspectVideoUpscaleCatalog({ schemas: schemas() });
  assert.equal(catalog.ready, true);
  assert.deepEqual(catalog.models, ['SeedVR2\\seedvr2_7b_fp8_e4m3fn.safetensors']);
  assert.deepEqual(catalog.vaes, ['seedvr2_ema_vae_fp16.safetensors']);
  assert.equal(catalog.defaults.scale, 2);
  assert.equal(catalog.defaults.seed, 0);
  assert.equal(catalog.vaeMode, 'tiled');
  assert.equal(catalog.limits.maxFrames, 9);
  assert.equal(catalog.limits.maxPixels, 2097152);
  assert.equal(catalog.audioHandledByFinalAssembly, true);
  assert.deepEqual(inspectVideoUpscaleCatalog().models, []);
});

test('native temporal graph round-trips exactly and keeps the live schema inventory unchanged', () => {
  const input = schemas(), before = structuredClone(input), result = compile({ seed: 0xffffffff }, input);
  assert.deepEqual(normalizeWorkflow(result.graph, input).prompt, result.prompt);
  assert.deepEqual(input, before);
  assert.equal(result.prompt[result.outputNodeId].class_type, 'VideoTrim');
  assert.deepEqual(node(result, 'ImageScale').inputs, { image: ['2', 0], upscale_method: 'lanczos', width: 768, height: 512, crop: 'disabled' });
  assert.equal(node(result, 'UNETLoader').inputs.weight_dtype, 'fp8_e4m3fn');
  assert.deepEqual(node(result, 'SeedVR2Preprocess').inputs.resized_images, ['5', 0]);
  assert.deepEqual(node(result, 'SeedVR2Conditioning').inputs.vae_conditioning, ['7', 0]);
  assert.deepEqual(node(result, 'KSampler').inputs.latent_image, ['7', 0]);
  assert.equal(node(result, 'KSampler').inputs.seed, 0xffffffff);
  assert.equal(node(result, 'KSampler').inputs.steps, 1);
  assert.equal(node(result, 'KSampler').inputs.cfg, 1);
  assert.equal(node(result, 'KSampler').inputs.denoise, 1);
  assert.equal(node(result, 'VAEEncodeTiled').inputs.tile_size, 1024);
  assert.equal(node(result, 'VAEDecodeTiled').inputs.tile_size, 1024);
  assert.deepEqual(node(result, 'SeedVR2PostProcessing').inputs.original_resized_images, ['5', 0]);
  assert.deepEqual(node(result, 'CreateVideo').inputs.fps, ['2', 2]);
  assert.equal(node(result, 'CreateVideo').inputs.audio, undefined);
  assert.deepEqual(node(result, 'VideoTrim').inputs, { video: ['12', 0], trim: {}, strict_duration: false });
  assert.equal(result.graph.extra.awiw_composer.sourceWindow.frameCount, 5);
  assert.ok(result.graph.nodes.every(entry => !['ImageFromBatch', 'ImageUpscaleWithModel', 'Anythingwhatiwant_UpscaleStudio', 'SaveVideo'].includes(entry.type)));
});

test('portrait dimensions, nine-frame windows and fractional frame rates remain exact', () => {
  const fps = 30000 / 1001;
  const result = compile({ width: 1024, height: 1536 }, schemas(), source({ width: 512, height: 768, frameCount: 9, fps }));
  assert.equal(result.settings.width, 1024);
  assert.equal(result.settings.height, 1536);
  assert.equal(result.graph.extra.awiw_composer.sourceWindow.fps, fps);
  assert.deepEqual(node(result, 'CreateVideo').inputs.fps, ['2', 2]);
});

test('catalog refuses changed native modules, socket contracts, required controls and writer behavior', () => {
  const types = ['LoadVideo', 'GetVideoComponents', 'UNETLoader', 'VAELoader', 'ImageScale', 'SeedVR2Preprocess',
    'VAEEncodeTiled', 'SeedVR2Conditioning', 'KSampler', 'VAEDecodeTiled', 'SeedVR2PostProcessing', 'CreateVideo', 'VideoTrim'];
  for (const type of types) {
    const input = schemas(); delete input[type];
    assert.ok(inspectVideoUpscaleCatalog({ schemas: input }).missingNodes.includes(type));
    assert.throws(() => compile({}, input), error => error.code === 'video_upscale_setup_required');
  }
  for (const mutate of [
    input => { input.SeedVR2Preprocess.python_module = 'custom_nodes.other'; },
    input => { input.GetVideoComponents.output[2] = 'INT'; },
    input => { input.VAEEncodeTiled.input.required.pixels = ['VIDEO']; },
    input => { input.SeedVR2Conditioning.input.required.vae_conditioning = ['IMAGE']; },
    input => { input.KSampler.input.required.extra_required = ['STRING']; },
    input => { input.VideoTrim.output_node = false; },
    input => { input.VideoTrim.input.required.trim[0] = 'STRING'; },
    input => { input.VideoTrim.input.required.trim[1].features = ['crop']; },
    input => { input.ImageScale.input.required.upscale_method[0] = ['nearest-exact']; },
    input => { input.KSampler.input.required.steps[1].min = 2; },
    input => { input.VAEEncodeTiled.input.required.tile_size[1].max = 512; },
    input => { input.SeedVR2PostProcessing.input.required.color_correction_method[1].options = ['none']; },
    input => { input.SeedVR2PostProcessing.output_is_list = [true]; },
  ]) {
    const input = schemas(); mutate(input);
    assert.equal(inspectVideoUpscaleCatalog({ schemas: input }).ready, false);
  }
});

test('missing or unrelated models and ambiguous VAE aliases do not become runnable defaults', () => {
  for (const names of [['unrelated-model.safetensors'], ['SeedVR2\\renamed_model.safetensors'], ['../seedvr2_7b_fp8_e4m3fn.safetensors']]) {
    const input = schemas(); input.UNETLoader.input.required.unet_name[0] = names;
    const catalog = inspectVideoUpscaleCatalog({ schemas: input });
    assert.equal(catalog.ready, false); assert.equal(catalog.defaults.model, '');
  }
  const noVae = schemas(); noVae.VAELoader.input.required.vae_name[0] = ['ema_vae_fp16.safetensors'];
  assert.equal(inspectVideoUpscaleCatalog({ schemas: noVae }).ready, false);
  const wrongDtype = schemas(); wrongDtype.UNETLoader.input.required.weight_dtype[0] = ['default'];
  assert.equal(inspectVideoUpscaleCatalog({ schemas: wrongDtype }).ready, false);
  assert.throws(() => compile({ model: 'unrelated-model.safetensors' }), error => error.code === 'invalid_video_upscale_models');
  assert.throws(() => compile({ vae: 'ema_vae_fp16.safetensors' }), error => error.code === 'invalid_video_upscale_models');
});

test('size, seed, source path, window and injected workflow controls fail before submission', () => {
  for (const settings of [{ engine: 'esrgan' }, { scale: 3 }, { scale: 4 }, { scale: '2' }, { seed: -1 }, { seed: 0x100000000 },
    { seed: .5 }, { width: 769 }, { height: 0 }, { width: 2050 }, { width: 2048, height: 1536 },
    { width: Infinity }, { workflow: {} }, { steps: 20 }, { temporal_size: 90 }]) {
    assert.throws(() => compile(settings), error => error.code === 'invalid_video_upscale_settings');
  }
  for (const sourceVideo of [source({ filename: '../user.mp4' }), source({ filename: 'C:/user.mp4' }),
    source({ filename: 'awiw_video_upscale_inputs/../user.mp4' }), source({ filename: 'awiw_video_upscale_inputs/user.mp4 [input]' }),
    source({ filename: 'awiw_video_upscale_inputs/user.mp4\0' }), source({ filename: { toString: () => 'awiw_video_upscale_inputs/user.mp4' } }), source({ frameCount: 10 }), source({ frameCount: 0 }),
    source({ frameCount: 1.5 }), source({ fps: 0 }), source({ fps: 61 }), source({ fps: NaN }), source({ width: 4097 })]) {
    assert.throws(() => compile({}, schemas(), sourceVideo), error => error.code === 'invalid_video_upscale_source');
  }
  assert.throws(() => compile({}, schemas(), source({ width: 1024, height: 768 })), error => error.code === 'invalid_video_upscale_settings');
  assert.throws(() => compile(null), error => error.code === 'invalid_video_upscale_settings');
});

test('native numeric limits still apply when output fits the AWIW envelope', () => {
  const input = schemas(); input.ImageScale.input.required.width[1].max = 512;
  assert.throws(() => compile({}, input), error => error.code === 'incompatible_music_node');
  const seedInput = schemas(); seedInput.KSampler.input.required.seed[1].max = 100;
  assert.throws(() => compile({ seed: 101 }, seedInput), error => error.code === 'incompatible_music_node');
  assert.equal(VIDEO_UPSCALE_LIMITS.maxSeed, 0xffffffff);
});

test('temporary terminal needs no persistent output folder and serializes the native edit object', () => {
  const result = compile(), terminal = result.graph.nodes.find(entry => String(entry.id) === result.outputNodeId);
  assert.equal(terminal.type, 'VideoTrim');
  assert.equal(node(result, 'VideoTrim').inputs.filename_prefix, undefined);
  assert.deepEqual(terminal.widgets_values_named.trim, {});
  assert.equal(terminal.widgets_values_named.strict_duration, false);
  assert.equal(inspectVideoUpscaleCatalog({ schemas: schemas() }).limits.maxSide, 2048);
});
