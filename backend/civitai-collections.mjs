import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { parse as parseDevalue } from 'devalue';
import { allowedMedia, fail, plainText } from './civitai-client.mjs';
import { requiresExpandedCatalog, requireContentRatings, normalizeMediaRating, mediaAllowed } from './civitai-content-ratings.mjs';

const ROOT = '/api/civitai/curate/collections';
const MAX_REGISTERED = 100, MAX_CACHES = 16, MAX_SESSIONS = 64, SESSION_TTL = 10 * 60_000;
const positiveId = value => typeof value !== 'boolean' && /^[1-9]\d{0,9}$/.test(String(value)) && Number(value) <= 2147483647;
const copy = value => structuredClone(value);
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
  let state = { version: 1, items: [], cache: {} };
  try {
    const saved = JSON.parse(await readFile(file, 'utf8'));
    if (saved?.version !== 1 || !Array.isArray(saved.items) || !saved.cache || typeof saved.cache !== 'object' || Array.isArray(saved.cache)) throw new Error('Invalid collection library.');
    state = saved;
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const sessions = new Map(), busy = new Set(), active = new Set();
  let writing = Promise.resolve(), closed = false, generation = 0;
  const ratings = () => getContentRatings ? { ...requireContentRatings(getContentRatings()) } : null;
  const ratingScope = prefs => prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
  const assertRatings = (prefs, started) => { if (started !== generation || ratingScope(ratings()) !== ratingScope(prefs)) throw fail(409, 'Content ratings changed. Refresh the collection.'); };
  const persist = () => {
    const serialized = JSON.stringify(state);
    const operation = writing.catch(() => {}).then(async () => { await writeFile(file + '.tmp', serialized); await rename(file + '.tmp', file); });
    writing = operation;
    return operation;
  };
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
    if (!getContentRatings) return copy(item);
    const { coverImageUrl, ...visible } = copy(item), allowed = prefs?.configured === true && mediaAllowed({ contentRating: item.coverRating }, prefs.mask);
    visible.previewUrl = allowed ? item.previewUrl : null;
    visible.previewStatus = !prefs?.configured || !item.previewUrl ? 'unavailable' : allowed ? 'available' : !item.coverRating?.known ? 'unrated' : 'filtered';
    return visible;
  }
  async function remote(path) {
    if (closed) throw fail(503, 'The collection service is closing.');
    const controller = new AbortController(); active.add(controller);
    try { return await client.request(path, { signal: controller.signal, limit: 6 * 1024 * 1024 }); }
    catch (error) { throw providerError(error); }
    finally { active.delete(controller); }
  }
  async function register(body) {
    const id = parseCollectionIdentity(body.identity);
    if (busy.has('register:' + id)) throw fail(409, 'This collection is already being registered.');
    busy.add('register:' + id);
    try {
      const existing = state.items.find(item => item.id === id);
      const raw = await remote('/api/v1/collections/' + id), item = normalizeCollection(raw, id);
      if (existing && state.items.find(item => item.id === id) !== existing) throw fail(409, 'The registered collection changed while loading. Reopen it.');
      if (!existing && state.items.length >= MAX_REGISTERED) throw fail(409, 'This library already contains 100 collections.');
      const value = { ...item, itemCount: item.itemCount ?? existing?.itemCount ?? null, registeredAt: existing?.registeredAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
      if (existing) state.items[state.items.indexOf(existing)] = value; else state.items.push(value);
      await persist();
      return projectCollection(value);
    } finally { busy.delete('register:' + id); }
  }
  async function search(body) {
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
      const raw = await remote('/api/v1/collections?' + params);
      assertRatings(prefs, started);
      if (!Array.isArray(raw.items) || raw.items.length > 100) throw fail(502, 'Civitai returned an invalid collection search page.');
      const items = raw.items.filter(item => item?.type === 'Image' && ['Public', 'Unlisted'].includes(item.read)).map(item => ({ ...projectCollection(normalizeCollection(item), prefs), registered: state.items.some(saved => saved.id === Number(item.id)) }));
      const next = cleanCursor(raw.metadata?.nextCursor), seen = held?.seen || [];
      if (next && seen.includes(String(next))) throw fail(502, 'Civitai repeated a collection search cursor.');
      const nextCursor = next && sort === 'Newest' ? issueCursor({ kind: 'search', signature, upstream: next, seen: [...seen, String(next)].slice(-256) }) : null;
      if (held) sessions.delete(cursor);
      return { items, nextCursor, sort, mature, ...(prefs ? { contentRatingsRevision: prefs.revision, browsingLevel: prefs.mask } : {}), limitedPagination: sort === 'Most Followers', scannedCount: raw.items.length };
    } catch (error) { if (held) held.inUse = false; throw error; }
  }
  async function queryCollection(id, body) {
    const prefs = ratings(), started = generation, item = getItem(id), limit = body.limit ?? 24, mature = prefs ? requiresExpandedCatalog(prefs.mask) : body.mature === true, key = cacheKey(id, mature, prefs);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw fail(400, 'Choose between 1 and 50 collection images.');
    const cursor = body.cursor || null, signature = JSON.stringify([id, limit, mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]);
    if (!cursor && body.refresh !== true && state.cache[key]?.limit === limit) return cachedPage(id, mature, prefs);
    const held = cursor ? takeCursor(cursor, 'images', signature) : null;
    if (!cursor && busy.has(id)) throw fail(409, 'This collection is already loading.');
    if (!cursor) busy.add(id);
    try {
      // In the internal feed, `meta` filters out images without metadata;
      // `metaSelect` returns available metadata without narrowing the collection.
      const input = { collectionId: id, limit, sort: 'Newest', period: 'AllTime', types: ['image'], withMeta: false, include: ['metaSelect'], includeBaseModel: true, browsingLevel: prefs?.mask ?? (mature ? 31 : 1), ...(held ? { cursor: held.upstream } : {}) };
      const page = decodeTrpc(await remote('/api/trpc/image.getInfinite?input=' + encodeURIComponent(JSON.stringify({ json: input }))));
      assertRatings(prefs, started);
      if (!page || !Array.isArray(page.items) || page.items.length > 200) throw fail(502, 'Civitai returned an invalid collection image page.');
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
      const nextCursor = next && seenIds.size < 4096 && seenCursors.length < 256 ? issueCursor({ kind: 'images', signature, collectionId: id, upstream: next, seenIds: [...seenIds], seenCursors: [...seenCursors, String(next)] }) : null;
      if (held) sessions.delete(cursor);
      const result = { items, nextCursor, collectionId: id, mature, ...(prefs ? { contentRatingsRevision: prefs.revision, browsingLevel: prefs.mask } : {}), stale: false, cached: false, at: new Date().toISOString() };
      if (!cursor) {
        state.cache[key] = { limit, result: { ...result, nextCursor: null } };
        const keys = Object.keys(state.cache).sort((a, b) => state.cache[a].result.at.localeCompare(state.cache[b].result.at));
        while (keys.length > MAX_CACHES) delete state.cache[keys.shift()];
        await persist();
      }
      assertRatings(prefs, started);
      return result;
    } catch (error) {
      if (held) held.inUse = false;
      assertRatings(prefs, started);
      const cached = !cursor && state.items.find(saved => saved.id === id) === item && state.cache[key]?.limit === limit ? cachedPage(id, mature, prefs) : null;
      if (cached && [401, 403, 429, 502, 503, 504].includes(error.statusCode)) return { ...cached, stale: true, error: error.message, errorStatus: error.statusCode };
      throw error;
    } finally { if (!cursor) busy.delete(id); }
  }
  async function handle({ method, path, body = {}, query: parameters }) {
    if (path !== ROOT && !path.startsWith(ROOT + '/')) return null;
    const get = method === 'GET' || method === 'HEAD';
    if (path === ROOT && get) return { data: { items: state.items.map(item => projectCollection(item)) } };
    if (path === ROOT + '/register' && method === 'POST') return { data: await register(body) };
    if (path === ROOT + '/search' && method === 'POST') return { data: await search(body) };
    const match = path.slice(ROOT.length).match(/^\/([1-9]\d*)(?:\/(query|cache))?$/);
    if (!match || !positiveId(match[1])) return null;
    const id = Number(match[1]); getItem(id);
    if (get && match[2] === 'cache') { const prefs = ratings(); return { data: { result: cachedPage(id, (parameters?.get?.('mature') ?? parameters?.mature) === 'true', prefs) } }; }
    if (method === 'POST' && match[2] === 'query') return { data: await queryCollection(id, body) };
    if (method === 'DELETE' && !match[2]) {
      state.items = state.items.filter(item => item.id !== id);
      for (const key of Object.keys(state.cache)) if (key.startsWith(id + ':')) delete state.cache[key];
      for (const [key, session] of sessions) if (session.collectionId === id) sessions.delete(key);
      await persist(); return { data: { removed: true, id } };
    }
    return null;
  }
  return { handle, async invalidateContentRatings() { generation++; for (const controller of active) controller.abort(); sessions.clear(); state.cache = {}; await persist(); }, async close() { closed = true; for (const controller of active) controller.abort(); sessions.clear(); await writing; } };
}
