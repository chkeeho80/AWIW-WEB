import { fail, parseIdentity } from './civitai-client.mjs';
import { createCivitaiCollections } from './civitai-collections.mjs';
import { createCivitaiFeatured } from './civitai-featured.mjs';
import { createFeaturedDetailsCache } from './civitai-featured-details.mjs';
import { createHash } from 'node:crypto';
import { createCurateQueries } from './civitai-curate-queries.mjs';
import { createCurateLibrary } from './civitai-curate-library.mjs';
import { createCurateHttpHandler } from './civitai-curate-http.mjs';
import { createCurateResourceLookup } from './civitai-curate-resources.mjs';
import { createCurateImageNormalizer } from './civitai-curate-images.mjs';
import { createCurateQueryOperations } from './civitai-curate-query-operations.mjs';
import { createCurateResourceActions } from './civitai-curate-resource-actions.mjs';
import { CURATE_SORTS, CURATE_PERIODS, normalizeCurateRules, text, uniqueText } from './civitai-curate-rules.mjs';
import { requiresExpandedCatalog, requireContentRatings, mediaAllowed } from './civitai-content-ratings.mjs';

// Keep the original module's public helper exports for existing callers.
export { CURATE_SORTS, CURATE_PERIODS, normalizeCurateRules, compileCurateStreams, matchesCuratePrompt } from './civitai-curate-rules.mjs';
export { curateImageMetadata, curateImageMetadataStatus, curateImageReferences } from './civitai-curate-images.mjs';

const assertActive = signal => { if (signal?.aborted) throw fail(499, 'The operation was cancelled.'); };
export async function createCivitaiCurate({ dataDir, client, mediaURL = () => null, resolveResources, legacyFeeds = () => [], getContentRatings, tokenProvider = () => '' }) {
  let queries, collections, featured, closing = false, closePromise, cacheResetRequired = false;
  const active = new Set(), lifecycle = new AbortController();
  const library = await createCurateLibrary({ dataDir, legacyFeeds, normalizeRules: normalizeCurateRules, validateText: text, onFeedChanged: feedId => queries?.invalidateFeed(feedId) });
  const image = createCurateImageNormalizer({ mediaURL, getContentRatings });
  try {
    queries = await createCurateQueries({ dataDir, client, normalizeRules: normalizeCurateRules, image,
      getFeed: library.getFeed, getCache: library.readFeedCache, saveCache: library.saveFeedCache, getContentRatings });
    collections = await createCivitaiCollections({ dataDir, client, mediaURL, getContentRatings,
      normalizeImage: raw => image(raw, normalizeCurateRules({ sort: 'Most Reactions' }), {}) });
    const detailsCache = await createFeaturedDetailsCache({ dataDir });
    featured = createCivitaiFeatured({ client, getContentRatings, detailsCache,
      getCacheIdentity: () => createHash('sha256').update(tokenProvider() || '').digest('hex'),
      normalizeImage: raw => image(raw, normalizeCurateRules({}), {}) });
  } catch (error) {
    await Promise.allSettled([queries?.close(), collections?.close(), featured?.close(), library.close()]);
    throw error;
  }
  const resources = createCurateResourceLookup({ client, mediaURL, resolveResources, getContentRatings });
  let resetsRunning = 0, resetRetry = null;
  const requireFeedCacheReady = () => {
    if (!cacheResetRequired) return;
    // A reset that failed is started again by the next feed request instead of blocking feeds until a restart.
    if (!resetsRunning && !resetRetry) resetRetry = resetProviderCache().catch(error => { if (!closing) console.error('AWIW Curate cache reset failed:', error.message); }).finally(() => { resetRetry = null; });
    throw fail(503, 'Civitai settings are changing. Retry the library reset before loading feeds.');
  };
  function operation(run, { validate } = {}) {
    return (value = {}, options = {}) => {
      if (closing) return Promise.reject(fail(503, 'The Curate service is stopping.'));
      let input;
      try {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
        input = structuredClone(validate ? validate(value) : value);
      } catch { return Promise.reject(fail(400, 'Provide a Curate action object.')); }
      if (!options || typeof options !== 'object' || Array.isArray(options) || options.signal !== undefined && !(options.signal instanceof AbortSignal)) {
        return Promise.reject(fail(400, 'The Curate cancellation signal is invalid.'));
      }
      const signal = options.signal ? AbortSignal.any([options.signal, lifecycle.signal]) : lifecycle.signal;
      const call = Promise.resolve().then(async () => {
        assertActive(signal);
        const result = await run(input, { signal });
        assertActive(signal);
        return structuredClone(result);
      });
      active.add(call); void call.finally(() => active.delete(call)).catch(() => {});
      return call;
    };
  }
  const operations = Object.freeze({
    listFeeds: operation(() => library.listFeeds()),
    getFeed: operation(input => library.getFeed(input.feedId)),
    saveFeed: operation(input => library.saveFeed(input)),
    saveSummaryFeed: operation(input => library.saveFeed(input, {preserveMature: true})),
    selectFeed: operation(input => library.selectFeed(input)),
    setFavorite: operation(input => library.setFavorite(input.feedId, input)),
    addCreator: operation(input => library.addCreator(input.feedId, input)),
    addSummaryCreator: operation(input => library.addCreator(input.feedId, input, {maxCreators: 8})),
    removeFeed: operation(input => library.removeFeed(input.feedId, {expectedRevision: input.expectedRevision})),
    readFeedCache: operation(input => {
      requireFeedCacheReady();
      const prefs = getContentRatings ? requireContentRatings(getContentRatings()) : null;
      const feed = library.getFeed(input.feedId), cached = library.readFeedCache(feed.id);
      const signature = JSON.stringify([feed.id, feed.revision, feed.rules, prefs ? prefs.mask !== 1 : feed.mature, ...(prefs ? [prefs.revision, prefs.mask] : [])]);
      return { result: cached?.signature === signature ? { ...cached.result, items: cached.result.items.filter(raw => !prefs || mediaAllowed(raw, prefs.mask)), nextCursor: null, cached: true } : null };
    }),
    queryFeed: operation((input, options) => { requireFeedCacheReady(); return queries.query(input, options); }),
    startFeedQuery: operation(input => { requireFeedCacheReady(); return queries.start(input); }),
    getFeedQuery: operation(input => { requireFeedCacheReady(); return queries.get(input.jobId); }),
    cancelFeedQuery: operation(input => queries.cancel(input.jobId)),
    getCatalog: operation(async (_input, { signal }) => {
      try {
        const raw = await client.request('/api/v1/enums', { signal }), values = raw.BaseModel || raw.baseModels;
        assertActive(signal);
        if (!Array.isArray(values) || values.length > 512) throw fail(502, 'Civitai did not return its base-model catalog.');
        const catalog = await library.saveCatalog({ baseModels: uniqueText(values, 512, 256, 'base model'), at: new Date().toISOString(), stale: false });
        return { ...catalog, sorts: CURATE_SORTS, periods: CURATE_PERIODS };
      } catch (error) {
        assertActive(signal);
        return { ...(library.getCatalog() || { baseModels: [], at: null }), stale: true, error: error.message, sorts: CURATE_SORTS, periods: CURATE_PERIODS };
      }
    }),
    searchCreators: operation(async (input, { signal }) => {
      const query = text(String(input.query || '').replace(/^@/, ''), 96, 'Creator');
      if (!query || /\s/.test(query)) throw fail(400, 'Enter a creator username without spaces.');
      const result = await client.request('/api/v1/users?' + new URLSearchParams({ query }), { signal });
      assertActive(signal);
      if (!Array.isArray(result.items) || result.items.length > 100) throw fail(502, 'Civitai returned an invalid creator list.');
      return { items: normalizeCurateRules({ creators: result.items.slice(0, 8).map(item => ({ userId: item.id, username: item.username })) }).creators };
    }),
    findResources: operation(async (input, { signal }) => {
      const prefs = getContentRatings ? { ...requireContentRatings(getContentRatings()) } : null;
      const identity = parseIdentity(input.identity);
      let items;
      if (identity.kind === 'text') {
        const result = await client.search({ q: identity.query, limit: 10, ...(prefs ? { nsfw: requiresExpandedCatalog(prefs.mask) } : {}) }, { signal });
        items = result.items.map(model => ({ modelId: model.id, name: model.name, type: model.type, creator: model.creator,
          versions: model.versions.map(version => ({ modelVersionId: version.id, versionName: version.name, baseModel: version.baseModel })) }));
      } else {
        const result = await client.resolve(identity, { signal }), groups = new Map();
        for (const version of result.versions || []) {
          if (!groups.has(version.modelId)) groups.set(version.modelId, { modelId: version.modelId, name: version.modelName, type: version.type, creator: version.creator, versions: [] });
          groups.get(version.modelId).versions.push({ modelVersionId: version.id, versionName: version.name, baseModel: version.baseModel });
        }
        items = [...groups.values()];
      }
      assertActive(signal);
      if (prefs) {
        const current = requireContentRatings(getContentRatings());
        if (current.revision !== prefs.revision || current.mask !== prefs.mask) throw fail(409, 'Content ratings changed. Retry the resource search.');
      }
      return { items };
    }),
    resolveImageResources: operation((input, options) => resources.resolve(input, options)),
    queryFeatured: operation((input, options) => { requireFeedCacheReady(); return featured.operations.query(input, options); }),
    readFeaturedCache: operation((input, options) => { requireFeedCacheReady(); return featured.operations.readCache(input, options); }),
    getFeaturedImage: operation((input, options) => { requireFeedCacheReady(); return featured.operations.image(input, options); }),
    readFeaturedSync: operation((input, options) => { requireFeedCacheReady(); return featured.operations.sync(input, options); }),
    listCollections: operation((input, options) => collections.operations.list(input, options)),
    getCollection: operation((input, options) => collections.operations.get(input, options)),
    registerCollection: operation((input, options) => collections.operations.register(input, options)),
    searchCollections: operation((input, options) => collections.operations.search(input, options)),
    queryCollection: operation((input, options) => collections.operations.query(input, options)),
    querySummaryCollection: operation((input, options) => collections.operations.query(input, {...options, strictPageLimit: true})),
    readCollectionCache: operation((input, options) => collections.operations.readCache(input, options)),
    unregisterCollection: operation((input, options) => collections.operations.unregister(input, options)),
    moveCollection: operation((input, options) => collections.operations.move(input, options)),
    reorderCollections: operation((input, options) => collections.operations.reorder(input, options)),
  });
  const queryOperations = createCurateQueryOperations({ queries, operation, requireFeedCacheReady });
  const resourceOperations = createCurateResourceActions({ lookup: resources, operation, requireFeedCacheReady });
  const handle = createCurateHttpHandler(operations, { queryOperations, resourceOperations });
  const resetProviderCache = operation(async () => {
    cacheResetRequired = true; resetsRunning++;
    try {
      resources.clear();
      await Promise.all([queries.resetProviderCache(library.clearCache), collections.resetProviderCache(), featured.resetProviderCache()]);
      cacheResetRequired = false;
    } finally { resetsRunning--; }
  });
  function close() {
    if (!closePromise) {
      closing = true; lifecycle.abort(); resources.clear();
      closePromise = (async () => {
        const results = await Promise.allSettled([queries.close(), collections.close(), featured.close()]);
        await Promise.allSettled([...active]);
        results.push(...await Promise.allSettled([library.close()]));
        const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
        if (errors.length) throw new AggregateError(errors, 'Curate shutdown failed.');
      })();
    }
    return closePromise;
  }
  return { operations, queryOperations, resourceOperations, handle,
    invalidateContentRatings: resetProviderCache, resetProviderCache, close };
}
