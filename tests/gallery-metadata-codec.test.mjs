import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeGalleryMetadata, decodeGalleryMetadata } from '../backend/gallery-metadata-codec.mjs';
import { parseGenerationJson } from '../backend/gallery-metadata.mjs';

const MARKER = '__awiwGalleryMetadata';
const longText = '한글 숲, quoted "Infinity" and NaN, prompt text. '.repeat(30);
const workflow = () => ({ version: 0.4, nodes: [{ id: 1, type: 'PrimitiveString', widgets_values: [longText] }], extra: { note: 'preserve order' } });
const prompt = () => ({ '1': { inputs: { text: longText, clip: ['2', 1] }, class_type: 'CLIPTextEncode' }, '2': { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'scene.safetensors' } } });
const metadata = (raw, graphs) => ({
  source: 'ComfyUI API graph', positive: 'a quiet forest', workflow: graphs.workflow,
  negative: 'blurry', promptGraph: graphs.promptGraph, raw,
  parameters: [{ label: 'Seed', value: '42' }], references: [{ kind: 'checkpoint', name: 'scene.safetensors' }],
  music: { lyrics: 'a song', bpm: 120 }, tags: ['favorite', '숲'], custom: { unchanged: true },
});

function assertRoundtrip(original, encoded = encodeGalleryMetadata(original)) {
  const decoded = decodeGalleryMetadata(encoded);
  assert.equal(JSON.stringify(decoded), JSON.stringify(original));
  assert.deepEqual(decoded, JSON.parse(JSON.stringify(original)));
  return { encoded, stored: JSON.parse(encoded), decoded };
}

test('deduplicates pretty raw graphs losslessly with casing, last-wins keys and original field order', () => {
  const graphs = { workflow: workflow(), promptGraph: prompt() };
  const raw = { workflow: '{"nodes":[]}', prompt: '{"old":true}', WoRkFlOw: ` \n${JSON.stringify(graphs.workflow, null, 2)}\n\t`, PROMPT: `\t${JSON.stringify(graphs.promptGraph, null, 4)} \r\n`, other: 'original text' };
  const original = metadata(raw, graphs), before = JSON.stringify(original);
  const { encoded, stored, decoded } = assertRoundtrip(original);
  assert.ok(Buffer.byteLength(encoded, 'utf8') < Buffer.byteLength(before, 'utf8'));
  assert.deepEqual(stored[MARKER], { version: 1, graphs: { workflow: 'WoRkFlOw', promptGraph: 'PROMPT' } });
  assert.equal(stored.workflow, null);
  assert.equal(stored.promptGraph, null);
  assert.deepEqual(stored.raw, raw);
  for (const key of ['positive', 'negative', 'parameters', 'references', 'music', 'tags']) assert.deepEqual(stored[key], original[key]);
  assert.deepEqual(Object.keys(decoded), Object.keys(original));
  assert.equal(JSON.stringify(original), before);
  assert.strictEqual(original.workflow, graphs.workflow);
  assert.strictEqual(original.raw, raw);
});

test('retains object-valued raw sources without converting their type or changing the input', () => {
  const graphs = { workflow: workflow(), promptGraph: prompt() };
  const original = metadata({ WORKFLOW: graphs.workflow, Prompt: graphs.promptGraph }, graphs);
  const before = structuredClone(original);
  Object.freeze(original.raw);
  Object.freeze(original);
  const { stored, decoded } = assertRoundtrip(original);
  assert.deepEqual(stored[MARKER].graphs, { workflow: 'WORKFLOW', promptGraph: 'Prompt' });
  assert.equal(typeof stored.raw.WORKFLOW, 'object');
  assert.equal(typeof stored.raw.Prompt, 'object');
  assert.deepEqual(original, before);
  assert.deepEqual(decoded.raw.WORKFLOW, graphs.workflow);
});

test('shared Python JSON parsing preserves raw NaN and Infinity spelling and quoted text', () => {
  const rawWorkflow = ` {"version":0.4,"nodes":[{"id":1,"widgets_values":[NaN, Infinity, -Infinity, ${JSON.stringify(longText)}]}]}\n`;
  const rawPrompt = `\n{"1":{"inputs":{"values":[NaN,Infinity,-Infinity],"text":${JSON.stringify(longText)}},"class_type":"PrimitiveString"}} `;
  const graphs = { workflow: parseGenerationJson(rawWorkflow), promptGraph: parseGenerationJson(rawPrompt) };
  const original = metadata({ workflow: rawWorkflow, prompt: rawPrompt }, graphs);
  const { stored, decoded } = assertRoundtrip(original);
  assert.equal(stored.raw.workflow, rawWorkflow);
  assert.equal(stored.raw.prompt, rawPrompt);
  assert.deepEqual(decoded.workflow.nodes[0].widgets_values.slice(0, 3), [null, null, null]);
  assert.equal(decoded.promptGraph['1'].inputs.text, longText);
  assert.deepEqual(stored[MARKER].graphs, { workflow: 'workflow', promptGraph: 'prompt' });
});

test('divergent graphs and graphs with different property order remain independently stored', () => {
  const graph = workflow(), reordered = { nodes: graph.nodes, version: graph.version, extra: graph.extra };
  const divergent = { ...graph, version: 1 };
  for (const rawGraph of [reordered, divergent]) {
    const original = metadata({ workflow: JSON.stringify(rawGraph) }, { workflow: graph, promptGraph: null });
    const { stored, encoded } = assertRoundtrip(original);
    assert.equal(encoded, JSON.stringify(original));
    assert.equal(Object.hasOwn(stored, MARKER), false);
  }
});

test('uses matching raw types and the final case-insensitive key even when an earlier key matches', () => {
  const graph = workflow();
  const cases = [
    { prompt: JSON.stringify(graph) },
    { workflow: JSON.stringify(graph), WORKFLOW: '{"nodes":[]}' },
    { workflow: JSON.stringify(graph), WORKFLOW: 'invalid JSON' },
    { Workflow: JSON.stringify(graph), WORKFLOW: null },
  ];
  for (const raw of cases) {
    const original = metadata(raw, { workflow: graph, promptGraph: null });
    assert.equal(encodeGalleryMetadata(original), JSON.stringify(original));
    assertRoundtrip(original);
  }
  const api = prompt(), original = metadata({ workflow: JSON.stringify(api) }, { workflow: null, promptGraph: api });
  assert.equal(encodeGalleryMetadata(original), JSON.stringify(original));
});

test('only compact eligible graph slots while preserving other graphs and semantic fields', () => {
  const graphs = { workflow: workflow(), promptGraph: prompt() };
  const original = metadata({ workflow: JSON.stringify(graphs.workflow), prompt: '{"different":true}' }, graphs);
  const { stored } = assertRoundtrip(original);
  assert.deepEqual(stored[MARKER].graphs, { workflow: 'workflow' });
  assert.deepEqual(stored.promptGraph, graphs.promptGraph);
});

test('plain and short metadata keep ordinary JSON when references would not save bytes', () => {
  const graph = { nodes: [] };
  const records = [null, {}, { positive: 'plain', raw: {} }, { workflow: graph, raw: { workflow: JSON.stringify(graph) } }, { promptGraph: {}, raw: { prompt: '{}' } }];
  for (const original of records) {
    assert.equal(encodeGalleryMetadata(original), JSON.stringify(original));
    assertRoundtrip(original);
  }
  assert.equal(encodeGalleryMetadata(undefined), 'null');
});

test('invalid graph shapes cannot be compacted', () => {
  for (const [key, rawKey, graph] of [['workflow', 'workflow', { nodes: 'not an array', text: longText }], ['workflow', 'workflow', []], ['promptGraph', 'prompt', [longText]], ['promptGraph', 'prompt', longText]]) {
    const original = { [key]: graph, raw: { [rawKey]: JSON.stringify(graph) } };
    assert.equal(encodeGalleryMetadata(original), JSON.stringify(original));
    assertRoundtrip(original);
  }
});

test('collision escape restores any original reserved value and field order without recursion', () => {
  for (const collision of [null, 'original value', { version: 999, graphs: {} }, { version: 1, graphs: { workflow: 'workflow' } }]) {
    const graph = workflow();
    const original = { positive: 'before', [MARKER]: collision, workflow: graph, raw: { workflow: JSON.stringify(graph) }, tags: ['after'] };
    const before = JSON.stringify(original);
    const { stored, decoded } = assertRoundtrip(original);
    assert.deepEqual(stored[MARKER], { version: 1, graphs: {}, escaped: collision });
    assert.deepEqual(stored.workflow, graph);
    assert.deepEqual(decoded[MARKER], collision);
    assert.deepEqual(Object.keys(decoded), Object.keys(original));
    assert.equal(JSON.stringify(original), before);
  }
  const omitted = { positive: 'before', [MARKER]: undefined, tags: ['after'] };
  assert.equal(encodeGalleryMetadata(omitted), JSON.stringify(omitted));
  assertRoundtrip(omitted);
});

test('old ordinary JSON remains compatible and invalid JSON returns the exact caller fallback', () => {
  const legacy = { raw: { workflow: JSON.stringify(workflow()) }, workflow: workflow(), positive: 'legacy' };
  assert.deepEqual(decodeGalleryMetadata(JSON.stringify(legacy)), legacy);
  const fallback = { error: 'cannot read' };
  for (const invalid of ['', '{', 'undefined', '{"raw":NaN}']) assert.strictEqual(decodeGalleryMetadata(invalid, fallback), fallback);
  assert.equal(decodeGalleryMetadata('{'), null);
});

test('unknown versions, malformed references and invalid graph sources fail closed', () => {
  const graph = workflow(), source = { workflow: null, promptGraph: null, raw: { workflow: JSON.stringify(graph), prompt: JSON.stringify(prompt()) } };
  const markers = [
    null, [], {}, { version: 2, graphs: { workflow: 'workflow' } }, { version: '1', graphs: { workflow: 'workflow' } },
    { version: 1, graphs: null }, { version: 1, graphs: [] }, { version: 1, graphs: {} },
    { version: 1, graphs: { workflow: 3 } }, { version: 1, graphs: { workflow: 'missing' } },
    { version: 1, graphs: { workflow: 'prompt' } }, { version: 1, graphs: { promptGraph: 'workflow' } },
    { version: 1, graphs: { other: 'workflow' } }, { version: 1, graphs: { workflow: 'workflow', promptGraph: 'prompt', other: 'workflow' } },
    { version: 1, graphs: { workflow: 'workflow' }, extra: true },
    { version: 1, graphs: { workflow: 'workflow' }, escaped: 'collision' },
    { version: 1, graphs: {}, escaped: 'collision', extra: true },
  ];
  const fallback = { unavailable: true };
  for (const marker of markers) assert.strictEqual(decodeGalleryMetadata(JSON.stringify({ ...source, [MARKER]: marker }), fallback), fallback);

  const marker = { version: 1, graphs: { workflow: 'workflow' } };
  const malformed = [
    { raw: source.raw }, { workflow: graph, raw: source.raw }, { workflow: null },
    { workflow: null, raw: { workflow: 'invalid JSON' } },
    { workflow: null, raw: { workflow: '{"nodes":null}' } },
    { workflow: null, raw: { workflow: JSON.stringify(graph), WORKFLOW: '{"nodes":[]}' } },
    { workflow: null, raw: { workflow: [] } },
  ];
  for (const original of malformed) assert.strictEqual(decodeGalleryMetadata(JSON.stringify({ ...original, [MARKER]: marker }), fallback), fallback);
  assert.strictEqual(decodeGalleryMetadata(JSON.stringify({ promptGraph: null, raw: { prompt: [] }, [MARKER]: { version: 1, graphs: { promptGraph: 'prompt' } } }), fallback), fallback);
});
