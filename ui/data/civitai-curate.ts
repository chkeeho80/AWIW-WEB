// Civitai Curate's saved feeds: the list (one shared value, read when the first part watches it), saving a new feed and
// adding a creator to a feed; and Civitai's own list of base models (Search's base model board, later Curate's filters).
// The rest of Curate's routes come here when Curate itself is rebuilt (design 2-4).
import { appRequest } from '../../shared/app-request.js';
import { createLive, isAbort, readFrom, unread, type Reading } from './live.ts';
import type { CurateFeed, CurateFeedList, FeedCreatorAdded } from './civitai-types.ts';

const ROOT = '/api/civitai/curate/feeds';

/** Civitai's base models (GET /api/civitai/curate/catalog): read when a screen watches until it is had once (a failure
 *  leaves it empty and the next watch asks again); only the words are kept. */
export const curateCatalog = createLive<string[]>({
  initial: [], delay: () => null,
  async read(current, signal) {
    if (current.length) return current;
    try {
      const catalog = await appRequest('/api/civitai/curate/catalog', { signal });
      return Array.isArray(catalog?.baseModels) ? catalog.baseModels.filter((base: unknown) => typeof base === 'string' && base) : [];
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
