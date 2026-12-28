// The Registry, new versions and a node's own files, asked by the custom nodes screen for one environment.
import { appRequest } from '../../shared/app-request.js';
import type { RegistryNode, SourceReceipt } from './comfy-types.ts';

const route = (environmentId: string, path: string) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/${path}`;
type Body = Record<string, unknown>;
const post = <T = Body>(environmentId: string, path: string, body: Body, signal?: AbortSignal): Promise<T> => appRequest(route(environmentId, path), { body, signal });

export const checkUpdates = (environmentId: string) => post(environmentId, 'update-check', {});
export const purgeNode = (environmentId: string, jobId: string) => post(environmentId, 'recovery-backups/purge-node', { jobId });
// The reads below end with the screen (signal): an answer after it left is not wanted.
export const searchRegistry = (environmentId: string, query: string, signal?: AbortSignal) =>
  post<RegistryNode[] | { nodes?: RegistryNode[]; items?: RegistryNode[] }>(environmentId, 'registry', { query }, signal);
export const nodeChanges = (environmentId: string, nodeId: string, signal?: AbortSignal): Promise<SourceReceipt> =>
  appRequest(route(environmentId, `nodes/${encodeURIComponent(nodeId)}/changes`), { signal });
