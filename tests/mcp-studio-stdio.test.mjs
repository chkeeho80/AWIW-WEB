import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, mkdir, readFile, writeFile, readdir, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const reads = ['drafts_list', 'draft_get', 'draft_text_read', 'draft_images_list', 'categories_list', 'templates_list', 'template_text_read'];
const writes = ['draft_create', 'draft_update', 'draft_image_update', 'draft_images_add', 'draft_cover_set', 'draft_attachment_add', 'draft_attachment_remove', 'draft_duplicate', 'draft_remove', 'template_save'];
const otherFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write'];
const secret = 'studio-protocol-fixture-secret';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred() });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-studio-'))), dataDir = join(base, 'state'), galleryDir = join(base, 'private-gallery');
  await mkdir(galleryDir); const files = new Map();
  for (const id of ['image_one', 'image_two', 'image_three']) { const file = join(galleryDir, id + '.png'); await writeFile(file, Buffer.from('isolated Gallery pixels ' + id)); files.set(id, file); }
  const state = { calls: [], requests: [], galleryReads: [], events: [], holdGallery: null, poison: false, overlongText: false, failCreateReply: false,
    holdWriteReply: false, accepted: deferred(), disconnected: deferred() };
  const gallery = { async detail(id) {
    state.galleryReads.push(id); if (state.holdGallery) { state.holdGallery.entered.resolve(); await state.holdGallery.release.promise; }
    if (!files.has(id)) throw Object.assign(new Error(secret), { statusCode: 404 });
    const bytes = await readFile(files.get(id));
    return { id, file: id + '.png', path: files.get(id), mediaType: 'image', width: 512, height: 768, size: bytes.length, modified: '2026-10-02T00:00:00Z',
      metadata: { positive: id + ' landscape', negative: 'fixture negative', parameters: [{ label: 'Steps', value: 20 }, { label: 'Seed', value: 123 }],
        references: [{ versionId: 11, kind: 'lora', name: 'Fixture resource', apiKey: secret }] },
      originalMetadata: { raw: { metadata: JSON.stringify({ sampler: 'Euler', apiKey: secret, path: files.get(id) }) } }, apiKey: secret };
  } };
  const options = { dataDir, galleryProvider: () => gallery, tokenProvider: () => secret, onActivity: event => state.events.push(event),
    client: { async request(path) { state.calls.push({ path }); throw new Error('Unexpected remote Studio request ' + secret); } },
    fetchImpl: async url => { state.calls.push({ url: String(url) }); throw new Error('Unexpected Studio media fetch ' + secret); } };
  let service = await createCivitaiStudioService(options);
  const db = new DatabaseSync(join(dataDir, 'studio.sqlite3'));
  db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{ id: 9, name: 'tutorial', apiKey: secret }, { id: 12, name: 'workflow' }]));
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: galleryDir,
      previewUrl: `https://signed.example/image?token=${secret}`, downloadUrl: secret, previewHtml: secret, raw: { secret }, uploads: { url: secret }, error: secret }
    : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: secret }, 404);
      assert.equal(result.file, undefined, 'Studio tools must never request media payloads');
      if (state.failCreateReply && req.method === 'POST' && url.pathname.endsWith('/drafts')) {
        state.failCreateReply = false; res.setHeader('Connection', 'close'); return json({ error: { message: secret, path: galleryDir } }, 502);
      }
      if (state.holdWriteReply && req.method !== 'GET') { state.holdWriteReply = false; state.accepted.resolve(result.data); return; }
      const output = state.overlongText && url.pathname.endsWith('/text') ? { ...result.data, text: result.data.text + 'x'.repeat(32002) } : result.data;
      json(state.poison ? poison(output) : output, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message, apiKey: secret, path: galleryDir } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    state.holdGallery?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { base, dataDir, galleryDir, files, state, db, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async reopen() { await service.close(); service = await createCivitaiStudioService(options); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-studio-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_civitai_studio_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /studio-protocol-fixture-secret|signed\.example|private-gallery|"(?:path|previewUrl|previewHtml|downloadUrl|apiKey|raw|uploads|error|warning|filename)":/); }
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(result), /studio-protocol-fixture-secret|private-gallery/); }

for (const flags of [[], otherFlags]) {
  test(`local Studio edits require their independent scope with ${flags.join(' ') || 'default scopes'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length ? 108 : 81); assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0);
    for (const name of reads) assert.ok(tools.some(tool => tool.name === 'awiw_civitai_studio_' + name));
    for (const name of writes) { assert.equal(tools.some(tool => tool.name === 'awiw_civitai_studio_' + name), false);
      await call(name, { draftId: 'studio_' + randomUUID(), revision: 1 }).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i)); }
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.deepEqual((await f.service.operations.listDrafts()).items, []);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Studio local authoring, attachment ownership and durable revisions use ${era} official SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, call, data, errors, stderr } = await connect(t, f.url, ['--allow-studio-write'], mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
    const tools = (await client.listTools()).tools; assert.equal(tools.length, 97);
    for (const name of writes) { const tool = tools.find(tool => tool.name === 'awiw_civitai_studio_' + name); assert.ok(tool); assert.equal(tool.annotations.readOnlyHint, false); assert.equal(tool.annotations.openWorldHint, false); assert.equal(tool.annotations.idempotentHint, false); }
    for (const name of ['awiw_workflow_submit', 'awiw_civitai_download_start', 'awiw_civitai_curate_feed_create', 'awiw_civitai_studio_draft_submit', 'awiw_civitai_studio_draft_review', 'awiw_civitai_studio_draft_recover']) assert.equal(tools.some(tool => tool.name === name), false);
    assert.equal(f.state.requests.length, 0); assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0);
    const original = await readFile(f.files.get('image_one'));
    const created = await data('draft_create', { kind: 'article', title: 'Local Studio guide', content: '# Original body', imageIds: ['image_one'] });
    const id = created.draft.id; assert.equal(created.draft.revision, 1); assert.equal(created.draft.imageCount, 1); assert.equal(created.draft.attachmentCount, 0); assertPublic(created);
    const page = await data('drafts_list', { q: 'Studio', kind: 'article', state: 'local', limit: 1 }); assert.equal(page.total, 1); assert.equal(page.items[0].id, id); assertPublic(page);
    const categories = await data('categories_list'); assert.equal(categories.items[0].id, 9); assertPublic(categories);
    const updated = await data('draft_update', { draftId: id, revision: 1, title: 'Saved Studio guide', content: '# Saved body', detail: 'Saved post detail', tags: ['workflow'], category: { id: 9, name: 'tutorial' }, rating: 'PG13' });
    assert.equal(updated.draft.revision, 2); assert.equal(updated.draft.contentLength, '# Saved body'.length); assert.deepEqual(updated.draft.tags, ['workflow']); assertPublic(updated);
    assertError(await call('draft_update', { draftId: id, revision: 1, title: 'Stale title' }), 409);
    const edited = await data('draft_image_update', { draftId: id, revision: 2, galleryId: 'image_one', positive: 'Edited positive', negative: 'Edited negative', hideMeta: true, resources: [] });
    assert.equal(edited.draft.revision, 3); assert.equal(edited.draft.imageCount, 1);
    const imagePage = await data('draft_images_list', { draftId: id, revision: 3, limit: 1 }); assert.equal(imagePage.items[0].positiveLength, 'Edited positive'.length); assert.equal(imagePage.items[0].hideMeta, true); assert.deepEqual(imagePage.items[0].resources, []); assertPublic(imagePage);
    const added = await data('draft_images_add', { draftId: id, revision: 3, imageIds: ['image_two'] }); assert.equal(added.draft.revision, 4); assert.equal(added.draft.imageCount, 2);
    const cover = await data('draft_cover_set', { draftId: id, revision: 4, imageId: 'image_three' }); assert.equal(cover.draft.revision, 5); assert.equal(cover.draft.coverId, 'image_three'); assert.equal(cover.draft.imageCount, 3);
    const bytes = Buffer.from('tiny Studio attachment');
    const attached = await data('draft_attachment_add', { draftId: id, revision: 5, name: 'notes.txt', base64: bytes.toString('base64') });
    const asset = attached.draft.attachments[0]; assert.equal(attached.draft.revision, 6); assert.equal(asset.name, 'notes.txt'); assert.equal(asset.size, bytes.length); assert.equal(asset.digest, digest(bytes)); assertPublic(attached);
    assert.deepEqual(await readFile(join(f.dataDir, 'studio-attachments', asset.id)), bytes);
    const duplicate = await data('draft_duplicate', { draftId: id, revision: 6 }); assert.notEqual(duplicate.draft.id, id); assert.equal(duplicate.draft.revision, 1); assert.equal(duplicate.draft.attachments.length, 1);
    const copyAsset = duplicate.draft.attachments[0]; assert.notEqual(copyAsset.id, asset.id); assert.equal(copyAsset.digest, asset.digest); assertPublic(duplicate);
    assertError(await call('draft_duplicate', { draftId: id, revision: 5 }), 409);
    const removedAsset = await data('draft_attachment_remove', { draftId: id, revision: 6, assetId: asset.id }); assert.equal(removedAsset.draft.revision, 7); assert.equal(removedAsset.draft.attachments.length, 0);
    await assert.rejects(readFile(join(f.dataDir, 'studio-attachments', asset.id)), { code: 'ENOENT' }); assert.deepEqual(await readFile(join(f.dataDir, 'studio-attachments', copyAsset.id)), bytes);
    assertError(await call('draft_remove', { draftId: id, revision: 6 }), 409);
    assert.deepEqual(await data('draft_remove', { draftId: id, revision: 7 }), { removed: true, draftId: id }); assertError(await call('draft_get', { draftId: id }), 404);
    await f.reopen(); const persisted = await data('draft_get', { draftId: duplicate.draft.id }); assert.equal(persisted.draft.revision, 1); assert.equal(persisted.draft.title, 'Saved Studio guide'); assert.equal(persisted.draft.attachmentCount, 1);
    const content = await data('draft_text_read', { draftId: duplicate.draft.id, revision: 1, field: 'content' }); assert.equal(content.text, '# Saved body');
    const template = await data('template_save', { name: 'Saved local template', content: '# Template body' }); assert.equal(template.template.builtin, false); assert.equal(template.template.contentLength, 15); assertPublic(template);
    const fromTemplate = await data('draft_create', { kind: 'article', title: 'From template', templateId: template.template.id }); assert.equal(fromTemplate.draft.contentLength, 15);
    assert.equal((await data('template_text_read', { templateId: template.template.id })).text, '# Template body');
    await data('draft_remove', { draftId: fromTemplate.draft.id, revision: 1 }); await data('draft_remove', { draftId: duplicate.draft.id, revision: 1 });
    await f.reopen(); assert.equal((await data('drafts_list')).total, 0); assert.equal((await data('templates_list', { q: 'Saved local' })).total, 1); assert.deepEqual(await readdir(join(f.dataDir, 'studio-attachments')), []);
    assert.deepEqual(await readFile(f.files.get('image_one')), original); assert.equal(f.state.calls.length, 0); assert.equal(f.state.events.length, 0);
    assert.ok(f.state.requests.every(request => request.marker === '1' && request.query.view === 'summary'));
    assert.equal(f.state.requests.some(request => /review|submit|recover|export|import|resource|file/.test(request.path)), false); assert.deepEqual(errors, []); assert.equal(stderr(), '');
  });
}

test('Studio text pages preserve UTF16 boundaries and revision pins prevent mixing different edits', { timeout: 25000 }, async t => {
  const f = await fixture(t), body = '가'.repeat(4000) + '😀' + '나'.repeat(4000) + '\nLast line', draft = await f.service.operations.createDraft({ kind: 'article', content: body, imageIds: ['image_one'] });
  const { call, data } = await connect(t, f.url, ['--allow-studio-write']);
  const first = await data('draft_text_read', { draftId: draft.id, field: 'content', limit: 4001 }); assert.equal(first.text, body.slice(0, 4002)); assert.equal(first.nextOffset, 4002); assert.equal(first.total, body.length); assert.equal(first.hasMore, true);
  const second = await data('draft_text_read', { draftId: draft.id, revision: first.revision, field: 'content', offset: first.nextOffset, limit: 32000 }); assert.equal(first.text + second.text, body); assert.equal(second.hasMore, false); assert.equal(second.nextOffset, body.length);
  assertError(await call('draft_text_read', { draftId: draft.id, field: 'content', offset: 4001 }), 400);
  assertError(await call('draft_text_read', { draftId: draft.id, field: 'content', offset: body.length + 1 }), 400);
  const positive = await data('draft_text_read', { draftId: draft.id, revision: 1, field: 'positive', galleryId: 'image_one', limit: 1 }); assert.equal(positive.text, 'i'); assert.equal(positive.galleryId, 'image_one');
  await data('draft_update', { draftId: draft.id, revision: 1, content: 'New revision body' }); assertError(await call('draft_text_read', { draftId: draft.id, revision: 1, field: 'content', offset: first.nextOffset }), 409);
  assertError(await call('draft_images_list', { draftId: draft.id, revision: 1 }), 409); assert.equal((await data('draft_text_read', { draftId: draft.id, field: 'content' })).revision, 2);
  const template = await data('template_save', { name: 'UTF16 template', content: body });
  const part = await data('template_text_read', { templateId: template.template.id, limit: 4001 }); const tail = await data('template_text_read', { templateId: template.template.id, offset: part.nextOffset, limit: 32000 }); assert.equal(part.text + tail.text, body);
  assertError(await call('template_text_read', { templateId: template.template.id, offset: 4001 }), 400); assert.equal(f.state.calls.length, 0);
});

test('Studio summary metadata and Unicode text stay bounded without exposing private stored state', { timeout: 25000 }, async t => {
  const f = await fixture(t), draft = await f.service.operations.createDraft({ kind: 'article', title: '로컬'.repeat(40), content: '\ud800'.repeat(33000), imageIds: ['image_one', 'image_two'] });
  const stored = JSON.parse(f.db.prepare('SELECT payload FROM drafts WHERE id=?').get(draft.id).payload);
  Object.assign(stored, { uploads: { token: secret, path: f.galleryDir }, submissionId: secret, nonce: secret, providerResponse: { apiKey: secret } });
  stored.images[0].meta.apiKey = secret; stored.images[0].upload = { url: 'https://signed.example/image?token=' + secret }; stored.images[0].references = [{ path: f.galleryDir, apiKey: secret }];
  stored.images[0].resources[0].name = '한'.repeat(100); f.db.prepare('UPDATE drafts SET payload=?,error=? WHERE id=?').run(JSON.stringify(stored), secret, draft.id);
  const { data, call } = await connect(t, f.url); f.state.poison = true;
  for (const [name, args] of [['drafts_list', {}], ['draft_get', { draftId: draft.id }], ['draft_images_list', { draftId: draft.id, limit: 1 }], ['categories_list', {}], ['templates_list', {}]]) assertPublic(await data(name, args));
  const images = await data('draft_images_list', { draftId: draft.id, limit: 1 }); assert.equal(images.total, 2); assert.equal(images.hasMore, true); assert.equal(images.items[0].resourcesTruncated, true);
  const second = await data('draft_images_list', { draftId: draft.id, revision: 1, offset: 1, limit: 1 }); assert.equal(second.items[0].galleryId, 'image_two'); assert.equal(second.hasMore, false);
  const result = await call('draft_text_read', { draftId: draft.id, field: 'content', limit: 32000 }); assert.notEqual(result.isError, true, JSON.stringify(result)); assert.equal(result.structuredContent.data.text.length, 32000); assert.equal(result.structuredContent.data.total, 33000); assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent)) < 192500);
  assert.equal((await data('draft_get', { draftId: draft.id })).draft.hasError, true); assert.equal(f.state.calls.length, 0);
});

test('Studio local cached categories and immutable built-in templates make no remote request, and oversized text replies are rejected', { timeout: 20000 }, async t => {
  const f = await fixture(t), draft = await f.service.operations.createDraft({ kind: 'article', content: 'Original local source' }), { call, data } = await connect(t, f.url);
  f.db.prepare("DELETE FROM settings WHERE key='categories'").run(); const categories = await data('categories_list'); assert.deepEqual(categories.items, []); assert.equal(categories.total, 0);
  f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify(Array.from({ length: 103 }, (_, i) => ({ id: i + 1, name: 'Category ' + i }))));
  const legacy = await data('categories_list'); assert.equal(legacy.total, 103); assert.equal(legacy.items.length, 100); assert.equal(legacy.categoriesTruncated, true); assertPublic(legacy);
  const headers = await data('templates_list', { limit: 1 }); assert.equal(headers.items.length, 1); assert.equal(headers.items[0].builtin, true); assert.equal(Object.hasOwn(headers.items[0], 'content'), false); assertPublic(headers);
  const builtin = await data('template_text_read', { templateId: 'guide', limit: 20 }); assert.match(builtin.text, /^# /); assert.equal(builtin.hasMore, true);
  f.state.overlongText = true; assertError(await call('draft_text_read', { draftId: draft.id, field: 'content', revision: 1, limit: 20 }), 502);
  f.state.overlongText = false; const recovered = await data('draft_text_read', { draftId: draft.id, field: 'content', revision: 1, limit: 20 }); assert.equal(recovered.text, 'Original local sourc'); assert.equal(recovered.offset, 0); assert.equal(recovered.nextOffset, 20);
  assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.equal((await data('draft_get', { draftId: draft.id })).draft.revision, 1);
});

test('Studio schemas reject remote publishing, private state, wrong text selectors and oversized attachments before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...otherFlags, '--allow-studio-write']); assert.equal((await client.listTools()).tools.length, 124);
  const id = 'studio_' + randomUUID(), assetId = 'attachment_' + randomUUID();
  for (const [name, args] of [
    ['drafts_list', { limit: 101 }], ['draft_get', { draftId: '../drafts' }], ['draft_text_read', { draftId: id, field: 'positive' }], ['draft_text_read', { draftId: id, field: 'content', galleryId: 'image_one' }],
    ['draft_text_read', { draftId: id, field: 'content', limit: 32001 }], ['draft_text_read', { draftId: id, field: 'content', revision: 0 }], ['draft_images_list', { draftId: id, limit: 21 }],
    ['categories_list', { refresh: true }], ['templates_list', { content: true }], ['template_text_read', { templateId: '../template' }],
    ['draft_create', { kind: 'article', publish: true }], ['draft_create', { kind: 'article', remote: { id: 1 } }], ['draft_create', { kind: 'article', imageIds: ['image_one', 'image_one'] }], ['draft_create', { kind: 'article', title: '\ud800' }],
    ['draft_update', { draftId: id, revision: 1 }], ['draft_update', { draftId: id, revision: 1, images: [] }], ['draft_update', { draftId: id, revision: 1, state: 'submitted' }],
    ['draft_image_update', { draftId: id, revision: 1, galleryId: 'image_one' }], ['draft_image_update', { draftId: id, revision: 1, galleryId: 'image_one', meta: { apiKey: secret } }],
    ['draft_image_update', { draftId: id, revision: 1, galleryId: 'image_one', resources: [{ versionId: 11 }, { versionId: 11 }] }],
    ['draft_images_add', { draftId: id, revision: 1, imageIds: [] }], ['draft_cover_set', { draftId: id, revision: 1, imageId: '../file' }],
    ['draft_attachment_add', { draftId: id, revision: 1, name: '../notes.txt', base64: 'YQ==' }], ['draft_attachment_add', { draftId: id, revision: 1, name: 'notes.txt', base64: 'YQ' }],
    ['draft_attachment_add', { draftId: id, revision: 1, name: 'notes.exe', base64: 'YQ==' }], ['draft_attachment_add', { draftId: id, revision: 1, name: 'notes.txt', base64: Buffer.alloc(1048577).toString('base64') }],
    ['draft_attachment_remove', { draftId: id, assetId }], ['draft_duplicate', { draftId: id }], ['draft_remove', { draftId: id }], ['template_save', { name: ' ', content: 'Body' }], ['template_save', { name: 'Invalid body', content: '\ud800' }],
  ]) {
    const before = f.state.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i)); assert.equal(f.state.requests.length, before, 'invalid arguments never reach the Studio owner');
  }
  assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.deepEqual((await f.service.operations.listDrafts()).items, []);
});

test('Studio rejects wrong draft/asset ownership and invalid templates without consuming revisions or deleting bytes', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-studio-write']);
  const a = (await data('draft_create', { kind: 'article', title: 'Owner A', imageIds: ['image_one'] })).draft, b = (await data('draft_create', { kind: 'article', title: 'Owner B' })).draft;
  const bytes = Buffer.from('asset owner fixture'), attached = (await data('draft_attachment_add', { draftId: a.id, revision: 1, name: 'notes.txt', base64: bytes.toString('base64') })).draft, asset = attached.attachments[0];
  assertError(await call('draft_attachment_remove', { draftId: b.id, revision: 1, assetId: asset.id }), 404);
  assertError(await call('draft_attachment_remove', { draftId: a.id, revision: 1, assetId: asset.id }), 409);
  assertError(await call('draft_image_update', { draftId: a.id, revision: 2, galleryId: 'image_two', positive: 'Foreign staged image' }), 404);
  const absent = await call('draft_create', { kind: 'article', templateId: 'template_' + randomUUID() }); assert.equal(absent.isError, true); assert.ok([400, 404].includes(absent.structuredContent.error.status));
  assert.equal((await data('draft_get', { draftId: a.id })).draft.revision, 2); assert.equal((await data('draft_get', { draftId: b.id })).draft.revision, 1); assert.equal((await data('drafts_list')).total, 2);
  assert.deepEqual(await readFile(join(f.dataDir, 'studio-attachments', asset.id)), bytes); assert.equal(f.state.calls.length, 0);
});

test('Studio local image mutations retain the owner lock while Gallery snapshots are pending', { timeout: 25000 }, async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-studio-write']), draft = (await data('draft_create', { kind: 'article', title: 'Lock fixture' })).draft;
  const waiting = gate(); f.state.holdGallery = waiting; const pending = call('draft_images_add', { draftId: draft.id, revision: 1, imageIds: ['image_one'] }); await waiting.entered.promise;
  assertError(await call('draft_update', { draftId: draft.id, revision: 1, title: 'Concurrent edit' }), 409);
  assertError(await call('draft_remove', { draftId: draft.id, revision: 1 }), 409); waiting.release.resolve(); f.state.holdGallery = null;
  const result = await pending; assert.notEqual(result.isError, true, JSON.stringify(result)); assert.equal(result.structuredContent.data.draft.revision, 2); assert.equal(result.structuredContent.data.draft.imageCount, 1); assert.equal(result.structuredContent.data.draft.title, 'Lock fixture'); assert.equal(f.state.calls.length, 0);
});

test('Studio canceling an admitted edit during Gallery preparation preserves exactly one durable local commit', { timeout: 25000 }, async t => {
  const f = await fixture(t), draft = await f.service.operations.createDraft({ kind: 'article', title: 'Accepted snapshot fixture' }), { call, data, errors } = await connect(t, f.url, ['--allow-studio-write']);
  const waiting = gate(); f.state.holdGallery = waiting; const controller = new AbortController();
  const pending = call('draft_images_add', { draftId: draft.id, revision: 1, imageIds: ['image_one'] }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); await waiting.entered.promise; controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  assert.equal((await data('draft_get', { draftId: draft.id })).draft.revision, 1); waiting.release.resolve(); f.state.holdGallery = null;
  let recovered;
  for (let attempt = 0; attempt < 200; attempt++) { recovered = await data('draft_get', { draftId: draft.id }); if (recovered.draft.revision === 2) break; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.equal(recovered.draft.revision, 2); assert.equal(recovered.draft.imageCount, 1); await f.reopen(); assert.equal((await data('draft_get', { draftId: draft.id })).draft.revision, 2);
  assert.equal(f.state.galleryReads.length, 1); assert.equal(f.state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/images')).length, 1); assert.equal(f.state.calls.length, 0); assert.deepEqual(errors, []);
});

test('Studio lost local create replies and canceled admitted edits recover committed state without automatic replay', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, ['--allow-studio-write']); f.state.failCreateReply = true;
  const lost = await call('draft_create', { kind: 'article', title: 'Committed Studio fixture' }); assertError(lost, 502); assert.match(JSON.stringify(lost), /drafts_list|draft_get/);
  const recovered = await data('drafts_list', { q: 'Committed Studio' }); assert.equal(recovered.total, 1); const id = recovered.items[0].id;
  assert.equal(f.state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/drafts')).length, 1);
  f.state.holdWriteReply = true; const controller = new AbortController(), pending = call('draft_update', { draftId: id, revision: 1, title: 'Admitted local edit' }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); const accepted = await f.state.accepted.promise; assert.equal(accepted.draft.revision, 2); controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise;
  const latest = await data('draft_get', { draftId: id }); assert.equal(latest.draft.title, 'Admitted local edit'); assert.equal(latest.draft.revision, 2); await f.reopen(); assert.equal((await data('draft_get', { draftId: id })).draft.revision, 2);
  assert.equal(f.state.requests.filter(request => request.method === 'POST' && request.path.endsWith('/' + id)).length, 1); assert.equal(f.state.calls.length, 0); assert.deepEqual(errors, []);
});
