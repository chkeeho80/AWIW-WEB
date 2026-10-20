import assert from 'node:assert/strict';
import test from 'node:test';
import { compileVideoWorkflow, inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3FixtureChoices, h3FixtureModels, h3FixtureSchemas, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';
import { h3RefFixtureSchemas, h3RefFixtureSettings } from './helpers/comfy-video-h3-ref-fixture.mjs';
import { videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';

const fastId = 'lightvae-lite-int8';
const decoderName = 'lightvae-lite-h3-decoder-int8-convrot.safetensors';
const decoderFile = `LightVAE\\${decoderName}`;
const ofType = (result, type) => Object.entries(result.prompt).filter(([, node]) => node.class_type === type);
function fixture({ reference = false, decoder = true } = {}) {
  const schemas = reference ? h3RefFixtureSchemas() : h3FixtureSchemas();
  const current = schemas.VAELoader.input.required.vae_name[0];
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [...current,
    'H3/minimax_h3_lightvae_lite_encoder_fp16.safetensors',
    'H3/custom-decoder.safetensors',
    ...(decoder ? [decoderFile] : [])]);
  return schemas;
}

test('H3 decoding catalog keeps standard default and a separately downloadable decoder role', () => {
  for (const decoder of [false, true]) {
    const catalog = inspectVideoCatalog({ schemas: fixture({ decoder, reference: true }) });
    for (const recipe of catalog.recipes.filter(item => item.family === 'h3')) {
      assert.equal(recipe.available, true); assert.equal(recipe.setupRequired, false);
      assert.equal(recipe.defaults.decodingProfileId, 'standard');
      assert.equal(recipe.decodingProfiles[0].id, 'standard'); assert.equal(recipe.decodingProfiles[0].available, true);
      const fast = recipe.decodingProfiles.find(item => item.id === fastId);
      assert.equal(fast.available, decoder); assert.equal(fast.modelFileName, decoderName);
      assert.match(fast.description, /Requires ComfyUI 0\.41\.0/);
      assert.deepEqual(recipe.models.videoDecoders, decoder ? [decoderFile] : []);
      assert.equal(recipe.defaults.models.videoDecoder, decoder ? decoderFile : '');
      assert.deepEqual(recipe.models.vaes, [h3FixtureModels.vae]);
      assert.deepEqual(recipe.models.audioVaes, [h3FixtureModels.audioVae]);
    }
    for (const recipe of catalog.recipes.filter(item => item.family !== 'h3')) assert.equal(recipe.decodingProfiles, undefined);
  }
});

test('legacy and explicit standard settings compile the same graph without a LightVAE dependency', () => {
  const schemas = fixture({ decoder: false });
  const legacy = compileVideoWorkflow({ settings: h3FixtureSettings(), schemas });
  const standard = compileVideoWorkflow({ settings: h3FixtureSettings({ decodingProfileId: 'standard', models: { videoDecoder: decoderFile } }), schemas });
  assert.deepEqual(standard.prompt, legacy.prompt); assert.deepEqual(standard.graph, legacy.graph);
  assert.equal(standard.settings.decodingProfileId, 'standard');
  assert.equal(standard.settings.models.videoDecoder, decoderFile, 'Unused decoder selection survives a standard replay on an environment without LightVAE');
  assert.equal(ofType(standard, 'VAELoader').length, 1);
  const decode = ofType(standard, 'VAEDecode')[0][1];
  assert.equal(standard.prompt[decode.inputs.vae[0]].inputs.vae_name, h3FixtureModels.vae);
});

for (const mode of ['text', 'image', 'reference']) for (const generateAudio of [false, true]) {
  test(`LightVAE only replaces video decoding in ${mode} / audio ${generateAudio}`, () => {
    const schemas = fixture({ reference: mode === 'reference' });
    const settings = mode === 'reference'
      ? h3RefFixtureSettings({ decodingProfileId: fastId, guideSourceId: 'guide-1', generateAudio })
      : h3FixtureSettings({ decodingProfileId: fastId, mode, generateAudio, ...(mode === 'image' ? { sourceId: 'first', lastSourceId: 'last' } : {}) });
    const original = structuredClone(settings);
    const sources = mode === 'reference' ? { referenceImages: ['inputs/person.png', 'inputs/room.png'], guideImage: 'inputs/guide.png' }
      : mode === 'image' ? { sourceImage: 'inputs/first.png', lastSourceImage: 'inputs/last.png' } : {};
    const result = compileVideoWorkflow({ settings, schemas, ...sources });
    assert.deepEqual(settings, original);
    assert.equal(result.settings.decodingProfileId, fastId); assert.equal(result.settings.models.videoDecoder, decoderFile);
    assert.equal(result.settings.models.vae, h3FixtureModels.vae);
    const decode = ofType(result, 'VAEDecode')[0][1];
    assert.equal(result.prompt[decode.inputs.vae[0]].inputs.vae_name, decoderFile);
    const conditionType = mode === 'reference' ? 'MiniMaxH3ReferenceToVideo' : 'MiniMaxH3ImageToVideo';
    const conditioning = ofType(result, conditionType)[0][1];
    assert.equal(result.prompt[conditioning.inputs.vae[0]].inputs.vae_name, h3FixtureModels.vae);
    for (const [, guide] of ofType(result, 'MiniMaxH3AddGuide')) assert.equal(result.prompt[guide.inputs.vae[0]].inputs.vae_name, h3FixtureModels.vae);
    assert.deepEqual(decode.inputs.samples, [ofType(result, 'SamplerCustomAdvanced')[0][0], 0]);
    const standard = compileVideoWorkflow({ settings: { ...settings, decodingProfileId: 'standard' }, schemas, ...sources });
    for (const type of ['UNETLoader', 'CLIPLoader', conditionType, 'MiniMaxH3AddGuide', 'BasicGuider', 'BasicScheduler', 'KSamplerSelect', 'SamplerCustomAdvanced', 'VAEDecodeAudio']) {
      assert.deepEqual(ofType(result, type), ofType(standard, type), `${type} remains identical`);
    }
    assert.equal(ofType(result, 'VAELoader').length, generateAudio ? 3 : 2);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    assert.deepEqual(normalizeVideoSettings(result.settings, schemas), result.settings, 'The persisted settings normalize without losing the decoder selection');
  });
}

test('fast decoding blocks missing or wrong files with an exact actionable decoder hint', () => {
  for (const options of [
    { schemas: fixture({ decoder: false }), models: {} },
    { schemas: fixture(), models: { videoDecoder: h3FixtureModels.vae } },
    { schemas: fixture(), models: { videoDecoder: 'H3/custom-decoder.safetensors' } },
  ]) {
    assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ decodingProfileId: fastId, models: options.models }), options.schemas), error => {
      assert.equal(error.code, 'video_model_missing'); assert.equal(error.messageCode, 'videoChooseModel');
      assert.deepEqual(error.messageValues.fields, ['videoDecoders']); assert.match(error.message, /lightvae-lite-h3-decoder-int8-convrot/);
      return true;
    });
  }
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ models: { vae: decoderFile } }), fixture()), { code: 'video_model_missing' });
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ generateAudio: true, models: { audioVae: decoderFile } }), fixture()), { code: 'video_model_missing' });
});

test('unsupported decoding profiles and use with other model families are rejected', () => {
  const schemas = fixture();
  for (const decodingProfileId of ['unknown', 1, {}]) assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ decodingProfileId }), schemas), { code: 'invalid_video_decoding_profile' });
  assert.throws(() => normalizeVideoSettings({ ...videoFixtureSettings(), decodingProfileId: fastId }, schemas), { code: 'invalid_video_decoding_profile' });
  assert.throws(() => normalizeVideoSettings({ ...videoFixtureSettings(), models: { videoDecoder: decoderFile } }, schemas), { code: 'invalid_video_models' });
  assert.throws(() => normalizeVideoSettings(h3FixtureSettings({ models: { videoDecoder: {} } }), schemas), { code: 'invalid_video_models' });
});
