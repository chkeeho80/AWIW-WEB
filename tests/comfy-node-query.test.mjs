import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { listComfyNodes, describeComfyNode } from '../backend/comfy-node-query.mjs';

const status = code => error => error.statusCode === code;
const schema = (input = {}, overrides = {}) => ({ display_name: 'Fixture', category: 'image', description: 'Paint a fixture',
  input, output: ['IMAGE'], output_name: ['Result'], output_is_list: [false], ...overrides });

test('node catalog pages deterministically and searches node type, title, category and description', () => {
  const nodes = Object.fromEntries(Array.from({ length: 150 }, (_, index) => [`Node${String(index).padStart(3, '0')}`, schema()]));
  const page = listComfyNodes(nodes);
  assert.deepEqual({ total: page.total, offset: page.offset, limit: page.limit, hasMore: page.hasMore }, { total: 150, offset: 0, limit: 30, hasMore: true });
  assert.equal(page.items[0].classType, 'Node000'); assert.equal(page.items.at(-1).classType, 'Node029');
  assert.equal(listComfyNodes(nodes, { offset: 100, limit: 100 }).items.length, 50);
  assert.deepEqual(listComfyNodes(nodes, { offset: 200 }), { items: [], total: 150, offset: 150, limit: 30, hasMore: false });
  for (const query of ['node001', 'FIXTURE', 'image', 'paint']) assert.ok(listComfyNodes(nodes, { query }).total > 0);
  assert.equal(listComfyNodes(nodes, { query: 'unavailable' }).total, 0);
  assert.equal(listComfyNodes(nodes, { category: 'image' }).total, 150);
  assert.equal(listComfyNodes(nodes, { category: 'video' }).total, 0);
  const entry = listComfyNodes({ Z: schema({}, { description: 'd'.repeat(3000), python_module: 'C:/private/node.py', token: 'secret', extra: 'not projected' }) }).items[0];
  assert.equal(entry.description.length, 500);
  assert.deepEqual(Object.keys(entry), ['classType', 'displayName', 'category', 'description', 'outputNode', 'deprecated', 'experimental']);
});

test('node query rejects invalid fields and accessors without executing caller code', () => {
  let reads = 0;
  const invalidInputs = [null, [], new Date(), Object.create({ query: 'image' }), { unknown: true }, { [Symbol('query')]: 'image' },
    { get query() { reads++; throw new Error('Do not execute'); } }];
  for (const input of invalidInputs) assert.throws(() => listComfyNodes({}, input), status(400));
  for (const input of [{ query: 1 }, { query: 'x'.repeat(201) }, { category: 'x\0y' }, { offset: -1 }, { offset: 0.5 },
    { offset: Infinity }, { limit: 0 }, { limit: 101 }, { limit: '30' }]) assert.throws(() => listComfyNodes({}, input), status(400));
  for (const input of [undefined, {}, { classType: '' }, { classType: 42 }, { classType: 'x\0y' }, { classType: 'x'.repeat(1001) },
    { classType: 'Node', arbitrary: true }, { get classType() { reads++; throw new Error(); } }]) assert.throws(() => describeComfyNode({}, input), status(400));
  assert.equal(reads, 0);
  assert.throws(() => describeComfyNode({}, { classType: 'Missing' }), status(404));
  assert.equal(listComfyNodes({}, Object.assign(Object.create(null), { limit: 10 })).limit, 10);
});

test('selected node projection supports legacy and V3 choices, hidden inputs and scalar defaults', () => {
  const nodes = { Node: schema({ required: {
    image: ['IMAGE'], model: [['folder/model.safetensors', 'second.safetensors'], { default: 'folder/model.safetensors' }],
    sampler: ['COMBO', { options: ['euler', 'heun'], default: 'euler' }], steps: ['INT', { default: 20, min: 1, max: 100, step: 1, forceInput: false }],
    text: ['STRING', { multiline: true, tooltip: 'A prompt', default: 'Paint me', arbitrary: 'discard' }]
  }, optional: { enabled: ['BOOLEAN', { default: false }] }, hidden: { unique_id: 'UNIQUE_ID', prompt: ['PROMPT'] } },
  { input_order: { required: ['steps', 'image', 'model', 'sampler', 'text'] }, output: ['IMAGE', 'CUSTOM_SOCKET'],
    output_name: ['Picture', 'Custom'], output_is_list: [false, true], is_input_list: true, output_node: true, deprecated: true, experimental: true }) };
  const result = describeComfyNode(nodes, { classType: 'Node' });
  assert.deepEqual(result.inputs.required.map(item => item.name), ['steps', 'image', 'model', 'sampler', 'text']);
  assert.deepEqual(result.inputs.required[0], { name: 'steps', type: 'INT', default: 20, min: 1, max: 100, step: 1, forceInput: false });
  assert.deepEqual(result.inputs.required[2].choices, { items: ['folder/model.safetensors', 'second.safetensors'], total: 2, truncated: false });
  assert.deepEqual(result.inputs.required[3].choices.items, ['euler', 'heun']);
  assert.deepEqual(result.inputs.optional[0], { name: 'enabled', type: 'BOOLEAN', default: false });
  assert.deepEqual(result.inputs.hidden, [{ name: 'unique_id', type: 'UNIQUE_ID' }, { name: 'prompt', type: 'PROMPT' }]);
  assert.deepEqual(result.outputs, [{ index: 0, type: 'IMAGE', name: 'Picture', isList: false }, { index: 1, type: 'CUSTOM_SOCKET', name: 'Custom', isList: true }]);
  assert.equal(result.inputIsList, true); assert.equal(result.outputNode, true); assert.equal(result.deprecated, true); assert.equal(result.experimental, true);
  assert.deepEqual(result.compatibility, { status: 'supported', scope: 'schema_projection', requiresRuntimeValidation: true, reasons: [] });
  assert.equal(JSON.stringify(result).includes('discard'), false);
});

test('choice menus and strings stay bounded while private defaults and absolute paths are omitted', () => {
  const menus = Array.from({ length: 350 }, (_, index) => `models/model${index}.safetensors`);
  menus[1] = 'long'.repeat(1000);
  const result = describeComfyNode({ Node: schema({ required: {
    models: [menus], auth_token: ['STRING', { default: 'do-not-share' }], api_key: [['do-not-share']],
    path: [['C:\\private\\model.safetensors', '/root/private', '\\\\host\\share', 'folder/model.safetensors'], { default: 'C:\\private\\model.safetensors' }],
    token_count: ['INT', { default: 20 }]
  } }, { description: 'd'.repeat(3000), private: { token: 'do-not-share' } }) }, { classType: 'Node' });
  const modelMenu = result.inputs.required[0].choices;
  assert.equal(modelMenu.total, 350); assert.equal(modelMenu.items.length, 100); assert.equal(modelMenu.truncated, true);
  assert.equal(modelMenu.items[1].length, 1000); assert.equal(result.description.length, 1000);
  assert.equal(Object.hasOwn(result.inputs.required[1], 'default'), false);
  assert.deepEqual(result.inputs.required[2].choices, { items: [], total: 1, truncated: true });
  assert.deepEqual(result.inputs.required[3].choices.items, ['folder/model.safetensors']);
  assert.equal(Object.hasOwn(result.inputs.required[3], 'default'), false);
  assert.equal(result.inputs.required[4].default, 20);
  assert.equal(JSON.stringify(result).includes('do-not-share'), false);
  assert.equal(JSON.stringify(result).includes('private'), true, 'only the explanatory compatibility message uses this word');
  assert.equal(result.compatibility.status, 'partial');
});

test('dynamic combo descriptions preserve nested native video branches without copying original schemas', async () => {
  const nodes = JSON.parse(await readFile(new URL('./fixtures/comfy-video-schemas.json', import.meta.url), 'utf8'));
  const before = JSON.stringify(nodes);
  const result = describeComfyNode(nodes, { classType: 'SaveVideo' });
  const format = result.inputs.required.find(item => item.name === 'format');
  assert.equal(format.type, 'COMFY_DYNAMICCOMBO_V3');
  assert.ok(format.choices.items.includes('mp4'));
  const mp4 = format.variants.items.find(item => item.key === 'mp4');
  const codec = mp4.inputs.required.find(item => item.name === 'codec');
  const h264 = codec.variants.items.find(item => item.key === 'h264');
  const encoding = h264.inputs.optional.find(item => item.name === 'encoding');
  const crf = encoding.variants.items.find(item => item.key === 're-encode').inputs.required.find(item => item.name === 'crf');
  assert.deepEqual({ type: crf.type, default: crf.default, min: crf.min, max: crf.max }, { type: 'FLOAT', default: 23, min: 0, max: 51 });
  crf.default = 0; format.choices.items[0] = 'mutated';
  assert.equal(JSON.stringify(nodes), before);
  assert.equal(result.compatibility.requiresRuntimeValidation, true);
  assert.equal(JSON.stringify(result).includes('python_module'), false);
});

test('adversarial schema breadth and recursive dynamic definitions produce bounded partial descriptions', () => {
  const loop = ['COMFY_DYNAMICCOMBO_V3', { options: [] }];
  loop[1].options.push({ key: 'again', inputs: { required: { loop } } });
  const many = Object.fromEntries(Array.from({ length: 500 }, (_, index) => [`input${index}`, ['FLOAT']]));
  const result = describeComfyNode({ Node: schema({ required: { recursive: loop, ...many }, optional: many, hidden: many },
    { output: Array(500).fill('IMAGE'), output_name: Array(500).fill('Image') }) }, { classType: 'Node' });
  assert.equal(result.outputs.length, 128);
  const count = values => ['required', 'optional', 'hidden'].reduce((total, group) => total + values[group].reduce((sum, entry) => sum + 1
    + (entry.variants?.items ?? []).reduce((subtotal, variant) => subtotal + count(variant.inputs), 0), 0), 0);
  assert.equal(count(result.inputs), 256);
  assert.equal(result.compatibility.status, 'partial');
  assert.ok(result.compatibility.reasons.some(reason => reason.includes('nesting')));
  assert.ok(result.compatibility.reasons.some(reason => reason.includes('Input')));
  assert.ok(result.compatibility.reasons.some(reason => reason.includes('Output')));
  assert.ok(JSON.stringify(result).length < 100_000);
  const broad = describeComfyNode({ Node: schema({ required: { format: ['COMFY_DYNAMICCOMBO_V3', { options: Array.from({ length: 200 }, (_, index) => ({ key: `choice${index}`, inputs: { required: {} } })) }] } }) }, { classType: 'Node' });
  assert.equal(broad.inputs.required[0].variants.items.length, 20);
  assert.equal(broad.inputs.required[0].choices.items.length, 100);
  assert.equal(broad.inputs.required[0].variants.total, 200);
  assert.equal(broad.inputs.required[0].variants.truncated, true);
});

test('unfamiliar custom syntax is disclosed while opaque socket types remain projectable', () => {
  const result = describeComfyNode({ Node: schema({ required: {
    socket: ['MY_CUSTOM_SOCKET'], unknown: { custom: true }, autogrow: ['COMFY_AUTOGROW_V3', { templates: ['PRIVATE'] }],
    numeric: ['FLOAT', { default: NaN, min: Infinity, step: 0.1, defaultObject: {} }]
  } }) }, { classType: 'Node' });
  assert.equal(result.inputs.required[0].type, 'MY_CUSTOM_SOCKET');
  assert.equal(result.inputs.required[1].type, 'UNKNOWN');
  assert.deepEqual(result.inputs.required[3], { name: 'numeric', type: 'FLOAT', step: 0.1 });
  assert.equal(result.compatibility.status, 'partial');
  assert.ok(result.compatibility.reasons.some(reason => reason.includes('runtime-specific')));
  result.inputs.required[0].name = 'changed';
  assert.equal(describeComfyNode({ Node: schema({ required: { socket: ['MY_CUSTOM_SOCKET'] } }) }, { classType: 'Node' }).inputs.required[0].name, 'socket');
});
