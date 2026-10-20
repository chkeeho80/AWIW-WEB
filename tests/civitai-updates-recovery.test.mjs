import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { promises as fs } from 'node:fs';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createCivitaiUpdatesService } from '../backend/civitai-updates.mjs';

const root = '/api/civitai/updates';
const date = '2026-09-01T10:00:00.000Z';
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const page = items => ({ result: { data: { json: { items } } } });
const change = (id, extra = {}) => ({ id, title: `Release ${id}`, effectiveAt: date, updatedAt: date, content: '<p>Complete release notes.</p>', type: 'feature', tags: [], sticky: false, disabled: false, ...extra });
const article = (id, extra = {}) => ({ id, title: `Article ${id}`, publishedAt: date, updatedAt: date, tags: [{ name: 'announcement' }], user: { username: 'JustMaier' }, content: '<p>Complete article body.</p>', ...extra });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
const cancelled = error => error.statusCode === 499;
const stopped = error => [499, 503].includes(error.statusCode) || error.name === 'AbortError';
async function bounded(promise, message) {
  let timer;
  try {
    return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(message)), 2000); })]);
  } finally { clearTimeout(timer); }
}
async function fixture(t, handler = () => json(page([])), options = {}) {
  const dir = await mkdtemp(join(tmpdir(), 'awiw-updates-recovery-'));
  const calls = [];
  const service = await createCivitaiUpdatesService({
    ...options,
    dataDir: dir,
    fetchImpl: async (url, requestOptions) => {
      calls.push({ url: new URL(url), options: requestOptions });
      const parsed=new URL(url);return parsed.pathname==='/api/v1/articles'&&parsed.searchParams.get('username')==='CivitaiOfficial'?json({items:[]}):handler(parsed, requestOptions);
    },
  });
  const db = new DatabaseSync(join(dir, 'civitai-updates.sqlite3'));
  t.after(async () => {
    await service.close();
    db.close();
    const scope = relative(tmpdir(), dir);
    assert.ok(scope && !isAbsolute(scope) && !scope.startsWith('..'));
    await rm(dir, { recursive: true, force: true });
  });
  const count = table => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
  const http = (path = '', method = 'GET', body = {}, query = {}) => service.handle({ method, path: root + path, body, query: new URLSearchParams(query) });
  return { dir, db, calls, service, op: service.operations, count, http };
}
async function archived(op) {
  for (let n = 0; n < 200; n++) {
    const snapshot = await op.listUpdates();
    if (!snapshot.sources.some(source => source.archivePending)) return snapshot;
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  throw new Error('Article archive did not settle.');
}

test('Updates common operations are frozen and detached, reject invalid input and pre-cancel before provider access', async t => {
  const x = await fixture(t);
  assert.ok(Object.isFrozen(x.op));
  assert.deepEqual(Object.keys(x.op).sort(), ['getCachedUpdate', 'getUpdate', 'listUpdates', 'openMedia', 'refreshUpdate', 'refreshUpdates']);
  const initial = await x.op.listUpdates();
  initial.sources[0].error = 'returned mutation';
  initial.items.push({ id: 99 });
  assert.equal((await x.op.listUpdates()).items.length, 0);
  assert.equal((await x.op.listUpdates()).sources[0].error, '');
  for (const input of [null, [], 1, new Date()]) await assert.rejects(x.op.listUpdates(input), error => error.statusCode === 400);
  await assert.rejects(x.op.listUpdates({}, { signal: {} }), error => error.statusCode === 400);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(x.op.refreshUpdates({ source: 'changelog' }, { signal: controller.signal }), cancelled);
  assert.equal(x.calls.length, 0);
  assert.equal(x.count('feeds'), 0);
});

test('an invalid later provider item leaves no staged media registration or partial feed', async t => {
  const valid = change(1, { content: '<p>Good</p><img src="https://image.civitai.com/only-uncommitted.jpg">' });
  const x = await fixture(t, () => json(page([valid, change(2, { title: '' })])));
  const result = await x.op.refreshUpdates({ source: 'changelog', force: true });
  assert.match(result.sources.find(source => source.id === 'changelog').error, /identity|title/);
  assert.equal(x.count('items'), 0);
  assert.equal(x.count('media'), 0);
  assert.deepEqual(await readdir(join(x.dir, 'civitai-updates-media')), []);
});

test('failed feed SQLite commit rolls back media and items and a later refresh retries normally', async t => {
  const valid = change(1, { content: '<img src="https://image.civitai.com/committed-on-retry.jpg"><p>Good</p>' });
  const x = await fixture(t, () => json(page([valid])));
  x.db.exec("CREATE TRIGGER reject_update_insert BEFORE INSERT ON items BEGIN SELECT RAISE(ABORT,'fixture commit failed'); END;");
  const failed = await x.op.refreshUpdates({ source: 'changelog', force: true });
  assert.match(failed.sources.find(source => source.id === 'changelog').error, /fixture commit failed/);
  assert.equal(x.count('items'), 0);
  assert.equal(x.count('media'), 0);
  assert.equal(failed.sources.find(source => source.id === 'changelog').observedAt, '');
  x.db.exec('DROP TRIGGER reject_update_insert');
  const retried = await x.op.refreshUpdates({ source: 'changelog', force: true });
  assert.equal(retried.items.length, 1);
  assert.equal(retried.sources.find(source => source.id === 'changelog').error, '');
  assert.equal(x.count('media'), 1);
});

test('failure to persist a refresh attempt never leaves a rejected in-flight feed blocking retry', async t => {
  const x = await fixture(t, () => json(page([change(1)])));
  x.db.exec("CREATE TRIGGER reject_feed_attempt BEFORE INSERT ON feeds BEGIN SELECT RAISE(ABORT,'fixture attempt failed'); END;");
  await assert.rejects(x.op.refreshUpdates({ source: 'changelog', force: true }), /fixture attempt failed/);
  assert.equal(x.calls.length, 0);
  x.db.exec('DROP TRIGGER reject_feed_attempt');
  const retried = await x.op.refreshUpdates({ source: 'changelog', force: true });
  assert.equal(retried.items.length, 1);
  assert.equal(x.calls.length, 1);
});

test('failed article body commit retains its saved body and rolls back newly staged inline media', async t => {
  let changed = false;
  const x = await fixture(t, url => {
    if (url.pathname === '/api/v1/articles') return json({ items: [article(5)] });
    return json(article(5, changed ? { content: '<p>New body</p><img src="https://image.civitai.com/retried-article.jpg">' } : {}));
  });
  await x.op.refreshUpdates({ source: 'articles' }); await archived(x.op);
  const original = await x.op.getUpdate({ source: 'announcement', id: 5 });
  assert.equal(x.count('media'), 0); changed = true;
  x.db.exec("CREATE TRIGGER reject_article_update BEFORE UPDATE ON items BEGIN SELECT RAISE(ABORT,'fixture article save failed'); END;");
  const failed = await x.op.refreshUpdate({ source: 'announcement', id: 5 });
  assert.equal(failed.cached, true);
  assert.match(failed.warning, /fixture article save failed/);
  assert.equal(failed.item.body, original.item.body);
  assert.equal(failed.item.bodyFetchedAt, original.item.bodyFetchedAt);
  assert.equal(x.count('media'), 0);
  x.db.exec('DROP TRIGGER reject_article_update');
  const retried = await x.op.refreshUpdate({ source: 'announcement', id: 5 });
  assert.match(retried.item.body, /New body/);
  assert.equal(retried.warning, '');
  assert.equal(x.count('media'), 1);
});

test('article detail registers its new body media while ignoring a cover outside the authoritative catalog', async t => {
  const cover = 'https://image.civitai.com/catalog-owned-cover.jpg';
  const ignored = 'https://image.civitai.com/detail-unowned-cover.jpg';
  const inline = 'https://image.civitai.com/detail-owned-inline.jpg';
  let changed = false;
  const x = await fixture(t, url => {
    if (url.pathname === '/api/v1/articles') return json({ items: [article(6, { coverImage: { url: cover } })] });
    return json(article(6, {
      coverImage: { url: changed ? ignored : cover },
      content: changed ? `<p>Changed body</p><img src="${inline}">` : '<p>Original body</p>',
    }));
  });
  await x.op.refreshUpdates({ source: 'articles' }); await archived(x.op);
  const original = await x.op.getUpdate({ source: 'announcement', id: 6 });
  changed = true;
  const refreshed = await x.op.refreshUpdate({ source: 'announcement', id: 6 });
  assert.equal(refreshed.item.previewUrl, original.item.previewUrl);
  assert.match(refreshed.item.bodyHtml, /<img/);
  assert.match(refreshed.item.body, /Changed body/);
  assert.deepEqual(x.db.prepare('SELECT url FROM media ORDER BY url').all().map(row => row.url), [cover, inline].sort());
  assert.equal(x.count('media'), 2);
});

test('one cancelled feed subscriber does not cancel another subscriber or roll back its valid cached result', async t => {
  const started = deferred(), response = deferred();
  const x = await fixture(t, (_url, options) => { started.resolve(options.signal); return response.promise; });
  const controller = new AbortController();
  const input = { source: 'changelog', force: true };
  const first = x.op.refreshUpdates(input, { signal: controller.signal });
  input.source = 'articles';
  const rejected = assert.rejects(first, cancelled);
  const second = x.op.refreshUpdates({ source: 'changelog', force: true });
  const providerSignal = await started.promise;
  controller.abort();
  await bounded(rejected, 'Cancelled feed subscriber did not stop waiting.');
  assert.equal(providerSignal.aborted, false);
  response.resolve(json(page([change(7)])));
  const completed = await second;
  assert.deepEqual(completed.items.map(item => item.id), [7]);
  assert.equal(x.calls.length, 1);
  assert.equal(x.count('items'), 1);
});

test('one cancelled article subscriber leaves shared article refresh available to another reader', async t => {
  const started = deferred(), response = deferred();
  let held = false;
  const x = await fixture(t, url => {
    if (url.pathname === '/api/v1/articles') return json({ items: [article(9)] });
    if (!held) return json(article(9));
    started.resolve(); return response.promise;
  });
  await x.op.refreshUpdates({ source: 'articles' }); await archived(x.op); held = true;
  const previousCalls = x.calls.length;
  const controller = new AbortController();
  const first = x.op.refreshUpdate({ source: 'announcement', id: 9 }, { signal: controller.signal });
  const rejected = assert.rejects(first, cancelled);
  const second = x.op.refreshUpdate({ source: 'announcement', id: 9 });
  await started.promise; controller.abort();
  await bounded(rejected, 'Cancelled article subscriber did not stop waiting.');
  response.resolve(json(article(9, { content: '<p>Shared refreshed body.</p>' })));
  const result = await second;
  assert.match(result.item.body, /Shared refreshed body/);
  assert.equal(x.calls.length - previousCalls, 1);
});

test('service stop cancels a stalled response body, settles readers and preserves an empty catalog', async t => {
  const reading = deferred(); let cancelledBodies = 0;
  const x = await fixture(t, () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode('{"result":')); reading.resolve(); },
    cancel() { cancelledBodies++; },
  }), { headers: { 'Content-Type': 'application/json' } }));
  const request = x.op.refreshUpdates({ source: 'changelog' });
  const rejected = assert.rejects(request, stopped);
  await reading.promise;
  await x.service.stop();
  await bounded(rejected, 'Stopping Updates left a stalled response reader running.');
  await bounded(x.service.close(), 'Stopping Updates did not drain its response reader.');
  assert.equal(cancelledBodies, 1);
  assert.equal(x.count('items'), 0);
  assert.equal(x.count('media'), 0);
});

test('ignored-abort late provider response cannot write after Updates stop and close', async t => {
  const started = deferred(), response = deferred();
  const x = await fixture(t, (_url, options) => { started.resolve(options.signal); return response.promise; });
  const loading = x.op.refreshUpdates({ source: 'changelog' });
  const rejected = assert.rejects(loading, stopped);
  const providerSignal = await started.promise;
  await x.service.stop();
  assert.equal(providerSignal.aborted, true);
  await bounded(rejected, 'Ignored-abort provider retained the caller after stop.');
  await bounded(x.service.close(), 'Ignored-abort provider retained Updates shutdown.');
  response.resolve(json(page([change(14, { content: '<img src="https://image.civitai.com/late.jpg">' })])));
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(x.count('items'), 0);
  assert.equal(x.count('media'), 0);
});

test('ignored-abort late media response cannot leave a cache file after Updates shutdown', async t => {
  const started = deferred(), response = deferred();
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const x = await fixture(t, url => {
    if (url.hostname === 'image.civitai.com') { started.resolve(); return response.promise; }
    return json(page([change(21, { content: '<img src="https://image.civitai.com/late-media.jpg">' })]));
  });
  await x.op.refreshUpdates({ source: 'changelog' });
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  const opening = x.op.openMedia({ mediaId });
  const rejected = assert.rejects(opening, stopped);
  await started.promise; await x.service.stop();
  await bounded(rejected, 'Ignored-abort media retained its reader after stop.');
  await bounded(x.service.close(), 'Ignored-abort media retained Updates shutdown.');
  response.resolve(new Response(png));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(await readdir(join(x.dir, 'civitai-updates-media')), []);
  assert.equal(x.db.prepare('SELECT mime FROM media WHERE id=?').get(mediaId).mime, null);
});

test('Updates close is idempotent and new operations are rejected after stop', async t => {
  const x = await fixture(t);
  await x.service.stop();
  await assert.rejects(x.op.listUpdates(), error => error.statusCode === 503);
  await assert.rejects(x.op.refreshUpdates(), error => error.statusCode === 503);
  const closing = x.service.close();
  assert.equal(x.service.close(), closing);
  await closing;
  await x.service.close();
});

test('GET and HEAD retain the same shared list/detail/media contract without adding provider requests', async t => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const x = await fixture(t, url => url.hostname === 'image.civitai.com' ? new Response(png) : json(page([change(27, { content: '<img src="https://image.civitai.com/head.jpg"><p>Useful notes</p>' })])));
  await x.op.refreshUpdates({ source: 'changelog' });
  const list = await x.op.listUpdates({ source: 'changelog', q: 'useful' });
  for (const method of ['GET', 'HEAD']) {
    assert.deepEqual((await x.http('', method, {}, { source: 'changelog', q: 'useful' })).data, list);
    assert.deepEqual((await x.http('/changelog/27', method)).data, await x.op.getUpdate({ source: 'changelog', id: 27 }));
  }
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  for (const method of ['GET', 'HEAD']) {
    const result = await x.http('/media/' + mediaId, method);
    assert.equal(result.file.mime, 'image/png');
    assert.deepEqual(await result.file.handle.readFile(), png);
    await result.file.handle.close();
  }
  assert.equal(x.calls.length, 2, 'HEAD reuses cached image bytes and cached catalog.');
  assert.equal(await x.service.handle({ method: 'GET', path: root + '-adjacent' }), null);
});

test('cached image corruption and oversize bytes are rejected without serving an invalid file handle', async t => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const x = await fixture(t, url => url.hostname === 'image.civitai.com' ? new Response(png) : json(page([change(31, { content: '<img src="https://image.civitai.com/corruption.jpg">' })])));
  await x.op.refreshUpdates({ source: 'changelog' });
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  const original = await x.op.openMedia({ mediaId }); await original.handle.close();
  const previousCalls = x.calls.length;
  const file = join(x.dir, 'civitai-updates-media', mediaId);
  await writeFile(file, '<html>These bytes are not an image.</html>');
  await assert.rejects(x.op.openMedia({ mediaId }), error => error.statusCode === 502 && /format/.test(error.message));
  await writeFile(file, Buffer.alloc(16 * 1024 * 1024 + 1));
  await assert.rejects(x.op.openMedia({ mediaId }), error => error.statusCode === 502 && /byte limit/.test(error.message));
  assert.equal(x.calls.length, previousCalls);
});

test('a redirect without Location is rejected before requesting a fabricated relative image URL', async t => {
  const x = await fixture(t, url => url.hostname === 'image.civitai.com'
    ? new Response(null, { status: 302 })
    : json(page([change(33, { content: '<img src="https://image.civitai.com/missing-location.jpg">' })])));
  await x.op.refreshUpdates({ source: 'changelog' });
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  await assert.rejects(x.op.openMedia({ mediaId }), error => error.statusCode === 502 && /redirect is invalid/.test(error.message));
  assert.equal(x.calls.filter(call => call.url.hostname === 'image.civitai.com').length, 1);
  assert.equal(x.db.prepare('SELECT mime FROM media WHERE id=?').get(mediaId).mime, null);
});

test('MIME commit failure recovers already validated cache bytes on retry without another download', async t => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex'); let offline = false;
  const x = await fixture(t, url => {
    if (url.hostname !== 'image.civitai.com') return json(page([change(35, { content: '<img src="https://image.civitai.com/mime-recovery.jpg">' })]));
    if (offline) throw new Error('Retry cannot redownload these bytes.');
    return new Response(png);
  });
  await x.op.refreshUpdates({ source: 'changelog' });
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  x.db.exec("CREATE TRIGGER reject_media_mime BEFORE UPDATE ON media BEGIN SELECT RAISE(ABORT,'fixture MIME commit failed'); END;");
  await assert.rejects(x.op.openMedia({ mediaId }), /fixture MIME commit failed/);
  assert.equal(x.db.prepare('SELECT mime FROM media WHERE id=?').get(mediaId).mime, null);
  x.db.exec('DROP TRIGGER reject_media_mime'); offline = true;
  const recovered = await x.op.openMedia({ mediaId });
  assert.equal(recovered.mime, 'image/png');
  assert.deepEqual(await recovered.handle.readFile(), png); await recovered.handle.close();
  assert.equal(x.db.prepare('SELECT mime FROM media WHERE id=?').get(mediaId).mime, 'image/png');
  assert.equal(x.calls.filter(call => call.url.hostname === 'image.civitai.com').length, 1);
});

test('a caller cancelled during cached handle acquisition closes the late handle without cancelling the service', async t => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const x = await fixture(t, url => url.hostname === 'image.civitai.com' ? new Response(png) : json(page([change(37, { content: '<img src="https://image.civitai.com/cancel-open.jpg">' })])));
  await x.op.refreshUpdates({ source: 'changelog' });
  const mediaId = x.db.prepare('SELECT id FROM media').get().id;
  const original = await x.op.openMedia({ mediaId }); await original.handle.close();
  const file = join(x.dir, 'civitai-updates-media', mediaId), started = deferred(), release = deferred();
  const originalOpen = fs.open; let acquired;
  fs.open = async (path, ...args) => {
    const handle = await originalOpen(path, ...args);
    if (path === file) { acquired = handle; started.resolve(); await release.promise; }
    return handle;
  };
  try {
    const controller = new AbortController();
    const opening = x.op.openMedia({ mediaId }, { signal: controller.signal });
    const rejected = assert.rejects(opening, cancelled);
    await bounded(started.promise, 'Fixture never reached cached file acquisition.'); controller.abort();
    await bounded(rejected, 'Cancelled cache reader did not stop waiting.'); release.resolve();
    await bounded((async () => {
      for (let n = 0; n < 200; n++) {
        try { await acquired.stat(); } catch (error) { if (error.code === 'EBADF') return; throw error; }
        await new Promise(resolve => setTimeout(resolve, 5));
      }
      throw new Error('Cancelled cache reader retained its late file handle.');
    })(), 'Cancelled cache reader retained its late file handle.');
  } finally { release.resolve(); fs.open = originalOpen; }
  assert.equal((await x.op.listUpdates()).items.length, 1);
  assert.equal(x.calls.filter(call => call.url.hostname === 'image.civitai.com').length, 1);
});
