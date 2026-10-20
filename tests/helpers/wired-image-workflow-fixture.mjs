import { compileImageWorkflow } from '../../backend/comfy-image-workflow.mjs';
import { imageFixtureSchemas, imageFixtureSnapshot } from './comfy-image-fixture.mjs';

// Independently materialize the execution edges to emulate native loadApiJson.
// Production generation now keeps these edges wireless in its editable graph.
export function wiredImageFixture(recipeId = 'flux3-image-klein') {
  const schemas = imageFixtureSchemas();
  const compiled = compileImageWorkflow({ settings: { recipeId, prompt: 'An adult potter in a bright workshop, full scene, warm window light.', generation: { seed: 731 } },
    schemas, snapshot: imageFixtureSnapshot() });
  const graph = JSON.parse(JSON.stringify(compiled.graph)), prompt = structuredClone(compiled.prompt);
  graph.id = 'native-api-uuid'; graph.links = [];
  for (const node of graph.nodes) {
    for (const input of node.inputs ?? []) input.link = null;
    for (const output of node.outputs ?? []) output.links = [];
  }
  const byId = new Map(graph.nodes.map(node => [String(node.id), node]));
  for (const [targetId, node] of Object.entries(prompt)) for (const [name, value] of Object.entries(node.inputs)) {
    if (!Array.isArray(value)) continue;
    const target = byId.get(targetId), source = byId.get(String(value[0]));
    const input = target.inputs.findIndex(input => input.name === name), output = value[1];
    const id = graph.links.length + 1;
    target.inputs[input].link = id; source.outputs[output].links.push(id);
    graph.links.push([id, source.id, output, target.id, input, source.outputs[output].type]);
  }
  graph.last_link_id = graph.links.length;
  return { graph, prompt, schemas };
}

export function connectFixture(fixture, source, slot, target, inputName) {
  const input = target.inputs.findIndex(input => input.name === inputName);
  const previous = target.inputs[input].link;
  if (previous != null) {
    const record = fixture.graph.links.find(link => link[0] === previous);
    const old = fixture.graph.nodes.find(node => node.id === record[1]);
    old.outputs[record[2]].links = old.outputs[record[2]].links.filter(id => id !== previous);
    fixture.graph.links = fixture.graph.links.filter(link => link[0] !== previous);
  }
  const id = ++fixture.graph.last_link_id;
  target.inputs[input].link = id; source.outputs[slot].links.push(id);
  fixture.graph.links.push([id, source.id, slot, target.id, input, source.outputs[slot].type]);
  fixture.prompt[String(target.id)].inputs[inputName] = [String(source.id), slot];
}
