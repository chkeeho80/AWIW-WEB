import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {mkdtemp, readFile, readdir, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createCivitaiStudioService} from '../backend/civitai-studio.mjs';

const turn = () => new Promise(resolve => setImmediate(resolve));
async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-studio-summary-'));
  const state = {remoteCalls: [], galleryCalls: [], hold: null, gallery: {}};
  const gallery = {detail: async galleryId => {
    state.galleryCalls.push(galleryId); if (state.hold) await state.hold(galleryId);
    return state.gallery[galleryId] || {id: galleryId, file: galleryId + '.png', mediaType: 'image', width: 640, height: 480, size: 2, modified: '2026-10-02T00:00:00Z',
      metadata: {positive: 'Fixture positive ' + galleryId, negative: 'Fixture negative', parameters: [{label: 'Seed', value: 42}], references: [{versionId: 11, kind: 'LoRA', name: 'Fixture model'}]},
      originalMetadata: {raw: {meta: JSON.stringify({sampler: 'Euler', privatePath: 'C:\\private\\models', signedUrl: 'https://private.invalid/?token=secret'})}}};
  }};
  const options = {dataDir, galleryProvider: () => gallery, client: {request: async route => {state.remoteCalls.push(route); throw new Error('Remote provider work is forbidden in local Studio summary tests.');}},
    fetchImpl: async () => {throw new Error('Remote upload is forbidden in local Studio summary tests.');}};
  let service = await createCivitaiStudioService(options);
  const db = new DatabaseSync(path.join(dataDir, 'studio.sqlite3'));
  const server = http.createServer(async (req, res) => {
    const controller = new AbortController(); res.once('close', () => {if (!res.writableEnded) controller.abort();});
    let raw = ''; for await (const chunk of req) raw += chunk; const url = new URL(req.url, 'http://127.0.0.1');
    try {const result = await service.handle({method: req.method, path: url.pathname, query: url.searchParams, body: raw ? JSON.parse(raw) : {}, signal: controller.signal});
      if (res.destroyed) return; res.writeHead(result?.status || 200, {'Content-Type': 'application/json'}); res.end(JSON.stringify(result?.data));
    } catch (error) {if (res.destroyed) return; res.writeHead(error.statusCode || 500, {'Content-Type': 'application/json'}); res.end(JSON.stringify({error: {message: error.message}}));}
  }); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const send = (suffix, method = 'GET', body) => new Promise((resolve, reject) => {
    const serialized = body === undefined ? undefined : JSON.stringify(body), req = http.request({host: '127.0.0.1', port: server.address().port, path: '/api/civitai/studio' + suffix,
      method, headers: {'Content-Type': 'application/json', ...(serialized === undefined ? {} : {'Content-Length': Buffer.byteLength(serialized)})}}, res => {
      let raw = ''; res.setEncoding('utf8'); res.on('data', chunk => raw += chunk); res.on('end', () => resolve({status: res.statusCode, body: JSON.parse(raw), bytes: Buffer.byteLength(raw)}));
    }); req.on('error', reject); req.end(serialized);
  });
  const summary = (suffix, body, query = {}, method = body === undefined ? 'GET' : 'POST') => send(suffix + '?' + new URLSearchParams({view: 'summary', ...query}), method, body);
  t.after(async () => {state.hold = null; server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close(); db.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(dataDir)); assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative) && path.basename(dataDir).startsWith('awiw-studio-summary-')); await rm(dataDir, {recursive: true, force: true});});
  return {dataDir, db, state, server, send, summary, operations: () => service.operations, service: () => service,
    reopen: async () => {await service.close(); service = await createCivitaiStudioService(options);}};
}

test('Studio owner guards removals and merges one image without changing other snapshots or the raw operation contract', async t => {
  const f = await fixture(t), op = f.operations(); assert.equal(Object.keys(op).length, 26);
  const draft = await op.createDraft({kind: 'article', title: 'Local fixture', imageIds: ['image_one', 'image_two']}), second = await op.createDraft({kind: 'article'});
  const updated = await op.saveDraft({draftId: draft.id, revision: draft.revision, imageUpdate: {galleryId: 'image_one', positive: 'Edited positive', hideMeta: true}});
  assert.deepEqual(updated.images[1], draft.images[1]); assert.deepEqual(updated.images[0].meta, draft.images[0].meta); assert.equal(updated.images[0].positive, 'Edited positive'); assert.equal(updated.images[0].hideMeta, true);
  await assert.rejects(op.saveDraft({draftId: draft.id, revision: draft.revision, imageUpdate: {galleryId: 'image_one', negative: 'stale'}}), {statusCode: 409});
  await assert.rejects(op.saveDraft({draftId: draft.id, revision: updated.revision, imageUpdate: {galleryId: 'foreign', positive: 'foreign'}}), {statusCode: 404});
  const attached = await op.addDraftAttachment({draftId: draft.id, revision: updated.revision, name: 'notes.txt', base64: Buffer.from('fixture bytes').toString('base64')}), assetId = attached.attachments[0].id;
  await assert.rejects(op.removeAttachment({assetId, draftId: second.id, revision: second.revision}), {statusCode: 404});
  await assert.rejects(op.removeAttachment({assetId, draftId: draft.id, revision: updated.revision}), {statusCode: 409});
  await assert.rejects(op.removeDraft({draftId: draft.id, revision: updated.revision}), {statusCode: 409});
  assert.equal((await readFile(path.join(f.dataDir, 'studio-attachments', assetId))).toString(), 'fixture bytes');
  const removed = await op.removeAttachment({assetId, draftId: draft.id, revision: attached.revision}); assert.equal(removed.attachments.length, 0);
  assert.deepEqual(await op.removeDraft({draftId: draft.id, revision: removed.revision}), {removed: true});
  assert.deepEqual(await op.removeDraft({draftId: second.id}), {removed: true}); assert.deepEqual(await readdir(path.join(f.dataDir, 'studio-attachments')), []);
  assert.equal(f.state.remoteCalls.length, 0);
});

test('summary draft metadata and filtered headers omit bodies, prompts, HTML, checkpoints and raw errors', async t => {
  const f = await fixture(t), created = await f.summary('/drafts', {kind: 'article', title: 'Fixture article', content: 'Private body\n'.repeat(1000), imageIds: ['image_one', 'image_two']});
  assert.equal(created.status, 201); const draft = created.body.draft; assert.equal(draft.imageCount, 2); assert.equal(draft.attachmentCount, 0); assert.equal(draft.contentLength, 13000);
  for (const key of ['images', 'content', 'detail', 'previewHtml', 'uploads', 'error', 'submissionId']) assert.ok(!(key in draft)); assert.ok(!JSON.stringify(created.body).includes('private'));
  const direct = await f.operations().getDraft({draftId: draft.id, view: 'summary'}); assert.ok(!('previewHtml' in direct)); assert.ok('previewHtml' in await f.operations().getDraft({draftId: draft.id}));
  await f.summary('/drafts', {kind: 'images', title: 'Image post'});
  const list = await f.summary('/drafts', undefined, {q: 'article', kind: 'article', state: 'local', limit: '1'}); assert.equal(list.body.total, 1); assert.equal(list.body.items[0].id, draft.id); assert.ok(list.body.items[0].createdAt); assert.ok(!('contentLength' in list.body.items[0]));
  const raw = await f.operations().getDraft({draftId: draft.id}); raw.remote = {id: 41, url: 'https://private.invalid/?token=secret', status: 'Draft'}; raw.uploads = {signed: 'private'};
  f.db.prepare('UPDATE drafts SET payload=?,state=?,error=? WHERE id=?').run(JSON.stringify(raw), 'partial', 'C:\\private\\models?token=secret', draft.id);
  const got = await f.summary('/drafts/' + draft.id); assert.equal(got.body.draft.hasError, true); assert.equal(got.body.draft.remote.pageUrl, 'https://civitai.com/articles/41'); assert.equal(got.body.draft.remote.unpublished, true); assert.ok(!JSON.stringify(got.body).includes('private'));
  assert.equal((await f.summary('/drafts/' + draft.id, {revision: raw.revision, title: 'blocked'})).status, 409); assert.equal(f.state.remoteCalls.length, 0);
});

test('strict Studio summary routes reject unsupported fields and remote actions before any local or remote work', async t => {
  const f = await fixture(t), draft = await f.operations().createDraft({kind: 'article', imageIds: ['image_one']}); f.state.galleryCalls = [];
  for (const route of ['/drafts?view=summary&view=summary', '/drafts?view=raw', '/drafts?view=summary&offset=01', '/drafts?view=summary&limit=101', '/drafts?view=summary&kind=video', '/drafts?view=summary&state=failed', '/drafts?view=summary&q=%C2%85', '/drafts?view=summary&q=%E2%80%8B']) assert.equal((await f.send(route)).status, 400);
  for (const suffix of ['/drafts/' + draft.id + '/review', '/drafts/' + draft.id + '/submit', '/drafts/' + draft.id + '/recover']) assert.equal((await f.summary(suffix, {})).status, 400);
  assert.equal((await f.summary('/resource-profile', {})).status, 400);
  for (const suffix of ['/drafts/' + draft.id + '/export', '/resources', '/resource-previews']) assert.equal((await f.summary(suffix, {})).status, 405);
  assert.equal((await f.summary('/import', {})).status, 400);
  for (const body of [{kind: 'video'}, {kind: 'article', state: 'local'}, {kind: 'article', title: 'bad\u0000'}, {kind: 'article', title: 'bad\u200b'}, {kind: 'article', imageIds: ['image_one', 'image_one']}, {kind: 'article', imageIds: ['C:\\private\\photo.png']}, {kind: 'article', template: 'unknown'}, {kind: 'article', content: 'bad\u0000'}]) assert.equal((await f.summary('/drafts', body)).status, 400);
  for (const body of [{revision: draft.revision}, {revision: draft.revision, images: []}, {revision: draft.revision, remote: {id: 1}}, {revision: draft.revision, kind: 'images'}, {revision: '1', title: 'bad'}, {revision: 1, category: {id: 1, name: 'fixture', raw: 'private'}}]) assert.equal((await f.summary('/drafts/' + draft.id, body)).status, 400);
  for (const body of [{revision: 1, galleryId: 'image_one'}, {revision: 1, galleryId: 'image_one', meta: {}}, {revision: 1, galleryId: 'image_one', hideMeta: 'true'}, {revision: 1, galleryId: 'image_one', resources: [{versionId: '11'}]}, {revision: 1, galleryId: 'image_one', resources: [{versionId: 11}, {versionId: 11}]}, {revision: 1, galleryId: 'image_one', resources: [{versionId: 11, weight: 101}]}]) assert.equal((await f.summary('/drafts/' + draft.id + '/image', body)).status, 400);
  for (const query of [{field: 'error', galleryId: 'image_one'}, {field: 'uploads', galleryId: 'image_one'}, {field: 'content', galleryId: 'image_one'}, {field: 'positive'}, {field: 'positive', galleryId: 'C:\\private\\photo'}, {field: 'detail', revision: '0'}, {field: 'detail', limit: '32001'}]) assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, query)).status, 400);
  assert.equal((await f.summary('/assets/attachment_00000000-0000-0000-0000-000000000000')).status, 405);
  assert.equal((await f.summary('/categories', { unsupported: true })).status, 400);
  assert.equal((await f.operations().listDrafts()).items.length, 1); assert.equal(f.state.galleryCalls.length, 0); assert.equal(f.state.remoteCalls.length, 0);
});

test('explicit draft text pages preserve every UTF16 unit, complete surrogate pairs and pin the owner revision', async t => {
  const f = await fixture(t), content = 'A🙂B\ud800C\n끝', created = await f.summary('/drafts', {kind: 'article', content, imageIds: ['image_one']}); const draft = created.body.draft;
  const first = await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', offset: '0', limit: '2'}); assert.equal(first.body.text, 'A🙂'); assert.equal(first.body.nextOffset, 3); assert.equal(first.body.total, content.length);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', offset: '2'})).status, 400);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', offset: String(content.length + 1)})).status, 400);
  const pieces = [first.body.text]; let offset = first.body.nextOffset;
  while (offset < content.length) {const current = await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', offset: String(offset), limit: '2', revision: String(draft.revision)}); assert.equal(current.status, 200); pieces.push(current.body.text); offset = current.body.nextOffset;}
  assert.equal(pieces.join(''), content);
  const prompt = await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'positive', galleryId: 'image_one', limit: '7'}); assert.equal(prompt.body.field, 'positive'); assert.equal(prompt.body.galleryId, 'image_one'); assert.equal(prompt.body.text, 'Fixture');
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'negative', galleryId: 'foreign'})).status, 404);
  const updated = await f.summary('/drafts/' + draft.id, {revision: draft.revision, detail: 'Updated description'}); assert.equal(updated.status, 200);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', offset: '3', revision: String(draft.revision)})).status, 409);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'detail'})).body.text, 'Updated description');
  const current = await f.operations().getDraft({draftId: draft.id}); current.content = 'x'.repeat(1048577); f.db.prepare('UPDATE drafts SET payload=? WHERE id=?').run(JSON.stringify(current), draft.id);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content'})).status, 502, 'Oversized legacy text never advances a silently clipped page.');
});

test('scalar and one-image edits retain all other source metadata and enforce image ownership under the draft lock', async t => {
  const f = await fixture(t), created = await f.summary('/drafts', {kind: 'article', title: 'Article', imageIds: ['image_one', 'image_two']}), draft = created.body.draft;
  f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{id: 9, name: 'tutorial'}]));
  const scalar = await f.summary('/drafts/' + draft.id, {revision: draft.revision, detail: 'Description', tags: ['test'], rating: 'PG13', category: {id: 9, name: 'tutorial'}, modelVersionId: 11}); assert.equal(scalar.status, 200);
  const before = await f.operations().getDraft({draftId: draft.id});
  const edited = await f.summary('/drafts/' + draft.id + '/image', {revision: before.revision, galleryId: 'image_one', positive: 'Edited prompt', negative: '', hideMeta: true, resources: [{versionId: 22, weight: -2, included: false, name: 'Updated model', versionName: 'v2', type: 'LoRA'}]}); assert.equal(edited.status, 200);
  const after = await f.operations().getDraft({draftId: draft.id}); assert.deepEqual(after.images[1], before.images[1]); assert.deepEqual(after.images[0].meta, before.images[0].meta); assert.equal(after.images[0].positive, 'Edited prompt'); assert.equal(after.images[0].resources[0].versionId, 22);
  const images = await f.summary('/drafts/' + draft.id + '/images', undefined, {offset: '1', limit: '1', revision: String(after.revision)}); assert.equal(images.body.total, 2); assert.equal(images.body.items[0].galleryId, 'image_two'); assert.ok(!JSON.stringify(images.body).includes('private')); assert.ok(!('positive' in images.body.items[0])); assert.ok(!('meta' in images.body.items[0]));
  assert.equal((await f.summary('/drafts/' + draft.id + '/image', {revision: after.revision, galleryId: 'foreign', positive: 'Foreign'})).status, 404);
  assert.equal((await f.summary('/drafts/' + draft.id + '/images', undefined, {revision: String(before.revision)})).status, 409);
  const cover = await f.summary('/drafts/' + draft.id + '/cover', {revision: after.revision, imageId: 'image_cover'}); assert.equal(cover.status, 200); assert.equal(cover.body.draft.coverId, 'image_cover'); assert.equal(cover.body.draft.imageCount, 3);
  const cleared = await f.summary('/drafts/' + draft.id + '/cover', {revision: cover.body.draft.revision, imageId: ''}); assert.equal(cleared.body.draft.coverId, ''); assert.equal(cleared.body.draft.imageCount, 2);
  assert.equal(f.state.remoteCalls.length, 0);
});

test('local categories and template headers avoid refresh calls and immutable template text is explicitly paged', async t => {
  const f = await fixture(t); assert.deepEqual((await f.summary('/categories')).body.items, []);
  f.db.prepare("INSERT OR REPLACE INTO settings VALUES('categories',?)").run(JSON.stringify([{id: 9, name: 'tutorial'}])); assert.deepEqual((await f.summary('/categories')).body.items, [{id: 9, name: 'tutorial'}]);
  const initial = await f.summary('/templates'); assert.deepEqual(initial.body.items.map(item => item.id), ['guide', 'release', 'workflow', 'formatting']); assert.ok(initial.body.items.every(item => item.builtin && !('content' in item)));
  const content = 'Header\n🙂\nBody 끝', saved = await f.summary('/templates', {name: 'Fixture template', content}); assert.equal(saved.status, 201); assert.equal(saved.body.template.builtin, false); assert.equal(saved.body.template.contentLength, content.length);
  const list = await f.summary('/templates', undefined, {q: 'Fixture', limit: '1'}); assert.equal(list.body.total, 1); assert.equal(list.body.items[0].id, saved.body.template.id);
  const read = await f.summary('/templates/' + saved.body.template.id + '/text', undefined, {offset: '0', limit: '32000'}); assert.equal(read.body.text, content); assert.equal(read.body.hasMore, false);
  const created = await f.summary('/drafts', {kind: 'article', template: saved.body.template.id}); assert.equal(created.body.draft.contentLength, content.length);
  const count = (await f.operations().listDrafts()).items.length; assert.equal((await f.summary('/drafts', {kind: 'article', template: 'template_00000000-0000-0000-0000-000000000000', imageIds: ['image_other']})).status, 404); assert.equal(f.state.galleryCalls.length, 0); assert.equal((await f.operations().listDrafts()).items.length, count);
  await f.reopen(); assert.equal((await f.summary('/templates/' + saved.body.template.id + '/text')).body.text, content); assert.equal(f.state.remoteCalls.length, 0);
});

test('summary attachment size and identity guards preserve raw thirty-MiB behavior and staged-file ownership', async t => {
  const f = await fixture(t), draft = (await f.summary('/drafts', {kind: 'article'})).body.draft, other = (await f.summary('/drafts', {kind: 'article'})).body.draft;
  const tiny = Buffer.from('fixture bytes').toString('base64');
  for (const body of [{revision: draft.revision, name: '../notes.txt', base64: tiny}, {revision: draft.revision, name: 'C:\\notes.txt', base64: tiny}, {revision: draft.revision, name: 'notes.exe', base64: tiny}, {revision: draft.revision, name: 'notes.txt', base64: 'Zg'}, {revision: draft.revision, name: 'notes.txt', base64: ''}, {revision: draft.revision, name: 'notes.txt', base64: Buffer.alloc(1048577).toString('base64')}]) assert.equal((await f.summary('/drafts/' + draft.id + '/attachments', body)).status, 400);
  assert.deepEqual(await readdir(path.join(f.dataDir, 'studio-attachments')), []);
  const attached = await f.summary('/drafts/' + draft.id + '/attachments', {revision: draft.revision, name: 'notes.txt', base64: Buffer.alloc(1048576, 1).toString('base64')}); assert.equal(attached.status, 201); const current = attached.body.draft, asset = current.attachments[0]; assert.equal(asset.size, 1048576); assert.match(asset.digest, /^[a-f0-9]{64}$/); assert.ok(!('filename' in asset));
  assert.equal((await f.summary('/assets/' + asset.id, {draftId: other.id, revision: other.revision}, {}, 'DELETE')).status, 404);
  assert.equal((await f.summary('/assets/' + asset.id, {draftId: draft.id, revision: draft.revision}, {}, 'DELETE')).status, 409); assert.equal((await f.summary('/assets/' + asset.id, {revision: current.revision}, {}, 'DELETE')).status, 400);
  assert.equal((await readFile(path.join(f.dataDir, 'studio-attachments', asset.id))).length, 1048576);
  const removed = await f.summary('/assets/' + asset.id, {draftId: draft.id, revision: current.revision}, {}, 'DELETE'); assert.equal(removed.body.draft.attachments.length, 0);
  const raw = await f.send('/drafts/' + draft.id + '/attachments', 'POST', {revision: removed.body.draft.revision, name: 'raw-large.txt', base64: Buffer.alloc(2 * 1048576, 2).toString('base64')}); assert.equal(raw.status, 201); assert.equal(raw.body.attachments[0].size, 2 * 1048576);
  assert.equal((await f.send('/assets/' + raw.body.attachments[0].id, 'DELETE')).status, 200, 'Raw removal still permits no draft ID or revision.'); assert.equal(f.state.remoteCalls.length, 0);
});

test('summary duplicate and removal guard source revision without repeating writes or touching Gallery originals', async t => {
  const f = await fixture(t), draft = (await f.summary('/drafts', {kind: 'article', content: 'Copy body', imageIds: ['image_one']})).body.draft;
  const attached = (await f.summary('/drafts/' + draft.id + '/attachments', {revision: draft.revision, name: 'notes.txt', base64: Buffer.from('copy bytes').toString('base64')})).body.draft;
  assert.equal((await f.summary('/drafts/' + draft.id + '/duplicate', {revision: draft.revision})).status, 409);
  const copied = await f.summary('/drafts/' + draft.id + '/duplicate', {revision: attached.revision}); assert.equal(copied.status, 201); assert.notEqual(copied.body.draft.id, draft.id); assert.equal(copied.body.draft.revision, 1); assert.notEqual(copied.body.draft.attachments[0].id, attached.attachments[0].id);
  const calls = f.state.galleryCalls.length; assert.equal((await f.summary('/drafts/' + draft.id, {revision: draft.revision}, {}, 'DELETE')).status, 409);
  assert.equal((await f.summary('/drafts/' + draft.id, {revision: attached.revision}, {}, 'DELETE')).body.draftId, draft.id); assert.equal((await f.summary('/drafts/' + draft.id)).status, 404); assert.equal((await f.summary('/drafts/' + copied.body.draft.id)).status, 200);
  assert.equal(f.state.galleryCalls.length, calls); assert.equal(f.state.remoteCalls.length, 0);
});

test('failed guarded edits and removals keep the previous SQLite rows and staged bytes and redact storage errors', async t => {
  const f = await fixture(t), draft = (await f.summary('/drafts', {kind: 'article'})).body.draft, attached = (await f.summary('/drafts/' + draft.id + '/attachments', {revision: draft.revision, name: 'notes.txt', base64: Buffer.from('durable bytes').toString('base64')})).body.draft;
  f.db.prepare('INSERT INTO reviews VALUES(?,?,?,?,?)').run('fixture-review', draft.id, attached.revision, Date.now() + 10000, 'fixture');
  f.db.exec("CREATE TRIGGER reject_review_delete BEFORE DELETE ON reviews BEGIN SELECT RAISE(ABORT,'C:/private/credential/token=secret'); END;");
  const assetId = attached.attachments[0].id;
  for (const [suffix, body, method] of [['/drafts/' + draft.id, {revision: attached.revision, title: 'failed'}, 'POST'], ['/assets/' + assetId, {draftId: draft.id, revision: attached.revision}, 'DELETE'], ['/drafts/' + draft.id, {revision: attached.revision}, 'DELETE']]) {
    const result = await f.summary(suffix, body, {}, method); assert.equal(result.status, 500); assert.ok(!JSON.stringify(result.body).includes('private'));
  }
  assert.equal((await f.summary('/drafts/' + draft.id)).body.draft.revision, attached.revision); assert.equal((await readFile(path.join(f.dataDir, 'studio-attachments', assetId))).toString(), 'durable bytes');
  f.db.exec('DROP TRIGGER reject_review_delete'); assert.equal((await f.summary('/assets/' + assetId, {draftId: draft.id, revision: attached.revision}, {}, 'DELETE')).status, 200);
});

test('same draft lock rejects concurrent scalar, image, duplicate and removal writes while Gallery staging is pending', async t => {
  const f = await fixture(t), draft = (await f.summary('/drafts', {kind: 'article', imageIds: ['image_one']})).body.draft, entered = Promise.withResolvers(), release = Promise.withResolvers();
  f.state.hold = async () => {entered.resolve(); await release.promise;}; const adding = f.summary('/drafts/' + draft.id + '/images', {revision: draft.revision, imageIds: ['image_two']}); await entered.promise;
  for (const [suffix, body, method] of [['', {revision: draft.revision, title: 'Concurrent scalar'}, 'POST'], ['/image', {revision: draft.revision, galleryId: 'image_one', positive: 'Concurrent image'}, 'POST'], ['/duplicate', {revision: draft.revision}, 'POST'], ['', {revision: draft.revision}, 'DELETE']]) assert.equal((await f.summary('/drafts/' + draft.id + suffix, body, {}, method)).status, 409);
  release.resolve(); const added = await adding; assert.equal(added.body.draft.imageCount, 2); assert.equal(added.body.draft.revision, 2); f.state.hold = null;
  assert.equal((await f.summary('/drafts/' + draft.id + '/duplicate', {revision: draft.revision})).status, 409); assert.equal((await f.operations().listDrafts()).items.length, 1);
});

test('accepted local HTTP writes complete after disconnect and are recovered by read without repeating them', async t => {
  const f = await fixture(t), entered = Promise.withResolvers(), release = Promise.withResolvers(); f.state.hold = async () => {entered.resolve(); await release.promise;};
  const serialized = JSON.stringify({kind: 'article', title: 'Accepted disconnected draft', imageIds: ['image_one']}), req = http.request({host: '127.0.0.1', port: f.server.address().port, path: '/api/civitai/studio/drafts?view=summary', method: 'POST', headers: {'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(serialized)}});
  req.on('error', () => {}); req.end(serialized); await entered.promise; req.destroy(); release.resolve();
  let list; for (let n = 0; n < 100; n++) {list = await f.summary('/drafts'); if (list.body.total === 1) break; await turn();}
  assert.equal(list.body.total, 1); assert.equal(list.body.items[0].title, 'Accepted disconnected draft'); assert.equal((await f.summary('/drafts/' + list.body.items[0].id)).body.draft.imageCount, 1); assert.equal(f.state.galleryCalls.length, 1); assert.equal(f.state.remoteCalls.length, 0);
});

test('maximum image metadata page and explicit hostile text pages remain bounded with every identity and offset intact', async t => {
  const f = await fixture(t), hostile = '\ud800\u0001한글🙂"\\'.repeat(50), resources = Array.from({length: 20}, (_, index) => ({versionId: index + 1, type: hostile, name: hostile, versionName: hostile, included: true, weight: 100}));
  const draft = await f.operations().createDraft({kind: 'article', imageIds: Array.from({length: 100}, (_, index) => 'image_' + index)});
  for (const image of draft.images) {image.name = 'C:\\private\\image.png'; image.resources = resources; image.positive = '\ud800'.repeat(32768);}
  draft.content = '\ud800'.repeat(1048576); f.db.prepare('UPDATE drafts SET payload=? WHERE id=?').run(JSON.stringify(draft), draft.id);
  const ids = []; for (let offset = 0; offset < 100; offset += 20) {const result = await f.summary('/drafts/' + draft.id + '/images', undefined, {offset: String(offset), limit: '20'}); assert.equal(result.status, 200); assert.equal(result.body.items.length, 20); assert.equal(result.body.total, 100); assert.ok(result.bytes <= 512000); assert.equal(result.body.items[0].name, 'image.png'); assert.equal(result.body.items[0].resourcesTruncated, true); assert.ok(!JSON.stringify(result.body).includes('private')); ids.push(...result.body.items.map(item => item.galleryId));}
  assert.deepEqual(ids, Array.from({length: 100}, (_, index) => 'image_' + index));
  const text = await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content', limit: '32000'}); assert.equal(text.body.text.length, 32000); assert.equal(text.body.nextOffset, 32000); assert.equal(text.body.total, 1048576); assert.ok(text.bytes < 193000);
});

test('maximum safe revision cannot publish an unsafe increment and raw object queries retain compatibility', async t => {
  const f = await fixture(t), draft = await f.operations().createDraft({kind: 'article', title: 'Stable title'});
  f.db.prepare('UPDATE drafts SET revision=? WHERE id=?').run(Number.MAX_SAFE_INTEGER, draft.id);
  const result = await f.summary('/drafts/' + draft.id, {revision: Number.MAX_SAFE_INTEGER, title: 'Unsafe revision'}); assert.equal(result.status, 409);
  const current = await f.operations().getDraft({draftId: draft.id}); assert.equal(current.title, 'Stable title'); assert.equal(current.revision, Number.MAX_SAFE_INTEGER);
  assert.equal((await f.service().handle({method: 'GET', path: '/api/civitai/studio/templates', query: {}})).data.items.length, 4);
  const summary = await f.service().handle({method: 'GET', path: '/api/civitai/studio/drafts', query: {view: 'summary', q: 'Stable'}}); assert.equal(summary.data.items[0].id, draft.id);
});

test('summary SQLite text writes reject unpaired surrogates while JSON body text preserves their exact code units', async t => {
  const f = await fixture(t);
  assert.equal((await f.summary('/drafts', {kind: 'article', title: 'Title\ud800', imageIds: ['image_one']})).status, 400);
  for (const body of [{name: 'Name\ud800', content: 'Body'}, {name: 'Name', content: 'Body\ud800'}]) assert.equal((await f.summary('/templates', body)).status, 400);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM drafts').get().n, 0); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM templates').get().n, 0); assert.equal(f.state.galleryCalls.length, 0);
  const content = 'Body\ud800', draft = (await f.summary('/drafts', {kind: 'article', content, imageIds: ['image_one']})).body.draft;
  assert.equal((await f.summary('/drafts/' + draft.id, {revision: draft.revision, title: 'Title\ud800'})).status, 400);
  const edited = await f.summary('/drafts/' + draft.id + '/image', {revision: draft.revision, galleryId: 'image_one', positive: 'Prompt\ud800'}); assert.equal(edited.status, 200);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'content'})).body.text, content);
  assert.equal((await f.summary('/drafts/' + draft.id + '/text', undefined, {field: 'positive', galleryId: 'image_one'})).body.text, 'Prompt\ud800');
  assert.equal((await f.summary('/drafts/' + draft.id)).body.draft.title, ''); assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM templates').get().n, 0);
});
