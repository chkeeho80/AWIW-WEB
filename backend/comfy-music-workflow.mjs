import { validatePrompt } from './comfy-workflows.mjs';
import { withComposerHint } from './comfy-composer-hints.mjs';
import { GENERATION_OUTPUT_FOLDERS } from './generation-output-folders.mjs';
import { audioGraphFor as graphFor, audioOutputChoices as outputChoices, audioCheckValue as checkValue,
  audioDefinitions as definitions, audioChoices as choices, audioKind as kind, audioNumericLimits as numericLimits } from './comfy-audio-workflow.mjs';
import { compileAceMusicWorkflow, inspectAceMusicCatalog } from './comfy-ace-music-workflow.mjs';
import { compileSfxWorkflow, inspectSfxCatalog, SFX_RECIPE } from './comfy-sfx-workflow.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = new Set(['recipeId', 'checkpoint', 'style', 'lyrics', 'maxDuration', 'seed', 'steps', 'planning', 'format', 'folder']);
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
// Only the supported all-in-one checkpoints include all three outputs this
// recipe needs. A YuE2 folder name or a split .pt component is not that model.
const AIO = /(?:^|[\\/])yue2_3b_(?:int8_convrot|bf16)\.safetensors$/i;

// Native contracts verified against ComfyUI's nodes_yue2.py and nodes_audio.py.
// Sampling follows Comfy-Org/workflow_templates/audio_yue2_text2music.json;
// tiled decoding bounds the VAE working set for longer songs.
const CONTRACTS = {
  CheckpointLoaderSimple: { inputs: { ckpt_name: 'COMBO' }, outputs: ['MODEL', 'CLIP', 'VAE'] },
  YuE2GenerateABC: { inputs: { clip: 'CLIP', style: 'STRING', lyrics: 'STRING', seed: 'INT', mode: 'COMBO', max_abc_tokens: 'INT', temperature: 'FLOAT', top_p: 'FLOAT', top_k: 'INT', repetition_penalty: 'FLOAT', penalty_window: 'INT' }, outputs: ['STRING'] },
  YuE2GenerateMusic: { inputs: { clip: 'CLIP', style: 'STRING', lyrics: 'STRING', abc: 'STRING', seed: 'INT', mode: 'COMBO', max_duration: 'FLOAT', temperature: 'FLOAT', top_p: 'FLOAT', top_k: 'INT', repetition_penalty: 'FLOAT' }, optional: { cfg_scale: 'FLOAT' }, outputs: ['CONDITIONING', 'FLOAT'] },
  EmptyYuE2LatentAudio: { inputs: { seconds: 'FLOAT', batch_size: 'INT' }, outputs: ['LATENT'] },
  ConditioningZeroOut: { inputs: { conditioning: 'CONDITIONING' }, outputs: ['CONDITIONING'] },
  KSampler: { inputs: { model: 'MODEL', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO', scheduler: 'COMBO', positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', denoise: 'FLOAT' }, outputs: ['LATENT'] },
  VAEDecodeAudioTiled: { inputs: { samples: 'LATENT', vae: 'VAE', tile_size: 'INT', overlap: 'INT' }, outputs: ['AUDIO'] },
};
const FIXED = {
  YuE2GenerateABC: { max_abc_tokens: 8192, temperature: .7, top_p: .9, top_k: 30, repetition_penalty: 1.005, penalty_window: 100 },
  YuE2GenerateMusic: { temperature: 1, top_p: .95, top_k: 100, repetition_penalty: 1.2 },
  EmptyYuE2LatentAudio: { batch_size: 1 },
  KSampler: { cfg: 1, sampler_name: 'dpm_2', scheduler: 'sgm_uniform', denoise: 1 },
  VAEDecodeAudioTiled: { tile_size: 512, overlap: 64 },
};

function compatible(type, schema) {
  const contract = CONTRACTS[type], fields = definitions(schema);
  if (!schema?.input || !Array.isArray(schema.output)
    || contract.outputs.some((value, index) => schema.output[index] !== value)
    || Object.entries(contract.inputs).some(([name, expected]) => kind(fields[name]) !== expected)
    || Object.entries(contract.optional ?? {}).some(([name, expected]) => fields[name] && kind(fields[name]) !== expected)
    || Object.keys(schema.input.required ?? {}).some(name => !Object.hasOwn(contract.inputs, name) && !Object.hasOwn(contract.optional ?? {}, name))) return false;
  try {
    for (const [name, value] of Object.entries(FIXED[type] ?? {})) checkValue(type, name, fields[name], value);
    if (type === 'YuE2GenerateABC' || type === 'YuE2GenerateMusic') {
      for (const mode of ['full', 'melody']) checkValue(type, 'mode', fields.mode, mode);
    }
    if (type === 'YuE2GenerateMusic' && fields.cfg_scale) {
      checkValue(type, 'cfg_scale', fields.cfg_scale, 1);
      checkValue(type, 'cfg_scale', fields.cfg_scale, 1.01);
    }
    return true;
  } catch { return false; }
}

export function inspectMusicCatalog({ schemas = {}, connection = {} } = {}) {
  const missingNodes = Object.keys(CONTRACTS).filter(type => !compatible(type, schemas[type]));
  const formats = Object.keys(outputChoices(schemas));
  if (!formats.length) missingNodes.push('SaveAudio');
  const models = [...new Set((choices(definitions(schemas.CheckpointLoaderSimple).ckpt_name) ?? [])
    .filter(name => typeof name === 'string' && AIO.test(name)))];
  const limits = {
    maxDuration: numericLimits(schemas, [['YuE2GenerateMusic', 'max_duration'], ['EmptyYuE2LatentAudio', 'seconds']], .04, 900),
    steps: numericLimits(schemas, [['KSampler', 'steps']], 1, 10000),
    seed: numericLimits(schemas, [['YuE2GenerateABC', 'seed'], ['YuE2GenerateMusic', 'seed'], ['KSampler', 'seed']], 0, Number.MAX_SAFE_INTEGER),
    styleMaxLength: 10000, lyricsMaxLength: 50000, folderMaxLength: 180,
  };
  const connected = connection.connection === undefined || connection.connection === 'connected';
  const result = { recipeId: 'yue2', ready: connected && !missingNodes.length && models.length > 0, missingNodes, models, formats, limits,
    defaults: { checkpoint: models.find(name => /(?:^|[\\/])yue2_3b_int8_convrot\.safetensors$/i.test(name)) ?? models[0] ?? '',
      style: '', lyrics: '', maxDuration: 120, seed: 0, steps: 32, planning: 'full', format: formats.includes('flac') ? 'flac' : formats[0] ?? 'flac', folder: '' },
    reason: !connected ? 'Start the selected ComfyUI environment in Launcher.'
      : missingNodes.length ? `Update ComfyUI for compatible native Music nodes: ${missingNodes.join(', ')}.`
        : !models.length ? 'No YuE2 checkpoint is available in this ComfyUI environment. Add a compatible YuE2 checkpoint and refresh.' : '',
    reasonCode: !connected ? 'startEnvironment' : missingNodes.length ? 'musicNodes' : !models.length ? 'musicCheckpoint' : '',
    reasonValues: missingNodes.length ? { nodes: [...missingNodes] } : {},
  };
  return { ...result, recipes: [{ ...result, id: 'yue2', name: 'YuE2', supportsInstrumental: true }, inspectAceMusicCatalog({ schemas, connection }), inspectSfxCatalog({ schemas, connection })] };
}

function normalizeSettings(settings, catalog) {
  if (!plain(settings) || Object.keys(settings).some(key => !keys.has(key))) throw fail('invalid_music_settings', 'Provide the supported Music generation settings.');
  const s = { ...catalog.defaults, ...structuredClone(settings) };
  if (s.recipeId !== undefined && s.recipeId !== 'yue2') throw fail('invalid_music_settings', 'Choose a supported Music engine.');
  for (const [name, maximum] of [['style', catalog.limits.styleMaxLength], ['lyrics', catalog.limits.lyricsMaxLength]]) {
    if (typeof s[name] !== 'string' || s[name].length > maximum || s[name].includes('\0')) throw fail('invalid_music_settings', `Music ${name} must contain at most ${maximum} characters.`);
  }
  if (!s.style.trim()) throw fail('invalid_music_settings', 'Describe the musical style before generating.');
  for (const name of ['maxDuration', 'steps', 'seed']) {
    const { min, max } = catalog.limits[name];
    if (typeof s[name] !== 'number' || !Number.isFinite(s[name]) || name !== 'maxDuration' && !Number.isSafeInteger(s[name]) || s[name] < min || s[name] > max) {
      throw fail('invalid_music_settings', `Music ${name} must be between ${min} and ${max}${name === 'maxDuration' ? '' : ' and a safe integer'}.`);
    }
  }
  if (!['full', 'melody', 'off'].includes(s.planning)) throw fail('invalid_music_settings', 'Choose full, melody, or off planning.');
  if (!catalog.formats.includes(s.format)) throw fail('invalid_music_format', 'Choose an audio format supported by the connected native ComfyUI save nodes.');
  if (typeof s.folder !== 'string' || s.folder.length > catalog.limits.folderMaxLength) throw fail('invalid_music_output', 'Choose a valid Music save subfolder.');
  s.folder = s.folder.replaceAll('\\', '/');
  if (s.folder && s.folder.split('/').some(part => !part || part === '.' || part === '..' || /[<>:"|?*%\x00-\x1f]/.test(part) || /[ .]$/.test(part) || reserved.test(part))) {
    throw fail('invalid_music_output', 'Use a relative Music save subfolder without traversal, reserved names, or formatting tokens.');
  }
  if (!catalog.models.includes(s.checkpoint)) throw withComposerHint(fail('music_model_required', 'Select an installed YuE2 checkpoint from the connected environment.'), { reasonCode: 'musicChooseCheckpoint' });
  return s;
}

// Radio uses the same live audio writer and editable graph serialization.
export { audioGraphFor, audioOutputChoices } from './comfy-audio-workflow.mjs';

/** Compile a native, editable Music workflow without a browser or GPU work. */
export function compileMusicWorkflow({ settings, schemas = {}, connection = {}, sourceAudio, now = new Date() } = {}) {
  if (plain(settings) && settings.recipeId !== undefined && settings.recipeId !== 'yue2') {
    if (settings.recipeId === SFX_RECIPE) return compileSfxWorkflow({ settings, schemas, connection, now });
    if (settings.recipeId !== 'ace-step-1.5') throw fail('invalid_music_settings', 'Choose a supported Music engine.');
    return compileAceMusicWorkflow({ settings, schemas, connection, sourceAudio, now });
  }
  if (!plain(schemas)) throw withComposerHint(fail('music_catalog_unavailable', 'Refresh the connected ComfyUI node catalog.'), { reasonCode: 'refreshCatalog' });
  const catalog = inspectMusicCatalog({ schemas, connection });
  if (catalog.missingNodes.length) throw withComposerHint(fail('music_setup_required', catalog.reason), catalog);
  if (connection.connection !== undefined && connection.connection !== 'connected') throw withComposerHint(fail('music_offline', catalog.reason), catalog);
  const s = normalizeSettings(settings, catalog);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('invalid_music_output', 'The Music output date is unavailable.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const outputPrefix = s.folder ? `${s.folder}/AWIW_Music` : `${GENERATION_OUTPUT_FOLDERS.music}/yue2/${date}/Music`;
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1);
    prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const checkpoint = add('CheckpointLoaderSimple', { ckpt_name: s.checkpoint }, 'YuE2 checkpoint');
  const clip = [checkpoint[0], 1], vae = [checkpoint[0], 2], mode = s.planning === 'melody' ? 'melody' : 'full';
  const text = { clip, style: s.style, lyrics: s.lyrics, seed: s.seed, mode };
  const abc = s.planning === 'off' ? '' : add('YuE2GenerateABC', { ...text, ...FIXED.YuE2GenerateABC }, 'Plan melody and chords');
  const cfg = definitions(schemas.YuE2GenerateMusic).cfg_scale ? { cfg_scale: s.planning === 'off' ? 1.01 : 1 } : {};
  const music = add('YuE2GenerateMusic', { ...text, abc, max_duration: s.maxDuration, ...FIXED.YuE2GenerateMusic, ...cfg }, 'Generate music tokens');
  // The generated duration may be shorter than max_duration; never synthesize
  // the requested ceiling after the model has already ended the song.
  const latent = add('EmptyYuE2LatentAudio', { seconds: [music[0], 1], ...FIXED.EmptyYuE2LatentAudio }, 'Use generated song duration');
  const negative = add('ConditioningZeroOut', { conditioning: music }, 'Zero negative conditioning');
  const sampled = add('KSampler', { model: checkpoint, seed: s.seed, steps: s.steps, ...FIXED.KSampler,
    positive: music, negative, latent_image: latent }, 'Synthesize audio');
  const audio = add('VAEDecodeAudioTiled', { samples: sampled, vae, ...FIXED.VAEDecodeAudioTiled }, 'Decode audio in tiles');
  const saver = outputChoices(schemas)[s.format];
  add(saver.type, { audio, filename_prefix: outputPrefix, ...saver.inputs }, `Save ${s.format.toUpperCase()} audio`);
  const graph = graphFor(prompt, schemas);
  validatePrompt(prompt);
  graph.extra.awiw_composer = { version: 1, kind: 'music', recipeId: 'yue2', settings: structuredClone(s) };
  return { prompt, graph, name: 'AWIW · YuE2 Music', recipeId: 'yue2', settings: s, outputPrefix };
}
