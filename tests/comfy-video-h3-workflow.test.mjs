import assert from 'node:assert/strict';
import test from 'node:test';
import { compileVideoWorkflow, inspectVideoCatalog, normalizeVideoSettings } from '../backend/comfy-video-workflow.mjs';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { h3FixtureChoices, h3FixtureModels, h3FixtureSchemas, h3FixtureSettings } from './helpers/comfy-video-h3-fixture.mjs';

const ofType = (result, type) => Object.entries(result.prompt).filter(([, node]) => node.class_type === type);
const recipe = schemas => inspectVideoCatalog({ schemas }).recipes.find(item => item.id === 'minimax-h3');
const build = (settings = {}, schemas = h3FixtureSchemas(), sources = {}) => compileVideoWorkflow({ settings: h3FixtureSettings(settings), schemas, ...sources });

test('H3 catalog keeps unrelated Wan/LTX files out of readiness and identifies native components separately', () => {
  const schemas = h3FixtureSchemas({ installed: false }), catalog = inspectVideoCatalog({ schemas });
  assert.equal(recipe(schemas).available, false);
  assert.equal(recipe(schemas).reason, 'Install the required files: diffusion model, text encoder, video VAE.');
  assert.deepEqual(recipe(schemas).models.primary, []);
  assert.ok(catalog.recipes.filter(item => item.family !== 'h3').every(item => item.available));
  assert.throws(() => build({}, schemas), error => error.code === 'video_setup_required');
  for (const [node, input] of [['UNETLoader', 'unet_name'], ['CLIPLoader', 'clip_name'], ['VAELoader', 'vae_name']]) {
    const missing = h3FixtureSchemas(); h3FixtureChoices(missing, node, input, []);
    assert.equal(recipe(missing).available, false, `${node} independently required`);
  }
});

test('H3 official defaults preserve execution filenames, base settings, component sources and limits', () => {
  const item = recipe(h3FixtureSchemas());
  assert.equal(item.available, true);
  assert.deepEqual(item.modes, ['text', 'image']);
  assert.equal(item.supportsLastFrame, true); assert.equal(item.supportsCfg, false); assert.equal(item.supportsNegativePrompt, false);
  assert.equal(item.defaults.models.primary, h3FixtureModels.primary);
  assert.equal(item.defaults.models.textEncoder, h3FixtureModels.textEncoder);
  assert.equal(item.defaults.models.vae, h3FixtureModels.vae);
  assert.equal(item.defaults.models.audioVae, h3FixtureModels.audioVae);
  assert.deepEqual(item.suggestedModels, [h3FixtureModels.primary], 'Ref2VA and FastH3 are not interchangeable FL2VA base models');
  assert.equal(item.defaults.steps, 20); assert.equal(item.defaults.cfg, 1); assert.equal(item.defaults.generateAudio, true);
  assert.deepEqual(item.limits.frames, { min: 124, max: 362, step: 17, offset: 5 });
  assert.deepEqual(item.limits.fps, { min: 24, max: 24 }); assert.equal(item.limits.maxPixels, 1344 * 768);
  assert.match(item.durationNote, /trained range/);
  for (const [key, file] of Object.entries(item.modelFiles)) {
    assert.ok(item.defaults.models[key].endsWith(file.name));
    assert.equal(file.url, `https://huggingface.co/Comfy-Org/MiniMax-H3/resolve/main/${file.directory}/${file.name}`);
  }
  assert.match(item.license.url, /MiniMaxAI\/MiniMax-H3\/blob\/main\/LICENSE$/);
});

test('H3 audio requires its own installed VAE while silent video remains usable', () => {
  const schemas = h3FixtureSchemas();
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [h3FixtureModels.vae, 'unrelated-audio-vae.safetensors']);
  const item = recipe(schemas);
  assert.equal(item.available, true, 'The complete silent video path is still installed.');
  assert.equal(item.audio, false);
  assert.equal(item.audioSupport.available, false);
  assert.equal(item.audioSupport.reasonCode, 'videoAudioVae');
  assert.deepEqual(item.audioSupport.missingNodes, [], 'Installed nodes do not replace missing audio weights.');
  assert.deepEqual(item.models.audioVaes, []);
  assert.equal(item.defaults.models.audioVae, '');
  assert.throws(() => build({ generateAudio: true }, schemas), error => error.code === 'video_audio_unavailable');
  assert.doesNotThrow(() => build({ generateAudio: false }, schemas));
});

test('H3 compatible custom candidates require explicit selection and are never automatic defaults', () => {
  const schemas = h3FixtureSchemas();
  h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', ['custom/minimax_h3_fl2va_bf16.safetensors']);
  const item = recipe(schemas);
  assert.equal(item.available, true); assert.equal(item.setupRequired, true); assert.equal(item.defaults.models.primary, '');
  assert.throws(() => build({}, schemas), /Select an installed primary/);
  const chosen = build({ models: { primary: 'custom/minimax_h3_fl2va_bf16.safetensors' } }, schemas);
  assert.equal(ofType(chosen, 'UNETLoader')[0][1].inputs.unet_name, 'custom/minimax_h3_fl2va_bf16.safetensors');
});

test('H3 community names and H3 folders remain explicit candidates without requiring an FL2VA filename', () => {
  for (const primary of ['h3ErosMax_beta5.safetensors', 'DaSiWa_H3_full_fp8.safetensors', 'H3/custom-version.safetensors']) {
    const schemas = h3FixtureSchemas();
    h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [primary, 'Wan/unrelated.safetensors', 'H3/minimax_h3_ref2va_pruned.safetensors', 'H3/FastH3/custom.safetensors']);
    const item = recipe(schemas);
    assert.equal(item.available, true); assert.equal(item.defaults.models.primary, ''); assert.equal(item.setupRequired, true);
    assert.deepEqual(item.models.primary, [primary]);
    assert.throws(() => build({}, schemas), /Select an installed primary/);
    const selected = build({ models: { primary } }, schemas);
    assert.equal(ofType(selected, 'UNETLoader')[0][1].inputs.unet_name, primary);
    assert.equal(selected.settings.steps, 20, 'A candidate name never switches the base sampling settings');
    assert.match(item.compatibilityNote, /filename does not verify compatibility/);
  }
});

test('installed DaSiWa H3 Hybrid Turbo checkpoints remain manual native candidates without changing official defaults or sampling', () => {
  for (const primary of ['H3\\DasiwaMinimaxH3_dasiwaHybridTurboV3_int8.safetensors', 'H3/Turbo/custom.safetensors']) {
    const schemas = h3FixtureSchemas();
    h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [h3FixtureModels.primary, primary,
      'H3/minimax_h3_ref2va_pruned_int8.safetensors', 'H3/minimax_h3_ref2va_turbo.safetensors', 'H3/FastH3/custom.safetensors',
      'H3/minimax_h3_fasth3_turbo.safetensors', 'H3/custom.gguf', 'Wan/wan22Turbo.safetensors', 'unrelated.safetensors']);
    const item = recipe(schemas);
    assert.deepEqual(item.models.primary, [h3FixtureModels.primary, primary]);
    assert.equal(item.defaults.models.primary, h3FixtureModels.primary); assert.equal(item.setupRequired, false);
    assert.match(item.compatibilityNote, /Hybrid\/Turbo/); assert.match(item.compatibilityNote, /does not change this base preset's sampler or step count/);
    assert.match(item.compatibilityNote, /res_multistep\/simple, 20 steps by default/);
    const selected = build({ mode: 'text', models: { primary } }, schemas);
    assert.equal(ofType(selected, 'UNETLoader')[0][1].inputs.unet_name, primary);
    assert.equal(selected.settings.steps, 20); assert.equal(ofType(selected, 'KSamplerSelect')[0][1].inputs.sampler_name, 'res_multistep');
    assert.equal(ofType(selected, 'BasicScheduler')[0][1].inputs.scheduler, 'simple');
    assert.equal(ofType(selected, 'MiniMaxH3ImageToVideo').length, 1); assert.equal(ofType(selected, 'MiniMaxH3ReferenceToVideo').length, 0);
    assert.deepEqual(normalizeWorkflow(selected.graph, schemas).prompt, selected.prompt);
    // A custom-only installation still needs an explicit model choice.
    h3FixtureChoices(schemas, 'UNETLoader', 'unet_name', [primary]);
    assert.equal(recipe(schemas).defaults.models.primary, ''); assert.equal(recipe(schemas).setupRequired, true);
    assert.throws(() => build({}, schemas), /Select an installed primary/);
  }
});

test('H3 text and VAE folders expose custom files by role without claiming unrelated files are H3 components', () => {
  const schemas = h3FixtureSchemas();
  h3FixtureChoices(schemas, 'CLIPLoader', 'clip_name', ['H3/custom-encoder.safetensors', 'unrelated-encoder.safetensors']);
  h3FixtureChoices(schemas, 'VAELoader', 'vae_name', ['H3/custom-video-vae.safetensors', 'H3/custom-audio-vae.safetensors', 'H3/custom-decoder.safetensors', 'unrelated-vae.safetensors']);
  const item = recipe(schemas);
  assert.deepEqual(item.models.textEncoders, ['H3/custom-encoder.safetensors']);
  assert.deepEqual(item.models.vaes, ['H3/custom-video-vae.safetensors']);
  assert.deepEqual(item.models.audioVaes, ['H3/custom-audio-vae.safetensors']);
  assert.equal(item.defaults.models.textEncoder, ''); assert.equal(item.defaults.models.vae, ''); assert.equal(item.defaults.models.audioVae, '');
  assert.throws(() => build({}, schemas), /Select an installed textEncoder/);
  const selected = build({ generateAudio: true, models: { textEncoder: 'H3/custom-encoder.safetensors', vae: 'H3/custom-video-vae.safetensors', audioVae: 'H3/custom-audio-vae.safetensors' } }, schemas);
  assert.equal(selected.settings.models.textEncoder, 'H3/custom-encoder.safetensors');
  assert.deepEqual(normalizeWorkflow(selected.graph, schemas).prompt, selected.prompt);
});

for (const mode of ['text', 'image']) for (const generateAudio of [false, true]) test(`H3 ${mode} / audio ${generateAudio} follows captured native graph and roundtrips`, () => {
  const schemas = h3FixtureSchemas(), sources = mode === 'image' ? { sourceImage: 'awiw_video_inputs/first.png' } : {};
  const result = build({ mode, generateAudio }, schemas, sources);
  const [conditionId, condition] = ofType(result, 'MiniMaxH3ImageToVideo')[0];
  const [modelId] = ofType(result, 'UNETLoader')[0];
  const [sampleId, sample] = ofType(result, 'SamplerCustomAdvanced')[0];
  assert.deepEqual(sample.inputs.latent_image, [conditionId, 1]);
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs, { model: [modelId, 0], conditioning: [conditionId, 0] });
  assert.deepEqual(ofType(result, 'BasicScheduler')[0][1].inputs, { model: [modelId, 0], scheduler: 'simple', steps: 20, denoise: 1 });
  assert.equal(ofType(result, 'KSamplerSelect')[0][1].inputs.sampler_name, 'res_multistep');
  assert.equal(ofType(result, 'CLIPLoader')[0][1].inputs.type, 'minimax');
  assert.equal(condition.inputs.length, 124); assert.equal(condition.inputs.width, 1344); assert.equal(condition.inputs.height, 768);
  assert.equal(ofType(result, 'CLIPTextEncode').length, 0); assert.equal(ofType(result, 'CFGGuider').length, 0);
  assert.equal(ofType(result, 'LoraLoader').length, 0); assert.equal(ofType(result, 'LoraLoaderModelOnly').length, 0);
  assert.equal(ofType(result, 'LoadImage').length, mode === 'image' ? 1 : 0);
  assert.equal(Boolean(condition.inputs.first_frame), mode === 'image');
  assert.equal(condition.inputs.last_frame, undefined);
  assert.deepEqual(ofType(result, 'VAEDecode')[0][1].inputs.samples, [sampleId, 0]);
  const create = ofType(result, 'CreateVideo')[0][1]; assert.equal(create.inputs.fps, 24);
  if (generateAudio) {
    const [audioId, audio] = ofType(result, 'VAEDecodeAudio')[0];
    assert.deepEqual(audio.inputs.samples, [sampleId, 0]); assert.deepEqual(create.inputs.audio, [audioId, 0]);
    assert.equal(result.prompt[audio.inputs.vae[0]].inputs.vae_name, h3FixtureModels.audioVae);
  } else {
    assert.equal(ofType(result, 'VAEDecodeAudio').length, 0); assert.equal(ofType(result, 'VAELoader').length, 1);
    assert.equal(result.settings.models.audioVae, ''); assert.equal(create.inputs.audio, undefined);
  }
  assert.equal(result.durationSeconds, 124 / 24);
  assert.deepEqual(normalizeWorkflow(result.graph, schemas).prompt, result.prompt);
  for (const [linkId, sourceId, outputSlot, targetId, inputSlot, type] of result.graph.links) {
    const source = result.graph.nodes.find(node => node.id === sourceId), target = result.graph.nodes.find(node => node.id === targetId);
    assert.ok(source.outputs[outputSlot].links.includes(linkId)); assert.equal(target.inputs[inputSlot].link, linkId);
    assert.equal(source.outputs[outputSlot].type, type); assert.equal(target.inputs[inputSlot].type, type);
    assert.ok(source.order < target.order);
  }
});

test('H3 first and last frame use independent uploaded files and retain the saved source identity', () => {
  const result = build({ mode: 'image', sourceId: 'first-source', lastSourceId: 'last-source' }, h3FixtureSchemas(), { sourceImage: 'awiw_video_inputs/first.png', lastSourceImage: 'awiw_video_inputs/last.png' });
  const [first, last] = ofType(result, 'LoadImage'), condition = ofType(result, 'MiniMaxH3ImageToVideo')[0][1];
  assert.equal(first[1].inputs.image, 'awiw_video_inputs/first.png'); assert.equal(last[1].inputs.image, 'awiw_video_inputs/last.png');
  assert.deepEqual(condition.inputs.first_frame, [first[0], 0]); assert.deepEqual(condition.inputs.last_frame, [last[0], 0]);
  assert.equal(result.settings.sourceId, 'first-source'); assert.equal(result.settings.lastSourceId, 'last-source');
  assert.deepEqual(normalizeWorkflow(result.graph, h3FixtureSchemas()).prompt, result.prompt);
});

test('H3 audio is optional at decode time and absent dependencies do not break silent sampling', () => {
  for (const missing of ['VAEDecodeAudio', 'CreateVideo.audio', 'audioVae']) {
    const schemas = h3FixtureSchemas();
    if (missing === 'VAEDecodeAudio') delete schemas.VAEDecodeAudio;
    if (missing === 'CreateVideo.audio') delete schemas.CreateVideo.input.optional.audio;
    if (missing === 'audioVae') h3FixtureChoices(schemas, 'VAELoader', 'vae_name', [h3FixtureModels.vae]);
    assert.equal(recipe(schemas).available, true);
    assert.doesNotThrow(() => build({ generateAudio: false }, schemas));
    assert.throws(() => build({ generateAudio: true }, schemas), /audio|audioVae/);
  }
});

test('H3 capability detects missing or incompatible native sockets, sampler and encoder type before submission', () => {
  for (const type of ['MiniMaxH3ImageToVideo', 'BasicGuider', 'BasicScheduler']) {
    const schemas = h3FixtureSchemas(); delete schemas[type];
    assert.equal(recipe(schemas).available, false); assert.ok(recipe(schemas).missingNodes.includes(type));
  }
  const wrong = h3FixtureSchemas(); wrong.MiniMaxH3ImageToVideo.output[1] = 'IMAGE';
  assert.throws(() => build({}, wrong), /MiniMaxH3ImageToVideo/);
  const obsolete = h3FixtureSchemas(); obsolete.BasicGuider.input.required.positive = obsolete.BasicGuider.input.required.conditioning; delete obsolete.BasicGuider.input.required.conditioning;
  assert.throws(() => build({}, obsolete), /BasicGuider/);
  const wrongClip = h3FixtureSchemas(); h3FixtureChoices(wrongClip, 'CLIPLoader', 'type', ['wan', 'ltxv']);
  assert.throws(() => build({}, wrongClip), /CLIPLoader.minimax/);
  const wrongSampler = h3FixtureSchemas(); h3FixtureChoices(wrongSampler, 'KSamplerSelect', 'sampler_name', ['euler']);
  assert.throws(() => build({}, wrongSampler), /res_multistep/);
});

test('H3 frame lattice, trained-range preset, pixel area, fixed playback and unimplemented guidance are enforced', () => {
  for (const settings of [{ frames: 123 }, { frames: 125 }, { frames: 379 }, { width: 1330 }, { height: 1376 }, { width: 1344, height: 800 }, { fps: 25 }, { cfg: 3 }, { negativePrompt: 'blur' }]) {
    assert.throws(() => build(settings), error => ['invalid_video_settings', 'invalid_video_prompt'].includes(error.code));
  }
  assert.doesNotThrow(() => build({ width: 768, height: 1344, frames: 362, fps: 24 }));
  const schemas = h3FixtureSchemas(); schemas.MiniMaxH3ImageToVideo.input.required.width[1].max = 1024;
  assert.throws(() => build({}, schemas), /runtime limits/);
});

test('H3 validates last frame ownership boundary and refuses silently ignored last frames on other profiles', () => {
  for (const lastSourceId of [1, {}, 'x'.repeat(201)]) assert.throws(() => build({ mode: 'image', lastSourceId }), /last frame/);
  assert.throws(() => build({ mode: 'text', lastSourceId: 'last' }), /last frame/);
  assert.throws(() => build({ mode: 'image', lastSourceId: 'last' }, h3FixtureSchemas(), { sourceImage: 'awiw_video_inputs/first.png' }), /last-frame/);
  for (const lastSourceImage of ['C:/secret.png', '../secret.png', '/secret.png', 'x'.repeat(301)]) {
    assert.throws(() => build({ mode: 'image', lastSourceId: 'last' }, h3FixtureSchemas(), { sourceImage: 'awiw_video_inputs/first.png', lastSourceImage }), /last-frame/);
  }
  assert.throws(() => normalizeVideoSettings({ recipeId: 'ltx23', prompt: 'Motion', mode: 'image', lastSourceId: 'last' }, h3FixtureSchemas()), /last frame/);
});

test('unselected ending-image fields in UI drafts do not block Wan, LTX or H3 and disappear from canonical settings', () => {
  for (const recipeId of ['wan22-i2v', 'ltx23', 'minimax-h3']) for (const lastSourceId of ['', null]) {
    const schemas = h3FixtureSchemas(), settings = { recipeId, prompt: 'A paper boat drifts down a quiet stream.', lastSourceId };
    const normalized = normalizeVideoSettings(settings, schemas);
    assert.equal(Object.hasOwn(normalized, 'lastSourceId'), false, `${recipeId}: no selected ending image`);
    const result = compileVideoWorkflow({ settings, schemas, sourceImage: 'awiw_video_inputs/first.png' });
    assert.equal(Object.hasOwn(result.settings, 'lastSourceId'), false);
    if (recipeId === 'minimax-h3') assert.equal(ofType(result, 'MiniMaxH3ImageToVideo')[0][1].inputs.last_frame, undefined);
  }
});

test('H3 CPU-encoder mode preserves full-sequence native decoding and reports memory without a fit guarantee', () => {
  const schemas = h3FixtureSchemas(); delete schemas.VAEDecodeTiled;
  const result = build({ memoryMode: 'conservative' }, schemas);
  assert.equal(ofType(result, 'CLIPLoader')[0][1].inputs.device, 'cpu');
  assert.equal(ofType(result, 'VAEDecode').length, 1); assert.equal(ofType(result, 'VAEDecodeTiled').length, 0);
  const connection = { system: { system: { ram_total: 64 * 1024 ** 3, ram_free: 32 * 1024 ** 3 }, devices: [{ name: 'Test GPU', vram_total: 32 * 1024 ** 3, vram_free: 20 * 1024 ** 3 }] } };
  const catalog = inspectVideoCatalog({ schemas, connection });
  assert.equal(catalog.recommendation.ramBytes, 64 * 1024 ** 3); assert.equal(catalog.recommendation.vramBytes, 32 * 1024 ** 3);
  assert.match(catalog.recipes.find(item => item.family === 'h3').memoryNote, /does not guarantee/);
});

test('H3 explicit native LoRA patches base guider, scheduler and conditioning without automatic Turbo selection', () => {
  const result = build({ loras: [{ name: 'H3/scene-motion.safetensors', strengthModel: .75, strengthClip: .25 }] });
  const [loraId] = ofType(result, 'LoraLoader')[0];
  assert.deepEqual(ofType(result, 'BasicGuider')[0][1].inputs.model, [loraId, 0]);
  assert.deepEqual(ofType(result, 'BasicScheduler')[0][1].inputs.model, [loraId, 0]);
  assert.deepEqual(ofType(result, 'MiniMaxH3ImageToVideo')[0][1].inputs.clip, [loraId, 1]);
  assert.equal(ofType(result, 'BasicScheduler')[0][1].inputs.steps, 20);
  assert.deepEqual(normalizeWorkflow(result.graph, h3FixtureSchemas()).prompt, result.prompt);
});
