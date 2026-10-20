import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { installToolListPagination } from '../mcp/tool-list-pagination.mjs';
import * as z from 'zod/v4';

const options = { profile: 'partner', capabilities: ['app-use'] };
const noHttp = { request() { throw new Error('Discovery cannot execute an application operation'); } };
test('each page is bounded, revision-pinned and covers the complete catalog without omissions', () => {
  const definitions = Array.from({ length: 155 }, (_, index) => ({ name: 'tool_' + index,
    definition: { title: 'Synthetic tool ' + index, description: 'Static metadata '.repeat(40), inputSchema: z.strictObject({ index: z.number() }) } }));
  let list;
  installToolListPagination({ server: { setRequestHandler(method, handler) { assert.equal(method, 'tools/list'); list = handler; } } }, definitions,
    { pageSize: 17, maxPageBytes: 4096 });
  let page = list({ params: {} }), names = [], pages = 0;
  while (true) {
    assert.ok(page.tools.length > 0 && page.tools.length <= 17);
    assert.ok(Buffer.byteLength(JSON.stringify(page.tools)) <= 4096);
    names.push(...page.tools.map(tool => tool.name)); pages++;
    if (!page.nextCursor) break;
    page = list({ params: { cursor: page.nextCursor } });
  }
  assert.deepEqual(names, definitions.map(value => value.name)); assert.ok(pages > 1);
  assert.throws(() => list({ params: { cursor: 'invalid' } }));
  const stale = Buffer.from(JSON.stringify(['0'.repeat(64), 17])).toString('base64url');
  assert.throws(() => list({ params: { cursor: stale } }));
});
for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`full App ${era} pagination preserves every original tool and schema`, async t => {
    const client = new Client({ name: 'full-catalog-pagination', version: '1' }, { versionNegotiation: { mode } });
    const servers = [], make = () => { const server = createAwiwMcpServer({ http: noHttp, ...options }); servers.push(server); return server; };
    let handler;
    t.after(async () => { await client.close(); await handler?.close(); await Promise.allSettled(servers.map(server => server.close())); });
    if (era === 'legacy') {
      const [ct, st] = InMemoryTransport.createLinkedPair(); await make().connect(st); await client.connect(ct);
    } else {
      handler = createMcpHandler(make, { legacy: 'reject', responseMode: 'json' });
      await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp-image'), { fetch: (url, init) => handler.fetch(new Request(url, init)) }));
    }
    const first = await client.listTools({ cursor: '' }).catch(() => null);
    // Empty cursors are not aliases for a valid retained continuation.
    assert.equal(first, null);
    const aggregated = await client.listTools();
    const nativeNames = createAwiwTools(noHttp, options).map(tool => tool.name);
    assert.deepEqual(aggregated.tools.map(tool => tool.name).sort(), [...nativeNames, 'awiw_show_media', 'awiw_media_chunk'].sort());
    assert.equal(new Set(aggregated.tools.map(value => value.name)).size, aggregated.tools.length);
    for (const source of createAwiwTools(noHttp, options)) {
      const actual = aggregated.tools.find(value => value.name === source.name);
      assert.equal(actual.title, source.title); assert.deepEqual(actual.annotations, source.annotations);
      assert.ok(actual.description.startsWith(source.description), 'No original descriptions may be truncated');
    }
    await assert.rejects(client.listTools({ cursor: 'not-a-valid-catalog-cursor' }));
    assert.ok(aggregated.tools.some(value => value.name === 'awiw_operation_get'));
    assert.ok(!aggregated.tools.some(value => /operations?_(approve|deny)$/.test(value.name)));
  });
}
