// Civitai › Updates: the saved news list, one shared value per filter (source, words, type, topic), and the posts.
// The list is read when the screen watches a filter and again while a source is still being fetched or archived on the
// server: every 1.8 s, after a failed read 3.6 → 7.2 → 14.4 s, and not again after the third failure in a row until the
// screen asks (old src/civitai-updates.js:72-77). Fetching from Civitai is a POST the screen asks for (refreshUpdates).
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { UpdateDetail, UpdatesCatalog } from './civitai-types.ts';

const ROOT = '/api/civitai/updates';
type UpdatesQuery = { source: string; q: string; type: string; tag: string };
/** The last good list, the latest read's failure, and failed reads in a row. */
export type UpdatesValue = { data: UpdatesCatalog | null; error: Failure | null; failures: number };

const POLL_MS = 1800, POLL_FAILURES = 3;
/** When the list is read again: only while a source is still being fetched or archived. */
function pollDelay({ data, error, failures }: UpdatesValue) {
  if (failures > POLL_FAILURES || !data?.sources.some(source => source.archivePending || source.status === 'refreshing')) return null;
  return error ? POLL_MS * 2 ** failures : POLL_MS;
}

export const queryKey = ({ source, q, type, tag }: UpdatesQuery) => new URLSearchParams({ source, q, type, tag }).toString();
export const updatesOf = keyed(key => createLive<UpdatesValue>({
  initial: { data: null, error: null, failures: 0 },
  async read(current, signal) {
    try { return { data: await appRequest(`${ROOT}?${key}`, { signal }), error: null, failures: 0 }; }
    catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error), failures: current.failures + 1 }; }
  },
  delay: pollDelay,
}));
/** "Read the saved list again": the count of failures starts over. */
export function rereadUpdates(key: string) { const live = updatesOf(key); live.set({ ...live.get(), failures: 0 }); live.nudge(); }

/** Fetches new posts from Civitai into the saved list (`force` false: only sources that are due). */
export const refreshUpdates = (source: string, force: boolean, signal?: AbortSignal): Promise<unknown> =>
  appRequest(`${ROOT}/refresh`, { body: { source, force }, signal });
const postPath = (source: string, id: string) => `${ROOT}/${encodeURIComponent(source)}/${encodeURIComponent(id)}`;
/** A post with its saved text. */
export const readUpdate = (source: string, id: string, signal?: AbortSignal): Promise<UpdateDetail> => appRequest(postPath(source, id), { signal });
/** Fetches one post again from Civitai and answers it. */
export const refetchUpdate = (source: string, id: string, signal?: AbortSignal): Promise<UpdateDetail> =>
  appRequest(`${postPath(source, id)}/refresh`, { body: {}, signal });
