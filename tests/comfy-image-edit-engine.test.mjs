import assert from 'node:assert/strict';
import test from 'node:test';
import { inspectUnionInpaint, inspectStructureGuide, inspectStructureGuideModes, inspectDepthGuide, inspectPoseGuide, inspectAuxGuide, UNION_GUIDE_MODES, normalizeStructureGuide, unionSamplingSchedule } from '../backend/comfy-image-edit-engine.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';

const near = (actual, expected, tolerance = 1e-12) => assert.ok(Math.abs(actual - expected) <= tolerance,
  `${actual} differs from ${expected}`);
const native = options => imageEditFixture({ nativeInpaint: true, ...options }).schemas;

test('40-step 1024 schedule matches the published dynamic shift and terminal stretch', () => {
  const schedule = unionSamplingSchedule({ width: 1024, height: 1024, steps: 40 });
  near(schedule.mu, 0.6935483870967742);
  assert.equal(schedule.terminal, 0.02);
  assert.equal(schedule.sigmas.length, 41);
  assert.equal(schedule.sigmas[0], 1);
  near(schedule.sigmas[1], 0.9869636894187671);
  near(schedule.sigmas[20], 0.6566663244001787);
  assert.equal(schedule.sigmas[39], 0.02);
  assert.equal(schedule.sigmas[40], 0);
  // Plain Comfy's fixed shift ends near .0488, not the published .02.
  assert.ok(Math.abs(schedule.sigmas[39] - 0.04879910754058335) > 0.02);
});

test('mu follows actual spatial tokens rather than a fixed square-image shift', () => {
  near(unionSamplingSchedule({ width: 512, height: 512, steps: 40 }).mu, 0.5387096774193548);
  near(unionSamplingSchedule({ width: 2048, height: 1024, steps: 40 }).mu, 0.9);
  const landscape = unionSamplingSchedule({ width: 1536, height: 768, steps: 40 });
  const portrait = unionSamplingSchedule({ width: 768, height: 1536, steps: 40 });
  near(landscape.mu, 0.7193548387096774);
  assert.deepEqual(portrait, landscape, 'portrait and landscape with identical area have the same schedule');
});

test('valid bounded canvases and step counts produce finite strictly descending sigmas', () => {
  for (const [width, height] of [[128, 128], [512, 768], [4096, 128], [4096, 4096]]) {
    for (const steps of [2, 20, 40, 100]) {
      const { sigmas, terminal } = unionSamplingSchedule({ width, height, steps });
      assert.equal(sigmas.length, steps + 1);
      assert.equal(sigmas.at(-2), terminal);
      assert.equal(sigmas.at(-1), 0);
      assert.ok(sigmas.every(value => Number.isFinite(value) && value >= 0 && value <= 1));
      assert.ok(sigmas.slice(1).every((value, index) => value < sigmas[index]));
    }
  }
});

test('one-step sampling bypasses undefined terminal stretch without NaN', () => {
  const result = unionSamplingSchedule({ width: 1024, height: 1024, steps: 1 });
  assert.deepEqual(result.sigmas, [1, 0]);
  assert.equal(result.terminal, 0.02, 'terminal reports the configured rule; the documented one-step exception bypasses it');
  near(result.mu, 0.6935483870967742);
});

test('sampling schedule rejects unsupported dimensions before allocating a schedule', () => {
  for (const value of [undefined, null, '1024', NaN, Infinity, -128, 0, 127, 144, 1024.5, 4097, 4128]) {
    for (const axis of ['width', 'height']) {
      assert.throws(() => unionSamplingSchedule({ width: 1024, height: 1024, steps: 40, [axis]: value }),
        { code: 'invalid_sampling_size', statusCode: 400 });
    }
  }
  assert.throws(() => unionSamplingSchedule(), { code: 'invalid_sampling_size' });
});

test('sampling schedule rejects invalid step counts rather than truncating or coercing them', () => {
  for (const steps of [undefined, null, '40', NaN, Infinity, -1, 0, 1.5, 101, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => unionSamplingSchedule({ width: 1024, height: 1024, steps }),
      { code: 'invalid_generation', statusCode: 400 });
  }
});

for (const legacyCombos of [false, true]) test(`exact-schedule native capability accepts ${legacyCombos ? 'legacy' : 'V3'} sampler combos`, () => {
  const schemas = native({ legacyCombos }), before = structuredClone(schemas);
  assert.deepEqual(inspectUnionInpaint(schemas), { available: true,
    model: 'Qwen/Qwen-Image-2.1-Fun-Controlnet-Union.safetensors', reasonCode: '', reason: '' });
  assert.deepEqual(schemas, before, 'capability inspection does not modify the live schema');
});

for (const node of ['ManualSigmas', 'KSamplerSelect', 'SamplerCustom']) {
  test(`Union is unavailable when exact-schedule node ${node} is missing`, () => {
    const schemas = native(); delete schemas[node];
    const capability = inspectUnionInpaint(schemas);
    assert.equal(capability.available, false);
    assert.equal(capability.reasonCode, 'incompatible_node');
  });
  test(`Union rejects an unknown mandatory connected socket on ${node}`, () => {
    const schemas = native(); schemas[node].input.required.unknown_context = ['CONDITIONING'];
    assert.equal(inspectUnionInpaint(schemas).reasonCode, 'incompatible_node');
  });
}

test('Union checks every custom sampler input type and the first latent output', () => {
  for (const input of ['model', 'add_noise', 'noise_seed', 'cfg', 'positive', 'negative', 'sampler', 'sigmas', 'latent_image']) {
    const schemas = native(); schemas.SamplerCustom.input.required[input] = ['STRING'];
    assert.equal(inspectUnionInpaint(schemas).reasonCode, 'incompatible_node', input);
  }
  for (const node of ['ManualSigmas', 'KSamplerSelect', 'SamplerCustom']) {
    const schemas = native(); schemas[node].output[0] = 'IMAGE';
    assert.equal(inspectUnionInpaint(schemas).reasonCode, 'incompatible_node', node);
  }
});

test('Union requires Euler in the native sampler menu rather than silently taking a different sampler', () => {
  const schemas = native(); schemas.KSamplerSelect.input.required.sampler_name = ['COMBO', { options: ['heun'] }];
  const capability = inspectUnionInpaint(schemas);
  assert.equal(capability.available, false);
  assert.equal(capability.reasonCode, 'incompatible_node');
  assert.match(capability.reason, /Euler/);
});

test('unused optional connected sockets do not make the native sampler incompatible', () => {
  const schemas = native(); schemas.SamplerCustom.input.optional.future_optional_context = ['CONDITIONING'];
  assert.equal(inspectUnionInpaint(schemas).available, true);
});

test('Canny readiness is independent of Qwen base, Union patch and segmentation weights', () => {
  const schemas = imageEditFixture().schemas;
  delete schemas.UNETLoader; delete schemas.CLIPLoader; delete schemas.VAELoader; delete schemas.SAM3_Detect;
  schemas.PreviewImage.output = [];
  const before = structuredClone(schemas), guide = inspectStructureGuide(schemas);
  assert.equal(guide.available, true);
  assert.equal(guide.mode, 'canny');
  assert.deepEqual(guide.thresholdDefaults, { lowThreshold: 0.1, highThreshold: 0.2 });
  assert.deepEqual(guide.thresholdLimits.lowThreshold, { min: 0.01, max: 0.99, step: 0.01 });
  assert.deepEqual(schemas, before);
  assert.equal(inspectUnionInpaint(schemas).available, false);
});

test('Canny readiness rejects missing or incompatible detection and output contracts without altering editing availability', () => {
  const missing = native({ canny: false });
  assert.equal(inspectStructureGuide(missing).reasonCode, 'missing_node');
  assert.equal(inspectUnionInpaint(missing).available, true);
  for (const alter of [
    schemas => { schemas.Canny.output[0] = 'MASK'; },
    schemas => { schemas.Canny.input.required.image = ['MASK']; },
    schemas => { schemas.Canny.input.required.low_threshold = ['INT']; },
    schemas => { schemas.Canny.input.required.high_threshold = ['STRING']; },
    schemas => { schemas.Canny.input.required.unknown_context = ['CONDITIONING']; },
    schemas => { schemas.PreviewImage.input.required.images = ['MASK']; },
  ]) {
    const schemas = native(); alter(schemas);
    assert.equal(inspectStructureGuide(schemas).reasonCode, 'incompatible_node');
    assert.equal(inspectUnionInpaint(schemas).available, true);
  }
});

test('structure guide normalization preserves ordered primitive thresholds and rejects coercion, unknown modes and disabled-looking malformed values', () => {
  assert.equal(normalizeStructureGuide(null), null);
  assert.equal(normalizeStructureGuide(undefined), null);
  assert.deepEqual(normalizeStructureGuide({ mode: 'canny' }), { mode: 'canny', lowThreshold: 0.1, highThreshold: 0.2 });
  assert.deepEqual(normalizeStructureGuide({ mode: 'canny', lowThreshold: 0, highThreshold: 1 }), { mode: 'canny', lowThreshold: 0, highThreshold: 1 });
  for (const value of [false, '', [], {}, { mode: 'unsupported' }, { mode: 'canny', lowThreshold: 0.2, highThreshold: 0.2 },
    { mode: 'canny', lowThreshold: 0.3, highThreshold: 0.2 }, ...['0.1', null, false, NaN, Infinity, -0.01, 1.01].map(lowThreshold => ({ mode: 'canny', lowThreshold }))]) {
    assert.throws(() => normalizeStructureGuide(value), { code: 'invalid_structure_guide', statusCode: 400 });
  }
});

test('all eight documented Union maps normalize without pretending Canny can extract other maps', () => {
  for (const mode of UNION_GUIDE_MODES.filter(mode => mode !== 'canny')) assert.deepEqual(normalizeStructureGuide({ mode }), { mode });
  const { modes } = inspectStructureGuideModes(native({ depthGuide: true, poseGuide: true }));
  assert.deepEqual(modes.map(item => item.mode), UNION_GUIDE_MODES);
  assert.deepEqual(modes.filter(item => item.available).map(item => item.mode), ['canny', 'depth', 'grayscale']);
  assert.ok(modes.every(item => item.importAvailable));
  for (const ready of modes.filter(item => item.available)) { assert.equal(ready.reason, ''); assert.equal(ready.reasonCode, ''); }
  assert.equal(modes.find(item => item.mode === 'pose').reasonCode, 'missing_node');
  assert.match(modes.find(item => item.mode === 'pose').modelSource, /yzd-v\/DWPose/);
  for (const mode of ['pose', 'hed', 'lineart', 'mlsd', 'scribble']) {
    assert.match(modes.find(item => item.mode === mode).extractor, /^aux-/);
    assert.equal(modes.find(item => item.mode === mode).modelProvisioning, 'extractor-managed');
  }
});

test('pure Union guidance requires image while masked inpainting requires its separate sockets', () => {
  const schemas = native(); delete schemas.ZImageFunControlnet.input.optional.image;
  assert.equal(inspectUnionInpaint(schemas).available, true);
  assert.equal(inspectUnionInpaint(schemas, { guided: true }).available, false);
  const pure = native(); delete pure.ZImageFunControlnet.input.optional.mask; delete pure.ZImageFunControlnet.input.optional.inpaint_image;
  assert.equal(inspectUnionInpaint(pure).available, false);
  assert.equal(inspectUnionInpaint(pure, { guided: true }).available, true);
});

for (const legacyCombos of [false, true]) test(`Lotus needs its exact weights while Pose requires the documented DWPose adapter (${legacyCombos ? 'legacy' : 'V3'})`, () => {
  const schemas = native({ legacyCombos, depthGuide: true, poseGuide: true });
  const before = structuredClone(schemas);
  assert.equal(inspectDepthGuide(schemas).available, true);
  assert.equal(inspectPoseGuide(schemas).available, false);
  assert.equal(inspectPoseGuide(schemas).reasonCode, 'missing_node');
  assert.deepEqual(schemas, before);
  const oldPose = native({ legacyCombos, poseGuide: true, poseModel: true });
  assert.equal(inspectPoseGuide(oldPose).available, false, 'installed SDPose weights never silently substitute for the documented DWPose map');
  const readyPose = native({ legacyCombos, dwposeGuide: true });
  assert.equal(inspectPoseGuide(readyPose).available, true);
  assert.equal(inspectPoseGuide(readyPose).nodeType, 'DWPreprocessor');
  delete readyPose.DWPreprocessor.input.optional.scale_stick_for_xinsr_cn;
  assert.equal(inspectPoseGuide(readyPose).available, false, 'the map drawing contract cannot omit its model-specific stick scaling');
});

test('depth refuses a different Lotus family, missing VAE and unknown connected inputs', () => {
  const schemas = native({ depthGuide: true });
  schemas.UNETLoader.input.required.unet_name = ['COMBO', { options: ['Lotus/lotus-depth-g-v2-1-disparity-fp16.safetensors'] }];
  assert.equal(inspectDepthGuide(schemas).reasonCode, 'missing_model');
  const noVae = native({ depthGuide: true }); noVae.VAELoader.input.required.vae_name = ['COMBO', { options: ['qwen-vae.safetensors'] }];
  assert.equal(inspectDepthGuide(noVae).reasonCode, 'missing_model');
  const changed = native({ depthGuide: true }); changed.BasicGuider.input.required.future_required = ['CONDITIONING'];
  assert.equal(inspectDepthGuide(changed).reasonCode, 'missing_node');
});

const auxiliaryModes = [
  ['pose', 'DWPreprocessor', ['yolox_l.onnx', 'dw-ll_ucoco_384.onnx']],
  ['hed', 'HEDPreprocessor', ['ControlNetHED.pth']],
  ['lineart', 'LineArtPreprocessor', ['sk_model.pth', 'sk_model2.pth']],
  ['mlsd', 'M-LSDPreprocessor', ['mlsd_large_512_fp32.pth']],
  ['scribble', 'FakeScribblePreprocessor', ['ControlNetHED.pth']],
];
for (const legacyCombos of [false, true]) test(`all five auxiliary adapters expose exact map contracts and managed weight provenance (${legacyCombos ? 'legacy' : 'V3'})`, () => {
  const schemas = native({ dwposeGuide: true, auxGuides: true, depthGuide: true, legacyCombos }), before = structuredClone(schemas);
  const modes = inspectStructureGuideModes(schemas).modes;
  assert.ok(modes.every(item => item.available && item.importAvailable));
  for (const [mode, nodeType, requiredModels] of auxiliaryModes) {
    const adapter = inspectAuxGuide(schemas, mode), catalog = modes.find(item => item.mode === mode);
    assert.equal(adapter.available, true); assert.equal(adapter.reasonCode, ''); assert.equal(adapter.reason, '');
    assert.equal(adapter.nodeType, nodeType); assert.deepEqual(adapter.requiredModels, requiredModels);
    assert.deepEqual(catalog.requiredModels, requiredModels); assert.equal(catalog.nodeType, nodeType);
    assert.equal(catalog.modelProvisioning, 'extractor-managed', 'a registered adapter does not claim its cached weights are installed');
    assert.equal(catalog.modelSource, mode === 'pose' ? 'https://huggingface.co/yzd-v/DWPose' : 'https://huggingface.co/lllyasviel/Annotators');
    assert.equal(catalog.setupSource, 'https://github.com/Fannovel16/comfyui_controlnet_aux');
  }
  assert.deepEqual(schemas, before);
});

for (const [mode, nodeType] of auxiliaryModes) test(`${mode} refuses missing/wrong inputs, outputs and new mandatory connected sockets`, () => {
  for (const mutate of [
    schemas => { delete schemas[nodeType]; },
    schemas => { schemas[nodeType].input.required.image = ['MASK']; },
    schemas => { schemas[nodeType].output[0] = 'POSE_KEYPOINT'; },
    schemas => { schemas[nodeType].input.optional.resolution = ['FLOAT', { min: 64, max: 16384 }]; },
    schemas => { schemas[nodeType].input.optional.resolution[1].min = 1024; },
    schemas => { schemas[nodeType].input.required.unknown_context = ['CONDITIONING']; },
    schemas => { schemas.ImageScale.output[0] = 'LATENT'; },
    schemas => { schemas.ImageScale.input.required.unknown_context = ['CONDITIONING']; },
    schemas => { schemas.ImageScale.input.required.crop = [['center']]; },
    schemas => { schemas.ImageScale.input.required.upscale_method = [['bilinear']]; },
    schemas => { delete schemas.PreviewImage; },
  ]) {
    const schemas = native({ dwposeGuide: true, auxGuides: true }); mutate(schemas);
    assert.equal(inspectAuxGuide(schemas, mode).available, false);
  }
  const optional = native({ dwposeGuide: true, auxGuides: true });
  optional[nodeType].input.optional.future_context = ['CONDITIONING'];
  assert.equal(inspectAuxGuide(optional, mode).available, true, 'unused optional connections do not disable a callable extractor');
});

test('DWPose selects the audited ONNX pair rather than a different detector or estimator from the menu', () => {
  for (const field of ['bbox_detector', 'pose_estimator']) {
    const schemas = native({ dwposeGuide: true });
    schemas.DWPreprocessor.input.optional[field] = [['unrelated.onnx', 'different.torchscript.pt']];
    assert.equal(inspectPoseGuide(schemas).reasonCode, 'incompatible_node');
  }
  const schemas = native({ dwposeGuide: true });
  for (const [field, expected] of Object.entries({ detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable', scale_stick_for_xinsr_cn: 'disable' })) {
    const changed = structuredClone(schemas);
    changed.DWPreprocessor.input.optional[field] = [[expected === 'enable' ? 'disable' : 'enable']];
    assert.equal(inspectPoseGuide(changed).available, false);
  }
});

test('edge adapters refuse incompatible setting menus and MLSD threshold limits', () => {
  for (const [mode, nodeType, field, value] of [['hed', 'HEDPreprocessor', 'safe', 'disable'],
    ['lineart', 'LineArtPreprocessor', 'coarse', 'enable'], ['scribble', 'FakeScribblePreprocessor', 'safe', 'disable']]) {
    const schemas = native({ auxGuides: true }); schemas[nodeType].input.optional[field] = [[value]];
    assert.equal(inspectAuxGuide(schemas, mode).available, false);
  }
  for (const field of ['score_threshold', 'dist_threshold']) {
    const schemas = native({ auxGuides: true }); schemas['M-LSDPreprocessor'].input.optional[field][1].min = .2;
    assert.equal(inspectAuxGuide(schemas, 'mlsd').available, false);
  }
  const basicScribble = native(); basicScribble.ScribblePreprocessor = { input: { required: { image: ['IMAGE'] } }, output: ['IMAGE'] };
  assert.equal(inspectAuxGuide(basicScribble, 'scribble').reasonCode, 'missing_node', 'the photo-to-scribble adapter cannot be substituted with a binary input threshold');
  assert.equal(inspectAuxGuide({}, 'grayscale'), null, 'CPU luminance is outside auxiliary learned extractors');
});
