import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const secret = 'private-upstream token=fixture-secret https://private.invalid';
const activityId = 'a'.repeat(32), activityStamp = '2026-10-01T00:00:00.000Z';
// The existing HTTP owner redacts stored Activity data before MCP receives it.
// This fixture simulates that contract without importing/starting SQLite or AWIW.
const scrubActivity = value => typeof value === 'string' ? value.replace(/token=fixture-activity-secret/g, 'token=[redacted]')
  : Array.isArray(value) ? value.map(scrubActivity)
    : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value)
      .map(([key, child]) => [key, /token|password|authorization|api.?key|secret/i.test(key) ? '[redacted]' : scrubActivity(child)])) : value;
const activityLog = scrubActivity('가'.repeat(10000) + '나'.repeat(10000) + '\ntoken=fixture-activity-secret\n완료');
const logCursor = offset => Buffer.from(JSON.stringify([activityId, offset,
  createHash('sha256').update(activityLog.slice(0, offset)).digest('hex').slice(0, 24)])).toString('base64url');
const activityRecord = scrubActivity({ id: activityId, domain: 'comfy', action: 'core-update', status: 'failed',
  titleEn: 'Fixture update', titleKo: '업데이트 확인', target: 'ComfyUI', createdAt: activityStamp, updatedAt: activityStamp,
  route: '#comfy/updates', privateCommand: secret, apiKey: 'fixture-activity-secret',
  progress: { completed: 1, total: 2, percent: 50, label: '진행'.repeat(150), internal: secret },
  controls: [{ action: 'retry', method: 'POST', url: '/api/private-control', body: { token: 'fixture-activity-secret' } },
    { action: 'shell', method: 'POST', url: '/api/private-shell' }],
  detail: { message: 'token=fixture-activity-secret\n' + '설명'.repeat(2500), sourceId: 'fixture-update', sourceKind: 'comfy-job',
    facts: Array.from({ length: 45 }, (_, i) => ({ label: `사실 ${i}`, value: 'token=fixture-activity-secret\n' + '가'.repeat(2500), private: secret })),
    errors: Array.from({ length: 25 }, (_, i) => ({ message: 'token=fixture-activity-secret\n' + '오'.repeat(2500), code: `fixture-${i}`, stack: secret })),
    log: activityLog, logTruncated: false, environmentId: 'private-environment', runId: 'private-run', command: secret } });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function within(promise, ms = 5000) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Fixture timed out')), ms); })]); }
  finally { clearTimeout(timer); }
}

async function fixture(t) {
  const requests = [], waiting = deferred(), cancelled = deferred();
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const url = new URL(req.url, 'http://127.0.0.1');
    const body = Buffer.concat(chunks).toString();
    requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method,
      marker: req.headers['x-awiw-request'], body: body ? JSON.parse(body) : undefined });
    if (url.searchParams.get('query') === 'wait') {
      res.once('close', () => cancelled.resolve()); waiting.resolve(); return;
    }
    if (url.searchParams.get('query') === 'provider-error') {
      res.writeHead(500, { 'content-type': 'application/json' }); res.end(JSON.stringify({ error: secret })); return;
    }
    if (url.searchParams.get('query') === 'provider-html') {
      res.writeHead(200, { 'content-type': 'text/html' }); res.end(`<html>${secret}</html>`); return;
    }
    const json = value => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(value)); };
    if (url.pathname === '/api/comfy/environments') return json({ items: [{ id: 'env-fixture', name: 'Fixture Comfy',
      connection: 'ready', token: secret, path: 'C:\\private-models', websocket: true }] });
    if (url.pathname === '/api/settings') return json({ civitai: { configured: true, source: 'stored', apiKey: secret },
      downloads: { downloadSourceId: 'source-fixture', defaultDownloadPath: 'C:\\private-downloads' } });
    if (url.pathname === '/api/comfy/environments/env-fixture/runtime') return json({ runtime: {
      id: 'run-fixture', environmentId: 'env-fixture', name: '운'.repeat(300), state: 'ready', owned: true,
      pid: 42, presetId: 'preset-fixture', presetName: 'Fixture launch', startedAt: activityStamp,
      command: secret, config: { token: secret }, output: secret, log: secret, error: secret }, rawLog: secret });
    if (url.pathname === '/api/comfy/environments/env-fixture/nodes') return json({ items: [{ classType: 'FixtureNode', name: 'Fixture node' }], total: 1 });
    if (url.pathname === '/api/comfy/environments/env-fixture/nodes/FixtureNode') return json({ classType: 'FixtureNode',
      input: { required: { text: ['STRING', { default: '' }] } }, output: ['IMAGE'] });
    if (url.pathname === '/api/comfy/environments/env-fixture/validate-workflow') return json({ valid: true, nativeValidation: 'not-run', queued: false });
    if (url.pathname === '/api/comfy/system/resources') return json({ sampledAt: '2026-10-01T00:00:00.000Z',
      cpu: { usagePercent: 5 }, memory: { usedBytes: 100, totalBytes: 1000 }, gpus: [] });
    if (url.pathname === '/api/comfy/workflows') return json({ items: [{ id: 'workflow-fixture', name: 'Fixture saved workflow',
      updatedAt: activityStamp, nodeCount: 2, hasPrompt: true, hasWorkflow: false }], total: 5, offset: 1, limit: 2, hasMore: true });
    if (url.pathname === '/api/activity') return json({ items: [{ ...activityRecord,
      status: url.searchParams.get('view') === 'tasks' ? 'running' : 'failed', detail: activityRecord.detail }],
      total: 1, counts: { active: 1, attention: 1, recent: 0, history: 2, private: secret },
      nextCursor: url.searchParams.get('view') === 'history' ? 'fixture-history-next' : null });
    if (url.pathname === `/api/activity/${activityId}`) return json(activityRecord);
    if (url.pathname === `/api/activity/${activityId}/log`) {
      const offset = url.searchParams.has('after') ? JSON.parse(Buffer.from(url.searchParams.get('after'), 'base64url').toString())[1] : 0;
      const end = Math.min(activityLog.length, offset + Number(url.searchParams.get('limit'))), hasMore = end < activityLog.length;
      return json({ activityId, text: activityLog.slice(offset, end), nextCursor: logCursor(end), complete: true, hasMore,
        truncated: hasMore, storedTruncated: false, totalLength: activityLog.length, updatedAt: activityStamp });
    }
    res.writeHead(404); res.end();
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { url: `http://127.0.0.1:${server.address().port}`, requests, waiting, cancelled };
}

async function connect(t, url, mode = 'legacy') {
  const errors = [], client = new Client({ name: 'awiw-protocol-fixture', version: '1.0.0' },
    { versionNegotiation: { mode } });
  client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath,
    args: [entry, '--url', url, '--timeout-ms', '10000'], cwd, stderr: 'pipe' });
  let stderr = '';
  transport.stderr?.on('data', chunk => { stderr += chunk.toString(); });
  t.after(async () => { await client.close(); });
  await within(client.connect(transport));
  return { client, errors, stderr: () => stderr };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`real stdio ${era} client discovers bounded read-only tools and calls the running HTTP owner`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, errors, stderr } = await connect(t, f.url, mode);
    assert.equal(client.getProtocolEra(), era);
    assert.equal(client.getServerVersion().name, 'awiw-local');
    assert.equal(Boolean(client.getDiscoverResult()), era === 'modern');
    const catalog = await client.listTools();
    assert.equal(catalog.tools.length, 81);
    for (const tool of catalog.tools) {
      assert.match(tool.name, /^awiw_/);
      assert.equal(tool.inputSchema.type, 'object');
      assert.equal(tool.inputSchema.additionalProperties, false);
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.equal(tool.annotations.destructiveHint, false);
      assert.equal(tool.annotations.idempotentHint, !['awiw_civitai_curate_feed_query', 'awiw_civitai_curate_rules_query', 'awiw_civitai_curate_collections_search', 'awiw_civitai_curate_collection_query'].includes(tool.name));
      assert.equal(tool.annotations.openWorldHint,
        ['awiw_nodes_search', 'awiw_node_describe', 'awiw_workflow_validate', 'awiw_job_get', 'awiw_job_outputs',
          'awiw_civitai_search', 'awiw_civitai_resolve', 'awiw_civitai_version_get',
          'awiw_civitai_curate_catalog_get', 'awiw_civitai_curate_creators_search', 'awiw_civitai_curate_resources_find', 'awiw_civitai_curate_feed_query',
          'awiw_civitai_curate_rules_query', 'awiw_civitai_curate_image_resources_resolve',
          'awiw_civitai_curate_collections_search', 'awiw_civitai_curate_collection_query', 'awiw_civitai_studio_resources_list',
          'awiw_comfy_registry_search', 'awiw_comfy_registry_package_get'].includes(tool.name));
    }
    assert.equal(f.requests.length, 0, 'protocol discovery must not bootstrap or call AWIW');
    const environments = await client.callTool({ name: 'awiw_environments_list', arguments: { limit: 1 } });
    assert.equal(environments.isError, undefined);
    assert.deepEqual(environments.structuredContent.data.items, [{ id: 'env-fixture', name: 'Fixture Comfy', connection: 'ready', websocket: true }]);
    assert.deepEqual(JSON.parse(environments.content[0].text), environments.structuredContent);
    const settings = await client.callTool({ name: 'awiw_settings_read', arguments: {} });
    assert.equal(settings.structuredContent.data.civitai.configured, true);
    assert.doesNotMatch(JSON.stringify(settings), /fixture-secret|private-downloads|apiKey/);
    const nodes = await client.callTool({ name: 'awiw_nodes_search', arguments: { environmentId: 'env-fixture', query: 'Fixture', offset: 2, limit: 3 } });
    assert.equal(nodes.structuredContent.data.items[0].classType, 'FixtureNode');
    const workflow = { '1': { class_type: 'FixtureNode', inputs: { text: 'test' } } };
    const validation = await client.callTool({ name: 'awiw_workflow_validate', arguments: { environmentId: 'env-fixture', workflow } });
    assert.equal(validation.structuredContent.data.nativeValidation, 'not-run');
    assert.deepEqual(f.requests.map(item => [item.method, item.path]), [
      ['GET', '/api/comfy/environments'], ['GET', '/api/settings'],
      ['GET', '/api/comfy/environments/env-fixture/nodes'], ['POST', '/api/comfy/environments/env-fixture/validate-workflow']
    ]);
    assert.deepEqual(f.requests[2].query, { query: 'Fixture', offset: '2', limit: '3' });
    assert.deepEqual(f.requests[1].query, { view: 'summary' });
    assert.deepEqual(f.requests[3].body, { workflow });

    const runtime = await client.callTool({ name: 'awiw_runtime_read', arguments: { environmentId: 'env-fixture', runId: 'run-fixture' } });
    assert.deepEqual(runtime.structuredContent.data, { runtime: { id: 'run-fixture', environmentId: 'env-fixture',
      name: '운'.repeat(200), state: 'ready', owned: true, pid: 42, presetId: 'preset-fixture', presetName: 'Fixture launch',
      startedAt: activityStamp, hasError: true }, history: [], hasError: true });
    assert.doesNotMatch(JSON.stringify(runtime), /fixture-secret|private-upstream|private\.invalid|command|config|output|rawLog|"log"/);
    const resources = await client.callTool({ name: 'awiw_resources_read', arguments: {} });
    assert.equal(resources.structuredContent.data.cpu.usagePercent, 5);
    const described = await client.callTool({ name: 'awiw_node_describe', arguments: { environmentId: 'env-fixture', classType: 'FixtureNode' } });
    assert.equal(described.structuredContent.data.classType, 'FixtureNode');
    assert.deepEqual(described.structuredContent.data.output, ['IMAGE']);
    const workflows = await client.callTool({ name: 'awiw_saved_workflows_list', arguments: { query: 'Fixture', offset: 1, limit: 2 } });
    assert.deepEqual(workflows.structuredContent.data, { items: [{ id: 'workflow-fixture', name: 'Fixture saved workflow',
      updatedAt: activityStamp, nodeCount: 2, hasPrompt: true, hasWorkflow: false }], total: 5, offset: 1, limit: 2, hasMore: true });
    assert.equal(Object.hasOwn(workflows.structuredContent.data.items[0], 'prompt'), false);
    assert.equal(Object.hasOwn(workflows.structuredContent.data.items[0], 'graph'), false);
    const tasksInput = { view: 'tasks', scope: 'comfy-runtime', domain: 'comfy', status: 'active', limit: 4 };
    const tasks = await client.callTool({ name: 'awiw_activity_list', arguments: tasksInput });
    assert.equal(tasks.structuredContent.data.items[0].status, 'running');
    assert.deepEqual(tasks.structuredContent.data.items[0].availableActions, ['retry']);
    assert.equal(tasks.structuredContent.data.items[0].progress.label.length, 200);
    assert.deepEqual(tasks.structuredContent.data.counts, { active: 1, attention: 1, recent: 0, history: 2 });
    assert.equal(tasks.structuredContent.data.nextCursor, null);
    assert.doesNotMatch(JSON.stringify(tasks), /private-control|private-shell|fixture-activity-secret|fixture-secret|"detail"|"controls"/);
    const historyInput = { view: 'history', scope: 'comfy-updates', domain: 'comfy', status: 'failed', q: '업데이트',
      from: '2026-09-30T00:00:00.000Z', to: activityStamp, before: 'fixture-history-before', limit: 2 };
    const history = await client.callTool({ name: 'awiw_activity_list', arguments: historyInput });
    assert.equal(history.structuredContent.data.items[0].id, activityId);
    assert.equal(history.structuredContent.data.items[0].status, 'failed');
    assert.equal(history.structuredContent.data.nextCursor, 'fixture-history-next');
    const activity = await client.callTool({ name: 'awiw_activity_get', arguments: { activityId } });
    const detail = activity.structuredContent.data.detail;
    assert.equal(detail.hasLog, true); assert.equal(detail.logTruncated, false); assert.equal(detail.truncated, true);
    assert.equal(detail.message.length, 4000); assert.equal(detail.facts.length, 40); assert.equal(detail.errors.length, 20);
    assert.ok(detail.facts.every(item => item.value.length === 2000 && !Object.hasOwn(item, 'private')));
    assert.ok(detail.errors.every(item => item.message.length === 2000 && !Object.hasOwn(item, 'stack')));
    assert.equal(Object.hasOwn(detail, 'log'), false, 'detail reports log availability without forwarding the log');
    assert.match(detail.message, /token=\[redacted\]/);
    assert.doesNotMatch(JSON.stringify(activity), /fixture-activity-secret|fixture-secret|private-environment|private-run|private-control|"command"|"controls"/);
    const firstLog = await client.callTool({ name: 'awiw_activity_log_read', arguments: { activityId, limit: 16000 } });
    const firstPage = firstLog.structuredContent.data;
    assert.equal(firstPage.text, activityLog.slice(0, 16000)); assert.equal(firstPage.text.length, 16000);
    assert.equal(Buffer.byteLength(firstPage.text), 48000, 'log limit counts Unicode characters, not UTF-8 bytes');
    assert.equal(firstPage.nextCursor, logCursor(16000)); assert.equal(firstPage.hasMore, true);
    assert.equal(firstPage.complete, true); assert.equal(firstPage.truncated, true); assert.equal(firstPage.storedTruncated, false);
    const secondLog = await client.callTool({ name: 'awiw_activity_log_read', arguments: { activityId, after: firstPage.nextCursor, limit: 8000 } });
    const secondPage = secondLog.structuredContent.data;
    assert.equal(firstPage.text + secondPage.text, activityLog);
    assert.equal((firstPage.text + secondPage.text).match(/[가나]/g).length, 20000);
    assert.equal(secondPage.nextCursor, logCursor(activityLog.length)); assert.equal(secondPage.hasMore, false);
    assert.equal(secondPage.complete, true); assert.equal(secondPage.truncated, false); assert.equal(secondPage.storedTruncated, false);
    assert.equal(firstPage.totalLength, activityLog.length); assert.equal(secondPage.totalLength, activityLog.length);
    assert.equal(secondPage.updatedAt, activityStamp);
    assert.match(secondPage.text, /token=\[redacted\]/);
    assert.doesNotMatch(JSON.stringify([firstLog, secondLog]), /fixture-activity-secret/);

    assert.deepEqual(f.requests.slice(4).map(item => [item.method, item.path]), [
      ['GET', '/api/comfy/environments/env-fixture/runtime'], ['GET', '/api/comfy/system/resources'],
      ['GET', '/api/comfy/environments/env-fixture/nodes/FixtureNode'], ['GET', '/api/comfy/workflows'],
      ['GET', '/api/activity'], ['GET', '/api/activity'], ['GET', `/api/activity/${activityId}`],
      ['GET', `/api/activity/${activityId}/log`], ['GET', `/api/activity/${activityId}/log`]
    ]);
    assert.deepEqual(f.requests[4].query, { view: 'summary', runId: 'run-fixture' });
    assert.deepEqual(f.requests[7].query, { view: 'summary', query: 'Fixture', offset: '1', limit: '2' });
    assert.deepEqual(f.requests[8].query, Object.fromEntries(Object.entries(tasksInput).map(([key, value]) => [key, String(value)])));
    assert.deepEqual(f.requests[9].query, Object.fromEntries(Object.entries(historyInput).map(([key, value]) => [key, String(value)])));
    assert.deepEqual(f.requests[11].query, { limit: '16000' });
    assert.deepEqual(f.requests[12].query, { after: firstPage.nextCursor, limit: '8000' });
    assert.ok(f.requests.every(item => item.path.endsWith('/validate-workflow') || item.body === undefined), 'read-only calls carry no HTTP mutation body');
    assert.ok(f.requests.every(item => item.marker === '1'));
    const before = f.requests.length;
    for (const [name, arguments_] of [
      ['awiw_nodes_search', { environmentId: 'env-fixture', limit: 101 }],
      ['awiw_nodes_search', { environmentId: 'env-fixture', shell: 'echo unsafe' }],
      ['awiw_node_describe', { environmentId: 'env-fixture', classType: 'n'.repeat(201) }],
      ['awiw_runtime_read', { environmentId: 'env-fixture', runId: 'r'.repeat(201) }],
      ['awiw_saved_workflows_list', { query: 'q'.repeat(201) }],
      ['awiw_activity_list', { q: '한'.repeat(501) }],
      ['awiw_activity_list', { before: 'c'.repeat(513) }],
      ['awiw_activity_list', { from: 'd'.repeat(41) }],
      ['awiw_activity_list', { view: 'invented' }],
      ['awiw_activity_list', { limit: 101 }],
      ['awiw_activity_get', { activityId: 'invalid' }],
      ['awiw_activity_log_read', { activityId, limit: 16001 }],
      ['awiw_activity_log_read', { activityId, after: 'c'.repeat(513) }]
    ]) {
      const invalid = await client.callTool({ name, arguments: arguments_ });
      assert.equal(invalid.isError, true);
    }
    assert.equal(f.requests.length, before, 'schema rejects arguments before HTTP');
    for (const query of ['provider-error', 'provider-html']) {
      const failed = await client.callTool({ name: 'awiw_nodes_search', arguments: { environmentId: 'env-fixture', query } });
      assert.equal(failed.isError, true);
      assert.match(failed.structuredContent.error.code, /^AWIW_50[02]$/);
      assert.doesNotMatch(JSON.stringify(failed), /fixture-secret|private\.invalid|private-upstream|<html>/);
    }
    assert.deepEqual(errors, [], 'no non-JSON or malformed stdout entered the SDK parser');
    assert.equal(stderr(), '');
  });
}

test('caller cancellation aborts real HTTP waiting and the same stdio connection remains usable', { timeout: 15000 }, async t => {
  const f = await fixture(t), { client, errors } = await connect(t, f.url);
  const controller = new AbortController();
  const call = client.callTool({ name: 'awiw_nodes_search', arguments: { environmentId: 'env-fixture', query: 'wait' } }, { signal: controller.signal });
  const rejection = assert.rejects(call, /fixture cancelled/);
  await within(f.waiting.promise);
  controller.abort('fixture cancelled');
  await within(rejection);
  await within(f.cancelled.promise);
  const resources = await client.callTool({ name: 'awiw_resources_read', arguments: {} });
  assert.equal(resources.isError, undefined);
  assert.equal(resources.structuredContent.data.cpu.usagePercent, 5);
  assert.deepEqual(errors, []);
});

async function rawChild(t, args, send) {
  const child = spawn(process.execPath, [entry, ...args], { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk.toString(); });
  child.stderr.on('data', chunk => { stderr += chunk.toString(); });
  t.after(() => { if (child.exitCode === null && child.signalCode === null) child.kill(); });
  const completion = once(child, 'close');
  await send?.(child);
  const [code, signal] = await within(completion);
  return { code, signal, stdout, stderr };
}

test('raw stdio EOF exits without HTTP/bootstrap output; help and invalid options stay on stderr', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const ended = await rawChild(t, ['--url', f.url], child => child.stdin.end());
  assert.equal(ended.code, 0); assert.equal(ended.stdout, ''); assert.equal(ended.stderr, '');
  assert.equal(f.requests.length, 0);
  const help = await rawChild(t, ['--help']);
  assert.equal(help.code, 0); assert.equal(help.stdout, ''); assert.match(help.stderr, /Usage: node mcp\/stdio\.mjs/);
  const invalid = await rawChild(t, ['--url', 'https://private.invalid/?token=fixture-secret']);
  assert.equal(invalid.code, 1); assert.equal(invalid.stdout, ''); assert.match(invalid.stderr, /Cannot start AWIW MCP/);
  assert.doesNotMatch(invalid.stderr, /fixture-secret|private\.invalid/);
});

test('EOF during an accepted stdio call aborts HTTP work, sends no late result and exits promptly', { timeout: 15000 }, async t => {
  const f = await fixture(t);
  const result = await rawChild(t, ['--url', f.url], async child => {
    const initialized = deferred(); let buffer = '';
    child.stdout.on('data', chunk => {
      buffer += chunk.toString();
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        if (!line) continue;
        try { if (JSON.parse(line).id === 1) initialized.resolve(); } catch {}
      }
    });
    const write = message => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
    write({ id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw-eof-fixture', version: '1.0.0' } } });
    await within(initialized.promise);
    write({ method: 'notifications/initialized' });
    write({ id: 2, method: 'tools/call', params: { name: 'awiw_nodes_search', arguments: { environmentId: 'env-fixture', query: 'wait' } } });
    await within(f.waiting.promise);
    child.stdin.end();
  });
  await within(f.cancelled.promise);
  assert.equal(result.code, 0); assert.equal(result.stderr, '');
  const messages = result.stdout.trim().split('\n').map(line => JSON.parse(line));
  assert.equal(messages.length, 1, 'cancelled EOF request has no response');
  assert.equal(messages[0].jsonrpc, '2.0'); assert.equal(messages[0].id, 1);
  assert.equal(messages[0].result.protocolVersion, '2025-11-25');
  assert.equal(f.requests.length, 1);
  assert.equal(f.requests[0].query.query, 'wait');
});
