import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyCatalog } from '../backend/comfy-catalog.mjs';
import { createComfyHttpHandler } from '../backend/comfy-http.mjs';

const status = code => error => error.statusCode === code;
const prompt = text => ({ '1': { class_type: 'Fixture', inputs: { text } } });
function fixture(rows = []) {
  const state = { workflows: rows, environments: [] };
  let closed = false, reads = 0, saves = 0, network = 0, schemaRead;
  const catalog = createComfyCatalog({ getState: () => { reads++; return state; },
    save: async () => { saves++; }, isClosing: () => closed,
    getEnvironment: id => ({ id }), request: async () => { network++; return schemaRead ? await schemaRead()
      : { Fixture: { input: { required: { text: ['STRING'] } }, output: ['STRING'] } }; } });
  return { ...catalog, state, http: createComfyHttpHandler({ ...catalog, execution: {} }),
    close: () => { closed = true; }, setSchemaRead: value => { schemaRead = value; },
    get counts() { return { reads, saves, network }; } };
}

test('explicit workflow reads detach only the requested graph and prompt without network or persistence', async () => {
  const stored = { id: 'workflow-one', name: 'Original', updatedAt: '2026-10-01T00:00:00Z', prompt: prompt('Keep input'),
    graph: { nodes: [{ id: 1, widgets_values: ['Keep graph'] }], extra: { layout: 'Keep layout' } },
    extraSecret: 'Unrelated stored field' };
  const offPage = { id: 'workflow-two', get prompt() { throw new Error('Other workflow was inspected'); } };
  const f = fixture([stored, offPage]), selected = f.workflows.get('workflow-one');
  assert.deepEqual(selected, { id: stored.id, name: stored.name, updatedAt: stored.updatedAt, prompt: stored.prompt, graph: stored.graph });
  selected.prompt['1'].inputs.text = 'Changed returned prompt';
  selected.graph.extra.layout = 'Changed returned layout';
  assert.equal(stored.prompt['1'].inputs.text, 'Keep input'); assert.equal(stored.graph.extra.layout, 'Keep layout');
  assert.deepEqual((await f.http({ method: 'GET', path: '/api/comfy/workflows/workflow-one' })).data, f.workflows.get('workflow-one'));
  assert.equal(f.counts.network, 0); assert.equal(f.counts.saves, 0);
  assert.throws(() => f.workflows.get('missing'), status(404));
  f.close(); assert.throws(() => f.workflows.get('workflow-one'), status(503));
});

test('explicit reads reject invalid IDs, accessors and UTF-8 oversized stored records', () => {
  const f = fixture();
  for (const id of ['', null, 1, [], {}, '../escape', 'with space', 'with/slash', 'x'.repeat(201)])
    assert.throws(() => f.workflows.get(id), status(400));
  assert.equal(f.counts.reads, 0);
  let getters = 0;
  f.state.workflows.push({ id: 'workflow-getter', get prompt() { getters++; throw new Error('Do not execute'); } });
  assert.throws(() => f.workflows.get('workflow-getter'), status(400));
  f.state.workflows.push({ id: 'workflow-hook', prompt: prompt('Stored'), graph: {
    nodes: [{ id: 1 }], toJSON() { getters++; throw new Error('Do not execute'); } } });
  assert.throws(() => f.workflows.get('workflow-hook'), status(400));
  f.state.workflows.push({ id: 'workflow-large', prompt: prompt('가'.repeat(1_170_000)), graph: null });
  assert.throws(() => f.workflows.get('workflow-large'), status(413));
  assert.equal(getters, 0); assert.equal(f.counts.saves, 0); assert.equal(f.counts.network, 0);
});

test('summary save receipts stay small while full stored workflow is preserved for explicit reads', async () => {
  const f = fixture(), large = prompt('한글'.repeat(200_000));
  const created = await f.http({ method: 'POST', path: '/api/comfy/workflows', query: new URLSearchParams('view=summary'),
    body: { name: 'Large workflow', workflow: large } });
  assert.equal(created.status, 201); assert.equal(created.data.created, true);
  assert.equal(Object.hasOwn(created.data.item, 'prompt'), false); assert.equal(Object.hasOwn(created.data.item, 'graph'), false);
  assert.ok(Buffer.byteLength(JSON.stringify(created)) < 500);
  assert.equal(created.data.item.nodeCount, 1); assert.equal(created.data.item.hasPrompt, true);
  const id = created.data.item.id;
  assert.deepEqual(f.workflows.get(id).prompt, large);
  const edited = await f.http({ method: 'POST', path: '/api/comfy/workflows', query: { view: 'summary' },
    body: { id, name: 'Renamed', workflow: large } });
  assert.equal(edited.status, 200); assert.equal(edited.data.created, false); assert.equal(edited.data.item.name, 'Renamed');
  assert.equal(f.state.workflows.length, 1);
  const legacy = await f.http({ method: 'POST', path: '/api/comfy/workflows', body: { id, name: 'Legacy receipt', workflow: large } });
  assert.equal(legacy.status, 200); assert.deepEqual(legacy.data.prompt, large);
  assert.equal(f.counts.saves, 3); assert.equal(f.counts.network, 0);
});

test('workflow save safely snapshots input before schema wait and stops before mutation on shutdown', async () => {
  const f = fixture(); let entered, release;
  const started = new Promise(resolve => { entered = resolve; }), resumed = new Promise(resolve => { release = resolve; });
  f.setSchemaRead(async () => { entered(); await resumed; return { Fixture: { input: { required: { text: ['STRING'] } } } }; });
  const body = { environmentId: 'env-one', name: 'Graph', workflow: { nodes: [{ id: 1, type: 'Fixture', widgets_values: ['Original'] }], links: [] } };
  const saving = f.workflows.saveSummary(body);
  await started; body.workflow.nodes[0].widgets_values[0] = 'Caller modified input';
  release(); const receipt = await saving;
  assert.equal(f.workflows.get(receipt.item.id).prompt['1'].inputs.text, 'Original');
  const closing = fixture(); let closingEntered, closingRelease;
  const pending = new Promise(resolve => { closingEntered = resolve; }), gate = new Promise(resolve => { closingRelease = resolve; });
  closing.setSchemaRead(async () => { closingEntered(); await gate; return { Fixture: { input: { required: { text: ['STRING'] } } } }; });
  const abandoned = closing.workflows.saveSummary(body);
  await pending; closing.close(); closingRelease();
  await assert.rejects(abandoned, status(503));
  assert.equal(closing.state.workflows.length, 0); assert.equal(closing.counts.saves, 0);
});

test('workflow save rejects accessor and oversized inputs before schema lookup or mutation', async () => {
  const f = fixture(); let getters = 0;
  const bad = [ { get workflow() { getters++; throw new Error('Do not execute'); } },
    { workflow: prompt('가'.repeat(1_170_000)) },
    { id: '../escape', workflow: prompt('Stored') },
    { workflow: { nodes: [{ id: 1, type: 'Fixture', get widgets_values() { getters++; throw new Error('Do not execute'); } }] } },
    { workflow: { '1': { class_type: 'Fixture', inputs: { text: 'x', toJSON() { getters++; throw new Error('Do not execute'); } } } } } ];
  for (const body of bad) await assert.rejects(f.workflows.saveSummary(body), status(400));
  assert.equal(getters, 0); assert.equal(f.counts.network, 0); assert.equal(f.counts.saves, 0);
  assert.equal(f.state.workflows.length, 0);
});

test('summary saves reject graph-plus-prompt expansion before mutation while legacy save remains compatible', async () => {
  const original = { id: 'workflow-one', name: 'Keep original', updatedAt: '2026-10-01T00:00:00Z', prompt: prompt('Original'), graph: null };
  const f = fixture([original]), graph = { nodes: [{ id: 1, type: 'Fixture', widgets_values: ['가'.repeat(600_000)] }], links: [] };
  // The source is under3.5MB but its retained graph and translated prompt
  // together exceed the explicit-read limit. Reject both creates and edits.
  for (const id of [undefined, original.id]) await assert.rejects(f.workflows.saveSummary({ name: 'Too large after normalization',
    environmentId: 'env-one', workflow: graph, ...(id ? { id } : {}) }), status(400));
  assert.equal(f.state.workflows.length, 1); assert.equal(f.state.workflows[0], original); assert.equal(f.counts.saves, 0);
  const legacy = await f.workflows.save({ environmentId: 'env-one', workflow: graph });
  assert.equal(legacy.created, true); assert.equal(legacy.item.graph.nodes[0].widgets_values[0], graph.nodes[0].widgets_values[0]);
  assert.equal(legacy.item.prompt['1'].inputs.text, graph.nodes[0].widgets_values[0]);
  assert.equal(f.state.workflows.length, 2); assert.equal(f.counts.saves, 1);
  assert.throws(() => f.workflows.get(legacy.item.id), status(413));
});

test('explicit GET and summary POST reject unsupported and duplicate query fields before reading or saving', async () => {
  const f = fixture(); let getters = 0;
  const invalid = [new URLSearchParams('view=summary&view=summary'), new URLSearchParams('view=full'),
    new URLSearchParams('view=summary&limit=1'), new URLSearchParams('unknown=ignored'), { view: null },
    { get view() { getters++; throw new Error('Do not execute'); } }, { view: 'summary', get unknown() { getters++; throw new Error('Do not execute'); } }];
  for (const query of invalid) await assert.rejects(f.http({ method: 'POST', path: '/api/comfy/workflows', query,
    body: { workflow: prompt('Stored') } }), status(400));
  for (const query of [new URLSearchParams('view=summary'), new URLSearchParams('id=x&id=y'), { unknown: true },
    { get view() { getters++; throw new Error('Do not execute'); } }])
    await assert.rejects(f.http({ method: 'GET', path: '/api/comfy/workflows/workflow-one', query }), status(400));
  assert.equal(getters, 0); assert.equal(f.counts.reads, 0); assert.equal(f.counts.saves, 0); assert.equal(f.counts.network, 0);
});
