import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import * as z from 'zod/v4';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { createStudioEditingTools } from '../mcp/studio-editing-tools.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url)), cwd = fileURLToPath(new URL('../', import.meta.url));
const secret = 'studio-editing-private-token', draftId = 'studio_' + randomUUID();
const edits = ['draft_images_reorder', 'draft_image_remove', 'draft_import'], refresh = 'categories_refresh', read = 'draft_export_read';
const resource = () => ({ versionId: 11, type: 'lora', weight: 0.75, included: true, name: 'Selected resource', versionName: 'v1' });
const document = patch => ({ format: 'awiw-web-studio-v1', kind: 'article', title: 'Portable guide', detail: 'Description', content: '# Guide 🌿\nAuthored text.',
  tags: ['workflow'], rating: 'PG13', images: [{ galleryId: 'image_one', positive: 'Edited positive', negative: 'Edited negative', hideMeta: true,
    resources: [resource()] }], coverId: 'image_one', category: { id: 9, name: 'tutorial' }, modelVersionId: 11, ...patch });
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /studio-editing-private-token|private-gallery|signed\.example|"(?:path|apiKey|raw|previewHtml|uploads|meta|filename|downloadUrl)":/);
const assertError = (reply, status) => { assert.equal(reply.isError, true); if (status !== undefined) assert.equal(reply.structuredContent.error.status, status); publicOnly(reply); };
const find = (tools, suffix) => { const tool = tools.find(tool => tool.name === 'awiw_civitai_studio_' + suffix); assert.ok(tool, suffix); return tool; };
const unsupported = error => error.statusCode === 502;

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-studio-editing-'))), dataDir = join(base, 'state'), galleryDir = join(base, 'private-gallery');
  await mkdir(galleryDir); const files = new Map();
  for (const id of ['image_one', 'image_two', 'image_three']) { const path = join(galleryDir, id + '.png'); await writeFile(path, Buffer.from('isolated pixels ' + id)); files.set(id, path); }
  const state = { requests: [], provider: [], galleryReads: [], poison: false, dropNext: null, badExport: null, failRefresh: false };
  const gallery = { async detail(id) {
    state.galleryReads.push(id); if (!files.has(id)) throw Object.assign(new Error(secret), { statusCode: 404 });
    return { id, file: id + '.png', path: files.get(id), mediaType: 'image', width: 512, height: 768, size: 30,
      modified: '2026-10-02T00:00:00Z', metadata: { positive: id + ' original positive', negative: 'original negative',
        parameters: [{ label: 'Steps', value: 20 }, { label: 'Seed', value: 123 }], references: [{ versionId: 11, kind: 'lora', name: 'Gallery resource', apiKey: secret }] },
      originalMetadata: { raw: { metadata: JSON.stringify({ sampler: 'Euler', apiKey: secret, path: files.get(id) }) } } };
  } };
  const options = { dataDir, galleryProvider: () => gallery, tokenProvider: () => secret,
    client: { async request(path) {
      state.provider.push(path); assert.equal(path.split('?')[0], '/api/trpc/tag.getAll');
      const value = JSON.parse(new URL(path, 'https://fixture.invalid').searchParams.get('input'));
      assert.deepEqual(value, { json: { categories: true, entityType: ['Article'], unlisted: false, limit: 100 } });
      if (state.failRefresh) throw Object.assign(new Error(secret), { statusCode: 502 });
      return { result: { data: { json: [{ id: 12, name: 'Workflow', apiKey: secret }] } } };
    } }, fetchImpl() { assert.fail('Local editing tools cannot fetch or upload media.'); } };
  let service = await createCivitaiStudioService(options);
  const db = new DatabaseSync(join(dataDir, 'studio.sqlite3'));
  db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{ id: 9, name: 'tutorial' }]));
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), path: galleryDir, apiKey: secret,
      raw: { secret }, previewHtml: secret, uploads: { url: 'https://signed.example/?token=' + secret }, downloadUrl: secret } : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : {};
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body });
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(value)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!result) return send({ error: secret }, 404);
      assert.equal(result.file, undefined);
      if (state.dropNext && url.pathname.endsWith(state.dropNext)) { state.dropNext = null; res.destroy(); return; }
      const output = state.badExport && url.pathname.endsWith('/export') ? { ...result.data, ...state.badExport } : result.data;
      send(state.poison ? poison(output) : output, result.status ?? 200);
    } catch (error) { send({ error: { message: secret, path: galleryDir, apiKey: secret } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    const child = relative(await realpath(tmpdir()), await realpath(base)); assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(base, { recursive: true, force: true }); });
  return { base, dataDir, files, db, state, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async restart() { await service.close(); service = await createCivitaiStudioService(options); },
    stored(id) { return JSON.parse(db.prepare('SELECT payload FROM drafts WHERE id=?').get(id).payload); } };
}

async function connect(t, url, flags = ['--allow-studio-write', '--allow-studio-refresh'], mode = 'legacy') {
  const client = new Client({ name: 'awiw-studio-editing-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { await client.close(); assert.equal(stderr, ''); }); await client.connect(transport);
  const call = (suffix, input = {}) => client.callTool({ name: 'awiw_civitai_studio_' + suffix, arguments: input });
  const data = async (suffix, input) => { const reply = await call(suffix, input); assert.notEqual(reply.isError, true, JSON.stringify(reply)); publicOnly(reply); return reply.structuredContent.data; };
  return { client, call, data };
}

test('editing tools use independent literal grants, strict portable schemas and named routes without discovery side effects', async () => {
  let calls = 0; const http = { request() { calls++; assert.fail('Unexpected backend request.'); } };
  assert.deepEqual(createStudioEditingTools(http).map(tool => tool.name), ['awiw_civitai_studio_' + read]);
  for (const value of [false, 'true', 1, null, {}, []]) assert.equal(createStudioEditingTools(http, { allowStudioWrite: value, allowStudioRefresh: value }).length, 1);
  assert.equal(createStudioEditingTools(http, { allowStudioSubmit: true, allowCivitaiUpdatesRefresh: true, allowSettingsWrite: true }).length, 1);
  const tools = createStudioEditingTools(http, { allowStudioWrite: true, allowStudioRefresh: true });
  assert.deepEqual(tools.map(tool => tool.name), [read, ...edits, refresh].map(name => 'awiw_civitai_studio_' + name));
  for (const tool of tools) { const schema = z.toJSONSchema(tool.inputSchema); assert.equal(schema.additionalProperties, false); }
  const importSchema = z.toJSONSchema(find(tools, 'draft_import').inputSchema).properties.document;
  assert.equal(importSchema.additionalProperties, false); assert.equal(importSchema.properties.images.items.additionalProperties, false);
  assert.equal(importSchema.required.length, 11); assert.equal(find(tools, 'draft_import').annotations.idempotentHint, false);
  assert.match(find(tools, read).description, /not a full backup/); assert.match(find(tools, 'draft_image_remove').description, /Does not rewrite/);
  assert.equal(find(tools, refresh).annotations.openWorldHint, true); assert.equal(calls, 0);
});

test('portable imports reject metadata, paths, missing fields, duplicate IDs and byte-overflow before any HTTP write', async () => {
  let calls = 0; const tools = createStudioEditingTools({ async request() { calls++; return {}; } }, { allowStudioWrite: true, allowStudioRefresh: true });
  const badDocuments = [document({ format: 'other' }), document({ title: 'a'.repeat(101) }), document({ kind: 'images', tags: Array(6).fill('tag') }),
    document({ content: '\ud800' }), document({ detail: 'bad\0' }), document({ tags: ['bad\n'] }),
    document({ category: { id: 9, name: '' } }), document({ category: { id: 9, name: '   ' } }),
    document({ media: secret }), document({ remote: { id: 1 } }),
    document({ images: [{ ...document().images[0], name: 'private.png' }] }), document({ images: [{ ...document().images[0], meta: { seed: 1 } }] }),
    document({ images: [{ ...document().images[0], resources: [{ ...resource(), apiKey: secret }] }] }),
    document({ images: [document().images[0], document().images[0]] }), document({ coverId: 'unattached' }), document({ content: '한'.repeat(349600) })];
  const missing = document(); delete missing.category; badDocuments.push(missing);
  for (const doc of badDocuments) await assert.rejects(find(tools, 'draft_import').execute({ document: doc }));
  for (const [suffix, input] of [[read, { draftId, offset: 1 }], [read, { draftId, limit: 16001 }], [read, { draftId: draftId + '\n' }],
    ['draft_images_reorder', { draftId, revision: 1, imageIds: ['image_one', 'image_one'] }],
    ['draft_image_remove', { draftId, revision: 1, galleryId: '../image' }], [refresh, { url: 'https://other.invalid' }]])
    await assert.rejects(find(tools, suffix).execute(input));
  assert.equal(calls, 0);
});

test('export projection rejects source mixing, malformed page boundaries and oversized chunks instead of truncating text', async () => {
  const text = JSON.stringify(document()), response = { draftId, revision: 1, format: 'awiw-web-studio-v1', offset: 0, nextOffset: text.length,
    total: text.length, hasMore: false, text, omitted: { generationMetadata: true, media: true, attachments: true, remoteState: true }, importRequiresRegisteredGallery: true };
  let value; const tools = createStudioEditingTools({ async request() { return value; } });
  for (const patch of [{ draftId: 'studio_' + randomUUID() }, { revision: 0 }, { format: 'other' }, { offset: 1 }, { nextOffset: text.length - 1 },
    { total: 1048577 }, { hasMore: true }, { text: '\ud800' }, { text: 'x'.repeat(8001) }, { omitted: {} }, { importRequiresRegisteredGallery: false }]) {
    value = { ...response, ...patch }; await assert.rejects(find(tools, read).execute({ draftId }), unsupported);
  }
  value = { ...response, revision: 2 }; await assert.rejects(find(tools, read).execute({ draftId, revision: 1 }), unsupported);
  value = { ...response, path: secret, raw: secret }; assert.deepEqual(await find(tools, read).execute({ draftId }), response);
  value = { ...response, text: '🌿', nextOffset: 2, total: 2 }; assert.equal((await find(tools, read).execute({ draftId, limit: 1 })).text, '🌿');
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]])
  test(`official ${era} SDK reorders, removes, exports and imports real isolated SQLite drafts with durable revision checks`, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, undefined, mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
    assert.equal((await client.listTools()).tools.length, 98); assert.equal(f.state.requests.length, 0);
    let source = await f.service.operations.createDraft({ kind: 'article', title: 'Portable source', content: '# Guide 🌿\n![one](gallery:image_one)', imageIds: ['image_one', 'image_two'] });
    source = await f.service.operations.saveDraft({ draftId: source.id, revision: source.revision, detail: 'Original detail', tags: ['workflow'], rating: 'PG13',
      coverId: 'image_one', category: { id: 9, name: 'tutorial' }, modelVersionId: 11 });
    source = await f.service.operations.saveDraft({ draftId: source.id, revision: source.revision,
      imageUpdate: { galleryId: 'image_one', positive: 'Edited positive', negative: 'Edited negative', hideMeta: true, resources: [resource()] } });
    source = await f.service.operations.addDraftAttachment({ draftId: source.id, revision: source.revision, name: 'guide.txt', base64: Buffer.from('original attachment').toString('base64') });
    const before = f.stored(source.id), originals = await Promise.all([...f.files.values()].map(path => readFile(path)));
    f.state.poison = true;
    const reordered = await data('draft_images_reorder', { draftId: source.id, revision: source.revision, imageIds: ['image_two', 'image_one'] });
    assert.equal(reordered.draft.revision, source.revision + 1); assert.equal(reordered.draft.attachmentCount, 1);
    const savedOrder = f.stored(source.id); assert.deepEqual(savedOrder.images.map(image => image.galleryId), ['image_two', 'image_one']);
    assert.deepEqual(savedOrder.images[1], before.images[0]); assert.equal(savedOrder.content, before.content);
    assertError(await call('draft_images_reorder', { draftId: source.id, revision: source.revision, imageIds: ['image_one', 'image_two'] }), 409);
    assertError(await call('draft_images_reorder', { draftId: source.id, revision: reordered.draft.revision, imageIds: ['image_one'] }), 400);
    const removed = await data('draft_image_remove', { draftId: source.id, revision: reordered.draft.revision, galleryId: 'image_one' });
    assert.equal(removed.draft.coverId, ''); assert.equal(removed.draft.imageCount, 1); assert.equal(removed.draft.attachmentCount, 1);
    const afterRemove = f.stored(source.id); assert.equal(afterRemove.content, before.content); assert.deepEqual(afterRemove.images[0], before.images[1]);
    assertError(await call('draft_image_remove', { draftId: source.id, revision: removed.draft.revision, galleryId: 'image_one' }), 404);
    const exported = await data(read, { draftId: source.id, limit: 16000 }), portable = JSON.parse(exported.text);
    assert.equal(exported.hasMore, false); assert.equal(portable.images[0].galleryId, 'image_two');
    assert.equal(Object.hasOwn(portable.images[0], 'meta'), false); assert.equal(Object.hasOwn(portable.images[0], 'name'), false);
    assert.equal(Object.hasOwn(portable, 'attachments'), false); assert.equal(Object.hasOwn(portable, 'remote'), false);
    const imported = await data('draft_import', { document: portable }); assert.equal(imported.draft.revision, 2); assert.notEqual(imported.draft.id, source.id);
    assert.equal(imported.draft.category, null); assert.equal(imported.draft.state, 'local'); assert.equal(imported.draft.attachmentCount, 0);
    const savedImport = f.stored(imported.draft.id); assert.equal(savedImport.content, portable.content); assert.deepEqual(savedImport.uploads, {});
    assert.equal(savedImport.images[0].upload, null); assert.deepEqual(savedImport.images[0].meta, before.images[1].meta);
    await f.restart(); assert.deepEqual(f.stored(source.id).images.map(image => image.galleryId), ['image_two']);
    assert.equal((await data('draft_get', { draftId: imported.draft.id })).draft.revision, 2);
    assert.deepEqual(await Promise.all([...f.files.values()].map(path => readFile(path))), originals);
    assert.deepEqual(await readFile(join(f.dataDir, 'studio-attachments', source.attachments[0].id)), Buffer.from('original attachment'));
    assert.equal(f.state.provider.length, 0);
  });

test('official SDK scope discovery separates category refresh from every local-write, submission and update grant', async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, []), write = await connect(t, f.url, ['--allow-studio-write']),
    refreshOnly = await connect(t, f.url, ['--allow-studio-refresh']);
  assert.equal((await defaults.client.listTools()).tools.length, 81); assert.equal((await write.client.listTools()).tools.length, 97);
  const refreshTools = (await refreshOnly.client.listTools()).tools; assert.equal(refreshTools.length, 82);
  for (const suffix of edits) assert.equal(refreshTools.some(tool => tool.name === 'awiw_civitai_studio_' + suffix), false);
  assert.equal((await write.client.listTools()).tools.some(tool => tool.name === 'awiw_civitai_studio_' + refresh), false);
  const other = await connect(t, f.url, Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-studio-refresh'));
  assert.equal((await other.client.listTools()).tools.length, 154);
  assert.equal((await other.client.listTools()).tools.some(tool => tool.name === 'awiw_civitai_studio_' + refresh), false);
  const all = await connect(t, f.url, Object.keys(MCP_SCOPE_FLAGS)); assert.equal((await all.client.listTools()).tools.length, 155);
  assert.equal(f.state.requests.length, 0); assert.equal(f.state.provider.length, 0); assert.equal(f.state.galleryReads.length, 0);
});

test('category refresh uses only the fixed provider query, persists its cache and leaves drafts untouched on provider failure', async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url, ['--allow-studio-refresh']);
  const original = await f.service.operations.createDraft({ kind: 'article', title: 'Existing draft' });
  assert.equal((await data('categories_list')).items[0].id, 9); assert.equal(f.state.provider.length, 0);
  f.state.poison = true; const refreshed = await data(refresh); assert.deepEqual(refreshed.items, [{ id: 12, name: 'workflow' }]);
  assert.equal(f.state.provider.length, 1); assert.deepEqual(f.stored(original.id).images, []);
  await f.restart(); assert.deepEqual((await data('categories_list')).items, refreshed.items);
  f.state.failRefresh = true; assertError(await call(refresh), 502); assert.deepEqual((await data('categories_list')).items, refreshed.items);
  assert.equal(f.stored(original.id).revision, 1);
});

test('export pins each exact JSON chunk and preserves surrogate boundaries while rejecting draft edits and malformed replies', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  const draft = await f.service.operations.createDraft({ kind: 'article', title: 'Unicode export', content: 'Before 🌿 after' });
  const complete = await data(read, { draftId: draft.id, limit: 16000 }), split = complete.text.indexOf('🌿') + 1;
  const first = await data(read, { draftId: draft.id, limit: split }); assert.equal(first.text.length, split + 1); assert.equal(first.text.isWellFormed(), true);
  const continuation = await data(read, { draftId: draft.id, offset: first.nextOffset, revision: first.revision, limit: 16000 });
  assert.equal(first.text + continuation.text, complete.text);
  assertError(await call(read, { draftId: draft.id, offset: split, revision: first.revision }), 400);
  await f.service.operations.saveDraft({ draftId: draft.id, revision: draft.revision, content: 'Changed body' });
  assertError(await call(read, { draftId: draft.id, offset: first.nextOffset, revision: first.revision }), 409);
  f.state.badExport = { text: 'x'.repeat(8001) }; assertError(await call(read, { draftId: draft.id }), 502);
  f.state.badExport = { draftId: 'studio_' + randomUUID() }; assertError(await call(read, { draftId: draft.id }), 502);
});

test('genuine owner imports validate registered Gallery references and clear previous remote state without accepting private export fields', async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url);
  const source = await f.service.operations.createDraft({ kind: 'article', title: 'Remote source', imageIds: ['image_one'] });
  const saved = f.stored(source.id); Object.assign(saved, { remote: { id: 99, status: 'Draft' }, uploads: { image_one: { uuid: secret } },
    submissionId: secret, submissionReview: { nonce: secret } }); saved.images[0].upload = { uuid: secret, url: secret };
  f.db.prepare("UPDATE drafts SET payload=?,state='submitted' WHERE id=?").run(JSON.stringify(saved), source.id);
  const exported = await data(read, { draftId: source.id, limit: 16000 }), portable = JSON.parse(exported.text);
  publicOnly(portable); const imported = await data('draft_import', { document: portable }), next = f.stored(imported.draft.id);
  assert.equal(next.remote, null); assert.deepEqual(next.uploads, {}); assert.equal(next.images[0].upload, null);
  assert.equal(next.images[0].hideApplied, false); assert.deepEqual(next.images[0].resourcesApplied, []);
  assert.equal(Object.hasOwn(next, 'submissionId'), false); assert.equal(next.revision, 2);
  const bad = document({ images: [{ ...document().images[0], galleryId: 'unregistered' }], coverId: 'unregistered' });
  assertError(await call('draft_import', { document: bad }), 404); assert.equal((await data('drafts_list')).total, 2);
  const before = f.state.requests.length;
  for (const [suffix, input] of [['draft_import', { document: { ...portable, remote: { id: 99 } } }],
    ['draft_import', { document: { ...portable, images: [{ ...portable.images[0], meta: { seed: 1 } }] } }],
    ['draft_images_reorder', { draftId: source.id, revision: 1, imageIds: ['image_one'], path: f.base }],
    [refresh, { token: secret }], [read, { draftId: source.id, offset: 1 }]]) assertError(await call(suffix, input));
  assert.equal(f.state.requests.length, before); assert.equal(f.state.provider.length, 0);
});

test('a lost accepted nonidempotent import reply is recovered from persisted drafts without an automatic retry', async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url); f.state.dropNext = '/import';
  const lost = await call('draft_import', { document: document() }); assertError(lost); assert.match(lost.structuredContent.error.message, /drafts_list|draft_get/);
  const found = await data('drafts_list', { q: 'Portable guide' }); assert.equal(found.total, 1);
  await f.restart(); const recovered = await data('draft_get', { draftId: found.items[0].id }); assert.equal(recovered.draft.revision, 2);
  assert.equal(f.state.requests.filter(request => request.path.endsWith('/import')).length, 1); assert.equal(f.state.provider.length, 0);
});
