import test from 'node:test';
import assert from 'node:assert/strict';
import * as z from 'zod/v4';
import { createComfyDiagnosticTools } from '../mcp/diagnostic-tools.mjs';

const environmentId = 'fixture-environment', jobId = '71c409c7-f1e1-4c48-9bf7-2cb51f7193a4', revision = 'a'.repeat(64);
const secret = 'diagnostic-private-token C:/private/ComfyUI', stamp = '2026-10-02T00:00:00.000Z';
const reads = ['diagnostics_list', 'diagnostic_get', 'diagnostic_log_read'], writes = ['diagnostic_run', 'diagnostic_cancel'];
const names = [...reads, ...writes], prefix = `/api/comfy/environments/${environmentId}/management/mcp/diagnostics`;
const input = { diagnostics_list: { environmentId }, diagnostic_get: { environmentId, jobId }, diagnostic_log_read: { environmentId, jobId },
  diagnostic_run: { environmentId, helper: 'python', requestId: jobId }, diagnostic_cancel: { environmentId, jobId } };
const job = patch => ({ environmentId, jobId, revision, helper: 'python', status: 'running', startedAt: stamp, finishedAt: null,
  hasError: false, cancelRequested: false, canCancel: true, outputLength: 5, retainedTruncated: false, origin: 'mcp', requestId: jobId, ...patch });
const page = patch => ({ environmentId, revision, offset: 0, limit: 30, total: 1, hasMore: false, retainedLimit: 100, jobs: [job()], ...patch });
const log = patch => ({ environmentId, jobId, revision, offset: 0, nextOffset: 5, limit: 8000, totalLength: 5, text: 'hello', hasMore: false,
  retainedTruncated: false, complete: false, ...patch });
const find = (tools, name) => { const tool = tools.find(tool => tool.name === 'awiw_comfy_' + name); assert.ok(tool, name); return tool; };
const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
  ? { ...Object.fromEntries(Object.entries(value).map(([key, value]) => [key, poison(value)])), path: secret, root: secret, python: secret,
    pid: 1234, token: secret, error: secret, command: secret, output: secret, raw: { secret } } : value;
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /diagnostic-private-token|"(?:path|root|python|pid|token|error|command|output|raw)":/);
const unsupported = error => error.statusCode === 502 && error.message === 'The Comfy diagnostic summary is unsupported.';

test('diagnostic writes require their own literal grant and catalog discovery has no HTTP side effects', () => {
  const http = { request() { assert.fail('Discovery cannot execute a diagnostic.'); } }, defaults = reads.map(name => 'awiw_comfy_' + name);
  assert.deepEqual(createComfyDiagnosticTools(http).map(tool => tool.name), defaults);
  for (const allowComfyDiagnostics of [false, 'true', 1, null, {}, []])
    assert.deepEqual(createComfyDiagnosticTools(http, { allowComfyDiagnostics }).map(tool => tool.name), defaults);
  assert.deepEqual(createComfyDiagnosticTools(http, { allowExecution: true, allowRuntimeControl: true, allowConsoleRecords: true,
    allowComfyMaintenance: true, allowComfyNodePack: true }).map(tool => tool.name), defaults);
  const tools = createComfyDiagnosticTools(http, { allowComfyDiagnostics: true });
  assert.deepEqual(tools.map(tool => tool.name), names.map(name => 'awiw_comfy_' + name));
  for (const name of names) assert.deepEqual(find(tools, name).annotations, { readOnlyHint: reads.includes(name), destructiveHint: false,
    idempotentHint: true, openWorldHint: false });
  assert.match(find(tools, 'diagnostic_run').description, /jobId equals requestId/);
  assert.match(find(tools, 'diagnostic_run').description, /missing or evicted record does not prove/);
  assert.match(find(tools, 'diagnostic_cancel').description, /Legacy UI diagnostics/);
  assert.match(find(tools, 'diagnostic_log_read').description, /independently of hasMore/);
});

test('strict schemas expose only bound identities, fixed helper choices and bounded revision-pinned paging', () => {
  const tools = createComfyDiagnosticTools({}, { allowComfyDiagnostics: true });
  for (const name of names) {
    const schema = z.toJSONSchema(find(tools, name).inputSchema);
    assert.equal(schema.type, 'object'); assert.equal(schema.additionalProperties, false);
    assert.doesNotMatch(JSON.stringify(schema), /"(?:path|url|token|command|code|args|packages|action|shell|root|method|headers|scope)":/);
  }
  assert.deepEqual(z.toJSONSchema(find(tools, 'diagnostic_run').inputSchema).properties.helper.enum, ['python', 'dependencies', 'packages', 'torch']);
  assert.equal(z.toJSONSchema(find(tools, 'diagnostic_log_read').inputSchema).properties.limit.maximum, 16000);
  assert.equal(z.toJSONSchema(find(tools, 'diagnostics_list').inputSchema).properties.offset.maximum, 100);
});

test('named operations use fixed routes and forward only parsed inputs and caller cancellation', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createComfyDiagnosticTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path === prefix) return page();
    if (request.path.endsWith('/log')) return log();
    if (request.path.endsWith('/run')) return job({ reused: false });
    if (request.path.endsWith('/cancel')) return job({ cancelRequested: true, requested: true });
    return job();
  } }, { allowComfyDiagnostics: true });
  for (const name of names) publicOnly(await find(tools, name).execute(input[name], { signal }));
  assert.deepEqual(calls.map(call => call.request), [
    { path: prefix, query: { offset: 0, limit: 30 } }, { path: prefix + '/' + jobId },
    { path: prefix + '/' + jobId + '/log', query: { offset: 0, limit: 8000 } },
    { method: 'POST', path: prefix + '/run', body: { helper: 'python', requestId: jobId } },
    { method: 'POST', path: prefix + '/' + jobId + '/cancel', body: {} },
  ]); assert.ok(calls.every(call => call.signal === signal));
});

test('invalid IDs, arbitrary execution fields, helpers, request IDs and unpinned pages fail before HTTP', async () => {
  let calls = 0; const tools = createComfyDiagnosticTools({ async request() { calls++; return {}; } }, { allowComfyDiagnostics: true });
  for (const name of names) {
    for (const field of ['environmentId', ...(input[name].jobId ? ['jobId'] : [])]) for (const value of ['', '../job', 'a/b', 'a%2fb', 'a\\b',
      'a\n', 'a\u200b', '\ud800', 'a'.repeat(201), null, 1, undefined])
      await assert.rejects(find(tools, name).execute({ ...input[name], [field]: value }));
    for (const extra of [{ command: 'echo no' }, { code: 'print(1)' }, { args: ['--version'] }, { packages: ['torch'] }, { action: 'end' },
      { path: secret }, { token: secret }, { url: 'https://other.example' }, { method: 'POST' }, { headers: {} }, { scope: true }])
      await assert.rejects(find(tools, name).execute({ ...input[name], ...extra }));
  }
  for (const name of ['diagnostics_list', 'diagnostic_log_read']) {
    await assert.rejects(find(tools, name).execute({ ...input[name], offset: 1 }));
    for (const value of ['', 'A'.repeat(64), 'a'.repeat(63), revision + '\n', null])
      await assert.rejects(find(tools, name).execute({ ...input[name], revision: value }));
    for (const value of [-1, 0.5, '0', null]) await assert.rejects(find(tools, name).execute({ ...input[name], offset: value }));
    for (const value of [0, 1.5, '30', null, 16001]) await assert.rejects(find(tools, name).execute({ ...input[name], limit: value }));
  }
  for (const helper of ['constructor', '__proto__', 'pip', 'Python', '', null, 1])
    await assert.rejects(find(tools, 'diagnostic_run').execute({ ...input.diagnostic_run, helper }));
  for (const requestId of ['another-id', jobId.toUpperCase(), jobId + '\n', null, undefined])
    await assert.rejects(find(tools, 'diagnostic_run').execute({ ...input.diagnostic_run, requestId }));
  await assert.rejects(find(tools, 'diagnostics_list').execute({ environmentId, offset: 101, revision }));
  await assert.rejects(find(tools, 'diagnostic_log_read').execute({ environmentId, jobId, offset: 60001, revision }));
  assert.equal(calls, 0);
});

test('defensive metadata projection excludes raw output, commands, paths, PIDs, errors and nested secrets', async () => {
  let response; const tools = createComfyDiagnosticTools({ async request() { return poison(response); } }, { allowComfyDiagnostics: true });
  response = page(); assert.deepEqual(await find(tools, 'diagnostics_list').execute(input.diagnostics_list), response);
  response = job(); assert.deepEqual(await find(tools, 'diagnostic_get').execute(input.diagnostic_get), response);
  response = job({ reused: true }); assert.deepEqual(await find(tools, 'diagnostic_run').execute(input.diagnostic_run), response);
  response = job({ requested: true, cancelRequested: true }); assert.deepEqual(await find(tools, 'diagnostic_cancel').execute(input.diagnostic_cancel), response);
  response = log(); assert.deepEqual(await find(tools, 'diagnostic_log_read').execute(input.diagnostic_log_read), response);
});

test('metadata binds namespace, durable MCP request intent and honest cancellation without hiding legacy diagnostics', async () => {
  let response; const tools = createComfyDiagnosticTools({ async request() { return response; } });
  for (const patch of [{ environmentId: 'other' }, { jobId: 'other' }, { revision: 'A'.repeat(64) }, { helper: null }, { helper: 'pip' },
    { origin: 'other' }, { requestId: null }, { requestId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }, { status: 'ended' },
    { status: 'complete', canCancel: true }, { startedAt: '2026-02-30T00:00:00.000Z' }, { finishedAt: '' }, { outputLength: 60001 },
    { hasError: secret }, { cancelRequested: null }, { retainedTruncated: 1 }]) {
    response = job(patch); await assert.rejects(find(tools, 'diagnostic_get').execute(input.diagnostic_get), unsupported);
  }
  response = job({ origin: 'legacy', requestId: null, helper: null, status: 'complete', finishedAt: stamp, canCancel: false });
  assert.deepEqual(await find(tools, 'diagnostic_get').execute(input.diagnostic_get), response);
  response = job({ origin: 'legacy', requestId: null, canCancel: true });
  await assert.rejects(find(tools, 'diagnostic_get').execute(input.diagnostic_get), unsupported);
});

test('list receipts bind revision, retained cap, paging, row counts and unique identities', async () => {
  let response; const tools = createComfyDiagnosticTools({ async request() { return response; } });
  for (const patch of [{ environmentId: 'other' }, { revision: 'A'.repeat(64) }, { offset: 1 }, { limit: 29 }, { limit: 0 }, { total: 101 },
    { hasMore: true }, { retainedLimit: 101 }, { jobs: [] }, { total: 2, jobs: [job(), job()] }, { jobs: [job({ environmentId: 'other' })] }]) {
    response = page(patch); await assert.rejects(find(tools, 'diagnostics_list').execute(input.diagnostics_list), unsupported);
  }
  response = page({ revision: 'b'.repeat(64) });
  await assert.rejects(find(tools, 'diagnostics_list').execute({ environmentId, revision }), unsupported);
  response = page({ offset: 10, jobs: [] });
  await assert.rejects(find(tools, 'diagnostics_list').execute({ environmentId, offset: 10, revision }), unsupported);
});

test('log receipts preserve complete UTF16 and allow ended paged output while bounding retained text', async () => {
  let response; const tools = createComfyDiagnosticTools({ async request() { return response; } });
  for (const patch of [{ environmentId: 'other' }, { jobId: 'other' }, { offset: 1 }, { limit: 7999 }, { text: '\ud800' }, { text: 'control\x01' },
    { nextOffset: 4 }, { totalLength: 60001 }, { hasMore: true }, { complete: null }, { text: '', nextOffset: 0, hasMore: true }]) {
    response = log(patch); await assert.rejects(find(tools, 'diagnostic_log_read').execute(input.diagnostic_log_read), unsupported);
  }
  response = log({ text: '🌿', nextOffset: 2, totalLength: 2, limit: 2 });
  assert.deepEqual(await find(tools, 'diagnostic_log_read').execute({ environmentId, jobId, limit: 2 }), response);
  response = log({ limit: 5, totalLength: 10, hasMore: true, complete: true });
  assert.deepEqual(await find(tools, 'diagnostic_log_read').execute({ environmentId, jobId, limit: 5 }), response);
  response = log({ revision: 'b'.repeat(64) });
  await assert.rejects(find(tools, 'diagnostic_log_read').execute({ environmentId, jobId, revision }), unsupported);
});

test('run and cancel receipts cannot change request intent or claim cancellation of a legacy job', async () => {
  let response; const tools = createComfyDiagnosticTools({ async request() { return response; } }, { allowComfyDiagnostics: true });
  for (const patch of [{ helper: 'torch' }, { reused: 'true' }, { origin: 'legacy', requestId: null, canCancel: false },
    { jobId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', requestId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }]) {
    response = job({ reused: false, ...patch }); await assert.rejects(find(tools, 'diagnostic_run').execute(input.diagnostic_run), unsupported);
  }
  for (const patch of [{ requested: false }, { cancelRequested: false }, { origin: 'legacy', requestId: null, canCancel: false }]) {
    response = job({ requested: true, cancelRequested: true, ...patch });
    await assert.rejects(find(tools, 'diagnostic_cancel').execute(input.diagnostic_cancel), unsupported);
  }
});
