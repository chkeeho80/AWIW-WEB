import assert from 'node:assert/strict';
import test from 'node:test';
import { restoreWorkflowWirelessSources, sameExecutionPrompt } from '../resources/awiw-comfy-nodes/web/_awiw_core/workflow_wireless_restore.js';
import { patchWirelessInputs, NODE_IDS } from '../resources/awiw-comfy-nodes/web/_awiw_core/wireless_autolink.js';
import { wiredImageFixture, connectFixture } from './helpers/wired-image-workflow-fixture.mjs';

const node = (f, name) => f.graph.nodes.find(node => node.type === NODE_IDS[name]);
function requeue(fixture, graph) {
  const output = structuredClone(fixture.prompt), nodes = new Map(graph.nodes.map(node => [String(node.id), node]));
  for (const [id, entry] of Object.entries(output)) for (const [name, value] of Object.entries(entry.inputs)) {
    if (Array.isArray(value) && nodes.get(id)?.inputs?.find(input => input.name === name)?.link == null) delete entry.inputs[name];
  }
  const queue = { output, workflow: graph };
  patchWirelessInputs(queue);
  return queue.output;
}

test('restores the common AWIW image graph using exact selections and keeps literals, geometry and source metadata immutable', () => {
  const f = wiredImageFixture(), before = structuredClone(f);
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  assert.equal(result.converted, f.graph.links.length);
  assert.equal(result.workflow.links.length, 0);
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
  for (const original of f.graph.nodes) {
    const next = result.workflow.nodes.find(node => node.id === original.id);
    assert.deepEqual(next.widgets_values, original.widgets_values);
    assert.deepEqual(next.pos, original.pos); assert.deepEqual(next.size, original.size);
  }
  const sampler = result.workflow.nodes.find(node => node.type === NODE_IDS.samplerStudio);
  assert.equal(sampler.properties.awiw_wireless_sources.negative.source_output_index, 1);
  assert.equal(sampler.properties.awiw_wireless_sources.seed.source_id, String(node(f, 'seedMemory').id));
  assert.deepEqual(f, before);
});

test('two Model Studios and the secondary MODEL output preserve exact identities instead of switching to AUTO', () => {
  const f = wiredImageFixture(), original = node(f, 'modelStudio'), sampler = node(f, 'samplerStudio');
  const other = structuredClone(original); other.id = 80;
  for (const output of other.outputs) output.links = [];
  f.graph.nodes.push(other); f.prompt['80'] = structuredClone(f.prompt[String(original.id)]);
  // Native wireless output3 is intentionally selectable only when a distinct
  // secondary diffusion model is actually configured.
  f.prompt['80'].inputs.secondary_diffusion_name = 'unconditional-network.safetensors';
  connectFixture(f, other, 3, sampler, 'model');
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  assert.ok(result.converted > 0);
  const selected = result.workflow.nodes.find(node => node.id === sampler.id).properties.awiw_wireless_sources.model;
  assert.equal(selected.source_id, '80'); assert.equal(selected.source_locator, '80'); assert.equal(selected.source_output_index, 3);
  assert.equal(selected.source_output_name, other.outputs[3].name);
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
  // Another provider appearing later cannot change the saved branch.
  const added = structuredClone(other); added.id = 81;
  f.prompt['81'] = structuredClone(f.prompt['80']); result.workflow.nodes.push(added);
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

test('a primary-model passthrough on output3 without a configured secondary model stays visibly wired', () => {
  const f = wiredImageFixture(), source = node(f, 'modelStudio'), sampler = node(f, 'samplerStudio');
  connectFixture(f, source, 3, sampler, 'model');
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  assert.ok(result.workflow.links.some(link => link[1] === source.id && link[2] === 3 && link[3] === sampler.id));
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

test('nonstandard CONDITIONING slots retain wires while other supported branches become wireless', () => {
  const f = wiredImageFixture(), encoder = node(f, 'promptEncoder'), sampler = node(f, 'samplerStudio');
  connectFixture(f, encoder, 0, sampler, 'negative');
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  const retained = result.workflow.links.find(link => link[3] === sampler.id && result.workflow.nodes.find(node => node.id === sampler.id).inputs[link[4]].name === 'negative');
  assert.ok(retained); assert.equal(retained[2], 0); assert.ok(result.converted > 0);
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

test('core modifiers, third-party targets and unsupported AWIW classes keep their original wires', () => {
  const f = wiredImageFixture('qwen-image');
  const coreEdges = f.graph.links.filter(link => f.graph.nodes.some(node => [link[1], link[3]].includes(node.id) && node.type === 'ModelSamplingAuraFlow'));
  const source = node(f, 'vaeDecodeStudio');
  for (const [id, type] of [[85, 'ThirdPartyImage'], [86, 'Anythingwhatiwant_Unknown']]) {
    const target = { id, type, inputs: [{ name: 'images', type: 'IMAGE', link: null }], outputs: [], properties: {}, widgets_values: [] };
    f.graph.nodes.push(target); f.prompt[String(id)] = { class_type: type, inputs: {} };
    connectFixture(f, source, 0, target, 'images');
  }
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  for (const link of coreEdges) assert.deepEqual(result.workflow.links.find(item => item[0] === link[0]), link);
  for (const targetId of [85, 86]) assert.ok(result.workflow.links.some(link => link[3] === targetId));
  assert.ok(result.converted > 0); assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

for (const flag of [false, undefined]) test(`PromptEncoder positive_in with ${String(flag)} opt-in retains its actual source`, () => {
  const f = wiredImageFixture(), encoder = node(f, 'promptEncoder');
  const text = { id: 88, type: NODE_IDS.multilineText, inputs: [], outputs: [{ name: 'text', type: 'STRING', links: [] }], properties: {}, widgets_values: ['Keep this authored text'] };
  f.graph.nodes.push(text); f.prompt['88'] = { class_type: text.type, inputs: { text: 'Keep this authored text' } };
  if (!encoder.inputs.some(input => input.name === 'positive_in')) encoder.inputs.push({ name: 'positive_in', type: 'STRING', link: null });
  connectFixture(f, text, 0, encoder, 'positive_in');
  if (flag === undefined) delete f.prompt[String(encoder.id)].inputs.generator_enabled;
  else f.prompt[String(encoder.id)].inputs.generator_enabled = flag;
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt);
  assert.ok(result.workflow.links.some(link => link[1] === 88 && link[3] === encoder.id));
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

test('numeric width and height socket connections use exact Resolution Studio outputs without changing literal controls', () => {
  const f = wiredImageFixture(), latent = node(f, 'emptyLatentStudio');
  const resolution = { id: 90, type: NODE_IDS.resolutionStudio, inputs: [], outputs: [
    { name: 'width', type: 'INT', links: [] }, { name: 'height', type: 'INT', links: [] }], properties: {}, widgets_values: [1280, 768] };
  f.graph.nodes.push(resolution); f.prompt['90'] = { class_type: resolution.type, inputs: { width: 1280, height: 768 } };
  for (const name of ['width', 'height']) if (!latent.inputs.some(input => input.name === name)) latent.inputs.push({ name, type: 'INT', link: null });
  connectFixture(f, resolution, 0, latent, 'width'); connectFixture(f, resolution, 1, latent, 'height');
  const result = restoreWorkflowWirelessSources(f.graph, f.prompt), next = result.workflow.nodes.find(node => node.id === latent.id);
  assert.equal(next.properties.awiw_wireless_sources.width.source_output_index, 0);
  assert.equal(next.properties.awiw_wireless_sources.height.source_output_index, 1);
  assert.deepEqual(next.widgets_values, latent.widgets_values);
  assert.ok(sameExecutionPrompt(requeue(f, result.workflow), f.prompt));
});

test('shared subgraph definitions, instance locators and unsupported output slots are left wired', () => {
  const f = wiredImageFixture(); f.graph.definitions = { subgraphs: [{ id: 'shared', nodes: [] }] };
  assert.deepEqual(restoreWorkflowWirelessSources(f.graph, f.prompt), { workflow: f.graph, converted: 0 });
  delete f.graph.definitions;
  const source = node(f, 'modelStudio'); source.id = '10:1';
  assert.ok(restoreWorkflowWirelessSources(f.graph, f.prompt).workflow.links.some(link => link[1] === 1));
});

test('execution equality ignores titles and key ordering but detects numeric defaults, missing inputs and output-slot changes', () => {
  const a = { '1': { class_type: 'Source', inputs: { value: 7 }, _meta: { title: 'Old' } }, '2': { class_type: 'Target', inputs: { input: ['1', 0] } } };
  const b = { '2': a['2'], '1': { inputs: { value: 7 }, class_type: 'Source', _meta: { title: 'New' } } };
  assert.equal(sameExecutionPrompt(a, b), true);
  for (const value of ['7', 8, undefined]) { const changed = structuredClone(a); changed['1'].inputs.value = value; assert.equal(sameExecutionPrompt(a, changed), false); }
  const changed = structuredClone(a); changed['2'].inputs.input[1] = 1;
  assert.equal(sameExecutionPrompt(a, changed), false);
});
