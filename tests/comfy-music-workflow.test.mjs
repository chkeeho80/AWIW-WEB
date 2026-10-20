import test from 'node:test';
import assert from 'node:assert/strict';
import { compileMusicWorkflow, inspectMusicCatalog } from '../backend/comfy-music-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { musicFixtureSchemas, musicFixtureSettings } from './helpers/comfy-music-fixture.mjs';

const now = new Date(2026, 8, 28, 9, 0, 0);
const compile = (settings = musicFixtureSettings(), schemas = musicFixtureSchemas()) => compileMusicWorkflow({ settings, schemas, now });
const entry = (result, type) => Object.entries(result.prompt).find(([, node]) => node.class_type === type);

test('Music catalog offers only installed YuE2 checkpoints and native audio formats', () => {
  const schemas = musicFixtureSchemas(), catalog = inspectMusicCatalog({ schemas });
  assert.equal(catalog.ready, true);
  assert.deepEqual(catalog.models, [musicFixtureSettings().checkpoint]);
  assert.deepEqual(catalog.formats, ['flac', 'mp3']);
  assert.deepEqual(catalog.defaults, { checkpoint: musicFixtureSettings().checkpoint, style: '', lyrics: '',
    maxDuration: 120, seed: 0, steps: 32, planning: 'full', format: 'flac', folder: '' });
  assert.deepEqual(catalog.limits.maxDuration, { min: .04, max: 900 });
  assert.equal(catalog.limits.seed.max, Number.MAX_SAFE_INTEGER);
  schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = ['other.safetensors'];
  const missing = inspectMusicCatalog({ schemas });
  assert.equal(missing.ready, false); assert.match(missing.reason, /checkpoint/);
  assert.equal(inspectMusicCatalog({ schemas: musicFixtureSchemas(), connection: { connection: 'offline' } }).ready, false);
});

test('YuE2 accepts complete supported AIO basenames rather than folder names or split components', () => {
  const schemas = musicFixtureSchemas();
  const supported = ['YuE2/yue2_3b_int8_convrot.safetensors', 'Music\\yue2_3b_bf16.safetensors'];
  const misleading = ['YuE2/image-model.safetensors', 'YuE2/encoder.pt', 'YuE2/vae.ckpt',
    'not_yue2_3b_int8_convrot.safetensors', 'yue2_3b_bf16.safetensors.backup'];
  schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [...supported, ...misleading];
  assert.deepEqual(inspectMusicCatalog({ schemas }).models, supported);
  for (const checkpoint of misleading) {
    assert.throws(() => compile({ ...musicFixtureSettings(), checkpoint }, schemas), { code: 'music_model_required' });
  }
  schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = misleading;
  assert.equal(inspectMusicCatalog({ schemas }).ready, false);
  assert.deepEqual(inspectMusicCatalog({ schemas }).models, []);
});

test('native full and melody workflows use generated duration and official synthesis settings', () => {
  for (const planning of ['full', 'melody']) {
    const result = compile({ ...musicFixtureSettings(), planning });
    const [musicId, music] = entry(result, 'YuE2GenerateMusic'), [abcId, abc] = entry(result, 'YuE2GenerateABC');
    const [, latent] = entry(result, 'EmptyYuE2LatentAudio'), [, sampler] = entry(result, 'KSampler');
    assert.equal(abc.inputs.mode, planning); assert.equal(music.inputs.mode, planning);
    assert.equal(abc.inputs.seed, 42); assert.equal(music.inputs.seed, 42);
    assert.deepEqual(music.inputs.abc, [abcId, 0]); assert.deepEqual(latent.inputs.seconds, [musicId, 1]);
    assert.equal(music.inputs.cfg_scale, 1); assert.equal(music.inputs.max_duration, 20);
    assert.equal(sampler.inputs.sampler_name, 'dpm_2'); assert.equal(sampler.inputs.scheduler, 'sgm_uniform');
    assert.equal(sampler.inputs.cfg, 1); assert.equal(sampler.inputs.steps, 32); assert.equal(sampler.inputs.denoise, 1);
    const [, decode] = entry(result, 'VAEDecodeAudioTiled');
    assert.equal(decode.inputs.tile_size, 512); assert.equal(decode.inputs.overlap, 64);
    assert.equal(result.outputPrefix, 'AWIW/Music/yue2/2026-09-28/Music');
    assert.equal(entry(result, 'SaveAudioAdvanced')[1].inputs.format, 'flac');
    assert.deepEqual(result.graph.extra.awiw_composer.settings, result.settings);
  }
});

test('planning off omits ABC generation and retains native off-mode guidance', () => {
  const result = compile({ ...musicFixtureSettings(), planning: 'off', lyrics: '' });
  assert.equal(entry(result, 'YuE2GenerateABC'), undefined);
  const [, music] = entry(result, 'YuE2GenerateMusic');
  assert.equal(music.inputs.abc, ''); assert.equal(music.inputs.cfg_scale, 1.01);
  assert.equal(music.inputs.mode, 'full', 'native node infers off from empty ABC, its mode combo has no off entry');
  const schemas = musicFixtureSchemas(); delete schemas.YuE2GenerateMusic.input.optional.cfg_scale;
  const legacy = compile({ ...musicFixtureSettings(), planning: 'off' }, schemas);
  assert.equal(Object.hasOwn(entry(legacy, 'YuE2GenerateMusic')[1].inputs, 'cfg_scale'), false);
});

test('each native planning and output variant round trips through the shared editable graph parser', () => {
  for (const planning of ['full', 'melody', 'off']) for (const format of ['flac', 'mp3']) {
    const schemas = musicFixtureSchemas(), result = compile({ ...musicFixtureSettings(), planning, format }, schemas);
    assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
    const byId = new Map(result.graph.nodes.map(node => [node.id, node]));
    for (const [id, source, slot, target, inputSlot, type] of result.graph.links) {
      assert.equal(byId.get(target).inputs[inputSlot].link, id);
      assert.ok(byId.get(source).outputs[slot].links.includes(id));
      assert.equal(byId.get(source).outputs[slot].type, type);
      assert.equal(byId.get(target).inputs[inputSlot].type, type);
    }
    if (format === 'mp3') assert.equal(entry(result, 'SaveAudioAdvanced')[1].inputs['format.quality'], 'V0');
  }
});

test('save format availability follows native schemas, including legacy nodes and supported WAV', () => {
  const schemas = musicFixtureSchemas(); delete schemas.SaveAudioAdvanced;
  assert.deepEqual(inspectMusicCatalog({ schemas }).formats, ['flac', 'mp3']);
  assert.ok(entry(compile(undefined, schemas), 'SaveAudio'));
  assert.ok(entry(compile({ ...musicFixtureSettings(), format: 'mp3' }, schemas), 'SaveAudioMP3'));
  schemas.SaveAudioMP3.python_module = 'custom_nodes.third_party';
  assert.deepEqual(inspectMusicCatalog({ schemas }).formats, ['flac']);
  const modern = musicFixtureSchemas();
  modern.SaveAudioAdvanced.input.required.format[1].options.push({ key: 'wav', inputs: { required: {} } });
  assert.deepEqual(inspectMusicCatalog({ schemas: modern }).formats, ['flac', 'wav', 'mp3']);
  assert.equal(entry(compile({ ...musicFixtureSettings(), format: 'wav' }, modern), 'SaveAudioAdvanced')[1].inputs.format, 'wav');
  delete schemas.SaveAudio; delete schemas.SaveAudioMP3;
  assert.equal(inspectMusicCatalog({ schemas }).ready, false);
});

test('missing or incompatible native contracts block compilation before execution', () => {
  for (const change of [
    schemas => { delete schemas.YuE2GenerateMusic; },
    schemas => { schemas.YuE2GenerateMusic.output[1] = 'STRING'; },
    schemas => { schemas.EmptyYuE2LatentAudio.input.required.seconds[0] = 'INT'; },
    schemas => { schemas.KSampler.input.required.sampler_name[0] = ['euler']; },
    schemas => { schemas.KSampler.input.required.scheduler[0] = ['normal']; },
    schemas => { schemas.KSampler.input.required.cfg[1].min = 2; },
    schemas => { schemas.VAEDecodeAudioTiled.input.required.tile_size[1].max = 256; },
    schemas => { schemas.YuE2GenerateABC.input.required.new_required = ['STRING']; },
  ]) {
    const schemas = musicFixtureSchemas(); change(schemas);
    assert.equal(inspectMusicCatalog({ schemas }).ready, false);
    assert.throws(() => compile(undefined, schemas), error => error.code === 'music_setup_required');
  }
  const schemas = musicFixtureSchemas(); schemas.CheckpointLoaderSimple.input.required.ckpt_name[0] = [];
  assert.throws(() => compile(undefined, schemas), error => error.code === 'music_model_required');
});

test('Music rejects invalid settings, unsupported formats and unsafe output folders', () => {
  for (const values of [
    { style: '' }, { style: '   ' }, { style: ['x'] }, { lyrics: '\0' }, { lyrics: 'x'.repeat(50001) },
    { maxDuration: '20' }, { maxDuration: 0 }, { maxDuration: Infinity }, { maxDuration: 901 },
    { seed: -1 }, { seed: 1.5 }, { seed: Number.MAX_SAFE_INTEGER + 1 }, { steps: 0 }, { steps: 32.5 },
    { planning: 'random' }, { checkpoint: 'Other\\image-model.safetensors' }, { checkpoint: '../hidden.safetensors' },
    { format: 'wav' }, { format: 'opus' }, { temperature: .8 },
    ...['../outside', '/outside', 'C:\\outside', '\\\\server\\share', 'folder//child', 'x/..', 'x/CON', 'x/nul.txt', 'x%date%', 'x\n', 'x.'].map(folder => ({ folder })),
  ]) assert.throws(() => compile({ ...musicFixtureSettings(), ...values }), error => error.statusCode === 400, JSON.stringify(values));
  assert.throws(() => compile(null), error => error.code === 'invalid_music_settings');
  const result = compile({ ...musicFixtureSettings(), folder: '노래\\Draft 1' });
  assert.equal(result.settings.folder, '노래/Draft 1'); assert.equal(result.outputPrefix, '노래/Draft 1/AWIW_Music');
});

test('schema limits apply to settings and inputs remain immutable', () => {
  const schemas = musicFixtureSchemas(), settings = musicFixtureSettings();
  const originalSchemas = structuredClone(schemas), originalSettings = structuredClone(settings);
  compile(settings, schemas);
  assert.deepEqual(settings, originalSettings); assert.deepEqual(schemas, originalSchemas);
  schemas.YuE2GenerateMusic.input.required.max_duration[1].max = 15;
  assert.equal(inspectMusicCatalog({ schemas }).limits.maxDuration.max, 15);
  assert.throws(() => compile(settings, schemas), error => error.code === 'invalid_music_settings');
  const legacyCombos = musicFixtureSchemas();
  for (const schema of Object.values(legacyCombos)) for (const fields of [schema.input.required, schema.input.optional]) {
    for (const [name, spec] of Object.entries(fields ?? {})) if (spec[0] === 'COMBO') fields[name] = [spec[1].options, spec[1]];
  }
  assert.deepEqual(normalizeWorkflow(compile(settings, legacyCombos).graph, legacyCombos).prompt, compile(settings, legacyCombos).prompt);
});
