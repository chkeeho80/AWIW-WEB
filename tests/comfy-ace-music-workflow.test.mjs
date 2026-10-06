import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectAceMusicCatalog, compileAceMusicWorkflow } from '../backend/comfy-ace-music-workflow.mjs';
import { inspectMusicCatalog, compileMusicWorkflow, audioGraphFor, audioOutputChoices } from '../backend/comfy-music-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { aceMusicFixtureSchemas, aceMusicFixtureSettings } from './helpers/comfy-ace-music-fixture.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';

const now = new Date(2026, 9, 2, 9, 0, 0);
const compile = (settings = aceMusicFixtureSettings(), schemas = aceMusicFixtureSchemas()) => compileMusicWorkflow({ settings, schemas, now });
const entry = (result, type) => Object.entries(result.prompt).find(([, node]) => node.class_type === type);

test('catalog keeps the YuE2 root and offers separate native engine readiness', () => {
  const schemas = aceMusicFixtureSchemas(), catalog = inspectMusicCatalog({ schemas });
  const legacy = inspectMusicCatalog({ schemas: musicFixtureSchemas() });
  const { recipes, ...root } = catalog, { recipes: olderRecipes, ...oldRoot } = legacy;
  assert.deepEqual(root, oldRoot);
  assert.deepEqual(recipes.map(recipe => [recipe.id, recipe.ready]), [['yue2', true], ['ace-step-1.5', true]]);
  assert.equal(olderRecipes[1].ready, false);
  assert.deepEqual(recipes[1].models, [aceMusicFixtureSettings().checkpoint]);
  assert.equal(recipes[1].supportsInstrumental, true);
  assert.deepEqual(recipes[1].choices.timesignature, ['2', '3', '4', '6']);
  assert.ok(recipes[1].choices.language.includes('ko'));
  assert.ok(recipes[1].choices.keyscale.includes('A minor'));
  assert.deepEqual(recipes[1].limits.bpm, { min: 10, max: 300 });
  assert.deepEqual(recipes[1].limits.maxDuration, { min: 1, max: 1000 });
  schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [aceMusicFixtureSettings().checkpoint];
  const aceOnly = inspectMusicCatalog({ schemas });
  assert.equal(aceOnly.ready, false, 'ACE availability must not silently change the YuE2 draft engine');
  assert.equal(aceOnly.recipes[1].ready, true);
});

test('native Turbo graph matches official flow and uses one explicit duration for codes and audio', () => {
  const schemas = aceMusicFixtureSchemas(), settings = aceMusicFixtureSettings(), result = compile(settings, schemas);
  const [checkpointId] = entry(result, 'CheckpointLoaderSimple'), [conditionId, condition] = entry(result, 'TextEncodeAceStepAudio1.5');
  const [latentId, latent] = entry(result, 'EmptyAceStep1.5LatentAudio'), [flowId, flow] = entry(result, 'ModelSamplingAuraFlow');
  const [negativeId, negative] = entry(result, 'ConditioningZeroOut'), [, sampler] = entry(result, 'KSampler');
  assert.deepEqual(condition.inputs.clip, [checkpointId, 1]);
  assert.equal(condition.inputs.tags, settings.style); assert.equal(condition.inputs.lyrics, settings.lyrics);
  assert.equal(condition.inputs.duration, settings.maxDuration); assert.equal(latent.inputs.seconds, settings.maxDuration);
  assert.equal(latent.inputs.batch_size, 1);
  for (const key of ['seed', 'bpm', 'timesignature', 'language', 'keyscale']) assert.equal(condition.inputs[key], settings[key]);
  assert.equal(condition.inputs.generate_audio_codes, true); assert.equal(condition.inputs.cfg_scale, 2);
  assert.equal(condition.inputs.temperature, .85); assert.equal(condition.inputs.top_p, .9);
  assert.equal(condition.inputs.top_k, 0); assert.equal(condition.inputs.min_p, 0);
  assert.deepEqual(flow.inputs.model, [checkpointId, 0]); assert.equal(flow.inputs.shift, 3); assert.equal(flow.inputs.sampling, 'flow');
  assert.deepEqual(negative.inputs.conditioning, [conditionId, 0]);
  assert.deepEqual(sampler.inputs.model, [flowId, 0]); assert.deepEqual(sampler.inputs.positive, [conditionId, 0]);
  assert.deepEqual(sampler.inputs.negative, [negativeId, 0]); assert.deepEqual(sampler.inputs.latent_image, [latentId, 0]);
  assert.equal(sampler.inputs.steps, 8); assert.equal(sampler.inputs.sampler_name, 'euler'); assert.equal(sampler.inputs.scheduler, 'simple');
  assert.equal(sampler.inputs.cfg, 1); assert.equal(sampler.inputs.denoise, 1);
  assert.equal(entry(result, 'YuE2GenerateMusic'), undefined);
  assert.deepEqual(entry(result, 'VAEDecodeAudio')[1].inputs.vae, [checkpointId, 2]);
  assert.equal(result.recipeId, 'ace-step-1.5'); assert.equal(result.outputPrefix, 'AWIW/Music/ace-step-1.5/2026-10-02/Music');
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
  assert.equal(result.graph.extra.awiw_composer.recipeId, result.recipeId);
});

test('compiler snapshots settings and never mutates schemas, caller settings or old YuE2 behavior', () => {
  const schemas = aceMusicFixtureSchemas(), before = structuredClone(schemas), settings = aceMusicFixtureSettings();
  const saved = structuredClone(settings), result = compile(settings, schemas);
  assert.deepEqual(settings, saved); assert.deepEqual(schemas, before);
  settings.style = 'Changed draft'; assert.notEqual(result.settings.style, settings.style);
  result.settings.lyrics = 'Changed returned settings'; assert.notEqual(result.graph.extra.awiw_composer.settings.lyrics, result.settings.lyrics);
  const legacy = compileMusicWorkflow({ schemas, settings: musicFixtureSettings(), now });
  assert.equal(legacy.recipeId, 'yue2'); assert.equal(Object.hasOwn(legacy.settings, 'recipeId'), false);
  assert.ok(entry(legacy, 'YuE2GenerateMusic'));
  const explicit = compileMusicWorkflow({ schemas, settings: { ...musicFixtureSettings(), recipeId: 'yue2' }, now });
  assert.equal(explicit.settings.recipeId, 'yue2');
  assert.equal(typeof audioGraphFor, 'function'); assert.ok(audioOutputChoices(schemas).flac);
});

test('native blank lyrics are allowed for instrumental generation, with all supported audio save formats', () => {
  for (const format of inspectAceMusicCatalog({ schemas: aceMusicFixtureSchemas() }).formats) {
    const schemas = aceMusicFixtureSchemas(), result = compile({ ...aceMusicFixtureSettings(), style: 'Instrumental piano and strings', lyrics: '', format }, schemas);
    assert.equal(entry(result, 'TextEncodeAceStepAudio1.5')[1].inputs.lyrics, '');
    assert.equal(result.settings.lyrics, '');
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    assert.equal(Object.values(result.prompt).at(-1).inputs.format, format);
  }
});

test('ACE readiness rejects old, split-file, XL, misleading and non-native contracts', () => {
  const types = ['TextEncodeAceStepAudio1.5', 'EmptyAceStep1.5LatentAudio', 'VAEDecodeAudio', 'ModelSamplingAuraFlow'];
  for (const type of types) {
    const schemas = aceMusicFixtureSchemas(); delete schemas[type];
    assert.equal(inspectAceMusicCatalog({ schemas }).ready, false);
    assert.throws(() => compile(undefined, schemas), { code: 'music_setup_required' });
  }
  for (const mutate of [
    schemas => { schemas['TextEncodeAceStepAudio1.5'].output = ['STRING']; },
    schemas => { schemas['TextEncodeAceStepAudio1.5'].input.required.duration = ['INT', { min: 1, max: 1000 }]; },
    schemas => { schemas['TextEncodeAceStepAudio1.5'].python_module = 'custom_nodes.compat_ace'; },
    schemas => { schemas['TextEncodeAceStepAudio1.5'].input.required.secret_mode = ['STRING', {}]; },
    schemas => { schemas.ModelSamplingAuraFlow.input.optional.sampling[0] = ['img_to_img_velocity']; },
    schemas => { schemas.KSampler.input.required.sampler_name[0] = ['dpm_2']; },
    schemas => { schemas['EmptyAceStep1.5LatentAudio'].input.required.seconds[1].max = 60; },
    schemas => { schemas['TextEncodeAceStepAudio1.5'].input.required.generate_audio_codes[0] = 'STRING'; },
  ]) {
    const schemas = aceMusicFixtureSchemas(); mutate(schemas);
    assert.equal(inspectAceMusicCatalog({ schemas }).ready, false);
    assert.throws(() => compile(undefined, schemas), { code: 'music_setup_required' });
  }
  for (const checkpoint of ['acestep_v1.5_turbo.safetensors', 'ace_step_1.0.safetensors', 'ace_step_1.5_xl_turbo.safetensors',
    'not_ace_step_1.5_turbo_aio.safetensors', 'ace_step_1.5_turbo_aio.safetensors.backup']) {
    const schemas = aceMusicFixtureSchemas(); schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [checkpoint];
    assert.deepEqual(inspectAceMusicCatalog({ schemas }).models, []);
    assert.throws(() => compile({ ...aceMusicFixtureSettings(), checkpoint }, schemas), { code: 'music_model_required' });
  }
});

test('ACE scalar settings honor native limits and do not accept YuE-only or arbitrary graph controls', () => {
  for (const change of [ { recipeId: 'new-engine' }, { planning: 'full' }, { cfg: 7 }, { maxDuration: 0 }, { maxDuration: 1001 },
    { seed: Number.MAX_SAFE_INTEGER + 1 }, { seed: -1 }, { steps: 0 }, { steps: 8.2 }, { bpm: 9 }, { bpm: 300.2 },
    { timesignature: '7' }, { language: 'not-language' }, { keyscale: 'Auto' }, { style: '' }, { lyrics: '\0' },
    { folder: 'C:\\Music' }, { folder: '../Music' }, { folder: 'Music/%date%' }, { folder: 'NUL' }, { folder: 'Music/ending.' },
    { checkpoint: musicFixtureSettings().checkpoint }, { format: 'midi' } ]) {
    assert.throws(() => compile({ ...aceMusicFixtureSettings(), ...change }), error => error.statusCode === 400);
  }
  assert.throws(() => compileAceMusicWorkflow({ settings: null, schemas: aceMusicFixtureSchemas() }), { code: 'invalid_music_settings' });
  assert.throws(() => compileMusicWorkflow({ settings: { ...aceMusicFixtureSettings(), recipeId: null }, schemas: aceMusicFixtureSchemas() }), { code: 'invalid_music_settings' });
  assert.throws(() => compileMusicWorkflow({ settings: aceMusicFixtureSettings(), schemas: aceMusicFixtureSchemas(), connection: { connection: 'offline' } }), { code: 'music_offline' });
  const nested = compile({ ...aceMusicFixtureSettings(), folder: 'Album\\First' });
  assert.equal(nested.outputPrefix, 'Album/First/AWIW_Music');
  const schemas = aceMusicFixtureSchemas(); schemas['TextEncodeAceStepAudio1.5'].input.required.duration[1].max = 240;
  assert.equal(inspectAceMusicCatalog({ schemas }).limits.maxDuration.max, 240);
  assert.throws(() => compile({ ...aceMusicFixtureSettings(), maxDuration: 241 }, schemas), { code: 'invalid_music_settings' });
});
