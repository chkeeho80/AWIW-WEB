// YouTube: the Google connection (live — the settings list shows it) and "My channel": reads page by page, writes that go
// through review and the owner's approval (MCP operations), and upload jobs followed until they finish.
import { appRequest } from '../../shared/app-request.js';
import { askedHere } from './ai-requests.ts';
import { createLive, keyed, readFrom, unread, type Reading } from './live.ts';
import type { YoutubeFeature, YoutubeStatus } from './settings-types.ts';

/** Reads of My channel give up after 30 s (the old page did the same). */
const READ_TIMEOUT = 30000;

export const youtubeStatus = createLive<Reading<YoutubeStatus>>({
  initial: unread(), read: readFrom('/api/youtube/status'), delay: () => 15000, pauseWhenHidden: true,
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

/** One read of My channel: `path` under /api/youtube/ (channels, uploads, playlists, playlist-items, comments, reports, videos/<id>). */
export function readYoutube<T>(path: string, query: Record<string, string | number | undefined> = {}, signal?: AbortSignal): Promise<T> {
  const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value !== '' && value !== undefined).map(([key, value]) => [key, String(value)]));
  return appRequest(`/api/youtube/${path}${params.size ? `?${params}` : ''}`, { signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(READ_TIMEOUT)]) : AbortSignal.timeout(READ_TIMEOUT) });
}

/* ---------- writes: review, then the owner approves the operation ---------- */

/** An operation as the server keeps it: waiting for approval it carries the exact arguments, what AWIW verified about the
 *  target (review) and the digest an answer must quote. */
export type Receipt = { id: string; status: string; title?: string; digest?: string; arguments?: Record<string, unknown>; review?: unknown; result?: { jobId?: string } };
export type YoutubeJob = { id: string; status: string; errorCode?: string; result?: { videoId?: string } };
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
export const youtubeHistory = async (signal?: AbortSignal) => {
  const [jobs, links] = await Promise.all([readYoutube<{ items: unknown[] }>('jobs', {}, signal), readYoutube<{ items: unknown[] }>('links', {}, signal)]);
  return { jobs: jobs.items ?? [], links: links.items ?? [] };
};
