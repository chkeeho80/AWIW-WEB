import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm, readFile, readdir } from 'node:fs/promises';
import { join, resolve, relative, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { createCivitaiStudioService } from '../backend/civitai-studio.mjs';
import { validateStudioPortableDocument } from '../backend/civitai-studio-portable.mjs';

const MiB = 1024 * 1024;
const status = code => error => error.statusCode === code;
const trpc = items => ({ result: { data: { json: { items } } } });
const deferred = () => {
  let resolvePromise, reject;
  const promise = new Promise((resolve, fail) => { resolvePromise = resolve; reject = fail; });
  return { promise, resolve: resolvePromise, reject };
};
const document = (changes = {}) => ({
  format: 'awiw-web-studio-v1', kind: 'article', title: 'Portable article', detail: 'Description',
  content: 'Article body', tags: ['portable'], rating: 'PG', images: [], coverId: '',
  category: null, modelVersionId: null, ...changes,
});
const portableImage = (galleryId = 'image_one') => ({
  galleryId, positive: 'Preserved prompt', negative: 'No blur', hideMeta: true,
  resources: [{ versionId: 31, type: 'LORA', weight: 0.75, included: true, name: 'Model label', versionName: 'Version label' }],
});

async function fixture(t, { detail, request } = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-studio-editing-'));
  const galleryCalls = [], providerCalls = [], events = [], services = [];
  const gallery = {
    async detail(id) {
      galleryCalls.push(id);
      if (detail) return detail(id);
      return {
        id, file: 'C:\\private\\' + id + '.png', mediaType: 'image', width: 640, height: 960,
        metadata: { positive: 'Gallery prompt ' + id, negative: '', parameters: [{ label: 'Seed', value: 4 }],
          references: [{ versionId: 31, kind: 'LORA', name: 'Model label' }] },
        originalMetadata: { raw: { metadata: JSON.stringify({ extra: 'private generation data' }) } },
      };
    },
    handle() { throw new Error('This fixture never opens or changes original Gallery files.'); },
  };
  const options = {
    dataDir: dir, galleryProvider: () => gallery, onActivity: event => events.push(structuredClone(event)),
    client: { async request(path, value) {
      providerCalls.push({ path, value });
      assert.ok(path.startsWith('/api/trpc/tag.getAll?input='), 'only the fixed category read is permitted');
      if (request) return request(path, value);
      return trpc([{ id: 9, name: 'Tutorial' }]);
    } },
    fetchImpl() { throw new Error('Remote uploads are forbidden in this fixture.'); },
  };
  const open = async () => {
    const owner = await createCivitaiStudioService(options);
    services.push(owner);
    return owner;
  };
  const service = await open(), db = new DatabaseSync(join(dir, 'studio.sqlite3'));
  const http = (suffix, { method = 'GET', body = {}, query = {}, signal } = {}) => service.handle({
    method, path: '/api/civitai/studio' + suffix, body, signal,
    query: query instanceof URLSearchParams ? query : new URLSearchParams({ view: 'summary', ...query }),
  });
  const get = id => service.operations.getDraft({ draftId: id });
  function seed(id, mutate) {
    const row = db.prepare('SELECT * FROM drafts WHERE id=?').get(id), value = JSON.parse(row.payload);
    mutate(value);
    db.prepare('UPDATE drafts SET payload=?,state=?,error=? WHERE id=?').run(JSON.stringify(value), value.state, value.error || '', id);
  }
  t.after(async () => {
    await Promise.all(services.map(owner => owner.close()));
    db.close();
    const boundary = relative(resolve(tmpdir()), resolve(dir));
    assert.ok(boundary && !isAbsolute(boundary) && !boundary.startsWith('..'));
    await rm(dir, { recursive: true, force: true });
  });
  return { dir, service, operations: service.operations, db, get, seed, http, open, galleryCalls, providerCalls, events };
}

test('image reorder and removal use existing owner update while preserving complete snapshots and original Gallery assets', async t => {
  const f = await fixture(t), op = f.operations;
  assert.equal(Object.keys(op).length, 26);
  assert.ok(Object.isFrozen(op));
  let draft = await op.createDraft({ kind: 'article', title: 'Article', content: '![kept reference](gallery:image_one)', imageIds: ['image_one', 'image_two'] });
  draft = await op.setArticleCover({ draftId: draft.id, revision: draft.revision, imageId: 'image_cover' });
  draft = await op.addDraftAttachment({ draftId: draft.id, revision: draft.revision, name: 'notes.txt', base64: Buffer.from('preserved attachment').toString('base64') });
  f.seed(draft.id, value => {
    value.remote = { id: 77, status: 'Draft', secret: 'remote checkpoint' };
    value.uploads = { retained: { digest: 'private upload digest' } };
    value.images[0].upload = { uuid: 'private upload uuid' };
    value.images[0].hideApplied = true;
    value.images[0].resourcesApplied = [31];
  });
  const before = await f.get(draft.id), beforeGalleryReads = f.galleryCalls.length;
  const order = ['image_cover', 'image_two', 'image_one'];
  const reordered = await op.saveDraft({ draftId: draft.id, revision: before.revision, imageOrder: order });
  assert.deepEqual(reordered.images, order.map(id => before.images.find(image => image.galleryId === id)));
  assert.deepEqual(reordered.remote, before.remote);
  assert.deepEqual(reordered.uploads, before.uploads);
  assert.deepEqual(reordered.attachments, before.attachments);
  assert.equal(reordered.coverOnlyImageId, 'image_cover');
  const response = await f.http(`/drafts/${draft.id}/images/image_cover`, { method: 'DELETE', body: { revision: reordered.revision } });
  assert.equal(response.data.draft.imageCount, 2);
  const removed = await f.get(draft.id);
  assert.equal(removed.coverId, '');
  assert.equal(removed.coverOnlyImageId, '');
  assert.deepEqual(removed.images, [before.images[1], before.images[0]]);
  assert.equal(removed.content, before.content, 'removal preserves article text including existing Gallery references');
  assert.equal(f.galleryCalls.length, beforeGalleryReads);
  assert.equal(f.providerCalls.length, 0);
  assert.equal((await readFile(join(f.dir, 'studio-attachments', removed.attachments[0].id))).toString(), 'preserved attachment');
});

test('reorder requires an exact attached permutation and revision checks precede invalid selection checks', async t => {
  const f = await fixture(t), draft = await f.operations.createDraft({ kind: 'article', imageIds: ['image_one', 'image_two'] });
  for (const imageOrder of [[], ['image_one'], ['image_two', 'foreign'], ['image_one', 'image_one'], ['image_one', 'image_two', 'extra']]) {
    await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder }), status(400));
  }
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, removeImageId: 'foreign' }), status(404));
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder: ['image_one', 'image_two'], removeImageId: 'image_one' }), status(400));
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder: ['image_one', 'image_two'], title: 'mixed edit' }), status(400));
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder: [], imageUpdate: { galleryId: 'image_one', positive: 'ignored' } }), status(400));
  const changed = await f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder: ['image_two', 'image_one'] });
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, removeImageId: 'foreign' }), status(409));
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageOrder: ['foreign'] }), status(409));
  assert.deepEqual(await f.get(draft.id), changed);
});

test('a Gallery ID named reorder remains removable with DELETE rather than colliding with the POST action', async t => {
  const f = await fixture(t), draft = await f.operations.createDraft({ imageIds: ['reorder'] });
  const response = await f.http(`/drafts/${draft.id}/images/reorder`, { method: 'DELETE', body: { revision: draft.revision } });
  assert.equal(response.data.draft.imageCount, 0);
});

test('image edits share the active draft lock, reject pending remote states and rollback atomically on SQLite failure', async t => {
  const entered = deferred(), release = deferred();
  const f = await fixture(t, { detail: async id => {
    if (id === 'new_image') { entered.resolve(); await release.promise; }
    return { id, file: id + '.png', metadata: {} };
  } });
  const draft = await f.operations.createDraft({ kind: 'article', imageIds: ['image_one'] });
  const adding = f.operations.addDraftImages({ draftId: draft.id, revision: draft.revision, imageIds: ['new_image'] });
  await entered.promise;
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, removeImageId: 'image_one' }), status(409));
  release.resolve();
  const current = await adding;
  const before = f.db.prepare('SELECT * FROM drafts WHERE id=?').get(draft.id);
  f.db.exec("CREATE TRIGGER fail_edit BEFORE UPDATE ON drafts BEGIN SELECT RAISE(ABORT,'private disk error'); END;");
  await assert.rejects(f.http(`/drafts/${draft.id}/images/reorder`, { method: 'POST', body: { revision: current.revision, imageIds: ['new_image', 'image_one'] } }), error => error.statusCode === 500 && !error.message.includes('private disk error'));
  await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: current.revision, removeImageId: 'image_one' }));
  assert.deepEqual(f.db.prepare('SELECT * FROM drafts WHERE id=?').get(draft.id), before);
  f.db.exec('DROP TRIGGER fail_edit');
  for (const state of ['uploading', 'creating', 'uncertain', 'partial']) {
    f.seed(draft.id, value => { value.state = state; });
    await assert.rejects(f.operations.saveDraft({ draftId: draft.id, revision: current.revision, removeImageId: 'image_one' }), status(409));
  }
  f.seed(draft.id, value => { value.state = 'local'; });
  assert.equal((await f.operations.saveDraft({ draftId: draft.id, revision: current.revision, removeImageId: 'image_one' })).images.length, 1);
});

test('portable export pages round trip prompts and resources without raw metadata, media, attachment or remote checkpoints', async t => {
  const f = await fixture(t);
  let draft = await f.operations.createDraft({ kind: 'article', title: 'Portable', content: 'Body 끝 😀', imageIds: ['image_one', 'image_two'] });
  draft = await f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, imageUpdate: portableImage() });
  draft = await f.operations.setArticleCover({ draftId: draft.id, revision: draft.revision, imageId: 'image_two' });
  draft = await f.operations.addDraftAttachment({ draftId: draft.id, revision: draft.revision, name: 'private.txt', base64: Buffer.from('not portable').toString('base64') });
  f.seed(draft.id, value => {
    value.remote = { id: 91, status: 'Draft', signed: 'private signed URL' };
    value.category = { id: 9, name: 'tutorial' };
    value.uploads = { secret: 'checkpoint' };
    value.images[0].upload = { uuid: 'previous-upload' };
  });
  const raw = await f.operations.exportDraft({ draftId: draft.id });
  assert.ok(Object.hasOwn(raw.images[0], 'meta'));
  assert.ok(Object.hasOwn(raw.images[0], 'name'));
  const initial = await f.http(`/drafts/${draft.id}/export`, { query: { limit: '7' } });
  const pieces = [initial.data.text];
  let page = initial.data;
  while (page.hasMore) {
    page = (await f.http(`/drafts/${draft.id}/export`, { query: { limit: '7', offset: String(page.nextOffset), revision: String(page.revision) } })).data;
    assert.ok(page.text.isWellFormed());
    pieces.push(page.text);
  }
  const source = pieces.join(''), portable = JSON.parse(source);
  assert.equal(source, JSON.stringify((await f.operations.exportDraft({ draftId: draft.id, portable: true })).document));
  assert.deepEqual(initial.data.omitted, { generationMetadata: true, media: true, attachments: true, remoteState: true });
  assert.equal(initial.data.importRequiresRegisteredGallery, true);
  assert.deepEqual(Object.keys(portable).sort(), Object.keys(document()).sort());
  assert.deepEqual(Object.keys(portable.images[0]).sort(), ['galleryId', 'hideMeta', 'negative', 'positive', 'resources']);
  for (const secret of ['private generation data', 'private signed URL', 'previous-upload', 'private.txt', 'C:\\private']) assert.equal(source.includes(secret), false);
  const imported = await f.http('/import', { method: 'POST', body: { document: portable } });
  assert.equal(imported.status, 201);
  const next = await f.get(imported.data.draft.id);
  assert.notEqual(next.id, draft.id);
  assert.equal(next.category, null);
  assert.equal(next.remote, null);
  assert.deepEqual(next.uploads, {});
  assert.deepEqual(next.attachments, []);
  assert.equal(next.state, 'local');
  assert.deepEqual(next.images.map(({ galleryId, positive, negative, hideMeta, resources }) => ({ galleryId, positive, negative, hideMeta, resources })), portable.images);
  assert.ok(next.images.every(image => image.upload === null && image.hideApplied === false && image.resourcesApplied.length === 0));
  assert.equal(f.providerCalls.length, 0);
});

test('portable export preserves complete surrogate pairs and requires pinned continuation revisions', async t => {
  const f = await fixture(t), draft = await f.operations.createDraft({ kind: 'article', content: 'A😀B 끝' });
  const complete = (await f.operations.exportDraft({ draftId: draft.id, portable: true })).document;
  const source = JSON.stringify(complete), emoji = source.indexOf('😀');
  const first = (await f.http(`/drafts/${draft.id}/export`, { query: { limit: String(emoji + 1) } })).data;
  assert.equal(first.nextOffset, emoji + 2);
  assert.ok(first.text.endsWith('😀'));
  await assert.rejects(f.http(`/drafts/${draft.id}/export`, { query: { offset: String(emoji + 1), revision: String(draft.revision) } }), status(400));
  await assert.rejects(f.http(`/drafts/${draft.id}/export`, { query: { offset: String(first.nextOffset) } }), status(400));
  const updated = await f.operations.saveDraft({ draftId: draft.id, revision: draft.revision, title: 'Changed' });
  await assert.rejects(f.http(`/drafts/${draft.id}/export`, { query: { offset: String(first.nextOffset), revision: String(draft.revision) } }), status(409));
  await assert.rejects(f.operations.exportDraft({ draftId: draft.id, portable: true, revision: draft.revision }), status(409));
  assert.equal((await f.operations.exportDraft({ draftId: draft.id, portable: true, revision: updated.revision })).revision, updated.revision);
});

test('portable documents bound serialized UTF-8 bytes and reject oversized data before Gallery access or persistence', async t => {
  const f = await fixture(t), large = document({ content: '界'.repeat(Math.floor(MiB / 3)), images: [portableImage()] });
  await assert.rejects(f.operations.importDraft({ portable: true, document: large }), status(400));
  await assert.rejects(f.http('/import', { method: 'POST', body: { document: large } }), status(400));
  assert.equal(f.galleryCalls.length, 0);
  assert.equal((await f.operations.listDrafts()).items.length, 0);
  const base = document({ content: '' }), overhead = Buffer.byteLength(JSON.stringify(base));
  base.content = 'x'.repeat(MiB - overhead);
  assert.equal(Buffer.byteLength(JSON.stringify(base)), MiB);
  const imported = await f.operations.importDraft({ portable: true, document: base });
  assert.equal(imported.content.length, base.content.length);
  f.seed(imported.id, value => { value.content += 'x'; });
  await assert.rejects(f.http(`/drafts/${imported.id}/export`), status(502));
  assert.equal((await f.operations.exportDraft({ draftId: imported.id })).content.length, base.content.length + 1, 'raw legacy export remains unchanged');
});

test('portable schema rejects hidden fields, coercions, duplicate IDs, malformed Unicode and getters before Gallery reads', async t => {
  const f = await fixture(t), valid = document({ images: [portableImage()], coverId: 'image_one' });
  const invalid = [
    { ...valid, unexpected: true }, { ...valid, format: 'other' }, { ...valid, title: 'bad\nlabel' },
    { ...valid, title: 'bad\u200blabel' }, { ...valid, content: 'bad\0body' }, { ...valid, content: 'bad\ud800body' },
    { ...valid, images: [{ ...portableImage(), meta: {} }] }, { ...valid, images: [{ ...portableImage(), name: 'file.png' }] },
    { ...valid, images: [portableImage(), portableImage()] }, { ...valid, coverId: 'foreign' },
    { ...valid, modelVersionId: '31' }, { ...valid, category: { id: 9, name: 'tutorial', remote: {} } },
    { ...valid, category: { id: 9, name: ' ' } },
    { ...valid, images: [{ ...portableImage(), hideMeta: 'true' }] },
    { ...valid, images: [{ ...portableImage(), resources: [{ ...portableImage().resources[0], versionId: '31' }] }] },
    { ...valid, images: [{ ...portableImage(), resources: [{ ...portableImage().resources[0], weight: 101 }] }] },
    { ...valid, images: [{ ...portableImage(), resources: [{ ...portableImage().resources[0], source: 'private' }] }] },
    { ...valid, images: [{ ...portableImage(), resources: [portableImage().resources[0], portableImage().resources[0]] }] },
    { ...valid, kind: 'images', tags: Array(6).fill('tag') },
  ];
  const missing = structuredClone(valid);
  delete missing.detail;
  invalid.push(missing);
  for (const value of invalid) await assert.rejects(f.operations.importDraft({ portable: true, document: value }), status(400));
  let getterCalls = 0;
  const getter = { ...valid };
  Object.defineProperty(getter.images[0], 'positive', { enumerable: true, get() { getterCalls++; return 'must not evaluate'; } });
  await assert.rejects(f.operations.importDraft({ portable: true, document: getter }), status(400));
  assert.equal(getterCalls, 0);
  const sparse = document({ images: new Array(1) });
  assert.throws(() => validateStudioPortableDocument(sparse), status(400));
  assert.equal(f.galleryCalls.length, 0);
  assert.equal((await f.operations.listDrafts()).items.length, 0);
});

test('portable image count follows kind limits and never partially imports failed Gallery snapshots or SQLite writes', async t => {
  const f = await fixture(t, { detail: async id => {
    if (id === 'missing') throw Object.assign(new Error('private gallery error'), { statusCode: 404 });
    return { id, file: id + '.png', metadata: {} };
  } });
  const tooMany = document({ kind: 'images', images: Array.from({ length: 21 }, (_, index) => portableImage('image_' + index)) });
  await assert.rejects(f.operations.importDraft({ portable: true, document: tooMany }), status(400));
  assert.equal(f.galleryCalls.length, 0);
  await assert.rejects(f.http('/import', { method: 'POST', body: { document: document({ images: [portableImage(), portableImage('missing')] }) } }), error => error.statusCode === 404 && !error.message.includes('private gallery error'));
  assert.equal((await f.operations.listDrafts()).items.length, 0);
  f.db.exec("CREATE TRIGGER fail_import BEFORE INSERT ON drafts BEGIN SELECT RAISE(ABORT,'private insert failure'); END;");
  await assert.rejects(f.http('/import', { method: 'POST', body: { document: document({ images: [portableImage()] }) } }), error => error.statusCode === 500 && !error.message.includes('private insert failure'));
  assert.equal((await f.operations.listDrafts()).items.length, 0);
  assert.deepEqual(await readdir(join(f.dir, 'studio-attachments')), []);
  f.db.exec('DROP TRIGGER fail_import');
  const valid = await f.operations.importDraft({ portable: true, document: document({ images: Array.from({ length: 100 }, (_, index) => portableImage('article_' + index)) }) });
  assert.equal(valid.images.length, 100);
});

test('raw UI import/export behavior remains compatible while portable imports persist new local identities after restart', async t => {
  const f = await fixture(t);
  const legacy = await f.operations.importDraft({ document: { format: 'awiw-web-studio-v1', kind: 'article', title: 'Legacy minimal', images: [] } });
  const raw = await f.service.handle({ method: 'GET', path: `/api/civitai/studio/drafts/${legacy.id}/export` });
  assert.deepEqual(raw.data, await f.operations.exportDraft({ draftId: legacy.id }));
  const portable = await f.operations.importDraft({ portable: true, document: document({ images: [portableImage()] }) });
  const before = await f.operations.exportDraft({ draftId: portable.id, portable: true });
  await f.service.close();
  const reopened = await f.open();
  assert.deepEqual(await reopened.operations.exportDraft({ draftId: portable.id, portable: true }), before);
  assert.equal((await reopened.operations.getDraft({ draftId: portable.id })).state, 'local');
});

test('accepted portable import finishes during close and local editing ignores disconnection after admission', async t => {
  const entered = deferred(), release = deferred(), controller = new AbortController();
  const f = await fixture(t, { detail: async id => { entered.resolve(); await release.promise; return { id, file: id + '.png', metadata: {} }; } });
  const importing = f.operations.importDraft({ portable: true, document: document({ images: [portableImage()] }) }, { signal: controller.signal });
  await entered.promise;
  controller.abort();
  let closed = false;
  const closing = f.service.close();
  assert.equal(closing, f.service.close());
  closing.then(() => { closed = true; });
  await assert.rejects(f.operations.listDrafts(), status(503));
  await new Promise(resolveWait => setImmediate(resolveWait));
  assert.equal(closed, false);
  release.resolve();
  const imported = await importing;
  await closing;
  const row = f.db.prepare('SELECT revision,state FROM drafts WHERE id=?').get(imported.id);
  assert.equal(row.revision, 2);
  assert.equal(row.state, 'local');
});

test('category refresh uses the fixed provider read, shares a busy guard and preserves valid cache after failure', async t => {
  const entered = deferred(), release = deferred();
  let requestCount = 0;
  const f = await fixture(t, { request: async (_path, { signal }) => {
    requestCount++;
    if (requestCount === 1) { entered.resolve(signal); return release.promise; }
    if (requestCount === 2) return trpc([{ id: 3, name: 'Invalid\u200bname' }]);
    return trpc([{ id: 7, name: ' New Category ' }]);
  } });
  f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{ id: 9, name: 'existing' }]));
  const refreshing = f.http('/categories', { method: 'POST' });
  await entered.promise;
  await assert.rejects(f.operations.refreshCategories(), status(409));
  assert.equal(f.providerCalls.length, 1);
  const url = new URL(f.providerCalls[0].path, 'https://fixture.invalid');
  assert.deepEqual(JSON.parse(url.searchParams.get('input')), { json: { categories: true, entityType: ['Article'], unlisted: false, limit: 100 } });
  release.resolve(trpc([{ id: 4, name: 'Fresh' }]));
  assert.deepEqual((await refreshing).data, { items: [{ id: 4, name: 'fresh' }], total: 1, hasMore: false });
  await assert.rejects(f.http('/categories', { method: 'POST' }), status(502));
  assert.deepEqual(await f.operations.listCategories(), { items: [{ id: 4, name: 'fresh' }] });
  assert.deepEqual(await f.operations.refreshCategories(), { items: [{ id: 7, name: 'new category' }] });
});

test('over-limit category provider replies fail without truncation or cache overwrite', async t => {
  const f = await fixture(t, { request: async () => trpc(Array.from({ length: 101 }, (_, index) => ({ id: index + 1, name: 'category ' + index }))) });
  const cached = JSON.stringify([{ id: 9, name: 'retained' }]);
  f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(cached);
  await assert.rejects(f.http('/categories', { method: 'POST' }), status(502));
  assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='categories'").get().value, cached);
  assert.equal(f.providerCalls.length, 1);
});

for (const stop of ['cancel', 'close']) {
  test(`late ignored-abort category response after ${stop} cannot overwrite the retained cache`, async t => {
    const entered = deferred(), release = deferred(), controller = new AbortController();
    const f = await fixture(t, { request: async (_path, { signal }) => { entered.resolve(signal); return release.promise; } });
    f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{ id: 9, name: 'retained' }]));
    const pending = f.http('/categories', { method: 'POST', signal: controller.signal });
    const rejected = assert.rejects(pending, status(499));
    const signal = await entered.promise;
    const closing = stop === 'close' ? f.service.close() : null;
    if (stop === 'cancel') controller.abort();
    assert.equal(signal.aborted, true);
    release.resolve(trpc([{ id: 1, name: 'late old response' }]));
    await rejected;
    if (closing) await closing;
    assert.deepEqual(JSON.parse(f.db.prepare("SELECT value FROM settings WHERE key='categories'").get().value), [{ id: 9, name: 'retained' }]);
  });
}

test('strict editing summary routes reject extra fields, malformed identifiers and invalid pages before owner or provider calls', async t => {
  const f = await fixture(t), draft = await f.operations.createDraft({ imageIds: ['image_one'] });
  f.galleryCalls.length = 0;
  for (const body of [
    { revision: draft.revision, imageIds: ['image_one'], title: 'extra' },
    { revision: '1', imageIds: ['image_one'] }, { revision: 1, imageIds: ['image_one', 'image_one'] },
    { revision: 1, imageIds: ['C:\\private\\photo'] },
  ]) await assert.rejects(f.http(`/drafts/${draft.id}/images/reorder`, { method: 'POST', body }), status(400));
  for (const query of [{ limit: '16001' }, { offset: '01' }, { revision: '0' }, { raw: 'true' }, { offset: '1' }, { revision: '1\n' }]) {
    await assert.rejects(f.http(`/drafts/${draft.id}/export`, { query }), status(400));
  }
  await assert.rejects(f.http(`/drafts/${draft.id}/export`, { query: new URLSearchParams('view=summary&limit=1&limit=2') }), status(400));
  for (const id of [draft.id + '%0A', 'bad%2Fid', '%ZZ']) await assert.rejects(f.http(`/drafts/${id}/export`), status(400));
  for (const id of ['image_one%0A', 'bad%2Fpath', '%ZZ']) await assert.rejects(f.http(`/drafts/${draft.id}/images/${id}`, { method: 'DELETE', body: { revision: 1 } }), status(400));
  await assert.rejects(f.http(`/drafts/${draft.id}/images/image_one`, { method: 'DELETE', body: { revision: 1, draftId: draft.id } }), status(400));
  await assert.rejects(f.http('/categories', { method: 'POST', body: { source: 'private URL' } }), status(400));
  await assert.rejects(f.http('/categories', { method: 'POST', query: { force: 'true' } }), status(400));
  await assert.rejects(f.http('/import', { method: 'POST', body: { document: document(), remote: {} } }), status(400));
  await assert.rejects(f.http(`/drafts/${draft.id}/export`, { method: 'POST' }), status(405));
  assert.equal(f.providerCalls.length, 0);
  assert.equal(f.galleryCalls.length, 0);
  assert.equal((await f.operations.listDrafts()).items.length, 1);
});
