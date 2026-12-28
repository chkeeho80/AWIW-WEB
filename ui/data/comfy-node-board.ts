// The custom nodes of one ComfyUI (…/node-board): read when the screen opens and again when a change here has ended; the
// change itself is followed every second (…/node-board/care), which reads no folder.
import { appRequest } from '../../shared/app-request.js';
import { createLive, keyed, readFrom, type Reading, unread } from './live.ts';
import type { NodeBoard, NodeCare, NodeVersions, WorkflowLook } from './comfy-types.ts';

const route = (environmentId: string, path = '') => `/api/comfy/environments/${encodeURIComponent(environmentId)}/node-board${path}`;
export const nodeBoardOf = keyed(environmentId => createLive<Reading<NodeBoard>>({ initial: unread(), read: readFrom(route(environmentId)), delay: () => null }));
export const nodeCareOf = keyed(environmentId => createLive<Reading<{ care: NodeCare | null }>>({
  initial: unread(), read: readFrom(route(environmentId, '/care')), delay: ({ data }) => data?.care && !data.care.finishedAt ? 1000 : null,
}));

async function follow(environmentId: string, path: string, body: object) {
  const care: NodeCare | null = await appRequest(route(environmentId, path), { body });
  nodeCareOf(environmentId).set({ data: { care }, error: null }); nodeCareOf(environmentId).nudge();
}
export const changeNodes = (environmentId: string, action: string, items: object[]) => follow(environmentId, '/change', { action, items });
export const searchCause = (environmentId: string, flow?: string) => follow(environmentId, '/search', { flow });
export const stopSearch = (environmentId: string) => follow(environmentId, '/search-stop', {});
export const closeCare = (environmentId: string) => follow(environmentId, '/close', {});
export const packVersions = (environmentId: string, name: string, signal: AbortSignal): Promise<NodeVersions> => appRequest(`${route(environmentId, '/versions')}?name=${encodeURIComponent(name)}`, { signal });
/** What the makers wrote, in Korean, by their own text; one that could not be put is left out. */
export const inKorean = (environmentId: string, texts: string[], signal: AbortSignal): Promise<{ words: Record<string, string> }> => appRequest(route(environmentId, '/words'), { body: { texts }, signal });
export const lookAtWorkflow = (environmentId: string, workflow: object, signal: AbortSignal): Promise<WorkflowLook> => appRequest(route(environmentId, '/look'), { body: { workflow }, signal });
