import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { MCP_SCOPE_NAMES } from '../mcp/scopes.mjs';
import { APP_CAPABILITY, APP_SCOPE, CREATIVE_CAPABILITY, CREATIVE_SCOPE, LEGACY_MCP_CAPABILITY_IDS,
  normalizeMcpCapabilities, scopesForCapabilities, capabilitiesFromScopes } from '../mcp/capabilities.mjs';
import { selectMcpProfileTools, validateMcpProfile } from '../mcp/profiles.mjs';
import { partnerToolCount, capabilityCatalog } from '../mcp/permission-catalog.mjs';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const options = { profile: 'partner', capabilities: [APP_CAPABILITY] };
const noHttp = { request() { throw new Error('Tool discovery must never request an application action.'); } };
test('app scope is exclusive and never implicitly replaces creative or legacy permission identities', () => {
  assert.deepEqual(normalizeMcpCapabilities([APP_CAPABILITY]), [APP_CAPABILITY]);
  assert.deepEqual(scopesForCapabilities([APP_CAPABILITY]), [APP_SCOPE]);
  assert.deepEqual(capabilitiesFromScopes(`awiw:planning:read ${APP_SCOPE}`), [APP_CAPABILITY]);
  assert.deepEqual(capabilitiesFromScopes(`awiw:planning:read ${CREATIVE_SCOPE}`), [CREATIVE_CAPABILITY]);
  for (const capability of [CREATIVE_CAPABILITY, ...LEGACY_MCP_CAPABILITY_IDS]) {
    assert.throws(() => normalizeMcpCapabilities([APP_CAPABILITY, capability]));
    assert.throws(() => capabilitiesFromScopes([APP_SCOPE, ...scopesForCapabilities([capability])]));
  }
  for (const flag of MCP_SCOPE_NAMES) assert.throws(() => validateMcpProfile('partner', { capabilities: [APP_CAPABILITY], [flag]: true }),
    'app permission internally enables existing scopes; caller flags cannot bypass the profile');
});

test('app catalog includes all implemented factories with exact original annotations and dynamic counts', () => {
  const general = createAwiwTools(noHttp, Object.fromEntries(MCP_SCOPE_NAMES.map(name => [name, true])));
  const creative = selectMcpProfileTools(createAwiwTools(noHttp, { profile: 'partner', capabilities: [CREATIVE_CAPABILITY] }), 'partner', [CREATIVE_CAPABILITY]);
  const app = createAwiwTools(noHttp, options), selected = selectMcpProfileTools(app, 'partner', [APP_CAPABILITY]);
  assert.equal(selected, app, 'full app scope preserves the actual implemented factory catalog without a frozen whitelist');
  assert.equal(new Set(app.map(value => value.name)).size, app.length);
  for (const source of [...general, ...creative]) {
    const actual = app.find(tool => tool.name === source.name); assert.ok(actual, source.name);
    assert.deepEqual(actual.annotations, source.annotations, source.name + ' annotations must not be weakened');
  }
  assert.ok(app.some(tool => tool.annotations.destructiveHint));
  for (const name of ['awiw_civitai_search', 'awiw_civitai_studio_draft_submit', 'awiw_civitai_download_start',
    'awiw_settings_civitai_update', 'awiw_task_control', 'awiw_operation_get', 'awiw_operations_list']) assert.ok(app.some(tool => tool.name === name), name);
  assert.ok(!app.some(tool => /^awiw_operations?_(?:approve|deny|decide|execute)$/.test(tool.name)), 'the AI cannot decide its own approval request');
  assert.ok(!creative.some(tool => /^awiw_operations?_/.test(tool.name)), 'existing Creative grants never acquire owner-operation requests or receipts');
  assert.equal(partnerToolCount([APP_CAPABILITY]), app.length);
  assert.equal(capabilityCatalog().find(value => value.id === APP_CAPABILITY).toolCount + 7, app.length);
});

test('new implemented factory tools belong to the same app scope while creative and legacy scopes remain frozen', () => {
  const existing = createAwiwTools(noHttp, options);
  const future = { name: 'awiw_future_app_record_remove', title: 'Synthetic future operation',
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false }, execute() {} };
  const next = [...existing, future];
  assert.equal(selectMcpProfileTools(next, 'partner', [APP_CAPABILITY]), next);
  for (const narrower of [[CREATIVE_CAPABILITY], [...LEGACY_MCP_CAPABILITY_IDS]]) {
    const selected = selectMcpProfileTools(next, 'partner', narrower);
    assert.ok(!selected.some(tool => tool.name === future.name));
  }
  assert.deepEqual(scopesForCapabilities([APP_CAPABILITY]), [APP_SCOPE]);
  assert.throws(() => selectMcpProfileTools([...existing, future, future], 'partner', [APP_CAPABILITY]));
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`app ${era} SDK keeps sensitive tools visible and submits only a pending exact owner approval request`, async t => {
    const requests = [], operationId = '5f2ad35f-6c87-483c-83e4-1607a2e271b4';
    const http = { request: async request => {
      requests.push(structuredClone(request));
      if (request.path === '/api/mcp/operations/request') return { operationId, status: 'pending', executed: false };
      if (request.path === '/api/mcp/operations/' + operationId) return { operationId, status: 'pending', executed: false };
      throw new Error('A protected underlying application operation must not execute before approval.');
    } };
    const client = new Client({ name: 'app-gate-fixture', version: '1' }, { versionNegotiation: { mode } });
    const servers = [], createServer = () => { const server = createAwiwMcpServer({ http, ...options, connectionLabel: 'Synthetic test' }); servers.push(server); return server; };
    let handler;
    t.after(async () => { await client.close(); await handler?.close(); await Promise.allSettled(servers.map(server => server.close())); });
    if (era === 'legacy') {
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      await createServer().connect(serverTransport); await client.connect(clientTransport);
    } else {
      // Modern era is negotiated through HTTP server/discover. The in-memory
      // linked transport intentionally has no HTTP discovery implementation.
      handler = createMcpHandler(createServer, { legacy: 'reject', responseMode: 'json' });
      await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'), {
        fetch: async (url, init) => handler.fetch(new Request(url, init)),
      }));
    }
    assert.equal(client.getProtocolEra(), era);
    const tool = (await client.listTools()).tools.find(value => value.name === 'awiw_settings_civitai_update');
    assert.ok(tool); assert.equal(tool.annotations.destructiveHint, true);
    assert.ok(tool.inputSchema.properties.approvalRequestId); assert.ok(tool.inputSchema.properties.arguments);
    const pending = await client.callTool({ name: tool.name, arguments: { approvalRequestId: operationId, arguments: { mediaEnabled: false } } });
    assert.notEqual(pending.isError, true);
    assert.deepEqual(pending.structuredContent.data, { operationId, status: 'pending', executed: false });
    assert.equal(requests.length, 1);
    assert.deepEqual(requests[0], { method: 'POST', path: '/api/mcp/operations/request', body: {
      operationId, toolName: tool.name, input: { mediaEnabled: false }, connectionLabel: 'Synthetic test' } });
    const read = await client.callTool({ name: 'awiw_operation_get', arguments: { operationId } });
    assert.notEqual(read.isError, true); assert.equal(read.structuredContent.data.status, 'pending');
    const before = requests.length;
    const invalid = await client.callTool({ name: tool.name, arguments: { mediaEnabled: false } }).catch(() => ({ isError: true }));
    assert.equal(invalid.isError, true); assert.equal(requests.length, before);
    assert.ok(requests.every(request => request.path !== '/api/settings/civitai'));
  });
}
