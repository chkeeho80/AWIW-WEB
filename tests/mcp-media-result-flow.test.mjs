import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const pixels = { image_a: Buffer.from('first-image'), image_b: Buffer.from('second-image') };
function owner() {
  const calls = []; let changed = false;
  return { calls, change() { changed = true; }, async request({ path, query }) {
    calls.push({ path, query });
    const [, operation, assetId] = /^\/api\/mcp\/assets\/(get|preview|media-info)\/(image_[ab]|audio_a|missing)$/.exec(path) || [];
    assert.ok(operation, 'only exact existing selected-asset readers are used');
    if (assetId === 'missing') throw Object.assign(new Error('private secret'), { statusCode: 404 });
    if (operation === 'get') return { assetId, title: assetId, mediaType: assetId.startsWith('audio') ? 'audio' : 'image' };
    if (operation === 'media-info') return { assetId, mediaType: 'audio', bytes: 7, mimeType: 'audio/wav', revision: 'a'.repeat(64), chunkBytes: 1024 * 1024 };
    const bytes = changed ? Buffer.from('replacement-image') : pixels[assetId];
    return { assetId, mediaType: 'image', fileVerified: true, preview: { mimeType: 'image/webp', data: bytes.toString('base64'),
      bytes: bytes.length, width: 30, height: 20 }, generation: { kind: 'image', evidence: 'recorded-authoring-settings',
      modelName: assetId + '.safetensors', recipeId: 'fixture-recipe', prompt: 'Recorded prompt', steps: 8, seed: 1 } };
  } };
}
async function connect(t, http, options = {}) {
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway', ...options });
  const client = new Client({ name: 'result-flow-test', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); }); return client;
}
const read = (client, assetIds) => client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_media_results_get', argumentsJson: JSON.stringify({ assetIds }) } });
const present = (client, assetIds, presentation) => client.callTool({ name: 'awiw_show_media', arguments: { assetIds, presentation } });

test('result reading is discoverable through the unchanged gateway and opens no component', async t => {
  const http = owner(), client = await connect(t, http);
  const top = await client.listTools(); assert.equal(top.tools.length, 7);
  assert.ok(!top.tools.some(tool => tool.name === 'awiw_media_results_get'));
  const description = await client.callTool({ name: 'awiw_app_describe', arguments: { toolName: 'awiw_media_results_get' } });
  const definition = description.structuredContent.data.tool;
  assert.equal(definition.mode, 'read'); assert.equal(definition._meta?.ui?.resourceUri, undefined);
  assert.equal(definition._meta?.['openai/outputTemplate'], undefined);
  const r = await read(client, ['image_a', 'audio_a', 'image_b']);
  assert.notEqual(r.isError, true); assert.equal(r._meta, undefined);
  assert.deepEqual(r.structuredContent.data.items.map(item => item.assetId), ['image_a', 'audio_a', 'image_b']);
  assert.equal(r.content.filter(block => block.type === 'image').length, 2);
  assert.ok(r.structuredContent.data.items.every(item => /^[a-f0-9]{64}$/.test(item.revision)));
  assert.ok(!http.calls.some(row => /media-chunk/.test(row.path)), 'result reading does not load or autoplay audio');
  assert.doesNotMatch(JSON.stringify(r.structuredContent), /Zmlyc3QtaW1hZ2U=|c2Vjb25kLWltYWdl/);
});

test('the model can choose a subset, order, groups and captions without replacing authoritative settings', async t => {
  const http = owner(), client = await connect(t, http);
  const data = (await read(client, ['image_a', 'image_b', 'audio_a'])).structuredContent.data;
  const byId = new Map(data.items.map(item => [item.assetId, item]));
  const presentation = { title: 'Selected results', description: 'A model-authored summary', groups: [
    { title: 'Recommendation', description: 'Model-authored reason', layout: 'list', items: [{ assetId: 'image_b', revision: byId.get('image_b').revision, caption: '<script>Untrusted AI caption</script>' }] },
    { title: 'Alternative', layout: 'grid', items: [{ assetId: 'image_a', revision: byId.get('image_a').revision, caption: 'An alternative composition' }] },
  ] };
  const r = await present(client, ['image_a', 'image_b'], presentation);
  assert.notEqual(r.isError, true);
  assert.equal(r.structuredContent.data.presentation.source, 'ai-authored');
  assert.deepEqual(r.structuredContent.data.presentation.groups.map(group => group.items[0].assetId), ['image_b', 'image_a']);
  assert.equal(r.structuredContent.data.items[0].generation.modelName, 'image_a.safetensors');
  assert.equal(r.structuredContent.data.items[1].generation.prompt, 'Recorded prompt');
  assert.equal(r.content.some(block => block.type === 'image'), false, 'a composed view does not re-send model pixels');
  assert.equal(r._meta.awiwMedia.images.image_a.data, pixels.image_a.toString('base64'));
  assert.equal(r._meta.awiwMedia.images.image_b.data, pixels.image_b.toString('base64'));
  const single = await present(client, ['image_b'], { groups: [{ items: [{ assetId: 'image_b', caption: 'Only the selected result' }] }] });
  assert.equal(single.structuredContent.data.items.length, 1, 'the preview need not include every fetched candidate');
});

test('invalid groups, foreign assets and record overrides are rejected before any owner read', async t => {
  const http = owner(), client = await connect(t, http);
  for (const presentation of [
    { groups: [{ items: [{ assetId: 'image_a' }] }] },
    { groups: [{ items: [{ assetId: 'image_a' }, { assetId: 'image_a' }] }] },
    { groups: [{ items: [{ assetId: 'image_a' }, { assetId: 'image_other' }] }] },
    { groups: [{ items: [{ assetId: 'image_a', modelName: 'fake-model' }, { assetId: 'image_b' }] }] },
    { groups: [{ layout: 'html', items: [{ assetId: 'image_a' }, { assetId: 'image_b' }] }] },
    { groups: [{ items: [{ assetId: '../secret' }, { assetId: 'image_b' }] }] },
  ]) {
    try { const r = await present(client, ['image_a', 'image_b'], presentation); assert.equal(r.isError, true); }
    catch (cause) { assert.ok(cause instanceof Error); }
  }
  assert.equal(http.calls.length, 0);
});

test('changed results invalidate a revision-pinned presentation instead of attaching old observations', async t => {
  const http = owner(), client = await connect(t, http);
  const item = (await read(client, ['image_a'])).structuredContent.data.items[0];
  http.change();
  const r = await present(client, ['image_a'], { groups: [{ items: [{ assetId: item.assetId, revision: item.revision, caption: 'Old observation' }] }] });
  assert.equal(r.isError, true); assert.equal(r.structuredContent.error.status, 409);
  assert.equal(r._meta, undefined); assert.doesNotMatch(JSON.stringify(r), /Old observation/);
});

test('partial reads remain honest and legacy calls keep their native pixels without a presentation', async t => {
  const client = await connect(t, owner());
  const r = await read(client, ['missing', 'image_a']);
  assert.match(r.structuredContent.data.items[0].error, /unavailable/);
  assert.equal(r.structuredContent.data.items[1].imageIndex, 0);
  assert.equal(r.content.filter(block => block.type === 'image').length, 1);
  assert.doesNotMatch(JSON.stringify(r), /private secret/);
  const legacy = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['image_a'] } });
  assert.equal(legacy.content.filter(block => block.type === 'image').length, 1);
  assert.equal(legacy.structuredContent.data.presentation, undefined);
});

test('retained narrower profiles do not acquire the result reader or broaden their original permissions', async t => {
  for (const options of [{ profile: 'planning-readonly', capabilities: undefined }, { profile: 'partner', capabilities: ['creative-use'] }]) {
    const http = owner(), client = await connect(t, http, { ...options, toolPresentation: 'direct' });
    const names = []; let cursor;
    do { const page = await client.listTools(cursor ? { cursor } : {}); names.push(...page.tools.map(tool => tool.name)); cursor = page.nextCursor; } while (cursor);
    assert.ok(!names.includes('awiw_media_results_get')); assert.equal(http.calls.length, 0);
  }
});
