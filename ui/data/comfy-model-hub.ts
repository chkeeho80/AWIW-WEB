// The model hub of one environment: the bundles and their files, the download jobs, and the voice aligner set-up.
// Download jobs are read every 2 s while the hub is shown (old src/comfy-model-hub.js pollJobs), skipped while hidden;
// actions that start or change a job store its answer at once. A failed reply may name the official page of the file
// (sourceUrl), which the hub links beside the error.
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, readFrom, type Failure, type Reading, unread } from './live.ts';
import type { HubBundle, HubInventory, HubJob, HubReview, ModelHubJobs, ModelHubReply, VoiceSetup } from './comfy-types.ts';

const hub = (path: string) => `/api/comfy/model-hub${path}`;
type Body = Record<string, unknown>;
/** The official page a failed reply points to, if any. */
const sourceOf = (reply: { error?: { sourceUrl?: unknown }; sourceUrl?: unknown } | null) => ({ sourceUrl: reply?.error?.sourceUrl ?? reply?.sourceUrl });
const ask = <T>(path: string, body: Body): Promise<T> => appRequest(hub(path), { body, extra: sourceOf });

type HubFailure = Failure & { sourceUrl?: string };
export const hubFailureOf = (error: unknown): HubFailure => {
  const sourceUrl = (error as { sourceUrl?: unknown } | null)?.sourceUrl;
  return { ...failureOf(error), ...(typeof sourceUrl === 'string' ? { sourceUrl } : {}) };
};
export type HubValue = { data: ModelHubReply | null; error: HubFailure | null };

/** Read on first watch; "refresh", a checked folder and a finished job nudge it. Refused before it was ever read, it asks again by itself. */
export const modelHubOf = keyed(environmentId => createLive<HubValue>({
  initial: { data: null, error: null },
  async read(current, signal) {
    try {
      const data: ModelHubReply = await appRequest(hub(`?environmentId=${encodeURIComponent(environmentId)}`), { signal, extra: sourceOf });
      return { data, error: null };
    } catch (error) {
      if (isAbort(error)) throw error;
      return { ...current, error: hubFailureOf(error) };
    }
  },
  delay: ({ data, error }) => error && !data ? 5000 : null,
}));

export const modelHubJobs = createLive<Reading<ModelHubJobs>>({
  initial: unread(), read: readFrom(hub('/jobs')), delay: () => 2000, pauseWhenHidden: true,
});
function acceptJob(reply: { job?: HubJob }) {
  const job = reply.job, current = modelHubJobs.get().data?.jobs ?? [];
  if (job) modelHubJobs.set({ data: { ...modelHubJobs.get().data, jobs: [job, ...current.filter(item => item.id !== job.id)] }, error: null });
  return reply;
}

/** Compares the chosen files with what is on disk (optionally in one more folder); the answer replaces that bundle. */
export async function checkInventory(environmentId: string, request: Body) {
  const reply = await ask<{ bundle?: HubBundle; inventory?: HubInventory }>('/inventory/check', { environmentId, ...request });
  const live = modelHubOf(environmentId), value = live.get(), bundle = reply.bundle;
  if (value.data && bundle) live.set({ error: null, data: { ...value.data, bundles: value.data.bundles.map(item => item.id === bundle.id ? bundle : item), inventory: reply.inventory ?? value.data.inventory } });
  return reply;
}
export const reviewDownloads = (request: Body) => ask<HubReview>('/review', request);
export const startDownloads = async (reviewId: string) => acceptJob(await ask<{ job?: HubJob }>('/downloads', { reviewId }));
export const cancelJob = async (jobId: string) => acceptJob(await ask<{ job?: HubJob }>(`/jobs/${encodeURIComponent(jobId)}/cancel`, {}));
export const retryJob = async (jobId: string) => acceptJob(await ask<{ job?: HubJob }>(`/jobs/${encodeURIComponent(jobId)}/retry`, {}));

/** The voice aligner's set-up (the hub's voice bundle): read every 2 s while it runs. */
export const voiceSetup = createLive<Reading<VoiceSetup>>({
  initial: unread(), read: readFrom('/api/voice/setup'),
  delay: ({ data }) => data?.setup?.status === 'running' ? 2000 : null,
});
/** One read of the set-up now (before asking for a new one, a running set-up of another kind is not replaced). */
export async function readVoiceSetup() {
  const reply: VoiceSetup = await appRequest('/api/voice/setup');
  voiceSetup.set({ data: reply, error: null });
  return reply;
}
export async function prepareAligner(modelId: string) {
  const reply: VoiceSetup = await appRequest('/api/voice/setup', { body: { kind: 'aligner', modelId } });
  voiceSetup.set({ data: reply, error: null });
  return reply;
}
