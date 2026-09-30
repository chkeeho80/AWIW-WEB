import { validatePrompt } from './comfy-workflows.mjs';

const fail = (code, message) => Object.assign(new Error(message), { code, statusCode: 400 });
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const kind = spec => Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0];
const scalar = new Set(['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO']);
const keys = new Set(['checkpoint', 'style', 'lyrics', 'maxDuration', 'seed', 'steps', 'planning', 'format', 'folder']);
const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;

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

function checkValue(type, name, spec, value) {
  const [inputType, options = {}] = spec ?? [];
  const menu = choices(spec);
  if (Array.isArray(menu) && !menu.includes(value)
    || inputType === 'STRING' && typeof value !== 'string'
    || inputType === 'BOOLEAN' && typeof value !== 'boolean'
    || ['INT', 'FLOAT'].includes(inputType) && (typeof value !== 'number' || !Number.isFinite(value)
      || inputType === 'INT' && !Number.isSafeInteger(value)
      || Number.isFinite(options.min) && value < options.min || Number.isFinite(options.max) && value > options.max)) {
    throw fail('incompatible_music_node', `${type}: ${name} is unsupported by the connected ComfyUI.`);
  }
}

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

function schemaInputs(schema, values) {
  const result = [];
  function visit(groups, prefix = '') {
    for (const group of ['required', 'optional']) {
      const fields = groups?.[group] ?? {};
      const order = prefix ? Object.keys(fields) : [...new Set([...(schema.input_order?.[group] ?? []), ...Object.keys(fields)])];
      for (const name of order) {
        const spec = fields[name]; if (!spec) continue;
        const fullName = prefix + name;
        if (spec[0] === 'COMFY_DYNAMICCOMBO_V3') {
          const options = spec[1]?.options ?? [], option = options.find(item => item.key === values[fullName]);
          if (!option) throw fail('incompatible_music_node', `Unsupported ${fullName} selection.`);
          result.push([fullName, [options.map(item => item.key), spec[1]], group]);
          visit(option.inputs, fullName + '.');
        } else result.push([fullName, spec, group]);
      }
    }
  }
  visit(schema.input);
  return result;
}

function outputChoices(schemas) {
  const result = {};
  for (const format of ['flac', 'wav', 'mp3']) {
    for (const type of ['SaveAudioAdvanced', ...({ flac: ['SaveAudio'], wav: ['SaveAudioWAV'], mp3: ['SaveAudioMP3'] }[format])]) {
      const schema = schemas[type], fields = definitions(schema);
      if (!schema?.input || !schema.output_node || !Array.isArray(schema.output)
        || schema.python_module && schema.python_module !== 'comfy_extras.nodes_audio'
        || fields.audio?.[0] !== 'AUDIO' || fields.filename_prefix?.[0] !== 'STRING') continue;
      const inputs = {};
      if (type === 'SaveAudioAdvanced') {
        if (fields.format?.[0] !== 'COMFY_DYNAMICCOMBO_V3') continue;
        const option = fields.format[1]?.options?.find(item => item.key === format);
        if (!option) continue;
        inputs.format = format;
        const nested = { ...option.inputs?.required, ...option.inputs?.optional };
        if (Object.keys(nested).some(name => name !== 'quality')) continue;
        if (nested.quality) inputs['format.quality'] = nested.quality[1]?.default ?? choices(nested.quality)?.[0];
      } else if (fields.quality) inputs.quality = fields.quality[1]?.default ?? choices(fields.quality)?.[0];
      try {
        const all = { audio: ['audio', 0], filename_prefix: 'AWIW/Music/Music', ...inputs };
        const entries = schemaInputs(schema, all);
        if (entries.some(([name, spec, group]) => group === 'required' && !Object.hasOwn(all, name)
          || name !== 'audio' && !scalar.has(kind(spec)))) continue;
        for (const [name, spec] of entries) if (name !== 'audio' && all[name] !== undefined) checkValue(type, name, spec, all[name]);
        result[format] = { type, inputs }; break;
      } catch { /* An unsupported native save schema is not offered. */ }
    }
  }
  return result;
}

function numericLimits(schemas, slots, minimum, maximum) {
  const options = slots.map(([type, name]) => definitions(schemas[type])[name]?.[1] ?? {});
  return { min: Math.max(minimum, ...options.map(item => Number.isFinite(item.min) ? item.min : minimum)),
    max: Math.min(maximum, ...options.map(item => Number.isFinite(item.max) ? item.max : maximum)) };
}

export function inspectMusicCatalog({ schemas = {}, connection = {} } = {}) {
  const missingNodes = Object.keys(CONTRACTS).filter(type => !compatible(type, schemas[type]));
  const formats = Object.keys(outputChoices(schemas));
  if (!formats.length) missingNodes.push('SaveAudio');
  const models = [...new Set((choices(definitions(schemas.CheckpointLoaderSimple).ckpt_name) ?? [])
    .filter(name => typeof name === 'string' && /yue[-_. ]?2/i.test(name) && /\.(safetensors|sft|pt|ckpt)$/i.test(name)))];
  const limits = {
    maxDuration: numericLimits(schemas, [['YuE2GenerateMusic', 'max_duration'], ['EmptyYuE2LatentAudio', 'seconds']], .04, 900),
    steps: numericLimits(schemas, [['KSampler', 'steps']], 1, 10000),
    seed: numericLimits(schemas, [['YuE2GenerateABC', 'seed'], ['YuE2GenerateMusic', 'seed'], ['KSampler', 'seed']], 0, Number.MAX_SAFE_INTEGER),
    styleMaxLength: 10000, lyricsMaxLength: 50000, folderMaxLength: 180,
  };
  const connected = connection.connection === undefined || connection.connection === 'connected';
  return { recipeId: 'yue2', ready: connected && !missingNodes.length && models.length > 0, missingNodes, models, formats, limits,
    defaults: { checkpoint: models.find(name => /(?:^|[\\/])yue2_3b_int8_convrot\.safetensors$/i.test(name)) ?? models[0] ?? '',
      style: '', lyrics: '', maxDuration: 120, seed: 0, steps: 32, planning: 'full', format: formats.includes('flac') ? 'flac' : formats[0] ?? 'flac', folder: '' },
    reason: !connected ? 'Start the selected ComfyUI environment in Launcher.'
      : missingNodes.length ? `Update ComfyUI for compatible native Music nodes: ${missingNodes.join(', ')}.`
        : !models.length ? 'No YuE2 checkpoint is available in this ComfyUI environment. Add a compatible YuE2 checkpoint and refresh.' : '',
  };
}

function normalizeSettings(settings, catalog) {
  if (!plain(settings) || Object.keys(settings).some(key => !keys.has(key))) throw fail('invalid_music_settings', 'Provide the supported Music generation settings.');
  const s = { ...catalog.defaults, ...structuredClone(settings) };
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
  if (!catalog.models.includes(s.checkpoint)) throw fail('music_model_required', 'Select an installed YuE2 checkpoint from the connected environment.');
  return s;
}

function widgetDefault(spec) {
  if (Object.hasOwn(spec[1] ?? {}, 'default')) return structuredClone(spec[1].default);
  if (Array.isArray(choices(spec))) return choices(spec)[0];
  if (spec[0] === 'STRING') return '';
  if (spec[0] === 'BOOLEAN') return false;
  return spec[1]?.min ?? 0;
}

function graphFor(prompt, schemas) {
  const nodes = [], links = [];
  for (const [id, entry] of Object.entries(prompt)) {
    const schema = schemas[entry.class_type], entries = schemaInputs(schema, entry.inputs), inputs = [], widgets_values = [], widgets_values_named = {};
    const known = new Set(entries.map(([name]) => name));
    for (const name of Object.keys(entry.inputs)) if (!known.has(name)) throw fail('incompatible_music_node', `${entry.class_type} no longer accepts ${name}.`);
    for (const [name, spec, group] of entries) {
      const [inputType, options = {}] = spec, value = entry.inputs[name];
      if (group === 'required' && value === undefined) throw fail('incompatible_music_node', `${entry.class_type} requires ${name}.`);
      const widget = !options.forceInput && scalar.has(kind(spec));
      if (widget) {
        const chosen = Array.isArray(value) || value === undefined ? widgetDefault(spec) : value;
        checkValue(entry.class_type, name, spec, chosen);
        widgets_values.push(chosen); widgets_values_named[name] = chosen;
        if (value === undefined) entry.inputs[name] = chosen;
        if (options.control_after_generate) { widgets_values.push('fixed'); widgets_values_named.control_after_generate = 'fixed'; }
      } else if (value !== undefined && !Array.isArray(value)) throw fail('incompatible_music_node', `${entry.class_type}: ${name} needs a connected input.`);
      if (!widget || !options.socketless) inputs.push({ name, type: Array.isArray(inputType) ? 'COMBO' : inputType, link: null, ...(widget ? { widget: { name } } : {}) });
    }
    const index = nodes.length;
    nodes.push({ id: Number(id), type: entry.class_type, title: entry._meta.title,
      pos: [Math.floor(index / 2) * 430, index % 2 * 620], size: [390, entry.class_type.startsWith('YuE2') ? 540 : 310],
      flags: {}, order: index, mode: 0, properties: { 'Node name for S&R': entry.class_type },
      inputs, widgets_values, widgets_values_named,
      outputs: schema.output.map((type, slot) => ({ name: schema.output_name?.[slot] ?? type, type, links: [], slot_index: slot })) });
  }
  const byId = new Map(nodes.map(node => [String(node.id), node]));
  for (const [id, entry] of Object.entries(prompt)) for (const [name, value] of Object.entries(entry.inputs)) {
    if (!Array.isArray(value)) continue;
    const target = byId.get(id), source = byId.get(value[0]), output = source?.outputs[value[1]];
    const inputSlot = target.inputs.findIndex(input => input.name === name), input = target.inputs[inputSlot];
    if (!input || !output || input.type !== output.type || source.order >= target.order) throw fail('invalid_music_graph', `Music workflow connection to ${name} is incompatible.`);
    const linkId = links.length + 1;
    input.link = linkId; output.links.push(linkId);
    links.push([linkId, source.id, value[1], target.id, inputSlot, output.type]);
  }
  return { version: .4, last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups: [], config: {}, extra: { ds: { scale: .65, offset: [50, 50] } } };
}

// Radio uses the same live audio writer and editable graph serialization.
export { graphFor as audioGraphFor, outputChoices as audioOutputChoices };

/** Compile a native, editable Music workflow without a browser or GPU work. */
export function compileMusicWorkflow({ settings, schemas = {}, connection = {}, now = new Date() } = {}) {
  if (!plain(schemas)) throw fail('music_catalog_unavailable', 'Refresh the connected ComfyUI node catalog.');
  const catalog = inspectMusicCatalog({ schemas, connection });
  if (catalog.missingNodes.length) throw fail('music_setup_required', catalog.reason);
  if (connection.connection !== undefined && connection.connection !== 'connected') throw fail('music_offline', catalog.reason);
  const s = normalizeSettings(settings, catalog);
  if (!(now instanceof Date) || !Number.isFinite(now.getTime())) throw fail('invalid_music_output', 'The Music output date is unavailable.');
  const date = [now.getFullYear(), String(now.getMonth() + 1).padStart(2, '0'), String(now.getDate()).padStart(2, '0')].join('-');
  const outputPrefix = s.folder ? `${s.folder}/AWIW_Music` : `AWIW/Music/yue2/${date}/Music`;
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
