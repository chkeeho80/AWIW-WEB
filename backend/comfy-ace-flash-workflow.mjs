import { isObject as plain } from './plain-values.mjs';
import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { datedOutputFolder } from '../shared/generation-output-folders.js';
import { ACE_MUSIC } from '../shared/music-engine-drafts.js';
import { audioGraphFor, audioOutputChoices, audioCheckValue as checkValue, audioDefinitions as definitions, audioChoices as choices,
  audioKind as kind, audioNumericLimits as numericLimits, musicFolder } from './comfy-audio-workflow.mjs';
import { fail as appFail } from './app-error.mjs';

// New songs and instrumentals by ACE Music V1 Flash on ComfyUI's own nodes, as the maker's workflow does it: a plan and a score
// first, then the music they describe. Tempo and key are said in the style; the model keeps to them loosely, so they are no settings.
const fail = (code, message) => appFail(400, message, code);
const RECIPE = ACE_MUSIC.id, FILE = 'ace_music_v1_flash_int8_convrot.safetensors';
const keys = new Set(['recipeId', 'checkpoint', 'style', 'lyrics', 'maxDuration', 'seed', 'steps', 'format', 'folder', 'taskType']);
const AIO = /(?:^|[\\/])ace_music_v1_flash[\w.-]*\.safetensors$/i;
const CONTRACTS = {
  CheckpointLoaderSimple: { inputs: { ckpt_name: 'COMBO' }, outputs: ['MODEL', 'CLIP', 'VAE'] },
  AceMusicFlashGenerateABC: { inputs: { clip: 'CLIP', caption: 'STRING', lyrics: 'STRING', duration: 'FLOAT', seed: 'INT', max_abc_tokens: 'INT' }, outputs: ['STRING', 'STRING'] },
  TextEncodeAceMusicFlash: { inputs: { clip: 'CLIP', caption: 'STRING', lyrics: 'STRING', duration: 'FLOAT', seed: 'INT', use_abc: 'BOOLEAN', abc: 'STRING' }, outputs: ['CONDITIONING', 'FLOAT'] },
  EmptyAceMusicFlashLatentAudio: { inputs: { seconds: 'FLOAT', batch_size: 'INT' }, outputs: ['LATENT'] },
  ConditioningZeroOut: { inputs: { conditioning: 'CONDITIONING' }, outputs: ['CONDITIONING'] },
  KSampler: { inputs: { model: 'MODEL', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO', scheduler: 'COMBO', positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', denoise: 'FLOAT' }, outputs: ['LATENT'] },
  VAEDecodeAudio: { inputs: { samples: 'LATENT', vae: 'VAE' }, outputs: ['AUDIO'] },
};
const SCORE = { abc_temperature: .7, abc_top_k: 30, abc_top_p: .9, abc_repetition_penalty: 1.005, abc_penalty_window: 100, loop_depth: 2 };
const FIXED = {
  AceMusicFlashGenerateABC: { max_abc_tokens: 8192, ...SCORE },
  TextEncodeAceMusicFlash: { use_abc: false, music_temperature: 1, music_top_k: 100, music_top_p: .95, music_repetition_penalty: 1.2, music_penalty_window: 50, ...SCORE },
  EmptyAceMusicFlashLatentAudio: { batch_size: 1 },
  KSampler: { cfg: 1, sampler_name: 'ab3', scheduler: 'simple', denoise: 1 },
};
const PLAN = { plan_mode: 'generate', 'plan_mode.plan_temperature': 1, 'plan_mode.plan_top_k': 30, 'plan_mode.plan_top_p': .9, 'plan_mode.plan_repetition_penalty': 1, 'plan_mode.plan_penalty_window': 0 };

function fits(type, schema) {
  const contract = CONTRACTS[type], fields = definitions(schema);
  if (!schema?.input || !Array.isArray(schema.output) || contract.outputs.some((value, index) => schema.output[index] !== value)
    || Object.entries(contract.inputs).some(([name, expected]) => kind(fields[name]) !== expected)
    || Object.keys(schema.input.required ?? {}).some(name => !Object.hasOwn(contract.inputs, name))) return false;
  const modes = fields.plan_mode?.[1]?.options?.map(option => option.key) ?? [];
  if ((type === 'AceMusicFlashGenerateABC' || type === 'TextEncodeAceMusicFlash') && !modes.includes(type === 'TextEncodeAceMusicFlash' ? 'use supplied plan' : 'generate')) return false;
  try { for (const [name, value] of Object.entries(FIXED[type] ?? {})) checkValue(type, name, fields[name], value); return true; } catch { return false; }
}

export function inspectAceFlashCatalog({ schemas = {}, connection = {} } = {}) {
  const missingNodes = Object.keys(CONTRACTS).filter(type => !fits(type, schemas[type])), formats = Object.keys(audioOutputChoices(schemas));
  if (!formats.length) missingNodes.push('SaveAudio');
  const models = [...new Set((choices(definitions(schemas.CheckpointLoaderSimple).ckpt_name) ?? []).filter(name => typeof name === 'string' && AIO.test(name)))];
  const connected = connection.connection === undefined || connection.connection === 'connected', text = 'TextEncodeAceMusicFlash';
  return { id: RECIPE, recipeId: RECIPE, name: ACE_MUSIC.name, ready: connected && !missingNodes.length && models.length > 0, models, missingNodes, formats, supportsInstrumental: true,
    limits: { maxDuration: numericLimits(schemas, [[text, 'duration'], ['EmptyAceMusicFlashLatentAudio', 'seconds']], 1, 600), steps: numericLimits(schemas, [['KSampler', 'steps']], 1, 10000),
      seed: numericLimits(schemas, [[text, 'seed'], ['KSampler', 'seed']], 0, Number.MAX_SAFE_INTEGER), styleMaxLength: 10000, lyricsMaxLength: 50000, folderMaxLength: 180 },
    defaults: { recipeId: RECIPE, checkpoint: models[0] ?? '', style: '', lyrics: '', maxDuration: 120, seed: 0, steps: ACE_MUSIC.steps, format: formats.includes('flac') ? 'flac' : formats[0] ?? 'flac', folder: '' },
    reason: !connected ? 'Start the selected ComfyUI environment in Launcher.' : missingNodes.length ? `Update ComfyUI for compatible native Music nodes: ${missingNodes.join(', ')}.`
      : !models.length ? `ACE Music V1 Flash is not installed in this ComfyUI environment. Add ${FILE} and refresh.` : '',
    reasonCode: !connected ? 'startEnvironment' : missingNodes.length ? 'musicNodes' : !models.length ? 'aceMusicCheckpoint' : '',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : { filename: FILE } };
}

function normalize(settings, catalog) {
  if (!plain(settings) || Object.keys(settings).some(key => !keys.has(key)) || settings.taskType !== undefined && settings.taskType !== 'text2music') throw fail('invalid_music_settings', 'Provide the supported Music generation settings.');
  const { taskType, ...given } = structuredClone(settings), s = { ...catalog.defaults, ...given };
  for (const [name, most] of [['style', catalog.limits.styleMaxLength], ['lyrics', catalog.limits.lyricsMaxLength]])
    if (typeof s[name] !== 'string' || s[name].length > most || s[name].includes('\0')) throw fail('invalid_music_settings', `Music ${name} must contain at most ${most} characters.`);
  if (!s.style.trim()) throw fail('invalid_music_settings', 'Describe the musical style before generating.');
  for (const name of ['maxDuration', 'steps', 'seed']) { const { min, max } = catalog.limits[name];
    if (typeof s[name] !== 'number' || !Number.isFinite(s[name]) || name !== 'maxDuration' && !Number.isSafeInteger(s[name]) || s[name] < min || s[name] > max)
      throw fail('invalid_music_settings', `Music ${name} must be between ${min} and ${max}${name === 'maxDuration' ? '' : ' and a safe integer'}.`); }
  if (!catalog.formats.includes(s.format)) throw fail('invalid_music_format', 'Choose an audio format supported by the connected native ComfyUI save nodes.');
  s.folder = musicFolder(s.folder, catalog.limits.folderMaxLength);
  if (!catalog.models.includes(s.checkpoint)) throw withComposerHint(fail('music_model_required', catalog.reason || 'Select an installed ACE Music V1 Flash checkpoint from the connected environment.'), catalog.reason ? catalog : { reasonCode: 'aceMusicChooseCheckpoint' });
  return s;
}

export function compileAceFlashWorkflow({ settings, schemas = {}, connection = {}, now = new Date() } = {}) {
  if (!plain(schemas)) throw withComposerHint(fail('music_catalog_unavailable', 'Refresh the connected ComfyUI node catalog.'), { reasonCode: 'refreshCatalog' });
  const catalog = inspectAceFlashCatalog({ schemas, connection });
  if (catalog.missingNodes.length) throw withComposerHint(fail('music_setup_required', catalog.reason), catalog);
  if (connection.connection !== undefined && connection.connection !== 'connected') throw withComposerHint(fail('music_offline', catalog.reason), catalog);
  const s = normalize(settings, catalog), outputPrefix = s.folder ? `${s.folder}/AWIW_Music` : `${datedOutputFolder('music', RECIPE, now)}/Music`;
  const prompt = {}, add = (class_type, inputs, title) => { const id = String(Object.keys(prompt).length + 1); prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0]; };
  const checkpoint = add('CheckpointLoaderSimple', { ckpt_name: s.checkpoint }, 'ACE Music V1 Flash checkpoint');
  const text = { clip: [checkpoint[0], 1], caption: s.style, lyrics: /^\s*\[instrumental\]\s*$/i.test(s.lyrics) ? '' : s.lyrics, duration: s.maxDuration, seed: s.seed };
  const score = add('AceMusicFlashGenerateABC', { ...text, ...PLAN, ...FIXED.AceMusicFlashGenerateABC }, 'Plan melody and chords');
  const music = add('TextEncodeAceMusicFlash', { ...text, plan_mode: 'use supplied plan', 'plan_mode.plan': [score[0], 1], abc: score, ...FIXED.TextEncodeAceMusicFlash }, 'Generate music tokens');
  const latent = add('EmptyAceMusicFlashLatentAudio', { seconds: [music[0], 1], ...FIXED.EmptyAceMusicFlashLatentAudio }, 'Use generated song duration');
  const negative = add('ConditioningZeroOut', { conditioning: music }, 'Zero negative conditioning');
  const sampled = add('KSampler', { model: checkpoint, seed: s.seed, steps: s.steps, ...FIXED.KSampler, positive: music, negative, latent_image: latent }, 'Synthesize audio');
  const audio = add('VAEDecodeAudio', { samples: sampled, vae: [checkpoint[0], 2] }, 'Decode audio');
  const saver = audioOutputChoices(schemas)[s.format];
  add(saver.type, { audio, filename_prefix: outputPrefix, ...saver.inputs }, `Save ${s.format.toUpperCase()} audio`);
  const graph = audioGraphFor(prompt, schemas); validatePrompt(prompt);
  graph.extra.awiw_composer = { version: 1, kind: 'music', recipeId: RECIPE, settings: structuredClone(s) };
  return { prompt, graph, name: 'AWIW · ACE Music', recipeId: RECIPE, settings: s, outputPrefix };
}
