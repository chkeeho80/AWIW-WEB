// Civitai Curate's saved feeds: the list (one shared value, read when the first part watches it), saving a new feed and
// adding a creator to a feed; Civitai's own list of base models (Search's base model board, later Curate's filters); the
// registered collections; and the pages Curate walks through: the featured pictures (asked of Civitai, or as kept last
// time) and the last kept page of a feed or a collection (also the places' thumbnails); the feed queries (a background job
// on the server, read again until done, cancelled with DELETE), the collection pages, the featured pictures' details
// filled in later, a picture's used models, the feed and collection changes and the finders of the feed conditions window.
import { appRequest } from '../../shared/app-request.js';
import { createLive, isAbort, readFrom, unread, type Reading } from './live.ts';
import type { CurateCollection, CurateCollectionList, CurateFeed, CurateFeedList, CurateImage, CuratePage, CurateQueryJob, CurateRelations, FeedCreatorAdded } from './civitai-types.ts';

const ROOT = '/api/civitai/curate/feeds', CURATE = '/api/civitai/curate';

/** Civitai's base models (GET /api/civitai/curate/catalog): read when a screen watches until it is had fresh (a failure
 *  or a kept list the server marks stale is asked again at the next watch); the words and whether the list is stale. */
export const curateCatalog = createLive<{ bases: string[]; stale: boolean }>({
  initial: { bases: [], stale: false }, delay: () => null,
  async read(current, signal) {
    if (current.bases.length && !current.stale) return current;
    try {
      const catalog = await appRequest('/api/civitai/curate/catalog', { signal });
      // stale: Civitai's list could not be read and the server answered with the one it kept (backend/civitai-curate.mjs getCatalog).
      return { bases: Array.isArray(catalog?.baseModels) ? catalog.baseModels.filter((base: unknown) => typeof base === 'string' && base) : [], stale: catalog?.stale === true };
    } catch (error) { if (isAbort(error)) throw error; return current; }
  },
});

export const feedList = createLive<Reading<CurateFeedList>>({ initial: unread(), read: readFrom(ROOT), delay: () => null });

/** Saves a new feed; the answer is the feed as saved. */
export async function saveFeed(feed: Pick<CurateFeed, 'name' | 'rules'>, signal?: AbortSignal) {
  const saved: CurateFeed = await appRequest(ROOT, { body: feed, signal });
  feedList.nudge();
  return saved;
}
/** Adds one creator (a Civitai user name) to a saved feed. */
export async function addFeedCreator(id: string, username: string, signal?: AbortSignal) {
  const result: FeedCreatorAdded = await appRequest(`${ROOT}/${encodeURIComponent(id)}/creators`, { body: { username }, signal });
  feedList.nudge();
  return result;
}

/** The registered Civitai collections (GET …/collections), read when Curate watches. */
export const collectionList = createLive<Reading<CurateCollectionList>>({ initial: unread(), read: readFrom(CURATE + '/collections'), delay: () => null });

/** The featured pictures, one page (POST …/featured/query {limit, cursor?, refresh?}). */
export async function queryFeatured(request: { limit: number; cursor?: string | number | null; refresh?: boolean }, signal?: AbortSignal) {
  const page: CuratePage = await appRequest(CURATE + '/featured/query', { body: request, signal });
  return page;
}
/** The page kept from last time (GET …/featured/cache, …/feeds/:id/cache, …/collections/:id/cache); null when none is kept. */
export async function cachedPage(place: { featured: true } | { feed: string } | { collection: number }, signal?: AbortSignal) {
  const path = 'featured' in place ? '/featured/cache' : 'feed' in place ? `/feeds/${encodeURIComponent(place.feed)}/cache` : `/collections/${place.collection}/cache`;
  const answer: { result: CuratePage | null } = await appRequest(CURATE + path, { signal });
  return answer?.result || null;
}

/** Removes a saved feed. */
export async function removeFeed(id: string) {
  await appRequest(`${ROOT}/${encodeURIComponent(id)}`, { method: 'DELETE', body: {} });
  feedList.nudge();
}
/** Marks a saved feed as a favourite or not; the answer is the feed as saved. */
export async function setFeedFavorite(id: string, favorite: boolean) {
  const feed: CurateFeed = await appRequest(`${ROOT}/${encodeURIComponent(id)}/favorite`, { body: { favorite } });
  feedList.nudge();
  return feed;
}
/** Tells the server which feed Curate shows (null: featured or a new feed) — the AI reads it (MCP feeds_list). */
export async function selectFeed(id: string | null, signal?: AbortSignal) {
  await appRequest(CURATE + '/selection', { body: { id }, signal });
}

/** Starts a feed query (POST …/query {feedId | rules, limit, background, refresh?, cursor?}): a job to read again, or a page. */
export async function startQuery(request: Record<string, unknown>, signal?: AbortSignal) {
  const job: CurateQueryJob = await appRequest(CURATE + '/query', { body: request, signal });
  return job;
}
/** Reads a running feed query again. */
export async function readQuery(jobId: string, signal?: AbortSignal) {
  const job: CurateQueryJob = await appRequest(`${CURATE}/queries/${encodeURIComponent(jobId)}`, { signal });
  return job;
}
/** Cancels a feed query on the server; sent even while the screen goes away (its own timeout, kept alive), never fails. */
export function cancelQuery(jobId: string) {
  void appRequest(`${CURATE}/queries/${encodeURIComponent(jobId)}`, { method: 'DELETE', body: {}, signal: AbortSignal.timeout(5000), keepalive: true }).catch(() => {});
}
/** One page of a collection (POST …/collections/:id/query {limit, cursor?, refresh?}). */
export async function queryCollection(id: number, request: { limit: number; cursor?: string | number | null; refresh?: boolean }, signal?: AbortSignal) {
  const page: CuratePage = await appRequest(`${CURATE}/collections/${id}/query`, { body: request, signal });
  return page;
}
/** The featured pictures' details as the server has filled them in so far (GET …/featured/sync/:id). */
export async function readFeaturedSync(syncId: string, signal?: AbortSignal) {
  const page: CuratePage = await appRequest(`${CURATE}/featured/sync/${encodeURIComponent(syncId)}`, { signal });
  return page;
}
/** One featured picture's details (GET …/featured/images/:id). */
export async function readFeaturedImage(id: number, signal?: AbortSignal) {
  const answer: { image?: CurateImage } = await appRequest(`${CURATE}/featured/images/${id}`, { signal });
  return answer;
}
/** The models a picture was made with, matched against the library and Civitai (POST …/resources). */
export async function imageResources(request: { imageId: number; references: unknown[]; remote: true }, signal?: AbortSignal) {
  const answer: CurateRelations = await appRequest(CURATE + '/resources', { body: request, signal });
  return answer;
}

/** Registers a Civitai collection by its address or number; the answer is the collection. */
export async function registerCollection(identity: string, signal?: AbortSignal) {
  const item: CurateCollection = await appRequest(CURATE + '/collections/register', { body: { identity }, signal });
  return item;
}
/** Finds image collections on Civitai by name (POST …/collections/search {query, sort, cursor?}). */
export async function searchCollections(request: { query: string; sort: string; cursor?: string | number | null }, signal?: AbortSignal) {
  const answer: { items?: CurateCollection[]; nextCursor?: string | number | null } = await appRequest(CURATE + '/collections/search', { body: request, signal });
  return answer;
}
/** Saves the collections' order; refused when the order changed meanwhile (expectedOrder). */
export async function orderCollections(collectionIds: number[], expectedOrder: number[]) {
  const answer: CurateCollectionList = await appRequest(CURATE + '/collections/order', { body: { collectionIds, expectedOrder } });
  collectionList.set({ data: answer, error: null });
  return answer;
}
/** Removes a collection's registration (Civitai's collection stays). */
export async function removeCollection(id: number) {
  await appRequest(`${CURATE}/collections/${id}`, { method: 'DELETE', body: {} });
  collectionList.nudge();
}
/** Finds Civitai creators by name, for the feed conditions. */
export async function findCreators(query: string, signal?: AbortSignal) {
  const answer: { items?: { username: string; userId?: number }[] } = await appRequest(CURATE + '/creators', { body: { query }, signal });
  return answer.items || [];
}
/** Finds a model or a version by name, model:ID, version:ID, AIR or address, for the feed conditions. */
export async function findResource(identity: string, signal?: AbortSignal) {
  const answer: { items?: CurateFound[] } = await appRequest(CURATE + '/resource', { body: { identity }, signal });
  return answer.items || [];
}
/** A model found for the feed conditions, with its versions. */
export type CurateFound = { modelId: number; name?: string; creator?: string; type?: string; versions: { modelVersionId: number; versionName?: string }[] };
