import assert from 'node:assert/strict';
import test from 'node:test';
import { compileVideoWorkflow, inspectVideoCatalog, videoOutputPrefix } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { videoFixtureSchemas, videoFixtureSettings } from './helpers/comfy-video-fixture.mjs';

const build = (settings = {}, schemas = videoFixtureSchemas(), sourceImage = 'awiw_video_inputs/registered.png') => compileVideoWorkflow({ settings: { ...videoFixtureSettings(), ...settings }, schemas, sourceImage });
const ofType = (result, type) => Object.entries(result.prompt).filter(([, node]) => node.class_type === type);

for (const recipeId of ['ltx23', 'wan22-i2v']) test(`${recipeId}: native graph roundtrips without losing sampling or save settings`, () => {
  const schemas = videoFixtureSchemas(), result = build({ recipeId }, schemas);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  assert.ok(result.graph.nodes.every(node => !node.type.startsWith('Anythingwhatiwant_')));
  const save = ofType(result, 'SaveVideo')[0][1];
  assert.equal(save.inputs.format, 'mp4'); assert.equal(save.inputs['format.codec'], 'h264');
  for (const [linkId, from, slot, to, input] of result.graph.links) {
    const source = result.graph.nodes.find(node => node.id === from), target = result.graph.nodes.find(node => node.id === to);
    assert.ok(source.outputs[slot].links.includes(linkId)); assert.equal(target.inputs[input].link, linkId);
    assert.ok(source.order < target.order);
  }
});

test('Wan expert handoff uses one seed and exactly covers the schedule without introducing second-stage noise', () => {
  const result = build({ recipeId: 'wan22-i2v', steps: 17, seed: 234, cfg: 2 });
  const [[firstId, first], [, second]] = ofType(result, 'KSamplerAdvanced');
  assert.equal(first.inputs.start_at_step, 0); assert.equal(first.inputs.end_at_step, 8);
  assert.equal(second.inputs.start_at_step, 8); assert.equal(second.inputs.end_at_step, 17);
  assert.equal(first.inputs.add_noise, 'enable'); assert.equal(second.inputs.add_noise, 'disable');
  assert.equal(first.inputs.return_with_leftover_noise, 'enable'); assert.equal(second.inputs.return_with_leftover_noise, 'disable');
  assert.deepEqual(second.inputs.latent_image, [firstId, 0]);
  assert.equal(first.inputs.noise_seed, second.inputs.noise_seed);
});

test('LTX supports both source-free text and first-frame conditioning with matching frame rate', () => {
  const text = build({ fps: 25, frames: 41 });
  assert.equal(ofType(text, 'LoadImage').length, 0); assert.equal(ofType(text, 'LTXVConcatAVLatent').length, 0);
  assert.equal(ofType(text, 'LTXVConditioning')[0][1].inputs.frame_rate, 25);
  assert.equal(ofType(text, 'CreateVideo')[0][1].inputs.fps, 25);
  const image = build({ mode: 'image', sourceId: 'source-1' });
  const [latentId] = ofType(image, 'LTXVImgToVideoInplace')[0];
  assert.deepEqual(ofType(image, 'SamplerCustomAdvanced')[0][1].inputs.latent_image, [latentId, 0]);
});

test('new LTX presets enable audio while saved settings without the flag remain silent', () => {
  const catalog = inspectVideoCatalog({ schemas: videoFixtureSchemas() });
  const ltx = catalog.recipes.find(row => row.id === 'ltx23'), wan = catalog.recipes.find(row => row.id === 'wan22-i2v');
  assert.equal(ltx.defaults.generateAudio, true); assert.equal(ltx.audioSupport.available, true); assert.equal(ltx.defaults.models.audioVae, 'LTX23_audio_vae_bf16.safetensors');
  assert.equal(wan.defaults.generateAudio, false); assert.equal(wan.audioSupport.available, false);
  for (const setting of [{}, { generateAudio: false }]) {
    const silent = build(setting); assert.equal(silent.settings.generateAudio, false); assert.equal(silent.settings.models.audioVae, '');
    assert.equal(ofType(silent, 'LTXVEmptyLatentAudio').length, 0); assert.equal(ofType(silent, 'LTXVAudioVAEDecode').length, 0); assert.equal(ofType(silent, 'CreateVideo')[0][1].inputs.audio, undefined);
  }
});

for (const mode of ['text', 'image']) for (const memoryMode of ['balanced', 'conservative']) test(`LTX ${mode} ${memoryMode} jointly samples synchronized audio and video and roundtrips its native graph`, () => {
  const schemas = videoFixtureSchemas(), result = build({ mode, generateAudio: true, fps: 25, frames: 41, memoryMode }, schemas);
  const [audioVaeId, audioVae] = ofType(result, 'VAELoader').find(([, row]) => row.inputs.vae_name === result.settings.models.audioVae);
  assert.equal(audioVae.inputs.vae_name, 'LTX23_audio_vae_bf16.safetensors');
  const [audioLatentId, audioLatent] = ofType(result, 'LTXVEmptyLatentAudio')[0];
  assert.deepEqual(audioLatent.inputs, { frames_number: 41, frame_rate: 25, batch_size: 1, audio_vae: [audioVaeId, 0] });
  const [videoId] = ofType(result, mode === 'image' ? 'LTXVImgToVideoInplace' : 'EmptyLTXVLatentVideo')[0];
  const [concatId, concat] = ofType(result, 'LTXVConcatAVLatent')[0];
  assert.deepEqual(concat.inputs, { video_latent: [videoId, 0], audio_latent: [audioLatentId, 0] });
  assert.deepEqual(ofType(result, 'LTXVScheduler')[0][1].inputs.latent, [videoId, 0]);
  const [samplerId, sampler] = ofType(result, 'SamplerCustomAdvanced')[0]; assert.deepEqual(sampler.inputs.latent_image, [concatId, 0]);
  const [separateId, separate] = ofType(result, 'LTXVSeparateAVLatent')[0]; assert.deepEqual(separate.inputs.av_latent, [samplerId, 0]);
  assert.deepEqual(ofType(result, memoryMode === 'conservative' ? 'VAEDecodeTiled' : 'VAEDecode')[0][1].inputs.samples, [separateId, 0]);
  const [decodedId, decoded] = ofType(result, 'LTXVAudioVAEDecode')[0]; assert.deepEqual(decoded.inputs, { samples: [separateId, 1], audio_vae: [audioVaeId, 0] });
  assert.deepEqual(ofType(result, 'CreateVideo')[0][1].inputs.audio, [decodedId, 0]); assert.equal(ofType(result, 'CreateVideo')[0][1].inputs.fps, 25);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  assert.ok(result.graph.nodes.every(node => !node.type.startsWith('Anythingwhatiwant_')));
});

test('audio capability checks exact native sockets without making old silent recipes require audio dependencies', () => {
  const types = ['LTXVEmptyLatentAudio', 'LTXVConcatAVLatent', 'LTXVSeparateAVLatent', 'LTXVAudioVAEDecode'];
  for (const type of types) {
    const schemas = videoFixtureSchemas(); delete schemas[type];
    const ltx = inspectVideoCatalog({ schemas }).recipes.find(row => row.id === 'ltx23');
    assert.equal(ltx.available, true); assert.equal(ltx.audioSupport.available, false); assert.ok(ltx.audioSupport.missingNodes.includes(type));
    assert.throws(() => build({ generateAudio: true }, schemas), /Update ComfyUI/); assert.doesNotThrow(() => build({}, schemas));
  }
  const incompatible = videoFixtureSchemas(); incompatible.LTXVAudioVAEDecode.output = ['IMAGE'];
  assert.throws(() => build({ generateAudio: true }, incompatible), /LTXVAudioVAEDecode/);
  const required = videoFixtureSchemas(); required.LTXVEmptyLatentAudio.input.required.unsupported = ['FLOAT', { default: 1 }];
  assert.throws(() => build({ generateAudio: true }, required), /LTXVEmptyLatentAudio/);
  const noVideoAudio = videoFixtureSchemas(); delete noVideoAudio.CreateVideo.input.optional.audio;
  assert.throws(() => build({ generateAudio: true }, noVideoAudio), /CreateVideo.audio/);
  assert.throws(() => build({ recipeId: 'wan22-i2v', generateAudio: true }), /does not generate audio/);
  for (const generateAudio of [null, 'true', 1, {}]) assert.throws(() => build({ generateAudio }), /whether to generate audio/);
});

test('audio VAE selection remains explicit and missing audio files do not disable native audio controls', () => {
  const schemas = videoFixtureSchemas(); schemas.VAELoader.input.required.vae_name[0] = ['LTX23_video_vae_bf16.safetensors', 'custom-audio.safetensors'];
  const ltx = inspectVideoCatalog({ schemas }).recipes.find(row => row.id === 'ltx23');
  assert.equal(ltx.audioSupport.available, true); assert.equal(ltx.defaults.models.audioVae, ''); assert.ok(ltx.missingSelections.includes('audioVae'));
  assert.throws(() => build({ generateAudio: true }, schemas), /audioVae/);
  assert.throws(() => build({ generateAudio: true, models: { audioVae: 'not-installed.safetensors' } }, schemas), /audioVae/);
  const chosen = build({ generateAudio: true, models: { audioVae: 'custom-audio.safetensors' } }, schemas); assert.equal(chosen.settings.models.audioVae, 'custom-audio.safetensors');
  assert.equal(build({ generateAudio: false, models: { audioVae: 'removed-file.safetensors' } }, schemas).settings.models.audioVae, '');
});

test('conservative mode actually applies smaller spatial/temporal VAE tiles and CPU text encoding', () => {
  for (const recipeId of ['ltx23', 'wan22-i2v']) {
    const result = build({ recipeId, memoryMode: 'conservative' });
    const decode = ofType(result, 'VAEDecodeTiled')[0][1].inputs;
    assert.equal(decode.tile_size, 256); assert.equal(decode.temporal_size, 16);
    const clip = ofType(result, recipeId === 'ltx23' ? 'DualCLIPLoader' : 'CLIPLoader')[0][1].inputs;
    assert.equal(clip.device, 'cpu');
    assert.equal(ofType(result, 'VAEDecode').length, 0);
    assert.deepEqual(normalizeWorkflow(result.graph, videoFixtureSchemas()).prompt, result.prompt);
  }
});

test('balanced decoding preserves the complete sampled sequence without forcing temporal tiles', () => {
  for (const recipeId of ['ltx23', 'wan22-i2v']) {
    const result = build({ recipeId, frames: 241, fps: 24, seed: 234 });
    const [decodeId, decode] = ofType(result, 'VAEDecode')[0];
    const [sampleId] = ofType(result, recipeId === 'ltx23' ? 'SamplerCustomAdvanced' : 'KSamplerAdvanced').at(-1);
    assert.deepEqual(decode.inputs.samples, [sampleId, 0]);
    assert.equal(result.prompt[decode.inputs.vae[0]].inputs.vae_name, result.settings.models.vae);
    assert.equal(ofType(result, 'VAEDecodeTiled').length, 0);
    assert.deepEqual(ofType(result, 'CreateVideo')[0][1].inputs.images, [decodeId, 0]);
    assert.equal(ofType(result, 'CreateVideo')[0][1].inputs.fps, 24);
    assert.equal(ofType(result, recipeId === 'ltx23' ? 'EmptyLTXVLatentVideo' : 'WanImageToVideo')[0][1].inputs.length, 241);
  }
});

test('standard decoding is required and the tiled decoder is only required for lower-memory mode', () => {
  const nativeOnly = videoFixtureSchemas(); delete nativeOnly.VAEDecodeTiled;
  assert.ok(inspectVideoCatalog({ schemas: nativeOnly }).recipes.filter(recipe => recipe.family !== 'h3').every(recipe => recipe.available));
  assert.doesNotThrow(() => build({}, nativeOnly));
  assert.throws(() => build({ memoryMode: 'conservative' }, nativeOnly), /VAEDecodeTiled/);
  const tiledOnly = videoFixtureSchemas(); delete tiledOnly.VAEDecode;
  assert.ok(inspectVideoCatalog({ schemas: tiledOnly }).recipes.every(recipe => !recipe.available && recipe.missingNodes.includes('VAEDecode')));
  assert.throws(() => build({}, tiledOnly), /VAEDecode/);
});

test('custom installed file selection is explicit and survives without filename rewriting', () => {
  const result = build({ models: { primary: 'custom/video.safetensors' } });
  assert.equal(ofType(result, 'UNETLoader')[0][1].inputs.unet_name, 'custom/video.safetensors');
  const schemas = videoFixtureSchemas();
  schemas.UNETLoader.input.required.unet_name[0] = ['custom/video.safetensors'];
  const recipe = inspectVideoCatalog({ schemas }).recipes.find(recipe => recipe.id === 'ltx23');
  assert.equal(recipe.defaults.models.primary, ''); assert.equal(recipe.setupRequired, true);
  assert.throws(() => build({}, schemas), /Select an installed primary/);
});

test('readiness identifies missing native nodes and components independently', () => {
  const schemas = videoFixtureSchemas(); delete schemas.WanImageToVideo;
  schemas.DualCLIPLoader.input.required.clip_name1[0] = [];
  const catalog = inspectVideoCatalog({ schemas });
  assert.equal(catalog.recipes[0].available, false); assert.ok(catalog.recipes[0].missingNodes.includes('WanImageToVideo'));
  assert.equal(catalog.recipes[1].available, false); assert.match(catalog.recipes[1].reason, /required files/);
});

test('recommendations report the connected machine and preserve unknown resource values', () => {
  const schemas = videoFixtureSchemas();
  const connection = { system: { system: { ram_total: 64 * 1024 ** 3, ram_free: 42 * 1024 ** 3 }, devices: [{ name: 'Remote GPU', vram_total: 12 * 1024 ** 3, vram_free: 8 * 1024 ** 3 }] } };
  const { recommendation } = inspectVideoCatalog({ schemas, connection });
  assert.equal(recommendation.memoryMode, 'conservative'); assert.equal(recommendation.gpuName, 'Remote GPU');
  assert.equal(recommendation.ramBytes, 64 * 1024 ** 3); assert.equal(recommendation.vramFreeBytes, 8 * 1024 ** 3);
  assert.equal(inspectVideoCatalog({ schemas }).recommendation.vramBytes, null);
  connection.system.devices.push({name:'Unused larger GPU',vram_total:48*1024**3});
  assert.equal(inspectVideoCatalog({schemas,connection}).recommendation.gpuName,'Remote GPU');
  connection.system.devices[0]={name:'CPU',type:'cpu',vram_total:64*1024**3};
  assert.equal(inspectVideoCatalog({schemas,connection}).recommendation.vramBytes,null);
});

test('runtime input limit changes and missing image conditioning are caught before submission', () => {
  const schemas = videoFixtureSchemas(); schemas.EmptyLTXVLatentVideo.input.required.width[1].max = 512;
  assert.throws(() => build({}, schemas), /runtime limits/);
  const imageSchemas = videoFixtureSchemas(); delete imageSchemas.LTXVImgToVideoInplace;
  assert.throws(() => build({ mode: 'image' }, imageSchemas), /Update ComfyUI/);
});

test('LTX catalog keeps text generation available when either image-only dependency is missing', () => {
  for (const missing of ['LoadImage', 'LTXVImgToVideoInplace']) {
    const schemas = videoFixtureSchemas(); delete schemas[missing];
    const recipe = inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'ltx23');
    assert.equal(recipe.available, true);
    assert.deepEqual(recipe.modes, ['text']);
    assert.doesNotThrow(() => build({ mode: 'text' }, schemas));
    assert.throws(() => build({ mode: 'image' }, schemas), /Update ComfyUI/);
  }
  assert.deepEqual(inspectVideoCatalog({ schemas: videoFixtureSchemas() }).recipes.find(item => item.id === 'ltx23').modes, ['text', 'image']);
});

test('video dimensions and frame count follow the model lattice and reject oversized requests', () => {
  for (const settings of [{ width: 641 }, { height: 1300 }, { frames: 50 }, { frames: 16385 }, { fps: 0 }, { steps: 1 }, { cfg: Infinity }, { seed: Number.MAX_SAFE_INTEGER + 1 }]) {
    assert.throws(() => build(settings), /must be/);
  }
  assert.doesNotThrow(() => build({ frames: 249 }));
  assert.doesNotThrow(() => build({ recipeId: 'wan22-i2v', width: 656, height: 368, frames: 13 }));
  assert.throws(() => build({ recipeId: 'ltx23', width: 656 }), /Width/);
});

test('a preserved sixty-second request compiles unchanged when native video bounds allow it', () => {
  const settings = { ...videoFixtureSettings(), frames: 1441, fps: 24 };
  const original = structuredClone(settings);
  const result = compileVideoWorkflow({ settings, schemas: videoFixtureSchemas() });
  assert.equal(result.settings.frames, 1441);
  assert.equal(result.settings.fps, 24);
  assert.equal(ofType(result, 'EmptyLTXVLatentVideo')[0][1].inputs.length, 1441);
  assert.equal(result.durationSeconds, 1441 / 24);
  assert.throws(() => compileVideoWorkflow({ settings: { ...settings, generateAudio: true }, schemas: videoFixtureSchemas() }), error => {
    assert.equal(error.code, 'invalid_video_settings');
    assert.match(error.message, /Frames must be 1–993/);
    return true;
  });
  assert.deepEqual(settings, original);
});

test('source and output paths cannot escape Comfy roots', () => {
  for (const source of ['C:/secret.png', '../secret.png', '/secret.png', 'sub/../../secret.png']) assert.throws(() => build({ mode: 'image' }, videoFixtureSchemas(), source), /starting image/);
  for (const folder of ['../bad', 'C:/bad', '/bad', 'bad\\bad', 'bad.', 'bad/../bad']) assert.throws(() => build({ output: { folder } }), /relative subfolder/);
  const result = build({ output: { folder: 'Projects/Video', embedWorkflow: false } });
  assert.equal(ofType(result, 'SaveVideo')[0][1].inputs.filename_prefix, 'Projects/Video/AWIW_Video');
  assert.equal(result.settings.output.embedWorkflow, false);
});

test('invalid mode, duplicate Wan experts, unregistered weights and executable graph injection are rejected', () => {
  assert.throws(() => build({ recipeId: 'wan22-i2v', mode: 'text' }), /does not support/);
  assert.throws(() => build({ recipeId: 'wan22-i2v', models: { primary: 'custom/high.safetensors', secondary: 'custom/high.safetensors' } }), /different/);
  assert.throws(() => build({ models: { primary: 'not-installed.safetensors' } }), /Select an installed/);
  assert.throws(() => build({ rawPrompt: {} }), /Unsupported video settings/);
  assert.throws(() => build({ prompt: '' }), /Describe the motion/);
});

test('legacy SaveVideo schemas remain executable and exportable', () => {
  const schemas = videoFixtureSchemas();
  schemas.SaveVideo.input.required.format = [['auto', 'mp4'], {}];
  schemas.SaveVideo.input.required.codec = [['auto', 'h264'], {}];
  delete schemas.SaveVideo.input.optional.codec;
  const result = build({}, schemas);
  assert.equal(ofType(result, 'SaveVideo')[0][1].inputs.codec, 'h264');
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
});

function loraSchemas({ combined = true, modelOnly = true } = {}) {
  const schemas = videoFixtureSchemas(), names = ['Video/camera.safetensors', 'Video/high-motion.safetensors'];
  const required = { model: ['MODEL'], lora_name: [names, {}], strength_model: ['FLOAT', { default: 1, min: -100, max: 100 }] };
  if (combined) schemas.LoraLoader = { input: { required: { ...required, clip: ['CLIP'], strength_clip: ['FLOAT', { default: 1, min: -100, max: 100 }] } }, output: ['MODEL', 'CLIP'] };
  if (modelOnly) schemas.LoraLoaderModelOnly = { input: { required }, output: ['MODEL'] };
  return schemas;
}

test('native video LoRA catalog is capability based and includes installed execution filenames', () => {
  const catalog = inspectVideoCatalog({ schemas: loraSchemas() });
  assert.deepEqual(catalog.options.loras, ['Video/camera.safetensors', 'Video/high-motion.safetensors']);
  assert.deepEqual(catalog.recipes[0].loraSupport.phases, ['both', 'high', 'low']);
  assert.deepEqual(catalog.recipes[1].loraSupport.phases, ['both']); assert.equal(catalog.recipes[1].loraSupport.clip, true);
  assert.equal(inspectVideoCatalog({ schemas: videoFixtureSchemas() }).recipes[0].available, true, 'LoRA loader is optional for ordinary video');
  const broken = loraSchemas(); broken.LoraLoader.input.required.arbitrary = ['STRING']; delete broken.LoraLoaderModelOnly;
  assert.equal(inspectVideoCatalog({ schemas: broken }).recipes[0].loraSupport.available, false);
});

test('LTX LoRA patches the sampled model and prompt encoder and survives workflow roundtrip', () => {
  const schemas = loraSchemas(), loras = [{ name: 'Video/camera.safetensors', strengthModel: .7, strengthClip: .4, phase: 'both' }];
  const result = build({ loras }, schemas), [[id, node]] = ofType(result, 'LoraLoader');
  assert.equal(node.inputs.strength_model, .7); assert.equal(node.inputs.strength_clip, .4);
  assert.deepEqual(ofType(result, 'CFGGuider')[0][1].inputs.model, [id, 0]);
  assert.ok(ofType(result, 'CLIPTextEncode').every(([, encoder]) => JSON.stringify(encoder.inputs.clip) === JSON.stringify([id, 1])));
  assert.deepEqual(result.settings.loras, loras);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
});

test('Wan both-expert LoRA patches both models but applies text strength only once', () => {
  const schemas = loraSchemas(), result = build({ recipeId: 'wan22-i2v', loras: [{ name: 'Video/camera.safetensors', strengthModel: .8, strengthClip: .5 }] }, schemas);
  const [[highId]] = ofType(result, 'LoraLoader'), [[lowId, low]] = ofType(result, 'LoraLoaderModelOnly');
  assert.equal(low.inputs.strength_model, .8);
  const sampling = ofType(result, 'ModelSamplingSD3');
  assert.deepEqual(sampling[0][1].inputs.model, [highId, 0]); assert.deepEqual(sampling[1][1].inputs.model, [lowId, 0]);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
});

test('Wan individual expert LoRAs do not patch the other model and combined-only fallback does not double text weight', () => {
  for (const phase of ['high', 'low']) {
    const result = build({ recipeId: 'wan22-i2v', loras: [{ name: 'Video/high-motion.safetensors', phase }] }, loraSchemas());
    const [[id]] = ofType(result, 'LoraLoader'), sampling = ofType(result, 'ModelSamplingSD3');
    assert.deepEqual(sampling[phase === 'high' ? 0 : 1][1].inputs.model, [id, 0]);
    assert.notDeepEqual(sampling[phase === 'high' ? 1 : 0][1].inputs.model, [id, 0]);
  }
  const fallback = build({ recipeId: 'wan22-i2v', loras: [{ name: 'Video/camera.safetensors', strengthClip: .5 }] }, loraSchemas({ modelOnly: false }));
  assert.deepEqual(ofType(fallback, 'LoraLoader').map(([, node]) => node.inputs.strength_clip), [.5, 0]);
});

test('model-only LoRA runtimes remain usable and invalid LoRAs fail before submission', () => {
  const schemas = loraSchemas({ combined: false }), result = build({ loras: [{ name: 'Video/camera.safetensors', strengthModel: .6, strengthClip: 0 }] }, schemas);
  assert.equal(ofType(result, 'LoraLoaderModelOnly').length, 1);
  assert.equal(inspectVideoCatalog({ schemas }).recipes[0].loraSupport.clip, false);
  assert.throws(() => build({ loras: [{ name: 'Video/camera.safetensors', strengthClip: 1 }] }, schemas), /model weights only/);
  assert.throws(() => build({ loras: [{ name: 'unknown.safetensors' }] }, loraSchemas()), /installed LoRA/);
  assert.throws(() => build({ loras: [{ name: 'Video/camera.safetensors', phase: 'high' }] }, loraSchemas()), /expert target/);
  assert.throws(() => build({ loras: [{ name: 'Video/camera.safetensors', strengthModel: Infinity }] }, loraSchemas()), /LoRA model weight/);
  assert.throws(() => build({ loras: Array.from({ length: 17 }, () => ({ name: 'Video/camera.safetensors' })) }, loraSchemas()), /up to 16/);
});

test('automatic video output uses a real local calendar date and canonical MP4 for every delivery format', () => {
  const now = new Date(2026, 8, 28, 0, 3, 4);
  assert.equal(videoOutputPrefix({ recipeId: 'ltx23', output: {} }, now), 'AWIW/Video/ltx23/2026-09-28/Video');
  for (const format of ['mp4', 'webm', 'avi', 'webp']) {
    const result = compileVideoWorkflow({ settings: { ...videoFixtureSettings(), output: { format } }, schemas: videoFixtureSchemas(), now });
    const save = ofType(result, 'SaveVideo')[0][1];
    assert.equal(save.inputs.filename_prefix, 'AWIW/Video/ltx23/2026-09-28/Video');
    assert.doesNotMatch(save.inputs.filename_prefix, /[%:<>"|?*]/); assert.equal(save.inputs.format, 'mp4');
    assert.equal(result.settings.output.format, format);
  }
  assert.throws(() => build({ output: { format: 'exe' } }), /Unsupported video output/);
});
