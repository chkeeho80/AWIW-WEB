import test from 'node:test';
import assert from 'node:assert/strict';
import { createWorkflowImport, validateWorkflowImport, WORKFLOW_IMPORT_CHANNEL, MAX_IMPORT_BYTES } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_import.js';
import { installWorkflowHandoffBridge } from '../resources/awiw-comfy-nodes/web/WorkflowTemplates/workflow_handoff.js';
import { normalizeWorkflow } from '../backend/comfy-workflows.mjs';
import { wiredImageFixture } from './helpers/wired-image-workflow-fixture.mjs';
import { sameExecutionPrompt } from '../resources/awiw-comfy-nodes/web/_awiw_core/workflow_wireless_restore.js';

const clone = value => structuredClone(value);
const workflow = () => ({ id: 'saved-source-id', version: 0.4,
  nodes: [{ id: 3, type: 'MissingCustomNode', pos: [153.5, -64], size: [387, 200], widgets_values: ['원본 prompt 🌄', .75],
    properties: { cnr_id: 'author-pack', exact_model: 'original.safetensors' }, flags: { collapsed: true } },
  { id: 8, type: 'OriginalPreview', pos: [893, 409], size: [498, 703], widgets_values: [] }],
  links: [[2, 3, 0, 8, 0, 'IMAGE']], groups: [{ title: 'Original group', bounding: [30, 60, 1600, 900], color: '#abcdef' }],
  extra: { ds: { scale: .8, offset: [24, 35] }, anything: 'keep me' } });
const request = patch => ({ name: '2026-09-25_generation.png', format: 'comfy-ui', workflow: workflow(), ...patch });

function fixture(options = {}) {
  const initial = { id: 'old-id', nodes: [{ id: 99, type: 'UserNode', widgets_values: ['unsaved text'] }], links: [] };
  const previous = { path: 'workflows/unsaved.json', name: 'unsaved', tracker: { state: clone(initial), undo: ['edit1'], redo: ['edit2'] } };
  const calls = [], tabs = [previous], drafts = new Map();
  let next = 0;
  const root = { state: clone(initial), serialize() { return clone(this.state); } };
  const store = { activeWorkflow: previous, isBusy: false,
    createNewTemporary(name, graph) { const item = { path: `workflows/import-${++next}.json`, name, isTemporary: true,
      tracker: { state: clone(graph), undo: [], redo: [] }, async load() { await options.onPreload?.({ transfer, store, root, item, tabs }); return item; } };
      calls.push(['create', clone(graph)]); tabs.push(item); return item; },
    async openWorkflow(item) { this.activeWorkflow = item; calls.push(['activate', item.path]); return item; },
    async closeWorkflow(item) { assert.notEqual(item, this.activeWorkflow, 'Never close an active workflow'); calls.push(['close', item.path]); tabs.splice(tabs.indexOf(item), 1); },
  };
  const capture = () => { calls.push(['capture', store.activeWorkflow.path]); store.activeWorkflow.tracker.state = root.serialize();
    if (options.persistDrafts) drafts.set(store.activeWorkflow.path, root.serialize()); };
  const app = { rootGraph: root, extensionManager: { workflow: store }, async loadGraphData(graph, clean, restore, target, flags) {
    calls.push(['load', target.path, clone(graph), flags]); capture();
    transfer.beforeConfigureGraph(graph); root.state = clone(graph);
    if (target !== previous) {
      if (options.fail === 'throw') throw new Error('Native configure error');
      if (options.fail === 'swallow') { root.state.nodes = []; return; }
      await options.onLoad?.({ root, store, transfer, target, tabs });
    }
    transfer.afterConfigureGraph(); await store.openWorkflow(target);
  }, async loadApiJson(prompt, target) {
    calls.push(['api-load', target.path, clone(prompt)]); capture();
    root.state = { id: 'native-api-uuid', nodes: Object.entries(prompt).map(([id, node], i) => ({ id: Number.isNaN(+id) ? id : +id,
      type: node.class_type, pos: [i * 300, 60], widgets_values: Object.values(node.inputs).filter(value => !Array.isArray(value)) })), links: [] };
    if (options.apiGraph) root.state = clone(options.apiGraph);
    if (options.fail === 'throw') throw new Error('Native API configure error');
    await options.onLoad?.({ root, store, transfer, target, tabs });
    await store.openWorkflow(target);
  } };
  if (options.graphToPrompt) app.graphToPrompt = async () => options.graphToPrompt({ root, store, transfer, tabs });
  const transfer = createWorkflowImport({ app });
  return { transfer, app, root, store, previous, initial, tabs, calls, drafts };
}

test('opens the original UI graph in a separate temporary tab, preserving missing nodes, geometry, properties, groups and undo', async () => {
  const f = fixture(), original = request(), untouched = clone(original);
  const result = await f.transfer.apply(original);
  assert.deepEqual(original, untouched, 'Never mutate the image metadata object');
  assert.equal(f.tabs.length, 2); assert.equal(f.store.activeWorkflow.isTemporary, true);
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
  const loaded = clone(f.root.state); assert.notEqual(loaded.id, original.workflow.id); delete loaded.id;
  const expected = clone(original.workflow); delete expected.id; assert.deepEqual(loaded, expected);
  assert.deepEqual(result, { status: 'opened', workflowName: original.name + '.json', nodeCount: 2, format: 'comfy-ui', workflowId: f.root.state.id });
  assert.equal(f.calls.find(call => call[0] === 'capture')[1], f.previous.path);
  assert.equal(f.calls.find(call => call[0] === 'load')[3].checkForRerouteMigration, true);
});

test('allows native migration to rename legacy node types and widgets without undoing it or imposing a recipe layout', async () => {
  const f = fixture({ onLoad({ root }) { root.state.nodes[0].type = 'CanonicalNode'; root.state.nodes[0].widgets_values = ['native migrated value']; } });
  assert.equal((await f.transfer.apply(request())).status, 'opened');
  assert.equal(f.root.state.nodes[0].type, 'CanonicalNode');
  assert.deepEqual(f.root.state.nodes[0].pos, [153.5, -64]);
});

test('accepts legacy typed-array geometry exports without normalizing or moving them', async () => {
  const graph = workflow(); graph.nodes[0].pos = { 0: 14.5, 1: -50 }; graph.nodes[0].size = { 0: 430, 1: 500 };
  const f = fixture(); await f.transfer.apply(request({ workflow: graph }));
  assert.deepEqual(f.root.state.nodes[0].pos, graph.nodes[0].pos);
  assert.deepEqual(f.root.state.nodes[0].size, graph.nodes[0].size);
});

test('uses native API loader with a temporary record, preserves prompt metadata and leaves native arrangement to ComfyUI', async () => {
  const prompt = { '3': { class_type: 'MissingModelLoader', inputs: { model_name: 'exact-file.safetensors' }, _meta: { title: 'original' } },
    '7': { class_type: 'PreviewImage', inputs: { images: ['3', 0] } } };
  const f = fixture(); const result = await f.transfer.apply(request({ format: 'comfy-api', workflow: prompt }));
  assert.equal(result.format, 'comfy-api'); assert.equal(result.nodeCount, 2);
  assert.equal(result.workflowId, 'native-api-uuid');
  assert.deepEqual(f.calls.find(call => call[0] === 'api-load')[2], prompt);
  assert.equal(f.calls.filter(call => call[0] === 'load').length, 0);
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
});

test('API import restores proven AWIW wireless selections in its own new tab without changing the existing work', async () => {
  const source = wiredImageFixture(), before = clone(source);
  const f = fixture({ apiGraph: source.graph, graphToPrompt({ root }) {
    return { output: normalizeWorkflow(root.state, source.schemas).prompt, workflow: clone(root.state) };
  } });
  const result = await f.transfer.apply(request({ format: 'comfy-api', workflow: source.prompt }));
  assert.equal(result.status, 'opened'); assert.equal(f.tabs.length, 2);
  assert.equal(f.root.state.links.length, 0);
  assert.ok(f.root.state.nodes.some(node => node.properties?.awiw_wireless_sources));
  assert.ok(sameExecutionPrompt(normalizeWorkflow(f.root.state, source.schemas).prompt, source.prompt));
  assert.deepEqual(source, before); assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
});

test('native before-load persistence retains the verified wireless draft for reopening in another browser tab', async () => {
  const source = wiredImageFixture();
  const f = fixture({ apiGraph: source.graph, persistDrafts: true, graphToPrompt({ root }) {
    return { output: normalizeWorkflow(root.state, source.schemas).prompt, workflow: clone(root.state) };
  } });
  await f.transfer.apply(request({ format: 'comfy-api', workflow: source.prompt }));
  const restoredDraft = f.drafts.get(f.store.activeWorkflow.path);
  assert.equal(f.calls.filter(call => call[0] === 'load').length, 2, 'reload only the new owned record to flush the native outgoing draft');
  assert.equal(restoredDraft.id, f.root.state.id);
  assert.equal(restoredDraft.links.length, 0);
  assert.ok(restoredDraft.nodes.some(node => node.properties?.awiw_wireless_sources));
  assert.ok(sameExecutionPrompt(normalizeWorkflow(restoredDraft, source.schemas).prompt, source.prompt));
  assert.deepEqual(f.drafts.get(f.previous.path), f.initial);
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
});

test('a changed native widget value after wireless reload restores the original wired import instead of changing execution', async () => {
  const source = wiredImageFixture();
  const f = fixture({ apiGraph: source.graph, persistDrafts: true, graphToPrompt({ root }) {
    const prompt = normalizeWorkflow(root.state, source.schemas).prompt;
    if (!root.state.links.length) {
      const sampler = Object.values(prompt).find(node => node.class_type === 'Anythingwhatiwant_SamplerStudio');
      sampler.inputs.steps = 99;
    }
    return { output: prompt, workflow: clone(root.state) };
  } });
  assert.equal((await f.transfer.apply(request({ format: 'comfy-api', workflow: source.prompt }))).status, 'opened');
  assert.deepEqual(f.root.state, source.graph);
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
  assert.equal(f.calls.filter(call => call[0] === 'load').length, 3);
  assert.deepEqual(f.drafts.get(f.store.activeWorkflow.path), source.graph, 'a rejected wireless intermediate is not left in the native draft cache');
});

test('native proof cannot restore over a third tab selected during wireless checking', async () => {
  const source = wiredImageFixture(); let checks = 0, third;
  const f = fixture({ apiGraph: source.graph, graphToPrompt({ root, store, tabs }) {
    const result = { output: normalizeWorkflow(root.state, source.schemas).prompt, workflow: clone(root.state) };
    if (++checks === 2) {
      third = { path: 'new-user-tab.json', tracker: { state: { id: 'new-user-tab', nodes: [], links: [] } } };
      tabs.push(third); store.activeWorkflow = third; root.state = clone(third.tracker.state);
    }
    return result;
  } });
  await assert.rejects(f.transfer.apply(request({ format: 'comfy-api', workflow: source.prompt })), { code: 'stale-workflow' });
  assert.equal(f.store.activeWorkflow, third); assert.equal(f.root.state.id, 'new-user-tab');
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
});

test('UI workflow imports keep their authored wires and do not run API wireless conversion', async () => {
  const source = wiredImageFixture(); let checks = 0;
  const f = fixture({ graphToPrompt() { checks++; throw new Error('UI imports must not enter API conversion'); } });
  await f.transfer.apply(request({ workflow: source.graph }));
  assert.equal(checks, 0); assert.deepEqual(f.root.state.links, source.graph.links);
});

test('feature detects native API support before advertising or touching the canvas', async () => {
  const f = fixture(); assert.deepEqual(f.transfer.discover().formats, ['comfy-ui', 'comfy-api']);
  delete f.app.loadApiJson; assert.deepEqual(f.transfer.discover().formats, ['comfy-ui']);
  await assert.rejects(f.transfer.apply(request({ format: 'comfy-api', workflow: { '1': { class_type: 'X', inputs: {} } } })), { code: 'unsupported-frontend' });
  assert.equal(f.calls.length, 0);
  delete f.store.createNewTemporary; assert.deepEqual(f.transfer.discover().formats, []);
});

test('cold-start discovery waits for an active native workflow before accessing the graph', () => {
  let graphReads = 0;
  const f = fixture(); f.store.activeWorkflow = null;
  Object.defineProperty(f.app, 'rootGraph', { configurable: true, get() {
    graphReads++;
    if (!f.store.activeWorkflow) throw new Error('Graph accessed before initialization');
    return f.root;
  } });
  assert.throws(() => f.transfer.discover(), { code: 'no-workflow' });
  assert.equal(graphReads, 0); assert.equal(f.calls.length, 0);
  f.store.activeWorkflow = f.previous;
  assert.deepEqual(f.transfer.discover().formats, ['comfy-ui', 'comfy-api']);
  assert.ok(graphReads > 0); assert.equal(f.calls.length, 0);
});

test('discovery reports native loading, busy operations and unavailable canvas as read-only readiness states', () => {
  const f = fixture();
  f.transfer.beforeConfigureGraph({ id: 'loading' });
  assert.throws(() => f.transfer.discover(), { code: 'workflow-loading' });
  f.transfer.afterConfigureGraph(); f.store.isBusy = true;
  assert.throws(() => f.transfer.discover(), { code: 'workflow-busy' });
  f.store.isBusy = false; f.root.serialize = null;
  assert.throws(() => f.transfer.discover(), { code: 'workflow-loading' });
  delete f.app.extensionManager.workflow;
  assert.throws(() => f.transfer.discover(), { code: 'workflow-loading' });
  assert.equal(f.calls.length, 0);
});

for (const fail of ['throw', 'swallow']) test(`recovers native ${fail} failure without capturing partial data into the previous tracker`, async () => {
  const f = fixture({ fail });
  await assert.rejects(f.transfer.apply(request()), /configure|preserve/);
  assert.equal(f.store.activeWorkflow, f.previous); assert.deepEqual(f.root.state, f.initial);
  assert.deepEqual(f.previous.tracker, { state: f.initial, undo: ['edit1'], redo: ['edit2'] });
  assert.deepEqual(f.tabs, [f.previous]);
  const captures = f.calls.filter(call => call[0] === 'capture');
  assert.equal(captures[0][1], f.previous.path); assert.notEqual(captures[1][1], f.previous.path);
});

test('recovers a failed API load using the same protected native tab path', async () => {
  const f = fixture({ fail: 'throw' });
  await assert.rejects(f.transfer.apply(request({ format: 'comfy-api', workflow: { '1': { class_type: 'X', inputs: {} } } })), /API configure/);
  assert.deepEqual(f.previous.tracker.state, f.initial); assert.deepEqual(f.root.state, f.initial);
  assert.equal(f.store.activeWorkflow, f.previous);
});

test('does not restore over a third tab selected during a failed native load', async () => {
  let third;
  const f = fixture({ onLoad({ root, store, transfer, tabs }) {
    const graph = { id: 'third', nodes: [], links: [] };
    third = { path: 'third.json', tracker: { state: clone(graph) } }; tabs.push(third);
    transfer.beforeConfigureGraph(graph); root.state = graph; store.activeWorkflow = third; transfer.afterConfigureGraph();
    throw new Error('user switched');
  } });
  await assert.rejects(f.transfer.apply(request()), /user switched/);
  assert.equal(f.store.activeWorkflow, third); assert.equal(f.root.state.id, 'third');
  assert.equal(f.calls.filter(call => call[0] === 'load').length, 1);
  assert.deepEqual(f.tabs, [f.previous, third]); assert.deepEqual(f.previous.tracker.state, f.initial);
});

test('detects a tab switch before load and removes only its unused temporary tab', async () => {
  const f = fixture({ onPreload({ store, root, transfer }) {
    const graph = { id: 'other', nodes: [], links: [] }; transfer.beforeConfigureGraph(graph);
    root.state = graph; store.activeWorkflow = { path: 'other.json' }; transfer.afterConfigureGraph();
  } });
  await assert.rejects(f.transfer.apply(request()), { code: 'stale-workflow' });
  assert.equal(f.root.state.id, 'other'); assert.equal(f.calls.filter(call => call[0] === 'load').length, 0);
});

test('a changed frame session stops before canvas mutation', async () => {
  let current = true;
  const f = fixture({ onPreload() { current = false; } });
  await assert.rejects(f.transfer.apply(request(), { isCurrent: () => current }), { code: 'stale-workflow' });
  assert.deepEqual(f.root.state, f.initial); assert.equal(f.tabs.length, 1);
});

test('rejects overlapping direct calls and leaves the first operation alone', async () => {
  let release, entered;
  const started = new Promise(resolve => { entered = resolve; });
  const f = fixture({ onPreload() { entered(); return new Promise(resolve => { release = resolve; }); } });
  const pending = f.transfer.apply(request()); await started;
  await assert.rejects(f.transfer.apply(request()), { code: 'transfer-busy' });
  release(); assert.equal((await pending).status, 'opened'); assert.equal(f.tabs.length, 2);
});

test('nested subgraphs are preserved and count toward the 2000-node limit', () => {
  const graph = workflow(); graph.definitions = { subgraphs: [{ id: 'subgraph', nodes: [{ id: 1, type: 'Inner', pos: [0, 0] }], links: [] }] };
  const result = validateWorkflowImport(request({ workflow: graph })); assert.equal(result.total, 3); assert.deepEqual(result.workflow, graph);
  graph.definitions.subgraphs[0].nodes = Array.from({ length: 1999 }, (_, id) => ({ id, type: 'Inner' }));
  assert.throws(() => validateWorkflowImport(request({ workflow: graph })), { code: 'workflow-too-large' });
});

test('enforces UTF-8 size rather than JS string length', () => {
  const graph = workflow(); graph.nodes[0].widgets_values = ['가'.repeat(Math.ceil(MAX_IMPORT_BYTES / 3))];
  assert.throws(() => validateWorkflowImport(request({ workflow: graph })), { code: 'workflow-too-large' });
});

for (const patch of [
  { name: '' }, { name: 'x'.repeat(241) }, { name: 'bad\nname' }, { format: 'unknown' }, { workflow: [] },
  { workflow: { nodes: [] } }, { workflow: { nodes: [{ id: 1, type: 'X' }, { id: '1', type: 'X' }] } },
  { workflow: { nodes: [{ id: 1, type: 'X', pos: [NaN, 0] }] } },
  { workflow: { nodes: [{ id: 1, type: 'X' }], links: {} } },
  { workflow: { nodes: [{ id: 1, type: 'X', widgets_values: [() => {}] }] } },
  { format: 'comfy-api', workflow: { '1': { class_type: 'X', inputs: { link: ['missing', 0] } } } },
  { format: 'comfy-api', workflow: { '1': { class_type: 'X', inputs: {} }, '01': { class_type: 'X', inputs: {} } } },
]) test(`rejects malformed import before touching native state: ${JSON.stringify(patch).slice(0, 80)}`, async () => {
  const f = fixture(); await assert.rejects(f.transfer.apply(request(patch))); assert.equal(f.calls.length, 0); assert.deepEqual(f.root.state, f.initial);
});

function bridgeFixture() {
  const replies = [], listeners = new Set();
  const parent = { postMessage(payload, origin) { replies.push({ payload, origin }); } };
  const scope = { parent, location: { ancestorOrigins: ['http://127.0.0.1:4173'] },
    addEventListener(type, listener) { if (type === 'message') listeners.add(listener); },
    removeEventListener(type, listener) { listeners.delete(listener); } };
  return { scope, replies, emit(data, patch = {}) { return Promise.all([...listeners].map(listener => listener({ data, source: parent, origin: 'http://127.0.0.1:4173', ...patch }))); } };
}
const message = (requestId, type, patch = {}) => ({ channel: WORKFLOW_IMPORT_CHANNEL, version: 1, requestId, type, ...patch });

test('import transport rejects foreign origins/sources and stale sessions, and accepts the separate channel', async () => {
  const f = bridgeFixture(); let calls = 0;
  const bridge = installWorkflowHandoffBridge({ scope: f.scope, channel: WORKFLOW_IMPORT_CHANNEL, maxRequestBytes: MAX_IMPORT_BYTES + 4096,
    discover: () => ({ formats: ['comfy-ui'] }), apply: () => { calls++; return { status: 'opened' }; } });
  await f.emit(message('d', 'discover'), { origin: 'https://external.invalid' });
  await f.emit(message('d', 'discover'), { source: {} }); assert.equal(f.replies.length, 1);
  await f.emit(message('d', 'discover')); assert.deepEqual(f.replies.at(-1).payload.data.formats, ['comfy-ui']);
  await f.emit(message('s', 'apply', { sessionId: 'old' })); assert.equal(f.replies.at(-1).payload.error.code, 'stale-session'); assert.equal(calls, 0);
  bridge.dispose();
});

test('transport replays the receipt instead of creating duplicate tabs, including in-flight requests', async () => {
  const f = bridgeFixture(); let calls = 0, release;
  const bridge = installWorkflowHandoffBridge({ scope: f.scope, channel: WORKFLOW_IMPORT_CHANNEL, maxRequestBytes: MAX_IMPORT_BYTES + 4096,
    discover: () => ({}), apply: () => { calls++; return new Promise(resolve => { release = resolve; }); } });
  const apply = message('once', 'apply', { sessionId: bridge.sessionId, ...request() });
  const a = f.emit(apply), b = f.emit(clone(apply)); release({ status: 'opened', workflowName: 'original', nodeCount: 2 }); await Promise.all([a, b]);
  await f.emit(apply); assert.equal(calls, 1); assert.equal(f.replies.filter(reply => reply.payload.type === 'result').length, 3);
  await f.emit({ ...apply, name: 'changed' }); assert.equal(f.replies.at(-1).payload.error.code, 'request-conflict'); assert.equal(calls, 1);
  bridge.dispose();
});

test('transport accepts workflows over the old recipe cap but rejects oversized UTF-8 messages explicitly', async () => {
  const f = bridgeFixture(); let calls = 0;
  const bridge = installWorkflowHandoffBridge({ scope: f.scope, channel: WORKFLOW_IMPORT_CHANNEL, maxRequestBytes: MAX_IMPORT_BYTES + 4096,
    discover: () => ({}), apply: () => { calls++; return { status: 'opened' }; } });
  const medium = request(); medium.workflow.extra.large = 'x'.repeat(2_000_000);
  await f.emit(message('large', 'apply', { sessionId: bridge.sessionId, ...medium })); assert.equal(calls, 1);
  medium.workflow.extra.large = '가'.repeat(1_300_000);
  await f.emit(message('too-large', 'apply', { sessionId: bridge.sessionId, ...medium }));
  assert.equal(calls, 1); assert.equal(f.replies.at(-1).payload.error.code, 'workflow-too-large'); bridge.dispose();
});
