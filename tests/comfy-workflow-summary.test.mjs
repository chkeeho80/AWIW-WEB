import test from 'node:test';
import assert from 'node:assert/strict';
import { createComfyCatalog } from '../backend/comfy-catalog.mjs';
import { createComfyHttpHandler } from '../backend/comfy-http.mjs';

const status = code => error => error.statusCode === code;
const row = (index, extras = {}) => ({ id: `workflow-${index}`, name: `Workflow ${index}`, updatedAt: '2026-10-01T00:00:00.000Z',
  prompt: { '1': { class_type: 'Fixture', inputs: { text: 'Stored original' } } }, graph: null, ...extras });
function fixture(rows = []) {
  const state = { workflows: rows, environments: [] };
  let closed = false, reads = 0, saves = 0, network = 0;
  const catalog = createComfyCatalog({ getState: () => { reads++; return state; }, save: async () => { saves++; },
    isClosing: () => closed, request: () => { network++; throw new Error('Summary discovery must not use the network'); } });
  const http = createComfyHttpHandler({ ...catalog, execution: {} });
  return { ...catalog, http, state, close: () => { closed = true; }, get counts() { return { reads, saves, network }; } };
}

test('saved workflow summaries page and search metadata while preserving stored order', () => {
  const rows = Array.from({ length: 175 }, (_, index) => row(index));
  const f = fixture(rows), first = f.workflows.listSummaries();
  assert.equal(first.items.length, 30);
  assert.deepEqual({ total: first.total, offset: first.offset, limit: first.limit, hasMore: first.hasMore }, { total: 175, offset: 0, limit: 30, hasMore: true });
  assert.deepEqual(first.items[0], { id: 'workflow-0', name: 'Workflow 0', updatedAt: '2026-10-01T00:00:00.000Z', nodeCount: 1, hasWorkflow: false, hasPrompt: true });
  assert.equal(f.workflows.listSummaries({ offset: 100, limit: 100 }).items.length, 75);
  assert.equal(f.workflows.listSummaries({ offset: 10, limit: 3 }).items[0].id, 'workflow-10');
  assert.equal(f.workflows.listSummaries({ query: '  WORKFLOW-17  ' }).total, 6);
  assert.equal(f.workflows.listSummaries({ query: 'Workflow 12' }).total, 11);
  assert.deepEqual(f.workflows.listSummaries({ query: 'missing', offset: 100 }), { items: [], total: 0, offset: 0, limit: 30, hasMore: false });
  assert.deepEqual(f.workflows.listSummaries({ offset: 999 }), { items: [], total: 175, offset: 175, limit: 30, hasMore: false });
  first.items[0].name = 'Changed';
  assert.equal(f.workflows.listSummaries().items[0].name, 'Workflow 0');
  assert.equal(f.state.workflows[0].name, 'Workflow 0');
  assert.equal(f.counts.saves, 0); assert.equal(f.counts.network, 0);
});

test('summary discovery slices before projection and never clones or serializes graph or prompt bodies', () => {
  let payloadReads = 0;
  const graph = { nodes: [{ id: 1 }, { id: 2 }], get extra() { payloadReads++; throw new Error('Large graph payload must not be visited'); } };
  const prompt = { '1': { get inputs() { payloadReads++; throw new Error('Prompt bodies must not be visited'); } } };
  const selected = row(0, { graph, prompt, rawSecret: 'do-not-copy', arbitrary: { large: 'x'.repeat(2_000_000) } });
  const offPage = row(1);
  Object.defineProperty(offPage, 'prompt', { enumerable: true, get() { payloadReads++; throw new Error('Off-page metadata must not be inspected'); } });
  const f = fixture([selected, offPage]), result = f.workflows.listSummaries({ limit: 1 });
  assert.deepEqual(result.items[0], { id: 'workflow-0', name: 'Workflow 0', updatedAt: '2026-10-01T00:00:00.000Z', nodeCount: 1, hasWorkflow: true, hasPrompt: true });
  assert.equal(payloadReads, 0);
  assert.ok(JSON.stringify(result).length < 300);
  assert.equal(JSON.stringify(result).includes('do-not-copy'), false);
  assert.equal(Object.hasOwn(result.items[0], 'graph'), false); assert.equal(Object.hasOwn(result.items[0], 'prompt'), false);
  const graphOnly = fixture([row(0, { prompt: undefined, graph: { nodes: [{}, {}, {}] } })]).workflows.listSummaries().items[0];
  assert.equal(graphOnly.nodeCount, 3); assert.equal(graphOnly.hasPrompt, false); assert.equal(graphOnly.hasWorkflow, true);
});

test('summary input rejects unsupported fields, accessors, invalid scalar types and unsafe pagination before reading state', () => {
  const f = fixture(); let reads = 0;
  const getter = { get query() { reads++; throw new Error('Do not execute'); } };
  const hidden = Object.defineProperty({}, 'query', { value: 'hidden' });
  for (const input of [null, [], 'text', new Date(), Object.create({ query: 'inherited' }), getter, hidden, { [Symbol('query')]: 'x' },
    { unknown: true }, { query: 1 }, { query: null }, { query: 'x'.repeat(201) }, { query: 'x\0y' }, { offset: null }, { offset: -1 },
    { offset: 0.1 }, { offset: Number.MAX_SAFE_INTEGER + 1 }, { offset: '10' }, { limit: null }, { limit: 0 }, { limit: 101 }, { limit: Infinity }, { limit: '30' }])
    assert.throws(() => f.workflows.listSummaries(input), status(400));
  assert.equal(reads, 0); assert.equal(f.counts.reads, 0);
  assert.equal(f.workflows.listSummaries(Object.assign(Object.create(null), { limit: 10 })).limit, 10);
  f.close();
  assert.throws(() => f.workflows.listSummaries(), status(503)); assert.throws(() => f.workflows.list(), status(503));
});

test('HTTP summary view maps numeric filters and preserves the legacy full workflow list', async () => {
  const f = fixture([row(0, { graph: { nodes: [{ id: 1 }], extra: { layout: 'preserved' } } }), row(1), row(2)]);
  const legacy = await f.http({ method: 'GET', path: '/api/comfy/workflows' });
  assert.deepEqual(legacy, { data: { items: f.workflows.list() } });
  legacy.data.items[0].prompt['1'].inputs.text = 'Changed';
  assert.equal(f.workflows.list()[0].prompt['1'].inputs.text, 'Stored original');
  assert.equal(f.workflows.list()[0].graph.extra.layout, 'preserved');
  const filters = { query: 'workflow', offset: 1, limit: 1 };
  for (const query of [new URLSearchParams('view=summary&query=workflow&offset=1&limit=1'), { view: 'summary', ...filters }])
    assert.deepEqual(await f.http({ method: 'GET', path: '/api/comfy/workflows', query }), { data: f.workflows.listSummaries(filters) });
  assert.equal(f.counts.saves, 0); assert.equal(f.counts.network, 0);
});

test('HTTP summary view rejects invalid views and query filters without falling back to the full payload', async () => {
  const f = fixture([row(0)]); let getters = 0;
  for (const query of [new URLSearchParams('view=full'), new URLSearchParams('view='), new URLSearchParams('view=summary&offset=-1'),
    new URLSearchParams('view=summary&offset=0.1'), new URLSearchParams('view=summary&offset='), new URLSearchParams('view=summary&limit=101'),
    new URLSearchParams('view=summary&limit=9007199254740992'), new URLSearchParams('view=summary&limit=1&unknown=ignored'),
    { view: 'summary', get query() { getters++; throw new Error('Do not execute'); } },
    new URLSearchParams('view=summary&view=full'), new URLSearchParams('view=summary&limit=1&limit=2'),
    { get view() { getters++; throw new Error('Do not execute'); } }, { view: null }, { view: 1 }, { view: 'summary', query: ['array'] }])
    await assert.rejects(f.http({ method: 'GET', path: '/api/comfy/workflows', query }), status(400));
  assert.equal(getters, 0); assert.equal(f.counts.reads, 0);
});

test('saving and legacy full snapshots retain graph/prompt data alongside summary discovery', async () => {
  const f = fixture(), prompt = { '1': { class_type: 'Fixture', inputs: { text: 'Original full workflow' } } };
  const saved = await f.workflows.save({ name: 'New saved workflow', prompt });
  assert.equal(saved.created, true);
  assert.deepEqual(f.workflows.list()[0].prompt, prompt);
  const summary = (await f.http({ method: 'GET', path: '/api/comfy/workflows', query: new URLSearchParams('view=summary') })).data;
  assert.equal(summary.items[0].id, saved.item.id); assert.equal(summary.items[0].name, 'New saved workflow');
  assert.equal(summary.items[0].nodeCount, 1); assert.equal(summary.items[0].hasPrompt, true); assert.equal(summary.items[0].hasWorkflow, false);
  assert.equal(f.counts.saves, 1); assert.equal(f.counts.network, 0);
  assert.deepEqual((await f.http({ method: 'GET', path: '/api/comfy/workflows' })).data.items[0].prompt, prompt);
});
