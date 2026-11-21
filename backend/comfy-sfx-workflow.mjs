import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { GENERATION_OUTPUT_FOLDERS } from './generation-output-folders.mjs';
import { audioGraphFor, audioOutputChoices, audioDefinitions as definitions, audioChoices as choices, audioKind as kind, audioNumericLimits as numericLimits } from './comfy-audio-workflow.mjs';

// Sound effects and the air of a place (rain on a street, wind, a café) from words: native ComfyUI Stable Audio 3 Small SFX with
// its T5Gemma text encoder. A music model asked for "rain" made a melody with bars of silence in it; this one makes sound.
// Sampling follows the model card's example (8 steps, CFG 1, a ping-pong sampler — ComfyUI's "lcm" samples the same way).
const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const SFX_RECIPE = 'stable-audio-3-sfx';
const keys = new Set(['recipeId', 'checkpoint', 'textEncoder', 'style', 'maxDuration', 'seed', 'steps', 'format', 'folder']);
const CHECKPOINT = /(?:^|[\\/])stable_audio_3_small_sfx\.safetensors$/i, ENCODER = /(?:^|[\\/])t5gemma_b_b_ul2\.safetensors$/i;
const CONTRACTS = {
  CheckpointLoaderSimple: { inputs: { ckpt_name: 'COMBO' }, outputs: ['MODEL', 'CLIP', 'VAE'] },
  CLIPLoader: { inputs: { clip_name: 'COMBO', type: 'COMBO' }, outputs: ['CLIP'] },
  CLIPTextEncode: { inputs: { text: 'STRING', clip: 'CLIP' }, outputs: ['CONDITIONING'] },
  ConditioningZeroOut: { inputs: { conditioning: 'CONDITIONING' }, outputs: ['CONDITIONING'] },
  EmptyLatentAudio: { inputs: { seconds: 'FLOAT', batch_size: 'INT' }, outputs: ['LATENT'] },
  KSampler: { inputs: { model: 'MODEL', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO', scheduler: 'COMBO', positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', denoise: 'FLOAT' }, outputs: ['LATENT'] },
  VAEDecodeAudio: { inputs: { samples: 'LATENT', vae: 'VAE' }, outputs: ['AUDIO'] },
};
const FIXED = { KSampler: { cfg: 1, sampler_name: 'lcm', scheduler: 'simple', denoise: 1 } };

const fits = (type, schema) => { const contract = CONTRACTS[type], fields = definitions(schema);
  return Boolean(schema?.input && Array.isArray(schema.output) && contract.outputs.every((value, index) => schema.output[index] === value) && Object.entries(contract.inputs).every(([name, expected]) => kind(fields[name]) === expected)); };

export function inspectSfxCatalog({ schemas = {}, connection = {} } = {}) {
  const missingNodes = Object.keys(CONTRACTS).filter(type => !fits(type, schemas[type])), formats = Object.keys(audioOutputChoices(schemas));
  if (!formats.length) missingNodes.push('SaveAudio');
  const loader = definitions(schemas.CLIPLoader), types = choices(loader.type) ?? [];
  if (fits('CLIPLoader', schemas.CLIPLoader) && !types.includes('stable_audio')) missingNodes.push('CLIPLoader(stable_audio)');
  const samplers = choices(definitions(schemas.KSampler).sampler_name) ?? []; if (fits('KSampler', schemas.KSampler) && !samplers.includes('lcm')) missingNodes.push('KSampler(lcm)');
  const models = [...new Set((choices(definitions(schemas.CheckpointLoaderSimple).ckpt_name) ?? []).filter(name => typeof name === 'string' && CHECKPOINT.test(name)))];
  const encoders = [...new Set((choices(loader.clip_name) ?? []).filter(name => typeof name === 'string' && ENCODER.test(name)))];
  const connected = connection.connection === undefined || connection.connection === 'connected';
  const limits = { maxDuration: { ...numericLimits(schemas, [['EmptyLatentAudio', 'seconds']], 1, 1000), max: 120 }, steps: numericLimits(schemas, [['KSampler', 'steps']], 1, 10000),
    seed: numericLimits(schemas, [['KSampler', 'seed']], 0, Number.MAX_SAFE_INTEGER), styleMaxLength: 4000, folderMaxLength: 180 };
  const missing = !models.length ? 'checkpoint' : !encoders.length ? 'encoder' : '';
  return { id: SFX_RECIPE, recipeId: SFX_RECIPE, name: 'Stable Audio 3 SFX', sound: true, ready: connected && !missingNodes.length && !missing, missingNodes, models, encoders, formats, limits,
    defaults: { checkpoint: models[0] ?? '', textEncoder: encoders[0] ?? '', style: '', maxDuration: 30, seed: 0, steps: 8, format: formats.includes('flac') ? 'flac' : formats[0] ?? 'flac', folder: '' },
    reason: !connected ? 'Start the selected ComfyUI environment in Launcher.' : missingNodes.length ? `Update ComfyUI for native Stable Audio 3 nodes: ${missingNodes.join(', ')}.`
      : missing ? 'Stable Audio 3 Small SFX is not installed in this ComfyUI environment. Download it from Model Hub (Stable Audio 3 · Small SFX).' : '',
    reasonCode: !connected ? 'startEnvironment' : missingNodes.length ? 'musicNodes' : missing ? 'musicCheckpoint' : '' };
}

export function compileSfxWorkflow({ settings, schemas = {}, connection = {}, now = new Date() } = {}) {
  if (!plain(schemas)) throw withComposerHint(fail('music_catalog_unavailable', 'Refresh the connected ComfyUI node catalog.'), { reasonCode: 'refreshCatalog' });
  const catalog = inspectSfxCatalog({ schemas, connection }); if (!catalog.ready) throw withComposerHint(fail('music_setup_required', catalog.reason), catalog);
  if (!plain(settings) || Object.keys(settings).some(key => !keys.has(key))) throw fail('invalid_music_settings', 'Provide the supported sound effect settings.');
  const s = { ...catalog.defaults, ...structuredClone(settings), recipeId: SFX_RECIPE };
  if (typeof s.style !== 'string' || !s.style.trim() || s.style.length > catalog.limits.styleMaxLength || s.style.includes('\0')) throw fail('invalid_music_settings', 'Describe the sound in words.');
  s.maxDuration = Math.min(catalog.limits.maxDuration.max, Math.max(1, Number(s.maxDuration) || 30));
  for (const name of ['steps', 'seed']) { const { min, max } = catalog.limits[name]; if (!Number.isSafeInteger(s[name]) || s[name] < min || s[name] > max) throw fail('invalid_music_settings', `Sound ${name} must be between ${min} and ${max}.`); }
  if (!catalog.models.includes(s.checkpoint) || !catalog.encoders.includes(s.textEncoder)) throw fail('music_model_required', 'Select the installed Stable Audio 3 Small SFX files.');
  if (!catalog.formats.includes(s.format)) throw fail('invalid_music_format', 'Choose an audio format the connected ComfyUI saves.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const outputPrefix = `${GENERATION_OUTPUT_FOLDERS.music}/${SFX_RECIPE}/${date}/Sound`;
  const prompt = {}, add = (class_type, inputs, title) => { const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0]; };
  const checkpoint = add('CheckpointLoaderSimple', { ckpt_name: s.checkpoint }, 'Stable Audio 3 Small SFX');
  const clip = add('CLIPLoader', { clip_name: s.textEncoder, type: 'stable_audio', ...(definitions(schemas.CLIPLoader).device ? { device: 'default' } : {}) }, 'T5Gemma text encoder');
  const positive = add('CLIPTextEncode', { text: s.style, clip }, 'Describe the sound');
  const negative = add('ConditioningZeroOut', { conditioning: positive }, 'No negative');
  const latent = add('EmptyLatentAudio', { seconds: s.maxDuration, batch_size: 1 }, 'Length');
  const sampled = add('KSampler', { model: checkpoint, seed: s.seed, steps: s.steps, ...FIXED.KSampler, positive, negative, latent_image: latent }, 'Make the sound');
  const audio = add('VAEDecodeAudio', { samples: sampled, vae: [checkpoint[0], 2] }, 'Decode');
  const saver = audioOutputChoices(schemas)[s.format];
  add(saver.type, { audio, filename_prefix: outputPrefix, ...saver.inputs }, `Save ${s.format.toUpperCase()} audio`);
  const graph = audioGraphFor(prompt, schemas); validatePrompt(prompt);
  graph.extra.awiw_composer = { version: 1, kind: 'music', recipeId: SFX_RECIPE, settings: structuredClone(s) };
  return { prompt, graph, name: 'AWIW · Stable Audio 3 SFX', recipeId: SFX_RECIPE, settings: s, outputPrefix };
}
