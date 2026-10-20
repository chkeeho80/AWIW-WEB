import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { imagePreviewGeneration } from '../mcp/media-projections.mjs';
import { createMcpAssets } from '../backend/mcp-assets.mjs';
import sharp from 'sharp';

const pixels = Buffer.from('selected-bounded-webp');
function nativeHttp({ broken, unknown = false, bytes = pixels } = {}) {
  const calls = [];
  return { calls, async request({ path }) {
    calls.push(path);
    const [, operation, assetId] = /^\/api\/mcp\/assets\/(get|preview)\/(image_\w+)$/.exec(path) || [];
    assert.ok(operation, 'use only the existing selected-asset read owner');
    if (operation === 'get') return { assetId, title: assetId, mediaType: 'image' };
    return broken ?? { assetId, mediaType: 'image', fileVerified: true,
      preview: { mimeType: 'image/webp', data: bytes.toString('base64'), bytes: bytes.length, width: 768, height: 512 },
      ...(unknown ? {} : { generation: { kind: 'image', evidence: 'recorded-authoring-settings', recipeId: 'recorded-recipe',
        modelName: 'models/recorded-model.safetensors', prompt: '<script>untrusted source</script>', negativePrompt: 'watermark',
        seed: 42, steps: 8, cfg: 1, width: 1024, height: 1024, sampler: 'euler', scheduler: 'simple',
        privatePath: 'C:\\private\\secret', rawGraph: { secret: true } } }) };
  } };
}
async function connect(t, http) {
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
  const client = new Client({ name: 'image-comparison-test', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  return client;
}

test('same selected pixels reach model and UI with unambiguous labels and recorded settings, without duplication', async t => {
  const http = nativeHttp(), client = await connect(t, http);
  const r = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['image_b', 'image_a', 'image_b'] } });
  assert.notEqual(r.isError, true);
  const items = r.structuredContent.data.items, images = r.content.filter(row => row.type === 'image');
  assert.deepEqual(items.map(row => [row.assetId, row.label, row.imageIndex]), [['image_b', 'A', 0], ['image_a', 'B', 1]]);
  assert.equal(images.length, 2); assert.equal(r._meta?.awiwMedia?.images, undefined);
  for (const item of items) {
    assert.equal(images[item.imageIndex].data, pixels.toString('base64'));
    assert.deepEqual(item.generation, { kind: 'image', evidence: 'recorded-authoring-settings', recipeId: 'recorded-recipe',
      modelName: 'models/recorded-model.safetensors', width: 1024, height: 1024, prompt: '<script>untrusted source</script>',
      negativePrompt: 'watermark', seed: 42, steps: 8, cfg: 1, sampler: 'euler', scheduler: 'simple' });
  }
  for (let i = 1; i < r.content.length; i += 2) {
    const identity = JSON.parse(r.content[i].text);
    assert.equal(identity.assetId, items[(i - 1) / 2].assetId);
    assert.equal(r.content[i + 1].type, 'image');
  }
  assert.equal(http.calls.length, 4, 'repeat selection is read only once');
  assert.doesNotMatch(JSON.stringify(r.structuredContent), /privatePath|rawGraph|C:\\\\private/);
  assert.ok(r.content.filter(row => row.type === 'text').every(row => !row.text.includes(pixels.toString('base64'))));
});

test('missing authoring history still shows the selected image without guessed model settings', async t => {
  const client = await connect(t, nativeHttp({ unknown: true }));
  const r = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['image_unknown'] } });
  assert.equal(r.content.filter(row => row.type === 'image').length, 1);
  assert.equal(r.structuredContent.data.items[0].generation, undefined);
});

test('cross-asset or malformed previews never become model or UI pixels', async t => {
  const valid = { assetId: 'image_selected', mediaType: 'image', fileVerified: true,
    preview: { mimeType: 'image/webp', data: pixels.toString('base64'), bytes: pixels.length, width: 768, height: 512 } };
  for (const broken of [ { ...valid, assetId: 'image_other' }, { ...valid, fileVerified: false },
    ...[{ data: '!!!!' }, { width: 769 }, { bytes: 1 }, { mimeType: 'image/svg+xml' }, { data: '' }]
      .map(patch => ({ ...valid, preview: { ...valid.preview, ...patch } })) ]) {
    const client = await connect(t, nativeHttp({ broken }));
    const r = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['image_selected'] } });
    assert.equal(r.content.some(row => row.type === 'image'), false);
    assert.match(r.structuredContent.data.items[0].error, /unavailable/);
    assert.equal(r.structuredContent.data.items[0].generation, undefined);
  }
});

test('provenance retains only authoring fields and never infers a model from arbitrary content', () => {
  assert.equal(imagePreviewGeneration({ kind: 'untyped', settings: { modelName: 'guessed.safetensors' } }), undefined);
  const r = imagePreviewGeneration({ kind: 'image', settings: { modelName: 'C:\\private\\model.safetensors',
    seed: 333, generation: { seed: 0, steps: 8, cfg: 1, rawGraph: 'secret' }, rawGraph: 'secret' } });
  assert.deepEqual(r, { kind: 'image', evidence: 'recorded-authoring-settings', seed: 0, steps: 8, cfg: 1 });
});

test('existing Gallery preview read attaches its own typed generation history, not arbitrary workflow nodes', async () => {
  const buffer = await sharp({ create: { width: 20, height: 10, channels: 3, background: '#658293' } }).png().toBuffer();
  const settings = { recipeId: 'krea2-turbo', modelName: 'krea.safetensors', prompt: '같은 요청', negativePrompt: '',
    width: 1024, height: 1024, clipName1: '', clipName2: '', vaeName: '',
    output: { format: 'png', quality: 95, pngCompression: 4, embedWorkflow: true, subfolder: '' },
    generation: { steps: 8, seed: 314159, cfg: 1, sampler: 'euler', scheduler: 'simple' } };
  let archive = { version: 1, kind: 'image', settings }, stale = false;
  const gallery = { listImages() {}, handle() {}, async detail() { return { id: 'image_selected', mediaType: 'image', stale,
    metadata: { workflow: { extra: { awiw_composer: archive }, nodes: [{ modelName: 'guessed' }] } } }; },
    async readImageForEdit() { return { buffer }; } };
  const api = createMcpAssets({ gallery });
  const request = { method: 'GET', path: '/api/mcp/assets/preview/image_selected' };
  const withRecord = (await api.handle(request)).data;
  assert.equal(withRecord.generation.modelName, 'krea.safetensors');
  assert.equal(withRecord.generation.steps, 8); assert.equal(withRecord.generation.prompt, settings.prompt);
  assert.equal(withRecord.generation.evidence, 'recorded-authoring-settings');
  stale = true;
  const staleRecord = (await api.handle(request)).data;
  assert.equal(staleRecord.generation, undefined, 'old metadata during a rescan cannot label new pixels');
  assert.equal(staleRecord.preview.data, withRecord.preview.data);
  stale = false;
  archive = undefined;
  const withoutRecord = (await api.handle(request)).data;
  assert.equal(withoutRecord.generation, undefined);
  assert.equal(withoutRecord.preview.data, withRecord.preview.data, 'provenance never changes the image');
});

test('six maximum image previews and worst-case escaped prompts cross real HTTP MCP below 4 MB', async t => {
  const bytes = Buffer.alloc(256 * 1024, 89), owner = nativeHttp({ bytes }), servers = [], wireSizes = [];
  const http = { async request(input) { const value = await owner.request(input); if (value.generation) {
    value.generation.prompt = '\u0001'.repeat(16000); value.generation.negativePrompt = '\u0002'.repeat(16000);
  } return value; } };
  const handler = createMcpHandler(() => {
    const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
    servers.push(server); return server;
  }, { legacy: 'reject', responseMode: 'json' });
  const client = new Client({ name: 'six-image-transport', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(async () => { await client.close(); await handler.close(); await Promise.allSettled(servers.map(server => server.close())); });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp'), { fetch: async (url, init) => {
    const response = await handler.fetch(new Request(url, init));
    if (response.headers.get('content-type')?.includes('application/json')) wireSizes.push(Buffer.byteLength(await response.clone().text()));
    return response;
  } }));
  const r = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: Array.from({ length: 6 }, (_, i) => 'image_' + i) } });
  assert.notEqual(r.isError, true);
  assert.equal(r.content.filter(row => row.type === 'image').length, 6);
  assert.ok(r.structuredContent.data.items.every(item => item.generation.prompt.length <= 8000
    && item.generation.promptTruncated === true && item.generation.negativePromptTruncated === true));
  assert.ok(Buffer.byteLength(JSON.stringify(r.structuredContent)) <= 512000);
  assert.ok(wireSizes.some(size => size > 2_000_000)); assert.ok(wireSizes.every(size => size < 4_000_000));
  assert.equal(r._meta?.awiwMedia?.images, undefined, 'one bounded copy per image');
});
