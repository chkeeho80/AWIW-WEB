import test from 'node:test';
import assert from 'node:assert/strict';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const draftId = 'studio_11111111-1111-1111-1111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';
const pixels = Buffer.from('unchanged provider pixels').toString('base64');
const submission = () => ({ draftId, revision: 1, state: 'submitted', busy: false,
  submissionId: operationId, submissionStartedAt: '2026-10-20T00:54:17.504Z',
  remote: { id: 31769110, pageUrl: 'https://civitai.com/posts/31769110', unpublished: true }, hasError: false,
  progress: { imagesRequired: 1, imagesUploaded: 1, imagesMetadataComplete: 1, attachmentsRequired: 0, attachmentsUploaded: 0 }, nextAction: 'complete' });

function owner(t) {
  const requests = []; let domain = 'civitai.com', canonical = true;
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    const path = new URL(url).pathname; requests.push({ path, method: options.method, body: options.body });
    let value;
    if (path === '/api/civitai/curate/images/11/preview') value = { imageId: 11, username: 'creator', baseModel: 'Krea 2',
      pageUrl: `https://civitai.${canonical ? 'com' : 'red'}/images/11`, mimeType: 'image/webp', data: pixels,
      bytes: Buffer.from(pixels, 'base64').length, width: 300, height: 400 };
    else if (path === `/api/civitai/studio/drafts/${draftId}/submission`) value = submission();
    else if (path === '/api/mcp/operations/' + operationId) value = { id: operationId, status: 'completed', result: submission(),
      input: { url: 'https://civitai.com/posts/31769110' }, settings: { url: 'https://civitai.com/posts/31769110' },
      prompt: 'Keep https://civitai.com/posts/31769110 exactly as authored.', downloadUrl: 'https://civitai.com/api/download/models/1',
      mediaUrl: 'https://image.civitai.com/example.jpeg' };
    else throw Error('Unexpected request: ' + path);
    return Response.json(value, { headers: { 'X-AWIW-Civitai-Visit-Domain': domain } });
  } });
  t.after(() => http.close());
  return { http, requests, domain(value) { domain = value; }, canonical(value) { canonical = value; } };
}

async function connect(t, http, presentation = 'gateway') {
  const server = createAwiwMcpServer({ http, profile: 'partner', capabilities: ['app-use'], toolPresentation: presentation });
  const client = new Client({ name: 'civitai-visit-domain', version: '1' }, { versionNegotiation: { mode: 'legacy' } });
  const [a, b] = InMemoryTransport.createLinkedPair(); await server.connect(b); await client.connect(a);
  t.after(async () => { await client.close(); await server.close(); });
  return { client, read: (name, args) => client.callTool(presentation === 'gateway'
    ? { name: 'awiw_app_read', arguments: { toolName: name, argumentsJson: JSON.stringify(args) } }
    : { name, arguments: args }) };
}

test('HTTP client keeps canonical response bodies and validates visit preference without another request', async t => {
  const f = owner(t); f.domain('civitai.red');
  assert.equal(f.http.getCivitaiVisitDomain(), 'civitai.com');
  const result = await f.http.request({ path: `/api/civitai/studio/drafts/${draftId}/submission` });
  assert.equal(result.remote.pageUrl, 'https://civitai.com/posts/31769110');
  assert.equal(f.http.getCivitaiVisitDomain(), 'civitai.red');
  f.domain('https://untrusted.example');
  await f.http.request({ path: `/api/civitai/studio/drafts/${draftId}/submission` });
  assert.equal(f.http.getCivitaiVisitDomain(), 'civitai.com');
  assert.equal(f.requests.length, 2);
});

for (const presentation of ['direct', 'gateway']) test(`${presentation}: validated Studio and nested operation results use selected visit domain`, async t => {
  const f = owner(t), { read } = await connect(t, f.http, presentation); f.domain('civitai.red');
  const result = await read('awiw_civitai_studio_submission_read', { draftId });
  assert.notEqual(result.isError, true);
  assert.equal(result.structuredContent.data.remote.pageUrl, 'https://civitai.red/posts/31769110');
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  const receipt = await read('awiw_operation_get', { operationId });
  assert.notEqual(receipt.isError, true, JSON.stringify(receipt));
  const value = receipt.structuredContent.data;
  assert.equal(value.result.remote.pageUrl, 'https://civitai.red/posts/31769110');
  assert.equal(value.input.url, 'https://civitai.com/posts/31769110');
  assert.equal(value.settings.url, 'https://civitai.com/posts/31769110');
  assert.equal(value.prompt, 'Keep https://civitai.com/posts/31769110 exactly as authored.');
  assert.equal(value.downloadUrl, 'https://civitai.com/api/download/models/1');
  assert.equal(value.mediaUrl, 'https://image.civitai.com/example.jpeg');
  f.domain('civitai.com');
  const restored = await read('awiw_civitai_studio_submission_read', { draftId });
  assert.equal(restored.structuredContent.data.remote.pageUrl, 'https://civitai.com/posts/31769110');
  assert.equal(f.requests.length, 3, 'domain selection must not fetch settings for each tool');
  assert.ok(f.requests.every(request => request.method === 'GET' && request.body === undefined));
});

test('Civitai pixels and revisions remain canonical while both data and common preview emit selected page links', async t => {
  const f = owner(t), { client, read } = await connect(t, f.http);
  const initial = await read('awiw_civitai_image_results_get', { imageIds: [11] });
  const revision = initial.structuredContent.data.items[0].revision;
  f.domain('civitai.red');
  const result = await read('awiw_civitai_image_results_get', { imageIds: [11] });
  const item = result.structuredContent.data.items[0];
  assert.equal(item.source.pageUrl, 'https://civitai.red/images/11');
  assert.equal(item.revision, revision); assert.equal(result.content[2].data, pixels);
  assert.equal(JSON.parse(result.content[1].text).source.pageUrl, 'https://civitai.red/images/11');
  const presentation = { title: 'Selection', groups: [{ items: [{ resultId: item.resultId, revision,
    caption: 'Keep https://civitai.com/images/11 as authored text.' }] }] };
  const shown = await client.callTool({ name: 'awiw_show_media', arguments: { civitaiImageIds: [11], presentation } });
  assert.notEqual(shown.isError, true);
  assert.equal(shown.structuredContent.data.items[0].source.pageUrl, 'https://civitai.red/images/11');
  assert.equal(shown._meta.awiwMedia.images.civitai_image_11.data, pixels);
  assert.equal(shown.structuredContent.data.presentation.groups[0].items[0].caption, presentation.groups[0].items[0].caption);
  assert.deepEqual(JSON.parse(shown.content[0].text), shown.structuredContent);
  const native = await client.callTool({ name: 'awiw_show_media', arguments: { civitaiImageIds: [11] } });
  assert.equal(native.content[2].data, pixels);
  assert.equal(JSON.parse(native.content[1].text).source.pageUrl, 'https://civitai.red/images/11');
  assert.equal(f.requests.length, 4);
  f.canonical(false);
  const rejected = await read('awiw_civitai_image_results_get', { imageIds: [11] });
  assert.equal(rejected.structuredContent.data.items[0].mediaType, 'unknown', 'canonical input validator must not accept a rewritten source');
  assert.equal(rejected.content.some(block => block.type === 'image'), false);
});
