import { fail as appFail } from './app-error.mjs';
const fail = (code, message) => appFail(400, message, code);
const definitions = schema => ({ ...schema?.input?.required, ...schema?.input?.optional });
const choices = spec => Array.isArray(spec?.[0]) ? spec[0] : spec?.[1]?.options;
const kind = spec => Array.isArray(spec?.[0]) ? 'COMBO' : spec?.[0];
const scalar = new Set(['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO', 'VIDEO_EDIT']);

// Serialize Composer API prompts using the connected native node schemas.
// Keep established error codes so existing API consumers retain their diagnostics.
function checkValue(type, name, spec, value) {
  const [inputType, options = {}] = spec ?? [];
  const menu = choices(spec);
  if (Array.isArray(menu) && !menu.includes(value)
    || inputType === 'STRING' && typeof value !== 'string'
    || inputType === 'BOOLEAN' && typeof value !== 'boolean'
    || inputType === 'VIDEO_EDIT' && (!value || typeof value !== 'object' || Array.isArray(value))
    || ['INT', 'FLOAT'].includes(inputType) && (typeof value !== 'number' || !Number.isFinite(value)
      || inputType === 'INT' && !Number.isSafeInteger(value)
      || Number.isFinite(options.min) && value < options.min || Number.isFinite(options.max) && value > options.max)) {
    throw fail('incompatible_music_node', `${type}: ${name} is unsupported by the connected ComfyUI.`);
  }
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
    for (const name of Object.keys(entry.inputs)) if (!known.has(name)) throw fail('incompatible_music_node', `ComfyUI node ${entry.class_type} no longer accepts ${name}.`);
    for (const [name, spec, group] of entries) {
      const [inputType, options = {}] = spec, value = entry.inputs[name];
      if (group === 'required' && value === undefined) throw fail('incompatible_music_node', `ComfyUI node ${entry.class_type} requires ${name}.`);
      const widget = !options.forceInput && scalar.has(kind(spec));
      if (widget) {
        const chosen = Array.isArray(value) || value === undefined ? widgetDefault(spec) : value;
        checkValue(entry.class_type, name, spec, chosen);
        widgets_values.push(chosen); widgets_values_named[name] = chosen;
        if (value === undefined) entry.inputs[name] = chosen;
        if (options.control_after_generate) { widgets_values.push('fixed'); widgets_values_named.control_after_generate = 'fixed'; }
      } else if (value !== undefined && !Array.isArray(value)) throw fail('incompatible_music_node', `ComfyUI node ${entry.class_type}: ${name} needs a connected input.`);
      if (!widget || !options.socketless) inputs.push({ name, type: Array.isArray(inputType) ? 'COMBO' : inputType, link: null, ...(widget ? { widget: { name } } : {}) });
    }
    const index = nodes.length;
    nodes.push({ id: Number(id), type: entry.class_type, title: entry._meta?.title ?? schema.display_name ?? entry.class_type,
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
    if (!input || !output || (input.type !== '*' && input.type !== output.type) || source.order >= target.order) throw fail('invalid_music_graph', `Composer workflow connection to ${name} is incompatible.`);
    const linkId = links.length + 1;
    input.link = linkId; output.links.push(linkId);
    links.push([linkId, source.id, value[1], target.id, inputSlot, output.type]);
  }
  return { version: .4, last_node_id: nodes.length, last_link_id: links.length, nodes, links, groups: [], config: {}, extra: { ds: { scale: .65, offset: [50, 50] } } };
}

export { graphFor, schemaInputs, checkValue, scalar, definitions, choices, kind };
