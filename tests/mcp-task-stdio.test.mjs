import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createActivityService } from '../backend/activity.mjs';
import { createTaskController } from '../backend/task-control.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const id = n => n.toString(16).padStart(32, '0');
const stamp = '2026-10-01T00:00:00.000Z';
const privateValue = 'private-owner-reply token=fixture-task-secret C:/private-task-path';
const taskTools = ['awiw_task_control', 'awiw_task_dismiss', 'awiw_tasks_dismiss_completed'];
const control = (action, url, body = {}) => ({ action, method: 'POST', url, body,
  labelEn: action, labelKo: action });
const scanControls = state => [control(state === 'paused' ? 'resume' : 'pause',
  `/api/model-sources/source-one/${state === 'paused' ? 'resume' : 'pause'}`, { ignored: privateValue })];
const downloadControls = state => ['failed', 'queued'].includes(state)
  ? [control(state === 'failed' ? 'retry' : 'cancel',
    `/api/civitai/jobs/download-one/${state === 'failed' ? 'retry' : 'cancel'}`)] : [];
const record = (number, status, controls = [], extra = {}) => ({ id: id(number),
  domain: 'assets', action: 'scan', titleEn: 'Fixture task', titleKo: '테스트 작업',
  status, createdAt: stamp, updatedAt: stamp, controls,
  detail: { facts: [], errors: [], internalPath: privateValue }, ...extra });

// Exercise the real Activity store, HTTP operations and known-owner dispatcher.
// Only owners' expensive work is replaced; the MCP process owns no database.
async function fixture(t, { ownerPadding = 0 } = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-mcp-tasks-'));
  const service = await createActivityService({ dataDir, clock: () => Date.parse(stamp), pollMs: 3600000 });
  const requests = [], owners = [];
  const poison = { requested: true, token: privateValue, command: privateValue,
    output: privateValue, raw: { workflow: { privateValue, padding: 'x'.repeat(ownerPadding) } } };
  const setScan = state => service.store.record(record(1, state, scanControls(state)));
  const setDownload = state => service.store.record(record(2, state, downloadControls(state),
    { domain: 'civitai', action: 'download' }));
  const owner = (name, change, receipt = poison) => async (...args) => {
    owners.push({ name, args }); change(); return receipt;
  };
  service.setTaskController(createTaskController({
    library: { pauseScan: owner('scan.pause', () => setScan('paused'), { accepted: true, privateValue }),
      resumeScan: owner('scan.resume', () => setScan('running')) },
    civitai: { operations: {
      retryJob: owner('download.retry', () => setDownload('queued')),
      cancelJob: async input => {
        if (input.jobId === 'owner-error') throw Object.assign(new Error(privateValue), { statusCode: 502 });
        return owner('download.cancel', () => setDownload('canceled'))(input);
      },
    } },
  }));
  setScan('running'); setDownload('failed');
  service.store.record(record(3, 'running', [control('cancel', '/api/private-owner/stop', { token: privateValue })]));
  service.store.record(record(4, 'failed'));
  service.store.record(record(5, 'complete'));
  service.store.record(record(6, 'running', [control('cancel', '/api/civitai/jobs/owner-error/cancel')],
    { domain: 'civitai', action: 'download' }));
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      marker: req.headers['x-awiw-request'], contentType: req.headers['content-type'], body });
    const json = (value, status = 200) => {
      res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(value));
    };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!result) return json({ error: privateValue }, 404);
      // The app HTTP host serializes the service's data envelope, rather than
      // serializing its internal response wrapper a second time.
      json(result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(tmpdir(), dataDir);
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { url: `http://127.0.0.1:${server.address().port}`, requests, owners, service };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-task-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}) => client.callTool({ name: 'awiw_' + name, arguments: args });
  const data = async (name, args) => {
    const result = await call(name, args);
    assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data;
  };
  return { client, call, data, errors, stderr: () => stderr };
}

test('task-control CLI scope is explicit, independent and rejects duplicate or valued flags', () => {
  assert.deepEqual(parseMcpArgs(['--allow-task-control']), { allowTaskControl: true });
  assert.deepEqual(parseMcpArgs(['--allow-execution', '--allow-task-control', '--allow-workflow-write']),
    { allowExecution: true, allowTaskControl: true, allowWorkflowWrite: true });
  for (const args of [['--allow-task-control', 'false'], ['--allow-task-control=true'],
    ['--allow-task-control', '--allow-task-control'], ['--help', '--allow-task-control']]) {
    assert.throws(() => parseMcpArgs(args));
  }
});

for (const flags of [[], ['--allow-workflow-write'], ['--allow-execution'], ['--allow-workflow-write', '--allow-execution']]) {
  test(`task tools stay absent without their scope: ${flags.join(' ') || 'read-only'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags);
    const names = (await client.listTools()).tools.map(tool => tool.name);
    assert.equal(f.requests.length, 0, 'discovery does not call or bootstrap AWIW');
    for (const [name, args] of [['task_control', { activityId: id(1), action: 'pause' }],
      ['task_dismiss', { activityId: id(4) }], ['tasks_dismiss_completed', {}]]) {
      assert.equal(names.includes('awiw_' + name), false);
      await call(name, args).then(result => assert.equal(result.isError, true),
        error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.requests.length, 0, 'disabled task mutations cannot reach HTTP');
    assert.deepEqual(f.owners, []); assert.equal(f.service.store.read(id(1)).status, 'running');
    assert.equal(f.service.store.read(id(4)).dismissedAt, null);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`task scope uses real owner policy and retained history through ${era} stdio SDK`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-task-control'], mode);
    assert.equal(client.getProtocolEra(), era);
    const catalog = (await client.listTools()).tools, names = catalog.map(tool => tool.name);
    assert.equal(catalog.length, 84);
    for (const name of taskTools) {
      const tool = catalog.find(item => item.name === name); assert.ok(tool);
      assert.equal(tool.inputSchema.additionalProperties, false); assert.equal(tool.annotations.readOnlyHint, false);
    }
    assert.equal(names.includes('awiw_workflow_submit'), false);
    assert.equal(names.includes('awiw_saved_workflow_save'), false);
    assert.equal(f.requests.length, 0);
    const initial = await data('activity_get', { activityId: id(1) });
    assert.equal(initial.status, 'running'); assert.deepEqual(initial.availableActions, ['pause']);
    assert.doesNotMatch(JSON.stringify(initial), /private-owner|fixture-task-secret|internalPath|ignored/);
    const paused = await data('task_control', { activityId: id(1), action: 'pause' });
    assert.deepEqual(paused, { activityId: id(1), action: 'pause', dispatched: true });
    assert.deepEqual(f.owners[0], { name: 'scan.pause', args: ['source-one'] });
    const readPaused = await data('activity_get', { activityId: id(1) });
    assert.equal(readPaused.status, 'paused'); assert.deepEqual(readPaused.availableActions, ['resume']);
    const resumed = await data('task_control', { activityId: id(1), action: 'resume' });
    assert.deepEqual(resumed, { activityId: id(1), action: 'resume', dispatched: true, requested: true });
    assert.equal((await data('activity_get', { activityId: id(1) })).status, 'running');
    const retry = await data('task_control', { activityId: id(2), action: 'retry' });
    assert.deepEqual(retry, { activityId: id(2), action: 'retry', dispatched: true, requested: true });
    const queued = await data('activity_get', { activityId: id(2) });
    assert.equal(queued.status, 'queued'); assert.deepEqual(queued.availableActions, ['cancel']);
    const ownerCount = f.owners.length;
    const stale = await call('task_control', { activityId: id(2), action: 'retry' });
    assert.equal(stale.isError, true); assert.equal(stale.structuredContent.error.status, 409);
    assert.equal(f.owners.length, ownerCount, 'the owner receives only actions available in the latest stored state');
    const canceled = await data('task_control', { activityId: id(2), action: 'cancel' });
    assert.deepEqual(canceled, { activityId: id(2), action: 'cancel', dispatched: true, requested: true });
    const terminal = await data('activity_get', { activityId: id(2) });
    assert.equal(terminal.status, 'canceled'); assert.deepEqual(terminal.availableActions, []);
    const dismissed = await data('task_dismiss', { activityId: id(2) });
    assert.deepEqual(dismissed, { activityId: id(2), status: 'canceled', dismissedAt: stamp, historyRetained: true });
    assert.equal((await data('activity_list', { view: 'tasks' })).items.some(item => item.id === id(2)), false);
    assert.equal((await data('activity_list', { view: 'history' })).items.some(item => item.id === id(2)), true);
    assert.deepEqual(await data('tasks_dismiss_completed'), { dismissed: 1, historyRetained: true });
    assert.equal(f.service.store.read(id(5)).dismissedAt, stamp);
    assert.equal(f.service.store.read(id(4)).dismissedAt, null, 'bulk dismissal leaves failed alerts visible');
    const failedDismissal = await data('task_dismiss', { activityId: id(4) });
    assert.equal(failedDismissal.historyRetained, true);
    assert.equal((await data('activity_list', { view: 'history' })).total, 6, 'dismissals do not remove activity records');
    assert.doesNotMatch(JSON.stringify([paused, resumed, retry, canceled, dismissed, failedDismissal]),
      /fixture-task-secret|private-task-path|command|output|workflow/);
    const mutations = f.requests.filter(request => request.method === 'POST');
    assert.deepEqual(mutations.map(({ path, body }) => ({ path, body })), [
      { path: `/api/activity/${id(1)}/control`, body: { action: 'pause' } },
      { path: `/api/activity/${id(1)}/control`, body: { action: 'resume' } },
      { path: `/api/activity/${id(2)}/control`, body: { action: 'retry' } },
      { path: `/api/activity/${id(2)}/control`, body: { action: 'retry' } },
      { path: `/api/activity/${id(2)}/control`, body: { action: 'cancel' } },
      { path: `/api/activity/${id(2)}/dismiss`, body: {} },
      { path: '/api/activity/dismiss-completed', body: {} },
      { path: `/api/activity/${id(4)}/dismiss`, body: {} },
    ]);
    assert.ok(f.requests.every(request => request.marker === '1'));
    assert.ok(mutations.every(request => request.contentType === 'application/json'));
    for (const request of mutations) assert.deepEqual(request.query, { view: 'summary' });
    assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('task tools reject unknown arguments and backend policy cannot be bypassed with a stored URL', { timeout: 30000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, ['--allow-task-control', '--allow-workflow-write', '--allow-execution']);
  assert.equal((await client.listTools()).tools.length, 87);
  const invalidInputs = [
    ['task_control', { activityId: id(1), action: 'pause', url: '/api/private-owner/stop' }],
    ['task_control', { activityId: id(1), action: 'pause', body: { force: true } }],
    ['task_control', { activityId: id(1), action: 'pause', method: 'DELETE' }],
    ['task_control', { activityId: 'A'.repeat(32), action: 'pause' }],
    ['task_control', { activityId: id(1), action: 'shell' }],
    ['task_control', { activityId: id(1) }],
    ['task_dismiss', { activityId: id(4), deleteHistory: true }],
    ['tasks_dismiss_completed', { status: 'failed' }],
  ];
  for (const [name, args] of invalidInputs) {
    const count = f.requests.length;
    await call(name, args).then(result => assert.equal(result.isError, true),
      error => assert.match(error.message, /argument|validation|input|schema/i));
    assert.equal(f.requests.length, count, 'invalid inputs must not reach the HTTP owner');
  }
  for (const [name, args, status] of [
    ['task_control', { activityId: id(3), action: 'cancel' }, 409],
    ['task_control', { activityId: id(4), action: 'retry' }, 409],
    ['task_dismiss', { activityId: id(1) }, 409],
    ['task_control', { activityId: id(999), action: 'cancel' }, 404],
    ['task_dismiss', { activityId: id(999) }, 404],
    ['task_control', { activityId: id(6), action: 'cancel' }, 502],
  ]) {
    const result = await call(name, args);
    assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status);
    assert.doesNotMatch(JSON.stringify(result), /fixture-task-secret|private-owner|private-task-path/);
    if (status === 502) assert.match(result.structuredContent.error.message, /read|activity/i,
      'an uncertain mutation reply requires a fresh task read before repeating it');
  }
  assert.deepEqual(f.owners, []); assert.equal(f.service.store.read(id(1)).dismissedAt, null);
  assert.equal(f.requests.some(request => request.path.startsWith('/api/private-owner')), false,
    'controls are selected by identity/action and dispatched only to known owners');
});

test('summary task mutation replies stay bounded even when the owner returns a large private payload', { timeout: 30000 }, async t => {
  const f = await fixture(t, { ownerPadding: 4_100_000 });
  const { data } = await connect(t, f.url, ['--allow-task-control']);
  await data('task_control', { activityId: id(1), action: 'pause' });
  const before = f.requests.length;
  const resumed = await data('task_control', { activityId: id(1), action: 'resume' });
  assert.deepEqual(resumed, { activityId: id(1), action: 'resume', dispatched: true, requested: true });
  assert.equal(f.service.store.read(id(1)).status, 'running');
  assert.equal(f.requests.length, before + 1, 'dispatch does not add a fallible read that could misreport successful work');
  assert.deepEqual(f.requests.at(-1).query, { view: 'summary' });
  assert.ok(JSON.stringify(resumed).length < 200);
});
