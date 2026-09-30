import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fail, parseIdentity, plainText } from './civitai-client.mjs';
import { createCivitaiCollections } from './civitai-collections.mjs';
import { createCurateQueries } from './civitai-curate-queries.mjs';
import { requiresExpandedCatalog, requireContentRatings, normalizeMediaRating, mediaAllowed, filterVersionForBrowsing } from './civitai-content-ratings.mjs';

export const CURATE_SORTS = ['Most Reactions', 'Most Comments', 'Most Collected', 'Newest', 'Oldest', 'Random'];
export const CURATE_PERIODS = ['AllTime', 'Year', 'Month', 'Week', 'Day'];
const fold = value => String(value || '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase().replaceAll('ß', 'ss').replaceAll('ς', 'σ');
const text = (value, maximum, name) => { if (typeof value !== 'string') throw fail(400, `${name} must be text.`); const result = value.normalize('NFKC').trim(); if (result.length > maximum || /[\u0000-\u001f\u007f-\u009f\p{Cf}]/u.test(result)) throw fail(400, `${name} is too long or contains control characters.`); return result; };
const id = (value, optional = false) => { if (optional && [undefined, null, '', 0].includes(value)) return 0; const number = Number(value); if (typeof value === 'boolean' || !Number.isSafeInteger(number) || number < 1 || String(number) !== String(value).trim()) throw fail(400, 'Use a positive model, version, or creator ID.'); return number; };
const list = value => Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,\n]+/) : value == null ? [] : (() => { throw fail(400, 'A selector list is invalid.'); })();
function uniqueText(value, maximum, length, label) { const seen = new Set(), values = []; for (const item of list(value)) { const clean = text(item, length, label); if (clean && !seen.has(fold(clean))) { seen.add(fold(clean)); values.push(clean); } } if (values.length > maximum) throw fail(400, `Use at most ${maximum} ${label} entries.`); return values; }
export function normalizeCurateRules(raw = {}) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw fail(400, 'The feed rules are invalid.');
  const creatorSeen = new Set(), resourceSeen = new Set(), creators = [], resources = [];
  for (const value of list(raw.creators)) {
    const item = typeof value === 'string' ? { username: value } : value;
    const username = text(String(item?.username || '').replace(/^@/, ''), 96, 'Creator'); if (!username || /\s/.test(username)) throw fail(400, 'Enter a creator username without spaces.');
    const userId = id(item.userId, true), key = userId ? `id:${userId}` : fold(username); if (!creatorSeen.has(key) && !creatorSeen.has(fold(username))) { creatorSeen.add(key); creatorSeen.add(fold(username)); creators.push({ userId, username }); }
  }
  for (let item of list(raw.resources)) {
    if (typeof item === 'string') { const identity = parseIdentity(item); if (identity.versionId) item = { kind: 'version', modelId: identity.modelId || 0, modelVersionId: identity.versionId }; else if (identity.modelId) item = { kind: 'model', modelId: identity.modelId }; else throw fail(400, 'Choose an exact model or version for each resource selector.'); }
    const kind = item?.kind, modelId = id(item?.modelId, true), modelVersionId = id(item?.modelVersionId, true);
    if (kind === 'model' ? !modelId || modelVersionId : kind !== 'version' || !modelVersionId) throw fail(400, 'A resource must identify one model or one exact version.');
    const key = `${kind}:${kind === 'model' ? modelId : modelVersionId}`; if (!resourceSeen.has(key)) { resourceSeen.add(key); resources.push({ kind, modelId, modelVersionId, name: text(String(item.name || ''), 192, 'Model name'), versionName: text(String(item.versionName || ''), 192, 'Version name'), type: text(String(item.type || ''), 64, 'Model type'), creator: text(String(item.creator || ''), 96, 'Model creator') }); }
  }
  if (resources.length > 8) throw fail(400, 'Use at most 8 model/version selectors.');
  const baseModels = uniqueText(raw.baseModels, 8, 256, 'base model'), includeTerms = uniqueText(raw.includeTerms, 12, 96, 'required prompt'), excludeTerms = uniqueText(raw.excludeTerms, 12, 96, 'excluded prompt');
  const sort = raw.sort || 'Most Reactions', period = raw.period || 'Week'; if (!CURATE_SORTS.includes(sort) || !CURATE_PERIODS.includes(period)) throw fail(400, 'The feed sort or time period is invalid.');
  return { creators, resources, baseModels, includeTerms, excludeTerms, sort, period };
}
export function compileCurateStreams(rules) { return (rules.creators.length ? rules.creators : [null]).flatMap(creator => (rules.resources.length ? rules.resources : [null]).flatMap(resource => (rules.baseModels.length ? rules.baseModels : ['']).map(baseModel => ({ creator, resource, baseModel })))); }
export function matchesCuratePrompt(rules, prompt, truncated = false) { const value = fold(prompt); return rules.includeTerms.every(term => value.includes(fold(term))) && !rules.excludeTerms.some(term => value.includes(fold(term))) && !(truncated && rules.excludeTerms.length); }

function metadataLayers(raw) {
  const layers = []; let meta = raw?.meta;
  while (meta && typeof meta === 'object' && !Array.isArray(meta) && layers.length < 4) { layers.push(meta); meta = meta.meta; }
  return layers;
}
export function curateImageMetadata(raw) {
  // Both {meta:{prompt,...}} and {meta:{id,meta:{prompt,...}}} are returned by
  // the public endpoint. The wrapper identity is not a generation setting.
  return Object.fromEntries(metadataLayers(raw).flatMap(meta => Object.entries(meta).filter(([key]) => !['id', 'meta'].includes(key))));
}

const referenceMetadataKeys = new Set(['resources', 'civitairesources', 'modelversionids', 'modelids', 'modelid', 'modelversionid', 'versionid']);
function hasMetadataValue(value, depth = 0) {
  if (typeof value === 'string') return value.trim().length > 0;
  if (typeof value === 'number') return Number.isFinite(value);
  if (typeof value === 'boolean') return true;
  if (!value || typeof value !== 'object' || depth >= 4) return false;
  return Object.values(value).some(item => hasMetadataValue(item, depth + 1));
}
export function curateImageMetadataStatus(raw, meta = curateImageMetadata(raw)) {
  // Resource links are available independently of generation metadata. Neither
  // those links nor an omitted provider field prove that a prompt is available.
  if (Object.entries(meta).some(([key, value]) => !referenceMetadataKeys.has(key.toLowerCase()) && hasMetadataValue(value))) return 'present';
  if (!raw || !Object.hasOwn(raw, 'meta') || raw.meta === undefined) return 'unknown';
  let layer = raw.meta;
  for (let depth = 0; depth < 4; depth++) {
    if (layer === null) return 'none';
    if (!layer || typeof layer !== 'object' || Array.isArray(layer)) return 'unknown';
    if (!Object.hasOwn(layer, 'meta')) return 'none';
    layer = layer.meta;
  }
  return 'unknown';
}

// Civitai may provide an empty resources array alongside civitaiResources and
// top-level version IDs. These are complementary evidence, never alternatives.
export function curateImageReferences(raw = {}) {
  const layers = metadataLayers(raw), refs = new Map();
  const positive = value => typeof value !== 'boolean' && Number.isSafeInteger(Number(value)) && Number(value) > 0 ? Number(value) : 0;
  const values = [...(Array.isArray(raw.resources) ? raw.resources : []), ...layers.flatMap(meta => [...(Array.isArray(meta.resources) ? meta.resources : []), ...(Array.isArray(meta.civitaiResources) ? meta.civitaiResources : []), ...(Array.isArray(meta.modelVersionIds) ? meta.modelVersionIds.map(versionId => ({ versionId })) : [])]), ...(Array.isArray(raw.modelVersionIds) ? raw.modelVersionIds.map(versionId => ({ versionId })) : [])];
  for (const item of values.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    const modelId = positive(item.modelId), versionId = positive(item.modelVersionId || item.versionId), hash = /^[a-f\d]{8,128}$/i.test(String(item.hash || '')) ? String(item.hash) : '';
    const name = plainText(item.name || item.modelName, 256), type = plainText(item.type, 64);
    if (!modelId && !versionId && !hash && !name) continue;
    const key = versionId ? `version:${versionId}` : modelId ? `model:${modelId}` : hash ? `hash:${hash.toLowerCase()}` : `name:${fold(name)}:${fold(type)}`;
    const current = refs.get(key) || {};
    refs.set(key, { ...current, ...(modelId ? { modelId } : {}), ...(versionId ? { versionId } : {}), ...(hash ? { hash, ...(item.algorithm || item.hashType ? { algorithm: String(item.algorithm || item.hashType).slice(0, 32) } : {}) } : {}), name: name || current.name || '', type: type || current.type || '' });
    if (refs.size >= 40) break;
  }
  return [...refs.values()];
}

export async function createCivitaiCurate({ dataDir, client, mediaURL = () => null, resolveResources, legacyFeeds = () => [], getContentRatings }) {
  await mkdir(dataDir, { recursive: true }); const file = join(dataDir, 'civitai-curate.json'); let state;
  try { state = JSON.parse(await readFile(file, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; state = { feeds: [], cache: {}, catalog: null }; }
  const resourceCache = new Map(); let chain = Promise.resolve();
  const persist = () => { const serialized = JSON.stringify(state); chain = chain.then(async () => { await writeFile(file + '.tmp', serialized); await rename(file + '.tmp', file); }); return chain; };
  const getFeed = id => { const feed = state.feeds.find(item => item.id === id); if (!feed) throw fail(404, 'Saved feed not found.'); return feed; };
  if (!state.migrated) {
    for (const item of await legacyFeeds()) { try { const rules = normalizeCurateRules(item.rules || { creators: item.username ? [item.username] : [], resources: item.modelVersionId ? [`version:${item.modelVersionId}`] : item.modelId ? [`model:${item.modelId}`] : [], baseModels: item.baseModels || (item.base ? [item.base] : []), includeTerms: item.include || '', excludeTerms: item.exclude || '', sort: item.sort || 'Newest', period: item.period || 'AllTime' }); state.feeds.push({ id: 'feed_' + randomUUID(), name: text(String(item.name || 'Imported feed'), 160, 'Feed name'), revision: 1, rules, mature: item.nsfw === 'true', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }); } catch { /* An invalid prototype record cannot become an executable feed. */ } }
    state.migrated = true; await persist();
  }
  function image(raw, rules, selector) {
    if (!Number.isSafeInteger(raw?.id) || raw.id < 1 || raw.type && raw.type !== 'image') return null;
    if (getContentRatings && !mediaAllowed(raw, requireContentRatings(getContentRatings()).mask)) return null;
    const meta = curateImageMetadata(raw), originalPrompt = String(meta.prompt || ''), truncated = originalPrompt.length > 32000 || raw.promptTruncated === true;
    const prompt = originalPrompt.slice(0, 32000); if (!matchesCuratePrompt(rules, prompt, truncated)) return null;
    const safeMeta = Object.fromEntries(Object.entries(meta).filter(([key, value]) => !['prompt', 'negativePrompt'].includes(key) && ['string', 'number', 'boolean'].includes(typeof value)).slice(0, 60).map(([key, value]) => [plainText(key, 100), typeof value === 'string' ? value.slice(0, 2000) : value]));
    const refs = curateImageReferences(raw);
    const reasons = [];
    if (selector.creator) reasons.push({ kind: 'creator', label: '@' + selector.creator.username, evidence: selector.creator.userId || selector.creator.username });
    if (selector.resource) reasons.push({ kind: selector.resource.kind, label: selector.resource.versionName || selector.resource.name || `${selector.resource.kind} ${selector.resource.modelVersionId || selector.resource.modelId}`, evidence: selector.resource.modelVersionId || selector.resource.modelId });
    if (selector.baseModel) reasons.push({ kind: 'baseModel', label: selector.baseModel, evidence: selector.baseModel });
    for (const term of rules.includeTerms) reasons.push({ kind: 'prompt', label: term, evidence: term });
    if (!reasons.length) reasons.push({ kind: 'order', label: `${rules.sort} · ${rules.period}` });
    const createdAt = String(raw.createdAt || ''); if (['Newest', 'Oldest'].includes(rules.sort) && !Number.isFinite(Date.parse(createdAt))) throw fail(502, 'Civitai returned an image without a usable timestamp for date ordering.');
    return { id: raw.id, previewUrl: mediaURL(raw.url), username: plainText(raw.username || raw.user?.username, 96), createdAt, width: Number(raw.width) || 0, height: Number(raw.height) || 0, baseModel: plainText(raw.baseModel, 256), nsfwLevel: Number(raw.browsingLevel) || Number(raw.nsfwLevel) || 0, contentRating: normalizeMediaRating(raw), prompt, promptTruncated: truncated, negativePrompt: String(meta.negativePrompt || '').slice(0, 32000), meta: safeMeta, metadataStatus: curateImageMetadataStatus(raw, meta), resources: refs, reasons };
  }
  const queries = await createCurateQueries({ dataDir, client, normalizeRules: normalizeCurateRules, image, getFeed, getContentRatings, getCache: id => state.cache[id], saveCache: async (id, cached) => { state.cache[id] = cached; const entries = Object.keys(state.cache); if (entries.length > 16) delete state.cache[entries[0]]; await persist(); } });
  async function handle({ method, path, body = {}, query: parameters }) {
    if (!path.startsWith('/api/civitai/curate/')) return null;
    const collectionResult = await collections.handle({ method, path, body, query: parameters });
    if (collectionResult) return collectionResult;
    const get = method === 'GET' || method === 'HEAD';
    if (path === '/api/civitai/curate/feeds') {
      if (get) return { data: { items: state.feeds, selectedId: state.feeds.some(feed => feed.id === state.selectedId) ? state.selectedId : null } };
      if (method === 'POST') { const existing = body.id ? getFeed(body.id) : null; if (existing && body.revision !== existing.revision) throw fail(409, 'This feed changed. Reload it before saving.'); const name = text(String(body.name || ''), 160, 'Feed name'); if (!name) throw fail(400, 'Give the feed a name.'); if (!existing && state.feeds.length >= 100) throw fail(409, 'This library already contains 100 feeds.'); const item = { id: existing?.id || 'feed_' + randomUUID(), name, rules: normalizeCurateRules(body.rules), mature: body.mature === true, favorite: existing?.favorite === true, revision: (existing?.revision || 0) + 1, createdAt: existing?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() }; if (existing) state.feeds[state.feeds.indexOf(existing)] = item; else state.feeds.push(item); delete state.cache[item.id]; queries.invalidateFeed(item.id); await persist(); return { data: item }; }
    }
    if (path === '/api/civitai/curate/selection' && method === 'POST') {
      state.selectedId = body.id ? getFeed(body.id).id : null; await persist(); return { data: { selectedId: state.selectedId } };
    }
    const favorite = path.match(/^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9-]{36})\/favorite$/);
    if (favorite && method === 'POST') {
      if (typeof body.favorite !== 'boolean') throw fail(400, 'Favorite must be a boolean.');
      const feed = getFeed(favorite[1]); feed.favorite = body.favorite; await persist(); return { data: feed };
    }
    const addCreator = path.match(/^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9-]{36})\/creators$/);
    if (addCreator && method === 'POST') {
      const feed = getFeed(addCreator[1]);
      const creator = normalizeCurateRules({ creators: [{ username: body.username, userId: body.userId }] }).creators[0];
      if (feed.rules.creators.some(item => fold(item.username) === fold(creator.username) || creator.userId && item.userId === creator.userId)) return { data: { feed, added: false } };
      // Merge into the latest saved feed before the first await. A caller sends
      // only the new creator, so concurrent additions cannot overwrite its rules.
      const rules = normalizeCurateRules({ ...feed.rules, creators: [...feed.rules.creators, creator] });
      const updated = { ...feed, rules, revision: feed.revision + 1, updatedAt: new Date().toISOString() };
      state.feeds[state.feeds.indexOf(feed)] = updated; delete state.cache[feed.id]; queries.invalidateFeed(feed.id);
      await persist(); return { data: { feed: updated, added: true } };
    }
    const cache = path.match(/^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9-]{36})\/cache$/);
    if (cache && get) {
      const prefs = getContentRatings ? requireContentRatings(getContentRatings()) : null;
      const feed = getFeed(cache[1]), cached = state.cache[feed.id];
      const signature = JSON.stringify([feed.id, feed.revision, feed.rules, prefs ? prefs.mask !== 1 : feed.mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]);
      return { data: { result: cached?.signature === signature ? { ...cached.result, items: cached.result.items.filter(raw => !prefs || mediaAllowed(raw, prefs.mask)), nextCursor: null, cached: true } : null } };
    }
    const match = path.match(/^\/api\/civitai\/curate\/feeds\/(feed_[a-f0-9-]{36})$/);
    if (match && method === 'DELETE') { getFeed(match[1]); state.feeds = state.feeds.filter(item => item.id !== match[1]); delete state.cache[match[1]]; queries.invalidateFeed(match[1]); await persist(); return { data: { removed: true } }; }
    if (path === '/api/civitai/curate/query' && method === 'POST') return { data: await (body.background === true ? queries.start(body) : queries.query(body)) };
    const queryJob = path.match(/^\/api\/civitai\/curate\/queries\/(query_[a-f0-9-]{36})$/);
    if (queryJob && get) return { data: await queries.get(queryJob[1]) };
    if (queryJob && method === 'DELETE') return { data: await queries.cancel(queryJob[1]) };
    if (path === '/api/civitai/curate/catalog' && get) {
      try { const raw = await client.request('/api/v1/enums'), values = raw.BaseModel || raw.baseModels; if (!Array.isArray(values) || values.length > 512) throw fail(502, 'Civitai did not return its base-model catalog.'); state.catalog = { baseModels: uniqueText(values, 512, 256, 'base model'), at: new Date().toISOString(), stale: false }; await persist(); return { data: { ...state.catalog, sorts: CURATE_SORTS, periods: CURATE_PERIODS } }; }
      catch (error) { return { data: { ...(state.catalog || { baseModels: [], at: null }), stale: true, error: error.message, sorts: CURATE_SORTS, periods: CURATE_PERIODS } }; }
    }
    if (path === '/api/civitai/curate/creators' && method === 'POST') {
      const query = text(String(body.query || '').replace(/^@/, ''), 96, 'Creator');
      if (!query || /\s/.test(query)) throw fail(400, 'Enter a creator username without spaces.');
      const result = await client.request('/api/v1/users?' + new URLSearchParams({ query }));
      if (!Array.isArray(result.items) || result.items.length > 100) throw fail(502, 'Civitai returned an invalid creator list.');
      const creators = normalizeCurateRules({ creators: result.items.slice(0, 8).map(item => ({ userId: item.id, username: item.username })) }).creators;
      return { data: { items: creators } };
    }
    if (path === '/api/civitai/curate/resource' && method === 'POST') {
      const prefs = getContentRatings ? requireContentRatings(getContentRatings()) : null;
      const identity = parseIdentity(body.identity); if (identity.kind === 'text') { const result = await client.search({ q: identity.query, limit: 10, ...(prefs ? { nsfw: requiresExpandedCatalog(prefs.mask) } : {}) }); return { data: { items: result.items.map(model => ({ modelId: model.id, name: model.name, type: model.type, creator: model.creator, versions: model.versions.map(version => ({ modelVersionId: version.id, versionName: version.name, baseModel: version.baseModel })) })) } }; }
      const result = await client.resolve(identity), groups = new Map(); for (const version of result.versions || []) { if (!groups.has(version.modelId)) groups.set(version.modelId, { modelId: version.modelId, name: version.modelName, type: version.type, creator: version.creator, versions: [] }); groups.get(version.modelId).versions.push({ modelVersionId: version.id, versionName: version.name, baseModel: version.baseModel }); } return { data: { items: [...groups.values()] } };
    }
    if (path === '/api/civitai/curate/resources' && method === 'POST') {
      const prefs = getContentRatings ? { ...requireContentRatings(getContentRatings()) } : null, ratingScope = prefs ? JSON.stringify([prefs.revision, prefs.mask]) : '';
      const assertRatings = () => { if (getContentRatings) { const current = requireContentRatings(getContentRatings()); if (JSON.stringify([current.revision, current.mask]) !== ratingScope) throw fail(409, 'Content ratings changed. Reopen the image.'); } };
      if (!Array.isArray(body.references) || body.references.length > 40) throw fail(400, 'Use at most 40 image resource references.');
      let references = curateImageReferences({ resources: body.references }), resourceImageAllowed = true; const warnings = [];
      const imageId = id(body.imageId, true), cacheKey = JSON.stringify([imageId, references, ratingScope]), cached = resourceCache.get(cacheKey);
      if (cached && cached.expires > Date.now()) references = cached.references;
      else if (!references.some(ref => ref.versionId || ref.modelId || ref.hash) && imageId && body.remote === true) {
        try {
          const page = await client.request('/api/v1/images?' + new URLSearchParams({ imageId, limit: 1, withMeta: 'true', ...(prefs ? { browsingLevel: String(prefs.mask) } : {}) }));
          assertRatings();
          const raw = Array.isArray(page.items) && page.items.find(item => item.id === imageId);
          resourceImageAllowed = !prefs || !!raw && mediaAllowed(raw, prefs.mask);
          if (raw && resourceImageAllowed) references = curateImageReferences({ ...raw, resources: [...references, ...(Array.isArray(raw.resources) ? raw.resources : [])] });
        } catch (error) { if ([409, 428].includes(error.statusCode)) throw error; warnings.push('Linked image resources could not be checked.'); if (prefs) resourceImageAllowed = false; }
        if (resourceImageAllowed && !references.some(ref => ref.versionId || ref.modelId || ref.hash) && typeof client.imageResources === 'function') {
          try { references = curateImageReferences({ resources: [...references, ...await client.imageResources(imageId)] }); }
          catch { warnings.push('The public image page could not provide linked model details.'); }
        }
      }
      assertRatings();
      const items = resolveResources ? await resolveResources(references, { remote: false }) : references.map(reference => ({ reference, candidates: [], remote: null, status: 'unresolved' }));
      // Resolve only the selected image, and at most eight unknown identities.
      // Local presence is checked afresh; cached provider metadata can be reused.
      let remaining = 8;
      for (let index = 0; index < items.length; index++) {
        const item = items[index], reference = references[index];
        if (item.remote || item.candidates?.some(value => ['exact', 'resource'].includes(value.confidence))) continue;
        const old = cached?.expires > Date.now() && cached.items.find(value => JSON.stringify(value.reference) === JSON.stringify(reference));
        if (old?.remote) { items[index] = { ...item, remote: old.remote, status: 'matched' }; continue; }
        if (body.remote !== true || remaining <= 0 || !(reference.versionId || reference.modelId || reference.hash)) continue;
        remaining--;
        try { if (resolveResources) items[index] = (await resolveResources([reference], { remote: true }))[0] || item; }
        catch { items[index] = { ...item, error: 'Model details are temporarily unavailable.' }; }
        if (items[index].error) warnings.push('Some linked model details could not be loaded.');
      }
      assertRatings();
      if (prefs) for (const item of items) if (item.remote) {
        const remote = item.remote;
        if (Array.isArray(remote.images)) { const filtered = filterVersionForBrowsing(remote, prefs), cover = filtered.images.find(image => !image.type || image.type === 'image'); item.remote = { ...filtered, previewUrl: cover?.previewUrl || (cover?.url ? mediaURL(cover.url) : null), videoUrl: null }; }
        else if (!mediaAllowed(remote, prefs.mask)) item.remote = { ...remote, previewUrl: null, videoUrl: null, previewStatus: normalizeMediaRating(remote).known ? 'filtered' : 'unrated' };
      }
      if (body.remote === true && !warnings.length) { while (resourceCache.size >= 100) resourceCache.delete(resourceCache.keys().next().value); resourceCache.set(cacheKey, { references, items, expires: Date.now() + 600000 }); }
      return { data: { references, items, warnings: [...new Set(warnings)] } };
    }
    throw fail(405, 'This Curate action is not supported.');
  }
  const collections = await createCivitaiCollections({ dataDir, client, mediaURL, getContentRatings, normalizeImage: raw => image(raw, normalizeCurateRules({ sort: 'Most Reactions' }), {}) });
  return { handle, async invalidateContentRatings() { resourceCache.clear(); await Promise.all([queries.resetProviderCache(async () => { state.cache = {}; await persist(); }), collections.invalidateContentRatings()]); }, async resetProviderCache() { await queries.resetProviderCache(async () => { state.cache = {}; await persist(); }); }, async close() { await queries.close(); await chain; await collections.close(); } };
}
