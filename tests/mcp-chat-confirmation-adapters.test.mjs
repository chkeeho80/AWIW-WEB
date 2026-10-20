import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createRemotePlanningMcp } from '../mcp/remote-http.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { managedChatGptActor } from '../mcp/actor.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const operationId = '00000000-0000-4000-8000-000000000002';
const target = { feedId: 'feed_00000000-0000-4000-8000-000000000001', revision: 1 };
const toolName = 'awiw_civitai_curate_feed_remove';

async function ownerFixture(t) {
  const requests = [], audit = [];
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const chunk of req) text += chunk;
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    const body = text ? JSON.parse(text) : undefined;
    if (path === '/api/mcp/audit') { audit.push(body); res.writeHead(200, { 'content-type': 'application/json' }); res.end('{}'); return; }
    requests.push({ method: req.method, path, body });
    const isClient = path === '/api/mcp/operations/host-request';
    const valid = isClient || path === '/api/mcp/operations/request';
    res.writeHead(valid ? 200 : 404, { 'content-type': 'application/json' });
    res.end(JSON.stringify(valid ? { id: body.operationId, status: isClient ? 'running' : 'pending',
      ...(isClient ? { confirmationSource: 'client' } : {}) } : { error: 'Unexpected fixture path.' }));
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { requests, audit, url: `http://127.0.0.1:${server.address().port}` };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  for (const adapter of ['local-stdio', 'managed-tunnel', 'oauth-http']) {
    test(`${era} ${adapter} keeps confirmation at its intended execution boundary`, { timeout: 15000 }, async t => {
      const owner = await ownerFixture(t);
      const client = new Client({ name: 'confirmation-adapter-fixture', version: '1' }, { versionNegotiation: { mode } });
      const isLocal = adapter === 'local-stdio';
      let transport, endpoint;
      if (adapter === 'oauth-http') {
        const resource = 'https://fixture.example/mcp-image', bearer = 'fixture-oauth-app-token';
        endpoint = createRemotePlanningMcp({ baseUrl: owner.url, token: 'fixture-probe-token-01234567890123456789',
          toolCapabilities: ['app-use'], getResource: pathname => `https://fixture.example${pathname}`,
          authorizeBearer: (value, requested) => value === bearer && requested === resource
            ? { profile: 'partner', resource, capabilities: ['app-use'] } : null });
        transport = new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'), {
          requestInit: { headers: { authorization: `Bearer ${bearer}` } },
          fetch: (input, init) => {
            const request = new Request(input, init); request.headers.set('host', new URL(request.url).host);
            return endpoint.handler(request);
          },
        });
      } else {
        transport = new StdioClientTransport({ command: process.execPath, cwd, stderr: 'pipe',
          args: isLocal ? ['mcp/stdio.mjs', '--url', owner.url, '--profile', 'partner', '--capabilities', 'app-use']
            : ['mcp/tunnel-stdio.mjs'],
          ...(!isLocal ? { env: { AWIW_TUNNEL_AWIW_URL: owner.url, AWIW_TUNNEL_PROFILE: 'partner',
            AWIW_TUNNEL_CAPABILITIES: '["app-use"]' } } : {}),
        });
      }
      t.after(async () => { await client.close(); await endpoint?.close(); });
      await client.connect(transport);
      assert.equal(client.getProtocolEra(), era);
      if (isLocal) assert.doesNotMatch(client.getInstructions(), /without another local AWIW approval click/);
      else assert.match(client.getInstructions(), /without another local AWIW approval click/);
      assert.equal(owner.requests.length, 0, 'discovery does not prepare or execute an operation');
      const result = await client.callTool({ name: toolName, arguments: { approvalRequestId: operationId, arguments: target } });
      assert.notEqual(result.isError, true, JSON.stringify(result));
      assert.equal(result.structuredContent.data.status, isLocal ? 'pending' : 'running');
      assert.equal(result.structuredContent.data.confirmationSource, isLocal ? undefined : 'client');
      assert.deepEqual(owner.requests, [{ method: 'POST',
        path: isLocal ? '/api/mcp/operations/request' : '/api/mcp/operations/host-request',
        body: { operationId, toolName, input: target,
          connectionLabel: adapter === 'managed-tunnel' ? 'ChatGPT web' : 'External AI',
          ...(adapter === 'managed-tunnel' ? { actor: managedChatGptActor() } : {}) } }]);
      if (adapter === 'managed-tunnel') {
        assert.deepEqual(owner.audit.map(event => event.phase), ['started', 'completed']);
        assert.ok(owner.audit.every(event => event.toolName === toolName));
        assert.deepEqual(owner.audit[0].actor, managedChatGptActor());
        assert.doesNotMatch(JSON.stringify(owner.audit), /feedId|fixture-oauth-app-token/);
      }
    });
  }
}
