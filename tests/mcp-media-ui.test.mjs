import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { Client, InMemoryTransport, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createMcpHandler } from '@modelcontextprotocol/server';
import { JSDOM } from 'jsdom';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { MEDIA_UI_HTML, MEDIA_UI_URI } from '../mcp/media-ui.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';

const revision = 'a'.repeat(64);
const chunkBytes = 1024 * 1024;
const imageBytes = Buffer.from('bounded-test-webp');
const avBytes = Buffer.from([0, 1, 2, 3, 4, 5, 255]);
const mediaName = new Set(['awiw_show_media', 'awiw_media_chunk']);
const retainedMediaUris = ['ui://awiw/media/v6.html', 'ui://awiw/media/v7.html', 'ui://awiw/media/v8.html', 'ui://awiw/media/v9.html', 'ui://awiw/media/v10.html', 'ui://awiw/media/v11.html', 'ui://awiw/media/v12.html', 'ui://awiw/media/v13.html', 'ui://awiw/media/v14.html'];

function mediaHttp({ failAsset, brokenChunk, brokenInfo } = {}) {
  const calls = [];
  return { calls, async request(input, context) {
    calls.push({ ...input, context });
    const match = /^\/api\/mcp\/assets\/(get|preview|media-info|media-chunk)\/([^/]+)$/.exec(input.path);
    assert.ok(match, 'presentation may access only exact existing asset routes');
    const [, operation, id] = match;
    if (id === failAsset) throw Object.assign(new Error('secret-provider-body C:\\private\\credential.txt'), { statusCode: 403 });
    const mediaType = id === 'image_selected' ? 'image' : id === 'video_selected' ? 'video' : id === 'audio_selected' ? 'audio' : 'unknown';
    if (operation === 'get') return { assetId: id, name: `${id} <script>not executed</script>`, mediaType };
    if (operation === 'preview') return { assetId: id, mediaType: 'image', fileVerified: true, preview: { mimeType: 'image/webp', data: imageBytes.toString('base64'), bytes: imageBytes.length, width: 30, height: 20 } };
    if (operation === 'media-info') return brokenInfo || { assetId: id, mediaType, bytes: avBytes.length, mimeType: mediaType === 'video' ? 'video/mp4' : 'audio/mpeg', revision, chunkBytes };
    if (operation === 'media-chunk') {
      const { offset, length } = input.query;
      const bytes = avBytes.subarray(offset, offset + length);
      return brokenChunk || { assetId: id, revision, offset, length: bytes.length, data: bytes.toString('base64') };
    }
    throw new Error('Unexpected exact asset operation');
  } };
}

async function connect(t, { http = mediaHttp(), ...options } = {}) {
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway', ...options });
  const client = new Client({ name: 'media-test', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  return { client, http };
}

async function allTools(client) {
  const tools = []; let cursor;
  do { const page = await client.listTools(cursor ? { cursor } : {}); tools.push(...page.tools); cursor = page.nextCursor; } while (cursor);
  return tools;
}

function visible(result) { return JSON.stringify({ content: result.content?.filter(row => row.type !== 'image'), structuredContent: result.structuredContent }); }
async function refused(client, name, args) {
  let result;
  try { result = await client.callTool({ name, arguments: args }); }
  catch (cause) { assert.ok(cause instanceof Error); return; }
  assert.equal(result.isError, true, 'invalid calls must be rejected');
}

test('actual gateway exposes a separate UI render tool and app-only byte helper without changing the original gateways', async t => {
  const { client, http } = await connect(t), tools = await allTools(client);
  assert.equal(tools.length, 7);
  for (const name of ['awiw_app_discover', 'awiw_app_describe', 'awiw_app_read', 'awiw_app_action', 'awiw_app_owner_request']) {
    assert.ok(tools.some(tool => tool.name === name));
    assert.equal(tools.find(tool => tool.name === name)._meta?.ui?.resourceUri, undefined);
  }
  assert.equal(tools.find(tool => tool.name === 'awiw_show_media')._meta.ui.resourceUri, MEDIA_UI_URI);
  const chunk = tools.find(tool => tool.name === 'awiw_media_chunk');
  assert.deepEqual(chunk._meta.ui.visibility, ['app']); assert.equal(chunk._meta.ui.resourceUri, undefined);
  assert.ok([...mediaName].every(name => tools.find(tool => tool.name === name).annotations.readOnlyHint));
  assert.equal(http.calls.length, 0);
  const resources = await client.listResources();
  assert.deepEqual(resources.resources.map(resource => resource.uri), [...new Set([MEDIA_UI_URI, ...retainedMediaUris])]);
  const resource = (await client.readResource({ uri: MEDIA_UI_URI })).contents[0];
  assert.equal(resource.text, MEDIA_UI_HTML); assert.equal(resource.mimeType, 'text/html;profile=mcp-app');
  assert.deepEqual(resource._meta.ui.csp, { connectDomains: [], resourceDomains: ['blob:', 'data:'] });
  assert.deepEqual(resource._meta['openai/widgetCSP'], { connect_domains: [], resource_domains: ['blob:', 'data:'] });
  assert.doesNotMatch(resource.text, /fetch\(|https:\/\/|127\.0\.0\.1|access_token|Bearer /);
});

test('direct full-App pagination includes both media tools exactly once after the existing registry', async t => {
  const { client } = await connect(t, { toolPresentation: 'direct' });
  const tools = await allTools(client);
  assert.ok(tools.length > 300); assert.equal(new Set(tools.map(tool => tool.name)).size, tools.length);
  for (const name of mediaName) assert.equal(tools.filter(tool => tool.name === name).length, 1);
  assert.equal(tools.find(tool => tool.name === 'awiw_show_media')._meta.ui.resourceUri, MEDIA_UI_URI);
});

test('the first actual resource read declares the same inline-only modes as the served HTML initialization', async t => {
  const { client, http } = await connect(t);
  // A cold host may read this resource without first listing resources or
  // invoking the media tool. Its initial mode must not depend on cached UI state.
  const resource = (await client.readResource({ uri: MEDIA_UI_URI })).contents[0];
  const declaredModes = resource._meta?.['openai/ui']?.availableDisplayModes;
  assert.deepEqual(declaredModes, ['inline']);
  const f = widget(t, { html: resource.text }); await settle();
  const initializedModes = f.messages.find(row => row.method === 'ui/initialize')?.params?.appCapabilities?.availableDisplayModes;
  assert.deepEqual(JSON.parse(JSON.stringify(initializedModes)), declaredModes);
  assert.equal(http.calls.length, 0, 'declaring and initializing the view does not fetch selected media or mutate application state');
});

test('exact deployed resource aliases keep saved conversations readable without accepting arbitrary URIs', async t => {
  const { client, http } = await connect(t);
  const current = (await client.readResource({ uri: MEDIA_UI_URI })).contents[0];
  for (const uri of retainedMediaUris) {
    const retained = (await client.readResource({ uri })).contents[0];
    assert.equal(retained.uri, uri, 'each exact resource response retains its requested registered identity');
    assert.equal(retained.text, current.text);
    assert.equal(retained.mimeType, current.mimeType);
    assert.deepEqual(retained._meta, current._meta, 'retained versions use the same CSP, display modes and access contract');
  }
  for (const uri of ['ui://awiw/media/v5.html', 'ui://awiw/media/v999.html', 'ui://awiw/media/v6.html?extra=1', 'ui://other/media/v6.html']) {
    await assert.rejects(client.readResource({ uri }));
  }
  const tools = await allTools(client);
  assert.equal(tools.find(tool => tool.name === 'awiw_show_media')._meta.ui.resourceUri, MEDIA_UI_URI, 'new responses reference only the current resource');
  assert.equal(http.calls.length, 0);
});

for (const options of [
  { profile: 'planning-readonly', capabilities: undefined },
  { profile: 'image-create', capabilities: undefined },
  { profile: 'partner', capabilities: [] },
  { profile: 'partner', capabilities: ['creative-use'] },
  { profile: 'partner', capabilities: ['assets-read', 'assets-content', 'image-create'] },
]) test(`retained narrower permission does not acquire media byte access: ${JSON.stringify(options)}`, async t => {
  const { client, http } = await connect(t, { ...options, toolPresentation: 'direct' });
  const tools = await allTools(client);
  assert.ok(tools.every(tool => !mediaName.has(tool.name)));
  await refused(client, 'awiw_show_media', { assetIds: ['image_selected'] });
  await refused(client, 'awiw_media_chunk', { assetId: 'video_selected', revision, offset: 0, length: 7 });
  for (const uri of new Set([MEDIA_UI_URI, ...retainedMediaUris])) await assert.rejects(client.readResource({ uri }));
  assert.equal(http.calls.length, 0);
});

test('selected images reach the model as native image content while AV bytes and text metadata stay separate', async t => {
  const { client, http } = await connect(t);
  const result = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['image_selected', 'audio_selected', 'video_selected', 'image_selected'] } });
  assert.equal(result.isError, undefined);
  assert.deepEqual(result.structuredContent.data.items.map(item => item.mediaType), ['image', 'audio', 'video']);
  assert.equal(result.content.find(row => row.type === 'image').data, imageBytes.toString('base64'));
  assert.equal(result._meta?.awiwMedia?.images, undefined);
  assert.doesNotMatch(visible(result), new RegExp(imageBytes.toString('base64')));
  assert.doesNotMatch(visible(result), /\/private\/|credential|media-chunk|data:image/);
  assert.equal(http.calls.filter(call => call.path.endsWith('/image_selected')).length, 2, 'duplicate selections must not fetch the same pixels twice');
  assert.ok(http.calls.every(call => call.method === undefined && call.body === undefined));
  const chunk = await client.callTool({ name: 'awiw_media_chunk', arguments: { assetId: 'video_selected', revision, offset: 0, length: 7 } });
  assert.deepEqual(chunk.structuredContent.data, { assetId: 'video_selected', offset: 0, length: 7 });
  assert.equal(chunk._meta.awiwMediaChunk.data, avBytes.toString('base64'));
  assert.doesNotMatch(visible(chunk), new RegExp(avBytes.toString('base64')));
});

test('one full 1 MiB native block crosses actual HTTP MCP within the 4 MB transport budget without the ordinary result limit or model-visible bytes', async t => {
  const bytes = Buffer.alloc(chunkBytes, 89), nativeCalls = [], wireSizes = [], servers = [];
  const http = createAwiwHttpClient({ maxResponseBytes: 4_000_000, fetchImpl: async (url, init) => {
    const target = new URL(url); nativeCalls.push({ target, init });
    assert.equal(target.pathname, '/api/mcp/assets/media-chunk/video_selected');
    assert.equal(target.searchParams.get('length'), String(chunkBytes));
    assert.equal(target.searchParams.get('offset'), '0'); assert.equal(target.searchParams.get('revision'), revision);
    return Response.json({ assetId: 'video_selected', revision, offset: 0, length: bytes.length, data: bytes.toString('base64') });
  } });
  const handler = createMcpHandler(() => {
    const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: 'gateway' });
    servers.push(server); return server;
  }, { legacy: 'reject', responseMode: 'json' });
  const client = new Client({ name: 'full-media-transport', version: '1' }, { versionNegotiation: { mode: { pin: '2026-07-28' } } });
  t.after(async () => { await client.close(); await handler.close(); await Promise.allSettled(servers.map(server => server.close())); await http.close(); });
  await client.connect(new StreamableHTTPClientTransport(new URL('http://localhost:54321/mcp'), { fetch: async (url, init) => {
    const response = await handler.fetch(new Request(url, init));
    if (response.headers.get('content-type')?.includes('application/json')) wireSizes.push(Buffer.byteLength(await response.clone().text()));
    return response;
  } }));
  const result = await client.callTool({ name: 'awiw_media_chunk', arguments: { assetId: 'video_selected', revision, offset: 0, length: chunkBytes } });
  assert.notEqual(result.isError, true); assert.equal(nativeCalls.length, 1);
  assert.deepEqual(Buffer.from(result._meta.awiwMediaChunk.data, 'base64'), bytes);
  assert.ok(Buffer.byteLength(JSON.stringify(result)) > 512_000, 'direct presentation helper intentionally avoids the ordinary model-result wrapper');
  assert.ok(wireSizes.some(size => size > 1_000_000)); assert.ok(wireSizes.every(size => size < 4_000_000));
  assert.ok(Buffer.byteLength(visible(result)) < 1000, 'only exact asset identity and block offsets are model-visible');
  assert.doesNotMatch(visible(result), /WVlZWVlZ/);
});

test('opaque per-selection errors preserve other previews and never forward provider text or private paths', async t => {
  const { client } = await connect(t, { http: mediaHttp({ failAsset: 'audio_selected' }) });
  const result = await client.callTool({ name: 'awiw_show_media', arguments: { assetIds: ['audio_selected', 'image_selected'] } });
  assert.equal(result.structuredContent.data.items[0].mediaType, 'unknown');
  assert.match(result.structuredContent.data.items[0].error, /unavailable/);
  assert.ok(result.content.some(row => row.type === 'image'));
  assert.doesNotMatch(JSON.stringify(result), /secret-provider-body|private|credential\.txt/);
  const chunk = await client.callTool({ name: 'awiw_media_chunk', arguments: { assetId: 'audio_selected', revision, offset: 0, length: 7 } });
  assert.equal(chunk.isError, true); assert.equal(chunk.structuredContent.error.status, 403);
  assert.doesNotMatch(JSON.stringify(chunk), /secret-provider-body|private|credential\.txt/);
});

test('malformed native chunk responses cannot become widget bytes', async t => {
  for (const brokenChunk of [
    { assetId: 'other', revision, offset: 0, length: 7, data: avBytes.toString('base64') },
    { assetId: 'video_selected', revision, offset: 1, length: 7, data: avBytes.toString('base64') },
    { assetId: 'video_selected', revision, offset: 0, length: 7, data: 'not base64 !' },
    { assetId: 'video_selected', revision, offset: 0, length: 100, data: avBytes.toString('base64') },
  ]) {
    const { client } = await connect(t, { http: mediaHttp({ brokenChunk }) });
    const result = await client.callTool({ name: 'awiw_media_chunk', arguments: { assetId: 'video_selected', revision, offset: 0, length: 7 } });
    assert.equal(result.isError, true); assert.equal(result._meta, undefined);
  }
});

test('schemas reject paths, URLs, prototype keys, oversized selections and invalid chunk ranges before owner access', async t => {
  const { client, http } = await connect(t);
  for (const assetIds of [[], ['../image'], ['https://example.test'], ['file:///x'], ['__proto__'], Array(7).fill('image_selected')]) {
    await refused(client, 'awiw_show_media', { assetIds });
  }
  await refused(client, 'awiw_show_media', JSON.parse('{"assetIds":["image_selected"],"constructor":{"prototype":{"polluted":true}}}'));
  const exact = { assetId: 'video_selected', revision, offset: 0, length: 7 };
  for (const patch of [{ revision: 'x' }, { revision: 'A'.repeat(64) }, { offset: -1 }, { offset: .5 }, { length: 0 }, { length: chunkBytes + 1 }, { path: 'C:/secret' }, { url: 'https://example.test' }]) {
    await refused(client, 'awiw_media_chunk', { ...exact, ...patch });
  }
  assert.equal(http.calls.length, 0); assert.equal({}.polluted, undefined);
});

test('a transport-normalized prototype key cannot alter exact asset routing or pollute shared objects', async t => {
  const { client, http } = await connect(t);
  // SDK wire validation may discard __proto__ before the registered callback.
  // Both rejecting it and dropping it safely are acceptable; altered routing is not.
  const input = JSON.parse('{"assetIds":["image_selected"],"__proto__":{"polluted":true,"path":"/api/settings"}}');
  let result;
  try { result = await client.callTool({ name: 'awiw_show_media', arguments: input }); } catch { /* rejected by the transport */ }
  if (result && !result.isError) {
    assert.deepEqual(result.structuredContent.data.items.map(item => item.assetId), ['image_selected']);
    assert.ok(http.calls.every(call => /^\/api\/mcp\/assets\/(get|preview)\/image_selected$/.test(call.path)));
  }
  assert.equal({}.polluted, undefined); assert.equal({}.path, undefined);
});

const settle = async () => { for (let i = 0; i < 8; i++) await tick(); };
function widget(t, { html = MEDIA_UI_HTML, data = Buffer.from('audio-and-video-test'), useExtension = false, chunkResponder, manualFileReader = false, holdInitialize = false, initialOpenai, initialHostContext = {}, withSizeObserver = true } = {}) {
  const messages = [], toolCalls = [], created = [], revoked = [], loads = [], readers = [], sizeObservers = [];
  // JSDOM does not lay out pixels. Keep content geometry separate from the
  // host viewport so regressions measuring the document cannot pass as fitting.
  const layout = { contentHeight: 160, contentScrollHeight: 160, viewportHeight: 900 };
  let win;
  const reply = (data, source = win.parent) => win.dispatchEvent(new win.MessageEvent('message', { source, data }));
  const tools = async (name, args) => {
    toolCalls.push({ name, args });
    const bytes = data.subarray(args.offset, args.offset + args.length);
    const result = { content: [{ type: 'text', text: 'bounded metadata' }], structuredContent: { data: { length: bytes.length } }, _meta: { awiwMediaChunk: { ...args, length: bytes.length, data: bytes.toString('base64') } } };
    return chunkResponder ? chunkResponder({ name, args, result, index: toolCalls.length }) : result;
  };
  const dom = new JSDOM(html, { url: 'https://widget.example.test/', runScripts: 'dangerously', beforeParse(window) {
    win = window;
    const getRect = window.Element.prototype.getBoundingClientRect;
    window.Element.prototype.getBoundingClientRect = function () {
      return this.id === 'results' ? { ...getRect.call(this), height: layout.contentHeight } : getRect.call(this);
    };
    const scrollHeight = Object.getOwnPropertyDescriptor(window.Element.prototype, 'scrollHeight');
    Object.defineProperty(window.Element.prototype, 'scrollHeight', { configurable: true, get() {
      if (this.id === 'results') return layout.contentScrollHeight;
      if (this === window.document.documentElement) return Math.max(layout.viewportHeight, layout.contentHeight);
      return scrollHeight.get.call(this);
    } });
    if (withSizeObserver) window.ResizeObserver = class {
      constructor(callback) { this.callback = callback; this.targets = []; this.disconnected = false; sizeObservers.push(this); }
      observe(target) { this.targets.push(target); }
      disconnect() { this.disconnected = true; }
    };
    window.Blob = Blob;
    window.URL.createObjectURL = blob => { const url = `blob:https://widget.example.test/${created.length}`; created.push({ blob, url }); return url; };
    window.URL.revokeObjectURL = url => revoked.push(url);
    window.HTMLMediaElement.prototype.load = function () { loads.push(this.tagName); };
    window.FileReader = class {
      result = null;
      readAsDataURL(blob) {
        this.blob = blob; readers.push(this);
        if (!manualFileReader) queueMicrotask(() => this.finish());
      }
      async finish() {
        this.result = `data:${this.blob.type};base64,${Buffer.from(await this.blob.arrayBuffer()).toString('base64')}`;
        this.onload?.();
      }
    };
    if (useExtension || initialOpenai) window.openai = { ...(useExtension ? { callTool: tools } : {}), ...initialOpenai };
    window.postMessage = message => {
      messages.push(message);
      queueMicrotask(async () => {
        if (message.method === 'ui/initialize' && !holdInitialize) reply({ jsonrpc: '2.0', id: message.id, result: { protocolVersion: '2026-01-26', hostCapabilities: {}, hostContext: initialHostContext } });
        if (message.method === 'tools/call') reply({ jsonrpc: '2.0', id: message.id, result: await tools(message.params.name, message.params.arguments) });
      });
    };
  } });
  t.after(() => { win.dispatchEvent(new win.Event('pagehide')); dom.window.close(); });
  return { dom, win, messages, toolCalls, created, revoked, loads, readers, reply, data, layout, sizeObservers,
    resizeContent(height) { layout.contentHeight = height; layout.contentScrollHeight = Math.round(height); for (const observer of sizeObservers) observer.callback(); },
    render(result, source) { reply({ jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: result }, source); } };
}

test('standalone HTML initializes the standard bridge and renders image/audio/video without HTML injection or autoplay', async t => {
  const f = widget(t); await settle();
  assert.deepEqual(JSON.parse(JSON.stringify(f.messages.find(row => row.method === 'ui/initialize').params)), {
    appInfo: { name: 'AWIW Media', version: '1.0.0' }, appCapabilities: { availableDisplayModes: ['inline'] }, protocolVersion: '2026-01-26'
  });
  assert.ok(f.messages.some(row => row.method === 'ui/notifications/initialized'));
  const items = [{ assetId: 'image_selected', title: '<img src=x onerror=alert(1)>', mediaType: 'image' },
    { assetId: 'audio_selected', title: 'Music', mediaType: 'audio', bytes: f.data.length, mimeType: 'audio/mpeg', revision, chunkBytes },
    { assetId: 'video_selected', title: 'Video', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes }];
  f.render({ structuredContent: { data: { items } }, _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } });
  const doc = f.win.document;
  assert.equal(doc.querySelectorAll('section.card').length, 3); assert.equal(doc.querySelectorAll('img').length, 1);
  assert.equal(doc.querySelector('h2').textContent, items[0].title);
  assert.equal(doc.querySelector('img').src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  for (const media of doc.querySelectorAll('audio,video')) { assert.equal(media.controls, true); assert.equal(media.autoplay, false); assert.equal(media.hidden, true); assert.equal(media.hasAttribute('src'), false); }
  assert.equal(f.toolCalls.length, 0, 'no original AV bytes before explicit user load');
  f.render({ structuredContent: { data: { items: [] } } }, {});
  assert.equal(doc.querySelectorAll('section.card').length, 3, 'non-parent events cannot replace selected results');
});

test('host ping returns the exact request ID while foreign-frame pings are ignored', async t => {
  const f = widget(t); await settle();
  const root = f.win.document.getElementById('results'), before = f.messages.length;
  f.reply({ jsonrpc: '2.0', id: 'foreign-ping', method: 'ping' }, {});
  assert.equal(f.messages.length, before); assert.equal(root.dataset.hostPing, undefined);
  for (const id of ['host-healthcheck', 0]) {
    f.reply({ jsonrpc: '2.0', id, method: 'ping' });
    const response = f.messages.at(-1);
    assert.equal(response.jsonrpc, '2.0'); assert.equal(response.id, id);
    assert.deepEqual(Object.keys(response.result), []); assert.equal(response.error, undefined);
  }
  assert.equal(root.dataset.hostPing, 'received'); assert.equal(f.toolCalls.length, 0);
  const handled = f.messages.length;
  f.reply({ jsonrpc: '2.0', method: 'ping' }); assert.equal(f.messages.length, handled, 'an ID-less notification does not create a response');
});

test('cached results render immediately but size notifications wait for the completed initialization handshake', async t => {
  const initialOpenai = { toolOutput: { data: { items: [{ assetId: 'image_selected', title: 'Cached image', mediaType: 'image' }] } },
    toolResponseMetadata: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } };
  const f = widget(t, { holdInitialize: true, initialOpenai });
  assert.equal(f.win.document.querySelector('img')?.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.deepEqual(f.messages.map(message => message.method), ['ui/initialize']);
  await settle(); assert.equal(f.messages.some(message => message.method === 'ui/notifications/size-changed'), false);
  f.reply({ jsonrpc: '2.0', id: f.messages[0].id, result: { protocolVersion: '2026-01-26', hostCapabilities: {}, hostContext: {} } });
  await settle();
  assert.deepEqual(f.messages.map(message => message.method), ['ui/initialize', 'ui/notifications/initialized', 'ui/notifications/size-changed']);
});

test('media sizing fits the content rather than preserving a tall host viewport, and can grow and shrink', async t => {
  const f = widget(t, { holdInitialize: true });
  const heights = () => f.messages.filter(row => row.method === 'ui/notifications/size-changed').map(row => row.params.height);
  f.resizeContent(147.25);
  assert.deepEqual(heights(), [], 'no size messages before the initialization acknowledgement');
  f.reply({ jsonrpc: '2.0', id: f.messages[0].id, result: { protocolVersion: '2026-01-26', hostCapabilities: {}, hostContext: {} } });
  await settle();
  assert.deepEqual(heights(), [148], 'a single compact card does not keep the 900px frame');
  assert.deepEqual(f.sizeObservers[0].targets, [f.win.document.getElementById('results')]);
  f.resizeContent(147.25);
  f.layout.viewportHeight = 1800;
  f.win.dispatchEvent(new f.win.Event('resize'));
  assert.deepEqual(heights(), [148], 'host height changes do not start a feedback loop');
  f.resizeContent(812.4);
  f.resizeContent(159.1);
  assert.deepEqual(heights(), [148, 813, 160], 'mixed content expands and a smaller selection shrinks again');
  assert.equal(f.toolCalls.length, 0, 'layout changes do not fetch media or modify assets');
});

test('an explicit maximum host height makes the results root the only inner scroll area and reports only the bounded height', async t => {
  const f = widget(t, { initialHostContext: { containerDimensions: { width: 672, maxHeight: 1000 } } }); await settle();
  const doc = f.win.document, root = doc.getElementById('results');
  assert.equal(root.dataset.uiVersion, '15');
  assert.equal(root.dataset.heightMode, 'maximum'); assert.equal(root.dataset.heightLimit, '1000');
  assert.equal(root.style.maxHeight, '1000px'); assert.equal(root.style.height, '');
  assert.equal(f.win.getComputedStyle(root).overflowY, 'auto');
  for (const node of [doc.documentElement, doc.body]) assert.equal(f.win.getComputedStyle(node).overflow, 'hidden');
  assert.equal(root.tabIndex, 0); root.focus(); assert.equal(doc.activeElement, root, 'all results remain in a keyboard-accessible scroll region');
  f.resizeContent(1961);
  f.render({ structuredContent: { data: { items: [
    { assetId: 'image_selected', mediaType: 'image' },
    { assetId: 'audio_selected', mediaType: 'audio', bytes: f.data.length, mimeType: 'audio/mpeg', revision, chunkBytes },
    { assetId: 'video_selected', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes },
  ] } }, _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } });
  assert.equal(root.querySelectorAll('.card').length, 3, 'the cap does not drop image, music or the final video');
  assert.equal(root.scrollHeight, 1961, 'the complete content stays inside the scrollable root');
  const heights = () => f.messages.filter(row => row.method === 'ui/notifications/size-changed').map(row => row.params.height);
  assert.deepEqual(heights(), [160, 1000], 'content overflow does not request an oversized outer frame');
  f.resizeContent(4000); f.layout.viewportHeight = 5000; f.win.dispatchEvent(new f.win.Event('resize'));
  assert.deepEqual(heights(), [160, 1000], 'scroll extent and assigned viewport changes cannot create a sizing feedback loop');
  assert.equal(f.toolCalls.length, 0);
});

test('maximum-height hosts still shrink to short content, while fixed-height hosts keep their explicit size', async t => {
  const f = widget(t, { initialHostContext: { containerDimensions: { maxHeight: 600 } } }); await settle();
  const root = f.win.document.getElementById('results'), heights = () => f.messages.filter(row => row.method === 'ui/notifications/size-changed').map(row => row.params.height);
  assert.deepEqual(heights(), [160], 'a maximum is not a minimum or fixed frame size');
  f.resizeContent(2000); f.resizeContent(210);
  assert.deepEqual(heights(), [160, 600, 210]);
  f.reply({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { containerDimensions: { width: 700, height: 400 } } });
  assert.equal(root.dataset.heightMode, 'fixed'); assert.equal(root.style.height, '400px'); assert.equal(root.style.maxHeight, '400px');
  assert.deepEqual(heights(), [160, 600, 210, 400]);
  f.resizeContent(120); f.resizeContent(1900);
  assert.equal(heights().at(-1), 400); assert.equal(heights().length, 4, 'fixed hosts never request more space or shrink the host');
});

test('partial host-context updates preserve a cap and explicit unbounded dimensions restore natural sizing without resetting media', async t => {
  const f = widget(t, { initialHostContext: { containerDimensions: { maxHeight: 700 } } }); await settle();
  const doc = f.win.document, root = doc.getElementById('results');
  f.render({ structuredContent: { data: { items: [{ assetId: 'video_selected', title: 'Keep playing', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes }] } } });
  doc.querySelector('button').click(); await settle();
  const video = doc.querySelector('video'), source = video.src; video.currentTime = 4.2;
  Object.defineProperty(video, 'paused', { configurable: true, value: false });
  f.resizeContent(1961);
  const context = params => f.reply({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params });
  context({ theme: 'dark' }); context({ locale: 'ko-KR' });
  assert.equal(root.dataset.heightMode, 'maximum'); assert.equal(root.style.maxHeight, '700px');
  context({ containerDimensions: { maxHeight: 1000, width: 700 } });
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 1000);
  context({ containerDimensions: {} });
  assert.equal(root.dataset.heightMode, 'unbounded'); assert.equal(root.dataset.heightLimit, undefined);
  assert.equal(root.style.maxHeight, ''); assert.equal(root.style.height, ''); assert.equal(root.hasAttribute('tabindex'), false);
  assert.equal(doc.documentElement.classList.contains('bounded-container'), false);
  assert.equal(f.win.getComputedStyle(root).overflowY, 'visible');
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 1961);
  assert.equal(doc.querySelector('video'), video); assert.equal(video.src, source); assert.equal(video.currentTime, 4.2); assert.equal(video.paused, false);
  assert.deepEqual(f.loads, ['VIDEO']); assert.equal(f.toolCalls.length, 1); assert.deepEqual(f.revoked, []);
  const before = f.messages.length; f.win.dispatchEvent(new f.win.Event('pagehide'));
  context({ containerDimensions: { maxHeight: 500 } }); f.resizeContent(2400);
  assert.equal(f.messages.length, before, 'teardown stops further size reports even if a late host-context message arrives');
});

test('foreign-frame context and invalid dimension values cannot impose a scroll cap', async t => {
  const f = widget(t); await settle(); const doc = f.win.document, root = doc.getElementById('results');
  f.reply({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { containerDimensions: { maxHeight: 50 } } }, {});
  assert.equal(root.dataset.heightMode, 'unbounded');
  for (const dimensions of [{ maxHeight: '1000' }, { maxHeight: -1 }, { height: Number.NaN }, { maxHeight: Infinity }]) {
    f.reply({ jsonrpc: '2.0', method: 'ui/notifications/host-context-changed', params: { containerDimensions: dimensions } });
    assert.equal(root.dataset.heightMode, 'unbounded'); assert.equal(root.style.maxHeight, '');
  }
  f.resizeContent(1961);
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 1961);
  assert.equal(doc.documentElement.classList.contains('bounded-container'), false);
  assert.equal(f.toolCalls.length, 0);
});

test('wrapped text, image completion and video metadata report changed content height without a ResizeObserver', async t => {
  const f = widget(t, { withSizeObserver: false }); await settle();
  const heights = () => f.messages.filter(row => row.method === 'ui/notifications/size-changed').map(row => row.params.height);
  f.layout.contentHeight = 202; f.layout.contentScrollHeight = 202;
  f.win.dispatchEvent(new f.win.Event('resize'));
  const items = [{ assetId: 'image_selected', title: 'Image', mediaType: 'image' },
    { assetId: 'video_selected', title: 'Video', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes }];
  f.render({ structuredContent: { data: { items } }, _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } });
  f.layout.contentHeight = 510; f.layout.contentScrollHeight = 510;
  f.win.document.querySelector('img').dispatchEvent(new f.win.Event('load'));
  f.layout.contentHeight = 745; f.layout.contentScrollHeight = 745;
  f.win.document.querySelector('video').dispatchEvent(new f.win.Event('loadedmetadata'));
  assert.deepEqual(heights(), [160, 202, 510, 745]);
  assert.equal(f.toolCalls.length, 0);
});

test('overflowing content is not clipped and queued size callbacks stop when the preview is torn down', async t => {
  const f = widget(t); await settle();
  f.layout.contentHeight = 200; f.layout.contentScrollHeight = 245;
  f.win.dispatchEvent(new f.win.Event('resize'));
  assert.equal(f.messages.at(-1).params.height, 245);
  const before = f.messages.length;
  f.win.dispatchEvent(new f.win.Event('pagehide'));
  assert.equal(f.sizeObservers[0].disconnected, true);
  f.resizeContent(1000);
  f.win.dispatchEvent(new f.win.Event('resize'));
  assert.equal(f.messages.length, before, 'closed frames never send late sizes to the host');
});

for (const useExtension of [false, true]) test(`AV load reads exact blocks over ${useExtension ? 'host compatibility' : 'standard MCP'} bridge and releases object URLs on replacement`, async t => {
  const data = Buffer.alloc(chunkBytes * 3 + 5); for (let i = 0; i < data.length; i++) data[i] = i % 251;
  const f = widget(t, { data, useExtension }); await settle();
  const item = { assetId: 'video_selected', title: 'Selected video', mediaType: 'video', bytes: data.length, mimeType: 'video/mp4', revision, chunkBytes };
  f.render({ structuredContent: { data: { items: [item] } } });
  f.win.document.querySelector('button').click(); await settle();
  assert.equal(f.toolCalls.length, 4); assert.ok(f.toolCalls.every(call => call.name === 'awiw_media_chunk' && call.args.assetId === item.assetId && call.args.revision === revision));
  assert.deepEqual(f.toolCalls.map(call => call.args.offset).sort((a, b) => a - b), [0, chunkBytes, chunkBytes * 2, chunkBytes * 3]);
  assert.equal(f.created.length, 1); assert.equal(f.created[0].blob.type, 'video/mp4');
  assert.deepEqual(Buffer.from(await f.created[0].blob.arrayBuffer()), data, 'parallel blocks assemble in exact byte order');
  assert.equal(f.win.document.querySelector('video').src, f.created[0].url); assert.deepEqual(f.loads, ['VIDEO']);
  assert.equal(f.win.document.querySelector('button').hidden, true); assert.equal(f.win.document.querySelector('progress').hidden, true);
  f.render({ structuredContent: { data: { items: [{ assetId: 'failed', mediaType: 'unknown', error: '<b>unavailable</b>' }] } } });
  assert.deepEqual(f.revoked, [f.created[0].url]); assert.equal(f.win.document.querySelector('b'), null);
  assert.match(f.win.document.body.textContent, /<b>unavailable<\/b>/);
});

for (const mediaType of ['audio', 'video']) test(`${mediaType} blob playback failure retries the same original bytes as a data URL once without refetching`, async t => {
  const f = widget(t); await settle();
  const mimeType = mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4';
  const item = { assetId: `${mediaType}_selected`, title: 'Fallback source', mediaType, bytes: f.data.length, mimeType, revision, chunkBytes };
  f.render({ structuredContent: { data: { items: [item] } } });
  const media = f.win.document.querySelector(mediaType);
  assert.equal(media.hidden, true);
  f.win.document.querySelector('button').click(); await settle();
  assert.equal(media.hidden, false); assert.equal(f.created.length, 1); assert.equal(f.readers.length, 0);
  assert.equal(f.toolCalls.length, 1); assert.equal(media.src, f.created[0].url);
  media.dispatchEvent(new f.win.Event('error')); await settle();
  assert.equal(f.readers.length, 1); assert.equal(f.readers[0].blob, f.created[0].blob, 'fallback uses the already verified Blob object');
  assert.equal(media.src, `data:${mimeType};base64,${f.data.toString('base64')}`);
  assert.deepEqual(f.loads, [mediaType.toUpperCase(), mediaType.toUpperCase()]);
  assert.equal(f.toolCalls.length, 1, 'format fallback must not download or regenerate again');
  media.dispatchEvent(new f.win.Event('error')); await settle();
  assert.equal(f.readers.length, 1, 'a second native decoder error cannot loop the fallback');
  assert.equal(f.loads.length, 2); assert.match(f.win.document.querySelector('.status').textContent, /원본 형식을 재생하지 못/);
});

test('data URL fallback finishing after resource teardown cannot replace the media source or restart playback', async t => {
  const f = widget(t, { manualFileReader: true }); await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'video_selected', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes }] } } });
  f.win.document.querySelector('button').click(); await settle();
  const media = f.win.document.querySelector('video'), originalSource = media.src;
  media.dispatchEvent(new f.win.Event('error')); await settle();
  assert.equal(f.readers.length, 1); assert.equal(media.src, originalSource);
  f.reply({ jsonrpc: '2.0', id: 'fallback-teardown', method: 'ui/resource-teardown', params: {} }); await settle();
  await f.readers[0].finish(); await settle();
  assert.equal(media.src, originalSource); assert.deepEqual(f.loads, ['VIDEO']);
  assert.deepEqual(f.revoked, [originalSource]); assert.equal(f.toolCalls.length, 1);
  assert.ok(f.messages.some(message => message.id === 'fallback-teardown' && message.result));
});

test('a failed block stops all remaining workers before enabling retry and a retry starts a fresh complete transfer', async t => {
  const waiting = [], data = Buffer.alloc(chunkBytes * 6 + 5, 73);
  const f = widget(t, { data, chunkResponder({ index, result }) {
    if (index <= 3) return new Promise(resolve => waiting.push({ resolve, result }));
    return result;
  } });
  await settle();
  const item = { assetId: 'video_selected', title: 'Worker failure', mediaType: 'video', bytes: data.length, mimeType: 'video/mp4', revision, chunkBytes };
  f.render({ structuredContent: { data: { items: [item] } } });
  const button = f.win.document.querySelector('button'); button.click(); await settle();
  assert.equal(waiting.length, 3); assert.equal(f.toolCalls.length, 3);
  waiting[0].resolve({ ...waiting[0].result, _meta: { awiwMediaChunk: { ...waiting[0].result._meta.awiwMediaChunk, revision: 'b'.repeat(64) } } });
  await settle();
  assert.equal(button.disabled, true, 'retry remains unavailable while already-started workers are draining');
  for (const block of waiting.slice(1)) block.resolve(block.result);
  await settle();
  assert.equal(f.toolCalls.length, 3, 'successful late responses must not schedule more blocks after failure');
  assert.equal(f.created.length, 0); assert.equal(button.disabled, false); assert.match(button.textContent, /다시/);
  assert.match(f.win.document.querySelector('.status').textContent, /바뀌었어요/);
  button.click(); await settle();
  assert.equal(f.toolCalls.length, 10, 'retry fetches each of seven blocks once');
  assert.equal(f.created.length, 1); assert.deepEqual(Buffer.from(await f.created[0].blob.arrayBuffer()), data);
});

test('two AV cards load one file at a time and restore other load buttons after success', async t => {
  const waiting = [], f = widget(t, { data: Buffer.alloc(chunkBytes * 2 + 5, 19), chunkResponder({ args, result }) {
    if (args.assetId === 'audio_selected') return new Promise(resolve => waiting.push({ resolve, result }));
    return result;
  } });
  await settle();
  const items = ['audio', 'video'].map(mediaType => ({ assetId: `${mediaType}_selected`, title: mediaType, mediaType, bytes: f.data.length,
    mimeType: mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4', revision, chunkBytes }));
  f.render({ structuredContent: { data: { items } } });
  const [audioButton, videoButton] = f.win.document.querySelectorAll('button');
  assert.equal(audioButton.disabled, false); assert.equal(videoButton.disabled, false);
  audioButton.click(); await settle();
  assert.equal(audioButton.disabled, true); assert.equal(videoButton.disabled, true); assert.equal(waiting.length, 3);
  videoButton.click(); await settle();
  assert.ok(f.toolCalls.every(call => call.args.assetId === 'audio_selected'), 'a second user click cannot overlap the current file transfer');
  for (const block of waiting) block.resolve(block.result);
  await settle();
  assert.equal(audioButton.hidden, true); assert.equal(videoButton.disabled, false); assert.equal(f.created.length, 1);
  videoButton.click(); await settle();
  assert.equal(videoButton.hidden, true); assert.equal(f.created.length, 2);
  assert.equal(f.toolCalls.filter(call => call.args.assetId === 'video_selected').length, 3);
  assert.deepEqual(f.loads, ['AUDIO', 'VIDEO']);
});

test('a failed file transfer also unlocks a different AV card after all pending workers settle', async t => {
  const waiting = [], f = widget(t, { data: Buffer.alloc(chunkBytes * 2 + 5), chunkResponder({ args, result }) {
    if (args.assetId === 'audio_selected') return new Promise(resolve => waiting.push({ resolve, result }));
    return result;
  } });
  await settle();
  const items = ['audio', 'video'].map(mediaType => ({ assetId: `${mediaType}_selected`, mediaType, bytes: f.data.length,
    mimeType: mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4', revision, chunkBytes }));
  f.render({ structuredContent: { data: { items } } });
  const [audioButton, videoButton] = f.win.document.querySelectorAll('button');
  audioButton.click(); await settle();
  waiting[0].resolve({ isError: true, structuredContent: { error: { message: 'Selected file changed' } } }); await settle();
  assert.equal(videoButton.disabled, true, 'other file waits until all already-started workers stop');
  for (const block of waiting.slice(1)) block.resolve(block.result);
  await settle();
  assert.equal(audioButton.disabled, false); assert.equal(videoButton.disabled, false); assert.equal(f.created.length, 0);
  videoButton.click(); await settle();
  assert.equal(f.created.length, 1); assert.deepEqual(f.loads, ['VIDEO']);
});

test('standard resource teardown acknowledges the host and revokes loaded media URLs', async t => {
  const f = widget(t); await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'audio_selected', mediaType: 'audio', bytes: f.data.length, mimeType: 'audio/mpeg', revision, chunkBytes }] } } });
  f.win.document.querySelector('button').click(); await settle(); assert.equal(f.created.length, 1);
  f.reply({ jsonrpc: '2.0', id: 'host-teardown', method: 'ui/resource-teardown', params: { reason: 'widget closed' } });
  await settle();
  assert.deepEqual(f.revoked, [f.created[0].url]);
  assert.ok(f.messages.some(message => message.id === 'host-teardown' && message.result && Object.keys(message.result).length === 0));
});

test('resource teardown interrupts pending standard bridge reads and does not schedule further chunks', async t => {
  const waiting = [], f = widget(t, { data: Buffer.alloc(chunkBytes * 7), chunkResponder({ result }) {
    return new Promise(resolve => waiting.push({ resolve, result }));
  } });
  await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'video_selected', mediaType: 'video', bytes: f.data.length, mimeType: 'video/mp4', revision, chunkBytes }] } } });
  f.win.document.querySelector('button').click(); await settle(); assert.equal(waiting.length, 3);
  f.reply({ jsonrpc: '2.0', id: 'pending-teardown', method: 'ui/resource-teardown', params: {} }); await settle();
  for (const block of waiting) block.resolve(block.result);
  await settle();
  assert.equal(f.toolCalls.length, 3); assert.equal(f.created.length, 0);
  assert.ok(f.messages.some(message => message.id === 'pending-teardown' && message.result));
});

for (const metadataKey of ['mcp_tool_result', 'call_tool_result']) test(`ChatGPT globals ${metadataKey} wrapper retains hidden image bytes`, async t => {
  const f = widget(t); await settle();
  const full = { structuredContent: { data: { items: [{ assetId: 'image_selected', title: 'Wrapped result', mediaType: 'image' }] } },
    _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } };
  f.win.openai = { toolOutput: full.structuredContent, toolResponseMetadata: { status: 'success', [metadataKey]: full } };
  f.win.dispatchEvent(new f.win.Event('openai:set_globals'));
  assert.equal(f.win.document.querySelector('img')?.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(f.win.document.querySelectorAll('section.card').length, 1);
});

function globalsEvent(f, globals) {
  f.win.dispatchEvent(new f.win.CustomEvent('openai:set_globals', { detail: { globals } }));
}

test('ChatGPT event globals render before window.openai properties exist and expose only bounded lifecycle stages', async t => {
  const f = widget(t, { holdInitialize: true }), root = f.win.document.getElementById('results');
  assert.equal(root.dataset.scriptStage, 'running');
  assert.equal(root.dataset.initializeStage, 'sent');
  assert.equal(root.dataset.resultStage, undefined, 'boot alone does not claim a result was received');
  assert.equal(f.win.openai, undefined);
  const toolOutput = { data: { items: [{ assetId: 'image_selected', title: 'First event result', mediaType: 'image' }] } };
  const toolResponseMetadata = { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } };
  globalsEvent(f, { toolOutput, toolResponseMetadata });
  assert.equal(f.win.openai, undefined, 'rendering consumes the actual event snapshot without waiting for a window-global mutation');
  assert.equal(f.win.document.querySelector('img')?.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(root.dataset.resultStage, 'rendered'); assert.equal(root.dataset.resultSource, 'openai');
  assert.equal(root.dataset.renderedItems, '1');
  f.reply({ jsonrpc: '2.0', id: f.messages.find(message => message.method === 'ui/initialize').id,
    result: { protocolVersion: '2026-01-26', hostCapabilities: {}, hostContext: {} } }); await settle();
  assert.equal(root.dataset.initializeStage, 'acknowledged');
  assert.doesNotMatch(JSON.stringify(root.dataset), /image_selected|First event result|base64|https?:/);
});

for (const metadataKey of ['mcp_tool_result', 'call_tool_result']) test(`separate output and ${metadataKey} event metadata hydrate the same image card`, async t => {
  const f = widget(t); await settle();
  const output = { data: { items: [{ assetId: 'image_selected', title: 'Delayed pixels', mediaType: 'image' }] } };
  globalsEvent(f, { toolOutput: output });
  const card = f.win.document.querySelector('section.card');
  assert.equal(f.win.document.querySelector('img'), null);
  const full = { structuredContent: output, _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } };
  globalsEvent(f, { toolResponseMetadata: { status: 'success', [metadataKey]: full } });
  assert.equal(f.win.document.querySelector('section.card'), card, 'late hidden metadata patches the existing card');
  assert.equal(f.win.document.querySelector('img')?.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(f.toolCalls.length, 0);
});

test('hidden metadata arriving before a separate output event is retained for the first render', async t => {
  const f = widget(t); await settle();
  const meta = { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } };
  globalsEvent(f, { toolResponseMetadata: meta });
  assert.equal(f.win.document.querySelector('section.card'), null);
  globalsEvent(f, { toolOutput: { data: { items: [{ assetId: 'image_selected', title: 'Metadata first', mediaType: 'image' }] } } });
  assert.equal(f.win.document.querySelector('img')?.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(f.toolCalls.length, 0);
});

test('ChatGPT partial globals ignore undefined values but retain explicit null instead of reviving stale window properties', async t => {
  const f = widget(t); await settle();
  const first = { data: { items: [{ assetId: 'image_first', title: 'First', mediaType: 'image' }] } };
  const second = { data: { items: [{ assetId: 'image_second', title: 'Second', mediaType: 'image' }] } };
  const third = { data: { items: [{ assetId: 'image_third', title: 'Third', mediaType: 'image' }] } };
  const meta = { awiwMedia: { images: Object.fromEntries(['image_first','image_second','image_third'].map(id => [id, { mimeType: 'image/webp', data: imageBytes.toString('base64') }])) } };
  globalsEvent(f, { toolOutput: first, toolResponseMetadata: meta });
  globalsEvent(f, { toolOutput: second, toolResponseMetadata: undefined });
  assert.equal(f.win.document.querySelector('h2').textContent, 'Second');
  assert.ok(f.win.document.querySelector('img'), 'an undefined partial field does not clear previously delivered metadata');
  f.win.openai = { toolOutput: second, toolResponseMetadata: meta };
  globalsEvent(f, { toolOutput: third, toolResponseMetadata: null });
  assert.equal(f.win.document.querySelector('h2').textContent, 'Third');
  assert.equal(f.win.document.querySelector('img'), null, 'null metadata is not replaced by stale window metadata');
  globalsEvent(f, { toolOutput: null });
  globalsEvent(f, { toolOutput: undefined, toolResponseMetadata: { mcp_tool_result: { structuredContent: first, _meta: meta } } });
  assert.equal(f.win.document.querySelector('h2').textContent, 'Third', 'explicit null output stays cleared across an unrelated metadata update');
});

test('metadata-only canonical globals render without a separate toolOutput property', async t => {
  const f = widget(t); await settle();
  const full = { structuredContent: { data: { items: [{ assetId: 'image_selected', title: 'Canonical only', mediaType: 'image' }] } },
    _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } };
  globalsEvent(f, { toolResponseMetadata: { status: 'success', mcp_tool_result: full } });
  assert.equal(f.win.document.querySelector('h2').textContent, 'Canonical only'); assert.ok(f.win.document.querySelector('img'));
});

test('late image metadata and duplicate results preserve an in-flight AV transfer', async t => {
  const waiting = [], f = widget(t, { chunkResponder({ result }) { return new Promise(resolve => waiting.push({ result, resolve })); } });
  await settle();
  const items = [{ assetId: 'image_selected', mediaType: 'image' },
    { assetId: 'audio_selected', mediaType: 'audio', bytes: f.data.length, mimeType: 'audio/mpeg', revision, chunkBytes }];
  const output = { data: { items } }, meta = { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } };
  f.render({ structuredContent: output });
  const audio = f.win.document.querySelector('audio'), button = f.win.document.querySelector('button');
  button.click(); await settle(); assert.equal(waiting.length, 1); assert.equal(button.disabled, true);
  globalsEvent(f, { toolOutput: output, toolResponseMetadata: meta }); f.render({ structuredContent: output, _meta: meta });
  assert.equal(f.win.document.querySelector('audio'), audio); assert.equal(f.win.document.querySelector('button'), button);
  assert.equal(button.disabled, true, 'late image pixels do not reset the transfer lock');
  assert.ok(f.win.document.querySelector('img')); assert.equal(f.toolCalls.length, 1); assert.deepEqual(f.revoked, []);
  waiting[0].resolve(waiting[0].result); await settle();
  assert.equal(audio.hidden, false); assert.equal(button.hidden, true); assert.equal(f.created.length, 1);
  assert.deepEqual(f.loads, ['AUDIO']); assert.equal(f.toolCalls.length, 1, 'the original in-flight transfer completes once');
});

test('late image metadata and duplicate globals preserve both loaded playing AV nodes and positions', async t => {
  const f = widget(t); await settle();
  const items = [{ assetId: 'image_selected', mediaType: 'image' },
    ...['audio','video'].map(mediaType => ({ assetId: mediaType + '_selected', mediaType, bytes: f.data.length,
      mimeType: mediaType === 'audio' ? 'audio/mpeg' : 'video/mp4', revision, chunkBytes }))];
  const output = { data: { items } }, meta = { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } };
  f.render({ structuredContent: output });
  for (const button of f.win.document.querySelectorAll('button')) { button.click(); await settle(); }
  const nodes = [...f.win.document.querySelectorAll('audio,video')], sources = nodes.map(node => node.src);
  nodes.forEach((node, index) => { Object.defineProperty(node, 'paused', { configurable: true, value: false }); node.currentTime = 12 + index; });
  globalsEvent(f, { toolOutput: output }); globalsEvent(f, { toolResponseMetadata: meta });
  f.render({ structuredContent: output, _meta: meta }); globalsEvent(f, { toolOutput: output, toolResponseMetadata: meta });
  assert.ok(f.win.document.querySelector('img'));
  const after = [...f.win.document.querySelectorAll('audio,video')];
  after.forEach((node, index) => { assert.equal(node, nodes[index]); assert.equal(node.src, sources[index]); assert.equal(node.currentTime, 12 + index); assert.equal(node.paused, false); });
  assert.deepEqual(f.loads, ['AUDIO','VIDEO']); assert.equal(f.created.length, 2); assert.deepEqual(f.revoked, []);
  assert.equal(f.toolCalls.length, 2, 'duplicate result delivery does not download or restart either AV file');
});

test('a stale compatibility result cannot replace an authoritative standard MCP result', async t => {
  const f = widget(t); await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'image_selected', title: 'Standard current', mediaType: 'image' }] } } });
  globalsEvent(f, { toolOutput: { data: { items: [{ assetId: 'old_image', title: 'Compatibility stale', mediaType: 'image' }] } } });
  assert.equal(f.win.document.querySelector('h2').textContent, 'Standard current');
  assert.equal(f.win.document.getElementById('results').dataset.resultSource, 'standard');
});

test('a rejected initialization preserves already-rendered content after an ignored compatibility event changes diagnostics', async t => {
  const f = widget(t, { holdInitialize: true }), root = f.win.document.getElementById('results');
  const result = { structuredContent: { data: { items: [{ assetId: 'image_selected', title: 'Keep valid result', mediaType: 'image' }] } },
    _meta: { awiwMedia: { images: { image_selected: { mimeType: 'image/webp', data: imageBytes.toString('base64') } } } } };
  f.render(result);
  const card = root.querySelector('section.card'), image = root.querySelector('img');
  assert.equal(root.dataset.resultStage, 'rendered');
  globalsEvent(f, { toolOutput: null });
  assert.equal(root.dataset.resultStage, 'received', 'the latest diagnostic can describe an ignored result');
  f.reply({ jsonrpc: '2.0', id: f.messages.find(message => message.method === 'ui/initialize').id,
    error: { code: -32000, message: 'Host initialization rejected' } }); await settle();
  assert.equal(root.dataset.initializeStage, 'failed');
  assert.equal(root.querySelector('section.card'), card); assert.equal(root.querySelector('img'), image);
  assert.equal(image.src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(root.querySelector('h2').textContent, 'Keep valid result');
});

test('image comparison cards keep recorded models and settings attached to the matching native image blocks', async t => {
  const f = widget(t); await settle();
  const firstImage = Buffer.from('first-image').toString('base64'), secondImage = Buffer.from('second-image').toString('base64');
  const items = [
    { assetId: 'first', label: 'A', title: 'First output', mediaType: 'image', imageIndex: 0, generation: {
      kind: 'image', evidence: 'recorded-authoring-settings', recipeId: 'krea2', modelName: 'models\\diffusion_models\\krea2.safetensors',
      width: 1024, height: 768, seed: 0, steps: 28, cfg: 3.5, sampler: 'euler', scheduler: 'simple',
      clipName1: 'encoder.safetensors', vaeName: 'vae.safetensors', prompt: 'A glass garden\nAfter rain', negativePrompt: 'blur',
    } },
    { assetId: 'second', label: 'B', title: 'Second output', mediaType: 'image', imageIndex: 1, generation: {
      kind: 'image', evidence: 'retained-composer-save-receipt', recipeId: 'flux3', modelName: 'diffusion_models/flux3.safetensors',
      width: 1024, height: 768, steps: 4, seed: 123, cfg: 0, prompt: 'A glass garden\nAfter rain',
    } },
  ];
  f.render({ structuredContent: { data: { items } }, content: [
    { type: 'text', text: 'A = first, B = second' },
    { type: 'image', mimeType: 'image/webp', data: firstImage },
    { type: 'text', text: 'Second image follows' },
    { type: 'image', mimeType: 'image/webp', data: secondImage },
  ] });
  const doc = f.win.document, cards = [...doc.querySelectorAll('section.card')];
  assert.equal(doc.getElementById('results').classList.contains('comparison'), true);
  assert.deepEqual(cards.map(card => card.querySelector('.model').textContent), ['krea2.safetensors', 'flux3.safetensors']);
  assert.deepEqual(cards.map(card => card.querySelector('h2').textContent), ['A · First output', 'B · Second output']);
  assert.deepEqual(cards.map(card => card.querySelector('img').src), [firstImage, secondImage].map(data => 'data:image/webp;base64,' + data));
  assert.match(cards[0].querySelector('.settings-brief').textContent, /1024 × 768.*28 steps.*CFG 3\.5.*Seed 0/);
  assert.match(cards[1].querySelector('.settings-brief').textContent, /4 steps.*CFG 0.*Seed 123/);
  assert.equal(cards[0].querySelector('details').open, false, 'full prompt and components stay collapsed initially');
  assert.equal(cards[0].querySelector('.prompt-text').textContent, items[0].generation.prompt);
  assert.match(cards[0].querySelector('dl').textContent, /models\\diffusion_models\\krea2\.safetensors/);
  assert.match(cards[0].querySelector('dl').textContent, /encoder\.safetensors.*vae\.safetensors/);
  assert.doesNotMatch(cards[1].querySelector('dl').textContent, /euler|simple|encoder\.safetensors/);
  assert.equal(f.toolCalls.length, 0, 'viewing recorded comparison data does not run generation or ask for new settings');
});

test('imported images do not acquire a guessed model or settings from their title and prompt text cannot inject markup', async t => {
  const f = widget(t); await settle();
  const malicious = '<img src=x onerror=alert(1)>';
  const items = [
    { assetId: 'imported', label: 'A', title: 'Krea2 file name is not provenance', mediaType: 'image', imageIndex: 0 },
    { assetId: 'edited', label: 'B', title: 'Edited', mediaType: 'image', imageIndex: 1, generation: {
      kind: 'image-edit', evidence: 'recorded-authoring-settings', engine: 'flux3', operation: 'replace', seed: 7, steps: 4,
      replacementPrompt: malicious, modelName: malicious,
    } },
  ];
  f.render({ structuredContent: { data: { items } }, content: [0, 1].map(() => ({ type: 'image', mimeType: 'image/webp', data: imageBytes.toString('base64') })) });
  const [imported, edited] = f.win.document.querySelectorAll('section.card');
  assert.equal(imported.querySelector('.model'), null); assert.equal(imported.querySelector('details'), null);
  assert.match(imported.textContent, /생성 설정 기록 없음/);
  assert.equal(edited.querySelector('.model').textContent, malicious); assert.equal(edited.querySelector('.prompt-text').textContent, malicious);
  assert.match(edited.querySelector('dl').textContent, /편집 엔진flux3편집 작업replace/);
  assert.equal(f.win.document.querySelectorAll('img').length, 2); assert.equal(f.win.document.querySelector('[onerror]'), null);
});

test('mixed results and failed image cards cannot shift native image associations', async t => {
  const f = widget(t); await settle();
  f.render({ structuredContent: { data: { items: [
    { assetId: 'audio', mediaType: 'audio', bytes: f.data.length, mimeType: 'audio/mpeg', revision, chunkBytes },
    { assetId: 'failed', mediaType: 'image', error: 'This selected image is unavailable.' },
    { assetId: 'working', mediaType: 'image', imageIndex: 0 },
    { assetId: 'legacy_without_index', mediaType: 'image' },
  ] } }, content: [{ type: 'text', text: 'Metadata' }, { type: 'image', mimeType: 'image/webp', data: imageBytes.toString('base64') }] });
  const cards = [...f.win.document.querySelectorAll('section.card')];
  assert.equal(f.win.document.getElementById('results').classList.contains('comparison'), false);
  assert.equal(cards[1].querySelector('img'), null); assert.match(cards[1].textContent, /unavailable/);
  assert.equal(cards[2].querySelector('img').src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(cards[3].querySelector('img'), null, 'native images require an explicit index, never position or filename guessing');
  assert.equal(f.toolCalls.length, 0);
});

for (const metadataKey of ['mcp_tool_result', 'call_tool_result']) test(`ChatGPT ${metadataKey} globals preserve native images for the matching comparison cards`, async t => {
  const f = widget(t); await settle();
  const output = { data: { items: [{ assetId: 'selected', title: 'Native event image', label: 'A', mediaType: 'image', imageIndex: 0 }] } };
  globalsEvent(f, { toolOutput: output });
  const card = f.win.document.querySelector('section.card'); assert.equal(card.querySelector('img'), null);
  globalsEvent(f, { toolResponseMetadata: { [metadataKey]: { structuredContent: output,
    content: [{ type: 'text', text: 'A = selected' }, { type: 'image', mimeType: 'image/webp', data: imageBytes.toString('base64') }],
  } } });
  assert.equal(f.win.document.querySelector('section.card'), card, 'late native image delivery hydrates without rebuilding a card');
  assert.equal(card.querySelector('img').src, 'data:image/webp;base64,' + imageBytes.toString('base64'));
  assert.equal(card.querySelector('h2').textContent, 'A · Native event image'); assert.equal(f.toolCalls.length, 0);
});

test('expanding recorded settings reports the natural content height without needing ResizeObserver', async t => {
  const f = widget(t, { withSizeObserver: false }); await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'selected', mediaType: 'image', imageIndex: 0,
    generation: { kind: 'image', evidence: 'recorded-authoring-settings', modelName: 'krea2.safetensors', prompt: 'A long saved prompt' },
  }] } }, content: [{ type: 'image', mimeType: 'image/webp', data: imageBytes.toString('base64') }] });
  const details = f.win.document.querySelector('details');
  f.layout.contentHeight = 520; f.layout.contentScrollHeight = 520; details.open = true;
  details.dispatchEvent(new f.win.Event('toggle')); await settle();
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 520);
  f.layout.contentHeight = 210; f.layout.contentScrollHeight = 210; details.open = false;
  details.dispatchEvent(new f.win.Event('toggle')); await settle();
  assert.equal(f.messages.filter(row => row.method === 'ui/notifications/size-changed').at(-1).params.height, 210);
});

test('bounded recorded prompts identify partial text without marking complete requests as truncated', async t => {
  const f = widget(t); await settle();
  f.render({ structuredContent: { data: { items: [{ assetId: 'selected', mediaType: 'image', generation: {
    kind: 'image', modelName: 'recorded.safetensors', prompt: 'Partial prompt', promptTruncated: true,
    replacementPrompt: 'Partial edit', replacementPromptTruncated: true, scenePrompt: 'Partial scene', scenePromptTruncated: true,
    negativePrompt: 'Complete negative', negativePromptTruncated: false,
  } }] } } });
  assert.deepEqual([...f.win.document.querySelectorAll('.prompt-label')].map(node => node.textContent),
    ['프롬프트 (일부 표시)', '편집 요청 (일부 표시)', '장면 요청 (일부 표시)', '네거티브 프롬프트']);
  assert.deepEqual([...f.win.document.querySelectorAll('.prompt-text')].map(node => node.textContent),
    ['Partial prompt', 'Partial edit', 'Partial scene', 'Complete negative']);
  assert.equal(f.toolCalls.length, 0);
});
