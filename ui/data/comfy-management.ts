// Updating and managing one environment's ComfyUI and custom nodes. The updates and custom-nodes screens read the same
// values: the management snapshot (nudged when a job finishes), the jobs (every 3 s while shown, as the old screen did,
// skipped while hidden) and, on the updates screen, the recovery backups (every 2.5 s while they are measured or removed).
import { appRequest } from '../../shared/app-request.js';
import { createLive, keyed, readFrom, type Reading, unread } from './live.ts';
import type { ManagementJob, ManagementJobs, ManagementPlan, ManagementReply, RecoveryBackups, RegistryNode, RegistryPackage, RegistryVersionDetail, SourceReceipt } from './comfy-types.ts';

const route = (environmentId: string, path: string) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/${path}`;
type Body = Record<string, unknown>;

export const managementOf = keyed(environmentId => createLive<Reading<ManagementReply>>({
  initial: unread(), read: readFrom(route(environmentId, 'management?includeCompletedOutput=0')), delay: () => null,
}));

export const managementJobsOf = keyed(environmentId => createLive<Reading<ManagementJobs>>({
  initial: unread(), read: readFrom(route(environmentId, 'jobs?includeCompletedOutput=0')), delay: () => 3000, pauseWhenHidden: true,
}));

export const recoveryBackupsOf = keyed(environmentId => createLive<Reading<RecoveryBackups>>({
  initial: unread(), read: readFrom(route(environmentId, 'recovery-backups')),
  delay: ({ data }) => data?.measuring || data?.removing ? 2500 : null,
}));

const post = <T = Body>(environmentId: string, path: string, body: Body, signal?: AbortSignal): Promise<T> => appRequest(route(environmentId, path), { body, signal });

export async function checkUpdates(environmentId: string) {
  const reply = await post(environmentId, 'update-check', {});
  managementOf(environmentId).nudge();
  return reply;
}
export const review = (environmentId: string, request: Body) => post<ManagementPlan>(environmentId, 'review', request);
/** Starts the reviewed plan; the answer is the new job, so the jobs are read again at once. */
export async function apply(environmentId: string, planId: string, stopRuntime = false) {
  const reply = await post<ManagementJob>(environmentId, 'apply', { planId, ...(stopRuntime ? { stopRuntime: true } : {}) });
  managementJobsOf(environmentId).nudge();
  return reply;
}
export async function cancelJob(environmentId: string, jobId: string) {
  const reply = await post(environmentId, 'cancel-job', { jobId });
  managementJobsOf(environmentId).nudge();
  return reply;
}
// The reads below end with the screen (signal): an answer after it left is not wanted.
export const searchRegistry = (environmentId: string, query: string, signal?: AbortSignal) =>
  post<RegistryNode[] | { nodes?: RegistryNode[]; items?: RegistryNode[] }>(environmentId, 'registry', { query }, signal);
export const registryPackage = (environmentId: string, nodeId: string, signal?: AbortSignal): Promise<RegistryPackage> =>
  appRequest(route(environmentId, `registry/${encodeURIComponent(nodeId)}/versions`), { signal });
export const registryVersion = (environmentId: string, nodeId: string, version: string, signal?: AbortSignal): Promise<RegistryVersionDetail> =>
  appRequest(route(environmentId, `registry/${encodeURIComponent(nodeId)}/versions/${encodeURIComponent(version)}`), { signal });
export const nodeChanges = (environmentId: string, nodeId: string, signal?: AbortSignal): Promise<SourceReceipt> =>
  appRequest(route(environmentId, `nodes/${encodeURIComponent(nodeId)}/changes`), { signal });
export async function pruneBackups(environmentId: string, ids: string[]) {
  const reply = await post(environmentId, 'recovery-backups/prune', { ids });
  recoveryBackupsOf(environmentId).nudge();
  return reply;
}
export async function purgeNode(environmentId: string, jobId: string) {
  const reply = await post(environmentId, 'recovery-backups/purge-node', { jobId });
  recoveryBackupsOf(environmentId).nudge();
  managementOf(environmentId).nudge();
  return reply;
}
