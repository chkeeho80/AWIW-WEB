import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createMcpDiscoveryReporter, observeMcpDiscovery, publicMcpDiscovery, readMcpDiscovery } from '../mcp/discovery-diagnostics.mjs';
import { ensureDevelopmentDirectory, assertUnlinkedPath, workspaceRoot } from '../tools/development-paths.mjs';

async function fixture(t) {
  const root = await ensureDevelopmentDirectory(undefined, 'mcp-composer-management-2026-10-19', 'fixtures');
  const path = await ensureDevelopmentDirectory(undefined, 'mcp-composer-management-2026-10-19', 'fixtures', randomUUID());
  t.after(async () => { await assertUnlinkedPath(root, path); await rm(path, { recursive: true }); });
  return join(path, 'discovery.json');
}

test('discovery records protocol facts without client data, tool arguments, IDs, credentials or raw errors', async t => {
  const path = await fixture(t), reporter = await createMcpDiscoveryReporter(path);
  const secret = 'do-not-store-fixture-secret';
  reporter.received({ id: secret, method: 'initialize', params: { apiKey: secret, clientInfo: secret } });
  reporter.sent({ id: secret, result: { serverInfo: { name: secret }, instructions: secret } });
  reporter.received({ id: 2, method: 'tools/list', params: { cursor: secret } });
  reporter.sent({ id: 2, result: { tools: [{ name: secret, inputSchema: { apiKey: secret } }], nextCursor: secret } });
  reporter.received({ id: 3, method: 'tools/call', params: { arguments: { secret } } });
  reporter.sent({ id: 3, result: { content: secret } });
  reporter.received({ id: 4, method: 'tools/list' });
  reporter.sent({ id: 4, error: { code: -32603, message: secret, data: secret } });
  reporter.received({ id: 5, method: 'resources/list', params: { cursor: secret } });
  reporter.sent({ id: 5, result: { resources: [{ uri: secret, name: secret }] } });
  reporter.received({ id: 6, method: 'resources/read', params: { uri: secret } });
  reporter.sent({ id: 6, result: { contents: [{ uri: secret, text: secret, _meta: { token: secret } }] } });
  reporter.received({ id: 7, method: 'unknown/private', params: { secret } });
  reporter.sent({ id: 7, result: { secret } });
  await reporter.close();
  const raw = await readFile(path, 'utf8');
  assert.ok(!raw.includes(secret));
  const actual = await readMcpDiscovery(path);
  assert.equal(actual.events.length, 12);
  assert.deepEqual(actual.events.filter(value => value.toolCount !== undefined).map(value => [value.toolCount, value.hasNextCursor]), [[1, true]]);
  assert.equal(actual.events.find(value => value.errorCode !== undefined).errorCode, -32603);
  for (const method of ['tools/call', 'resources/list', 'resources/read']) {
    assert.deepEqual(actual.events.filter(value => value.method === method).map(value => value.kind), ['request', 'response']);
  }
  assert.equal(actual.events.some(value => value.method === 'unknown/private'), false);
  for (const event of actual.events.filter(value => value.kind === 'response')) {
    assert.ok(Number.isSafeInteger(event.elapsedMs) && event.elapsedMs >= 0);
    assert.ok(event.bytes > 0);
  }
  const hostile = publicMcpDiscovery({ version: 1, events: [{ at: new Date().toISOString(), kind: 'response', method: 'tools/list', apiKey: secret, data: secret, toolCount: 2 }] });
  assert.ok(!JSON.stringify(hostile).includes(secret));
});

test('discovery safe projection exposes only validated protocol facts and bounded numeric elapsed time', () => {
  const at = new Date().toISOString(), secret = 'projection-secret';
  const source = { at, kind: 'response', method: 'resources/read', bytes: 100, elapsedMs: 25, errorCode: -32603,
    id: secret, uri: secret, name: secret, assetId: secret, params: secret, result: secret, token: secret, error: { message: secret } };
  assert.deepEqual(publicMcpDiscovery({ version: 1, events: [source] }), {
    version: 1, events: [{ at, kind: 'response', method: 'resources/read', bytes: 100, elapsedMs: 25, errorCode: -32603 }],
  });
  for (const elapsedMs of ['25', -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1, null]) {
    const value = publicMcpDiscovery({ version: 1, events: [{ ...source, elapsedMs }] });
    assert.equal(Object.hasOwn(value.events[0], 'elapsedMs'), false);
  }
  assert.equal(publicMcpDiscovery({ version: 1, events: [{ ...source, at: secret }] }).events.length, 0);
  assert.equal(publicMcpDiscovery({ version: 1, events: Array(25).fill(source) }), null);
});

test('discovery retains at most 24 events and keeps storage below the existing file limit', async t => {
  const path = await fixture(t), reporter = await createMcpDiscoveryReporter(path);
  for (let id = 0; id < 30; id++) {
    reporter.received({ id, method: 'resources/read', params: { uri: 'private' } });
    reporter.sent({ id, result: { contents: [{ text: 'private' }] } });
  }
  await reporter.close();
  const raw = await readFile(path, 'utf8'), actual = await readMcpDiscovery(path);
  assert.ok(raw.length <= 16000);
  assert.equal(actual.events.length, 24);
  assert.equal(raw.includes('private'), false);
});

test('transport observation preserves original messages, return values and errors', async t => {
  const path = await fixture(t), reporter = await createMcpDiscoveryReporter(path), calls = [];
  const transport = { onmessage: message => calls.push(message), async start() { return 'started'; }, async send(message) { if (message.error) throw new Error('original'); return 'sent'; } };
  observeMcpDiscovery(transport, reporter);
  assert.equal(await transport.start(), 'started');
  const input = { id: 1, method: 'tools/list' }; transport.onmessage(input); assert.equal(calls[0], input);
  const response = { id: 1, result: { tools: [] } }; assert.equal(await transport.send(response), 'sent');
  transport.onmessage({ id: 2, method: 'tools/list' });
  await assert.rejects(transport.send({ id: 2, error: { code: -32000 } }), /original/);
  await reporter.close();
  assert.equal((await readMcpDiscovery(path)).events.at(-1).kind, 'send-failed');
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
 for (const compact of [false, true]) {
  test(`actual managed ${era} ${compact ? 'full App gateway' : 'planning'} STDIO discovery is observed`, async t => {
    const path = await fixture(t);
    // The full App gateway also exposes its two media presentation tools.
    const expected = 7;
    const client = new Client({ name: 'discovery-fixture', version: '1' }, { versionNegotiation: { mode } });
    const transport = new StdioClientTransport({ command: process.execPath, args: ['mcp/tunnel-stdio.mjs'], cwd: workspaceRoot,
      env: { AWIW_TUNNEL_PROFILE: compact ? 'partner' : 'planning-readonly', AWIW_TUNNEL_DISCOVERY_FILE: path,
        ...(compact ? { AWIW_TUNNEL_CAPABILITIES: '["app-use"]', AWIW_TUNNEL_TOOL_PRESENTATION: 'gateway' } : {}),
        CONTROL_PLANE_API_KEY: 'fixture-secret-must-be-scrubbed' }, stderr: 'pipe' });
    t.after(() => client.close());
    await client.connect(transport);
    assert.equal(client.getProtocolEra(), era);
    assert.equal((await client.listTools()).tools.length, expected);
    if (compact) {
      const result = await client.callTool({ name: 'awiw_app_discover', arguments: { query: 'voice', limit: 1 } });
      assert.ok(result.structuredContent.data.authorizedToolCount > 275);
      assert.equal(result.structuredContent.data.items.length, 1);
    }
    await client.close();
    // The reporter serializes tiny owner-only writes after the pipe response.
    let observed;
    for (let attempt = 0; attempt < 30; attempt++) {
      observed = await readMcpDiscovery(path);
      if (observed?.events.some(value => value.method === 'tools/list' && value.toolCount === expected)) break;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    assert.ok(observed?.events.some(value => value.method === 'tools/list' && value.toolCount === expected));
    assert.ok(!JSON.stringify(observed).includes('fixture-secret'));
  });
 }
}
