import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyInspectionOperations } from '../backend/comfy-inspection-operations.mjs';
import { createComfyInspectionHttpHandler } from '../backend/comfy-inspection-http.mjs';

const schemas = {
  Source: { display_name: 'Image source', category: 'testing', input: { required: { size: ['INT', { min: 1, max: 100 }] } }, output: ['IMAGE'], output_node: false },
  Sink: { display_name: 'Image output', category: 'testing', input: { required: { images: ['IMAGE'] } }, output: [], output_node: true },
};
const workflow = () => ({ '1': { class_type: 'Source', inputs: { size: 10 } }, '2': { class_type: 'Sink', inputs: { images: ['1', 0] } } });
const status = code => error => error.statusCode === code;
const defer = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture({ request = async () => schemas, isClosing = () => false } = {}) {
  const environment = { id: 'one', url: 'http://127.0.0.1:8188/', token: 'private' }, calls = [];
  const operations = createComfyInspectionOperations({ getEnvironment: id => id === 'one' ? environment : null, isClosing,
    request: async (...args) => { calls.push(args); return request(...args); } });
  return { operations, calls, environment, handle: createComfyInspectionHttpHandler({ operations }) };
}

test('common and HTTP inspection agree while only reading object_info and leaving stored workflows and jobs unchanged', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-inspection-')), calls = [];
  const server = createServer((req, res) => {
    calls.push({ method: req.method, path: req.url }); res.setHeader('Content-Type', 'application/json');
    if (req.url === '/object_info') return res.end(JSON.stringify(schemas));
    const name = decodeURIComponent(req.url.slice('/object_info/'.length));
    if (req.url.startsWith('/object_info/')) return res.end(JSON.stringify(schemas[name] ? { [name]: schemas[name] } : {}));
    res.statusCode = 500; res.end('{}');
  });
  await listenForFetch(server);
  const service = await createComfyService({ dataDir });
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); await rm(dataDir, { recursive: true, force: true }); });
  const environment = (await service.environments.save({ name: 'Test', url: `http://127.0.0.1:${server.address().port}/` })).item;
  const input = { environmentId: environment.id, workflow: workflow() };
  const before = await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8');
  const direct = await service.inspection.validateWorkflow(input);
  const http = await service.handle({ method: 'POST', path: `/api/comfy/environments/${environment.id}/validate-workflow`, body: { environmentId: 'wrong', workflow: workflow() } });
  assert.deepEqual(http.data, direct); assert.equal(direct.valid, true); assert.equal(direct.nativeValidation, 'not-run');
  const nodes = await service.inspection.searchNodes({ environmentId: environment.id, query: 'image', limit: 1 });
  assert.equal(nodes.items.length, 1); assert.equal(nodes.total, 2); assert.equal(nodes.hasMore, true);
  const detail = await service.inspection.describeNode({ environmentId: environment.id, classType: 'Source' });
  assert.equal(detail.inputs.required[0].max, 100); assert.equal(detail.environmentId, environment.id);
  await assert.rejects(service.inspection.describeNode({ environmentId: environment.id, classType: 'Missing' }), status(404));
  const legacy = await service.handle({ method: 'GET', path: `/api/comfy/environments/${environment.id}/schema` });
  assert.deepEqual(legacy.data, { nodes: schemas });
  assert.equal(await readFile(join(dataDir, 'comfy', 'state.json'), 'utf8'), before);
  assert.ok(calls.every(call => call.method === 'GET' && call.path.startsWith('/object_info')));
  assert.equal(service.workflows.list().length, 0);
});

test('input admission rejects malformed, large and pre-cancelled requests without starting a read or running getters', async () => {
  const f = fixture(), abort = new AbortController(); abort.abort();
  const hidden = Object.defineProperty({ environmentId: 'one' }, 'limit', { value: 0 });
  const hiddenOptions = Object.defineProperty({}, 'unknown', { value: true });
  let getters = 0;
  const accessor = Object.defineProperty({ environmentId: 'one' }, 'workflow', { enumerable: true, get() { getters++; return workflow(); } });
  const invalid = [
    f.operations.searchNodes({ environmentId: 'missing' }),
    f.operations.searchNodes({ environmentId: 'one', limit: 101 }),
    f.operations.searchNodes(hidden),
    f.operations.searchNodes({ environmentId: 'one' }, hiddenOptions),
    f.operations.searchNodes({ environmentId: 'one' }, { signal: abort.signal }),
    f.operations.describeNode({ environmentId: 'one', classType: '..' }),
    f.operations.describeNode({ environmentId: 'one', classType: '.' }),
    f.operations.validateWorkflow(accessor),
    f.operations.validateWorkflow({ environmentId: 'one', workflow: { '1': { class_type: 'Source', inputs: { text: 'x'.repeat(3500000) } } } }),
    f.operations.validateWorkflow({ environmentId: 'one', workflow: workflow(), prompt: workflow() }),
    f.handle({ method: 'POST', path: '/api/comfy/environments/one/validate-workflow', body: accessor }),
  ];
  const results = await Promise.allSettled(invalid);
  assert.ok(results.every(result => result.status === 'rejected' && [400, 404, 499].includes(result.reason.statusCode)));
  assert.equal(getters, 0); assert.equal(f.calls.length, 0);
});

test('HTTP search validates numeric queries and methods and decodes selected class names', async () => {
  const f = fixture({ request: async () => ({ 'A/B': schemas.Source }) });
  const detail = await f.handle({ method: 'GET', path: '/api/comfy/environments/one/nodes/A%2FB' });
  assert.equal(detail.data.classType, 'A/B'); assert.equal(f.calls[0][1], 'object_info/A%2FB');
  await assert.rejects(f.handle({ method: 'GET', path: '/api/comfy/environments/one/nodes', query: new URLSearchParams('limit=1.5') }), status(400));
  await assert.rejects(f.handle({ method: 'POST', path: '/api/comfy/environments/one/nodes' }), status(405));
  await assert.rejects(f.handle({ method: 'GET', path: '/api/comfy/environments/one/validate-workflow' }), status(405));
  await assert.rejects(f.handle({ method: 'GET', path: '/api/comfy/environments/%XX/nodes' }), status(400));
  assert.equal(await f.handle({ method: 'GET', path: '/api/comfy/environments/one/schema' }), null);
  assert.equal(f.calls.length, 1);
});

test('simultaneous discovery and validation share one schema read with independent cancellation and detached inputs', async () => {
  const pending = defer(), f = fixture({ request: () => pending.promise }), abort = new AbortController();
  const query = { environmentId: 'one', query: 'source', limit: 1 }, input = { environmentId: 'one', workflow: workflow() };
  const search = f.operations.searchNodes(query, { signal: abort.signal }), checked = f.operations.validateWorkflow(input);
  query.query = 'absent'; input.workflow['1'].inputs.size = -1; f.environment.token = 'changed';
  await tick(); assert.equal(f.calls.length, 1); assert.equal(f.calls[0][0].token, 'private');
  abort.abort(); await assert.rejects(search, status(499));
  pending.resolve(schemas); const result = await checked; assert.equal(result.valid, true);
  result.warnings[0].message = 'Changed';
  const next = await f.operations.validateWorkflow({ environmentId: 'one', workflow: workflow() });
  assert.notEqual(next.warnings[0].message, 'Changed'); assert.equal(f.calls.length, 2, 'settled schemas are not kept as a stale cache');
});

test('targeted descriptions use full schema fallback only for unsupported endpoint responses', async () => {
  const f = fixture({ request: async (_env, path) => { if (path.includes('/')) throw { upstreamStatus: 404 }; return schemas; } });
  assert.equal((await f.operations.describeNode({ environmentId: 'one', classType: ' Source ' })).classType, 'Source');
  assert.deepEqual(f.calls.map(call => call[1]), ['object_info/Source', 'object_info']);
  const broken = fixture({ request: async () => { throw { upstreamStatus: 500 }; } });
  await assert.rejects(broken.operations.describeNode({ environmentId: 'one', classType: 'Source' }));
  assert.equal(broken.calls.length, 1);
});

test('parent shutdown prevents new reads and rejects late results; cancelled late rejection is consumed', async () => {
  let closing = false; const pending = defer(), f = fixture({ request: () => pending.promise, isClosing: () => closing });
  const read = f.operations.searchNodes({ environmentId: 'one' }); await tick(); closing = true;
  await assert.rejects(f.operations.searchNodes({ environmentId: 'one' }), status(503));
  pending.resolve(schemas); await assert.rejects(read, status(503)); assert.equal(f.calls.length, 1);
  const late = defer(), aborted = fixture({ request: () => late.promise }), abort = new AbortController();
  const cancelled = aborted.operations.searchNodes({ environmentId: 'one' }, { signal: abort.signal }); await tick(); abort.abort();
  await assert.rejects(cancelled, status(499)); late.reject(new Error('Late transport failure')); await tick();
});
