// The one remix of the app (backend/remix.mjs): what the AI spread out, what it took, what it drew. Read closely while one is
// being made, and now and then otherwise, so that a remix an AI started shows here too.
import { appRequest } from '../../shared/app-request.js';
import { keepChoice } from '../../shared/app-choices.js';
import { REMIX_MODEL } from '../../shared/remix-model.js';
import { original, thumbnail } from './library-media.ts';
import { closeWatchers, createLive, isAbort, type Reading } from './live.ts';

/** `picture`: the small copy a finished remix keeps of it, null when there is none. */
export type Material = { id: number; previewUrl: string; width: number; height: number; picture?: string | null };
export type RemixKind = 'subject' | 'composition' | 'light' | 'colour' | 'mood' | 'treatment';
type RemixPick = { n: number; id: number; kind: RemixKind; taken: string; why: string };
/** A LoRA it was drawn with: what it gave, how strong it was, and its page on Civitai. */
export type RemixLora = { id: string; name: string; gives: string; strength: number; modelId: number | null; versionId: number | null; picture: string };
export type RemixJob = {
  id: string; status: 'gathering' | 'choosing' | 'drawing' | 'checking' | 'redrawing' | 'saving' | 'complete' | 'failed' | 'stopped';
  total?: number; hand: Material[]; picks: RemixPick[]; loras?: RemixLora[]; idea?: string; shape?: 'square' | 'portrait' | 'landscape';
  /** The image model that draws it. */
  model?: string;
  brain?: { kind: string; provider?: string; name?: string };
  image?: { url: string; width: number; height: number; assetId?: string | null; assetUrl?: string | null };
  error?: { code: string | null; message: string };
};

/** A finished remix as it was kept (backend/remix-records.mjs). */
export type PastRemix = {
  id: string; madeAt: string; idea: string; shape: NonNullable<RemixJob['shape']>;
  model?: string; image: { width: number; height: number; assetId: string }; loras?: RemixLora[];
  materials: { id: number; kind: RemixKind; taken: string; why: string; width: number; height: number; picture: string | null }[];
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
  // What is known already is not told again by the reading: whoever comes later hears it here.
  watch(remix.get().data);
  return () => { release(); leave(); };
}

const answered = ({ job }: { job: RemixJob | null }) => { remix.set({ data: job, error: null }); return job; };
/** `model`: an id of the list of image models; without one the server takes the person's choice. */
export const startRemix = async (language: string, model?: string) => answered(await appRequest('/api/remix/start', { body: { language, ...(model ? { model } : {}) } }));
/** The image model the person chose to draw remixes with; '' until they did. */
export const chosenModel = () => { try { return localStorage.getItem(REMIX_MODEL) ?? ''; } catch { return ''; } };
export const chooseModel = (id: string) => { try { keepChoice(localStorage, REMIX_MODEL, id); } catch { /* The server keeps it. */ } };
export const stopRemix = async () => answered(await appRequest('/api/remix/stop', { body: {} }));
const SEEN = 'awiw.remix.seen';
/** The last remix whose picture was seen on this page: opening the page again begins afresh. */
export const seenRemix = () => { try { return localStorage.getItem(SEEN) ?? ''; } catch { return ''; } };
export const sawRemix = (id: string) => { try { localStorage.setItem(SEEN, id); } catch { /* It is shown once more. */ } };
/** Some of the pictures a remix can be made from; none when Civitai cannot be reached yet. */
export const remixWall = async (signal: AbortSignal): Promise<Material[]> => (await appRequest('/api/remix/wall', { signal })).items;

/** The remixes made so far, newest first. */
export const pastRemixes = async (signal: AbortSignal): Promise<PastRemix[]> => (await appRequest('/api/remix/past', { signal, cache: 'no-store' })).items;
/** A kept remix as the one it was when it was finished: its materials are all that is left of the hand. */
export const asFinished = ({ id, idea, shape, model, image, materials, loras }: PastRemix): RemixJob => ({ id, status: 'complete', idea, shape, model, loras, image: { ...image, url: '' },
  hand: materials.map(({ id, width, height, picture }) => ({ id, previewUrl: '', width, height, picture })), picks: materials.map(({ id, kind, taken, why }, at) => ({ n: at + 1, id, kind, taken, why })) });
export const keptSmall = ({ image }: PastRemix) => thumbnail(image.assetId);

/** A material as one of many, and as one that is looked at. */
export const smallOf = ({ previewUrl, picture }: Material) => picture ?? previewUrl + '/thumbnail?size=320';
export const largeOf = ({ previewUrl, picture }: Material) => picture ?? previewUrl + '/thumbnail';
/** A finished remix as it is kept: the asset, which outlives the drawing engine's own copy. */
export const keptPicture = ({ url, assetId }: NonNullable<RemixJob['image']>) => assetId ? original(assetId) : url;
