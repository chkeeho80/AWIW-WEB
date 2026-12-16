import { expandAutogrowInputs } from './comfy-autogrow-inputs.mjs';
import { patchWirelessInputs, AWIW_WIRELESS_RULES } from '../resources/awiw-comfy-nodes/web/_awiw_core/wireless_autolink.js';
import { fail as appFail } from './app-error.mjs';

const fail = message => appFail(400, message);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);

export function validatePrompt(value) {
  const prompt = plain(value?.prompt) ? value.prompt : value;
  if (!plain(prompt) || !Object.keys(prompt).length || Object.keys(prompt).length > 2000) throw fail('A workflow must contain between 1 and 2,000 nodes.');
  for (const [id, node] of Object.entries(prompt)) {
    if (!/^[\w.-]{1,100}$/.test(id) || !plain(node) || typeof node.class_type !== 'string' || !node.class_type || !plain(node.inputs)) throw fail(`Node ${id} is not an API workflow node.`);
    for (const [name, input] of Object.entries(node.inputs)) {
      if (Array.isArray(input) && input.length === 2 && typeof input[0] === 'string' && Number.isInteger(input[1])) {
        if (!prompt[input[0]] || input[1] < 0) throw fail(`Node ${id}: ${name} points to an unavailable output.`);
      }
    }
  }
  if (JSON.stringify(prompt).length > 3_500_000) throw fail('The workflow is too large.');
  return prompt;
}

// Translate the standard LiteGraph serialization using live Comfy node schemas.
// Unknown graph-only controls fail visibly instead of silently changing execution.
export function normalizeWorkflow(value, schemas = {}) {
  if (!Array.isArray(value?.nodes)) return { prompt: validatePrompt(value), graph: null };
  if (value.definitions?.subgraphs?.length || value.nodes.some(n => n.type === 'Subgraph')) throw fail('This workflow contains subgraphs that this editor cannot translate yet.');
  const links = new Map((value.links || []).map(link => [Array.isArray(link) ? link[0] : link.id, Array.isArray(link) ? { from: link[1], slot: link[2] } : { from: link.origin_id, slot: link.origin_slot }]));
  const prompt = {};
  for (const node of value.nodes) {
    if (node.mode === 2 || ['Note', 'MarkdownNote'].includes(node.type)) continue;
    if (node.mode === 4 || node.type === 'Reroute') throw fail(`Node ${node.id} uses bypass or reroute; reconnect its inputs in this editor before running.`);
    const schema = schemas[node.type];
    if (!schema) throw fail(`Node type ${node.type} is not available in the connected environment.`);
    const inputs = {}, widgets = [...(node.widgets_values || [])]; let widgetIndex = 0;
    const definitions = { ...schema.input?.required, ...schema.input?.optional };
    const order = [...(schema.input_order?.required || Object.keys(schema.input?.required || {})), ...(schema.input_order?.optional || Object.keys(schema.input?.optional || {}))];
    const readControls = (entries, prefix = '') => { for (const [shortName, spec] of entries) {
      const name = prefix + shortName;
      const input = node.inputs?.find(input => input.name === name);
      if (!spec) continue;
      const [type, options = {}] = spec;
      if (type === 'COMFY_AUTOGROW_V3') {
        let expanded;
        try { expanded = expandAutogrowInputs(name, spec, (node.inputs ?? []).filter(input => input.link != null).map(input => input.name)); }
        catch (error) { throw fail(`Node ${node.id}: ${error.message}`); }
        readControls(expanded.map(([inputName, inputSpec]) => [inputName, inputSpec]));
        continue;
      }
      if (type === 'COMFY_DYNAMICCOMBO_V3') {
        const selected = widgets[widgetIndex];
        const option = options.options?.find(option => option.key === selected);
        // Optional hidden compatibility widgets have no serialized value.
        if (!option && !Object.hasOwn(schema.input?.required ?? {}, name) && !prefix) continue;
        if (!option) throw fail(`Node ${node.id}: ${name} has an unsupported selection.`);
        widgetIndex++;
        inputs[name] = selected;
        readControls(Object.entries({ ...option.inputs?.required, ...option.inputs?.optional }), name + '.');
        continue;
      }
      const hasWidget = input?.widget || (!options.forceInput && (Array.isArray(type) || ['STRING', 'INT', 'FLOAT', 'BOOLEAN', 'COMBO', 'VIDEO_EDIT'].includes(type)));
      let widgetValue;
      if (hasWidget) {
        widgetValue = widgets[widgetIndex++];
        if ((options.control_after_generate === true || ['seed', 'noise_seed'].includes(name)) && ['fixed', 'increment', 'decrement', 'randomize'].includes(widgets[widgetIndex])) widgetIndex++;
      }
      if (input?.link != null) {
        const link = links.get(input.link); if (!link) throw fail(`Node ${node.id}: ${name} has a missing link.`);
        inputs[name] = [String(link.from), Number(link.slot)];
      } else if (hasWidget && widgetValue !== undefined) inputs[name] = widgetValue;
      else if (options.default !== undefined) inputs[name] = options.default;
    } };
    readControls(order.map(name => [name, definitions[name]]));
    if (widgetIndex !== widgets.length) throw fail(`Node ${node.id} (${node.type}) has unsupported custom controls. No execution was submitted.`);
    prompt[String(node.id)] = { class_type: node.type, inputs, _meta: { title: node.title || schema.display_name || node.type } };
  }
  // AWIW's editable canvas deliberately omits its wireless execution edges.
  // Resolve them with the same provider selections as the native queue path;
  // explicit/core wires and the original UI graph remain unchanged.
  patchWirelessInputs({ output: prompt, workflow: value });
  for(const [id,node]of Object.entries(prompt))for(const name of Object.keys(schemas[node.class_type]?.input?.required||{})){
    // A missing saved AWIW source must not turn a formerly connected input
    // into an incomplete API prompt. Other native/custom schema behavior stays
    // with the established normalizer and native validation path.
    if(Object.hasOwn(AWIW_WIRELESS_RULES[node.class_type]||{},name)&&node.inputs[name]===undefined)throw fail(`Node ${id}: required input ${name} has no source or saved wireless provider.`);
  }
  return { prompt: validatePrompt(prompt), graph: value };
}

export const RESULT_FILES_VERSION = 2;
export function resultFiles(history) {
  const files = [], seen = new Set();
  const fields = { images: 'images', gifs: 'gifs', videos: 'videos', audio: 'audio', generation_archive_files: 'images', image_preview_images: 'images' };
  for (const [nodeId, output] of Object.entries(history?.outputs || {})) {
    for (const [key, kind] of Object.entries(fields)) {
      for (const item of Array.isArray(output?.[key]) ? output[key] : []) {
        if (!plain(item) || typeof item.filename !== 'string' || !item.filename || /[\\/\0]/.test(item.filename) || item.filename === '..') continue;
        const subfolder = String(item.subfolder || '').replaceAll('\\', '/');
        if (subfolder.startsWith('/') || subfolder.split('/').some(part => part === '..') || subfolder.includes('\0') || /^[a-z]:/i.test(subfolder)) continue;
        const type = item.type || 'output'; if (!['output', 'temp', 'input'].includes(type)) continue;
        const identity = JSON.stringify([nodeId, item.filename, subfolder, type, kind]);
        if (seen.has(identity)) continue;
        seen.add(identity);
        files.push({ nodeId, filename: item.filename, subfolder, type, kind });
      }
    }
  }
  return files;
}
