import assert from 'node:assert/strict';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { migrateWorkflowGraph, migrateWorkflowGraphInPlace } from '../resources/awiw-comfy-nodes/web/_awiw_core/node_migration.js';

const type = 'Anythingwhatiwant_UpscaleStudio';
const sentinel = 'External SeedVR2 removed - select a native model and VAE';
const oldValues = ['auto', 'seedvr2.safetensors', 'ema_vae.safetensors', 'external.gguf', 'external_vae.safetensors',
  'custom', 3.25, 3072, 1, 1.1, 'euler', 'simple', 'wavelet', 512, 64, 'cuda:0', 'cpu', true, 32, 'sageattn_2', 4294967301];
const nativeValues = ['seedvr2.safetensors', 'ema_vae.safetensors', 'custom', 3.25, 3072, 1, 1.1, 'euler', 'simple', 'wavelet', 512, 64, 4294967301];
const graph = (backend = 'auto', alias = false) => ({ nodes: [{ id: 7, type: type + (alias ? 'V3Preview' : ''),
  properties: { user_note: 'keep' }, widgets_values: [backend, ...oldValues.slice(1)],
  inputs: [{ name: 'image', link: 44 }, { name: 'seed', link: 45 }] }],
  links: [[44, 1, 0, 7, 0, 'IMAGE'], [45, 2, 0, 7, 1, 'INT']] });
const python = process.env.AWIW_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const script = fileURLToPath(new URL('./test_upscale_migration.py', import.meta.url));

test('native and preview saved upscale settings preserve seed, values, source and connections', () => {
  for (const backend of ['auto', 'core']) for (const alias of [false, true]) {
    const source = graph(backend, alias), before = structuredClone(source);
    const migrated = migrateWorkflowGraph(source);
    assert.deepEqual(source, before);
    assert.equal(migrated.nodes[0].type, type);
    assert.deepEqual(migrated.nodes[0].widgets_values, nativeValues);
    assert.deepEqual(migrated.links, before.links);
    assert.deepEqual(migrateWorkflowGraph(migrated), migrated);
  }
});

test('explicit external saved workflows block execution and retain reference settings', () => {
  const migrated = migrateWorkflowGraph(graph('external', true)), node = migrated.nodes[0];
  assert.deepEqual(node.widgets_values, [sentinel, sentinel, ...nativeValues.slice(2)]);
  assert.equal(node.properties.awiw_upscale_studio_reselect_required, true);
  assert.equal(node.properties.awiw_upscale_studio_legacy_external_settings.external_model, 'external.gguf');
  assert.deepEqual(migrateWorkflowGraph(migrated), migrated);
});

test('root, embedded, definition and saved subgraphs use the same migration', () => {
  const source = { nodes: [{ id: 11, subgraph: graph('core') }], definitions: { subgraphs: [graph('external', true)] }, subgraphs: [graph()] };
  const migrated = migrateWorkflowGraph(source);
  assert.deepEqual(migrated.nodes[0].subgraph.nodes[0].widgets_values, nativeValues);
  assert.equal(migrated.definitions.subgraphs[0].nodes[0].widgets_values[0], sentinel);
  assert.deepEqual(migrated.subgraphs[0].nodes[0].widgets_values, nativeValues);
});

test('ambiguous layouts and connected removed controls abort without partial graph changes', () => {
  for (const invalid of [graph('unknown', true), graph('core', true), graph()]) {
    if (invalid.nodes[0].widgets_values[0] === 'core') invalid.nodes[0].widgets_values.pop();
    if (invalid.nodes[0].widgets_values[0] === 'auto') invalid.nodes[0].inputs.push({ name: 'backend', link: 66 });
    const before = structuredClone(invalid);
    assert.throws(() => migrateWorkflowGraphInPlace(invalid), /Upscale Studio/);
    assert.deepEqual(invalid, before);
  }
});

test('obsolete unlinked sockets are removed while surviving input endpoints follow their names', () => {
  const source = graph(); source.nodes[0].inputs.unshift({ name: 'external_device', link: null });
  for (const link of source.links) link[4]++;
  assert.deepEqual(migrateWorkflowGraph(source).links, graph().links);
  source.links = { 44: { target_id: 7, target_slot: 1 }, 45: { target_id: 7, target_slot: 2 } };
  assert.deepEqual(Object.values(migrateWorkflowGraph(source).links).map(link => link.target_slot), [0, 1]);
});

test('graph-level edges block removal even when the saved socket omits its link', () => {
  for (const links of [[[66, 2, 0, 7, 0, 'STRING']], { 66: { target_id: 7, target_slot: 0 } }]) {
    const source = graph(); source.nodes[0].inputs.unshift({ name: 'backend', link: null }); source.links = links;
    assert.throws(() => migrateWorkflowGraph(source), /connected/);
  }
  assert.throws(() => migrateWorkflowGraph(graph(null)), /unknown legacy backend/);
});

test('Python prompt/workflow regressions and browser-server graph parity', t => {
  const probe = spawnSync(python, ['--version'], { encoding: 'utf8', windowsHide: true });
  if (probe.error?.code === 'ENOENT') return t.skip('Python required for server migration validation.');
  const unit = spawnSync(python, ['-B', script], { encoding: 'utf8', windowsHide: true });
  assert.equal(unit.status, 0, unit.stdout + unit.stderr);
  assert.match(unit.stderr, /Ran 13 tests/);
  for (const backend of ['auto', 'core', 'external']) for (const alias of [false, true]) {
    const source = graph(backend, alias);
    const result = spawnSync(python, ['-B', script, '--graph'], { input: JSON.stringify(source), encoding: 'utf8', windowsHide: true });
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), migrateWorkflowGraph(source));
  }
});
