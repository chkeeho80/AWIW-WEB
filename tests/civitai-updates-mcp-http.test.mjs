import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiUpdatesService } from '../backend/civitai-updates.mjs';
import { createUpdatesHttpHandler } from '../backend/civitai-updates-http.mjs';
import { normalizeUpdate, stageUpdateMedia, updateBucket } from '../backend/civitai-updates-library.mjs';

const root = '/api/civitai/updates', date = '2026-10-02T00:00:00.000Z', secret = 'updates-summary-private-fixture-secret';
const change = (id, extra = {}) => ({ id, title: 'Release ' + id, effectiveAt: date, updatedAt: date, content: '<p>Saved release body.</p>', type: 'feature', tags: ['news'], sticky: false, disabled: false, ...extra });
const article = (id, extra = {}) => ({ id, title: 'Article ' + id, publishedAt: date, updatedAt: date, content: '<p>Saved article body.</p>', tags: [{ name: 'announcement' }], user: { username: 'JustMaier' }, ...extra });
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const gate = () => ({ entered: deferred(), release: deferred() });

async function fixture(t) {
  const directory = await realpath(await mkdtemp(join(tmpdir(), 'awiw-updates-mcp-http-')));
  const state = { calls: [], operations: [], requests: [], changes: [], articles: [], details: new Map(), providerStatus: 200,
    feedGate: null, detailGate: null, disconnected: deferred(), secondRefresh: deferred(), prefs: { configured: false, mask: 0, revision: 0 } };
  const fetchImpl = async (value, options) => {
    const url = new URL(String(value)); state.calls.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), signal: options.signal, headers: options.headers });
    if (state.providerStatus !== 200) return Response.json({ error: { message: secret, path: directory } }, { status: state.providerStatus });
    if (url.pathname.includes('changelog.getInfinite')) {
      if (state.feedGate) { const waiting = state.feedGate; waiting.entered.resolve(options.signal); await waiting.release.promise; }
      return Response.json({ result: { data: { json: { items: state.changes, nextCursor: null } } } });
    }
    if (url.pathname === '/api/v1/articles') return Response.json({ items: state.articles.filter(item=>item.user.username.toLowerCase()===url.searchParams.get('username').toLowerCase()), metadata: { nextCursor: 'private-provider-cursor-' + secret } });
    const id = Number(url.pathname.match(/^\/api\/v1\/articles\/(\d+)$/)?.[1]);
    if (id) {
      if (state.detailGate) { const waiting = state.detailGate; waiting.entered.resolve(options.signal); await waiting.release.promise; }
      return Response.json(state.details.get(id) || state.articles.find(item => item.id === id) || article(id));
    }
    throw new Error('Unexpected provider/media request ' + value + ' ' + secret);
  };
  const service = await createCivitaiUpdatesService({ dataDir: directory, fetchImpl, getContentRatings: () => state.prefs });
  const db = new DatabaseSync(join(directory, 'civitai-updates.sqlite3'));
  const operations = Object.fromEntries(Object.entries(service.operations).map(([name, operation]) => [name, (...args) => {
    state.operations.push(name); if (name === 'refreshUpdates' && state.operations.filter(value => value === name).length >= 2) state.secondRefresh.resolve(); return operation(...args);
  }]));
  const boundary = createUpdatesHttpHandler(operations);
  const server = http.createServer(async (req, res) => {
    let text = ''; for await (const chunk of req) text += chunk;
    const url = new URL(req.url, 'http://127.0.0.1'), body = text ? JSON.parse(text) : {};
    state.requests.push({ path: url.pathname, query: Object.fromEntries(url.searchParams), method: req.method, body });
    const controller = new AbortController(); res.once('close', () => { if (!res.writableEnded) { controller.abort(); state.disconnected.resolve(); } });
    const json = (data, status = 200) => { if (res.destroyed) return; const bytes = JSON.stringify(data); res.writeHead(status, {
      'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes), ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(bytes); };
    try {
      const result = await boundary({ method: req.method, path: url.pathname, body, query: url.searchParams, signal: controller.signal });
      if (!result) return json({ error: secret }, 404);
      assert.equal(result.file, undefined, 'Summary fixtures never serve media payloads'); json(result.data, result.status ?? 200);
    } catch (error) { json({ error: { message: error.message } }, error.statusCode ?? 500); }
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    state.feedGate?.release.resolve(); state.detailGate?.release.resolve(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve));
    await service.close(); db.close(); const child = relative(await realpath(tmpdir()), directory); assert.ok(child && !isAbsolute(child) && !child.startsWith('..'));
    await rm(directory, { recursive: true, force: true });
  });
  const request = (route = '?view=summary', method = 'GET', body, options = {}) => new Promise((resolve, reject) => {
    const bytes = body === undefined ? undefined : JSON.stringify(body);
    const req = http.request(`http://127.0.0.1:${server.address().port}${root}${route}`, { method, signal: options.signal,
      headers: { 'X-AWIW-Request': '1', ...(bytes === undefined ? {} : { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(bytes) }) } }, res => {
      let output = ''; res.setEncoding('utf8'); res.on('data', chunk => { output += chunk; }); res.on('error', reject);
      res.on('end', () => { try { resolve({ status: res.statusCode, data: output ? JSON.parse(output) : null }); } catch (error) { reject(error); } });
    }); req.on('error', reject); req.end(bytes);
  });
  const rows = () => Object.fromEntries(['feeds', 'items', 'media'].map(table => [table, db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all().map(row => ({ ...row }))]));
  const store = (raw, source, { body = true, overrides = {} } = {}) => {
    const staged = stageUpdateMedia(), item = { ...normalizeUpdate(raw, source, { body, mediaUrl: staged.register }), ...overrides };
    db.prepare('INSERT OR REPLACE INTO items VALUES(?,?,?)').run(updateBucket(item.source) + ':' + item.id, updateBucket(item.source), JSON.stringify(item));
    for (const media of staged.media.values()) db.prepare('INSERT OR IGNORE INTO media(id,url) VALUES(?,?)').run(media.id, media.url);
    db.prepare('INSERT OR REPLACE INTO feeds VALUES(?,?)').run(updateBucket(item.source), JSON.stringify({ id: updateBucket(item.source), observedAt: date, attemptedAt: date, error: '', nextCursor: null }));
    return item;
  };
  return { directory, state, service, db, request, rows, store };
}

function publicMetadata(value) {
  assert.doesNotMatch(JSON.stringify(value), /updates-summary-private-fixture-secret|private-provider-cursor|"(?:body|bodyHtml|previewUrl|pagePath|apiKey|path|error|warning|nextCursor)":/);
}
async function success(promise) { const response = await promise; assert.equal(response.status, 200, JSON.stringify(response)); return response.data; }
async function error(promise, status) { const response = await promise; assert.equal(response.status, status, JSON.stringify(response)); assert.doesNotMatch(JSON.stringify(response), new RegExp(secret)); return response; }
async function archived(f) {
  for (let attempt = 0; attempt < 200; attempt++) { const value = await f.service.operations.listUpdates(); if (!value.sources.find(source => source.id === 'articles').archivePending) return; await new Promise(resolve => setTimeout(resolve, 5)); }
  assert.fail('Isolated article archive did not finish');
}

test('Updates summary reads are cache-only, detached and leave feed/item/media tables unchanged', async t => {
  const f = await fixture(t); const saved = f.store(article(7), 'announcement'); const before = f.rows();
  const empty = await success(f.request('?view=summary&source=changelog')); assert.equal(empty.total, 0); assert.equal(empty.observedAt, date); publicMetadata(empty);
  const list = await success(f.request()); assert.equal(list.total, 1); assert.equal(list.items[0].id, 7); assert.match(list.items[0].revision, /^[a-f0-9]{64}$/); publicMetadata(list);
  const detail = await success(f.request('/announcement/7?view=summary')); assert.equal(detail.cached, true); assert.equal(detail.hasWarning, false); assert.equal(detail.item.bodyLength, saved.body.length); publicMetadata(detail);
  const text = await success(f.request('/announcement/7/text?view=summary')); assert.equal(text.text, saved.body); assert.equal(text.nextOffset, null); assert.equal(text.bodyTruncated, false);
  const summaryDto = await f.service.operations.listUpdates({ view: 'summary' }), rawDto = await f.service.operations.listUpdates();
  assert.equal(Object.hasOwn(summaryDto.items[0], 'body'), false); assert.equal(Object.hasOwn(summaryDto.items[0], 'bodyHtml'), false);
  assert.equal(summaryDto.items[0].revision, detail.item.revision); assert.equal(summaryDto.items[0].revision, text.revision);
  assert.equal(summaryDto.items[0].bodyLength, saved.body.length); assert.equal(Object.hasOwn(rawDto.items[0], 'revision'), false);
  assert.equal(Object.hasOwn(rawDto.items[0], 'body'), false); assert.equal(Object.hasOwn(rawDto.items[0], 'previewUrl'), true);
  const detached = await f.service.operations.getCachedUpdate({ source: 'announcement', id: 7 }); detached.item.body = 'caller edit'; assert.equal((await f.service.operations.getCachedUpdate({ source: 'announcement', id: 7 })).item.body, saved.body);
  const controller = new AbortController(); controller.abort(); await assert.rejects(f.service.operations.getCachedUpdate({ source: 'announcement', id: 7 }, { signal: controller.signal }), { statusCode: 499 });
  await error(f.request('/justmaier/7?view=summary'), 404); await error(f.request('/announcement/999?view=summary'), 404);
  assert.deepEqual(f.rows(), before); assert.equal(f.state.calls.length, 0); assert.deepEqual(await readdir(join(f.directory, 'civitai-updates-media')), []);
});

test('Updates list paging preserves compound identities, body searches and full counts across the two buckets', async t => {
  const f = await fixture(t); f.store(change(7), 'changelog'); f.store(article(7), 'announcement'); f.store(article(9, { tags: [{ name: 'other' }], content: 'Find the rare cached phrase' }), 'justmaier');
  const first = await success(f.request('?view=summary&limit=1')); assert.equal(first.total, 3); assert.equal(first.items.length, 1); assert.equal(first.hasMore, true); assert.deepEqual(first.counts, { changelog: 1, announcement: 1, justmaier: 1, civitaiofficial: 0 });
  const tail = await success(f.request('?view=summary&offset=1&limit=100')); assert.equal(tail.items.length, 2); assert.equal(tail.hasMore, false);
  assert.equal(new Set([...first.items, ...tail.items].map(item => item.source + ':' + item.id)).size, 3);
  assert.equal(first.sources[0].count, 1); assert.equal(first.sources[1].count, 2); assert.equal(first.sources[1].archived, 2);
  const query = await success(f.request('?view=summary&source=justmaier&q=rare%20cached')); assert.equal(query.total, 1); assert.equal(query.items[0].id, 9); assert.equal(query.items[0].pageUrl, 'https://civitai.com/articles/9');
  const release = await success(f.request('?view=summary&type=feature&tag=news')); assert.equal(release.items[0].pageUrl, 'https://civitai.com/changelog?id=7');
  assert.equal((await success(f.request('?view=summary&offset=999'))).items.length, 0); assert.equal(f.state.calls.length, 0); publicMetadata(first); publicMetadata(tail);
});

test('CivitaiOfficial summaries, saved text and raw UI detail share the same exact cached identity',async t=>{
  const f=await fixture(t);f.store(article(31,{user:{username:'CivitaiOfficial'},tags:[{name:'announcement'}],content:'<p>Official cached body.</p>'}),'civitaiofficial');
  const list=await success(f.request('?view=summary&source=civitaiofficial'));assert.equal(list.total,1);assert.equal(list.counts.civitaiofficial,1);assert.equal(list.sources[1].count,1);assert.equal(list.items[0].author,'CivitaiOfficial');publicMetadata(list);
  const metadata=await success(f.request('/civitaiofficial/31?view=summary'));assert.equal(metadata.item.source,'civitaiofficial');publicMetadata(metadata);
  assert.equal((await success(f.request('/civitaiofficial/31/text?view=summary'))).text,'Official cached body.');
  assert.match((await success(f.request('/civitaiofficial/31'))).item.bodyHtml,/<p>Official cached body/);
  await error(f.request('/announcement/31?view=summary'),404);assert.equal(f.state.calls.length,0);
});

test('Updates text pages preserve pairs and original lone UTF16 units with digest pins and null EOF continuation', async t => {
  const f = await fixture(t), original = '😀A\ud800'; f.store(change(1, { content: original }), 'changelog'); f.store(change(2, { content: '' }), 'changelog');
  const first = await success(f.request('/changelog/1/text?view=summary&limit=1')); assert.equal(first.text, '😀'); assert.equal(first.nextOffset, 2); assert.equal(first.limit, 1); assert.equal(first.total, 4);
  const second = await success(f.request('/changelog/1/text?view=summary&offset=2&limit=1&revision=' + first.revision)); assert.equal(second.text, 'A'); assert.equal(second.nextOffset, 3);
  const last = await success(f.request('/changelog/1/text?view=summary&offset=3&limit=1&revision=' + first.revision)); assert.equal(last.text, '\ud800'); assert.equal(last.hasMore, false); assert.equal(last.nextOffset, null);
  assert.equal(first.text + second.text + last.text, original);
  await error(f.request('/changelog/1/text?view=summary&offset=1&revision=' + first.revision), 400);
  await error(f.request('/changelog/1/text?view=summary&offset=5&revision=' + first.revision), 400);
  const empty = await success(f.request('/changelog/2/text?view=summary')); assert.equal(empty.text, ''); assert.equal(empty.total, 0); assert.equal(empty.nextOffset, null);
  const row = JSON.parse(f.db.prepare("SELECT data FROM items WHERE key='changelog:1'").get().data); row.body = '😀B\ud800';
  f.db.prepare("UPDATE items SET data=? WHERE key='changelog:1'").run(JSON.stringify(row));
  await error(f.request('/changelog/1/text?view=summary&offset=2&revision=' + first.revision), 409);
  const changed = await success(f.request('/changelog/1/text?view=summary')); assert.notEqual(changed.revision, first.revision); assert.equal(changed.text, row.body); assert.equal(f.state.calls.length, 0);
});

test('uncached or stale body summaries never fetch, while the original UI get operation still prepares missing bodies', async t => {
  const f = await fixture(t); f.store(article(5), 'announcement', { body: false });
  const before = f.rows(), metadata = await success(f.request('/announcement/5?view=summary')); assert.equal(metadata.item.bodyCached, false); assert.equal(metadata.item.revision, null);
  await error(f.request('/announcement/5/text?view=summary'), 409); assert.deepEqual(f.rows(), before); assert.equal(f.state.calls.length, 0);
  const raw = await success(f.request('/announcement/5')); assert.equal(raw.item.bodyCached, true); assert.match(raw.item.bodyHtml, /<p>/); assert.equal(f.state.calls.length, 1);
  const row = JSON.parse(f.db.prepare("SELECT data FROM items WHERE key='articles:5'").get().data); row.updatedAt = '2026-10-03T00:00:00.000Z';
  f.db.prepare("UPDATE items SET data=? WHERE key='articles:5'").run(JSON.stringify(row));
  const stale = await success(f.request('/announcement/5/text?view=summary')); assert.equal(stale.bodyStale, true); assert.equal(stale.text, raw.item.body); assert.equal(f.state.calls.length, 1);
});

test('populated summary refresh returns bounded headers and preserves raw UI feed/detail envelopes', async t => {
  const f = await fixture(t); f.store(change(7), 'changelog'); f.store(article(8), 'announcement'); f.state.changes = [change(17)];
  const refreshed = await success(f.request('/refresh?view=summary', 'POST', { source: 'changelog', force: true })); assert.equal(refreshed.source, 'all'); assert.equal(refreshed.offset, 0); assert.equal(refreshed.limit, 30); assert.equal(refreshed.total, 3); publicMetadata(refreshed);
  assert.equal(refreshed.sources[0].status, 'ready'); assert.equal(refreshed.sources[0].hasError, false); assert.equal(f.state.calls.length, 1);
  const raw = await success(f.request('/refresh', 'POST', { source: 'changelog', force: true })); assert.equal(Object.hasOwn(raw.items[0], 'body'), false); assert.ok(Object.hasOwn(raw.items[0], 'previewUrl'));
  const localChangelog = await success(f.request('/changelog/17/refresh?view=summary', 'POST', {})); assert.equal(localChangelog.cached, true); assert.equal(localChangelog.hasWarning, false); publicMetadata(localChangelog); assert.equal(f.state.calls.length, 2, 'Changelog detail refresh keeps its existing local semantics');
  const rawDetail = await success(f.request('/changelog/17')); assert.ok(Object.hasOwn(rawDetail.item, 'bodyHtml')); assert.ok(Object.hasOwn(rawDetail.item, 'body'));
});

test('Updates provider failures retain cached metadata with honest typed error/warning flags', async t => {
  const f = await fixture(t); const saved = f.store(article(5), 'announcement'); f.state.providerStatus = 429;
  const refresh = await success(f.request('/refresh?view=summary', 'POST', { source: 'articles', force: true })); assert.equal(refresh.sources[1].status, 'cached'); assert.equal(refresh.sources[1].hasError, true); assert.equal(refresh.items[0].bodyCached, true); publicMetadata(refresh);
  const detail = await success(f.request('/announcement/5/refresh?view=summary', 'POST', {})); assert.equal(detail.cached, true); assert.equal(detail.hasWarning, true); assert.equal(detail.item.bodyLength, saved.body.length); publicMetadata(detail);
  const feed = JSON.parse(f.db.prepare("SELECT data FROM feeds WHERE id='articles'").get().data); feed.error = secret + ' ' + f.directory;
  f.db.prepare("UPDATE feeds SET data=? WHERE id='articles'").run(JSON.stringify(feed)); publicMetadata(await success(f.request()));
  assert.equal(f.state.calls.every(call => call.headers.Authorization === undefined), true, 'Updates provider work remains anonymous');
});

test('Updates metadata and cached text honor mixed media ratings without fetching or rewriting the archive', async t => {
  const f = await fixture(t), cover = 'https://image.civitai.com/fixture/cover.png';
  f.store(article(41, { coverImage: { url: cover, browsingLevel: 4 }, content: '<p>Readable text</p><img src="' + cover + '" alt="rated"><img src="https://image.civitai.com/fixture/unknown.png" alt="unknown">' }), 'announcement');
  const before = f.rows(), first = await success(f.request('/announcement/41/text?view=summary')); let metadata = await success(f.request('/announcement/41?view=summary'));
  assert.equal(metadata.item.previewAvailable, false); assert.equal(metadata.item.mediaHidden, true); assert.match(first.text, /Readable text/);
  f.state.prefs = { configured: true, mask: 4, revision: 1 }; metadata = await success(f.request('/announcement/41?view=summary')); assert.equal(metadata.item.previewAvailable, true); assert.equal(metadata.item.mediaHidden, true);
  f.state.prefs = { configured: true, mask: 31, revision: 2 }; metadata = await success(f.request('/announcement/41?view=summary')); assert.equal(metadata.item.mediaHidden, false); assert.equal(metadata.item.contentRatingsRevision, 2);
  const current = await success(f.request('/announcement/41/text?view=summary&revision=' + first.revision)); assert.equal(current.revision, first.revision); assert.equal(current.text, first.text);
  f.store(article(42, { coverImage: { url: cover, browsingLevel: 32 }, content: '<p>Still readable</p><img src="' + cover + '">' }), 'announcement');
  assert.equal((await success(f.request('/announcement/42?view=summary'))).item.previewAvailable, false);
  assert.equal(f.state.calls.length, 0); assert.deepEqual(f.rows().items.find(row => row.key === 'articles:41'), before.items.find(row => row.key === 'articles:41')); publicMetadata(metadata);
});

test('maximum Unicode metadata pages and facets stay bounded with truthful truncation and no private fields', async t => {
  const f = await fixture(t);
  for (let id = 1; id <= 100; id++) f.store(change(id, { title: '제'.repeat(512), tags: Array.from({ length: 100 }, (_, tag) => id + '-' + tag + '-' + '태'.repeat(120)) }), 'changelog',
    { overrides: { apiKey: secret, path: f.directory, raw: { private: secret }, pagePath: 'https://signed.example/' + secret } });
  const page = await success(f.request('?view=summary&limit=100')); assert.equal(page.total, 100); assert.equal(page.items.length, 100); assert.ok(Buffer.byteLength(JSON.stringify(page)) < 512000); publicMetadata(page);
  assert.equal(page.items[0].tagCount, 100); assert.equal(page.items[0].tags.length, 12); assert.equal(page.items[0].tagsTruncated, true); assert.equal(page.items[0].textTruncated, true);
  assert.equal(page.facets.tagCount, 10000); assert.equal(page.facets.tags.length, 128); assert.equal(page.facets.tagsTruncated, true);
  assert.ok(Buffer.byteLength(JSON.stringify(page.items[0].title)) - 2 <= 1200); assert.ok(page.items.every(item => item.title.isWellFormed()));
  f.store(change(200, { content: ('<p>' + 'x'.repeat(100) + '</p>').repeat(2000) }), 'changelog'); const text = await success(f.request('/changelog/200/text?view=summary&limit=32000')); assert.equal(text.bodyTruncated, true); assert.equal(text.hasMore, true);
  assert.equal(f.state.calls.length, 0);
});

test('strict Updates summary requests reject unsafe identities, methods, queries and bodies before owner calls', async t => {
  const f = await fixture(t); f.store(change(1), 'changelog'); const before = f.rows();
  const rejected = [
    ['?view=raw'], ['?view=summary&view=summary'], ['?view=summary&source=all&source=all'], ['?view=summary&limit=101'], ['?view=summary&offset=-1'], ['?view=summary&offset=01'], ['?view=summary&limit=1%0A'],
    ['?view=summary&q=%E2%80%AEhidden'], ['?view=summary&tag=' + 'x'.repeat(129)], ['?view=summary', 'GET', { secret }], ['?view=summary', 'HEAD', undefined, 405],
    ['/changelog/01?view=summary'], ['/changelog/2147483648?view=summary'], ['/changelog/1%0A?view=summary'], ['/all/1?view=summary'], ['/changelog/1?view=summary&body=1'],
    ['/changelog/1/text?view=summary&offset=1'], ['/changelog/1/text?view=summary&limit=32001'], ['/changelog/1/text?view=summary&revision=' + 'a'.repeat(64) + '%0A'],
    ['/refresh?view=summary', 'POST', { source: null }], ['/refresh?view=summary', 'POST', { force: null }], ['/refresh?view=summary', 'POST', { force: 'true' }], ['/refresh?view=summary', 'POST', { source: 'private', force: true }],
    ['/refresh?view=summary', 'POST', { source: 'changelog', apiKey: secret }], ['/changelog/1/refresh?view=summary', 'POST', { force: true }], ['/changelog/1?view=summary', 'DELETE', {}, 405],
  ];
  for (const [route, method = 'GET', body, status = 400] of rejected) { const calls = f.state.operations.length; await error(f.request(route, method, body), status); assert.equal(f.state.operations.length, calls, route); }
  await error(f.request('/media/' + 'a'.repeat(64) + '?view=summary'), 400); assert.equal(f.state.operations.length, 0);
  assert.deepEqual(f.rows(), before); assert.equal(f.state.calls.length, 0);
});

test('invalid saved data fails closed without leaking errors, dropping duplicate identities or accepting oversized bodies', async t => {
  const f = await fixture(t), original = f.store(change(1), 'changelog');
  for (const extra of [{ id: '1' }, { bodyCached: 'true' }, { body: 'x'.repeat(131073) }, { updatedAt: 'bad-' + secret }, { tags: [1] }]) {
    f.db.prepare("UPDATE items SET data=? WHERE key='changelog:1'").run(JSON.stringify({ ...original, ...extra }));
    await error(f.request('/changelog/1?view=summary'), 502);
  }
  f.db.prepare("UPDATE items SET data=? WHERE key='changelog:1'").run(JSON.stringify(original));
  f.db.prepare('INSERT INTO items VALUES(?,?,?)').run('alternate-key', 'changelog', JSON.stringify(original)); await error(f.request(), 502);
  assert.equal(f.state.calls.length, 0);
});

test('summary article refresh exposes active archival separately and cache-only reads do not join its provider task', async t => {
  const f = await fixture(t), waiting = gate(); f.state.articles = [article(5)]; f.state.detailGate = waiting;
  const refreshed = await success(f.request('/refresh?view=summary', 'POST', { source: 'articles' })); await waiting.entered.promise;
  assert.equal(refreshed.sources[1].count, 1); assert.equal(refreshed.sources[1].archived, 0); assert.equal(refreshed.sources[1].archivePending, 1);
  const metadata = await success(f.request('/announcement/5?view=summary')); assert.equal(metadata.item.bodyCached, false); await error(f.request('/announcement/5/text?view=summary'), 409);
  assert.equal(f.state.calls.length, 3, 'Two account pages and one archived body; pure cache reads never subscribe to provider work');
  waiting.release.resolve(); f.state.detailGate = null; await archived(f); const finished = await success(f.request()); assert.equal(finished.sources[1].archived, 1); assert.equal(finished.sources[1].archivePending, 0);
  assert.equal((await success(f.request('/announcement/5/text?view=summary'))).text, 'Saved article body.');
});

test('cancelled summary refresh subscribers stop waiting while the shared admitted feed commits once', async t => {
  const f = await fixture(t), waiting = gate(); f.state.feedGate = waiting; f.state.changes = [change(3)];
  const controller = new AbortController(), first = f.request('/refresh?view=summary', 'POST', { source: 'changelog', force: true }, { signal: controller.signal });
  const rejected = assert.rejects(first, /abort|cancel/i); const providerSignal = await waiting.entered.promise;
  const second = f.request('/refresh?view=summary', 'POST', { source: 'changelog', force: true }); await f.state.secondRefresh.promise; await new Promise(resolve => setImmediate(resolve));
  controller.abort(); await rejected; await f.state.disconnected.promise;
  assert.equal(providerSignal.aborted, false); waiting.release.resolve(); f.state.feedGate = null;
  assert.equal((await success(second)).items[0].id, 3); assert.equal(f.state.calls.length, 1); assert.equal((await success(f.request())).total, 1);
});

test('summary stop rejects retained readers and late ignored provider results cannot change the closed archive', async t => {
  const f = await fixture(t), waiting = gate(); f.state.feedGate = waiting; f.state.changes = [change(9)];
  const pending = f.request('/refresh?view=summary', 'POST', { source: 'changelog', force: true }); const providerSignal = await waiting.entered.promise;
  const before = f.rows(); f.service.stop(); assert.equal(providerSignal.aborted, true); await error(pending, 499); await f.service.close();
  waiting.release.resolve(); f.state.feedGate = null; await new Promise(resolve => setImmediate(resolve)); assert.deepEqual(f.rows().items, before.items); assert.deepEqual(f.rows().media, before.media);
  await error(f.request(), 503); await assert.rejects(f.service.operations.getCachedUpdate({ source: 'changelog', id: 9 }), { statusCode: 503 });
});
