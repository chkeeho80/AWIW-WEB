import { validatePrompt } from './comfy-workflows.mjs';
import { audioGraphFor, audioOutputChoices, audioCheckValue as checkValue, audioDefinitions as definitions,
  audioChoices as choices, audioKind as kind, audioNumericLimits as numericLimits } from './comfy-audio-workflow.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = new Set(['recipeId', 'checkpoint', 'style', 'lyrics', 'maxDuration', 'seed', 'steps', 'format', 'folder',
  'bpm', 'keyscale', 'timesignature', 'language']);
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const RECIPE = 'ace-step-1.5';
// This compiler follows the official ACE-Step 1.5 Turbo all-in-one template.
// Other ACE checkpoints, split files and XL variants need their own contracts.
const AIO = /(?:^|[\\/])ace_step_1\.5_turbo_aio\.safetensors$/i;
const CONTRACTS = {
  CheckpointLoaderSimple: { module: 'nodes', inputs: { ckpt_name: 'COMBO' }, outputs: ['MODEL', 'CLIP', 'VAE'] },
  'TextEncodeAceStepAudio1.5': { module: 'comfy_extras.nodes_ace', inputs: { clip: 'CLIP', tags: 'STRING', lyrics: 'STRING',
    seed: 'INT', bpm: 'INT', duration: 'FLOAT', timesignature: 'COMBO', language: 'COMBO', keyscale: 'COMBO',
    generate_audio_codes: 'BOOLEAN', cfg_scale: 'FLOAT', temperature: 'FLOAT', top_p: 'FLOAT', top_k: 'INT', min_p: 'FLOAT' }, outputs: ['CONDITIONING'] },
  'EmptyAceStep1.5LatentAudio': { module: 'comfy_extras.nodes_ace', inputs: { seconds: 'FLOAT', batch_size: 'INT' }, outputs: ['LATENT'] },
  ModelSamplingAuraFlow: { module: 'comfy_extras.nodes_model_advanced', inputs: { model: 'MODEL', shift: 'FLOAT' }, optional: { sampling: 'COMBO' }, outputs: ['MODEL'] },
  ConditioningZeroOut: { module: 'nodes', inputs: { conditioning: 'CONDITIONING' }, outputs: ['CONDITIONING'] },
  KSampler: { module: 'nodes', inputs: { model: 'MODEL', seed: 'INT', steps: 'INT', cfg: 'FLOAT', sampler_name: 'COMBO', scheduler: 'COMBO',
    positive: 'CONDITIONING', negative: 'CONDITIONING', latent_image: 'LATENT', denoise: 'FLOAT' }, outputs: ['LATENT'] },
  VAEDecodeAudio: { module: 'comfy_extras.nodes_audio', inputs: { samples: 'LATENT', vae: 'VAE' }, outputs: ['AUDIO'] },
};
const FIXED = {
  'TextEncodeAceStepAudio1.5': { generate_audio_codes: true, cfg_scale: 2, temperature: .85, top_p: .9, top_k: 0, min_p: 0 },
  'EmptyAceStep1.5LatentAudio': { batch_size: 1 },
  ModelSamplingAuraFlow: { shift: 3 },
  KSampler: { cfg: 1, sampler_name: 'euler', scheduler: 'simple', denoise: 1 },
};

function compatible(type, schema) {
  const contract = CONTRACTS[type], fields = definitions(schema);
  if (!schema?.input || !Array.isArray(schema.output) || schema.output.length !== contract.outputs.length
    || schema.python_module && schema.python_module !== contract.module
    || contract.outputs.some((value, index) => schema.output[index] !== value)
    || Object.entries(contract.inputs).some(([name, expected]) => kind(fields[name]) !== expected)
    || Object.entries(contract.optional ?? {}).some(([name, expected]) => fields[name] && kind(fields[name]) !== expected)
    || Object.keys(schema.input.required ?? {}).some(name => !Object.hasOwn(contract.inputs, name) && !Object.hasOwn(contract.optional ?? {}, name))) return false;
  try {
    for (const [name, value] of Object.entries(FIXED[type] ?? {})) checkValue(type, name, fields[name], value);
    if (type === 'ModelSamplingAuraFlow' && fields.sampling) checkValue(type, 'sampling', fields.sampling, 'flow');
    if (type === 'EmptyAceStep1.5LatentAudio') checkValue(type, 'seconds', fields.seconds, 120);
    if (type === 'KSampler') {
      checkValue(type, 'seed', fields.seed, 0);
      checkValue(type, 'steps', fields.steps, 8);
    }
    if (type === 'TextEncodeAceStepAudio1.5') {
      for (const [name, value] of Object.entries({ bpm: 120, duration: 120, timesignature: '4', language: 'en', keyscale: 'C major', seed: 0 }))
        checkValue(type, name, fields[name], value);
      for (const name of ['keyscale', 'timesignature', 'language']) {
        const values = choices(fields[name]);
        if (!Array.isArray(values) || !values.length || values.some(value => typeof value !== 'string' || !value || value.length > 100)) return false;
      }
    }
    return true;
  } catch { return false; }
}

export function inspectAceMusicCatalog({ schemas = {}, connection = {} } = {}) {
  const missingNodes = Object.keys(CONTRACTS).filter(type => !compatible(type, schemas[type]));
  const formats = Object.keys(audioOutputChoices(schemas));
  if (!formats.length) missingNodes.push('SaveAudio');
  const available = choices(definitions(schemas.CheckpointLoaderSimple).ckpt_name);
  const models = [...new Set((Array.isArray(available) ? available : [])
    .filter(name => typeof name === 'string' && AIO.test(name)))];
  const text = 'TextEncodeAceStepAudio1.5', fields = definitions(schemas[text]);
  const limits = {
    maxDuration: numericLimits(schemas, [[text, 'duration'], ['EmptyAceStep1.5LatentAudio', 'seconds']], 1, 1000),
    steps: numericLimits(schemas, [['KSampler', 'steps']], 1, 10000),
    seed: numericLimits(schemas, [[text, 'seed'], ['KSampler', 'seed']], 0, Number.MAX_SAFE_INTEGER),
    bpm: numericLimits(schemas, [[text, 'bpm']], 10, 300),
    styleMaxLength: 10000, lyricsMaxLength: 50000, folderMaxLength: 180,
  };
  const connected = connection.connection === undefined || connection.connection === 'connected';
  return { id: RECIPE, recipeId: RECIPE, name: 'ACE-Step 1.5 Turbo', ready: connected && !missingNodes.length && models.length > 0,
    models, missingNodes, formats, limits, supportsInstrumental: true,
    choices: Object.fromEntries(['keyscale', 'timesignature', 'language'].map(name => [name, [...(choices(fields[name]) ?? [])]])),
    defaults: { recipeId: RECIPE, checkpoint: models[0] ?? '', style: '', lyrics: '', maxDuration: 120, seed: 0, steps: 8,
      bpm: 120, keyscale: 'C major', timesignature: '4', language: 'en', format: formats.includes('flac') ? 'flac' : formats[0] ?? 'flac', folder: '' },
    reason: !connected ? 'Start the selected ComfyUI environment in Launcher.'
      : missingNodes.length ? `Update ComfyUI for compatible native ACE-Step 1.5 nodes: ${missingNodes.join(', ')}.`
        : !models.length ? 'No supported ACE-Step 1.5 Turbo all-in-one checkpoint is available. Add ace_step_1.5_turbo_aio.safetensors and refresh.' : '',
  };
}

function normalizeSettings(settings, catalog, schemas) {
  if (!plain(settings) || Object.keys(settings).some(key => !keys.has(key))) throw fail('invalid_music_settings', 'Provide the supported ACE-Step Music generation settings.');
  const s = { ...catalog.defaults, ...structuredClone(settings) };
  if (s.recipeId !== RECIPE) throw fail('invalid_music_settings', 'Choose the supported ACE-Step 1.5 Music engine.');
  for (const [name, maximum] of [['style', catalog.limits.styleMaxLength], ['lyrics', catalog.limits.lyricsMaxLength]]) {
    if (typeof s[name] !== 'string' || s[name].length > maximum || s[name].includes('\0')) throw fail('invalid_music_settings', `Music ${name} must contain at most ${maximum} characters.`);
  }
  if (!s.style.trim()) throw fail('invalid_music_settings', 'Describe the musical style before generating.');
  for (const name of ['maxDuration', 'steps', 'seed', 'bpm']) {
    const { min, max } = catalog.limits[name];
    if (typeof s[name] !== 'number' || !Number.isFinite(s[name]) || name !== 'maxDuration' && !Number.isSafeInteger(s[name]) || s[name] < min || s[name] > max)
      throw fail('invalid_music_settings', `Music ${name} must be between ${min} and ${max}${name === 'maxDuration' ? '' : ' and a safe integer'}.`);
  }
  for (const name of ['keyscale', 'timesignature', 'language']) {
    if (!catalog.choices[name].includes(s[name])) throw fail('invalid_music_settings', `Choose a supported ACE-Step ${name}.`);
  }
  if (!catalog.formats.includes(s.format)) throw fail('invalid_music_format', 'Choose an audio format supported by the connected native ComfyUI save nodes.');
  if (typeof s.folder !== 'string' || s.folder.length > catalog.limits.folderMaxLength) throw fail('invalid_music_output', 'Choose a valid Music save subfolder.');
  s.folder = s.folder.replaceAll('\\', '/');
  if (s.folder && s.folder.split('/').some(part => !part || part === '.' || part === '..' || /[<>:"|?*%\x00-\x1f]/.test(part) || /[ .]$/.test(part) || reserved.test(part)))
    throw fail('invalid_music_output', 'Use a relative Music save subfolder without traversal, reserved names, or formatting tokens.');
  if (!catalog.models.includes(s.checkpoint)) throw fail('music_model_required', 'Select an installed ACE-Step 1.5 Turbo all-in-one checkpoint from the connected environment.');
  const fields = definitions(schemas['TextEncodeAceStepAudio1.5']);
  for (const [name, value] of Object.entries({ seed: s.seed, bpm: s.bpm, duration: s.maxDuration, timesignature: s.timesignature, language: s.language, keyscale: s.keyscale }))
    checkValue('TextEncodeAceStepAudio1.5', name, fields[name], value);
  return s;
}

/** Compile only the native ACE-Step 1.5 Turbo all-in-one contract. No model installation or GPU work. */
export function compileAceMusicWorkflow({ settings, schemas = {}, connection = {}, now = new Date() } = {}) {
  if (!plain(schemas)) throw fail('music_catalog_unavailable', 'Refresh the connected ComfyUI node catalog.');
  const catalog = inspectAceMusicCatalog({ schemas, connection });
  if (catalog.missingNodes.length) throw fail('music_setup_required', catalog.reason);
  if (connection.connection !== undefined && connection.connection !== 'connected') throw fail('music_offline', catalog.reason);
  const s = normalizeSettings(settings, catalog, schemas);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('invalid_music_output', 'The Music output date is unavailable.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const outputPrefix = s.folder ? `${s.folder}/AWIW_Music` : `AWIW/Music/${RECIPE}/${date}/Music`;
  const prompt = {}, add = (class_type, inputs, title) => {
    const id = String(Object.keys(prompt).length + 1);
    prompt[id] = { class_type, inputs, _meta: { title } }; return [id, 0];
  };
  const checkpoint = add('CheckpointLoaderSimple', { ckpt_name: s.checkpoint }, 'ACE-Step 1.5 Turbo checkpoint');
  const clip = [checkpoint[0], 1], vae = [checkpoint[0], 2];
  const positive = add('TextEncodeAceStepAudio1.5', { clip, tags: s.style, lyrics: s.lyrics, seed: s.seed, bpm: s.bpm,
    duration: s.maxDuration, timesignature: s.timesignature, language: s.language, keyscale: s.keyscale,
    ...FIXED['TextEncodeAceStepAudio1.5'] }, 'Encode ACE-Step style, lyrics and audio codes');
  const negative = add('ConditioningZeroOut', { conditioning: positive }, 'Zero negative conditioning');
  const latent = add('EmptyAceStep1.5LatentAudio', { seconds: s.maxDuration, ...FIXED['EmptyAceStep1.5LatentAudio'] }, 'Use requested song duration');
  const model = add('ModelSamplingAuraFlow', { model: checkpoint, ...FIXED.ModelSamplingAuraFlow,
    ...(definitions(schemas.ModelSamplingAuraFlow).sampling ? { sampling: 'flow' } : {}) }, 'ACE-Step flow sampling');
  const sampled = add('KSampler', { model, seed: s.seed, steps: s.steps, ...FIXED.KSampler, positive, negative, latent_image: latent }, 'Synthesize audio');
  const audio = add('VAEDecodeAudio', { samples: sampled, vae }, 'Decode ACE-Step audio');
  const saver = audioOutputChoices(schemas)[s.format];
  add(saver.type, { audio, filename_prefix: outputPrefix, ...saver.inputs }, `Save ${s.format.toUpperCase()} audio`);
  const graph = audioGraphFor(prompt, schemas);
  validatePrompt(prompt);
  graph.extra.awiw_composer = { version: 1, kind: 'music', recipeId: RECIPE, settings: structuredClone(s) };
  return { prompt, graph, name: 'AWIW · ACE-Step 1.5 Music', recipeId: RECIPE, settings: s, outputPrefix };
}
