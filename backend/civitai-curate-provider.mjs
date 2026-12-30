import { fail } from './civitai-client.mjs';

const MAX_QUEUED = 256;
const MAX_CONSUMERS = 1024;
const MAX_RETRY_AFTER_MS = 24 * 60 * 60 * 1000;
const cancelled = () => fail(499, 'The operation was cancelled.');

// One instance belongs to one Civitai authentication context. Clear it when
// credentials change, so neither cached pages nor pending responses cross it.
export function createCurateProvider({ client, concurrency = 4, ttlMs = 30000, maxEntries = 128, maxCacheBytes = 32 * 1024 * 1024 } = {}) {
  if (!client || typeof client.request !== 'function') throw new TypeError('A Civitai client is required.');
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 64) throw new TypeError('Invalid provider concurrency.');
  if (![ttlMs, maxEntries, maxCacheBytes].every(value => Number.isSafeInteger(value) && value >= 0)) throw new TypeError('Invalid provider cache limits.');

  const cache = new Map(), inflight = new Map();
  let queue = [], active = 0, consumers = 0, cacheBytes = 0, cooldownUntil = 0, timer = null, closed = false, generation = 0;

  function removeCached(path) {
    const old = cache.get(path);
    if (old) { cacheBytes -= old.bytes; cache.delete(path); }
  }
  function readCached(path) {
    const entry = cache.get(path);
    if (!entry) return null;
    if (entry.expiresAt <= Date.now()) { removeCached(path); return null; }
    cache.delete(path); cache.set(path, entry);
    return entry;
  }
  function storeCached(path, value) {
    if (!ttlMs || !maxEntries || !maxCacheBytes) return;
    let serialized;
    try { serialized = JSON.stringify(value); } catch { return; }
    if (serialized === undefined) return;
    const bytes = Buffer.byteLength(path) + Buffer.byteLength(serialized);
    // A refreshed oversized page must not leave an older response visible.
    removeCached(path);
    if (bytes > maxCacheBytes) return;
    const now = Date.now();
    for (const [key, entry] of cache) if (entry.expiresAt <= now) removeCached(key);
    while (cache.size >= maxEntries || cacheBytes + bytes > maxCacheBytes) removeCached(cache.keys().next().value);
    cache.set(path, { serialized, bytes, expiresAt: now + ttlMs }); cacheBytes += bytes;
  }
  function finishConsumer(entry, consumer, error, value) {
    if (!entry.consumers.delete(consumer)) return;
    consumers--;
    consumer.signal?.removeEventListener('abort', consumer.onAbort);
    if (error) consumer.reject(error);
    else {
      // Callers normalize source pages independently; one cannot mutate another
      // caller's response or the later cache hit.
      try { consumer.resolve(structuredClone(value)); } catch (cloneError) { consumer.reject(cloneError); }
    }
  }
  function abandon(entry) {
    if (inflight.get(entry.path) === entry) inflight.delete(entry.path);
    if (entry.state === 'queued') queue = queue.filter(item => item !== entry);
    entry.controller.abort();
    pump();
  }
  function start(entry) {
    entry.state = 'active'; active++;
    Promise.resolve().then(() => {
      if (entry.controller.signal.aborted) throw cancelled();
      return client.request(entry.path, { signal: entry.controller.signal });
    }).then(value => {
      if (entry.controller.signal.aborted || closed || entry.generation !== generation) return;
      if (inflight.get(entry.path) === entry) inflight.delete(entry.path);
      storeCached(entry.path, value);
      for (const consumer of [...entry.consumers]) finishConsumer(entry, consumer, null, value);
    }, error => {
      if (entry.controller.signal.aborted || entry.generation !== generation) return;
      if (inflight.get(entry.path) === entry) inflight.delete(entry.path);
      if (error?.statusCode === 429) {
        const delay = Number(error.retryAfterMs);
        cooldownUntil = Math.max(cooldownUntil, Date.now() + (Number.isFinite(delay) && delay > 0 ? Math.min(delay, MAX_RETRY_AFTER_MS) : 1000));
      }
      for (const consumer of [...entry.consumers]) finishConsumer(entry, consumer, error);
    }).finally(() => {
      active--;
      if (inflight.get(entry.path) === entry) inflight.delete(entry.path);
      pump();
    });
  }
  function pump() {
    if (timer) { clearTimeout(timer); timer = null; }
    if (closed || !queue.length || active >= concurrency) return;
    const remaining = cooldownUntil - Date.now();
    // A long wait is said at once, instead of a page that stays without a word until Civitai allows it again.
    if (remaining > 2000) {
      const limited = Object.assign(fail(429, 'Civitai is rate limiting requests. Retry later.'), { retryAfterMs: remaining }), waiting = queue; queue = [];
      for (const entry of waiting) { inflight.delete(entry.path); for (const consumer of [...entry.consumers]) finishConsumer(entry, consumer, limited); }
      return;
    }
    if (remaining > 0) { timer = setTimeout(() => { timer = null; pump(); }, remaining); return; }
    while (!closed && queue.length && active < concurrency) {
      const entry = queue.shift();
      if (entry.consumers.size && !entry.controller.signal.aborted) start(entry);
    }
  }

  function request(path, { signal, refresh = false } = {}) {
    if (closed) return Promise.reject(fail(503, 'The Civitai source service is closed.'));
    if (signal?.aborted) return Promise.reject(cancelled());
    if (typeof path !== 'string' || !path || path.length > 65536) return Promise.reject(fail(400, 'The Civitai source request is invalid.'));
    const cached = !refresh && readCached(path);
    if (cached) return Promise.resolve(JSON.parse(cached.serialized));
    if (consumers >= MAX_CONSUMERS) return Promise.reject(fail(503, 'Too many Civitai source requests are waiting. Retry shortly.'));
    let entry = inflight.get(path);
    if (!entry) {
      if (queue.length >= MAX_QUEUED) return Promise.reject(fail(503, 'Too many Civitai source requests are waiting. Retry shortly.'));
      entry = { path, consumers: new Set(), controller: new AbortController(), state: 'queued', generation };
      inflight.set(path, entry); queue.push(entry);
    }
    const promise = new Promise((resolve, reject) => {
      const consumer = { resolve, reject, signal, onAbort: null };
      consumer.onAbort = () => {
        finishConsumer(entry, consumer, cancelled());
        if (!entry.consumers.size) abandon(entry);
      };
      entry.consumers.add(consumer); consumers++;
      signal?.addEventListener('abort', consumer.onAbort, { once: true });
    });
    pump();
    return promise;
  }
  function clear() {
    generation++;
    if (timer) { clearTimeout(timer); timer = null; }
    cache.clear(); cacheBytes = 0; cooldownUntil = 0;
    const pending = [...inflight.values()]; inflight.clear(); queue = [];
    for (const entry of pending) {
      for (const consumer of [...entry.consumers]) finishConsumer(entry, consumer, cancelled());
      entry.controller.abort();
    }
  }
  function close() { closed = true; clear(); }
  return { request, clear, close };
}
