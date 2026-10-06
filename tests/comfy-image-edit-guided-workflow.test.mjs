import test from 'node:test';
import assert from 'node:assert/strict';
import { compileGuidedGenerationWorkflow, compileStructureGuideWorkflow, inspectEditCapabilities } from '../backend/comfy-image-edit-workflow.mjs';
import { UNION_GUIDE_MODES } from '../backend/comfy-image-edit-engine.mjs';
import { imageEditFixture } from './helpers/comfy-image-edit-fixture.mjs';
import { validatePrompt } from '../backend/comfy-workflows.mjs';

const entry = (result, type) => Object.entries(result.prompt).find(([, node]) => node.class_type === type);
const inputs = (result, type) => entry(result, type)[1].inputs;
const source = (result, link) => result.prompt[link[0]];
const args = (options = {}) => ({ ...imageEditFixture({ nativeInpaint: true, ...options }), guideFile: 'awiw_edits/prepared-map.png',
  structureGuide: { mode: 'pose' }, width: 641, height: 385, replacementPrompt: 'A copper robot waving beside a blue lake, in watercolor.',
  controlStrength: .7, seed: 1729, steps: 40, filenamePrefix: 'AWIW/Edits/Guided-fixture' });

function linksMatch(result) {
  validatePrompt(result.prompt);
  for (const node of result.graph.nodes) for (const [key, value] of Object.entries(result.prompt[node.id].inputs)) {
    if (!Array.isArray(value)) continue;
    const slot = node.inputs.findIndex(input => input.name === key), link = result.graph.links.find(link => link[0] === node.inputs[slot].link);
    assert.deepEqual(link.slice(1, 5), [Number(value[0]), value[1], node.id, slot]);
  }
  assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
}

for (const legacyCombos of [false, true]) for (const mode of UNION_GUIDE_MODES) {
  test(`independent ${mode} guidance uses the pure Union image path (${legacyCombos ? 'legacy' : 'V3'})`, () => {
    const input = { ...args({ legacyCombos, canny: false }), structureGuide: { mode } }, before = structuredClone(input);
    const result = compileGuidedGenerationWorkflow(input), patch = inputs(result, 'ZImageFunControlnet'), encoded = inputs(result, 'TextEncodeQwenImage21');
    assert.deepEqual(input, before);
    linksMatch(result);
    assert.equal(result.recipeId, 'qwen-image-2.1-union-guided');
    assert.equal(result.graph.extra.awiw_composer.kind, 'image-guided-generation');
    assert.equal(result.settings.generationMode, 'guided');
    assert.equal(result.settings.structureGuide.mode, mode);
    assert.equal(source(result, patch.image).inputs.image, input.guideFile);
    assert.equal(patch.inpaint_image, undefined); assert.equal(patch.mask, undefined);
    assert.equal(patch.strength, input.controlStrength); assert.equal(patch.start_percent, 0); assert.equal(patch.end_percent, 1);
    assert.equal(encoded.prompt, input.replacementPrompt, 'the entire new-image description is not rewritten as a local edit');
    assert.equal(encoded.vae, undefined);
    assert.equal(Object.keys(encoded).some(key => key.startsWith('images')), false);
    for (const forbidden of ['LoadImageMask', 'MaskToImage', 'ImageCompositeMasked', 'JoinImageWithAlpha', 'KSampler']) {
      assert.equal(Object.values(result.prompt).some(node => node.class_type === forbidden), false, forbidden);
    }
    assert.equal(Object.values(result.prompt).filter(node => node.class_type === 'LoadImage').length, 1, 'only the guide is loaded');
    const sampler = inputs(result, 'SamplerCustom');
    assert.equal(sampler.cfg, 1); assert.equal(sampler.add_noise, true); assert.equal(sampler.noise_seed, input.seed);
    assert.equal(source(result, sampler.model).class_type, 'ZImageFunControlnet');
    assert.equal(inputs(result, 'KSamplerSelect').sampler_name, 'euler');
    const sigmas = inputs(result, 'ManualSigmas').sigmas.split(',').map(Number);
    assert.equal(sigmas.length, input.steps + 1); assert.equal(sigmas[0], 1); assert.equal(sigmas.at(-2), .02); assert.equal(sigmas.at(-1), 0);
    const resize = inputs(result, 'ImageScale');
    assert.deepEqual([resize.width, resize.height, resize.crop], [input.width, input.height, 'disabled']);
    assert.equal(source(result, inputs(result, 'SaveImage').images).class_type, 'ImageScale');
  });
}

test('guided readiness does not require segmentation or masked-compositing nodes', () => {
  const input = args();
  for (const type of ['SAM3_Detect', 'LoadImageMask', 'MaskToImage', 'ImageCompositeMasked', 'JoinImageWithAlpha']) delete input.schemas[type];
  const capability = inspectEditCapabilities(input);
  assert.equal(capability.editing.available, false);
  assert.equal(capability.editing.nativeGuidedGeneration.available, true);
  assert.doesNotThrow(() => compileGuidedGenerationWorkflow(input));
  delete input.schemas.ZImageFunControlnet.input.optional.image;
  assert.throws(() => compileGuidedGenerationWorkflow(input), { statusCode: 409, code: 'native_guided_unavailable' });
});

test('independent guidance validates full description, sizing, safe files and strength before compiling', () => {
  const input = args();
  for (const patch of [{ replacementPrompt: '' }, { replacementPrompt: 'x'.repeat(8001) }, { structureGuide: null },
    { width: 0 }, { height: '385' }, { seed: -1 }, { steps: 0 }, { controlStrength: 0 }, { controlStrength: -1 },
    { controlStrength: '1' }, { guideFile: '../outside.png' }, { filenamePrefix: 'C:/outside' }]) {
    assert.throws(() => compileGuidedGenerationWorkflow({ ...input, ...patch }), { statusCode: 400 });
  }
  assert.throws(() => compileGuidedGenerationWorkflow({ ...input, controlStrength: 11 }), { code: 'incompatible_node' });
});

for (const legacyCombos of [false, true]) test(`Lotus depth extracts actual spatial depth with its audited native pipeline (${legacyCombos ? 'legacy' : 'V3'})`, () => {
  const { schemas } = imageEditFixture({ nativeInpaint: true, depthGuide: true, legacyCombos });
  const result = compileStructureGuideWorkflow({ schemas, sourceFile: 'awiw_edits/source.png', mode: 'depth', width: 1925, height: 1081 });
  linksMatch(result);
  assert.equal(result.recipeId, 'depth-structure-guide');
  assert.equal(result.settings.extractorModel, 'Lotus/lotus-depth-d-v1-1.safetensors');
  assert.equal(inputs(result, 'VAELoader').vae_name, 'vae-ft-mse-840000-ema-pruned.safetensors');
  assert.equal(source(result, inputs(result, 'BasicGuider').conditioning).class_type, 'LotusConditioning');
  assert.equal(inputs(result, 'BasicScheduler').steps, 1);
  assert.equal(inputs(result, 'BasicScheduler').scheduler, 'normal');
  assert.equal(inputs(result, 'BasicScheduler').denoise, 1);
  assert.equal(inputs(result, 'SetFirstSigma').sigma, 999);
  const sampler = inputs(result, 'SamplerCustomAdvanced');
  assert.equal(source(result, sampler.noise).class_type, 'DisableNoise');
  assert.equal(source(result, sampler.latent_image).class_type, 'VAEEncode');
  assert.deepEqual(inputs(result, 'VAEDecode').samples, [entry(result, 'SamplerCustomAdvanced')[0], 0]);
  assert.equal(source(result, inputs(result, 'ImageInvert').image).class_type, 'VAEDecode');
  const scales = Object.values(result.prompt).filter(node => node.class_type === 'ImageScale').map(node => node.inputs);
  assert.ok(scales[0].width <= 1024 && scales[0].height <= 1024 && scales[0].width % 8 === 0 && scales[0].height % 8 === 0);
  assert.deepEqual([scales[1].width, scales[1].height], [1925, 1081]);
  assert.equal(source(result, inputs(result, 'PreviewImage').images).class_type, 'ImageScale');
  assert.equal(Object.values(result.prompt).some(node => node.class_type === 'CLIPLoader'), false);
});

test('Pose extraction does not fall back to a different native skeleton implementation', () => {
  const old = imageEditFixture({ nativeInpaint: true, poseGuide: true, poseModel: true });
  assert.throws(() => compileStructureGuideWorkflow({ ...old, sourceFile: 'awiw_edits/source.png', mode: 'pose', width: 641, height: 385 }),
    { code: 'structure_guide_unavailable', statusCode: 409 });
});

const auxiliaryAdapters = [
  ['pose', 'DWPreprocessor', 'aux-dwpose', { detect_hand: 'enable', detect_body: 'enable', detect_face: 'enable',
    bbox_detector: 'yolox_l.onnx', pose_estimator: 'dw-ll_ucoco_384.onnx', scale_stick_for_xinsr_cn: 'disable' }],
  ['hed', 'HEDPreprocessor', 'aux-hed', { safe: 'enable' }],
  ['lineart', 'LineArtPreprocessor', 'aux-lineart', { coarse: 'disable' }],
  ['mlsd', 'M-LSDPreprocessor', 'aux-mlsd', { score_threshold: .1, dist_threshold: .1 }],
  ['scribble', 'FakeScribblePreprocessor', 'aux-scribble-hed', { safe: 'enable' }],
];
for (const legacyCombos of [false, true]) for (const [mode, nodeType, extractor, parameters] of auxiliaryAdapters) {
  test(`${mode} compiles its actual auxiliary adapter and restores the source canvas (${legacyCombos ? 'legacy' : 'V3'})`, () => {
    const inventory = imageEditFixture({ nativeInpaint: true, dwposeGuide: true, auxGuides: true, legacyCombos });
    const before = structuredClone(inventory), result = compileStructureGuideWorkflow({ ...inventory, mode,
      sourceFile: 'awiw_edits/source.png', width: 641, height: 385 });
    linksMatch(result);
    assert.deepEqual(inventory, before);
    assert.equal(result.recipeId, `${mode}-structure-guide`);
    assert.equal(result.settings.extractor, extractor);
    assert.equal(result.settings.extractorNode, nodeType);
    assert.deepEqual(result.settings.extractorParameters, { resolution: 512, ...parameters });
    assert.deepEqual(inputs(result, nodeType), { image: [entry(result, 'LoadImage')[0], 0], resolution: 512, ...parameters });
    const scale = inputs(result, 'ImageScale');
    assert.deepEqual([scale.width, scale.height, scale.crop], [641, 385, 'disabled']);
    assert.equal(scale.upscale_method, ['pose', 'scribble'].includes(mode) ? 'nearest-exact' : 'lanczos');
    assert.deepEqual(scale.image, [entry(result, nodeType)[0], 0], 'the IMAGE output is used rather than DWPose keypoint data');
    assert.equal(source(result, inputs(result, 'PreviewImage').images).class_type, 'ImageScale');
    assert.equal(Object.keys(result.prompt).length, 4);
    assert.equal(Object.values(result.prompt).some(node => ['Canny', 'UNETLoader', 'CheckpointLoaderSimple', 'SDPoseKeypointExtractor', 'SDPoseDrawKeypoints', 'KSampler'].includes(node.class_type)), false);
  });
}

test('all auxiliary extractors require valid original dimensions before compilation', () => {
  const inventory = imageEditFixture({ dwposeGuide: true, auxGuides: true });
  for (const [mode] of auxiliaryAdapters) for (const dimensions of [{}, { width: 0, height: 385 }, { width: 641, height: '385' },
    { width: 16385, height: 385 }, { width: 641.5, height: 385 }]) {
    assert.throws(() => compileStructureGuideWorkflow({ ...inventory, sourceFile: 'edits/source.png', mode, ...dimensions }), { code: 'invalid_guide_dimensions' });
  }
});
