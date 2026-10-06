const limits = Object.freeze({ text: 1000, description: 500, choices: 100, inputs: 256, outputs: 128, variants: 20, depth: 3 });
const groups = ['required', 'optional', 'hidden'];
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const text = (value, maximum = limits.text) => typeof value === 'string' ? value.slice(0, maximum) : '';
const field = (value, key) => value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, key)?.value : undefined;
const plain = value => value && typeof value === 'object' && !Array.isArray(value)
  && [Object.prototype, null].includes(Object.getPrototypeOf(value));

function request(value, allowed) {
  try {
    if (!plain(value) || Reflect.ownKeys(value).some(key => typeof key !== 'string' || !allowed.includes(key)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, key), 'value'))) throw new Error();
  } catch { throw fail(400, 'Use a plain node query with supported fields.'); }
  return value;
}

function filter(value, name, maximum = 200) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > maximum || value.includes('\0')) throw fail(400, `Invalid ${name}.`);
  return value.trim();
}

function catalogEntry(classType, schema, descriptionLimit = limits.description) {
  return { classType: text(classType), displayName: text(field(schema, 'display_name')) || text(classType),
    category: text(field(schema, 'category')), description: text(field(schema, 'description'), descriptionLimit),
    outputNode: field(schema, 'output_node') === true, deprecated: field(schema, 'deprecated') === true,
    experimental: field(schema, 'experimental') === true };
}

// Return discovery metadata only; model menus and implementation module paths are
// deliberately left for a bounded, explicitly selected node description.
export function listComfyNodes(schemas, input = {}) {
  request(input, ['query', 'category', 'offset', 'limit']);
  const query = filter(field(input, 'query'), 'query').toLowerCase(), category = filter(field(input, 'category'), 'category');
  const requestedOffset = field(input, 'offset') ?? 0, limit = field(input, 'limit') ?? 30;
  if (!Number.isSafeInteger(requestedOffset) || requestedOffset < 0 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100)
    throw fail(400, 'Use a non-negative integer offset and a limit between 1 and 100.');
  const entries = plain(schemas) ? Object.keys(schemas).sort(compare) : [];
  const matching = entries.filter(classType => {
    const schema = field(schemas, classType);
    if (!plain(schema)) return false;
    if (category && field(schema, 'category') !== category) return false;
    return !query || [classType, field(schema, 'display_name'), field(schema, 'category'), field(schema, 'description')]
      .some(value => typeof value === 'string' && value.toLowerCase().includes(query));
  });
  const total = matching.length, offset = Math.min(requestedOffset, total);
  return { items: matching.slice(offset, offset + limit).map(classType => catalogEntry(classType, field(schemas, classType))),
    total, offset, limit, hasMore: offset + limit < total };
}

const absolutePath = value => typeof value === 'string' && (/^(?:[a-z]:[\\/]|\\\\|\/)/i.test(value) || value.includes('\0'));
const sensitive = name => /(?:password|secret|api[_-]?key|(?:access|auth|bearer)[_-]?token|(?:^|[_-])token$)/i.test(name);
const scalar = value => value === null || typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value)
  || typeof value === 'string' && !absolutePath(value);

function choices(values, context, name, project = value => value) {
  const selected = [];
  let omitted = 0;
  for (let index = 0; index < Math.min(values.length, limits.choices); index++) {
    const value = project(field(values, String(index)));
    if (scalar(value) && !sensitive(name)) {
      selected.push(typeof value === 'string' ? text(value) : value);
      if (typeof value === 'string' && value.length > limits.text) context.reasons.add('Some choice strings are truncated.');
    }
    else omitted++;
  }
  if (omitted) context.reasons.add('Some choice values were omitted because they are private or not scalar.');
  if (values.length > limits.choices) context.reasons.add('Choice menus are truncated.');
  return { items: selected, total: values.length, truncated: values.length > selected.length };
}

function inputEntry(name, spec, context, depth) {
  const entry = { name: text(name), type: 'UNKNOWN' };
  const type = Array.isArray(spec) ? field(spec, '0') : typeof spec === 'string' ? spec : undefined;
  const options = Array.isArray(spec) && plain(field(spec, '1')) ? field(spec, '1') : {};
  if (Array.isArray(type)) { entry.type = 'COMBO'; entry.choices = choices(type, context, name); }
  else if (typeof type === 'string' && type) entry.type = text(type);
  else context.reasons.add('Some input definitions use unsupported schema syntax.');
  const defaultValue = field(options, 'default');
  if (defaultValue !== undefined && scalar(defaultValue) && !sensitive(name)) {
    entry.default = typeof defaultValue === 'string' ? text(defaultValue) : defaultValue;
    if (typeof defaultValue === 'string' && defaultValue.length > limits.text) context.reasons.add('Some default strings are truncated.');
  }
  for (const key of ['min', 'max', 'step']) if (typeof field(options, key) === 'number' && Number.isFinite(field(options, key))) entry[key] = field(options, key);
  for (const key of ['forceInput', 'multiline']) if (typeof field(options, key) === 'boolean') entry[key] = field(options, key);
  if (typeof field(options, 'tooltip') === 'string') entry.description = text(field(options, 'tooltip'));
  if (entry.type === 'COMBO' && !entry.choices) {
    const values = field(options, 'options');
    if (Array.isArray(values)) entry.choices = choices(values, context, name);
    else context.reasons.add('Some combo definitions do not expose a scalar choice menu.');
  }
  if (entry.type === 'COMFY_DYNAMICCOMBO_V3') {
    const variants = field(options, 'options');
    if (!Array.isArray(variants)) context.reasons.add('Some dynamic controls do not expose variants.');
    else {
      entry.choices = choices(variants, context, name, variant => field(variant, 'key'));
      entry.variants = { items: [], total: variants.length, truncated: false };
      if (depth >= limits.depth) context.reasons.add('Dynamic control nesting is truncated.');
      else for (let index = 0; index < Math.min(variants.length, limits.variants); index++) {
        if (context.remainingVariants-- <= 0) { context.reasons.add('Dynamic control variants are truncated.'); break; }
        const variant = field(variants, String(index)), key = field(variant, 'key');
        if (!scalar(key) || sensitive(name)) { context.reasons.add('Some dynamic variant keys were omitted.'); continue; }
        entry.variants.items.push({ key: typeof key === 'string' ? text(key) : key,
          inputs: inputGroups(field(variant, 'inputs'), undefined, context, depth + 1) });
      }
      entry.variants.truncated = variants.length > entry.variants.items.length;
      if (entry.variants.truncated) context.reasons.add('Dynamic control variants are truncated.');
    }
  } else if (entry.type.startsWith('COMFY_')) context.reasons.add('Some custom control schema types require runtime-specific interpretation.');
  return entry;
}

function inputGroups(definitions, order, context, depth = 0) {
  const result = { required: [], optional: [], hidden: [] };
  for (const group of groups) {
    const values = field(definitions, group);
    if (!plain(values)) { if (values !== undefined) context.reasons.add('Some input groups use unsupported schema syntax.'); continue; }
    const declared = field(order, group);
    const names = [...new Set([...(Array.isArray(declared) ? declared.filter(value => typeof value === 'string' && Object.hasOwn(values, value)) : []), ...Object.keys(values)])];
    for (const name of names) {
      if (context.remaining-- <= 0) { context.reasons.add('Input definitions are truncated.'); break; }
      result[group].push(inputEntry(name, field(values, name), context, depth));
    }
  }
  return result;
}

export function describeComfyNode(schemas, input = {}) {
  request(input, ['classType']);
  const classType = filter(field(input, 'classType'), 'classType', limits.text);
  if (!classType) throw fail(400, 'Choose a node classType.');
  const schema = field(schemas, classType);
  if (!plain(schema)) throw fail(404, 'The node is not available in this ComfyUI environment.');
  const context = { remaining: limits.inputs, remainingVariants: 100, reasons: new Set() };
  const result = { ...catalogEntry(classType, schema, limits.text),
    inputs: inputGroups(field(schema, 'input'), field(schema, 'input_order'), context), outputs: [] };
  const outputs = field(schema, 'output');
  if (Array.isArray(outputs)) {
    for (let index = 0; index < Math.min(outputs.length, limits.outputs); index++) {
      const type = field(outputs, String(index));
      result.outputs.push({ index, type: text(type) || 'UNKNOWN',
        name: text(field(field(schema, 'output_name'), String(index))) || text(type) || `Output ${index}`,
        isList: field(field(schema, 'output_is_list'), String(index)) === true });
      if (typeof type !== 'string') context.reasons.add('Some output definitions use unsupported schema syntax.');
    }
    if (outputs.length > limits.outputs) context.reasons.add('Output definitions are truncated.');
  } else if (outputs !== undefined) context.reasons.add('Output definitions use unsupported schema syntax.');
  if (typeof field(schema, 'is_input_list') === 'boolean') result.inputIsList = field(schema, 'is_input_list');
  result.compatibility = { status: context.reasons.size ? 'partial' : 'supported', scope: 'schema_projection',
    requiresRuntimeValidation: true, reasons: [...context.reasons] };
  return result;
}
