// YouTube: the Google connection (live: the settings show it, the menu shows My channel by it), the films of the channel, and
// writes that go through review and the owner's approval (MCP operations), with their jobs followed until they finish.
import { appRequest } from '../../shared/app-request.js';
import { askedHere } from './ai-requests.ts';
import { createLive, failureOf, isAbort, keyed, readFrom, unread, type Reading } from './live.ts';
import type { Track } from './library-tracks.ts';
import type { YoutubeFeature, YoutubeStatus } from './settings-types.ts';

/** Reads give up after 30 s. */
const READ_TIMEOUT = 30000;

export const youtubeStatus = createLive<Reading<YoutubeStatus>>({
  initial: unread(), read: readFrom('/api/youtube/status'), delay: () => 60000, pauseWhenHidden: true,
});
async function change(path: string, body: object = {}) {
  const data: YoutubeStatus = await appRequest(`/api/youtube/${path}`, { body });
  youtubeStatus.set({ data, error: null });
  return data;
}
/** The client JSON from Google Cloud (at most 32 KB — the screen checks before sending). Replacing it disconnects. */
export const importYoutubeClient = (clientJson: string) => change('client/import', { clientJson });
export const disconnectYoutube = () => change('disconnect');
/** Where Google asks the person; the screen checks the address before this window goes there. */
export const connectYoutube = (features: YoutubeFeature[]): Promise<{ authorizationUrl: string }> =>
  appRequest('/api/youtube/connect', { body: features.length ? { features } : {} });

/** One read under /api/youtube/. */
async function read<T>(path: string, query: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<T> {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== undefined).map(([key, value]) => [key, String(value)]));
  return appRequest(`/api/youtube/${path}${params.size ? `?${params}` : ''}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT)]) : AbortSignal.timeout(READ_TIMEOUT) });
}

/* ---------- my channel ---------- */

export type Privacy = 'public' | 'unlisted' | 'private';
/** One film of the channel, as its list gives it. */
export type ChannelFilm = {
  videoId: string; title: string; description: string; publishedAt: string | null; videoPublishedAt: string | null; privacyStatus: Privacy | null; publishAt: string | null; categoryId: string | null;
  viewCount: string | null; likeCount: string | null; duration: number | null; width: number | null; height: number | null;
  /** The library video it was uploaded from. */
  assetId: string | null;
};
type Channel = { id: string; title: string; statistics: { viewCount: string | null; subscriberCount: string | null; hiddenSubscriberCount: boolean } };
/** `next`: where the films not read yet begin. */
type ChannelFilms = { channel: Channel | null; films: ChannelFilm[]; next: string };
type Page = { items: ChannelFilm[]; nextPageToken?: string };
const filmsPage = (channelId: string, pageToken: string, signal: AbortSignal) => read<Page>('uploads', { channelId, maxResults: 50, pageToken: pageToken || undefined }, signal);
const joined = (films: ChannelFilm[], more: ChannelFilm[]) => [...new Map([...films, ...more].map(film => [film.videoId, film])).values()];
/** The channel and its films, fifty at a time the first time; later rounds read them all before anything changes on show. */
export const channelFilms = createLive<Reading<ChannelFilms>>({
  initial: unread(), pauseWhenHidden: true,
  async read(current, signal) {
    try {
      const had = current.data;
      if (had?.channel && had.next) {
        const page = await filmsPage(had.channel.id, had.next, signal);
        return { data: { ...had, films: joined(had.films, page.items), next: page.nextPageToken ?? '' }, error: null };
      }
      const channel = (await read<{ items: Channel[] }>('channels', {}, signal)).items[0] ?? null;
      if (!channel) return { data: { channel, films: [], next: '' }, error: null };
      let page = await filmsPage(channel.id, '', signal), films = page.items;
      while (had && page.nextPageToken) { page = await filmsPage(channel.id, page.nextPageToken, signal); films = joined(films, page.items); }
      return { data: { channel, films, next: page.nextPageToken ?? '' }, error: null };
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, error: failureOf(error) };
    }
  },
  delay: ({ data, error }) => error ? 60000 : data?.next ? 0 : 300000,
});
/** What can be changed of one film, in full (the list shortens descriptions). */
export type FilmDetail = { id: string; snippet: { title?: string; description?: string; tags?: string[]; categoryId?: string };
  status: { privacyStatus?: Privacy; publishAt?: string; selfDeclaredMadeForKids?: boolean; madeForKids?: boolean; containsSyntheticMedia?: boolean } };
export const filmDetail = async (videoId: string, signal: AbortSignal) => (await read<{ item: FilmDetail }>(`videos/${encodeURIComponent(videoId)}`, {}, signal)).item;
/** How often a film was seen on each day since `from` (at most ten years); days without a view count as 0. */
export async function dailyViews(videoId: string, from: string, signal: AbortSignal): Promise<number[]> {
  const day = 86400000, today = Math.floor(Date.now() / day) * day, first = Math.max(today - 3650 * day, Math.floor(Date.parse(from) / day) * day), iso = (at: number) => new Date(at).toISOString().slice(0, 10);
  if (!(first < today)) return [];
  const { columns, rows } = await read<{ columns: { name: string }[]; rows: unknown[][] }>('analytics', { report: 'daily', videoIds: videoId, startDate: iso(first), endDate: iso(today) }, signal);
  const at = columns.findIndex(column => column.name === 'day'), seen = columns.findIndex(column => column.name === 'views'), known = new Map(rows.map(row => [row[at], Number(row[seen]) || 0]));
  // The newest two days are still being counted by YouTube: they end the line only once it has given them.
  const last = rows.length ? Date.parse(String(rows.at(-1)![at])) : first;
  return Array.from({ length: Math.round((last - first) / day) + 1 }, (_, index) => known.get(iso(first + index * day)) ?? 0);
}
/** The still YouTube shows of a film. */
export const filmStill = (videoId: string, tall: boolean) => `/api/youtube/videos/${encodeURIComponent(videoId)}/picture${tall ? '?tall=1' : ''}`;

/** The newest library videos that are not on the channel. */
export async function notUploaded(onChannel: ReadonlySet<string>, signal: AbortSignal): Promise<Track[]> {
  const { items } = await appRequest('/api/gallery/images?mediaType=video&sort=recent&limit=60', { signal }) as { items: Track[] };
  return items.filter(item => item.availability !== 'missing' && !onChannel.has(item.id)).slice(0, 24);
}

/* ---------- writes: review, then the owner approves the operation ---------- */

/** An operation as the server keeps it: waiting for approval it carries the exact arguments, what AWIW verified about the
 *  target (review) and the digest an answer must quote. */
export type Receipt = { id: string; status: string; title?: string; digest?: string; arguments?: Record<string, unknown>; review?: unknown; result?: { jobId?: string } };
export type YoutubeJob = { id: string; status: string; errorCode?: string; bytesSent?: number; totalBytes?: number; result?: { videoId?: string } };
/** Asks for a write (an MCP tool and its input) under an operation id the screen made, so a lost reply can still be
 *  checked by that id; the receipt then waits for approval. */
export async function requestYoutubeWrite(operationId: string, toolName: string, input: object) {
  askedHere(operationId);
  await appRequest('/api/mcp/operations/request', { body: { operationId, toolName, input, connectionLabel: 'AWIW' } });
}
const operationPath = (id: string) => `/api/mcp/operations/${encodeURIComponent(id)}`;
const settled = (status = '') => ['complete', 'completed', 'succeeded', 'failed', 'uncertain', 'denied', 'expired', 'canceled', 'cancelled'].includes(status);

/** One operation's receipt, read every 1.5 s until it settles; with a job, the job is followed the same way. */
export const operationOf = keyed(id => createLive<Reading<{ receipt: Receipt; job: YoutubeJob | null }>>({
  initial: unread(),
  async read(current, signal) {
    const next = await readFrom<Receipt>(operationPath(id))({ data: current.data?.receipt ?? null, error: null }, signal);
    if (!next.data) return { ...current, error: next.error };
    const jobId = next.data.result?.jobId;
    const job = jobId ? (await readFrom<{ job: YoutubeJob }>(`/api/youtube/jobs/${encodeURIComponent(jobId)}`)(unread(), signal)).data?.job ?? null : null;
    return { data: { receipt: next.data, job }, error: next.error };
  },
  delay: ({ data, error }) => error ? 5000 : settled(data?.job?.status ?? (data?.receipt.status === 'completed' && data.receipt.result?.jobId ? 'running' : data?.receipt.status)) ? null : 1500,
}));
/** The owner's answer (approve or deny, quoting the digest); the receipt is read again at once. */
export async function answerOperation(id: string, decision: 'approve' | 'deny', digest: string) {
  await appRequest(`${operationPath(id)}/${decision}`, { body: { digest } });
  operationOf(id).nudge();
}
