import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createActivityService } from '../backend/activity.mjs';
import { createMcpAuditService } from '../backend/mcp-audit.mjs';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';

const actor = {
  version: 1, kind: 'oauth', provider: 'grok', clientId: 'fixture-client', grantId: 'fixture-grant',
  grantIssuedAt: '2026-10-20T00:00:00.000Z', approvalMetadata: 'recorded',
  approvedAt: '2026-10-20T00:00:01.000Z', redirectOrigin: 'https://grok.com',
  registeredRedirectOrigins: ['https://grok.com'], clientNameSelfReported: 'Claude <script>not code</script>',
};
const event = (id, phase, extra = {}) => ({ id, toolName: 'awiw_settings_read', gatewayName: 'awiw_app_read', actor, phase, at: new Date().toISOString(), ...extra });
const tools = [{ name: 'awiw_settings_read', title: 'Settings', annotations: { readOnlyHint: true } },
  { name: 'awiw_fixture_write', title: 'Fixture change', appEffect: { domain: 'application', action: 'change', confirmation: 'required' } }];

async function fixture(t) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-mcp-audit-'));
  let activity = await createActivityService({ dataDir: directory });
  const audit = createMcpAuditService({ getTools: () => tools, recordEvent: value => activity.capture(value) });
  t.after(async () => { await audit.close(); await activity.close(); await rm(directory, { recursive: true, force: true }); });
  return { directory, audit, get activity() { return activity; }, async restart() {
    await activity.close(); activity = await createActivityService({ dataDir: directory });
  } };
}

test('MCP activity retains authenticated actor and internal function, preserves history without crowding Tasks', async t => {
  const f = await fixture(t), id = randomUUID();
  const first = await f.audit.record(event(id, 'started'));
  assert.equal(f.activity.store.list({ view: 'tasks', domain: 'mcp' }).total, 1);
  await f.audit.record(event(id, 'completed'));
  assert.equal(f.activity.store.list({ view: 'tasks', domain: 'mcp' }).total, 0);
  const history = f.activity.store.list({ view: 'history', scope: 'mcp-calls' });
  assert.equal(history.total, 1);
  const detail = f.activity.store.read(first.activityId);
  assert.equal(detail.target, 'Grok web');
  assert.equal(detail.detail.actor.clientId, actor.clientId);
  assert.equal(detail.detail.actor.grantId, actor.grantId);
  assert.equal(detail.detail.toolName, 'awiw_settings_read');
  assert.ok(detail.detail.facts.some(item => item.labelEn === 'Client name (self-reported)'));
  assert.equal(detail.detail.actor.humanConfirmationVerified, false);
  await f.restart();
  assert.equal(f.activity.store.read(first.activityId).status, 'complete');
  await f.audit.record(event(id, 'started'));
  assert.equal(f.activity.store.read(first.activityId).status, 'complete', 'Late start does not resurrect a completed call');
});

test('MCP audit rejects raw content and unknown tools and derives classifications from registered functions', async t => {
  const f = await fixture(t), id = randomUUID(), secret = 'private-prompt-that-must-not-be-recorded';
  for (const extra of [{ arguments: { text: secret } }, { result: secret }, { error: secret },
    { effect: { confirmation: 'none' } }, { toolName: 'awiw_unregistered_tool' }, { actor: { ...actor, grantId: 'invalid/value' } }]) {
    await assert.rejects(f.audit.record(event(id, 'completed', extra)), { statusCode: 400 });
  }
  assert.equal(f.activity.store.list({ view: 'history' }).total, 0);
  const recorded = await f.audit.record(event(id, 'completed', { toolName: 'awiw_fixture_write', gatewayName: 'awiw_app_owner_request' }));
  const detail = f.activity.store.read(recorded.activityId);
  assert.ok(detail.detail.facts.some(item => item.labelEn === 'Execution confirmation' && item.value === 'required'));
  assert.doesNotMatch((await readFile(join(f.directory, 'activity.sqlite3'))).toString('utf8'), new RegExp(secret));
});

test('separate authenticated grants cannot overwrite another connection’s audit identity', async t => {
  const f = await fixture(t), id = randomUUID();
  const original = await f.audit.record(event(id, 'completed'));
  const second = await f.audit.record(event(id, 'completed', { actor: { ...actor, grantId: 'another-grant' } }));
  assert.notEqual(original.activityId, second.activityId);
  assert.equal(f.activity.store.list({ view: 'history', domain: 'mcp' }).total, 2);
});

async function serverFixture(t, corrupt = false) {
  const testRoot = await ensureDevelopmentDirectory(workspaceRoot, 'runs', 'mcp-audit-tests');
  const root = await mkdtemp(join(testRoot, 'http-'));
  const dataDir = join(root, 'data'), appRoot = join(root, 'application');
  await mkdir(appRoot);
  if (corrupt) {
    await mkdir(join(dataDir, 'mcp-operations'), { recursive: true });
    await writeFile(join(dataDir, 'mcp-operations', 'receipts.json'), '{damaged-receipt-fixture');
  }
  const app = await createApp({ dataDir, appRoot });
  await listenForFetch(app.server);
  const base = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => { await app.close(); await rm(root, { recursive: true, force: true }); });
  return { app, dataDir, base, async request(path, method = 'GET', body, guard = true) {
    const response = await fetch(base + path, { method, ...(body ? {
      headers: { 'Content-Type': 'application/json', ...(guard ? { 'X-AWIW-Request': '1' } : {}) }, body: JSON.stringify(body),
    } : {}) });
    return { status: response.status, data: await response.json() };
  } };
}

test('audit HTTP ingress keeps local request guards and exposes actor detail through existing Activity', async t => {
  const f = await serverFixture(t), body = event(randomUUID(), 'completed');
  assert.equal((await f.request('/api/mcp/audit', 'POST', body, false)).status, 403);
  assert.equal((await f.request('/api/mcp/audit')).status, 405);
  const result = await f.request('/api/mcp/audit', 'POST', body);
  assert.equal(result.status, 202);
  const history = await f.request('/api/activity?view=history&domain=mcp');
  assert.equal(history.status, 200);
  assert.equal(history.data.total, 1);
  assert.equal(history.data.items[0].target, 'Grok web');
});

test('actual SDK gateway calls reach existing app owners and persist their authenticated metadata in Activity', async t => {
  const f = await serverFixture(t);
  const http = createAwiwHttpClient({ url: f.base });
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'],
    toolPresentation: 'gateway', executionConfirmation: 'client', actor,
    onToolCall: async value => {
      const result = await f.request('/api/mcp/audit', 'POST', value);
      assert.equal(result.status, 202);
    } });
  const client = new Client({ name: 'Self-declared ChatGPT', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right); await client.connect(left);
  try {
    const read = await client.callTool({ name: 'awiw_app_read', arguments: {
      toolName: 'awiw_settings_read', argumentsJson: '{}',
    } });
    assert.notEqual(read.isError, true, JSON.stringify(read));
    const action = await client.callTool({ name: 'awiw_app_action', arguments: {
      toolName: 'awiw_settings_asset_navigation_update', argumentsJson: '{"visibility":"auto"}',
    } });
    assert.notEqual(action.isError, true, JSON.stringify(action));
    assert.equal(server.awiwAuditDiagnostic().observerFailures, 0);
    const history = await f.request('/api/activity?view=history&domain=mcp');
    assert.equal(history.data.total, 2);
    for (const item of history.data.items) {
      assert.equal(item.target, 'Grok web');
      const detail = await f.request('/api/activity/' + item.id);
      assert.equal(detail.data.detail.actor.clientId, actor.clientId);
      assert.equal(detail.data.detail.actor.grantId, actor.grantId);
      assert.ok(['awiw_settings_read', 'awiw_settings_asset_navigation_update'].includes(detail.data.detail.toolName));
    }
  } finally { await client.close(); await server.close(); await http.close(); }
});

test('damaged execution receipts do not prevent app startup and preserve read-only diagnostics', async t => {
  const f = await serverFixture(t, true);
  const receipts = await f.request('/api/mcp/operations?status=pending');
  assert.equal(receipts.status, 200);
  assert.equal(receipts.data.storage.state, 'recovery-required');
  assert.equal(receipts.data.storage.mutationsAllowed, false);
  assert.equal((await f.request('/api/activity?view=history')).status, 200);
  assert.equal(await readFile(join(f.dataDir, 'mcp-operations', 'receipts.json'), 'utf8'), '{damaged-receipt-fixture');
  const mutation = await f.request('/api/mcp/operations/host-request', 'POST', {
    operationId: randomUUID(), toolName: 'awiw_comfy_console_create', input: { environmentId: 'fixture' },
  });
  assert.equal(mutation.status, 503);
});
