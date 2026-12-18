import { mkdir, readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse as parseDevalue } from 'devalue';
import { allowedMedia, fail, plainText } from './civitai-client.mjs';
import { requiresExpandedCatalog, requireContentRatings, normalizeMediaRating, mediaAllowed } from './civitai-content-ratings.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const ROOT = '/api/civitai/curate/collections';
// MAX_REGISTERED: collections a person registers (a small record each); roomy, refused with a message (it was 100).
const MAX_REGISTERED = 1000, MAX_CACHES = 16, MAX_SESSIONS = 64, SESSION_TTL = 10 * 60_000;
const positiveId = value => typeof value !== 'boolean' && /^[1-9]\d{0,9}$/.test(String(value)) && Number(value) <= 2147483647;
const copy = value => structuredClone(value);
const itemRevision = item => Number.isSafeInteger(item?.revision) && item.revision > 0 ? item.revision : 1;
const cleanCursor = value => {
  if (value == null || value === '') return null;
  if (value instanceof Date && Number.isFinite(value.getTime())) return value.toISOString();
  if (typeof value === 'bigint') return value.toString();
  if (!['string', 'number'].includes(typeof value) || String(value).length > 1024 || /[\u0000-\u001f\u007f]/.test(String(value))) throw fail(502, 'Civitai returned an invalid collection page cursor.');
  return value;
};

export function parseCollectionIdentity(value) {
  if (typeof value === 'string') value = value.trim();
  if (positiveId(value)) return Number(value);
  if (typeof value !== 'string' || value.length > 1024 || /[\u0000-\u001f\u007f]/.test(value)) throw fail(400, 'Enter an image collection ID or Civitai collection URL.');
  let url;
  try { url = new URL(value.trim()); } catch { throw fail(400, 'Enter an image collection ID or Civitai collection URL.'); }
  const match = url.pathname.match(/^\/collections\/([1-9]\d*)(?:\/[^/]*)?\/?$/);
  if (url.protocol !== 'https:' || !['civitai.com', 'www.civitai.com', 'civitai.red', 'www.civitai.red'].includes(url.hostname) || url.username || url.password || url.port || !match || !positiveId(match[1])) throw fail(400, 'Use a Civitai collection page URL.');
  return Number(match[1]);
}

function decodeTrpc(raw) {
  const decode = value => {
    try {
      if (typeof value === 'string') return parseDevalue(value);
      if (value && typeof value === 'object' && Object.hasOwn(value, 'json')) return value.json;
    } catch { /* A malformed serializer payload is a provider error, not an empty collection. */ }
    throw fail(502, 'Civitai returned an unsupported collection response.');
  };
  if (raw?.error) {
    const error = decode(raw.error), status = Number(error?.data?.httpStatus);
    throw providerError(fail([400, 401, 403, 404, 429, 503, 504].includes(status) ? status : 502, 'Collection request failed.'));
  }
  if (!raw?.result || !Object.hasOwn(raw.result, 'data')) throw fail(502, 'Civitai returned an invalid collection response.');
  return decode(raw.result.data);
}

function providerError(error) {
  const status = Number(error?.statusCode) || 503;
  if (status === 499) return fail(499, 'The collection request was cancelled.');
  if (status === 401 || status === 403) return fail(status, 'Civitai did not allow collection reading. Check the API key in Settings and its media read permission, then retry.');
  if (status === 404) return fail(404, 'This collection is unavailable or is no longer publicly accessible.');
  if (status === 429) return fail(429, 'Civitai is limiting collection requests. Wait and retry.');
  if (status === 400 || status === 502) return fail(502, 'Civitai returned an unsupported collection page. Please retry later.');
  return fail(503, 'Civitai could not load this collection. Check the connection and retry.');
}

export function collectionImageSource(raw) {
  if (!raw || (raw.type && raw.type !== 'image')) return null;
  let url = allowedMedia(raw.url);
  if (!url && typeof raw.url === 'string' && /^[a-z\d-]{20,80}$/i.test(raw.url)) {
    // Civitai's internal image feed stores UUIDs. Its public delivery route uses
    // the same identifier plus a width variant; never treat it as an arbitrary URL.
    url = `https://image.civitai.com/xG1nkqKTMzGDvpLrqFT7WA/${raw.url}/width=800/${raw.url}.jpeg`;
  }
  if (!url || !Number.isSafeInteger(raw.id) || raw.id <= 0) return null;
  return { ...raw, url, type: 'image', createdAt: raw.createdAt instanceof Date ? raw.createdAt.toISOString() : raw.createdAt };
}

export async function createCivitaiCollections({ dataDir, client, mediaURL = () => null, normalizeImage, getContentRatings }) {
  if (typeof normalizeImage !== 'function') throw new TypeError('Collections require an image normalizer.');
  await mkdir(dataDir, { recursive: true });
  const file = join(dataDir, 'civitai-collections.json');
  let state = { version: 1, items: [], cache: {} }, storageError = null;
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (saved?.version !== 1 || !Array.isArray(saved.items) || !saved.cache || typeof saved.cache !== 'object' || Array.isArray(saved.cache)) throw new Error('Invalid collection library.');
    state = saved;
  } catch (error) {
    if (error.code !== 'ENOENT') {
      // Start without the unreadable list and never overwrite the file, so the saved collections stay recoverable.
      console.error('AWIW image collections stay unread in civitai-collections.json:', error.message);
      storageError = fail(503, 'The saved image collections could not be read. The file was kept unchanged, so collections cannot be changed until it is readable.');
    }
  }
  const sessions = new Map(), busy = new Set(), active = new Set();
  let writing = Promise.resolve(), closed = false, generation = 0, closing = null, resetting = null, resetRequired = false;
  const ratings = () => getContentRatings ? { ...requireContentRatings(getContentRatings()) } : null;
  const ratingScope = prefs => prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
  const assertRatings = (prefs, started) => { if (started !== generation || ratingScope(ratings()) !== ratingScope(prefs)) throw fail(409, 'Content ratings changed. Refresh the collection.'); };
  const cancelled = signal => signal?.reason?.statusCode ? signal.reason : fail(499, 'The collection request was cancelled.');
  function check(signal) {
    if (signal?.aborted) throw cancelled(signal);
    if (closed) throw fail(499, 'The collection service is closing.');
  }
  function assertAvailable() {
    if (closed) throw fail(503, 'The collection service is closing.');
    // A reset that failed is started again here instead of blocking collections until a restart.
    if (resetRequired && !resetting) void resetProviderCache().catch(error => { if (!closed) console.error('AWIW collection cache reset failed:', error.message); });
    if (resetting || resetRequired) throw fail(503, 'Civitai settings are changing. Retry the collection shortly.');
  }
  function operation(action) {
    return (input = {}, options = {}) => {
      try {
        assertAvailable();
        if (!input || typeof input !== 'object' || Array.isArray(input)) throw fail(400, 'The collection request must be an object.');
        if (!options || typeof options !== 'object' || Array.isArray(options) || options.signal !== undefined && !(options.signal instanceof AbortSignal)) throw fail(400, 'The collection cancellation signal is invalid.');
        const controller = new AbortController(), signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
        const snapshot = copy(input), record = { controller, promise: null };
        record.promise = Promise.resolve().then(() => { check(signal); return action(snapshot, { signal, strictPageLimit: options.strictPageLimit === true }); }).then(copy);
        active.add(record);
        void record.promise.finally(() => active.delete(record)).catch(() => {});
        return record.promise;
      } catch (error) { return Promise.reject(error); }
    };
  }
  function commit(change, { signal, changedItemId, onPublished } = {}) {
    const result = writing.then(async () => {
      check(signal);
      if (storageError) throw storageError;
      const previous = new Map(state.items.map(item => [item.id, item])), draft = copy(state);
      const value = change(draft);
      try {
        await writeFile(file + '.tmp', JSON.stringify(draft));
        check(signal);
        await replaceAtomicFile(file + '.tmp', file);
      } finally { await unlink(file + '.tmp').catch(() => {}); }
      // A cache write does not edit a registration. Preserve unchanged item
      // identities so parallel remote reads can still validate their snapshot.
      draft.items = draft.items.map(item => item.id !== changedItemId && previous.has(item.id) ? previous.get(item.id) : item);
      state = draft;
      onPublished?.();
      return value;
    });
    writing = result.then(() => {}, () => {});
    return result;
  }
  const getItem = id => { const item = state.items.find(item => item.id === id); if (!item) throw fail(404, 'Register this image collection first.'); return item; };
  const cacheKey = (id, mature, prefs) => prefs ? `${id}:ratings:${prefs.revision}:${prefs.mask}` : `${id}:${mature ? 'mature' : 'safe'}`;
  const cachedPage = (id, mature = false, prefs = null) => { const result = state.cache[cacheKey(id, mature, prefs)]?.result; return result ? { ...copy(result), items: copy(result.items).filter(item => !prefs || mediaAllowed(item, prefs.mask)), nextCursor: null, cached: true } : null; };
  const prune = () => {
    for (const [key, session] of sessions) if (session.expires <= Date.now()) sessions.delete(key);
    while (sessions.size >= MAX_SESSIONS) sessions.delete(sessions.keys().next().value);
  };
  const issueCursor = session => { prune(); const key = 'collection_' + randomUUID(); sessions.set(key, { ...session, expires: Date.now() + SESSION_TTL, inUse: false }); return key; };
  function takeCursor(cursor, kind, signature) {
    if (typeof cursor !== 'string' || !/^collection_[a-f0-9-]{36}$/.test(cursor)) throw fail(409, 'This collection page session expired. Refresh the collection.');
    const held = sessions.get(cursor);
    if (!held || held.expires <= Date.now() || held.kind !== kind || held.signature !== signature) throw fail(409, 'This collection page session changed. Refresh the collection.');
    if (held.inUse) throw fail(409, 'This collection page is already loading.');
    held.inUse = true;
    return held;
  }
  function normalizeCollection(raw, expectedId) {
    if (!positiveId(raw?.id) || expectedId && Number(raw.id) !== expectedId) throw fail(502, 'Civitai returned a different collection.');
    if (raw.type !== 'Image') throw fail(400, 'Only image collections can be registered here.');
    if (!['Public', 'Unlisted'].includes(raw.read)) throw fail(404, 'Only publicly accessible image collections can be registered here.');
    const url = allowedMedia(raw.coverImageUrl);
    return {
      id: Number(raw.id), name: plainText(raw.name, 256) || `Collection ${raw.id}`, creator: plainText(raw.user?.username, 100),
      type: 'Image', description: plainText(raw.description, 4000), itemCount: Number.isSafeInteger(raw.itemCount) && raw.itemCount >= 0 ? raw.itemCount : null,
      coverImageUrl: url || null, coverImageId: raw.coverImage?.id || raw.image?.id || null, coverRating: normalizeMediaRating(raw.coverImage || raw.image || {}),
      previewUrl: url ? mediaURL(url) : null, url: `https://civitai.com/collections/${raw.id}`, read: raw.read,
    };
  }
  function projectCollection(item, prefs = getContentRatings?.()) {
    if (!getContentRatings) return {...copy(item), ...(item.registeredAt ? {revision: itemRevision(item)} : {})};
    const { coverImageUrl, ...visible } = copy(item), allowed = prefs?.configured === true && mediaAllowed({ contentRating: item.coverRating }, prefs.mask);
    visible.previewUrl = allowed ? item.previewUrl : null;
    visible.previewStatus = !prefs?.configured || !item.previewUrl ? 'unavailable' : allowed ? 'available' : !item.coverRating?.known ? 'unrated' : 'filtered';
    // Some real collections have no provider cover. Reuse an image already
    // read under this exact policy instead of fetching an arbitrary replacement
    // or treating the collection's aggregate rating as a cover-image rating.
    if (!item.previewUrl && prefs?.configured) {
      const page = state.cache[cacheKey(item.id, requiresExpandedCatalog(prefs.mask), prefs)]?.result;
      const image = page?.items?.find(image => image.previewUrl && mediaAllowed(image, prefs.mask));
      if (image) { visible.previewUrl = image.previewUrl; visible.previewStatus = 'available'; }
    }
    if (item.registeredAt) visible.revision = itemRevision(item);
    return visible;
  }
  async function remote(path, { signal, timeoutMs }) {
    check(signal);
    let onAbort;
    const aborted = new Promise((_, reject) => { onAbort = () => reject(cancelled(signal)); signal.addEventListener('abort', onAbort, { once: true }); });
    try {
      const result = await Promise.race([Promise.resolve().then(() => { check(signal); return client.request(path, { signal, limit: 6 * 1024 * 1024, ...(timeoutMs ? { timeoutMs } : {}) }); }), aborted]);
      check(signal);
      return result;
    } catch (error) { if (signal.aborted) throw cancelled(signal); throw providerError(error); }
    finally { signal.removeEventListener('abort', onAbort); }
  }
  async function register(body, { signal }) {
    const id = parseCollectionIdentity(body.identity);
    if (busy.has('register:' + id)) throw fail(409, 'This collection is already being registered.');
    busy.add('register:' + id);
    try {
      const existing = state.items.find(item => item.id === id);
      const raw = await remote('/api/v1/collections/' + id, { signal }), item = normalizeCollection(raw, id);
      let value;
      await commit(draft => {
        if (state.items.find(item => item.id === id) !== existing) throw fail(409, 'The registered collection changed while loading. Reopen it.');
        if (!existing && draft.items.length >= MAX_REGISTERED) throw fail(409, `This library already contains ${MAX_REGISTERED} collections.`);
        if (existing && itemRevision(existing) === Number.MAX_SAFE_INTEGER) throw fail(409, 'The registered collection revision cannot be incremented.');
        value = { ...item, itemCount: item.itemCount ?? existing?.itemCount ?? null, registeredAt: existing?.registeredAt || new Date().toISOString(), updatedAt: new Date().toISOString(), revision: existing ? itemRevision(existing) + 1 : 1 };
        if (existing) draft.items[draft.items.findIndex(item => item.id === id)] = value; else draft.items.push(value);
      }, { signal, changedItemId: id });
      return projectCollection(value);
    } finally { busy.delete('register:' + id); }
  }
  async function search(body, { signal }) {
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    if (query.length > 100 || /[\u0000-\u001f\u007f]/.test(query)) throw fail(400, 'Use at most 100 characters for collection search.');
    const sort = body.sort || 'Most Followers';
    if (!['Newest', 'Most Followers'].includes(sort)) throw fail(400, 'Choose Newest or Most Followers.');
    const prefs = ratings(), started = generation, mature = prefs ? requiresExpandedCatalog(prefs.mask) : body.mature === true, signature = JSON.stringify([query, sort, mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]), cursor = body.cursor || null;
    if (cursor && sort !== 'Newest') throw fail(400, 'Civitai supports more collection search pages only with Newest sorting.');
    const held = cursor ? takeCursor(cursor, 'search', signature) : null;
    try {
      const params = new URLSearchParams({ limit: '50', sort, nsfw: String(mature) });
      if (query) params.set('query', query);
      if (held) params.set('cursor', String(held.upstream));
      const raw = await remote('/api/v1/collections?' + params, { signal, ...(sort === 'Most Followers' ? { timeoutMs: 80000 } : {}) });
      assertRatings(prefs, started);
      if (!Array.isArray(raw.items) || raw.items.length > 100) throw fail(502, 'Civitai returned an invalid collection search page.');
      const items = raw.items.filter(item => item?.type === 'Image' && ['Public', 'Unlisted'].includes(item.read)).map(item => {
        const saved = state.items.find(saved => saved.id === Number(item.id));
        return { ...projectCollection(normalizeCollection(item), prefs), registered: Boolean(saved), ...(saved ? {revision: itemRevision(saved), registeredAt: saved.registeredAt, updatedAt: saved.updatedAt} : {}) };
      });
      const next = cleanCursor(raw.metadata?.nextCursor), seen = held?.seen || [];
      if (next && seen.includes(String(next))) throw fail(502, 'Civitai repeated a collection search cursor.');
      const nextCursor = next && sort === 'Newest' ? issueCursor({ kind: 'search', signature, upstream: next, seen: [...seen, String(next)].slice(-256) }) : null;
      if (held) sessions.delete(cursor);
      return { items, nextCursor, sort, mature, ...(prefs ? { contentRatingsRevision: prefs.revision, browsingLevel: prefs.mask } : {}), limitedPagination: sort === 'Most Followers', scannedCount: raw.items.length };
    } catch (error) { if (held) held.inUse = false; throw error; }
  }
  async function queryCollection(id, body, { signal, strictPageLimit = false }) {
    const prefs = ratings(), started = generation, item = getItem(id), limit = body.limit ?? 24, mature = prefs ? requiresExpandedCatalog(prefs.mask) : body.mature === true, key = cacheKey(id, mature, prefs);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose between 1 and 50 collection images.');
    const cursor = body.cursor || null, signature = JSON.stringify([id, limit, mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]);
    if (!cursor && body.refresh !== true && state.cache[key]?.limit === limit) {
      if (strictPageLimit && state.cache[key].result.items.length > limit) throw fail(502, 'The cached collection page exceeds its requested image limit. Refresh the collection.');
      return cachedPage(id, mature, prefs);
    }
    const held = cursor ? takeCursor(cursor, 'images', signature) : null;
    if (!cursor && busy.has(id)) throw fail(409, 'This collection is already loading.');
    if (!cursor) busy.add(id);
    try {
      // In the internal feed, `meta` filters out images without metadata;
      // `metaSelect` returns available metadata without narrowing the collection.
      const input = { collectionId: id, limit, sort: 'Newest', period: 'AllTime', types: ['image'], withMeta: false, include: ['metaSelect'], includeBaseModel: true, browsingLevel: prefs?.mask ?? (mature ? 31 : 1), ...(held ? { cursor: held.upstream } : {}) };
      const page = decodeTrpc(await remote('/api/trpc/image.getInfinite?input=' + encodeURIComponent(JSON.stringify({ json: input })), { signal }));
      assertRatings(prefs, started);
      if (!page || !Array.isArray(page.items) || page.items.length > 200) throw fail(502, 'Civitai returned an invalid collection image page.');
      if (strictPageLimit && page.items.length > limit) throw fail(502, 'Civitai returned more collection images than requested.');
      if (state.items.find(saved => saved.id === id) !== item) throw fail(409, 'The registered collection changed while loading. Reopen it.');
      const seenIds = new Set(held?.seenIds || []), items = [];
      for (const raw of page.items) {
        if (prefs && !mediaAllowed(raw, prefs.mask)) continue;
        const source = collectionImageSource(raw); if (!source || seenIds.has(source.id)) continue;
        const normalized = normalizeImage(source); if (!normalized) continue;
        seenIds.add(source.id); items.push({ ...normalized, contentRating: normalizeMediaRating(raw), reasons: [{ kind: 'collection', label: item.name, evidence: id }] });
      }
      const next = cleanCursor(page.nextCursor), seenCursors = held?.seenCursors || [];
      if (next && seenCursors.includes(String(next))) throw fail(502, 'Civitai repeated a collection image cursor.');
      const nextSession = next && seenIds.size < 4096 && seenCursors.length < 256 ? { kind: 'images', signature, collectionId: id, upstream: next, seenIds: [...seenIds], seenCursors: [...seenCursors, String(next)] } : null;
      const result = { items, nextCursor: null, collectionId: id, mature, ...(prefs ? { contentRatingsRevision: prefs.revision, browsingLevel: prefs.mask } : {}), stale: false, cached: false, at: new Date().toISOString() };
      if (!cursor) {
        await commit(draft => {
          assertRatings(prefs, started);
          if (state.items.find(saved => saved.id === id) !== item) throw fail(409, 'The registered collection changed while loading. Reopen it.');
          draft.cache[key] = { limit, result: { ...result, nextCursor: null } };
          const keys = Object.keys(draft.cache).sort((a, b) => draft.cache[a].result.at.localeCompare(draft.cache[b].result.at));
          while (keys.length > MAX_CACHES) delete draft.cache[keys.shift()];
        }, { signal });
      }
      check(signal);
      assertRatings(prefs, started);
      if (state.items.find(saved => saved.id === id) !== item) throw fail(409, 'The registered collection changed while loading. Reopen it.');
      result.nextCursor = nextSession ? issueCursor(nextSession) : null;
      if (held) sessions.delete(cursor);
      return result;
    } catch (error) {
      if (held) held.inUse = false;
      check(signal);
      assertRatings(prefs, started);
      const cached = !cursor && state.items.find(saved => saved.id === id) === item && state.cache[key]?.limit === limit ? cachedPage(id, mature, prefs) : null;
      if (cached && (!strictPageLimit || state.cache[key].result.items.length <= limit) && [401, 403, 429, 502, 503, 504].includes(error.statusCode)) return { ...cached, stale: true, error: error.message, errorStatus: error.statusCode };
      throw error;
    } finally { if (!cursor) busy.delete(id); }
  }
  const collectionId = input => {
    if (!positiveId(input.collectionId)) throw fail(400, 'Choose an exact collection ID.');
    return Number(input.collectionId);
  };
  async function move(input, { signal }) {
    if (Object.keys(input).some(key => !['collectionId', 'direction'].includes(key)) || !['up', 'down'].includes(input.direction)) throw fail(400, 'Choose a collection and move it up or down.');
    const id = collectionId(input);
    let moved = false;
    await commit(draft => {
      const index = draft.items.findIndex(item => item.id === id);
      if (index < 0) throw fail(404, 'Register this image collection first.');
      const target = index + (input.direction === 'up' ? -1 : 1);
      if (target < 0 || target >= draft.items.length) return;
      // Compute against the latest serialized library, rather than accepting a
      // stale client-side list which could drop a concurrent registration.
      [draft.items[index], draft.items[target]] = [draft.items[target], draft.items[index]];
      moved = true;
    }, { signal });
    // Ordering changes neither registration revisions nor the identity guards
    // used by in-flight image reads, caches and continuation sessions.
    return { items: state.items.map(item => projectCollection(item)), collectionId: id, moved };
  }
  async function reorder(input, { signal }) {
    const validOrder = values => Array.isArray(values) && values.length <= MAX_REGISTERED
      && Array.from(values).every(value => Number.isSafeInteger(value) && positiveId(value)) && new Set(values).size === values.length;
    if (Object.keys(input).some(key => !['collectionIds', 'expectedOrder'].includes(key))
      || !validOrder(input.collectionIds) || !validOrder(input.expectedOrder)) throw fail(400, 'Provide unique collection IDs and their original order.');
    let moved = false;
    await commit(draft => {
      const current = draft.items.map(item => item.id);
      if (current.length !== input.expectedOrder.length || current.some((id, index) => id !== input.expectedOrder[index])) {
        throw fail(409, 'The registered collection order changed. Reload the collection list before saving its order.');
      }
      const items = new Map(draft.items.map(item => [item.id, item]));
      if (input.collectionIds.length !== current.length || input.collectionIds.some(id => !items.has(id))) {
        throw fail(400, 'The new order must contain every registered collection exactly once.');
      }
      moved = current.some((id, index) => id !== input.collectionIds[index]);
      // Save one complete order against its original version. Local edit/cancel
      // remains a UI concern; this operation cannot drop concurrent changes.
      draft.items = input.collectionIds.map(id => items.get(id));
    }, { signal });
    return { items: state.items.map(item => projectCollection(item)), moved };
  }
  async function unregister(input, { signal }) {
    const id = collectionId(input);
    if (input.expectedRevision !== undefined && (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision <= 0)) throw fail(400, 'Use a positive collection revision.');
    await commit(draft => {
      const item = getItem(id);
      if (input.expectedRevision !== undefined && itemRevision(item) !== input.expectedRevision) throw fail(409, 'The registered collection changed. Reload it before removing it.');
      draft.items = draft.items.filter(item => item.id !== id);
      for (const key of Object.keys(draft.cache)) if (key.startsWith(id + ':')) delete draft.cache[key];
    }, { signal, onPublished() { for (const [key, session] of sessions) if (session.collectionId === id) sessions.delete(key); } });
    return { removed: true, id };
  }
  const operations = Object.freeze({
    list: operation(() => ({ items: state.items.map(item => projectCollection({...item, revision: itemRevision(item)})) })),
    get: operation(input => {const item = getItem(collectionId(input)); return projectCollection({...item, revision: itemRevision(item)});}),
    register: operation(register),
    move: operation(move),
    reorder: operation(reorder),
    search: operation(search),
    query: operation(async (input, options) => {
      const id = collectionId(input), result = await queryCollection(id, input, options);
      return { ...result, collection: projectCollection(getItem(id)) };
    }),
    readCache: operation(input => {
      const id = collectionId(input), item = getItem(id);
      if (input.mature !== undefined && typeof input.mature !== 'boolean') throw fail(400, 'Mature selection must be a boolean.');
      const prefs = ratings(), result = cachedPage(id, input.mature === true, prefs);
      return { result: result ? { ...result, collection: projectCollection(item, prefs) } : null };
    }),
    unregister: operation(unregister),
  });
  async function handle({ method, path, body = {}, query: parameters, signal }) {
    if (path !== ROOT && !path.startsWith(ROOT + '/')) return null;
    const get = method === 'GET' || method === 'HEAD';
    if (path === ROOT && get) return { data: await operations.list({}, { signal }) };
    if (path === ROOT + '/register' && method === 'POST') return { data: await operations.register(body, { signal }) };
    if (path === ROOT + '/search' && method === 'POST') return { data: await operations.search(body, { signal }) };
    if (path === ROOT + '/order' && method === 'POST') return { data: await operations.reorder(body, { signal }) };
    const match = path.slice(ROOT.length).match(/^\/([1-9]\d*)(?:\/(query|cache|move))?$/);
    if (!match || !positiveId(match[1])) return null;
    const id = Number(match[1]);
    if (get && match[2] === 'cache') return { data: await operations.readCache({ collectionId: id, mature: (parameters?.get?.('mature') ?? parameters?.mature) === 'true' }, { signal }) };
    if (method === 'POST' && match[2] === 'query') return { data: await operations.query({ ...body, collectionId: id }, { signal }) };
    if (method === 'POST' && match[2] === 'move') return { data: await operations.move({ ...body, collectionId: id }, { signal }) };
    if (method === 'DELETE' && !match[2]) return { data: await operations.unregister({ collectionId: id }, { signal }) };
    return null;
  }
  function resetProviderCache() {
    if (closed) return Promise.reject(fail(503, 'The collection service is closing.'));
    if (resetting) return resetting;
    generation++; resetRequired = true;
    for (const record of active) record.controller.abort(fail(409, 'Civitai settings changed. Refresh the collection.'));
    sessions.clear();
    const controller = new AbortController(), record = { controller, promise: null };
    record.promise = (async () => {
      await Promise.allSettled([...active].map(operation => operation.promise));
      // An unreadable saved file is never overwritten; only the in-memory cache is cleared then.
      if (storageError) state = { ...state, cache: {} };
      else await commit(draft => { draft.cache = {}; }, { signal: controller.signal });
      resetRequired = false;
    })();
    active.add(record);
    resetting = record.promise.finally(() => { active.delete(record); resetting = null; });
    return resetting;
  }
  function close() {
    if (closing) return closing;
    closed = true;
    for (const record of active) record.controller.abort(fail(499, 'The collection service is closing.'));
    closing = (async () => {
      await Promise.allSettled([...active].map(record => record.promise));
      await writing;
      sessions.clear();
    })();
    return closing;
  }
  return { operations, handle, resetProviderCache, invalidateContentRatings: resetProviderCache, close };
}
