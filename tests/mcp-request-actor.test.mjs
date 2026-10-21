import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { managedChatGptActor, sanitizeMcpActor } from '../mcp/actor.mjs';
import { readMcpRequestActor } from '../backend/mcp-request-actor.mjs';

const actor = { version: 1, kind: 'oauth', provider: 'claude', clientId: 'owner-approved-client', grantId: 'owner-approved-grant',
  grantIssuedAt: '2026-10-22T00:00:00Z', approvalMetadata: 'recorded', approvedAt: '2026-10-22T00:00:00Z',
  redirectOrigin: 'https://claude.ai', registeredRedirectOrigins: ['https://claude.ai'], clientNameSelfReported: 'ChatGPT' };

test('existing authenticated MCP execution supplies provenance through the local HTTP owner boundary', async t => {
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (_url, options) => {
    requests.push(options); return Response.json({ project: { id: 'director-fixture' } });
  } });
  const server = createAwiwMcpServer({ http, actor, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'Forged client name', version: '1' });
  const [left, right] = InMemoryTransport.createLinkedPair();
  await server.connect(right); await client.connect(left);
  t.after(async () => { await client.close(); await server.close(); await http.close(); });
  const result = await client.callTool({ name: 'awiw_app_read', arguments: {
    toolName: 'awiw_app_director_project_get', argumentsJson: JSON.stringify({ projectId: 'director-fixture' }) } });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  assert.equal(requests.length, 1);
  const actual = readMcpRequestActor(requests[0].headers);
  assert.deepEqual(actual, sanitizeMcpActor(actor));
  assert.equal(actual.provider, 'claude'); assert.equal(actual.clientNameSelfReported, 'ChatGPT');
  const forged = await client.callTool({ name: 'awiw_app_read', arguments: {
    toolName: 'awiw_app_director_project_get', argumentsJson: JSON.stringify({ projectId: 'director-fixture', actor: managedChatGptActor() }) } });
  assert.equal(forged.isError, true); assert.equal(requests.length, 1);
});

test('transport metadata stays optional and cannot become a provider, header or human authorization override', async () => {
  assert.equal(readMcpRequestActor({}), undefined);
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  for (const value of ['', 'a=', ' ', 'x'.repeat(8193), ['duplicate'], encode({ provider: 'claude' }), encode({ ...actor, redirectOrigin: 'https://other.invalid' })])
    assert.throws(() => readMcpRequestActor({ 'x-awiw-mcp-actor': value }), { statusCode: 400 });
  const clean = readMcpRequestActor({ 'x-awiw-mcp-actor': encode({ ...actor, token: 'do-not-retain', humanConfirmationVerified: true }) });
  assert.equal(clean.humanConfirmationVerified, false); assert.ok(!JSON.stringify(clean).includes('do-not-retain'));
  let called = false;
  const http = createAwiwHttpClient({ fetchImpl: async () => { called = true; return Response.json({}); } });
  await assert.rejects(http.request({ path: '/api/director/mcp/capabilities' }, { actor: { provider: 'claude' } }), { statusCode: 400 });
  assert.equal(called, false); await http.close();
});
