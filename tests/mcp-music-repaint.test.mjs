import test from 'node:test';
import assert from 'node:assert/strict';
import { composerSchemas, createComposerTools } from '../mcp/composer-tools.mjs';
import { composerCatalog, composerJob } from '../mcp/composer-projections.mjs';
import { createAppNativeComposerTools } from '../mcp/app-native-composer-tools.mjs';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const environmentId = 'comfy_one', requestId = '11111111-1111-4111-8111-111111111111';
const settings = { recipeId: 'ace-step-1.5', taskType: 'repaint', sourceAssetId: 'image_song', sourceRevision: 'a'.repeat(64),
  style: 'Korean solo song, finish the final lyric and resolve the ending', lyrics: '[Chorus]\n아침으로 가\n[Outro]',
  repaintingStart: 36, repaintingEnd: 48, maxDuration: 48, format: 'flac' };

test('Music Repaint schema requires an explicit registered source and bounded edit intent', () => {
  assert.deepEqual(composerSchemas.music.parse({ environmentId, requestId, settings }).settings, settings);
  const invalid = [
    { ...settings, recipeId: 'yue2' }, { ...settings, sourceAssetId: undefined },
    { ...settings, sourceAssetId: 'C:\\private\\song.flac' }, { ...settings, sourceRevision: '../changed' },
    { ...settings, repaintingStart: -1 }, { ...settings, repaintingEnd: 36 },
    { ...settings, repaintingStart: 47 }, { ...settings, repaintingStart: 0, repaintingEnd: 91, maxDuration: 91 },
    { ...settings, repaintingEnd: undefined }, { ...settings, maxDuration: 40 },
    { ...settings, maxDuration: undefined },
    { ...settings, taskType: 'text2music' }, { ...settings, taskType: undefined },
    { ...settings, sourcePath: 'C:\\private\\song.flac' }, { ...settings, graph: {} },
  ];
  for (const value of invalid) assert.equal(composerSchemas.music.safeParse({ environmentId, requestId, settings: value }).success, false);
  assert.equal(composerSchemas.music.safeParse({ environmentId, requestId, settings: { recipeId: 'ace-step-1.5', style: 'A new song' } }).success, true);
});

test('Music catalog double projection keeps actual Repaint readiness instead of inventing support', async () => {
  const repaint = { supported: true, ready: false, extend: true, reason: 'The editing node is not installed.', missingNodes: ['AWIWAceRepaint'], runtimeProfile: 'ace15-native-repaint' };
  const native = { recipes: [{ id: 'ace-step-1.5', modes: ['text2music', 'repaint'], repaint, privatePath: 'C:\\PRIVATE' }] };
  const owner = composerCatalog(native, { composer: 'music', environmentId });
  const tool = createComposerTools({ request: async () => owner }).find(row => row.name === 'awiw_music_catalog');
  const result = await tool.execute({ environmentId });
  assert.deepEqual(result.recipes[0].repaint, repaint);
  assert.equal('repaint' in composerCatalog({ recipes: [{ id: 'yue2' }] }, { composer: 'music' }).recipes[0], false);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE/);
});

test('Music result receipt keeps the original and repair range while dropping private runtime fields', () => {
  const result = composerJob({ nativeId: 'job_one', status: 'complete', settings: { ...settings, sourcePath: 'C:\\PRIVATE', sourceAudioFile: 'private/input.flac' } }, { composer: 'music', environmentId, requestId });
  assert.deepEqual(result.settings, settings);
  assert.doesNotMatch(JSON.stringify(result), /PRIVATE|sourceAudioFile/);
});

test('Music source MCP tools use the source owner and return revision/duration without paths or generation', async () => {
  const calls = [], source = { id: 'music_source', assetId: 'image_song', revision: 'a'.repeat(64), name: 'Original song', duration: 40, path: 'C:\\PRIVATE', url: 'http://private' };
  const tools = createAppNativeComposerTools({ request: async value => { calls.push(value); return source; } });
  const prepare = tools.find(row => row.name === 'awiw_music_source_prepare'), get = tools.find(row => row.name === 'awiw_music_source_get');
  const prepared = await prepare.execute({ environmentId, assetId: 'image_song' });
  assert.deepEqual(calls[0], { method: 'POST', path: '/api/comfy/environments/comfy_one/music/sources', body: { assetId: 'image_song' } });
  assert.equal(prepared.revision, source.revision); assert.equal(prepared.duration, 40);
  assert.doesNotMatch(JSON.stringify(prepared), /PRIVATE|http:/);
  await get.execute({ environmentId, sourceId: 'music_source' });
  assert.deepEqual(calls[1], { path: '/api/comfy/environments/comfy_one/music/sources/music_source' });
  assert.equal(get.annotations.readOnlyHint, true);
  await assert.rejects(prepare.execute({ environmentId, assetId: 'image_song', path: 'C:\\PRIVATE' }));
  assert.equal(calls.length, 2);
});

for (const presentation of ['direct', 'gateway']) test(`${presentation} MCP carries source-preserving Music intent under the existing app permission`, async t => {
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, init) => {
    requests.push({ url: String(url), body: JSON.parse(init.body) });
    return Response.json({ composer: 'music', status: 'running', nativeId: 'job_repaint', settings });
  } });
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: presentation });
  const client = new Client({ name: 'music-repaint-contract', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  t.after(async () => { await client.close(); await server.close(); await http.close(); });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  const input = { environmentId, requestId, settings };
  const result = await client.callTool(presentation === 'direct'
    ? { name: 'awiw_music_generate', arguments: input }
    : { name: 'awiw_app_action', arguments: { toolName: 'awiw_music_generate', argumentsJson: JSON.stringify(input) } });
  assert.notEqual(result.isError, true);
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0].body, input);
  assert.match(requests[0].url, /\/api\/mcp-composers\/music\/generate$/);
  assert.deepEqual(result.structuredContent.data.settings, settings);
});
