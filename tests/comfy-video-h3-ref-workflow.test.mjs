import assert from 'node:assert/strict';
import test from 'node:test';
import { compileVideoWorkflow, inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3FixtureChoices } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings, refModelFile, refTurboFile } from './helpers/comfy-video-h3-ref-fixture.mjs';

const ofType = (result, type) => Object.entries(result.prompt).filter(([, node]) => node.class_type === type);
const recipe = schemas => inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'minimax-h3-ref2va');
const files = ['awiw_video_inputs/character.png', 'awiw_video_inputs/room.png'];
const build = (settings = {}, schemas = h3RefFixtureSchemas(), referenceImages = files) => compileVideoWorkflow({ settings: h3RefFixtureSettings(settings), schemas, referenceImages });

test('Ref2VA is a separate reference recipe with ordered input and task-specific model/default contracts', () => {
  const schemas = h3RefFixtureSchemas(), item = recipe(schemas), base = inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'minimax-h3');
  assert.equal(item.available, true); assert.deepEqual(item.modes, ['reference']); assert.equal(item.supportsReferenceImages, true);
  assert.equal(item.maxReferenceImages, 9); assert.equal(item.supportsLastFrame, false);
  assert.deepEqual(item.models.primary, [refModelFile]); assert.equal(item.defaults.models.primary, refModelFile);
  assert.equal(item.defaults.models.textEncoder, base.defaults.models.textEncoder); assert.equal(item.defaults.models.vae, base.defaults.models.vae);
  assert.equal(item.defaults.models.audioVae, base.defaults.models.audioVae); assert.equal(item.defaults.refImageSize, 'match');
  assert.deepEqual(item.defaults.referenceSourceIds, []); assert.equal(item.defaults.samplingProfileId, 'base');
  assert.equal(item.defaults.steps, 20); assert.match(item.compatibilityNote, /not first or last frames/);
  assert.equal(base.supportsReferenceImages, false); assert.equal(base.supportsLastFrame, true);
  assert.equal(base.models.primary.includes(refModelFile), false);
});

for (const count of [1, 9]) for (const generateAudio of [false, true]) test(`Ref2VA ${count} references / audio ${generateAudio} roundtrips all native autogrow sockets`, () => {
  const schemas = h3RefFixtureSchemas(), referenceImages = Array.from({ length: count }, (_, i) => `inputs/${i}.png`);
  const sourceIds = Array.from({ length: count }, (_, i) => `source-${i}`);
  const result = build({ referenceSourceIds: sourceIds, generateAudio, refImageSize: 'max' }, schemas, referenceImages);
  const [conditionId, condition] = ofType(result, 'MiniMaxH3ReferenceToVideo')[0], images = ofType(result, 'LoadImage');
  const [sampleId, sampled] = ofType(result, 'SamplerCustomAdvanced')[0];
  assert.equal(ofType(result, 'MiniMaxH3ImageToVideo').length, 0); assert.equal(images.length, count);
  assert.equal(condition.inputs.ref_image_size, 'max'); assert.equal(condition.inputs.first_frame, undefined); assert.equal(condition.inputs.audio_vae, undefined);
  assert.deepEqual(result.settings.referenceSourceIds, sourceIds); assert.equal(result.settings.mode, 'reference');
  for (const [index, [id, image]] of images.entries()) {
    assert.equal(image.inputs.image, referenceImages[index]); assert.equal(image._meta.title, `Reference <Picture ${index + 1}>`);
    assert.deepEqual(condition.inputs[`ref_images.ref_image_${index}`], [id, 0]);
  }
  assert.deepEqual(sampled.inputs.latent_image, [conditionId, 1]);
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs.conditioning, [conditionId, 0]);
  assert.deepEqual(ofType(result, 'VAEDecode')[0][1].inputs.samples, [sampleId, 0]);
  assert.equal(ofType(result, 'VAEDecodeAudio').length, generateAudio ? 1 : 0); assert.equal(ofType(result, 'MiniMaxH3SigmaShift').length, 0);
  assert.equal(ofType(result, 'BasicScheduler')[0][1].inputs.steps, 20);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  for (const [, sourceId, outputSlot, targetId, inputSlot, type] of result.graph.links) {
    const source = result.graph.nodes.find(node => node.id === sourceId), target = result.graph.nodes.find(node => node.id === targetId);
    assert.equal(source.outputs[outputSlot].type, type); assert.equal(target.inputs[inputSlot].type, type); assert.ok(source.order < target.order);
  }
});

test('Ref Turbo compiles the exact four-step LoRA and coherent shifted model into both guider and scheduler', () => {
  const schemas = h3RefFixtureSchemas(), original = h3RefFixtureSettings({ samplingProfileId: 'lightx2v-ref2va-4step', steps: 20, generateAudio: true });
  const copy = structuredClone(original), result = compileVideoWorkflow({ settings: original, schemas, referenceImages: files });
  const [loraId, lora] = ofType(result, 'LoraLoaderModelOnly')[0], [shiftId, shift] = ofType(result, 'MiniMaxH3SigmaShift')[0];
  assert.deepEqual(original, copy, 'Normalization never mutates the saved user settings');
  assert.equal(lora.inputs.lora_name, refTurboFile); assert.equal(lora.inputs.strength_model, 1);
  assert.deepEqual(shift.inputs, { model: [loraId, 0], shift_video: 12, shift_audio: 3 });
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs.model, [shiftId, 0]);
  assert.deepEqual(ofType(result, 'BasicScheduler')[0][1].inputs, { model: [shiftId, 0], scheduler: 'simple', steps: 4, denoise: 1 });
  assert.equal(result.settings.steps, 4); assert.equal(ofType(result, 'KSamplerSelect')[0][1].inputs.sampler_name, 'euler');
  assert.equal(result.settings.loras[0].strengthClip, 0); assert.equal(ofType(result, 'LoraLoader').length, 0);
  assert.equal(ofType(result, 'VAEDecodeAudio').length, 1); assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  const profile = recipe(schemas).samplingProfiles.find(profile => profile.id === 'lightx2v-ref2va-4step');
  assert.equal(profile.available, true); assert.deepEqual(profile.matchingLoras, [refTurboFile]);
});

test('Turbo supports a combined-only native loader while preserving the text encoder and scene LoRAs', () => {
  const schemas = h3RefFixtureSchemas(); delete schemas.LoraLoaderModelOnly;
  const result = build({ samplingProfileId: 'lightx2v-ref2va-4step', loras: [{ name: 'H3/scene-motion.safetensors', strengthModel: .5, strengthClip: .25 }] }, schemas);
  const [turbo, scene] = ofType(result, 'LoraLoader');
  assert.equal(turbo[1].inputs.strength_clip, 0); assert.equal(scene[1].inputs.strength_clip, .25);
  assert.deepEqual(ofType(result, 'MiniMaxH3ReferenceToVideo')[0][1].inputs.clip, [scene[0], 1]);
  assert.deepEqual(ofType(result, 'MiniMaxH3SigmaShift')[0][1].inputs.model, [scene[0], 0]);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
});

test('Turbo is unavailable without its matching installed file but the Ref base profile remains usable', () => {
  const schemas = h3RefFixtureSchemas({ turboInstalled: false }), item = recipe(schemas);
  assert.equal(item.available, true); assert.equal(item.samplingProfiles[0].available, true); assert.equal(item.samplingProfiles[1].available, false);
  assert.match(item.samplingProfiles[1].reason, /minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16/);
  assert.doesNotThrow(() => build({}, schemas));
  assert.throws(() => build({ samplingProfileId: 'lightx2v-ref2va-4step' }, schemas), error => error.code === 'video_sampling_lora_missing');
});

test('Turbo rejects acceleration files from another task, unsupported profiles and modified dedicated weights', () => {
  const wrong = 'H3/minimax_h3_fl2v_turbo_4step_v0.1_comfyui_bf16.safetensors';
  for (const samplingProfileId of ['base', 'lightx2v-ref2va-4step']) assert.throws(() => build({ samplingProfileId, loras: [{ name: wrong }] }), error => error.code === 'video_lora_incompatible');
  for (const samplingProfileId of ['fasth3', 'lightx2v-fl2va-4step', 4]) assert.throws(() => build({ samplingProfileId }), error => error.code === 'invalid_video_sampling_profile');
  assert.throws(() => build({ loras: [{ name: refTurboFile }] }), error => error.code === 'video_lora_incompatible');
  for (const row of [{ strengthModel: .8 }, { strengthClip: 1 }]) assert.throws(() => build({ samplingProfileId: 'lightx2v-ref2va-4step', loras: [{ name: refTurboFile, ...row }] }), error => error.code === 'invalid_video_sampling_lora');
  const duplicate = [{ name: refTurboFile }, { name: refTurboFile }];
  assert.throws(() => build({ samplingProfileId: 'lightx2v-ref2va-4step', loras: duplicate }), error => error.code === 'invalid_video_sampling_lora');
  const selected = build({ samplingProfileId: 'lightx2v-ref2va-4step', loras: [{ name: refTurboFile }] });
  assert.equal(selected.settings.loras.length, 1, 'Explicit selection does not add a second copy');
});

test('ordinary scene LoRAs remain usable inside folders named after H3 acceleration workflows', () => {
  const schemas = h3RefFixtureSchemas();
  const sceneName = 'H3/turbo-folder/portrait-style.safetensors';
  for (const node of ['LoraLoader', 'LoraLoaderModelOnly']) {
    h3FixtureChoices(schemas, node, 'lora_name', [...schemas[node].input.required.lora_name[0], sceneName]);
  }
  const scene = { name: sceneName, strengthModel: .7, strengthClip: .25, phase: 'both' };
  for (const samplingProfileId of ['base', 'lightx2v-ref2va-4step']) {
    const result = build({ samplingProfileId, loras: [scene] }, schemas);
    assert.deepEqual(result.settings.loras.find(row => row.name === sceneName), scene);
    assert.equal(ofType(result, 'LoraLoader').find(([, node]) => node.inputs.lora_name === sceneName)?.[1].inputs.strength_clip, .25);
  }
});

test('Ref2VA refuses empty, duplicate, excessive or foreign-mode inputs before building a graph', () => {
  assert.throws(() => build({ referenceSourceIds: [] }), error => error.code === 'video_references_required');
  for (const referenceSourceIds of ['source', ['a', 'a'], [null], [''], Array.from({ length: 10 }, (_, i) => `source-${i}`)]) assert.throws(() => build({ referenceSourceIds }), error => error.code === 'invalid_video_references');
  assert.throws(() => build({ sourceId: 'starting' }), error => error.code === 'invalid_video_source');
  assert.throws(() => build({ lastSourceId: 'ending' }), error => error.code === 'invalid_video_source');
  assert.throws(() => build({ refImageSize: 'auto' }), error => error.code === 'invalid_video_references');
  for (const recipeId of ['minimax-h3', 'ltx23', 'wan22-i2v']) assert.throws(() => normalizeVideoSettings({ recipeId, prompt: 'Motion', referenceSourceIds: ['a'] }, h3RefFixtureSchemas()), error => error.code === 'invalid_video_references');
  assert.throws(() => build({ models: { primary: 'H3/minimax_h3_fl2va_pruned_int8_convrot.safetensors' } }), error => error.code === 'video_model_missing');
});

test('Uploaded reference files must match the selected count and remain inside Comfy input', () => {
  for (const referenceImages of [undefined, [], files.slice(0, 1), [...files, 'third.png'], ['../secret.png', files[1]], ['C:/secret.png', files[1]], ['/secret.png', files[1]], ['folder/./secret.png', files[1]]]) {
    assert.throws(() => compileVideoWorkflow({ settings: h3RefFixtureSettings(), schemas: h3RefFixtureSchemas(), referenceImages }), error => error.code === 'video_references_required');
  }
});

test('Native Ref schema drift and Turbo-only node drift are reported separately', () => {
  for (const mutate of [schemas => delete schemas.MiniMaxH3ReferenceToVideo,
    schemas => { schemas.MiniMaxH3ReferenceToVideo.output[1] = 'IMAGE'; },
    schemas => { schemas.MiniMaxH3ReferenceToVideo.input.optional.ref_images[1].template.max = 8; },
    schemas => { schemas.MiniMaxH3ReferenceToVideo.input.optional.ref_images[1].template.input.required.reference[0] = 'LATENT'; },
    schemas => { schemas.MiniMaxH3ReferenceToVideo.input.required.unsupported = ['MODEL']; }]) {
    const schemas = h3RefFixtureSchemas(); mutate(schemas);
    assert.equal(recipe(schemas).available, false); assert.throws(() => build({}, schemas), error => error.code === 'video_setup_required');
    assert.equal(inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'minimax-h3').available, true);
  }
  for (const mutate of [schemas => delete schemas.MiniMaxH3SigmaShift,
    schemas => { schemas.MiniMaxH3SigmaShift.input.required.shift_audio[0] = 'INT'; },
    schemas => h3FixtureChoices(schemas, 'KSamplerSelect', 'sampler_name', ['res_multistep'])]) {
    const schemas = h3RefFixtureSchemas(); mutate(schemas);
    assert.equal(recipe(schemas).available, true); assert.doesNotThrow(() => build({}, schemas));
    assert.throws(() => build({ samplingProfileId: 'lightx2v-ref2va-4step' }, schemas), error => error.code === 'video_setup_required');
  }
});

test('Autogrow graph imports reject out-of-range reference slots rather than dropping them', () => {
  const schemas = h3RefFixtureSchemas(), result = build({}, schemas), graph = structuredClone(result.graph);
  const node = graph.nodes.find(node => node.type === 'MiniMaxH3ReferenceToVideo');
  node.inputs.find(input => input.name === 'ref_images.ref_image_0').name = 'ref_images.ref_image_9';
  assert.throws(() => normalizeWorkflow(graph, schemas), /outside the runtime autogrow template/);
});

test('Ref4 guide anchors frame zero independently of nine ordered identity references and preserves the native sampling trajectory', () => {
  const schemas = h3RefFixtureSchemas(), referenceSourceIds = Array.from({ length: 9 }, (_, index) => `ref-${index}`);
  const referenceImages = referenceSourceIds.map(id => `inputs/${id}.png`);
  const original = h3RefFixtureSettings({ referenceSourceIds, guideSourceId: 'adopted-boundary', samplingProfileId: 'lightx2v-ref2va-4step', generateAudio: true });
  const copy = structuredClone(original), result = compileVideoWorkflow({ settings: original, schemas, referenceImages, guideImage: 'inputs/boundary.png' });
  const [conditionId, condition] = ofType(result, 'MiniMaxH3ReferenceToVideo')[0], [guideId, guide] = ofType(result, 'MiniMaxH3AddGuide')[0];
  const [guideImageId, guideImage] = ofType(result, 'LoadImage').find(([, node]) => node.inputs.image === 'inputs/boundary.png');
  const [vaeId] = ofType(result, 'VAELoader').find(([, node]) => node.inputs.vae_name === result.settings.models.vae);
  assert.deepEqual(guide.inputs, { positive: [conditionId, 0], latent: [conditionId, 1], vae: [vaeId, 0], image: [guideImageId, 0], frame_idx: 0 });
  assert.equal(guideImage.inputs.image, 'inputs/boundary.png');
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs.conditioning, [guideId, 0]);
  assert.deepEqual(ofType(result, 'SamplerCustomAdvanced')[0][1].inputs.latent_image, [conditionId, 1]);
  assert.equal(Object.keys(condition.inputs).filter(key => key.startsWith('ref_images.')).length, 9);
  assert.equal(ofType(result, 'LoadImage').length, 10, 'Timeline anchor does not consume a tenth semantic-reference socket');
  assert.equal(condition.inputs.first_frame, undefined); assert.equal(ofType(result, 'MiniMaxH3ImageToVideo').length, 0);
  assert.equal(ofType(result, 'BasicScheduler')[0][1].inputs.steps, 4); assert.equal(ofType(result, 'BasicScheduler')[0][1].inputs.denoise, 1);
  assert.equal(ofType(result, 'KSamplerSelect')[0][1].inputs.sampler_name, 'euler');
  assert.equal(ofType(result, 'MiniMaxH3SigmaShift')[0][1].inputs.shift_video, 12); assert.equal(ofType(result, 'MiniMaxH3SigmaShift')[0][1].inputs.shift_audio, 3);
  assert.equal(ofType(result, 'LoraLoaderModelOnly')[0][1].inputs.lora_name, refTurboFile); assert.equal(ofType(result, 'LoraLoaderModelOnly')[0][1].inputs.strength_model, 1);
  assert.equal(result.settings.guideSourceId, 'adopted-boundary'); assert.deepEqual(original, copy);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
});

test('Guide-only schema support is optional for the Ref recipe and is validated before graph construction', () => {
  for (const mutate of [schemas => delete schemas.MiniMaxH3AddGuide,
    schemas => { schemas.MiniMaxH3AddGuide.output[0] = 'LATENT'; },
    schemas => { schemas.MiniMaxH3AddGuide.input.optional.image[0] = 'LATENT'; },
    schemas => { schemas.MiniMaxH3AddGuide.input.required.audio = ['AUDIO']; },
    schemas => { schemas.MiniMaxH3AddGuide.input.required.frame_idx[1].min = 1; }]) {
    const schemas = h3RefFixtureSchemas(); mutate(schemas);
    const item = recipe(schemas);
    assert.equal(item.available, true); assert.equal(item.supportsGuideImage, false); assert.equal(item.guideImageSupport.available, false);
    assert.deepEqual(item.guideImageSupport.missingNodes, ['MiniMaxH3AddGuide']);
    assert.doesNotThrow(() => build({}, schemas));
    assert.throws(() => compileVideoWorkflow({ settings: h3RefFixtureSettings({ guideSourceId: 'guide' }), schemas, referenceImages: files, guideImage: 'inputs/guide.png' }), error => error.code === 'video_guide_unavailable');
  }
  assert.equal(recipe(h3RefFixtureSchemas()).supportsGuideImage, true);
  assert.equal(inspectVideoCatalog({ schemas: h3RefFixtureSchemas() }).recipes.find(item => item.id === 'minimax-h3').supportsGuideImage, false);
});

test('Guide files require an owned source choice and a safe uploaded input filename, without changing first-frame contracts', () => {
  const schemas = h3RefFixtureSchemas();
  for (const guideSourceId of ['', ' ', null, 1, 'g'.repeat(201)]) assert.throws(() => normalizeVideoSettings(h3RefFixtureSettings({ guideSourceId }), schemas), error => error.code === 'invalid_video_guide');
  for (const guideImage of [undefined, '', '../secret.png', 'C:/secret.png', '/secret.png', 'folder/./guide.png']) {
    assert.throws(() => compileVideoWorkflow({ settings: h3RefFixtureSettings({ guideSourceId: 'guide' }), schemas, referenceImages: files, guideImage }), error => error.code === 'video_guide_required');
  }
  assert.throws(() => compileVideoWorkflow({ settings: h3RefFixtureSettings(), schemas, referenceImages: files, guideImage: 'inputs/guide.png' }), error => error.code === 'invalid_video_guide');
  for (const recipeId of ['minimax-h3', 'ltx23', 'wan22-i2v']) assert.throws(() => normalizeVideoSettings({ recipeId, prompt: 'Motion', guideSourceId: 'guide' }, schemas), error => error.code === 'invalid_video_guide');
  assert.throws(() => normalizeVideoSettings(h3RefFixtureSettings({ sourceId: 'first-frame', guideSourceId: 'guide' }), schemas), error => error.code === 'invalid_video_source');
});
