import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const data = id => Buffer.from('provider-image-' + id).toString('base64');
function owner() {
  const calls = []; let changed = false, transform = value => value;
  return { calls, change() { changed = true; }, transform(fn) { transform = fn; }, async request({ path, query }) {
    calls.push({ path, query });
    const provider = /^\/api\/civitai\/curate\/images\/(\d+)\/preview$/.exec(path);
    if (provider) {
      assert.deepEqual(query, { view: 'summary' });
      const id = Number(provider[1]), bytes = Buffer.from('provider-image-' + id + (changed ? '-changed' : ''));
      if (id === 99) throw Object.assign(new Error('private provider token'), { statusCode: 403 });
      return transform({ imageId: id, username: 'creator-' + id, baseModel: 'Krea 2 Turbo', pageUrl: 'https://civitai.com/images/' + id,
        mimeType: 'image/webp', data: bytes.toString('base64'), bytes: bytes.length, width: 300, height: 400 });
    }
    const [, operation, assetId] = /^\/api\/mcp\/assets\/(get|preview|media-info)\/(image_local|audio_local)$/.exec(path) || [];
    assert.ok(operation, 'only exact source owners are used');
    if (operation === 'get') return { assetId, title: assetId, mediaType: assetId.startsWith('audio') ? 'audio' : 'image' };
    if (operation === 'media-info') return { assetId, mediaType: 'audio', bytes: 4, mimeType: 'audio/wav', revision: 'a'.repeat(64), chunkBytes: 1024 * 1024 };
    const bytes = Buffer.from('local-image');
    return { assetId, mediaType: 'image', fileVerified: true, preview: { mimeType: 'image/webp', data: bytes.toString('base64'), bytes: bytes.length, width: 20, height: 30 } };
  } };
}
async function connect(t, http, options = {}) {
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway', ...options });
  const client = new Client({ name: 'civitai-result-flow', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); }); return client;
}
const read = (client, imageIds) => client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_civitai_image_results_get', argumentsJson: JSON.stringify({ imageIds }) } });
const show = (client, args) => client.callTool({ name: 'awiw_show_media', arguments: args });

test('Civitai pixels are discoverable through the existing App read gateway without a UI or asset registration', async t => {
  const http = owner(), client = await connect(t, http);
  assert.equal((await client.listTools()).tools.length, 7);
  const description = await client.callTool({ name: 'awiw_app_describe', arguments: { toolName: 'awiw_civitai_image_results_get' } });
  assert.equal(description.structuredContent.data.tool.mode, 'read');
  assert.equal(description.structuredContent.data.tool._meta?.ui, undefined);
  const r = await read(client, [11, 22]);
  assert.notEqual(r.isError, true); assert.equal(r._meta, undefined);
  assert.deepEqual(r.content.filter(b => b.type === 'image').map(b => b.data), [data(11), data(22)]);
  assert.deepEqual(r.structuredContent.data.items.map(i => i.resultId), ['civitai_image_11', 'civitai_image_22']);
  assert.ok(r.structuredContent.data.items.every(i => !i.assetId && !i.awiwUrl && i.source.kind === 'civitai' && /^[a-f0-9]{64}$/.test(i.revision)));
  assert.ok(http.calls.every(c => /\/images\/\d+\/preview$/.test(c.path)));
});

test('selected provider images use the same preview with AI groups and immutable source facts', async t => {
  const http = owner(), client = await connect(t, http), initial = (await read(client, [11, 22])).structuredContent.data.items;
  const presentation = { title: 'Collection choices', groups: [
    { title: 'Recommendation', layout: 'list', items: [{ resultId: initial[1].resultId, revision: initial[1].revision, caption: 'I prefer this composition.' }] },
    { title: 'Alternative', items: [{ resultId: initial[0].resultId, revision: initial[0].revision, caption: 'Another interpretation.' }] },
  ] };
  const r = await show(client, { civitaiImageIds: [11, 22], presentation });
  assert.notEqual(r.isError, true);
  assert.equal(r.structuredContent.data.presentation.source, 'ai-authored');
  assert.equal(r.structuredContent.data.items[1].source.username, 'creator-22');
  assert.equal(r.content.some(b => b.type === 'image'), false);
  assert.equal(r._meta.awiwMedia.images.civitai_image_22.data, data(22));
  const legacy = await show(client, { civitaiImageIds: [22] });
  assert.equal(legacy.content.filter(b => b.type === 'image').length, 1);
});

test('mixed source image indices and identities stay aligned while audio is not fetched', async t => {
  const http = owner(), client = await connect(t, http);
  const r = await show(client, { assetIds: ['image_local', 'audio_local'], civitaiImageIds: [11, 22] });
  assert.notEqual(r.isError, true);
  assert.deepEqual(r.structuredContent.data.items.map(i => [i.label, i.imageIndex]), [['A', 0], ['B', undefined], ['C', 1], ['D', 2]]);
  assert.deepEqual(r.content.filter(b => b.type === 'image').map(b => b.data), [Buffer.from('local-image').toString('base64'), data(11), data(22)]);
  const identities = r.content.filter(b => b.type === 'text').slice(1).map(b => JSON.parse(b.text));
  assert.deepEqual(identities.map(i => i.label), ['A', 'C', 'D']);
  assert.ok(!http.calls.some(c => /media-chunk/.test(c.path)));
});

test('invalid selections and arbitrary record overrides fail before any owner read', async t => {
  const http = owner(), client = await connect(t, http);
  for (const args of [{}, { civitaiImageIds: [] }, { civitaiImageIds: [0] }, { civitaiImageIds: ['https://example.test/image'] },
    { assetIds: ['image_local'], civitaiImageIds: [1, 2, 3, 4, 5, 6] },
    { assetIds: ['civitai_image_11'], civitaiImageIds: [11] },
    { civitaiImageIds: [11, 22], presentation: { groups: [{ items: [{ resultId: 'civitai_image_11' }] }] } },
    { civitaiImageIds: [11], presentation: { groups: [{ items: [{ resultId: 'civitai_image_11', source: { username: 'fake' } }] }] } },
    { civitaiImageIds: [11], presentation: { groups: [{ items: [{ resultId: 'civitai_image_11', assetId: 'image_local' }] }] } },
  ]) {
    try { const r = await show(client, args); assert.equal(r.isError, true); } catch (error) { assert.ok(error instanceof Error); }
  }
  assert.equal(http.calls.length, 0);
});

test('invalid provider identity, URL, pixels and source facts never become model-visible images', async t => {
  const http = owner(), client = await connect(t, http);
  for (const mutate of [v => ({ ...v, imageId: 22 }), v => ({ ...v, pageUrl: 'https://example.test/' }),
    v => ({ ...v, mimeType: 'text/html' }), v => ({ ...v, data: 'bad-base64!' }), v => ({ ...v, bytes: 999 }),
    v => ({ ...v, width: 769 }), v => ({ ...v, username: 'bad\nname' })]) {
    http.transform(mutate); const r = await read(client, [11]);
    assert.equal(r.content.some(b => b.type === 'image'), false);
    assert.equal(r.structuredContent.data.items[0].mediaType, 'unknown');
  }
  http.transform(v => v);
  const partial = await read(client, [99, 11]);
  assert.equal(partial.structuredContent.data.items[1].imageIndex, 0);
  assert.doesNotMatch(JSON.stringify(partial), /private provider token/);
});

test('changed provider pixels reject revision-pinned observations without returning old captions', async t => {
  const http = owner(), client = await connect(t, http), item = (await read(client, [11])).structuredContent.data.items[0];
  http.change();
  const r = await show(client, { civitaiImageIds: [11], presentation: { groups: [{ items: [{ resultId: item.resultId, revision: item.revision, caption: 'Old visual observation' }] }] } });
  assert.equal(r.isError, true); assert.equal(r.structuredContent.error.status, 409);
  assert.equal(r._meta, undefined); assert.doesNotMatch(JSON.stringify(r), /Old visual observation/);
});

test('narrow existing profiles do not acquire external image pixels or broader permissions', async t => {
  const http = owner(), client = await connect(t, http, { profile: 'planning-readonly', capabilities: undefined, toolPresentation: 'direct' });
  let cursor, names = [];
  do { const page = await client.listTools(cursor ? { cursor } : {}); names.push(...page.tools.map(tool => tool.name)); cursor = page.nextCursor; } while (cursor);
  assert.ok(!names.includes('awiw_civitai_image_results_get')); assert.equal(http.calls.length, 0);
});
