import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir, mkdir, writeFile, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCivitaiCurate, normalizeCurateRules } from '../backend/civitai-curate.mjs';
import { createCurateBuffers } from '../backend/civitai-curate-buffers.mjs';
import { createCurateQueries } from '../backend/civitai-curate-queries.mjs';

const image = id => ({ id, type: 'image', url: `https://image.civitai.com/${id}/preview.jpg`, createdAt: new Date(Date.UTC(2026, 8, 1) + id * 1000).toISOString(), meta: { prompt: 'A landscape', seed: id } });
const abortable = signal => new Promise((resolve, reject) => { if (signal.aborted) reject(signal.reason); else signal.addEventListener('abort', () => reject(signal.reason), { once: true }); });
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
async function until(fn) { for (let i = 0; i < 1000; i++) { const result = await fn(); if (result) return result; await tick(); } throw new Error('Test operation did not settle.'); }
async function fixture(t, handler) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-query-test-')), calls = [];
  const client = { async request(path, options) { calls.push(path); return handler(new URL(path, 'https://civitai.com'), options); } };
  const service = await createCivitaiCurate({ dataDir, client });
  const call = async (path, body, method = body === undefined ? 'GET' : 'POST') => (await service.handle({ method, path: '/api/civitai/curate/' + path, body })).data;
  t.after(async () => { await service.close(); await rm(dataDir, { recursive: true, force: true }); });
  return { calls, call, service, dataDir };
}

test('forty chronological sources obey real page limits, merge all pages, dedupe and reuse warm source pages', async t => {
  const rows = Array.from({ length: 40 }, (_, creator) => Array.from({ length: 3 }, (_, i) => image(creator * 3 + i + 1)).reverse());
  rows[39].push(image(1));
  let active = 0, maximum = 0;
  const f = await fixture(t, async url => {
    active++; maximum = Math.max(maximum, active); await tick(); active--;
    const items = rows[Number(url.searchParams.get('username').slice(6))], offset = Number(url.searchParams.get('cursor') || 0), limit = Number(url.searchParams.get('limit'));
    return { items: items.slice(offset, offset + limit), metadata: offset + limit < items.length ? { nextCursor: String(offset + limit) } : {} };
  });
  const rules = { creators: Array.from({ length: 40 }, (_, i) => 'artist' + i), sort: 'Newest' };
  const first = await f.call('query', { rules, limit: 24 }); assert.equal(first.items.length, 24); assert.equal(first.partial, false);
  const all = [...first.items]; let cursor = first.nextCursor, pages = 1;
  while (cursor) { assert.ok(pages++ < 10); const page = await f.call('query', { rules, limit: 24, cursor }); all.push(...page.items); cursor = page.nextCursor; }
  assert.deepEqual(all.map(item => item.id), Array.from({ length: 120 }, (_, i) => 120 - i)); assert.ok(maximum > 1 && maximum <= 4);
  const requests = f.calls.length, warm = await f.call('query', { rules, limit: 24 });
  assert.deepEqual(warm.items.map(item => item.id), first.items.map(item => item.id)); assert.equal(f.calls.length, requests);
});

test('failed continuation remains retryable after parallel work without skipping any source', async t => {
  let failOnce = false;
  const f = await fixture(t, url => {
    const creator = url.searchParams.get('username'), offset = Number(url.searchParams.get('cursor') || 0);
    if (failOnce && creator === 'artist1' && offset === 1) { failOnce = false; throw Object.assign(new Error('temporary'), { statusCode: 503 }); }
    const rows = creator === 'artist1' ? [image(4), image(2)] : [image(3), image(1)];
    return { items: [rows[offset]], metadata: offset === 0 ? { nextCursor: '1' } : {} };
  });
  const rules = { creators: ['artist1', 'artist2'], sort: 'Newest' }, first = await f.call('query', { rules, limit: 1 });
  assert.deepEqual(first.items.map(item => item.id), [4]); failOnce = true;
  await assert.rejects(f.call('query', { rules, limit: 1, cursor: first.nextCursor }), /temporary/);
  const second = await f.call('query', { rules, limit: 1, cursor: first.nextCursor }); assert.deepEqual(second.items.map(item => item.id), [3]);
});

test('offline first-page fallback respects the requested limit without changing cached pages or cursor page sizes', async t => {
  let offline = false;
  const f = await fixture(t, () => {
    if (offline) throw Object.assign(new Error('fixture offline'), { statusCode: 503 });
    return { items: [6, 5, 4, 3, 2, 1].map(image), metadata: {} };
  });
  const feed = await f.call('feeds', { name: 'Cached feed', rules: { sort: 'Newest' } });
  const first = await f.call('query', { feedId: feed.id, limit: 3 });
  assert.deepEqual(first.items.map(item => item.id), [6, 5, 4]);
  assert.ok(first.nextCursor);
  offline = true;
  const stale = await f.call('query', { feedId: feed.id, limit: 1, refresh: true });
  assert.equal(stale.stale, true); assert.equal(stale.nextCursor, null);
  assert.deepEqual(stale.items.map(item => item.id), [6]);
  assert.equal((await f.call(`feeds/${feed.id}/cache`)).result.items.length, 3);
  const second = await f.call('query', { feedId: feed.id, limit: 2, cursor: first.nextCursor });
  assert.deepEqual(second.items.map(item => item.id), [3, 2]);
  assert.equal(f.calls.length, 2, 'Continuation uses its retained buffer, independent of first-page fallback.');
});

test('direct cancellation leaves the original cursor retryable and never substitutes cached results', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-query-cancel-'));
  let waiting = false, blocked = false, cache = null;
  const feed = { id: 'feed', revision: 1, rules: normalizeCurateRules({ sort: 'Newest' }), mature: false };
  const engine = await createCurateQueries({ dataDir,
    client: { async request(path, { signal }) {
      if (new URL(path, 'https://civitai.com').searchParams.has('cursor')) {
        if (waiting) { blocked = true; return abortable(signal); }
        return { items: [image(2), image(1)], metadata: {} };
      }
      return { items: [image(4), image(3)], metadata: { nextCursor: 'next' } };
    } }, normalizeRules: normalizeCurateRules, image: raw => ({ ...raw, reasons: [] }),
    getFeed: () => feed, getCache: () => cache, saveCache: async (_, value) => { cache = value; },
  });
  t.after(async () => { await engine.close(); await rm(dataDir, { recursive: true, force: true }); });
  const first = await engine.query({ feedId: feed.id, limit: 1 });
  assert.deepEqual(first.items.map(item => item.id), [4]);
  waiting = true;
  const controller = new AbortController();
  const pending = engine.query({ feedId: feed.id, limit: 2, cursor: first.nextCursor }, { signal: controller.signal });
  const rejected = assert.rejects(pending, { statusCode: 499 });
  await until(() => blocked); controller.abort(); await rejected;
  waiting = false;
  const retried = await engine.query({ feedId: feed.id, limit: 2, cursor: first.nextCursor });
  assert.deepEqual(retried.items.map(item => item.id), [3, 2]);
  assert.deepEqual(cache.result.items.map(item => item.id), [4]);
});

test('background jobs expose provisional data, support shared-request cancellation, and finish without provisional cursors', async t => {
  let release;
  const f = await fixture(t, (url, { signal }) => url.searchParams.get('username') === 'fast' ? { items: [image(1)], metadata: {} } : Promise.race([new Promise(resolve => { release = () => resolve({ items: [image(2)], metadata: {} }); }), abortable(signal)]));
  const rules = { creators: ['fast', 'slow'], sort: 'Newest' };
  const a = await f.call('query', { rules, background: true }), b = await f.call('query', { rules, background: true });
  const partial = await until(async () => { const job = await f.call('queries/' + a.jobId); return job.result?.items.length ? job : null; });
  assert.equal(partial.status, 'running'); assert.equal(partial.result.partial, true); assert.equal(partial.result.nextCursor, null); assert.deepEqual(partial.result.items.map(item => item.id), [1]);
  const cancelled = await f.call('queries/' + a.jobId, {}, 'DELETE'); assert.equal(cancelled.status, 'failed'); assert.equal(cancelled.result, undefined);
  release(); const done = await until(async () => { const job = await f.call('queries/' + b.jobId); return job.status === 'done' ? job : null; });
  assert.equal(done.result.partial, false); assert.deepEqual(done.result.items.map(item => item.id), [2, 1]); assert.equal(f.calls.length, 2);
});

test('edited feeds abort active jobs and cannot commit stale results into the first-page cache', async t => {
  const f = await fixture(t, (_, { signal }) => abortable(signal));
  const feed = await f.call('feeds', { name: 'Original', rules: { creators: ['artist'] } });
  const job = await f.call('query', { feedId: feed.id, background: true }); await until(() => f.calls.length);
  await f.call('feeds', { ...feed, name: 'New settings', rules: { creators: ['newartist'] } });
  const failed = await until(async () => { const status = await f.call('queries/' + job.jobId); return status.status === 'failed' ? status : null; });
  assert.equal(failed.errorStatus, 409); assert.equal(failed.result, undefined); assert.equal((await f.call(`feeds/${feed.id}/cache`)).result, null);
});

test('mature scopes stay separate and credential reset removes cached pages, jobs and cursor sessions', async t => {
  const f = await fixture(t, url => ({ items: [image(url.searchParams.get('nsfw') === 'true' ? 2 : 1)], metadata: { nextCursor: 'next' } }));
  const feed = await f.call('feeds', { name: 'Scoped', rules: {} });
  const first = await f.call('query', { feedId: feed.id, limit: 1 });
  const mature = await f.call('query', { rules: {}, mature: true, limit: 1 }); assert.equal(mature.items[0].id, 2); assert.equal(f.calls.length, 2);
  await f.service.resetProviderCache(); assert.equal((await f.call(`feeds/${feed.id}/cache`)).result, null);
  await assert.rejects(f.call('query', { feedId: feed.id, limit: 1, cursor: first.nextCursor }), { statusCode: 409 });
  await f.call('query', { feedId: feed.id, limit: 1 }); assert.equal(f.calls.length, 3);
});

test('large Cartesian feeds allocate streams lazily and cancellation prevents queued creator requests', async t => {
  const f = await fixture(t, (_, { signal }) => abortable(signal));
  const rules = { creators: Array.from({ length: 2000 }, (_, i) => 'artist' + i), resources: Array.from({ length: 8 }, (_, i) => 'model:' + (i + 1)), baseModels: Array.from({ length: 8 }, (_, i) => 'base' + i), sort: 'Newest' };
  const job = await f.call('query', { rules, background: true }); await until(() => f.calls.length === 4);
  const running = await f.call('queries/' + job.jobId); assert.equal(running.progress.total, 128000);
  await f.call('queries/' + job.jobId, {}, 'DELETE'); await tick(); await tick(); assert.equal(f.calls.length, 4);
  assert.equal((await f.call('queries/' + job.jobId)).status, 'failed');
});

test('page buffers spill under the byte budget, survive owner handoff and clean only their temporary directory', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-buffer-test-'));
  const buffers = await createCurateBuffers({ dataDir, maxBytes: 32 });
  t.after(async () => { await buffers.close(); await rm(dataDir, { recursive: true, force: true }); });
  const items = [image(1)], key = await buffers.put(items, 'query');
  const directories = await readdir(dataDir); assert.equal(directories.length, 1); assert.match(directories[0], /^\.curate-query-/);
  assert.equal((await readdir(join(dataDir, directories[0]))).filter(name => name !== 'owner.json').length, 1);
  await buffers.retain('cursor', [key]); await buffers.release('query'); assert.deepEqual(await buffers.read(key), items);
  await buffers.release('cursor'); assert.deepEqual(await readdir(join(dataDir, directories[0])), ['owner.json']);
});

test('parallel source failure preserves the actual provider cause instead of sibling cancellation', async t => {
  const f = await fixture(t, (url, { signal }) => {
    if (url.searchParams.get('username') === 'failing') throw Object.assign(new Error('Provider rate limit'), { statusCode: 429, retryAfterMs: 1 });
    return abortable(signal);
  });
  await assert.rejects(f.call('query', { rules: { creators: ['a', 'b', 'c', 'failing'], sort: 'Newest' } }), error => error.statusCode === 429 && /rate limit/.test(error.message));
});

test('credential reset blocks new work until pending persistence and cache cleanup finish', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-query-reset-'));
  let release, saving = false;
  const feed = { id: 'feed', revision: 1, rules: normalizeCurateRules({}), mature: false };
  const engine = await createCurateQueries({ dataDir, client: { request: async () => ({ items: [image(1)], metadata: {} }) }, normalizeRules: normalizeCurateRules, image: raw => ({ ...raw, reasons: [] }), getFeed: () => feed, getCache: () => null, saveCache: () => { saving = true; return new Promise(resolve => { release = resolve; }); } });
  t.after(async () => { await engine.close(); await rm(dataDir, { recursive: true, force: true }); });
  const pending = engine.query({ feedId: 'feed' }), failure = assert.rejects(pending, { statusCode: 409 });
  await until(() => saving);
  const resetting = engine.resetProviderCache();
  await assert.rejects(engine.start({ rules: {} }), { statusCode: 503 });
  release(); await failure; await resetting;
  const started = await engine.start({ rules: {} }); assert.equal(started.status, 'running');
  await until(async () => (await engine.get(started.jobId)).status === 'done');
});

test('buffer storage is byte-bounded, shares identical pages, and never cleans an old live-process spool', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-buffer-bound-'));
  const live = join(dataDir, '.curate-query-LIVE01'), foreign = join(dataDir, '.curate-query-USER01');
  for (const directory of [live, foreign]) await mkdir(directory);
  await writeFile(join(live, 'owner.json'), JSON.stringify({ kind: 'awiw-curate-buffer-v1', pid: process.pid }));
  const yesterday = new Date(Date.now() - 48 * 60 * 60_000);
  await utimes(live, yesterday, yesterday); await utimes(foreign, yesterday, yesterday);
  const items = [image(1)], bytes = Buffer.byteLength(JSON.stringify(items));
  const buffers = await createCurateBuffers({ dataDir, maxBytes: 32, maxTotalBytes: bytes + 1 });
  t.after(async () => { await buffers.close(); await rm(dataDir, { recursive: true, force: true }); });
  const key = await buffers.put(items, 'first'); assert.equal(await buffers.put(items, 'second'), key);
  await assert.rejects(buffers.put([image(2)], 'other'), { statusCode: 503 });
  await buffers.release('first'); assert.deepEqual(await buffers.read(key), items);
  await buffers.release('second'); await buffers.put([image(2)], 'other');
  const directories = await readdir(dataDir); assert.ok(directories.includes('.curate-query-LIVE01')); assert.ok(directories.includes('.curate-query-USER01'));
});
