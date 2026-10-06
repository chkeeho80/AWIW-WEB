import test from 'node:test';
import assert from 'node:assert/strict';
import { validateComfyWorkflow, snapshotComfyWorkflow, COMFY_WORKFLOW_VALIDATION_LIMITS } from '../backend/comfy-workflow-validation.mjs';

const schemas = () => ({
  Image: { input: { required: { seed: ['INT', { min: 0, max: 10 }], caption: ['STRING'], enabled: ['BOOLEAN'], strength: ['FLOAT', { min: 0, max: 1 }] } }, output: ['IMAGE', 'STRING'], output_node: false },
  Save: { input: { required: { image: ['IMAGE'] }, optional: { format: ['COMBO', { options: ['png', 'webp'] }] } }, output: [], output_node: true },
});
const workflow = () => ({
  '1': { class_type: 'Image', inputs: { seed: 2, caption: 'sunlight', enabled: true, strength: 0.7 } },
  '2': { class_type: 'Save', inputs: { image: ['1', 0], format: 'png' } },
});
const has = (report, code, group = 'errors') => report[group].some(issue => issue.code === code);

test('valid API report establishes outputs without claiming native validation or returning workflow/model inventories', () => {
  const input = workflow(), types = schemas(), report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, true);
  assert.equal(report.format, 'api'); assert.equal(report.nodeCount, 2);
  assert.deepEqual(report.outputNodeIds, ['2']);
  assert.equal(report.scope, 'structure-and-schema'); assert.equal(report.nativeValidation, 'not-run');
  assert.ok(has(report, 'native_validation_not_run', 'warnings'));
  assert.ok(has(report, 'all_nodes_checked', 'warnings'));
  report.outputNodeIds.push('changed'); report.warnings[0].message = 'changed';
  assert.deepEqual(validateComfyWorkflow(input, types).outputNodeIds, ['2']);
  assert.equal(input['1'].inputs.caption, 'sunlight');
  assert.ok(!JSON.stringify(report).includes('sunlight'));
});

test('API envelope is supported and input/result graphs are detached', () => {
  const original = { prompt: workflow(), extra_data: { notes: ['original'] } }, copy = snapshotComfyWorkflow(original);
  original.prompt['1'].inputs.caption = 'changed'; original.extra_data.notes[0] = 'changed';
  assert.equal(copy.prompt['1'].inputs.caption, 'sunlight'); assert.equal(copy.extra_data.notes[0], 'original');
  assert.equal(validateComfyWorkflow(copy, schemas()).valid, true);
});

test('required fields, missing node classes and slot/type mismatches identify the affected node and input', () => {
  const input = workflow(), types = schemas(); delete input['1'].inputs.seed;
  input['2'].inputs.image = ['1', 1];
  let report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'required_input_missing')); assert.ok(has(report, 'link_type_mismatch'));
  assert.deepEqual(report.errors.find(issue => issue.code === 'required_input_missing'), {
    code: 'required_input_missing', message: 'A declared required input is missing.', nodeId: '1', input: 'seed',
  });
  input['2'].inputs.image = ['1', 12]; report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'missing_output_slot'));
  delete types.Image; report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'missing_node_class')); assert.ok(has(report, 'unknown_output_schema', 'warnings'));
});

test('missing references and malformed links fail before normalization with bounded diagnostics', () => {
  for (const [value, code] of [[['missing', 0], 'missing_link_target'], [['1', -1], 'missing_link_target'], [[1, 0], 'invalid_link'], [['1', 0, 1], 'invalid_link'], [['1', 0.1], 'invalid_link']]) {
    const input = workflow(); input['2'].inputs.image = value;
    const report = validateComfyWorkflow(input, schemas());
    assert.equal(report.valid, false); assert.ok(has(report, code)); assert.equal(report.errors[0].input, 'image');
  }
});

test('primitive coercible values warn, invalid values and determinable out-of-range numbers fail', () => {
  const input = workflow(); input['1'].inputs.seed = '3'; input['1'].inputs.strength = '.5';
  input['1'].inputs.enabled = 'false'; input['1'].inputs.caption = 123;
  let report = validateComfyWorkflow(input, schemas());
  assert.equal(report.valid, true); assert.equal(report.warnings.filter(issue => issue.code === 'native_coercion_required').length, 4);
  input['1'].inputs.seed = '100'; input['1'].inputs.strength = 'not a number';
  report = validateComfyWorkflow(input, schemas());
  assert.ok(has(report, 'number_out_of_range')); assert.ok(has(report, 'invalid_primitive'));
  input['1'].inputs.seed = 2.5; input['1'].inputs.strength = 0.5;
  report = validateComfyWorkflow(input, schemas());
  assert.equal(report.valid, true); assert.ok(has(report, 'native_coercion_required', 'warnings'));
  for (const [name, value] of [['seed', '_3'], ['seed', '3.0'], ['strength', '0x01']]) {
    const invalid = workflow(); invalid['1'].inputs[name] = value;
    assert.ok(has(validateComfyWorkflow(invalid, schemas()), 'invalid_primitive'));
  }
});

test('finite input numbers are required and exact large integer limitations warn', () => {
  for (const number of [NaN, Infinity, -Infinity]) {
    const input = workflow(); input['1'].inputs.seed = number;
    assert.ok(has(validateComfyWorkflow(input, schemas()), 'invalid_workflow_input'));
    assert.throws(() => snapshotComfyWorkflow(input), { statusCode: 400 });
  }
  const input = workflow(), types = schemas(); input['1'].inputs.seed = 2 ** 55;
  delete types.Image.input.required.seed[1].max;
  assert.ok(has(validateComfyWorkflow(input, types), 'integer_precision', 'warnings'));
});

test('legacy and string COMBO options enforce snapshot membership without exposing giant inventories', () => {
  const input = workflow(), types = schemas(); input['2'].inputs.format = 'missing';
  types.Save.input.optional.format = [Array.from({ length: 1000 }, (_, index) => `private-model-${index}.safetensors`), {}];
  let report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'combo_choice_unavailable')); assert.ok(!JSON.stringify(report).includes('private-model'));
  types.Save.input.optional.format = ['COMBO', { options: ['png'], image_upload: true }];
  input['2'].inputs.format = 'new-upload.png'; report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'combo_choice_unavailable')); assert.ok(has(report, 'dynamic_combo_inventory', 'warnings'));
});

test('native value wrappers and wrapped multiselect combos are inspected without changing inputs', () => {
  const input = workflow(), types = schemas(); input['1'].inputs.seed = { __value__: 4 };
  types.Save.input.optional.format = ['COMBO', { options: ['png', 'webp'], multiselect: true }];
  input['2'].inputs.format = { __value__: ['png', 'webp'] };
  let report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, true); assert.equal(report.warnings.filter(issue => issue.code === 'wrapped_input_value').length, 2);
  assert.deepEqual(input['1'].inputs.seed, { __value__: 4 });
  input['2'].inputs.format.__value__.push('invalid'); report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'combo_choice_unavailable'));
});

test('supported LiteGraph conversion handles widgets, controls and edges without mutating graph', () => {
  const graph = { nodes: [
    { id: 1, type: 'Image', widgets_values: [2, 'fixed', 'sunlight', true, 0.7], outputs: [{ type: 'IMAGE' }] },
    { id: 2, type: 'Save', inputs: [{ name: 'image', link: 1 }], widgets_values: ['png'] },
  ], links: [[1, 1, 0, 2, 0, 'IMAGE']] };
  const before = structuredClone(graph), report = validateComfyWorkflow(graph, schemas());
  assert.equal(report.valid, true); assert.equal(report.format, 'graph'); assert.deepEqual(report.outputNodeIds, ['2']);
  assert.deepEqual(graph, before);
  graph.nodes[0].widgets_values.push('custom');
  assert.ok(has(validateComfyWorkflow(graph, schemas()), 'workflow_normalization_failed'));
});

test('graph bypass, reroute and subgraph conversion failures remain visible', () => {
  for (const node of [{ id: 1, type: 'Image', mode: 4 }, { id: 1, type: 'Reroute' }, { id: 1, type: 'Subgraph' }]) {
    const report = validateComfyWorkflow({ nodes: [node], links: [] }, schemas());
    assert.equal(report.valid, false); assert.ok(has(report, 'workflow_normalization_failed'));
  }
});

function dynamicSchemas() {
  return { SaveAudio: { input: { required: {
    format: ['COMFY_DYNAMICCOMBO_V3', { options: [
      { key: 'wav', inputs: { required: { depth: [['16', '24']] } } },
      { key: 'mp3', inputs: { required: { quality: ['COMFY_DYNAMICCOMBO_V3', { options: [
        { key: 'high', inputs: { required: { bitrate: ['INT', { min: 128, max: 320 }] } } },
        { key: 'low', inputs: { required: { bitrate: ['INT', { min: 64, max: 128 }] } } },
      ] }] } } },
    ] }],
  }, optional: { hidden_compatibility: ['COMFY_DYNAMICCOMBO_V3', { options: [{ key: 'unused', inputs: { required: { dummy: ['STRING'] } } }] }] } }, output: [], output_node: true } };
}

test('nested V3 dynamiccombo validates only the selected branch including required fields and choices', () => {
  const input = { '1': { class_type: 'SaveAudio', inputs: { format: 'mp3', 'format.quality': 'high', 'format.quality.bitrate': 256 } } };
  const types = dynamicSchemas();
  assert.equal(validateComfyWorkflow(input, types).valid, true);
  delete input['1'].inputs['format.quality.bitrate'];
  assert.equal(validateComfyWorkflow(input, types).errors.find(issue => issue.code === 'required_input_missing').input, 'format.quality.bitrate');
  input['1'].inputs['format.quality.bitrate'] = 20;
  assert.ok(has(validateComfyWorkflow(input, types), 'number_out_of_range'));
  input['1'].inputs = { format: 'wav', 'format.depth': '24' };
  assert.equal(validateComfyWorkflow(input, types).valid, true);
  input['1'].inputs.format = 'unsupported';
  assert.ok(has(validateComfyWorkflow(input, types), 'combo_choice_unavailable'));
});

test('nested V3 graph widget controls use the same normalized branch contract', () => {
  const graph = { nodes: [{ id: 1, type: 'SaveAudio', widgets_values: ['mp3', 'high', 256] }], links: [] };
  const report = validateComfyWorkflow(graph, dynamicSchemas());
  assert.equal(report.valid, true); assert.equal(report.format, 'graph');
});

test('wildcards, unions, linked string combos, lazy/custom types and unknown dynamic fields warn conservatively', () => {
  const input = workflow(), types = schemas();
  types.Image.python_module = 'custom_nodes.sample'; types.Image.output[0] = 'IMAGE,LATENT';
  types.Save.input.required.image[1] = { lazy: true };
  input['2'].inputs.format = ['1', 1];
  types.Save.input.optional.extra = ['COMFY_DYNAMICSLOT_V3', { slotType: 'IMAGE' }];
  input['2'].inputs.extra = 1; input['2'].inputs['extra.unresolved'] = 'value';
  let report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, true);
  for (const code of ['custom_node_validation', 'lazy_input', 'union_link_type', 'linked_combo_value', 'unsupported_dynamic_input', 'unverified_dynamic_field']) assert.ok(has(report, code, 'warnings'), code);
  types.Image.output[0] = '*'; report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'unverified_link_type', 'warnings'));
});

test('linked dynamic choices cannot expand an unknown branch and warn rather than require all branches', () => {
  const types = dynamicSchemas(); types.Text = { input: { required: {} }, output: ['STRING'], output_node: false };
  const input = { '1': { class_type: 'Text', inputs: {} }, '2': { class_type: 'SaveAudio', inputs: { format: ['1', 0], 'format.quality': 'unknown' } } };
  const report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, true);
  assert.ok(has(report, 'dynamic_selection_linked', 'warnings'));
  assert.ok(!has(report, 'required_input_missing'));
});

test('undeclared inputs still check link slot existence while warning about custom input semantics', () => {
  const input = workflow(); input['2'].inputs.custom = ['1', 40];
  const report = validateComfyWorkflow(input, schemas());
  assert.ok(has(report, 'missing_output_slot')); assert.ok(has(report, 'undeclared_input', 'warnings'));
});

test('cycles are detected without recursion and untouched output requirements are distinguished from unknown metadata', () => {
  const types = { Relay: { input: { required: { image: ['IMAGE'] } }, output: ['IMAGE'], output_node: false } };
  const input = { '1': { class_type: 'Relay', inputs: { image: ['2', 0] } }, '2': { class_type: 'Relay', inputs: { image: ['1', 0] } } };
  let report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'dependency_cycle')); assert.ok(has(report, 'output_node_required'));
  delete types.Relay.output_node; report = validateComfyWorkflow(input, types);
  assert.ok(has(report, 'output_node_unverified', 'warnings')); assert.ok(!has(report, 'output_node_required'));
});

test('deep acyclic dependency chains are bounded by node count rather than recursion depth', () => {
  const types = { Relay: { input: { optional: { image: ['IMAGE'] } }, output: ['IMAGE'], output_node: true } };
  const input = Object.fromEntries(Array.from({ length: 2000 }, (_, index) => [String(index), { class_type: 'Relay', inputs: index ? { image: [String(index - 1), 0] } : {} }]));
  const report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, true); assert.equal(report.nodeCount, 2000);
});

test('malformed schemas are warned when inspectable and rejected safely for executable hooks', () => {
  const types = schemas(); types.Image.input.required.seed = ['INT', null]; types.Image.input.optional = [];
  let report = validateComfyWorkflow(workflow(), types);
  assert.ok(has(report, 'unknown_input_schema', 'warnings'));
  let invoked = 0; Object.defineProperty(types.Image, 'input', { get() { invoked++; throw new Error('executed'); }, enumerable: true });
  report = validateComfyWorkflow(workflow(), types);
  assert.ok(has(report, 'invalid_workflow_input')); assert.equal(invoked, 0);
});

test('unsafe non-JSON inputs, getters, symbols, cycles and serialization hooks are rejected without execution', () => {
  let invoked = 0;
  const accessor = workflow(); Object.defineProperty(accessor['1'].inputs, 'seed', { get() { invoked++; return 2; }, enumerable: true });
  const cyclic = workflow(); cyclic.extra = cyclic;
  const symbol = workflow(); symbol[Symbol('hidden')] = 1;
  const toJSON = workflow(); toJSON.toJSON = () => { invoked++; return workflow(); };
  for (const input of [accessor, cyclic, symbol, toJSON, new Date(), { nodes: new Map() }]) {
    assert.equal(validateComfyWorkflow(input, schemas()).valid, false);
    assert.throws(() => snapshotComfyWorkflow(input), { statusCode: 400 });
  }
  assert.equal(invoked, 0);
});

test('input size uses UTF-8 bytes and rejects excessive fields, nodes and nesting', () => {
  const oversized = workflow(); oversized['1'].inputs.caption = '한'.repeat(1_200_000);
  assert.throws(() => snapshotComfyWorkflow(oversized), /byte limit/);
  const tooMany = Object.fromEntries(Array.from({ length: 2001 }, (_, index) => [String(index), { class_type: 'Save', inputs: {} }]));
  assert.throws(() => snapshotComfyWorkflow(tooMany), /2,000/);
  const deep = workflow(); let current = deep;
  for (let index = 0; index < 70; index++) { current.deep = {}; current = current.deep; }
  assert.throws(() => snapshotComfyWorkflow(deep), /nesting/);
  for (const input of [null, [], {}, 1, 'bad']) assert.throws(() => snapshotComfyWorkflow(input), { statusCode: 400 });
});

test('duplicate and unsafe graph IDs do not silently overwrite nodes during normalization', () => {
  for (const nodes of [[{ id: 1, type: 'Save' }, { id: 1, type: 'Save' }], [{ id: '__proto__', type: 'Save' }]]) {
    const report = validateComfyWorkflow({ nodes, links: [] }, schemas());
    assert.ok(has(report, 'invalid_node_id')); assert.equal(report.valid, false);
  }
});

test('diagnostic limit remains bounded and undisplayed errors still determine validity', () => {
  const input = Object.fromEntries(Array.from({ length: 120 }, (_, index) => [String(index), { class_type: 'Image', inputs: { seed: 12, caption: '', enabled: true, strength: 0.5 } }]));
  const report = validateComfyWorkflow(input, schemas());
  assert.equal(report.valid, false); assert.equal(report.truncated, true);
  assert.equal(report.errors.length + report.warnings.length, COMFY_WORKFLOW_VALIDATION_LIMITS.diagnostics);
});

test('late errors remain visible when earlier custom warnings fill the diagnostic budget', () => {
  const types = { Custom: { input: { optional: { extra: ['CUSTOM'] } }, output: [], output_node: true, python_module: 'custom_nodes.fixture' } };
  const input = Object.fromEntries(Array.from({ length: 120 }, (_, index) => [String(index), { class_type: 'Custom', inputs: { extra: 'value' } }]));
  input.late = { class_type: 'Missing', inputs: {} };
  const report = validateComfyWorkflow(input, types);
  assert.equal(report.valid, false); assert.equal(report.truncated, true);
  assert.ok(has(report, 'missing_node_class'));
  assert.equal(report.errors.length + report.warnings.length, COMFY_WORKFLOW_VALIDATION_LIMITS.diagnostics);
});
