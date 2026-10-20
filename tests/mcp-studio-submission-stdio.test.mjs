import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { mkdtemp, mkdir, open, readFile, writeFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { createCivitaiClient } from '../backend/civitai-client.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const previousFlags = ['--allow-workflow-write', '--allow-execution', '--allow-task-control', '--allow-runtime-control', '--allow-settings-write', '--allow-model-downloads', '--allow-civitai-downloads', '--allow-curate-write', '--allow-studio-write'];
const remoteFlag = '--allow-studio-submit';
const remoteWrites = ['draft_review', 'draft_submit', 'draft_recover'];
const storage = 'https://0123456789abcdef0123456789abcdef.r2.cloudflarestorage.com';
const secret = 'studio-submission-protocol-fixture-secret';
const trpc = value => ({ result: { data: { json: value } } });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred() });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

async function fixture(t, { extraImages = 0, realClient = false } = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-mcp-studio-submission-'))), dataDir = join(base, 'state'), galleryDir = join(base, 'private-gallery');
  await mkdir(galleryDir); const files = new Map();
  for (const id of ['image_one', 'image_two', ...Array.from({ length: extraImages }, (_, i) => 'image_extra_' + i)]) {
    const file = join(galleryDir, id + '.png'); await writeFile(file, Buffer.from('reviewed isolated Gallery pixels ' + id)); files.set(id, file);
  }
  const state = { calls: [], puts: [], requests: [], galleryReads: [], events: [], remote: new Map(), noToken: false, poison: false,
    holdCreate: null, holdPut: null, holdRecover: null, createError: false, metadataError: false, completionError: false, recoveryOverride: null,
    loseReply: null, disconnected: deferred(), recoveryFinished: deferred(), uploadIndex: 0, token: secret, accountId: 17 };
  const gallery = {
    async detail(id) {
      assert.ok(files.has(id)); const bytes = await readFile(files.get(id));
      return { id, file: id + '.png', mediaType: 'image', width: 512, height: 768, size: bytes.length, modified: '2026-10-02T00:00:00Z',
        metadata: { positive: id + ' landscape prompt', negative: 'fixture negative prompt', parameters: [{ label: 'Steps', value: 20 }],
          references: [{ versionId: 11, kind: 'lora', name: 'Fixture resource' }] }, originalMetadata: { raw: { metadata: JSON.stringify({ apiKey: secret, sampler: 'Euler' }) } } };
    },
    async handle(request) {
      const id = request.path.split('/')[4]; state.galleryReads.push(id); assert.ok(files.has(id));
      return { file: { handle: await open(files.get(id)), mime: 'image/png' } };
    },
  };
  const client = { async request(route, request = {}) {
    state.calls.push({ route, method: request.method ?? 'GET', body: request.body, signal: request.signal });
    if (route === '/api/trpc/user.getSelfStatus') return trpc({ id: state.accountId });
    if (route === '/api/v1/image-upload') { state.uploadIndex++; return { id: randomUUID(), uploadURL: storage + '/civitai-prod/images/' + state.uploadIndex + '?X-Amz-Signature=' + 'a'.repeat(64) }; }
    if (route === '/api/trpc/post.createWithImages' || route === '/api/trpc/article.upsert') {
      const body = request.body.json, article = route.endsWith('article.upsert'), id = body.id ?? (article ? 71 : 41);
      const remote = article ? { ...body, id, userId: state.accountId, status: 'Draft', publishedAt: null } : { ...body, id, user: { id: state.accountId }, modelVersionId: body.modelVersionId ?? null, published: false, publishedAt: null, images: body.images.map((image, i) => ({ id: 100 + i, index: i, type: 'image', url: image.url, resourceHelper: [] })) };
      state.remote.set(id, remote); if (state.holdCreate) { state.holdCreate.entered.resolve(request); await state.holdCreate.release.promise; }
      if (state.createError) { state.createError = false; throw new Error('Unconfirmed create ' + secret); }
      return trpc(article ? { id, status: 'Draft', publishedAt: null } : { id, imageIds: remote.images.map(image => image.id), publishedAt: null });
    }
    if (route === '/api/trpc/post.updateImage' || route === '/api/trpc/post.addResourceToImage') {
      if (state.metadataError) { state.metadataError = false; throw new Error('Metadata response lost ' + secret); }
      return trpc(route.endsWith('post.updateImage') ? null : [{ id: 1 }]);
    }
    if (route === '/api/upload') {
      const name = decodeURIComponent(request.body.filename), key = 'default/123/' + name;
      return { bucket: 'civitai-prod', key, uploadId: 'fixture_upload', backend: 'default', chunkSize: 5 * 1024 * 1024,
        urls: [{ partNumber: 1, url: storage + '/civitai-prod/' + key + '?uploadId=fixture_upload&partNumber=1&X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Signature=' + 'a'.repeat(64) }] };
    }
    if (route === '/api/upload/complete') {
      if (state.completionError) { state.completionError = false; throw new Error('Attachment completion unknown ' + secret); }
      return storage + '/civitai-prod/' + request.body.key;
    }
    if (route.startsWith('/api/trpc/article.getById?') || route.startsWith('/api/trpc/post.getEdit?')) {
      if (state.holdRecover) { state.holdRecover.entered.resolve(request); await state.holdRecover.release.promise; }
      const id = JSON.parse(new URL(route, 'https://fixture.test').searchParams.get('input')).json.id;
      return trpc(state.recoveryOverride ?? state.remote.get(id));
    }
    throw new Error('Unexpected remote Studio request ' + route + ' ' + secret);
  } };
  const tokenProvider = () => state.noToken ? '' : state.token;
  const ownerClient = realClient ? createCivitaiClient({ tokenProvider, async fetchImpl(url, request) {
    const parsed = new URL(url); assert.equal(parsed.origin, 'https://civitai.com');
    const result = await client.request(parsed.pathname + parsed.search, { method: request.method, body: request.body ? JSON.parse(request.body) : undefined, signal: request.signal });
    return new Response(JSON.stringify(result), { headers: { 'Content-Type': 'application/json' } });
  } }) : client;
  const options = { dataDir, client: ownerClient, galleryProvider: () => gallery, tokenProvider, onActivity: event => state.events.push(event),
    async fetchImpl(url, request) {
      state.puts.push({ url, ...request }); if (state.holdPut) {
        state.holdPut.entered.resolve(request); await new Promise((resolve, reject) => {
          const abort = () => reject(Object.assign(new Error('Storage cancelled ' + secret), { statusCode: 499 }));
          if (request.signal.aborted) return abort(); request.signal.addEventListener('abort', abort, { once: true });
          void state.holdPut.release.promise.then(() => { request.signal.removeEventListener('abort', abort); resolve(); });
        });
      }
      return new Response(null, { headers: { etag: '"fixture-part"' } });
    } };
  let service = await createCivitaiStudioService(options); const db = new DatabaseSync(join(dataDir, 'studio.sqlite3'));
  const poison = value => Array.isArray(value) ? value.map(poison) : value && typeof value === 'object'
    ? { ...Object.fromEntries(Object.entries(value).map(([key, item]) => [key, poison(item)])), apiKey: secret, path: galleryDir,
      signedUrl: storage + '/private?token=' + secret, content: secret, positive: secret, negative: secret, meta: { apiKey: secret }, uploads: { uuid: secret }, error: secret } : value;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = raw ? JSON.parse(raw) : undefined;
    state.requests.push({ method: req.method, path: url.pathname, query: Object.fromEntries(url.searchParams), body, marker: req.headers['x-awiw-request'] });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };
    try {
      const result = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body, signal: controller.signal });
      if (!result) return json({ error: secret }, 404); assert.equal(result.file, undefined);
      if (state.loseReply && url.pathname.endsWith('/' + state.loseReply)) { state.loseReply = null; res.setHeader('Connection', 'close'); return json({ error: { message: secret } }, 502); }
      json(state.poison ? poison(result.data) : result.data, result.status ?? 200);
    } catch (error) { if (!res.destroyed) res.setHeader('Connection', 'close'); json({ error: { message: error.message, apiKey: secret, path: galleryDir } }, error.statusCode ?? 500); }
    finally { if (url.pathname.endsWith('/recover')) state.recoveryFinished.resolve(); }
  });
  await listenForFetch(server);
  t.after(async () => {
    state.holdCreate?.release.resolve(); state.holdPut?.release.resolve(); state.holdRecover?.release.resolve();
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    const child = relative(await realpath(tmpdir()), base); assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { base, dataDir, files, state, db, url: `http://127.0.0.1:${server.address().port}`, get service() { return service; },
    async reopen() { await service.close(); service = await createCivitaiStudioService(options); } };
}

async function connect(t, url, flags = [], mode = 'legacy') {
  const client = new Client({ name: 'awiw-studio-submission-protocol-fixture', version: '1' }, { versionNegotiation: { mode } });
  const errors = []; client.onerror = error => errors.push(error);
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, '--timeout-ms', '10000', ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += chunk; }); t.after(async () => client.close()); await client.connect(transport);
  const call = (name, args = {}, options) => client.callTool({ name: 'awiw_civitai_studio_' + name, arguments: args }, options);
  const data = async (name, args) => { const result = await call(name, args); assert.notEqual(result.isError, true, JSON.stringify(result)); return result.structuredContent.data; };
  return { client, call, data, errors, stderr: () => stderr };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /studio-submission-protocol-fixture-secret|cloudflarestorage|private-gallery|"(?:path|signedUrl|apiKey|content|positive|negative|meta|uploads|error)":/); }
function assertError(result, status) { assert.equal(result.isError, true); assert.equal(result.structuredContent.error.status, status); assert.doesNotMatch(JSON.stringify(result), /studio-submission-protocol-fixture-secret|private-gallery|cloudflarestorage/); }

const submissionInput = review => ({ draftId: review.draftId, revision: review.revision, nonce: review.nonce, payloadDigest: review.payloadDigest });
const rowHash = f => digest(Buffer.from(JSON.stringify(f.db.prepare('SELECT * FROM drafts ORDER BY id').all())));
const providerWrites = f => f.state.calls.filter(call => call.method !== 'GET');
async function imageDraft(f) {
  let draft = await f.service.operations.createDraft({ kind: 'images', title: 'Reviewed image fixture', imageIds: ['image_one', 'image_two'] });
  return f.service.operations.saveDraft({ draftId: draft.id, revision: draft.revision, detail: 'Description', tags: ['fixture'], images: draft.images.map((image, i) => ({ galleryId: image.galleryId, hideMeta: i === 0 })) });
}
async function waitState(data, draftId, wanted) {
  let value;
  for (let attempt = 0; attempt < 200; attempt++) { value = await data('submission_read', { draftId }); if (value.state === wanted && !value.busy) return value; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('Studio did not settle to ' + wanted + ': ' + JSON.stringify(value));
}

for (const flags of [[], ['--allow-studio-write'], previousFlags]) {
  test(`remote Studio writes require their independent scope with ${flags.join(' ') || 'default scopes'}`, { timeout: 20000 }, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, flags), tools = (await client.listTools()).tools;
    assert.equal(tools.length, flags.length === 0 ? 81 : flags.length === 1 ? 97 : 124); assert.equal(f.state.requests.length, 0);
    const statusTool = tools.find(tool => tool.name === 'awiw_civitai_studio_submission_read'); assert.ok(statusTool);
    assert.deepEqual(statusTool.annotations, { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false });
    for (const name of remoteWrites) {
      assert.equal(tools.some(tool => tool.name === 'awiw_civitai_studio_' + name), false);
      await call(name, { draftId: 'studio_' + randomUUID(), revision: 1 }).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /tool|found|available/i));
    }
    assert.equal(f.state.requests.length, 0); const draft = await f.service.operations.createDraft({ kind: 'article', title: 'Status fixture', content: 'Local body' }), before = rowHash(f);
    const status = await data('submission_read', { draftId: draft.id }); assert.equal(status.draftId, draft.id); assert.equal(status.state, 'local'); assert.equal(status.nextAction, 'review'); assertPublic(status);
    assert.equal(rowHash(f), before); assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.equal(f.db.prepare('SELECT count(*) AS n FROM reviews').get().n, 0);
  });
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`Studio exact reviewed unpublished image and article submissions use ${era} official SDK stdio`, { timeout: 30000 }, async t => {
    const f = await fixture(t), { client, data, call, errors, stderr } = await connect(t, f.url, [remoteFlag], mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0'); const tools = (await client.listTools()).tools; assert.equal(tools.length, 84);
    assert.equal(tools.some(tool => tool.name === 'awiw_civitai_studio_draft_create'), false);
    assert.equal(tools.find(tool => tool.name.endsWith('_draft_review')).annotations.openWorldHint, false);
    assert.equal(tools.find(tool => tool.name.endsWith('_draft_submit')).annotations.idempotentHint, true);
    assert.equal(tools.find(tool => tool.name.endsWith('_draft_submit')).annotations.openWorldHint, true);
    const draft = await imageDraft(f), reviewed = await data('draft_review', { draftId: draft.id, revision: draft.revision }), receipt = reviewed.review;
    assert.equal(receipt.credentialBound, true); assert.equal(receipt.publish, false); assert.equal(receipt.destination, 'Civitai unpublished draft'); assert.equal(receipt.imageCount, 2); assert.equal(receipt.contentLength, 0);
    assert.match(receipt.nonce, /^[a-f0-9]{48}$/); assert.match(receipt.payloadDigest, /^[a-f0-9]{64}$/); assert.deepEqual(reviewed.images.map(image => image.galleryId), ['image_one', 'image_two']); assert.deepEqual(reviewed.images[0].resourceVersionIds, [11]);
    assert.equal(f.state.calls.length, 0); assert.equal(f.state.puts.length, 0); assertPublic(reviewed);
    await f.reopen(); const complete = await data('draft_submit', submissionInput(receipt)); assert.equal(complete.state, 'submitted'); assert.equal(complete.nextAction, 'complete'); assert.equal(complete.remote.id, 41); assert.equal(complete.remote.pageUrl, 'https://civitai.com/posts/41'); assert.equal(complete.remote.unpublished, true);
    assert.deepEqual(complete.progress, { imagesRequired: 2, imagesUploaded: 2, imagesMetadataComplete: 2, attachmentsRequired: 0, attachmentsUploaded: 0 }); assertPublic(complete);
    const payload = f.state.calls.find(call => call.route === '/api/trpc/post.createWithImages').body.json; assert.equal(payload.publish, false); assert.equal(payload.title, draft.title); assert.equal(payload.images.length, 2);
    for (const put of f.state.puts) { assert.equal(put.method, 'PUT'); assert.equal(put.headers.Authorization, undefined); assert.equal(put.redirect, 'error'); }
    const beforeReplay = f.state.calls.length; const replay = await data('draft_submit', submissionInput(receipt)); assert.equal(replay.submissionId, complete.submissionId); assert.equal(f.state.calls.length, beforeReplay);
    await f.reopen(); assert.equal((await data('draft_submit', submissionInput(receipt))).state, 'submitted'); assert.equal(f.state.calls.length, beforeReplay);
    let article = await f.service.operations.createDraft({ kind: 'article', title: 'Article fixture', content: '# Guide\n\n![Reviewed](gallery:image_two)', imageIds: ['image_one', 'image_two'] });
    article = await f.service.operations.setArticleCover({ draftId: article.id, revision: article.revision, imageId: 'image_one' });
    article = await f.service.operations.addDraftAttachment({ draftId: article.id, revision: article.revision, name: 'notes.txt', base64: Buffer.from('attachment fixture').toString('base64') });
    const articleReview = await data('draft_review', { draftId: article.id, revision: article.revision }); assert.equal(articleReview.review.attachmentCount, 1); assertPublic(articleReview);
    const articleDone = await data('draft_submit', submissionInput(articleReview.review)); assert.equal(articleDone.state, 'submitted'); assert.equal(articleDone.remote.pageUrl, 'https://civitai.com/articles/71'); assert.equal(articleDone.progress.attachmentsUploaded, 1);
    const articlePayload = f.state.calls.find(call => call.route === '/api/trpc/article.upsert').body.json; assert.equal(articlePayload.status, 'Draft'); assert.equal(articlePayload.coverImage.url, f.state.remote.get(71).coverImage.url); assert.equal(articlePayload.attachments[0].name, 'notes.txt'); assert.match(articlePayload.content, /<h1>Guide<\/h1>/);
    const changed = await f.service.operations.saveDraft({ draftId: article.id, revision: article.revision, content: '# Changed body' }), beforeOldReceipt = f.state.calls.length;
    assertError(await call('draft_submit', submissionInput(articleReview.review)), 409); assert.equal(f.state.calls.length, beforeOldReceipt);
    const updateReview = await data('draft_review', { draftId: article.id, revision: changed.revision }); const updated = await data('draft_submit', submissionInput(updateReview.review)); assert.equal(updated.remote.id, 71); assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/article.upsert').at(-1).body.json.id, 71);
    assert.ok(f.state.requests.every(request => request.query.view === 'summary' && request.marker === '1')); assert.equal(stderr(), ''); assert.deepEqual(errors, []);
  });
}

test('Studio submission inputs cannot supply provider methods, publishing, credentials or unbound receipts before HTTP', { timeout: 20000 }, async t => {
  const f = await fixture(t), { client, call } = await connect(t, f.url, [...previousFlags, remoteFlag]); assert.equal((await client.listTools()).tools.length, 127);
  const id = 'studio_' + randomUUID(), nonce = 'a'.repeat(48), payloadDigest = 'b'.repeat(64);
  for (const [name, args] of [
    ['submission_read', { draftId: id, refresh: true }], ['submission_read', { draftId: '../studio' }], ['draft_review', { draftId: id }], ['draft_review', { draftId: id, revision: 0 }],
    ['draft_review', { draftId: id, revision: 1, apiKey: secret }], ['draft_review', { draftId: id, revision: 1, publish: false }], ['draft_submit', { draftId: id, revision: 1, nonce }],
    ['draft_submit', { draftId: id, revision: 1, nonce: nonce.toUpperCase(), payloadDigest }], ['draft_submit', { draftId: id, revision: 1, nonce, payloadDigest: 'c'.repeat(63) }],
    ['draft_submit', { draftId: id, revision: 1, nonce, payloadDigest, publish: true }], ['draft_submit', { draftId: id, revision: 1, nonce, payloadDigest, url: 'https://private.example' }],
    ['draft_recover', { draftId: id, remoteId: 71 }], ['draft_recover', { draftId: id, revision: 1, remoteId: 0 }], ['draft_recover', { draftId: id, revision: 1, remoteId: 71, method: 'post.delete' }],
  ]) { const before = f.state.requests.length; await call(name, args).then(result => assert.equal(result.isError, true), error => assert.match(error.message, /invalid|argument|schema|validation/i)); assert.equal(f.state.requests.length, before); }
  assert.equal(f.state.calls.length, 0); assert.equal(f.state.galleryReads.length, 0); assert.deepEqual((await f.service.operations.listDrafts()).items, []);
});

test('Studio stale, superseded, expired, wrong-draft and changed-byte receipts never upload or create remotely', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f);
  assertError(await call('draft_review', { draftId: draft.id, revision: draft.revision - 1 }), 409); assert.equal(f.state.galleryReads.length, 0);
  const changedBeforeReview = Buffer.from('different pixels already changed before exact review'); await writeFile(f.files.get('image_one'), changedBeforeReview);
  const firstPage = await data('draft_review', { draftId: draft.id, revision: draft.revision }), first = firstPage.review;
  assert.equal(firstPage.images[0].size, changedBeforeReview.length); assert.equal(firstPage.images[0].digest, digest(changedBeforeReview));
  const second = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assert.notEqual(first.nonce, second.nonce); assert.equal(first.payloadDigest, second.payloadDigest);
  assertError(await call('draft_submit', submissionInput(first)), 409);
  assertError(await call('draft_submit', { ...submissionInput(second), payloadDigest: '0'.repeat(64) }), 409);
  const another = await f.service.operations.createDraft({ kind: 'article', title: 'Different draft', content: 'Body' });
  assertError(await call('draft_submit', { ...submissionInput(second), draftId: another.id, revision: another.revision }), 409);
  f.db.prepare('UPDATE reviews SET expires=? WHERE nonce=?').run(Date.now() - 1, second.nonce); assertError(await call('draft_submit', submissionInput(second)), 409);
  const renewed = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  await writeFile(f.files.get('image_one'), 'changed reviewed pixels'); assertError(await call('draft_submit', submissionInput(renewed)), 409);
  assert.equal(providerWrites(f).length, 0); assert.equal(f.state.puts.length, 0); assert.equal((await data('submission_read', { draftId: draft.id })).state, 'local');
  let article = await f.service.operations.createDraft({ kind: 'article', title: 'Attachment change', content: 'Body' });
  article = await f.service.operations.addDraftAttachment({ draftId: article.id, revision: article.revision, name: 'one.txt', base64: Buffer.from('original').toString('base64') });
  const attachmentReview = (await data('draft_review', { draftId: article.id, revision: article.revision })).review;
  await writeFile(join(f.dataDir, 'studio-attachments', article.attachments[0].id), 'changed!'); assertError(await call('draft_submit', submissionInput(attachmentReview)), 409);
  assert.equal(providerWrites(f).length, 0); assert.equal(f.state.puts.length, 0);
});

test('Studio review requires a configured credential and credential changes invalidate the reviewed remote account binding', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f); f.state.noToken = true;
  assertError(await call('draft_review', { draftId: draft.id, revision: draft.revision }), 401); assert.equal(f.db.prepare('SELECT count(*) AS n FROM reviews').get().n, 0); assert.equal(f.state.calls.length, 0);
  f.state.noToken = false; const review = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.token = secret + '-changed'; assertError(await call('draft_submit', submissionInput(review)), 409); assert.equal(providerWrites(f).length, 0); assert.equal(f.state.puts.length, 0);
  assert.equal((await data('submission_read', { draftId: draft.id })).state, 'local');
});

test('Studio actual Civitai client pins the reviewed credential before each admitted provider request', { timeout: 25000 }, async t => {
  const f = await fixture(t, { realClient: true }), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  const waiting = gate(); f.state.holdPut = waiting; const pending = call('draft_submit', submissionInput(receipt)); await waiting.entered.promise;
  f.state.token = secret + '-other-account'; f.state.accountId = 18; waiting.release.resolve(); f.state.holdPut = null; assertError(await pending, 409);
  const partial = await data('submission_read', { draftId: draft.id }); assert.equal(partial.state, 'partial'); assert.equal(partial.remote, null); assert.equal(f.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 1); assert.equal(f.state.puts.length, 1); assert.equal(f.state.calls.some(call => call.route === '/api/trpc/post.createWithImages'), false);
  const second = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assertError(await call('draft_submit', submissionInput(second)), 409);
  assert.equal(f.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 1); assert.equal(f.state.puts.length, 1);
});

test('Studio legacy upload checkpoints remain inspectable but cannot be silently reused or reuploaded remotely', { timeout: 20000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f);
  const payload = JSON.parse(f.db.prepare('SELECT payload FROM drafts WHERE id=?').get(draft.id).payload);
  payload.images[0].upload = { uuid: randomUUID(), digest: digest(await readFile(f.files.get('image_one'))), uploadedAt: '2026-10-02T00:00:00Z' }; payload.state = 'partial';
  f.db.prepare('UPDATE drafts SET payload=?,state=? WHERE id=?').run(JSON.stringify(payload), 'partial', draft.id); const before = rowHash(f);
  const status = await data('submission_read', { draftId: draft.id }); assert.equal(status.nextAction, 'inspect_in_studio'); assertPublic(status);
  assertError(await call('draft_review', { draftId: draft.id, revision: draft.revision }), 409);
  assertError(await call('draft_submit', { draftId: draft.id, revision: draft.revision, nonce: 'a'.repeat(48), payloadDigest: 'b'.repeat(64) }), 409);
  assert.equal(rowHash(f), before); assert.equal(f.state.calls.length, 0); assert.equal(f.state.puts.length, 0); assert.equal(f.state.galleryReads.length, 0);
});

test('Studio bounded review includes every selected image and attachment while poisoned HTTP fields remain private', { timeout: 30000 }, async t => {
  const f = await fixture(t, { extraImages: 100 }), { call, data } = await connect(t, f.url, [remoteFlag]);
  const imageIds = Array.from({ length: 100 }, (_, i) => 'image_extra_' + i), content = imageIds.map(id => '![Reviewed](gallery:' + id + ')').join('\n');
  let draft = await f.service.operations.createDraft({ kind: 'article', title: '가'.repeat(100), content, imageIds });
  for (let index = 0; index < 10; index++) draft = await f.service.operations.addDraftAttachment({ draftId: draft.id, revision: draft.revision, name: 'file_' + index + '.txt', base64: 'YQ==' });
  f.state.poison = true; const result = await call('draft_review', { draftId: draft.id, revision: draft.revision }); assert.notEqual(result.isError, true, JSON.stringify(result)); const page = result.structuredContent.data;
  assert.equal(page.images.length, 100); assert.equal(page.attachments.length, 10); assert.equal(page.review.imageCount, 100); assert.equal(page.review.attachmentCount, 10); assert.equal(page.review.contentLength, content.length);
  assert.deepEqual(page.images.map(image => image.galleryId), imageIds); assert.ok(page.images.every(image => /^[a-f0-9]{64}$/.test(image.digest))); assertPublic(page); assert.ok(Buffer.byteLength(JSON.stringify(result.structuredContent)) < 512000);
  const status = await data('submission_read', { draftId: draft.id }); assert.equal(status.progress.imagesRequired, 100); assert.equal(status.progress.attachmentsRequired, 10); assertPublic(status); assert.equal(f.state.calls.length, 0); assert.equal(f.state.puts.length, 0);
});

test('Studio confirmed post metadata failure resumes explicit checkpoints without another upload or create', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), review = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.metadataError = true; assertError(await call('draft_submit', submissionInput(review)), 502);
  const partial = await data('submission_read', { draftId: draft.id }); assert.equal(partial.state, 'partial'); assert.equal(partial.remote.id, 41); assert.equal(partial.nextAction, 'review_and_resume'); assert.equal(partial.hasError, true); assertPublic(partial);
  const callsBeforeReplay = f.state.calls.length; assert.equal((await data('draft_submit', submissionInput(review))).state, 'partial'); assert.equal(f.state.calls.length, callsBeforeReplay);
  await f.reopen(); const next = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  const complete = await data('draft_submit', submissionInput(next)); assert.equal(complete.state, 'submitted'); assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.equal(f.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 2); assert.equal(f.state.puts.length, 2);
});

test('Studio a new partial-work review cannot silently bind changed bytes to an already uploaded image', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.metadataError = true; assertError(await call('draft_submit', submissionInput(receipt)), 502); const before = rowHash(f), calls = f.state.calls.length;
  await writeFile(f.files.get('image_one'), 'changed after durable upload checkpoint'); assertError(await call('draft_review', { draftId: draft.id, revision: draft.revision }), 409);
  assert.equal(rowHash(f), before); assert.equal(f.state.calls.length, calls); assert.equal(f.state.puts.length, 2);
  const status = await data('submission_read', { draftId: draft.id }); assert.equal(status.state, 'partial'); assert.equal(status.remote.id, 41); assertPublic(status);
});

test('Studio attachment completion resumes its durable multipart checkpoint rather than another storage upload', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]); let draft = await f.service.operations.createDraft({ kind: 'article', title: 'Multipart fixture', content: 'Body' });
  draft = await f.service.operations.addDraftAttachment({ draftId: draft.id, revision: draft.revision, name: 'notes.txt', base64: Buffer.from('multipart fixture').toString('base64') });
  const first = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; f.state.completionError = true; assertError(await call('draft_submit', submissionInput(first)), 502); assert.equal((await data('submission_read', { draftId: draft.id })).state, 'partial');
  await f.reopen(); const next = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assert.equal((await data('draft_submit', submissionInput(next))).state, 'submitted');
  assert.equal(f.state.calls.filter(call => call.route === '/api/upload').length, 1); assert.equal(f.state.calls.filter(call => call.route === '/api/upload/complete').length, 2); assert.equal(f.state.puts.length, 1); assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/article.upsert').length, 1);
});

test('Studio uncertain image creation requires protected exact account and ordered upload identity recovery', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.createError = true; assertError(await call('draft_submit', submissionInput(receipt)), 502); const uncertain = await data('submission_read', { draftId: draft.id }); assert.equal(uncertain.state, 'uncertain'); assert.equal(uncertain.remote, null); assert.equal(uncertain.nextAction, 'recover_identity');
  const beforeReplay = f.state.calls.length; assert.equal((await data('draft_submit', submissionInput(receipt))).state, 'uncertain'); assert.equal(f.state.calls.length, beforeReplay);
  assertError(await call('draft_review', { draftId: draft.id, revision: draft.revision }), 409); await f.reopen(); const valid = f.state.remote.get(41);
  for (const wrong of [
    { ...valid, user: { id: 18 } }, { ...valid, publishedAt: '2026-10-02T00:00:00Z' }, { ...valid, detail: 'Different description from the reviewed post' }, { ...valid, modelVersionId: 99 }, { ...valid, images: [...valid.images].reverse() },
    { ...valid, images: valid.images.map(image => ({ ...image, url: randomUUID() })) }, { ...valid, images: valid.images.map(image => ({ ...image, index: 0 })) },
    { ...valid, images: valid.images.map(image => ({ ...image, id: 100 })) },
  ]) { f.state.recoveryOverride = wrong; assertError(await call('draft_recover', { draftId: draft.id, revision: draft.revision, remoteId: 41 }), 409); assert.equal((await data('submission_read', { draftId: draft.id })).state, 'uncertain'); }
  f.state.recoveryOverride = null; const recovered = await data('draft_recover', { draftId: draft.id, revision: draft.revision, remoteId: 41 }); assert.equal(recovered.state, 'partial'); assert.equal(recovered.remote.id, 41); assertPublic(recovered);
  const review = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assert.equal((await data('draft_submit', submissionInput(review))).state, 'submitted');
  assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.equal(f.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 2); assert.equal(f.state.puts.length, 2);
  assert.equal(f.state.calls.some(call => call.route.startsWith('/api/trpc/post.get?')), false); assert.ok(f.state.calls.some(call => call.route.startsWith('/api/trpc/post.getEdit?')));
});

test('Studio uncertain first article creation cannot adopt a same-title article without exact content and attachment proof', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]); let draft = await f.service.operations.createDraft({ kind: 'article', title: 'Shared article title', content: '# Exact reviewed body', imageIds: ['image_one'] });
  draft = await f.service.operations.setArticleCover({ draftId: draft.id, revision: draft.revision, imageId: 'image_one' }); draft = await f.service.operations.addDraftAttachment({ draftId: draft.id, revision: draft.revision, name: 'notes.txt', base64: 'YQ==' });
  const receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; f.state.createError = true; assertError(await call('draft_submit', submissionInput(receipt)), 502); const valid = f.state.remote.get(71);
  for (const wrong of [
    { id: 71, title: draft.title, userId: 17, status: 'Draft', publishedAt: null }, { ...valid, content: '<p>A different same-title article</p>' }, { ...valid, userId: 18 },
    { ...valid, status: 'Published' }, { ...valid, publishedAt: undefined }, { ...valid, coverImage: { ...valid.coverImage, url: randomUUID() } }, { ...valid, attachments: [] },
  ]) { f.state.recoveryOverride = wrong; assertError(await call('draft_recover', { draftId: draft.id, revision: draft.revision, remoteId: 71 }), 409); assert.equal((await data('submission_read', { draftId: draft.id })).remote, null); }
  f.state.recoveryOverride = null; const recovered = await data('draft_recover', { draftId: draft.id, revision: draft.revision, remoteId: 71 }); assert.equal(recovered.state, 'partial'); assert.equal(recovered.remote.id, 71); assert.equal(recovered.remote.unpublished, true);
  await f.reopen(); const next = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assert.equal((await data('draft_submit', submissionInput(next))).state, 'submitted');
  const upserts = f.state.calls.filter(call => call.route === '/api/trpc/article.upsert'); assert.equal(upserts.length, 2); assert.equal(upserts[0].body.json.id, undefined); assert.equal(upserts[1].body.json.id, 71); assert.equal(f.state.calls.filter(call => call.route === '/api/upload').length, 1); assert.equal(f.state.puts.length, 2);
});

test('Studio caller cancellation after acceptance preserves one submission and same-receipt reads while storage is pending', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  const waiting = gate(); f.state.holdPut = waiting; const controller = new AbortController(), pending = call('draft_submit', submissionInput(receipt), { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); const put = await waiting.entered.promise; controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise; assert.equal(put.signal.aborted, false);
  const active = await data('submission_read', { draftId: draft.id }); assert.equal(active.state, 'uploading'); assert.equal(active.busy, true); assert.equal(active.nextAction, 'wait');
  const beforeReplay = f.state.calls.length; const replay = await data('draft_submit', submissionInput(receipt)); assert.equal(replay.submissionId, active.submissionId); assert.equal(replay.busy, true); assert.equal(f.state.calls.length, beforeReplay);
  waiting.release.resolve(); f.state.holdPut = null; const completed = await waitState(data, draft.id, 'submitted'); await f.reopen(); assert.equal((await data('draft_submit', submissionInput(receipt))).submissionId, completed.submissionId);
  assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.equal(f.state.calls.filter(call => call.route === '/api/v1/image-upload').length, 2); assert.equal(f.state.puts.length, 2); assert.deepEqual(errors, []);
});

test('Studio lifecycle close retains a late confirmed create and resumes without recreating the remote post', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  const waiting = gate(); f.state.holdCreate = waiting; const pending = call('draft_submit', submissionInput(receipt)); const request = await waiting.entered.promise;
  const closing = f.service.close(); assert.equal(request.signal.aborted, true); waiting.release.resolve(); f.state.holdCreate = null; assertError(await pending, 499); await closing; await f.reopen();
  const saved = await data('submission_read', { draftId: draft.id }); assert.equal(saved.state, 'partial'); assert.equal(saved.remote.id, 41); assert.equal(saved.progress.imagesUploaded, 2); assertPublic(saved);
  const next = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review; assert.equal((await data('draft_submit', submissionInput(next))).state, 'submitted');
  assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.equal(f.state.puts.length, 2);
});

test('Studio lost HTTP submit confirmation recovers committed status and never repeats remote creation', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.loseReply = 'submit'; const lost = await call('draft_submit', submissionInput(receipt)); assertError(lost, 502); assert.match(JSON.stringify(lost), /submission_read|same.*nonce|receipt/i);
  const saved = await data('submission_read', { draftId: draft.id }); assert.equal(saved.state, 'submitted'); const beforeReplay = f.state.calls.length; assert.equal((await data('draft_submit', submissionInput(receipt))).submissionId, saved.submissionId); assert.equal(f.state.calls.length, beforeReplay);
  await f.reopen(); assert.equal((await data('draft_submit', submissionInput(receipt))).state, 'submitted'); assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.equal(f.state.puts.length, 2); assert.deepEqual(errors, []);
});

test('Studio canceled protected recovery reads do not publish a late remote identity checkpoint', { timeout: 25000 }, async t => {
  const f = await fixture(t), { call, data, errors } = await connect(t, f.url, [remoteFlag]), draft = await imageDraft(f), receipt = (await data('draft_review', { draftId: draft.id, revision: draft.revision })).review;
  f.state.createError = true; assertError(await call('draft_submit', submissionInput(receipt)), 502);
  const waiting = gate(); f.state.holdRecover = waiting; const controller = new AbortController(), pending = call('draft_recover', { draftId: draft.id, revision: draft.revision, remoteId: 41 }, { signal: controller.signal });
  const rejected = assert.rejects(pending, /cancel|abort|stop waiting/i); const request = await waiting.entered.promise; controller.abort('stop waiting'); await rejected; await f.state.disconnected.promise; assert.equal(request.signal.aborted, true);
  waiting.release.resolve(); f.state.holdRecover = null; await f.state.recoveryFinished.promise;
  const status = await data('submission_read', { draftId: draft.id }); assert.equal(status.state, 'uncertain'); assert.equal(status.remote, null); await f.reopen(); assert.equal((await data('submission_read', { draftId: draft.id })).remote, null);
  assert.equal(f.state.calls.filter(call => call.route === '/api/trpc/post.createWithImages').length, 1); assert.deepEqual(errors, []);
});
