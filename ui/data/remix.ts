// The one remix of the app (backend/remix.mjs): what the AI spread out, what it took, what it drew. Read closely while one is
// being made, and now and then otherwise, so that a remix an AI started shows here too.
import { appRequest } from '../../shared/app-request.js';
import { original } from './library-media.ts';
import { closeWatchers, createLive, isAbort, type Reading } from './live.ts';

export type Material = { id: number; previewUrl: string; width: number; height: number };
export type RemixKind = 'subject' | 'composition' | 'light' | 'colour' | 'mood' | 'treatment';
type RemixPick = { n: number; id: number; kind: RemixKind; taken: string; why: string };
export type RemixJob = {
  id: string; status: 'gathering' | 'choosing' | 'drawing' | 'checking' | 'redrawing' | 'saving' | 'complete' | 'failed' | 'stopped';
  total?: number; hand: Material[]; picks: RemixPick[]; idea?: string; shape?: 'square' | 'portrait' | 'landscape'; prompt?: string;
  image?: { url: string; width: number; height: number; assetId?: string | null; assetUrl?: string | null };
  error?: { code: string | null; message: string };
};

const RUNNING = ['gathering', 'choosing', 'drawing', 'checking', 'redrawing', 'saving'];
export const isRunning = (job: RemixJob | null) => !!job && RUNNING.includes(job.status);

/** Nothing has been answered yet: `undefined`. There is no remix: `null`. */
const remix = createLive<{ data: RemixJob | null | undefined; error: Reading<RemixJob>['error'] }>({
  initial: { data: undefined, error: null },
  async read(current, signal) {
    try {
      const { job } = await appRequest('/api/remix', { signal, cache: 'no-store' });
      return JSON.stringify(job) === JSON.stringify(current.data) && !current.error ? current : { data: job, error: null };
    } catch (error) { if (isAbort(error)) throw error; return current.data === undefined ? { data: null, error: null } : current; }
  },
  delay: ({ data }) => isRunning(data ?? null) ? 350 : watched.close() ? 4000 : null,
});
const watched = closeWatchers();
/** Follows the remix for as long as a page shows it. */
export function watchRemix(watch: (job: RemixJob | null | undefined) => void) {
  const release = watched.take(remix), leave = remix.subscribe(({ data }) => watch(data));
  return () => { release(); leave(); };
}

const answered = ({ job }: { job: RemixJob | null }) => { remix.set({ data: job, error: null }); return job; };
export const startRemix = async (language: string) => answered(await appRequest('/api/remix/start', { body: { language } }));
export const stopRemix = async () => answered(await appRequest('/api/remix/stop', { body: {} }));
const SEEN = 'awiw.remix.seen';
/** The last remix whose picture was seen on this page: opening the page again begins afresh. */
export const seenRemix = () => { try { return localStorage.getItem(SEEN) ?? ''; } catch { return ''; } };
export const sawRemix = (id: string) => { try { localStorage.setItem(SEEN, id); } catch { /* It is shown once more. */ } };
/** Some of the pictures a remix can be made from; none when Civitai cannot be reached yet. */
export const remixWall = async (signal: AbortSignal): Promise<Material[]> => (await appRequest('/api/remix/wall', { signal })).items;

/** A material as one of many, and as one that is looked at. */
export const smallOf = ({ previewUrl }: Material) => previewUrl + '/thumbnail?size=320';
export const largeOf = ({ previewUrl }: Material) => previewUrl + '/thumbnail';
/** A finished remix as it is kept: the asset, which outlives the drawing engine's own copy. */
export const keptPicture = ({ url, assetId }: NonNullable<RemixJob['image']>) => assetId ? original(assetId) : url;
