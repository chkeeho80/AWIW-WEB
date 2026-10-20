import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { managedChatGptActor, mcpActorLabel, sanitizeMcpActor } from '../mcp/actor.mjs';

const actor = { version: 1, kind: 'oauth', provider: 'grok', clientId: 'client-fixture', grantId: 'grant-fixture',
  grantIssuedAt: '2026-10-20T00:00:00.000Z', approvalMetadata: 'recorded', approvedAt: '2026-10-20T00:00:00.000Z',
  redirectOrigin: 'https://grok.com', registeredRedirectOrigins: ['https://grok.com'], clientNameSelfReported: 'Claude web' };

test('bounded actor metadata never treats a self-reported name as provider or human approval', () => {
  const value = sanitizeMcpActor({ ...actor, humanConfirmationVerified: true, token: 'private-fixture', command: 'private-command' });
  assert.equal(value.provider, 'grok'); assert.equal(mcpActorLabel(value), 'Grok web');
  assert.equal(value.clientNameSelfReported, 'Claude web'); assert.equal(value.humanConfirmationVerified, false);
  assert.ok(!JSON.stringify(value).includes('private-fixture')); assert.ok(!JSON.stringify(value).includes('private-command'));
  assert.equal(sanitizeMcpActor({ ...actor, redirectOrigin: 'https://claude.ai' }), undefined);
  assert.equal(sanitizeMcpActor({ ...actor, grantId: 'Bearer private-fixture' }), undefined);
  const legacy = sanitizeMcpActor({ ...actor, approvalMetadata: 'legacy' });
  assert.equal(legacy.approvedAt, undefined); assert.equal(legacy.redirectOrigin, undefined);
  assert.equal(legacy.grantIssuedAt, actor.grantIssuedAt);
  assert.doesNotMatch(sanitizeMcpActor({ ...actor, clientNameSelfReported: 'Bearer private-fixture' }).clientNameSelfReported, /private-fixture/);
  assert.deepEqual(managedChatGptActor(), { version: 1, kind: 'managed-tunnel', provider: 'chatgpt',
    approvalMetadata: 'managed-client', humanConfirmationVerified: false });
});

async function connected(t, options) {
  const server = createAwiwMcpServer({ profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway',
    executionConfirmation: 'client', actor, ...options });
  const client = new Client({ name: 'Spoofed ChatGPT owner', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair(); await server.connect(right); await client.connect(left);
  t.after(async () => { await client.close(); await server.close(); });
  return { client, server };
}

test('internal dispatched tool, authenticated actor and outcomes are audited without arguments or output', async t => {
  const events = [], requests = [];
  const { client } = await connected(t, { onToolCall: event => { events.push(event); }, http: { async request(request) {
    requests.push(request); return request.path.includes('/operations/') ? { status: 'running' } : { secretResult: 'private-output' };
  } } });
  const read = await client.callTool({ name: 'awiw_app_read', arguments: {
    toolName: 'awiw_settings_read', argumentsJson: '{}' } });
  assert.notEqual(read.isError, true, JSON.stringify(read));
  const operationId = '8e369622-cb66-4dfc-997d-f9f53c5eec44';
  const action = await client.callTool({ name: 'awiw_app_owner_request', arguments: {
    toolName: 'awiw_settings_civitai_update', approvalRequestId: operationId, argumentsJson: '{"apiKey":"private-input"}' } });
  assert.notEqual(action.isError, true, JSON.stringify(action));
  assert.deepEqual(events.map(event => [event.toolName, event.gatewayName, event.phase]), [
    ['awiw_settings_read', 'awiw_app_read', 'started'], ['awiw_settings_read', 'awiw_app_read', 'completed'],
    ['awiw_settings_civitai_update', 'awiw_app_owner_request', 'started'], ['awiw_settings_civitai_update', 'awiw_app_owner_request', 'completed'],
  ]);
  assert.equal(events[0].id, events[1].id); assert.notEqual(events[0].id, events[2].id);
  assert.deepEqual(events[2].actor, sanitizeMcpActor(actor));
  assert.equal(requests.at(-1).body.connectionLabel, 'Grok web');
  assert.deepEqual(requests.at(-1).body.actor, sanitizeMcpActor(actor));
  assert.doesNotMatch(JSON.stringify(events), /private-input|private-output|apiKey|secretResult/);
  const invalid = await client.callTool({ name: 'awiw_app_owner_request', arguments: {
    toolName: 'awiw_settings_civitai_update', approvalRequestId: operationId,
    argumentsJson: '{"apiKey":"private-input","actor":{"provider":"chatgpt"}}' } });
  assert.equal(invalid.isError, true); assert.equal(requests.length, 2);
});

test('audit observer failure cannot turn a completed action into a retryable failure', async t => {
  let executions = 0;
  const { client, server } = await connected(t, { onToolCall() { throw new Error('private-observer-error'); },
    http: { async request() { executions++; return { saved: true }; } } });
  const result = await client.callTool({ name: 'awiw_app_action', arguments: {
    toolName: 'awiw_settings_asset_navigation_update', argumentsJson: '{"visibility":"auto"}' } });
  assert.notEqual(result.isError, true, JSON.stringify(result)); assert.equal(executions, 1);
  assert.deepEqual(server.awiwAuditDiagnostic(), { observerFailures: 2 });
  assert.doesNotMatch(JSON.stringify(result), /private-observer-error/);
});
