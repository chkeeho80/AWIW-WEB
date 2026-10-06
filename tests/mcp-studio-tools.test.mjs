import test from 'node:test';
import assert from 'node:assert/strict';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { createAwiwHttpClient } from '../mcp/awiw-http-client.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';
import { studioTextPage as ownerTextPage } from '../backend/civitai-studio-mcp-projections.mjs';

const uuid = '11111111-1111-4111-8111-111111111111';
const draftId = `studio_${uuid}`, assetId = `attachment_${uuid}`, templateId = `template_${uuid}`;
const galleryId = 'gallery_fixture', revision = 2, encoded = Buffer.from('fixture attachment').toString('base64');
const privateValue = 'fixture-studio-private token=fixture-credential C:/fixture-private-path';
const reads = ['drafts_list', 'draft_get', 'draft_text_read', 'draft_images_list', 'categories_list', 'templates_list', 'template_text_read'];
const writes = ['draft_create', 'draft_update', 'draft_image_update', 'draft_images_add', 'draft_cover_set', 'draft_attachment_add',
  'draft_attachment_remove', 'draft_duplicate', 'draft_remove', 'template_save'];
const destructive = ['draft_update', 'draft_image_update', 'draft_cover_set', 'draft_attachment_remove', 'draft_remove'];
const inputs = {
  drafts_list: {}, draft_get: { draftId }, draft_text_read: { draftId, field: 'content' }, draft_images_list: { draftId }, categories_list: {},
  templates_list: {}, template_text_read: { templateId }, draft_create: { kind: 'article' },
  draft_update: { draftId, revision, title: 'Fixture' }, draft_image_update: { draftId, revision, galleryId, hideMeta: true },
  draft_images_add: { draftId, revision, imageIds: [galleryId] }, draft_cover_set: { draftId, revision, imageId: galleryId },
  draft_attachment_add: { draftId, revision, name: 'fixture.txt', base64: encoded }, draft_attachment_remove: { draftId, revision, assetId },
  draft_duplicate: { draftId, revision }, draft_remove: { draftId, revision }, template_save: { name: 'Fixture', content: '# Outline' },
};
const find = (tools, name) => {
  const tool = tools.find(item => item.name === `awiw_civitai_studio_${name}`);
  assert.ok(tool, `Missing awiw_civitai_studio_${name}`); return tool;
};

test('Studio exposes seven local reads and only its independent literal boolean scope exposes ten local draft writes', () => {
  const http = { request() { throw new Error('Discovery must not call HTTP.'); } };
  const older = { allowWorkflowWrite: true, allowExecution: true, allowTaskControl: true, allowRuntimeControl: true,
    allowSettingsWrite: true, allowModelDownloads: true, allowCivitaiDownloads: true, allowCurateWrite: true, allowStudioSubmit: true };
  for (const options of [{}, older]) {
    const tools = createAwiwTools(http, options);
    for (const name of reads) {
      const tool = find(tools, name); assert.ok(tool.title); assert.ok(tool.description);
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    }
    for (const name of writes) assert.equal(tools.some(tool => tool.name === `awiw_civitai_studio_${name}`), false);
  }
  const enabled = createAwiwTools(http, { allowStudioWrite: true }); assert.equal(enabled.length, 97);
  for (const name of writes) {
    const tool = find(enabled, name); assert.ok(tool.title); assert.ok(tool.description);
    assert.deepEqual(tool.annotations, { readOnlyHint: false, destructiveHint: destructive.includes(name), idempotentHint: false, openWorldHint: false });
  }
  assert.ok(find(enabled, 'draft_export_read'));
  assert.ok(find(enabled, 'draft_import'));
  assert.equal(enabled.some(tool => /studio.*_(?:upload|review|submit|recover|attachment_read|refresh|proxy)(?:_|$)/.test(tool.name)), false);
  for (const value of ['true', 'false', 1, 0, null, {}, []]) {
    assert.equal(createAwiwTools(http, { allowStudioWrite: value }).length, 81);
    assert.throws(() => createAwiwMcpServer({ http, allowStudioWrite: value }), /boolean/);
  }
});

test('Studio tools use selected summary endpoints, exact local owner bodies and caller cancellation signals', async () => {
  const calls = [], signal = new AbortController().signal;
  const tools = createAwiwTools({ async request(request, options) {
    calls.push({ request, signal: options.signal });
    if (request.path.endsWith('/text')) {
      const offset = request.query.offset;
      return { text: '', offset, nextOffset: offset, total: offset, hasMore: false,
        ...(request.path.includes('/drafts/') ? { draftId, revision: request.query.revision ?? revision,
          field: request.query.field, ...(request.query.galleryId ? { galleryId: request.query.galleryId } : {}) }
          : { templateId: request.path.split('/').at(-2) }) };
    }
    return {};
  } }, { allowStudioWrite: true });
  const base = '/api/civitai/studio', query = { view: 'summary' };
  const cases = [
    ['drafts_list', {}, { path: `${base}/drafts`, query: { ...query, offset: 0, limit: 30 } }],
    ['drafts_list', { q: 'Fixture', kind: 'article', state: 'local', offset: 1, limit: 2 },
      { path: `${base}/drafts`, query: { ...query, offset: 1, limit: 2, q: 'Fixture', kind: 'article', state: 'local' } }],
    ['draft_get', { draftId }, { path: `${base}/drafts/${draftId}`, query }],
    ['draft_text_read', { draftId, field: 'content' }, { path: `${base}/drafts/${draftId}/text`, query: { ...query, field: 'content', offset: 0, limit: 16000 } }],
    ['draft_text_read', { draftId, field: 'positive', galleryId, revision, offset: 1, limit: 2 },
      { path: `${base}/drafts/${draftId}/text`, query: { ...query, field: 'positive', galleryId, revision, offset: 1, limit: 2 } }],
    ['draft_images_list', { draftId, revision }, { path: `${base}/drafts/${draftId}/images`, query: { ...query, revision, offset: 0, limit: 20 } }],
    ['categories_list', {}, { path: `${base}/categories`, query }],
    ['templates_list', { q: 'Fixture' }, { path: `${base}/templates`, query: { ...query, offset: 0, limit: 30, q: 'Fixture' } }],
    ['template_text_read', { templateId: 'guide' }, { path: `${base}/templates/guide/text`, query: { ...query, offset: 0, limit: 16000 } }],
    ['draft_create', { kind: 'article', title: 'Fixture', content: '# Body', imageIds: [galleryId], templateId: 'guide' },
      { method: 'POST', path: `${base}/drafts`, query, body: { kind: 'article', title: 'Fixture', content: '# Body', imageIds: [galleryId], template: 'guide' } }],
    ['draft_update', { draftId, revision, title: 'Fixture', content: '# Body', detail: 'Description', tags: ['guide'], rating: 'PG13',
      category: { id: 9, name: 'tutorial' }, coverId: '', modelVersionId: null },
      { method: 'POST', path: `${base}/drafts/${draftId}`, query, body: { revision, title: 'Fixture', content: '# Body', detail: 'Description',
        tags: ['guide'], rating: 'PG13', category: { id: 9, name: 'tutorial' }, coverId: '', modelVersionId: null } }],
    ['draft_image_update', { draftId, revision, galleryId, positive: 'Coast', negative: 'Noise', hideMeta: true,
      resources: [{ versionId: 11, type: 'LORA', weight: 0.5, included: true, name: 'Fixture', versionName: 'v1' }] },
      { method: 'POST', path: `${base}/drafts/${draftId}/image`, query, body: { revision, galleryId, positive: 'Coast', negative: 'Noise', hideMeta: true,
        resources: [{ versionId: 11, type: 'LORA', weight: 0.5, included: true, name: 'Fixture', versionName: 'v1' }] } }],
    ['draft_images_add', inputs.draft_images_add, { method: 'POST', path: `${base}/drafts/${draftId}/images`, query, body: { revision, imageIds: [galleryId] } }],
    ['draft_cover_set', { draftId, revision, imageId: '' }, { method: 'POST', path: `${base}/drafts/${draftId}/cover`, query, body: { revision, imageId: '' } }],
    ['draft_attachment_add', inputs.draft_attachment_add,
      { method: 'POST', path: `${base}/drafts/${draftId}/attachments`, query, body: { revision, name: 'fixture.txt', base64: encoded } }],
    ['draft_attachment_remove', inputs.draft_attachment_remove,
      { method: 'DELETE', path: `${base}/assets/${assetId}`, query, body: { draftId, revision } }],
    ['draft_duplicate', inputs.draft_duplicate, { method: 'POST', path: `${base}/drafts/${draftId}/duplicate`, query, body: { revision } }],
    ['draft_remove', inputs.draft_remove, { method: 'DELETE', path: `${base}/drafts/${draftId}`, query, body: { revision } }],
    ['template_save', inputs.template_save, { method: 'POST', path: `${base}/templates`, query, body: { name: 'Fixture', content: '# Outline' } }],
  ];
  for (const [name, input] of cases) await find(tools, name).execute(input, { signal });
  assert.deepEqual(calls.map(call => call.request), cases.map(([, , request]) => request));
  assert.ok(calls.every(call => call.signal === signal)); assert.ok(calls.every(call => !Object.hasOwn(call.request, 'headers')));
});

test('strict Studio inputs reject route injection, unsupported remote actions, invalid ownership and unpinned mutations before HTTP', async () => {
  let calls = 0;
  const tools = createAwiwTools({ async request() { calls++; return {}; } }, { allowStudioWrite: true });
  for (const name of [...reads, ...writes]) for (const extra of [{ url: 'https://private.invalid' }, { path: 'C:/arbitrary' },
    { body: {} }, { method: 'DELETE' }, { headers: { Authorization: privateValue } }, { scope: 'remote' },
    { allowStudioWrite: true }, { command: 'run' }, { publish: true }, { submit: true }, { remote: { id: 10 } },
    { state: 'submitted', nonce: privateValue }, { previewHtml: '<script>run()</script>' }, { upload: {} }, { meta: {} }])
    await assert.rejects(find(tools, name).execute({ ...inputs[name], ...extra }), name);
  for (const name of [...reads, ...writes].filter(name => Object.hasOwn(inputs[name], 'draftId'))) {
    for (const draftId of [undefined, uuid, 'studio_fixture', `studio_${'1'.repeat(36)}`, `studio_${uuid}/submit`, 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], draftId }));
  }
  for (const name of writes.filter(name => !['draft_create', 'template_save'].includes(name)))
    for (const revision of [undefined, 0, -1, 1.5, '2', null, Number.MAX_SAFE_INTEGER + 1])
      await assert.rejects(find(tools, name).execute({ ...inputs[name], revision }));
  for (const assetId of [undefined, uuid, 'attachment_fixture', `${inputs.draft_attachment_remove.assetId}/file`, 1])
    await assert.rejects(find(tools, 'draft_attachment_remove').execute({ ...inputs.draft_attachment_remove, assetId }));
  for (const templateId of ['unknown', 'template_fixture', `${uuid}/text`, `template_${'1'.repeat(36)}`, '../guide', 'guide?token=secret']) {
    await assert.rejects(find(tools, 'template_text_read').execute({ templateId }));
    await assert.rejects(find(tools, 'draft_create').execute({ kind: 'article', templateId }));
  }
  for (const templateId of ['guide', 'release', 'workflow', 'formatting', inputs.template_text_read.templateId])
    assert.equal(find(tools, 'template_text_read').inputSchema.safeParse({ templateId }).success, true);
  for (const name of ['drafts_list', 'templates_list', 'draft_images_list']) {
    for (const offset of [-1, 100001, 1.5, '0']) await assert.rejects(find(tools, name).execute({ ...inputs[name], offset }));
  }
  for (const name of ['draft_text_read', 'template_text_read']) {
    for (const offset of [-1, 1048577, 1.5, '0']) await assert.rejects(find(tools, name).execute({ ...inputs[name], offset }));
    for (const limit of [0, 32001, 1.5, '16000']) await assert.rejects(find(tools, name).execute({ ...inputs[name], limit }));
  }
  for (const limit of [0, 21, 1.5, '20']) await assert.rejects(find(tools, 'draft_images_list').execute({ draftId, limit }));
  for (const name of ['drafts_list', 'templates_list'])
    for (const limit of [0, 101, 1.5, '30']) await assert.rejects(find(tools, name).execute({ limit }));
  for (const input of [{ draftId, field: 'positive' }, { draftId, field: 'negative' }, { draftId, field: 'content', galleryId },
    { draftId, field: 'detail', galleryId }, { draftId, field: 'previewHtml' }, { draftId, field: 'positive', galleryId: '../image' }])
    await assert.rejects(find(tools, 'draft_text_read').execute(input));
  for (const name of ['draft_text_read', 'draft_images_list'])
    for (const revision of [0, '2', -1, 1.5]) await assert.rejects(find(tools, name).execute({ ...inputs[name], revision }));
  await assert.rejects(find(tools, 'draft_update').execute({ draftId, revision }));
  await assert.rejects(find(tools, 'draft_image_update').execute({ draftId, revision, galleryId }));
  for (const input of [{ kind: 'video' }, { title: 'n'.repeat(201) }, { imageIds: [galleryId, galleryId] },
    { imageIds: Array.from({ length: 101 }, (_, index) => `image_${index}`) }, { imageIds: ['../image'] }])
    await assert.rejects(find(tools, 'draft_create').execute({ kind: 'article', ...input }));
  for (const imageIds of [[], [galleryId, galleryId], ['bad/image'], Array.from({ length: 101 }, (_, index) => `image_${index}`)])
    await assert.rejects(find(tools, 'draft_images_add').execute({ draftId, revision, imageIds }));
  for (const imageId of [undefined, '../image', 'image?x=1', 'g'.repeat(181), 1])
    await assert.rejects(find(tools, 'draft_cover_set').execute({ draftId, revision, imageId }));
  assert.equal(calls, 0, 'invalid inputs cannot mutate local drafts or read private Studio data');
});

test('Studio patch, resource, body and attachment schemas preserve supported edits while bounding exact local payloads', () => {
  const tools = createAwiwTools({}, { allowStudioWrite: true });
  const valid = (name, input) => find(tools, name).inputSchema.safeParse({ ...inputs[name], ...input }).success;
  for (const name of ['draft_create', 'draft_update', 'template_save']) {
    assert.equal(valid(name, { content: 'Line one\n\tLine two\u0001🎨' }), true);
    assert.equal(valid(name, { content: 'bad\u0000body' }), false);
    assert.equal(valid(name, { content: 'x'.repeat(1048577) }), false);
  }
  for (const character of ['\n', '\u0000', '\u0085', '\u202e']) {
    assert.equal(valid('draft_update', { title: `bad${character}title` }), false);
    assert.equal(valid('draft_update', { tags: [`bad${character}tag`] }), false);
    assert.equal(valid('template_save', { name: `bad${character}name` }), false);
  }
  for (const surrogate of ['\ud800', '\udfff']) {
    assert.equal(valid('draft_create', { title: `bad${surrogate}title` }), false);
    assert.equal(valid('draft_update', { title: `bad${surrogate}title` }), false);
    assert.equal(valid('template_save', { name: `bad${surrogate}name` }), false);
    assert.equal(valid('template_save', { content: `bad${surrogate}body` }), false, 'SQLite text must not replace saved template characters');
    assert.equal(valid('draft_create', { content: `preserved${surrogate}body` }), true, 'JSON payload body preserves its original UTF-16 units');
    assert.equal(valid('draft_image_update', { positive: `preserved${surrogate}prompt` }), true);
    assert.equal(find(tools, 'drafts_list').inputSchema.safeParse({ q: `bad${surrogate}query` }).success, false);
  }
  for (const patch of [{ detail: 'x'.repeat(32769) }, { tags: ['x'.repeat(129)] }, { tags: Array(101).fill('tag') },
    { rating: 'Blocked' }, { category: { id: 0, name: 'Invalid' } }, { category: { id: 9, name: 'tutorial', token: privateValue } },
    { modelVersionId: 0 }, { modelVersionId: '11' }, { images: [] }, { kind: 'images' }])
    assert.equal(valid('draft_update', patch), false, JSON.stringify(patch));
  assert.equal(valid('draft_update', { category: null, coverId: '', modelVersionId: null }), true);
  assert.equal(valid('draft_image_update', { resources: [] }), true);
  assert.equal(valid('draft_image_update', { positive: 'line\nnext', negative: '', hideMeta: false }), true);
  for (const patch of [{ positive: 'x'.repeat(32769) }, { negative: 'bad\u0000prompt' }, { hideMeta: 'true' },
    { resources: [{ versionId: 11 }, { versionId: 11 }] }, { resources: Array.from({ length: 21 }, (_, index) => ({ versionId: index + 1 })) },
    { resources: [{ versionId: 0 }] }, { resources: [{ versionId: '11' }] }, { resources: [{ versionId: 11, weight: 100.01 }] },
    { resources: [{ versionId: 11, weight: Infinity }] }, { resources: [{ versionId: 11, included: 1 }] },
    { resources: [{ versionId: 11, type: 'x'.repeat(65) }] }, { resources: [{ versionId: 11, name: 'x'.repeat(513) }] },
    { resources: [{ versionId: 11, path: privateValue }] }, { meta: { token: privateValue } }])
    assert.equal(valid('draft_image_update', patch), false, JSON.stringify(patch));
  assert.equal(valid('draft_image_update', { resources: [{ versionId: 11, weight: null }, { versionId: 12, weight: -100 }] }), true);
  for (const name of ['fixture.pdf', 'fixture.zip', 'fixture.json', 'fixture.yaml', 'fixture.yml', 'fixture.txt', 'fixture.md', 'fixture.py'])
    assert.equal(valid('draft_attachment_add', { name }), true, name);
  for (const name of ['../fixture.txt', 'C:/fixture.txt', 'C:\\fixture.txt', 'fixture.exe', 'fixture.txt/other', 'n'.repeat(252) + '.txt'])
    assert.equal(valid('draft_attachment_add', { name }), false, name);
  for (const base64 of ['', 'invalid!', 'TQ=', 'TR==', 'TQ==\n', 'a'.repeat(1398105)])
    assert.equal(valid('draft_attachment_add', { base64 }), false, 'canonical bounded base64 is required');
  assert.equal(valid('draft_attachment_add', { base64: Buffer.alloc(1048576, 1).toString('base64') }), true);
  assert.equal(valid('draft_attachment_add', { base64: Buffer.alloc(1048577, 1).toString('base64') }), false);
  assert.equal(valid('template_save', { name: '   ' }), false);
});

test('Studio draft metadata receipts retain local ownership and honest counts while removing bodies, checkpoints and private paths', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioWrite: true });
  const attachment = { id: assetId, name: 'C:/private-storage/fixture.txt', mime: 'text/plain', size: 18, digest: 'A'.repeat(64),
    filename: privateValue, base64: encoded, storageUrl: 'https://private.invalid', content: privateValue };
  const row = { id: draftId, kind: 'article', title: 't'.repeat(1300), revision, state: 'partial', imageCount: 100, attachmentCount: 12,
    createdAt: '2026-10-02T00:00:00Z', updatedAt: '2026-10-02T00:00:00Z', hasError: true, error: privateValue,
    remote: { id: 42, published: false, url: 'https://private.invalid', token: privateValue, raw: privateValue },
    tags: Array.from({ length: 110 }, () => 'tag'), rating: 'PG13', category: { id: 9, name: 'tutorial', raw: privateValue },
    coverId: galleryId, modelVersionId: 11, contentLength: 1048576, detailLength: 32768, attachments: Array(12).fill(attachment),
    content: privateValue, detail: privateValue, previewHtml: '<script>private</script>', images: [{ positive: privateValue }],
    uploads: { token: privateValue }, nonce: privateValue, review: privateValue, path: privateValue };
  response = { items: Array(100).fill(row), total: 128, offset: 0, limit: 100, hasMore: true, raw: privateValue };
  const page = await find(tools, 'drafts_list').execute({ limit: 100 });
  assert.equal(page.items.length, 100); assert.equal(page.items[0].id, draftId); assert.equal(page.items[0].revision, revision);
  assert.equal(page.items[0].title.length, 1200); assert.equal(page.items[0].imageCount, 100); assert.equal(page.items[0].attachmentCount, 12);
  assert.equal(page.items[0].hasError, true); assert.equal(page.items[0].remote.pageUrl, 'https://civitai.com/articles/42');
  assert.equal(page.items[0].remote.unpublished, true); assert.equal(Object.hasOwn(page.items[0], 'tags'), false);
  assert.doesNotMatch(JSON.stringify(page), /fixture-studio-private|fixture-credential|private\.invalid|"content"|"detail"|previewHtml|"images"|"uploads"|"nonce"|"error"|"path"|"raw"/);
  response = { draft: row, raw: privateValue };
  for (const name of ['draft_get', 'draft_create', 'draft_update', 'draft_image_update', 'draft_images_add', 'draft_cover_set',
    'draft_attachment_add', 'draft_attachment_remove', 'draft_duplicate']) {
    const receipt = await find(tools, name).execute(inputs[name]);
    assert.equal(receipt.draft.id, draftId); assert.equal(receipt.draft.revision, revision);
    assert.equal(receipt.draft.contentLength, 1048576); assert.equal(receipt.draft.detailLength, 32768);
    assert.equal(receipt.draft.tags.length, 100); assert.equal(receipt.draft.tagsTruncated, true);
    assert.equal(receipt.draft.attachments.length, 10); assert.equal(receipt.draft.attachmentsTruncated, true);
    assert.equal(receipt.draft.attachments[0].id, assetId); assert.equal(receipt.draft.attachments[0].name, 'fixture.txt');
    assert.equal(receipt.draft.attachments[0].digest, 'a'.repeat(64));
    assert.doesNotMatch(JSON.stringify(receipt), /fixture-studio-private|fixture-credential|private\.invalid|private-storage|"content"|"detail"|previewHtml|"images"|"uploads"|"nonce"|"error"|"path"|"raw"|"base64"|"filename"/);
    receipt.draft.tags[0] = 'caller mutation'; assert.equal(row.tags[0], 'tag');
  }
  response = { removed: true, draftId, draft: row, raw: privateValue };
  assert.deepEqual(await find(tools, 'draft_remove').execute(inputs.draft_remove), { removed: true, draftId });
});

test('Studio image, category and template pages reveal bounded selectable fields and preserve truncation evidence', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } }, { allowStudioWrite: true });
  const resource = { versionId: 11, type: 'LORA', weight: 0.5, included: true, name: 'n'.repeat(200), versionName: 'v'.repeat(200),
    path: privateValue, remote: { token: privateValue } };
  const image = { galleryId, name: 'C:/private-storage/fixture.png', width: 1024, height: 1024, size: 123, hideMeta: true,
    positiveLength: 32768, negativeLength: 32768, resources: Array(25).fill(resource), resourcesTruncated: false,
    positive: privateValue, negative: privateValue, meta: { token: privateValue }, references: [privateValue],
    upload: { url: 'https://private.invalid' }, path: privateValue, previewUrl: 'https://private.invalid' };
  response = { draftId, revision, items: Array(20).fill(image), offset: 0, limit: 20, total: 100, hasMore: true, raw: privateValue };
  const page = await find(tools, 'draft_images_list').execute({ draftId, revision });
  assert.equal(page.items.length, 20); assert.equal(page.total, 100); assert.equal(page.revision, revision);
  assert.equal(page.items[0].name, 'fixture.png'); assert.equal(page.items[0].positiveLength, 32768);
  assert.equal(page.items[0].resources.length, 20); assert.equal(page.items[0].resourcesTruncated, true);
  assert.equal(page.items[0].resources[0].name.length, 128); assert.equal(page.items[0].resources[0].weight, 0.5);
  assert.doesNotMatch(JSON.stringify(page), /fixture-studio-private|fixture-credential|private\.invalid|private-storage|"positive"|"negative"|"meta"|"references"|"upload"|"path"|previewUrl|"raw"/);
  response = { ...response, items: [{ ...image, resources: [{ ...resource, weight: '0.5' }], resourcesTruncated: false }] };
  const clipped = (await find(tools, 'draft_images_list').execute({ draftId })).items[0];
  assert.equal(clipped.resourcesTruncated, true); assert.equal(clipped.resources[0].weight, null);
  response = { items: Array.from({ length: 100 }, (_, index) => ({ id: index + 1, name: 'tutorial', token: privateValue })), total: 110, hasMore: true };
  const categories = await find(tools, 'categories_list').execute({});
  assert.equal(categories.items.length, 100); assert.equal(categories.total, 110); assert.equal(categories.categoriesTruncated, true);
  assert.doesNotMatch(JSON.stringify(categories), /fixture-studio-private|"token"/);
  response = { items: [{ id: 'guide', name: 'Guide', builtin: false, contentLength: 100, content: privateValue, path: privateValue },
    { id: templateId, name: '\ud800'.repeat(100), builtin: true, contentLength: 1048576, content: privateValue }], total: 2, offset: 0, limit: 30, hasMore: false };
  const templates = await find(tools, 'templates_list').execute({});
  assert.equal(templates.items[0].builtin, true); assert.equal(templates.items[1].builtin, false);
  assert.equal(templates.items[1].name.length, 100, 'defensive legacy template names are bounded without further UTF-16 loss');
  assert.equal(templates.items[1].contentLength, 1048576); assert.doesNotMatch(JSON.stringify(templates), /fixture-studio-private|"content"|"path"/);
  response = { template: response.items[1], raw: privateValue };
  const saved = await find(tools, 'template_save').execute(inputs.template_save);
  assert.equal(saved.template.id, templateId); assert.equal(saved.template.builtin, false); assert.equal(saved.template.name.length, 100);
  assert.doesNotMatch(JSON.stringify(saved), /fixture-studio-private|"content"|"raw"/);
});

test('Studio body, image prompt and immutable template chunks reconstruct Unicode text exactly with pinned UTF-16 offsets', async () => {
  const source = 'A🎨B\n"\\\u0001e\u0301'.repeat(23), calls = [];
  const tools = createAwiwTools({ async request(request) {
    calls.push(request);
    const selected = request.query;
    if (selected.revision !== undefined && selected.revision !== revision) throw Object.assign(new Error('Changed fixture'), { statusCode: 409 });
    const chunk = ownerTextPage(source, selected);
    return { ...chunk, ...(request.path.includes('/drafts/') ? { draftId, revision, field: selected.field,
      ...(selected.galleryId ? { galleryId: selected.galleryId } : {}) } : { templateId }), raw: privateValue };
  } });
  for (const [name, base] of [['draft_text_read', { draftId, field: 'content' }],
    ['draft_text_read', { draftId, field: 'positive', galleryId }], ['template_text_read', { templateId }]]) {
    let offset = 0, text = '', pin;
    for (;;) {
      const part = await find(tools, name).execute({ ...base, offset, limit: 2, ...(pin ? { revision: pin } : {}) });
      assert.equal(part.offset, offset); assert.equal(part.nextOffset, offset + part.text.length); assert.equal(part.total, source.length);
      assert.ok(part.text.length <= 3); assert.equal(part.hasMore, part.nextOffset < source.length);
      assert.ok(!/[\ud800-\udbff]$/.test(part.text), 'chunks finish complete surrogate pairs');
      text += part.text; offset = part.nextOffset;
      if (name === 'draft_text_read') pin = part.revision;
      assert.doesNotMatch(JSON.stringify(part), /fixture-studio-private|"raw"/);
      if (!part.hasMore) break;
    }
    assert.equal(text, source, 'no body characters disappear between pages');
  }
  assert.ok(calls.some(request => request.query.revision === revision && request.query.offset > 0));
  await assert.rejects(find(tools, 'draft_text_read').execute({ draftId, field: 'content', revision: revision + 1 }), { statusCode: 409 });
  await assert.rejects(find(tools, 'draft_text_read').execute({ draftId, field: 'content', offset: 2 }), { statusCode: 400 }, 'a starting offset cannot bisect an emoji');
  await assert.rejects(find(tools, 'template_text_read').execute({ templateId, offset: source.length + 1 }), { statusCode: 400 });
});

test('Studio rejects malformed or oversized text and paged replies before a cursor can silently skip local content', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  const valid = { draftId, revision, field: 'content', text: 'ab', offset: 0, nextOffset: 2, total: 4, hasMore: true };
  for (const bad of [{ text: 'abcd' }, { nextOffset: 10, total: 20 }, { offset: 1, nextOffset: 3 }, { total: 1 },
    { hasMore: false }, { nextOffset: '2' }, { revision: revision + 1 }, { field: 'detail' },
    { draftId: `studio_${'2'.repeat(8)}-2222-4222-8222-${'2'.repeat(12)}` }, { galleryId }]) {
    response = { ...valid, ...bad };
    await assert.rejects(find(tools, 'draft_text_read').execute({ draftId, revision, field: 'content', limit: 2 }), error => {
      assert.equal(error.statusCode, 502); return true;
    }, JSON.stringify(bad));
  }
  response = { templateId: 'guide', text: 'ab', offset: 0, nextOffset: 2, total: 2, hasMore: false };
  await assert.rejects(find(tools, 'template_text_read').execute({ templateId, limit: 2 }), { statusCode: 502 });
  for (const [name, input, size] of [['drafts_list', { limit: 2 }, 3], ['templates_list', { limit: 2 }, 3],
    ['draft_images_list', { draftId, limit: 2 }, 3]]) {
    response = { items: Array(size).fill({ id: draftId, galleryId }), offset: 0, total: size, hasMore: false };
    await assert.rejects(find(tools, name).execute(input), { statusCode: 502 }, 'an older unpaged reply must not be clipped while advancing its offset');
  }
});

test('Studio maximum escaped text chunks and image-resource pages fit the protocol byte budget without dropping requested records', async () => {
  let response;
  const tools = createAwiwTools({ async request() { return response; } });
  for (const character of ['🎨', '"', '\u0000', '\ud800']) {
    const fill = character.repeat(10000), id = Number.MAX_SAFE_INTEGER;
    const body = character.repeat(32000).slice(0, 32000), chunk = ownerTextPage(body, { limit: 32000 });
    response = { ...chunk, draftId, revision, field: 'content', raw: privateValue };
    const text = await find(tools, 'draft_text_read').execute({ draftId, field: 'content', limit: 32000 });
    assert.equal(text.text, body); assert.equal(text.total, body.length);
    assert.ok(Buffer.byteLength(JSON.stringify({ data: text })) <= 512000);
    const image = { galleryId, name: fill, width: id, height: id, size: id, hideMeta: true, positiveLength: id, negativeLength: id,
      resources: Array.from({ length: 20 }, () => ({ versionId: id, type: fill, name: fill, versionName: fill, weight: -100, included: true })),
      resourcesTruncated: false, meta: { token: privateValue } };
    response = { draftId, revision: id, items: Array(20).fill(image), offset: 0, limit: 20, total: 100, hasMore: true };
    const data = await find(tools, 'draft_images_list').execute({ draftId, limit: 20 });
    assert.equal(data.items.length, 20); assert.ok(data.items.every(item => item.resources.length === 20 && item.resourcesTruncated === true));
    const bytes = Buffer.byteLength(JSON.stringify({ data }));
    assert.ok(bytes <= 512000, `code point ${character.codePointAt(0)} produced ${bytes} bytes`);
    assert.doesNotMatch(JSON.stringify(data), /fixture-studio-private|"meta"|"token"/);
  }
});

test('Studio mutation errors are sanitized and unknown local outcomes require reads without automatic replay', async t => {
  let status = 409;
  const requests = [];
  const http = createAwiwHttpClient({ fetchImpl: async (url, options) => {
    requests.push({ url, method: options.method });
    if (options.method !== 'GET') return Response.json({ error: privateValue, stack: privateValue, raw: privateValue }, { status });
    return Response.json({ draft: { id: draftId, kind: 'article', revision: 3, title: 'Saved', state: 'local' } });
  } });
  t.after(() => http.close());
  const tools = createAwiwTools(http, { allowStudioWrite: true });
  for (const name of writes) for (const code of [400, 404, 409, 413, 499, 500, 502, 504]) {
    status = code; const before = requests.length;
    await assert.rejects(find(tools, name).execute(inputs[name]), error => {
      assert.equal(error.statusCode, code); assert.equal(error.cause, undefined);
      assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-studio-private|fixture-credential|stack|"raw"/); return true;
    });
    assert.equal(requests.length, before + 1, 'accepted writes must not be repeated just because the reply was lost');
  }
  const current = await find(tools, 'draft_get').execute({ draftId });
  assert.equal(current.draft.revision, 3); assert.equal(requests.at(-1).method, 'GET');
  assert.equal(requests.filter(request => request.method !== 'GET').length, writes.length * 8);
});

test('Studio-write CLI capability is explicit, independent and valueless', () => {
  assert.deepEqual(parseMcpArgs(['--allow-studio-write']), { allowStudioWrite: true });
  assert.deepEqual(parseMcpArgs(['--allow-curate-write', '--allow-studio-write']), { allowCurateWrite: true, allowStudioWrite: true });
  for (const args of [['--allow-studio-write', 'true'], ['--allow-studio-write', 'false'], ['--allow-studio-write', '1'],
    ['--allow-studio-write', '--allow-studio-write'], ['--allow-studio-write=true'], ['--allow-studio-write=false'],
    ['--help', '--allow-studio-write'], ['--allow-studio-write', '--help'], ['allowStudioWrite', 'true']]) assert.throws(() => parseMcpArgs(args));
  assert.match(MCP_HELP, /--allow-studio-write/);
});
