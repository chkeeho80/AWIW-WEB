import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizedV3Seed, parseV3Seed, readV3LastSeed, resolveV3SeedSource,
  storeV3LastSeed, V3_LAST_SEED_PROPERTY, V3_MAX_SEED, v3SeedSourceSignature,
} from '../resources/awiw-comfy-nodes/web/_awiw_core/v3_seed.js';

const large = 2 ** 50 + 17;

test('shared seed telemetry retains exact safe seeds beyond Seed Memory range', () => {
  assert.equal(V3_MAX_SEED, Number.MAX_SAFE_INTEGER);
  for (const seed of [0, large, Number.MAX_SAFE_INTEGER]) {
    assert.equal(parseV3Seed(seed), seed);
    assert.equal(parseV3Seed(` ${seed} `), seed);
    assert.equal(normalizedV3Seed(seed), seed);
  }
});

test('seed parsing rejects rounded, fractional, empty and coerced values', () => {
  for (const seed of [null, undefined, '', ' ', true, false, [], {}, -1, 1.5, NaN,
    Infinity, Number.MAX_SAFE_INTEGER + 1, '9007199254740993', '1e3', '1.0', '-0']) {
    assert.equal(parseV3Seed(seed), null, String(seed));
    assert.equal(normalizedV3Seed(seed, null), null, String(seed));
    assert.equal(normalizedV3Seed(seed, large), large, String(seed));
  }
});

test('last execution seed survives workflow JSON save and restore unchanged', () => {
  const node = { id: 12, properties: {}, widgets: [{ name: 'seed_value', value: 45 }] };
  const signature = v3SeedSourceSignature({ kind: 'local' }, large);
  const saved = storeV3LastSeed(node, large, { signature, source: 'linked' });
  assert.equal(saved.backendValue, null, 'missing backend seed must not become zero');
  const restored = JSON.parse(JSON.stringify(node));
  assert.equal(readV3LastSeed(restored, signature).value, large);
  assert.equal(readV3LastSeed(restored, signature).source, 'linked');
  assert.equal(restored.widgets[0].value, 45, 'execution status does not overwrite the editor');
  storeV3LastSeed(node, Number.MAX_SAFE_INTEGER, { signature, backendValue: 0 });
  assert.equal(readV3LastSeed(node, signature).backendValue, 0);
});

test('an unknown latest execution does not retain a previous reproducible seed', () => {
  const node = { id: 12, properties: {}, widgets: [{ name: 'seed_value', value: 45 }] };
  storeV3LastSeed(node, large);
  assert.equal(storeV3LastSeed(node, '9007199254740993'), null);
  assert.equal(readV3LastSeed(node), null);
  assert.equal(Object.hasOwn(node.properties, V3_LAST_SEED_PROPERTY), false);
  assert.equal(node.widgets[0].value, 45);
});

test('saved seed provenance still rejects another owner or another source', () => {
  const node = { id: 12, properties: {} };
  storeV3LastSeed(node, large, { signature: 'source-a' });
  assert.equal(readV3LastSeed(node, 'source-b'), null);
  storeV3LastSeed(node, large, { signature: 'source-a' });
  node.id = 13;
  assert.equal(readV3LastSeed(node, 'source-a'), null);
});

test('wired native seed source retains large safe integers and distinguishes unknown from zero', () => {
  const graph = { _nodes: [], _nodes_by_id: {}, links: {}, getNodeById(id) { return this._nodes_by_id[id]; } };
  const provider = { id: 1, type: 'PrimitiveNode', graph, inputs: [], outputs: [{ type: 'INT', links: [10] }],
    widgets: [{ name: 'seed', value: large }] };
  const consumer = { id: 2, type: 'Anythingwhatiwant_UpscaleStudio', graph,
    inputs: [{ name: 'seed', type: 'INT', link: 10 }], widgets: [] };
  graph._nodes = [provider, consumer]; graph._nodes_by_id = { 1: provider, 2: consumer };
  graph.links[10] = { id: 10, origin_id: 1, origin_slot: 0, target_id: 2, target_slot: 0, type: 'INT' };
  const resolve = () => resolveV3SeedSource(consumer, consumer.type, { graph });
  assert.equal(resolve().value, large);
  provider.widgets[0].value = undefined;
  const unknown = resolve();
  assert.equal(unknown.value, null);
  provider.widgets[0].value = 0;
  assert.notEqual(v3SeedSourceSignature(resolve()), v3SeedSourceSignature(unknown));
});
