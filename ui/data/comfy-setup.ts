// Connecting ComfyUI to AWIW: the PC check, registering an installed ComfyUI, and the built-in installation.
// An installation job is read in one place (managedJobOf), by the setup screen and by the ComfyUI shell alike
// (before 2026-12-19 each polled it on its own, 1.5 s and 3 s, and both reacted to its completion).
import { appRequest } from '../../shared/app-request.js';
import { createLive, failureOf, isAbort, keyed, type Failure } from './live.ts';
import type { EnvironmentRow, Inspection, ManagedForm, ManagedInfo, ManagedJob, ManagedReview, SystemInfo } from './comfy-types.ts';

const setup = (path: string) => `/api/comfy/setup/${path}`;

export const readSystem = (path: string): Promise<SystemInfo> => appRequest(setup('system'), { body: path ? { path } : {} });

export const inspectFolder = (path: string, python: string): Promise<Inspection> =>
  appRequest(setup('inspect'), { body: python ? { path, python } : { path } });

type Registration = {
  id?: string; name: string; root: string; python: string; url: string;
  setup: { installationType: string; version?: string; paths: Inspection['paths'] };
};
/** The server inspects the folder again before saving; the same folder twice is refused (409). */
export const registerEnvironment = (registration: Registration): Promise<EnvironmentRow> =>
  appRequest(setup('register'), { body: registration });

export type ManagedInfoValue = { info: ManagedInfo | null; error: Failure | null };
/** What the built-in installation can do here and its recent jobs. Read on first watch and on "refresh status". */
export const managedInfo = createLive<ManagedInfoValue>({
  initial: { info: null, error: null },
  async read(current, signal) {
    try { return { info: await appRequest(setup('managed'), { signal }), error: null }; }
    catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
  delay: () => null,
});

export const reviewManaged = (request: ManagedForm | { resumeJobId: string }): Promise<ManagedReview> =>
  appRequest(setup('managed/review'), { body: request });

export type ManagedJobValue = { job: ManagedJob | null; error: Failure | null };
export const jobRunning = (job: ManagedJob | null) => ['queued', 'running'].includes(job?.status ?? '');
export const acceleratorRunning = (job: ManagedJob | null) => ['queued', 'running'].includes(job?.accelerators?.status ?? '');

/** One installation job, read every 1.5 s while it (or its SageAttention step) runs; 5 s after a failed read. */
export const managedJobOf = keyed(jobId => createLive<ManagedJobValue>({
  initial: { job: null, error: null },
  async read(current, signal) {
    try { return { job: await appRequest(setup(`managed/jobs/${encodeURIComponent(jobId)}`), { signal }), error: null }; }
    catch (error) { if (isAbort(error)) throw error; return { ...current, error: failureOf(error) }; }
  },
  delay: ({ job, error }) => error ? 5000 : jobRunning(job) || acceleratorRunning(job) ? 1500 : null,
}));

// Starting, preparing and cancelling answer with the job; it is stored so its watchers follow at once.
function accept(job: ManagedJob) {
  managedJobOf(job.id).set({ job, error: null });
  return job;
}
export const startManaged = async (reviewId: string) => accept(await appRequest(setup('managed/start'), { body: { reviewId } }));
export const prepareDefault = async (retryAccelerators = false) =>
  accept(await appRequest(setup('managed/prepare-default'), { body: retryAccelerators ? { retryAccelerators } : {} }));
export const cancelManaged = async (jobId: string) =>
  accept(await appRequest(setup(`managed/jobs/${encodeURIComponent(jobId)}/cancel`), { body: {} }));
