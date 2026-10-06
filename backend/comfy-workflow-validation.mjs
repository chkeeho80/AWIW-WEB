import { normalizeWorkflow } from './comfy-workflows.mjs';

export const COMFY_WORKFLOW_VALIDATION_LIMITS = Object.freeze({
  nodes: 2000, bytes: 3_500_000, schemaBytes: 32_000_000, depth: 64, properties: 200_000, diagnostics: 100,
});
const own = (value, key) => Object.hasOwn(value, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const link = value => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]);
const label = value => String(value).slice(0, 160);
const reserved = new Set(['__proto__', 'constructor', 'prototype']);

// Inspect descriptors before reading values: direct API callers must not run
// getters or toJSON hooks just by asking for a local report.
function copyJson(value, budget, ancestors = new Set(), depth = 0) {
  if (depth > COMFY_WORKFLOW_VALIDATION_LIMITS.depth) throw new Error('The input nesting is too deep.');
  const add = bytes => {
    budget.bytes += bytes;
    if (budget.bytes > budget.maxBytes) throw new Error('The input exceeds the byte limit.');
  };
  if (++budget.properties > COMFY_WORKFLOW_VALIDATION_LIMITS.properties) throw new Error('The input has too many fields.');
  const stringBytes = text => {
    if (text.length > budget.maxBytes - budget.bytes) throw new Error('The input exceeds the byte limit.');
    return Buffer.byteLength(JSON.stringify(text));
  };
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number') {
    if (typeof value === 'number' && !Number.isFinite(value)) throw new Error('Input numbers must be finite.');
    add(typeof value === 'string' ? stringBytes(value) : Buffer.byteLength(JSON.stringify(value))); return value;
  }
  if (!Array.isArray(value) && !record(value)) throw new Error('Use JSON values and plain objects only.');
  if (ancestors.has(value)) throw new Error('The input contains a circular object reference.');
  const fields = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(fields).some(key => typeof key !== 'string')) throw new Error('Symbol fields are not supported.');
  for (const field of Object.values(fields)) if (field.get || field.set) throw new Error('Accessor fields are not supported.');
  if (Array.isArray(value) && (Object.keys(fields).some(key => key !== 'length' && !/^(0|[1-9]\d*)$/.test(key))
    || Object.keys(fields).length !== value.length + 1)) throw new Error('Use dense JSON arrays only.');
  add(2); ancestors.add(value);
  const result = Array.isArray(value) ? [] : Object.create(null);
  let index = 0;
  for (const [key, field] of Object.entries(fields)) {
    if (Array.isArray(value) && key === 'length') continue;
    if (!field.enumerable) throw new Error('Hidden fields are not supported.');
    if (index++) add(1);
    if (!Array.isArray(value)) add(stringBytes(key) + 1);
    const copied = copyJson(field.value, budget, ancestors, depth + 1);
    Object.defineProperty(result, key, { value: copied, writable: true, enumerable: true, configurable: true });
  }
  ancestors.delete(value); return result;
}

function primitives(type, value) {
  if (type === 'INT' && typeof value === 'number') return { valid: true, value: Math.trunc(value), coerce: !Number.isInteger(value) };
  if (type === 'FLOAT' && typeof value === 'number' || type === 'STRING' && typeof value === 'string'
    || type === 'BOOLEAN' && typeof value === 'boolean') return { valid: true, value };
  if (type === 'BOOLEAN') return { valid: true, value, coerce: true };
  if (type === 'STRING') return { valid: true, value, coerce: true };
  if ((type === 'INT' || type === 'FLOAT') && typeof value === 'boolean') return { valid: true, value: Number(value), coerce: true };
  if ((type === 'INT' || type === 'FLOAT') && typeof value === 'string') {
    const text = value.trim(), digits = '\\d(?:_?\\d)*';
    const pattern = type === 'INT' ? new RegExp(`^[+-]?${digits}$`)
      : new RegExp(`^[+-]?(?:${digits}(?:\\.(?:${digits})?)?|\\.${digits})(?:[eE][+-]?${digits})?$`);
    const number = Number(text.replaceAll('_', ''));
    if (pattern.test(text) && Number.isFinite(number)) return { valid: true, value: number, coerce: true };
  }
  return { valid: false };
}

function types(value) {
  if (Array.isArray(value)) return ['COMBO'];
  return typeof value === 'string' ? value.split(',').map(type => type.trim()).filter(Boolean) : [];
}

// Service admission uses the same safe snapshot before any schema/network read.
// Semantic problems remain report diagnostics after schemas are supplied.
export function snapshotComfyWorkflow(workflow) {
  try {
    const value = copyJson(workflow, { bytes: 0, maxBytes: COMFY_WORKFLOW_VALIDATION_LIMITS.bytes, properties: 0 });
    if (!record(value)) throw new Error('The workflow must be a plain object.');
    const nodes = Array.isArray(value.nodes) ? value.nodes : record(value.prompt) ? value.prompt : value;
    const count = Array.isArray(nodes) ? nodes.length : Object.keys(nodes).length;
    if (!count || count > COMFY_WORKFLOW_VALIDATION_LIMITS.nodes) throw new Error('Use between 1 and 2,000 nodes.');
    return value;
  } catch (cause) { throw Object.assign(new Error(cause.message), { statusCode: 400 }); }
}

/** A bounded, local schema check. Never invokes nodes or submits /prompt. */
export function validateComfyWorkflow(workflow, schemas = {}) {
  const report = { valid: false, format: 'api', nodeCount: 0, outputNodeIds: [], errors: [], warnings: [],
    scope: 'structure-and-schema', nativeValidation: 'not-run', truncated: false };
  let errorCount = 0;
  const diagnose = (severity, code, message, nodeId, input) => {
    if (severity === 'errors') errorCount++;
    if (report.errors.length + report.warnings.length >= COMFY_WORKFLOW_VALIDATION_LIMITS.diagnostics) {
      report.truncated = true;
      if (severity === 'errors' && report.warnings.length) report.warnings.pop();
      else return;
    }
    report[severity].push({ code, message: message.slice(0, 500), ...(nodeId === undefined ? {} : { nodeId: label(nodeId) }),
      ...(input === undefined ? {} : { input: label(input) }) });
  };
  const error = (...args) => diagnose('errors', ...args), warn = (...args) => diagnose('warnings', ...args);
  const finish = () => { report.valid = errorCount === 0; return report; };
  let value, selectedSchemas;
  try {
    value = snapshotComfyWorkflow(workflow);
    report.format = Array.isArray(value?.nodes) ? 'graph' : 'api';
    const nodes = report.format === 'graph' ? value.nodes : record(value?.prompt) ? value.prompt : value;
    if (!record(nodes) && !Array.isArray(nodes)) throw new Error('The workflow must be an API prompt or a supported graph.');
    const entries = report.format === 'graph' ? nodes.map(node => [node?.id, node]) : Object.entries(nodes);
    report.nodeCount = entries.length;
    if (!entries.length || entries.length > COMFY_WORKFLOW_VALIDATION_LIMITS.nodes) throw new Error('Use between 1 and 2,000 nodes.');
    if (!record(schemas)) throw new Error('The node schemas must be a plain object.');
    const descriptors = Object.getOwnPropertyDescriptors(schemas);
    if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string') || Object.values(descriptors).some(field => field.get || field.set)) throw new Error('Node schemas cannot contain accessors or symbols.');
    const budget = { bytes: 0, maxBytes: COMFY_WORKFLOW_VALIDATION_LIMITS.schemaBytes, properties: 0 };
    selectedSchemas = Object.create(null);
    const seen = new Set();
    for (const [rawId, node] of entries) {
      const id = typeof rawId === 'string' || Number.isInteger(rawId) ? String(rawId) : '';
      if (!/^[\w.-]{1,100}$/.test(id) || reserved.has(id) || seen.has(id)) error('invalid_node_id', 'Node IDs must be unique, bounded identifiers.', id);
      seen.add(id);
      if (!record(node)) { error('invalid_node', 'Each workflow node must be a plain object.', id); continue; }
      const type = node[report.format === 'graph' ? 'type' : 'class_type'];
      if (typeof type !== 'string' || !type || type.length > 250) { error('invalid_class_type', 'The node class name is missing or invalid.', id); continue; }
      if (report.format === 'api' && !record(node.inputs)) error('invalid_inputs', 'API node inputs must be a plain object.', id);
      if (report.format === 'graph' && (node.inputs !== undefined && !Array.isArray(node.inputs)
        || node.widgets_values !== undefined && !Array.isArray(node.widgets_values))) error('invalid_graph_node', 'Graph sockets and widget values must be arrays.', id);
      if (descriptors[type]?.value !== undefined && !own(selectedSchemas, type)) selectedSchemas[type] = copyJson(descriptors[type].value, budget);
    }
  } catch (cause) { error('invalid_workflow_input', cause.message); return finish(); }
  if (errorCount) return finish();
  let prompt;
  try {
    // API missing-reference checks are kept below for precise node/input reports.
    if (report.format === 'api') {
      prompt = record(value.prompt) ? value.prompt : value;
      for (const [id, node] of Object.entries(prompt)) for (const [name, input] of Object.entries(node.inputs)) {
        if (Array.isArray(input) && !link(input)) error('invalid_link', 'A link must contain a string node ID and an integer output slot.', id, name);
        else if (link(input) && (!own(prompt, input[0]) || input[1] < 0)) error('missing_link_target', 'The referenced node or output slot is unavailable.', id, name);
      }
      if (errorCount) return finish();
    }
    prompt = normalizeWorkflow(value, selectedSchemas).prompt;
    report.nodeCount = Object.keys(prompt).length;
  } catch (cause) { error('workflow_normalization_failed', cause.message); return finish(); }

  warn('native_validation_not_run', 'Node code, custom validation, file availability, model compatibility and memory feasibility were not checked.');
  warn('all_nodes_checked', 'This report checks every node, including nodes outside an output dependency; native execution may ignore unused nodes.');
  const edges = new Map(Object.entries(prompt).map(([id, node]) => [id, Object.values(node.inputs).filter(link).map(value => value[0])]));
  let unknownOutput = false;
  for (const [id, node] of Object.entries(prompt)) {
    const schema = selectedSchemas[node.class_type];
    if (!record(schema)) { error('missing_node_class', 'The node class is not available in the supplied schemas.', id); unknownOutput = true; continue; }
    if (schema.output_node === true) report.outputNodeIds.push(id);
    else if (schema.output_node !== false) unknownOutput = true;
    if (typeof schema.python_module === 'string' && schema.python_module.startsWith('custom_nodes')) warn('custom_node_validation', 'Custom node constraints or dynamic execution can require native validation.', id);
    const expanded = new Map(), unknownPrefixes = new Set();
    const expand = (groups, prefix = '') => {
      for (const group of ['required', 'optional']) {
        const fields = groups?.[group];
        if (fields !== undefined && !record(fields)) { warn('unknown_input_schema', 'The declared input schema could not be inspected.', id); continue; }
        for (const [shortName, spec] of Object.entries(fields ?? {})) {
          const name = prefix + shortName;
          if (!Array.isArray(spec) || spec.length < 1) { warn('unknown_input_schema', 'The input definition could not be inspected.', id, name); continue; }
          const [type, rawOptions] = spec, options = record(rawOptions) ? rawOptions : {};
          expanded.set(name, { type, options, required: group === 'required' });
          if (type !== 'COMFY_DYNAMICCOMBO_V3') {
            if (typeof type === 'string' && type.startsWith('COMFY_') && type.endsWith('_V3')) {
              unknownPrefixes.add(name); warn('unsupported_dynamic_input', 'This dynamic schema requires native validation.', id, name);
            }
            continue;
          }
          const selected = node.inputs[name];
          if (selected === undefined && group === 'optional') continue;
          if (link(selected)) { unknownPrefixes.add(name); warn('dynamic_selection_linked', 'The selected dynamic branch is not known until execution.', id, name); continue; }
          const choices = Array.isArray(options.options) ? options.options : null;
          if (!choices || choices.some(choice => !record(choice) || !own(choice, 'key'))) {
            unknownPrefixes.add(name); warn('unknown_dynamic_choices', 'The dynamic choices could not be inspected.', id, name); continue;
          }
          const choice = choices.find(option => option.key === selected);
          expanded.set(name, { type: choices.map(option => option.key), options: {}, required: group === 'required' });
          if (choice) expand(choice.inputs, name + '.');
        }
      }
    };
    if (!record(schema.input)) warn('unknown_input_schema', 'The node does not expose an inspectable input schema.', id);
    else expand(schema.input);
    for (const [name, definition] of expanded) {
      if (!own(node.inputs, name)) {
        if (definition.required) error('required_input_missing', 'A declared required input is missing.', id, name);
        continue;
      }
      const { type, options } = definition;
      if (options.lazy) warn('lazy_input', 'Lazy input and execution branch behavior are not evaluated locally.', id, name);
      let input = node.inputs[name];
      if (link(input)) {
        const output = selectedSchemas[prompt[input[0]].class_type]?.output;
        if (!Array.isArray(output)) { warn('unknown_output_schema', 'The linked output schema is unavailable.', id, name); continue; }
        if (input[1] >= output.length) { error('missing_output_slot', 'The linked output slot is not declared by the source node.', id, name); continue; }
        const source = types(output[input[1]]), target = types(type);
        if (!source.length || !target.length || source.includes('*') || target.includes('*') || source.some(type => type.startsWith('COMFY_')) || target.some(type => type.startsWith('COMFY_'))) {
          warn('unverified_link_type', 'The linked type depends on wildcard or runtime constraints.', id, name);
        } else if (source.includes('STRING') && target.includes('COMBO')) {
          warn('linked_combo_value', 'A string link cannot establish the final combo selection locally; native validation is required.', id, name);
        } else if (!source.some(value => target.includes(value))) error('link_type_mismatch', 'The declared source and input types do not overlap.', id, name);
        else if (source.length > 1 || target.length > 1) warn('union_link_type', 'Declared union types overlap, but the runtime value is not known.', id, name);
        continue;
      }
      if (record(input) && own(input, '__value__')) { input = input.__value__; warn('wrapped_input_value', 'The native value wrapper was inspected without executing the node.', id, name); }
      const menu = Array.isArray(type) ? type : type === 'COMBO' && Array.isArray(options.options) ? options.options : null;
      if (menu) {
        if (options.remote || options.image_upload || options.upload) warn('dynamic_combo_inventory', 'Upload or remote choices can change after this schema snapshot.', id, name);
        const selected = options.multiselect && Array.isArray(input) ? input : [input];
        if (selected.some(value => !menu.includes(value))) error('combo_choice_unavailable', 'The value is not a declared combo choice in this schema snapshot.', id, name);
        continue;
      }
      const variants = types(type), primitive = variants.length && variants.every(value => ['INT', 'FLOAT', 'STRING', 'BOOLEAN'].includes(value));
      if (!primitive) { warn('unverified_input_value', 'This input value or custom type requires native validation.', id, name); continue; }
      const candidates = variants.map(value => primitives(value, input));
      const checked = candidates.find(result => result.valid && !result.coerce) ?? candidates.find(result => result.valid);
      if (!checked) { error('invalid_primitive', 'The value does not match a declared primitive input type.', id, name); continue; }
      if (checked.coerce) warn('native_coercion_required', 'The value requires native primitive coercion; explicit typed values are preferred.', id, name);
      if (typeof checked.value === 'number') {
        if (!Number.isFinite(checked.value) || Number.isFinite(options.min) && checked.value < options.min || Number.isFinite(options.max) && checked.value > options.max) error('number_out_of_range', 'The number is outside the declared finite range.', id, name);
        else if (variants.includes('INT') && !Number.isSafeInteger(checked.value)) warn('integer_precision', 'This integer exceeds JavaScript exact integer precision.', id, name);
      }
    }
    for (const [name, input] of Object.entries(node.inputs)) {
      if (expanded.has(name)) continue;
      if (link(input)) {
        const output = selectedSchemas[prompt[input[0]].class_type]?.output;
        if (Array.isArray(output) && input[1] >= output.length) error('missing_output_slot', 'The linked output slot is not declared by the source node.', id, name);
      }
      warn(unknownPrefixes.size && [...unknownPrefixes].some(prefix => name.startsWith(prefix + '.')) ? 'unverified_dynamic_field' : 'undeclared_input',
        'This input is not covered by the inspected schema and requires native validation.', id, name);
    }
  }
  const colors = new Map();
  cycleCheck: for (const id of edges.keys()) {
    if (colors.has(id)) continue;
    const stack = [{ id, next: 0 }]; colors.set(id, 1);
    while (stack.length) {
      const top = stack.at(-1), dependency = edges.get(top.id)[top.next++];
      if (dependency === undefined) { colors.set(top.id, 2); stack.pop(); continue; }
      if (colors.get(dependency) === 1) { error('dependency_cycle', 'The workflow contains a dependency cycle; custom loop execution was not evaluated.', top.id); break cycleCheck; }
      if (!colors.has(dependency)) { colors.set(dependency, 1); stack.push({ id: dependency, next: 0 }); }
    }
  }
  if (!report.outputNodeIds.length) {
    if (unknownOutput) warn('output_node_unverified', 'No output node could be established from the supplied schemas.');
    else error('output_node_required', 'The workflow must contain a declared output node.');
  }
  return finish();
}
