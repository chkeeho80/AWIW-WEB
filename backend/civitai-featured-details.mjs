import { mkdir, open } from 'node:fs/promises';
import { join } from 'node:path';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { fail } from './civitai-client.mjs';

const DAY = 86400000;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const positive = value => Number.isSafeInteger(value) && value > 0;
const text = (value, maximum) => typeof value === 'string' && value.length <= maximum;
const scalar = value => typeof value === 'string' && value.length <= 2000 || typeof value === 'number' && Number.isFinite(value) || typeof value === 'boolean';
const invalid = () => fail(502, 'The saved Featured image information is invalid.');
const failure = () => 'Saved Featured image information could not be reused. Images need to be checked again.';
const validPolicy = value => value === 'public' || typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const cacheKey = (id, policy) => `${policy}:${id}`;

// Only normalized, selected-image metadata is retained. Homepage membership,
// reasons and preview delivery routes belong to the current source snapshot.
function imageRecord(value) {
  if (!object(value) || !positive(value.id) || value.id > 2147483647
    || !['present', 'none', 'unknown'].includes(value.metadataStatus)) throw invalid();
  const maxima = { username: 96, createdAt: 128, baseModel: 256, prompt: 32000, negativePrompt: 32000 };
  for (const [key, maximum] of Object.entries(maxima)) if (!text(value[key], maximum)) throw invalid();
  for (const key of ['width', 'height', 'nsfwLevel']) if (typeof value[key] !== 'number' || !Number.isFinite(value[key]) || value[key] < 0) throw invalid();
  for (const key of ['promptTruncated', 'negativePromptTruncated']) if (value[key] !== undefined && typeof value[key] !== 'boolean') throw invalid();
  if (value.modelLinksStatus !== undefined && !['complete', 'unconfirmed'].includes(value.modelLinksStatus)) throw invalid();
  const rating = value.contentRating;
  if (!object(rating) || !Number.isInteger(rating.mask) || rating.mask < 0 || rating.mask > 0x7fffffff
    || typeof rating.known !== 'boolean' || typeof rating.blocked !== 'boolean'
    || ![null, 'PG', 'PG13', 'R', 'X', 'XXX', 'Blocked'].includes(rating.level)) throw invalid();
  if (!object(value.meta) || Object.keys(value.meta).length > 60
    || Object.entries(value.meta).some(([key, item]) => key.length > 100 || !scalar(item))) throw invalid();
  if (!Array.isArray(value.resources) || value.resources.length > 40) throw invalid();
  const resources = value.resources.map(item => {
    if (!object(item)) throw invalid();
    for (const key of ['modelId', 'versionId']) if (item[key] !== undefined && !positive(item[key])) throw invalid();
    for (const [key, maximum] of Object.entries({ name: 256, type: 64, versionName: 256, algorithm: 32 })) if (item[key] !== undefined && !text(item[key], maximum)) throw invalid();
    if (item.hash !== undefined && (typeof item.hash !== 'string' || !/^[a-f0-9]{8,128}$/i.test(item.hash))) throw invalid();
    return Object.fromEntries(['modelId', 'versionId', 'hash', 'algorithm', 'name', 'type', 'versionName'].filter(key => item[key] !== undefined).map(key => [key, item[key]]));
  });
  return {
    id: value.id, ...Object.fromEntries(Object.keys(maxima).map(key => [key, value[key]])),
    width: value.width, height: value.height, nsfwLevel: value.nsfwLevel,
    contentRating: { mask: rating.mask, known: rating.known, blocked: rating.blocked, level: rating.level },
    promptTruncated: value.promptTruncated === true, negativePromptTruncated: value.negativePromptTruncated === true,
    ...(value.modelLinksStatus === undefined ? {} : { modelLinksStatus: value.modelLinksStatus }),
    metadataStatus: value.metadataStatus, meta: { ...value.meta }, resources,
  };
}

export async function createFeaturedDetailsCache({ dataDir, ttlMs = 7 * DAY, maxEntries = 1000, maxBytes = 16 * 1024 * 1024, now = Date.now } = {}) {
  if (![ttlMs, maxEntries, maxBytes].every(value => Number.isSafeInteger(value) && value > 0)
    || typeof now !== 'function' || dataDir !== undefined && typeof dataDir !== 'string') throw new TypeError('Use bounded Featured image cache options.');
  const path = dataDir === undefined ? null : join(dataDir, 'civitai-featured-details.json');
  let entries = new Map(), error = null, invalidating = false, tail = Promise.resolve();
  const state = items => ({ version: 1, entries: [...items.values()] });
  const bytes = items => Buffer.byteLength(JSON.stringify(state(items), null, 2));
  if (path) {
    await mkdir(dataDir, { recursive: true });
    let file;
    try {
      file = await open(path, 'r');
      const info = await file.stat();
      if (!info.isFile() || info.size > maxBytes) throw invalid();
      // Read at most the budget plus one byte even if another process grows it
      // between stat and read. Never load an unbounded cache into memory.
      const buffer = Buffer.alloc(Math.min(maxBytes + 1, info.size + 1));
      let used = 0;
      while (used < buffer.length) { const result = await file.read(buffer, used, buffer.length - used, null); if (!result.bytesRead) break; used += result.bytesRead; }
      if (used > maxBytes || used !== info.size) throw invalid();
      const loaded = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, used)));
      if (!object(loaded) || loaded.version !== 1 || !Array.isArray(loaded.entries) || loaded.entries.length > maxEntries) throw invalid();
      const found = new Map();
      for (const entry of loaded.entries) {
        if (!object(entry) || !validPolicy(entry.policyKey) || !Number.isSafeInteger(entry.checkedAt) || entry.checkedAt < 0 || entry.checkedAt > now() + 60000) throw invalid();
        const image = imageRecord(entry.image);
        const key = cacheKey(image.id, entry.policyKey);
        if (found.has(key)) throw invalid();
        if (now() - entry.checkedAt < ttlMs) found.set(key, { checkedAt: entry.checkedAt, policyKey: entry.policyKey, image });
      }
      entries = new Map([...found].sort(([, a], [, b]) => a.checkedAt - b.checkedAt));
    } catch (cause) { if (cause.code !== 'ENOENT') error = failure(); }
    finally { await file?.close(); }
  }
  const store = path ? createAtomicStateStore({ path, initialState: state(entries) }) : null;
  const serialize = task => { const result = tail.then(task); tail = result.catch(() => {}); return result; };
  const persist = async next => {
    try { await store?.save(state(next)); entries = next; error = null; }
    catch (cause) { error = failure(); throw fail(503, 'Featured image information could not be saved. Retry the metadata check.'); }
  };
  return {
    get(imageId, policyKey = 'public') {
      if (invalidating || !positive(imageId) || !validPolicy(policyKey)) return null;
      const entry = entries.get(cacheKey(imageId, policyKey));
      if (!entry || now() - entry.checkedAt >= ttlMs) return null;
      return structuredClone(entry.image);
    },
    put(value, policyKey = 'public') {
      let image;
      try { if (!validPolicy(policyKey)) throw invalid(); image = imageRecord(value); } catch (cause) { return Promise.reject(cause); }
      return serialize(async () => {
        const next = new Map([...entries].filter(([, entry]) => now() - entry.checkedAt < ttlMs));
        const key = cacheKey(image.id, policyKey);
        next.delete(key); next.set(key, { checkedAt: now(), policyKey, image });
        while (next.size > maxEntries || bytes(next) > maxBytes) {
          const oldest = next.keys().next().value;
          if (oldest === key) throw fail(503, 'This Featured image information exceeds the saved-cache limit.');
          next.delete(oldest);
        }
        await persist(next);
      });
    },
    clear() {
      invalidating = true;
      return serialize(async () => { await persist(new Map()); invalidating = false; });
    },
    async flush() { await tail; await store?.flush(); },
    status() { return { persistent: Boolean(path), error }; },
  };
}
