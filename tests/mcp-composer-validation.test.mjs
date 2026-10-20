import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const path = '/api/mcp-composers/video/generate';
const request = { method: 'POST', path, body: {} };
const privateText = 'PRIVATE_PROVIDER token=secret C:\\private\\file';
test('video validation exposes fixed guidance only for a known local code and bounded JSON', async () => {
  for (const [body, status, route, expected] of [
    [{ error: { code: 'invalid_video_prompt', message: privateText, sourceUrl: privateText } }, 400, path, true],
    [{ error: { code: 'unknown', message: privateText } }, 400, path, false],
    [{ error: { code: 'invalid_video_prompt', message: privateText } }, 500, path, false],
    [{ error: { code: 'invalid_video_prompt', message: privateText } }, 400, '/api/settings', false],
    [{ error: { code: 'invalid_video_prompt', message: 'x'.repeat(9000) } }, 400, path, false],
  ]) {
    const client = createAwiwHttpClient({ fetchImpl: async () => Response.json(body, { status }) });
    await assert.rejects(client.request({ ...request, path: route }), error => {
      assert.equal(error.statusCode, status);
      assert.equal(Boolean(error.validation), expected);
      if (expected) assert.match(error.validation.message, /supportsNegativePrompt/);
      assert.doesNotMatch(JSON.stringify(error), /PRIVATE_PROVIDER|token=secret|C:\\private/);
      return true;
    });
    await client.close();
  }
});

for (const presentation of ['direct', 'gateway']) test(`actual ${presentation} MCP keeps safe video validation guidance`, async t => {
  const http = createAwiwHttpClient({ fetchImpl: async () => Response.json({ error: { code: 'invalid_video_prompt', message: privateText } }, { status: 400 }) });
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: presentation });
  const client = new Client({ name: 'video-validation', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  t.after(async () => { await client.close(); await server.close(); await http.close(); });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  const input = { environmentId: 'env', requestId: '11111111-1111-4111-8111-111111111111', settings: { recipeId: 'minimax-h3', prompt: 'A quiet street' } };
  const result = await client.callTool(presentation === 'direct'
    ? { name: 'awiw_video_generate', arguments: input }
    : { name: 'awiw_app_action', arguments: { toolName: 'awiw_video_generate', argumentsJson: JSON.stringify(input) } });
  assert.equal(result.isError, true);
  assert.equal(result.structuredContent.error.code, 'AWIW_400');
  assert.equal(result.structuredContent.error.validation.code, 'invalid_video_prompt');
  assert.match(result.structuredContent.error.validation.message, /negativePrompt/);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE_PROVIDER|token=secret|C:\\private/);
});
