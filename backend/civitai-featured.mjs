import { randomUUID } from 'node:crypto';
import { parse as parseDevalue } from 'devalue';
import { fail } from './civitai-client.mjs';
import { collectionImageSource } from './civitai-collections.mjs';
import { createCurateProvider } from './civitai-curate-provider.mjs';
import { requireContentRatings, mediaAllowed, normalizeMediaRating } from './civitai-content-ratings.mjs';

const TTL = 10 * 60_000, FRESH_MS = 60_000, MAX_IMAGES = 100;
const title = 'Featured Images';
const positiveId = value => Number.isSafeInteger(value) && value > 0 && value <= 2147483647;
const route = (name, input) => '/api/trpc/homeBlock.' + name + '?input=' + encodeURIComponent(JSON.stringify({ json: input }));
const cancelled = signal => signal?.reason?.statusCode ? signal.reason : fail(499, 'The Featured Images request was cancelled.');
function sourceError(error) {
  const status = Number(error?.statusCode);
  if (status === 499 || status === 409) return fail(status, status === 499 ? 'The Featured Images request was cancelled.' : 'Civitai settings changed. Refresh Featured Images.');
  if (status === 401 || status === 403) return fail(status, 'Civitai did not allow Featured Images reading. Check the Civitai key and its read permission in Settings, then retry.');
  if (status === 429) return Object.assign(fail(429, 'Civitai is limiting Featured Images requests. Wait and retry.'), { retryAfterMs: Math.min(86400000, Math.max(1000, Number(error.retryAfterMs) || 1000)) });
  return fail(502, 'Civitai Featured Images is unavailable or its website response changed. Please retry later.');
}
function decode(raw) {
  const data = value => {
    if (typeof value === 'string') { try { return parseDevalue(value); } catch { throw sourceError({}); } }
    if (value && typeof value === 'object' && Object.hasOwn(value, 'json')) return value.json;
    throw sourceError({});
  };
  if (raw?.error) { const error = data(raw.error); throw sourceError({ statusCode: error?.data?.httpStatus }); }
  if (!raw?.result || !Object.hasOwn(raw.result, 'data')) throw sourceError({});
  return data(raw.result.data);
}

// Homepage data is intentionally separate from user registrations and custom
// feed rules. The website API can change; never substitute an ordinary feed.
export function createCivitaiFeatured({ client, normalizeImage, getContentRatings }) {
  if (typeof normalizeImage !== 'function') throw new TypeError('Featured Images requires an image normalizer.');
  const provider = createCurateProvider({ client: { async request(path, options) {
    const result = await client.request(path, { ...options, limit: 6 * 1024 * 1024 });
    if (path.startsWith('/api/v1/images?')) {
      if (!Array.isArray(result?.items) || result.items.length > 1 || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw sourceError({});
      return result;
    }
    return decode(result);
  } } });
  const snapshots = new Map(), cursors = new Map(), active = new Set();
  let latest = null, generation = 0, closed = false, resetting = null, closing = null, providerScope = '';
  const ratings = () => getContentRatings ? { ...requireContentRatings(getContentRatings()) } : { mask: 1, revision: 0 };
  const scope = prefs => JSON.stringify([prefs.mask, prefs.revision]);
  const check = (signal, started, prefs) => {
    if (signal?.aborted) throw cancelled(signal);
    if (closed) throw fail(499, 'The Featured Images service is closing.');
    if (started !== generation || scope(prefs) !== scope(ratings())) throw fail(409, 'Civitai settings changed. Refresh Featured Images.');
  };
  function prune() {
    for (const [key, value] of snapshots) if (value.expires <= Date.now()) snapshots.delete(key);
    for (const [key, value] of cursors) if (!snapshots.has(value.snapshotId)) cursors.delete(key);
    if (latest && !snapshots.has(latest.id)) latest = null;
  }
  function options(input) {
    if (Object.keys(input).some(key => !['limit', 'cursor', 'refresh'].includes(key))) throw fail(400, 'Choose only a Featured Images page, limit and refresh option.');
    const limit = input.limit ?? 24;
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose between 1 and 50 Featured Images.');
    if (input.refresh !== undefined && typeof input.refresh !== 'boolean') throw fail(400, 'Refresh must be a boolean.');
    if (input.cursor !== undefined && input.cursor !== null && (typeof input.cursor !== 'string' || !/^featured_[a-f0-9-]{36}$/.test(input.cursor))) throw fail(400, 'Use a Featured Images page cursor.');
    if (input.cursor && input.refresh) throw fail(400, 'Refresh Featured Images from the first page.');
    return { limit, cursor: input.cursor || null, refresh: input.refresh === true };
  }
  function page(snapshot, offset, limit, cached = true) {
    let nextCursor = null;
    if (offset + limit < snapshot.items.length) {
      // Stable cursors let cache reads and unchanged page requests reuse a page.
      nextCursor = [...cursors].find(([, value]) => value.snapshotId === snapshot.id && value.offset === offset + limit && value.limit === limit)?.[0];
      if (!nextCursor) {
        nextCursor = 'featured_' + randomUUID();
        while (cursors.size >= 64) cursors.delete(cursors.keys().next().value);
        cursors.set(nextCursor, { snapshotId: snapshot.id, offset: offset + limit, limit });
      }
    }
    return { items: snapshot.items.slice(offset, offset + limit), nextCursor, source: snapshot.source, cached, stale: false,
      at: snapshot.at, contentRatingsRevision: snapshot.prefs.revision, browsingLevel: snapshot.prefs.mask };
  }
  async function load(prefs, signal, started, refresh) {
    const blocks = await provider.request(route('getSystemHomeBlocks', {}), { signal, refresh });
    check(signal, started, prefs);
    if (!Array.isArray(blocks) || blocks.length > 100) throw sourceError({});
    const candidates = blocks.filter(block => block?.userId === -1 && block.type === 'Collection' && block.metadata?.title === title && positiveId(block.id) && positiveId(block.metadata?.collection?.id));
    if (candidates.length !== 1) throw sourceError({});
    const selected = candidates[0], collectionId = selected.metadata.collection.id;
    const block = await provider.request(route('getHomeBlock', { id: selected.id }), { signal, refresh });
    check(signal, started, prefs);
    if (block?.id !== selected.id || block.userId !== -1 || block.type !== 'Collection' || block.metadata?.title !== title || block.metadata?.collection?.id !== collectionId || block.collection?.id !== collectionId || !Array.isArray(block.collection.items) || block.collection.items.length > MAX_IMAGES) throw sourceError({});
    const items = [], seen = new Set();
    for (const entry of block.collection.items) {
      if (entry?.type !== 'image' || !mediaAllowed(entry.data, prefs.mask)) continue;
      const raw = collectionImageSource(entry.data);
      if (!raw || seen.has(raw.id)) continue;
      // Homepage cards omit generation metadata even when the public image has
      // it. Their null is not evidence that no public metadata exists.
      if (raw.meta === null) delete raw.meta;
      const image = normalizeImage(raw); if (!image) continue;
      seen.add(raw.id);
      items.push({ ...image, contentRating: normalizeMediaRating(raw), reasons: [{ kind: 'featured', label: title, evidence: collectionId }] });
    }
    check(signal, started, prefs);
    const snapshot = { id: randomUUID(), source: { title, blockId: selected.id, collectionId }, items, details: new Set(), prefs, scope: scope(prefs), at: new Date().toISOString(), freshUntil: Date.now() + FRESH_MS, expires: Date.now() + TTL };
    while (snapshots.size >= 4) snapshots.delete(snapshots.keys().next().value);
    snapshots.set(snapshot.id, snapshot); latest = snapshot; prune();
    return snapshot;
  }
  function operation(action) {
    return (input = {}, opts = {}) => {
      try {
        if (closed || resetting) throw fail(503, 'Featured Images is stopping or its settings are changing. Retry shortly.');
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'Provide a Featured Images request object.');
        if (!opts || typeof opts !== 'object' || Array.isArray(opts) || opts.signal !== undefined && !(opts.signal instanceof AbortSignal)) throw fail(400, 'The Featured Images cancellation signal is invalid.');
        if (active.size >= 8) throw fail(503, 'Featured Images already has several pending requests. Retry shortly.');
        const controller = new AbortController(), signal = opts.signal ? AbortSignal.any([controller.signal, opts.signal]) : controller.signal;
        const prefs = ratings(), started = generation, snapshot = structuredClone(input), record = { controller, promise: null };
        if (providerScope !== scope(prefs)) { provider.clear(); snapshots.clear(); cursors.clear(); latest = null; providerScope = scope(prefs); }
        record.promise = Promise.resolve().then(() => { check(signal, started, prefs); prune(); return action(snapshot, { signal, started, prefs }); }).then(result => { check(signal, started, prefs); return structuredClone(result); });
        active.add(record); void record.promise.finally(() => active.delete(record)).catch(() => {});
        return record.promise;
      } catch (error) { return Promise.reject(error); }
    };
  }
  const operations = Object.freeze({
    query: operation(async (input, { signal, started, prefs }) => {
      const { limit, cursor, refresh } = options(input);
      if (cursor) {
        const held = cursors.get(cursor), snapshot = held && snapshots.get(held.snapshotId);
        if (!held || !snapshot || held.limit !== limit || snapshot.scope !== scope(prefs)) throw fail(409, 'This Featured Images page expired or its criteria changed. Refresh from the first page.');
        return page(snapshot, held.offset, limit);
      }
      const cached = latest?.scope === scope(prefs) ? latest : null;
      if (!refresh && cached && cached.freshUntil > Date.now()) return page(cached, 0, limit);
      try { return page(await load(prefs, signal, started, refresh), 0, limit, false); }
      catch (error) {
        check(signal, started, prefs);
        const safe = sourceError(error);
        if (cached && [401, 403, 429, 502, 503, 504].includes(safe.statusCode)) return { ...page(cached, 0, limit), stale: true, error: safe.message, errorStatus: safe.statusCode };
        throw safe;
      }
    }),
    readCache: operation(input => {
      const { limit, cursor, refresh } = options(input);
      if (cursor || refresh) throw fail(400, 'Read the first cached Featured Images page without refresh.');
      return { result: latest ? page(latest, 0, limit) : null };
    }),
    image: operation(async (input, { signal, started, prefs }) => {
      if (Object.keys(input).some(key => key !== 'imageId') || !positiveId(input.imageId)) throw fail(400, 'Choose an exact Featured image ID.');
      const snapshot = [...snapshots.values()].reverse().find(value => value.scope === scope(prefs) && value.items.some(image => image.id === input.imageId));
      if (!snapshot) throw fail(404, 'This Featured image is no longer in the current source. Refresh Featured Images.');
      if (snapshot.details.has(input.imageId)) return { image: snapshot.items.find(image => image.id === input.imageId) };
      const params = new URLSearchParams({ imageId: String(input.imageId), limit: '1', type: 'image', withMeta: 'true', browsingLevel: String(prefs.mask) });
      let result;
      try { result = await provider.request('/api/v1/images?' + params, { signal }); }
      catch (error) { check(signal, started, prefs); throw sourceError(error); }
      check(signal, started, prefs);
      if (!Array.isArray(result?.items) || result.items.length > 1 || result.items.some(item => !item || typeof item !== 'object' || Array.isArray(item))) throw sourceError({});
      if (snapshots.get(snapshot.id) !== snapshot || snapshot.expires <= Date.now()) throw fail(409, 'This Featured image page expired. Refresh Featured Images.');
      const raw = result.items[0];
      if (!raw || raw.id !== input.imageId || !mediaAllowed(raw, prefs.mask)) throw fail(404, 'Civitai did not return this image under the current content settings.');
      const source = collectionImageSource(raw), normalized = source && normalizeImage(source);
      if (!normalized) throw fail(404, 'Civitai did not return a usable image under the current content settings.');
      const original = snapshot.items.find(item => item.id === input.imageId);
      const image = { ...normalized, previewUrl: original.previewUrl || normalized.previewUrl,
        width: normalized.width || original.width, height: normalized.height || original.height,
        contentRating: normalizeMediaRating(raw), reasons: [{ kind: 'featured', label: title, evidence: snapshot.source.collectionId }] };
      // One selected-image read enriches all retained copies under this policy;
      // never fan out a homepage load into a request for every image.
      for (const value of snapshots.values()) if (value.scope === scope(prefs) && value.items.some(item => item.id === image.id)) {
        value.items = value.items.map(item => item.id === image.id ? { ...image, previewUrl: item.previewUrl || image.previewUrl,
          reasons: [{ kind: 'featured', label: title, evidence: value.source.collectionId }] } : item);
        value.details.add(image.id);
      }
      return { image };
    }),
  });
  function resetProviderCache() {
    if (closed) return Promise.reject(fail(503, 'The Featured Images service is closing.'));
    if (resetting) return resetting;
    generation++; snapshots.clear(); cursors.clear(); latest = null; providerScope = ''; provider.clear();
    for (const record of active) record.controller.abort(fail(409, 'Civitai settings changed. Refresh Featured Images.'));
    resetting = Promise.allSettled([...active].map(record => record.promise)).then(() => {}).finally(() => { resetting = null; });
    return resetting;
  }
  function close() {
    if (closing) return closing;
    closed = true; generation++; provider.close(); snapshots.clear(); cursors.clear(); latest = null;
    for (const record of active) record.controller.abort(fail(499, 'The Featured Images service is closing.'));
    closing = Promise.allSettled([...active].map(record => record.promise)).then(() => {});
    return closing;
  }
  return { operations, resetProviderCache, close };
}
