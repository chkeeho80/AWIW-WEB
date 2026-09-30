import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { createCurateProvider } from '../backend/civitai-curate-provider.mjs';

function fixture(t, handler, options = {}) {
  const calls = [];
  const provider = createCurateProvider({ client: { request(path, { signal }) { calls.push({ path, signal }); return handler(path, signal); } }, ...options });
  t.after(() => provider.close());
  return { provider, calls };
}
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const turn = () => new Promise(resolve => setImmediate(resolve));
const cancelled = error => error?.statusCode === 499;

test('one scheduler limits concurrent sources across overlapping callers to four', async t => {
  let active = 0, maximum = 0;
  const { provider, calls } = fixture(t, async path => {
    active++; maximum = Math.max(maximum, active);
    await delay(10); active--;
    return { path };
  });
  const first = Array.from({ length: 12 }, (_, i) => provider.request('/images?creator=' + i));
  const overlapping = Array.from({ length: 12 }, (_, i) => provider.request('/images?creator=' + (i + 6)));
  const results = await Promise.all([...first, ...overlapping]);
  assert.equal(results.length, 24); assert.equal(maximum, 4); assert.equal(active, 0); assert.equal(calls.length, 18);
  assert.deepEqual(results[6], results[12]); assert.notEqual(results[6], results[12]);
});

test('source cache isolates every query parameter and returns independent values', async t => {
  const { provider, calls } = fixture(t, path => ({ items: [{ path, meta: { prompt: 'original' } }] }));
  const paths = [
    '/images?username=alice&nsfw=false&sort=Newest', '/images?username=alice&nsfw=true&sort=Newest',
    '/images?username=bob&nsfw=false&sort=Newest', '/images?username=alice&nsfw=false&sort=Oldest',
    '/images?username=alice&nsfw=false&sort=Newest&cursor=next', '/images?username=alice&nsfw=false&sort=Newest&baseModels=Pony',
  ];
  const results = await Promise.all(paths.map(path => provider.request(path)));
  results[0].items[0].meta.prompt = 'caller mutation';
  for (const path of paths) {
    const value = await provider.request(path);
    assert.equal(value.items[0].path, path); assert.equal(value.items[0].meta.prompt, 'original');
  }
  assert.equal(calls.length, paths.length);
});

test('refresh bypasses a warm cache and shares the replacement request with other refreshes', async t => {
  let count = 0; const replacement = deferred();
  const { provider, calls } = fixture(t, () => ++count === 1 ? { version: 1 } : replacement.promise);
  assert.deepEqual(await provider.request('/page'), { version: 1 });
  const a = provider.request('/page', { refresh: true }), b = provider.request('/page', { refresh: true });
  await turn(); assert.equal(calls.length, 2);
  assert.deepEqual(await provider.request('/page'), { version: 1 });
  replacement.resolve({ version: 2 }); assert.deepEqual(await a, { version: 2 }); assert.deepEqual(await b, { version: 2 });
  assert.deepEqual(await provider.request('/page'), { version: 2 }); assert.equal(calls.length, 2);
});

test('expired pages are refetched and cache entry capacity evicts the least recently used page', async t => {
  const { provider, calls } = fixture(t, path => ({ path }), { maxEntries: 2, ttlMs: 35 });
  await provider.request('/a'); await provider.request('/b'); await provider.request('/a'); await provider.request('/c');
  await provider.request('/a'); assert.deepEqual(calls.map(call => call.path), ['/a', '/b', '/c']);
  await provider.request('/b'); assert.equal(calls.length, 4);
  await delay(45); await provider.request('/b'); assert.equal(calls.length, 5);
});

test('cache byte capacity evicts pages and never retains oversized responses', async t => {
  const { provider, calls } = fixture(t, path => ({ value: 'x'.repeat(path === '/huge' ? 200 : 50) }), { maxEntries: 100, maxCacheBytes: 100 });
  await provider.request('/a'); await provider.request('/b'); await provider.request('/b'); await provider.request('/a');
  assert.deepEqual(calls.map(call => call.path), ['/a', '/b', '/a']);
  await provider.request('/huge'); await provider.request('/huge');
  assert.equal(calls.filter(call => call.path === '/huge').length, 2);
});

test('one consumer can cancel a shared source without cancelling the other consumer or cache', async t => {
  const pending = deferred(), a = new AbortController(), b = new AbortController();
  const { provider, calls } = fixture(t, () => pending.promise);
  const first = provider.request('/shared', { signal: a.signal }), rejected = assert.rejects(first, cancelled);
  const second = provider.request('/shared', { signal: b.signal });
  await turn(); a.abort(); await rejected;
  assert.equal(calls.length, 1); assert.equal(calls[0].signal.aborted, false);
  pending.resolve({ items: [1] }); assert.deepEqual(await second, { items: [1] });
  b.abort(); assert.deepEqual(await provider.request('/shared'), { items: [1] }); assert.equal(calls.length, 1);
});

test('last-consumer cancellation aborts the active source, removes queued work, and allows a fresh retry', async t => {
  const waits = [], activeController = new AbortController(), queuedController = new AbortController();
  const { provider, calls } = fixture(t, (path, signal) => {
    const pending = deferred(); waits.push(pending);
    signal.addEventListener('abort', () => pending.reject(Object.assign(new Error('cancelled by fixture'), { statusCode: 499 })), { once: true });
    return pending.promise;
  }, { concurrency: 1 });
  const active = provider.request('/active', { signal: activeController.signal }), activeRejected = assert.rejects(active, cancelled);
  const queued = provider.request('/queued', { signal: queuedController.signal }), queuedRejected = assert.rejects(queued, cancelled);
  await turn(); queuedController.abort(); await queuedRejected;
  activeController.abort(); await activeRejected; await turn();
  assert.equal(calls.length, 1); assert.equal(calls[0].signal.aborted, true);
  const retried = provider.request('/active'); await turn(); waits[1].resolve({ fresh: true });
  assert.deepEqual(await retried, { fresh: true }); assert.deepEqual(calls.map(call => call.path), ['/active', '/active']);
});

test('failed responses are not cached and an immediate retry never joins an already settled request', async t => {
  let count = 0;
  const { provider, calls } = fixture(t, () => {
    if (++count < 3) throw Object.assign(new Error('upstream failed'), { statusCode: 503 });
    return { ready: true };
  });
  await assert.rejects(provider.request('/page'), /upstream failed/);
  await assert.rejects(provider.request('/page'), /upstream failed/);
  assert.deepEqual(await provider.request('/page'), { ready: true });
  assert.deepEqual(await provider.request('/page'), { ready: true }); assert.equal(calls.length, 3);
});

test('429 Retry-After applies to all queued sources without retrying the failing request', async t => {
  const starts = [], retryAfterMs = 45;
  const { provider, calls } = fixture(t, path => {
    starts.push({ path, at: Date.now() });
    if (path === '/limited') throw Object.assign(new Error('rate limited'), { statusCode: 429, retryAfterMs });
    return { path };
  }, { concurrency: 1 });
  const first = provider.request('/limited'), rejected = assert.rejects(first, error => error.statusCode === 429 && error.retryAfterMs === retryAfterMs);
  const next = provider.request('/other'); await rejected; await next;
  assert.deepEqual(calls.map(call => call.path), ['/limited', '/other']);
  assert.ok(starts[1].at - starts[0].at >= retryAfterMs - 2, 'the next source must respect the provider cooldown');
});

test('queue has a hard bound, rejected overflow does not call the client, and cancelling frees its place', async t => {
  const blocker = deferred(), queuedController = new AbortController();
  const { provider, calls } = fixture(t, () => blocker.promise, { concurrency: 1 });
  const settled = [], keep = promise => settled.push(promise.then(() => 'resolved', error => error.statusCode));
  keep(provider.request('/active'));
  keep(provider.request('/first-queued', { signal: queuedController.signal }));
  for (let i = 1; i < 256; i++) keep(provider.request('/queued-' + i));
  await assert.rejects(provider.request('/overflow'), error => error.statusCode === 503);
  queuedController.abort(); keep(provider.request('/replacement'));
  await turn(); assert.equal(calls.length, 1);
  provider.close(); assert.ok((await Promise.all(settled)).every(code => code === 499));
  blocker.resolve({ ignored: true }); await turn(); assert.equal(calls.length, 1);
});

test('clear cancels old authentication work and refuses its late result while allowing new requests', async t => {
  const old = deferred(), fresh = deferred(); let count = 0;
  const { provider, calls } = fixture(t, () => ++count === 1 ? old.promise : fresh.promise, { concurrency: 1 });
  const previous = provider.request('/page'), rejected = assert.rejects(previous, cancelled);
  await turn(); provider.clear(); await rejected; assert.equal(calls[0].signal.aborted, true);
  const current = provider.request('/page'); await turn(); assert.equal(calls.length, 1, 'the old active transport still occupies its slot');
  old.resolve({ account: 'old' }); await turn(); assert.equal(calls.length, 2);
  fresh.resolve({ account: 'new' }); assert.deepEqual(await current, { account: 'new' });
  assert.deepEqual(await provider.request('/page'), { account: 'new' }); assert.equal(calls.length, 2);
  provider.close(); await assert.rejects(provider.request('/page'), error => error.statusCode === 503);
});

test('close cancels all consumers and queued cooldown work without dispatching more requests', async t => {
  const { provider, calls } = fixture(t, () => { throw Object.assign(new Error('limited'), { statusCode: 429, retryAfterMs: 60000 }); }, { concurrency: 1 });
  await assert.rejects(provider.request('/limited'), error => error.statusCode === 429);
  const queued = provider.request('/queued'), rejected = assert.rejects(queued, cancelled);
  provider.close(); await rejected; await turn(); assert.equal(calls.length, 1);
});
