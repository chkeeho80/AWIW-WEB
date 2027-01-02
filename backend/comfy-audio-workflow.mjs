import { fail } from './app-error.mjs';
import { graphFor, schemaInputs, checkValue, scalar, definitions, choices, kind } from './comfy-composer-graph.mjs';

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

const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
/** A chosen folder below the output one, or why it cannot be saved in. */
export function musicFolder(value, most) {
  if (typeof value !== 'string' || value.length > most) throw fail(400, 'Choose a valid Music save subfolder.', 'invalid_music_output');
  const folder = value.replaceAll('\\', '/');
  if (folder && folder.split('/').some(part => !part || part === '.' || part === '..' || /[<>:"|?*%\x00-\x1f]/.test(part) || /[ .]$/.test(part) || reserved.test(part)))
    throw fail(400, 'Use a relative Music save subfolder without traversal, reserved names, or formatting tokens.', 'invalid_music_output');
  return folder;
}

export { graphFor as audioGraphFor, outputChoices as audioOutputChoices,
  checkValue as audioCheckValue, definitions as audioDefinitions, choices as audioChoices,
  kind as audioKind, numericLimits as audioNumericLimits };
