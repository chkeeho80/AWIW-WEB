// The AWIW node pack inside one environment's ComfyUI (custom_nodes/awiw-comfy-nodes). Read once per environment and
// shared by the workspace and the custom nodes screen (before 2026-12-19 each read it on its own); install and update
// answers are the new state and are stored at once.
import { appRequest } from '../../shared/app-request.js';
import { createLive, keyed, readFrom, type Reading, unread } from './live.ts';
import type { NodePackState } from './comfy-types.ts';

const route = (environmentId: string) => `/api/comfy/environments/${encodeURIComponent(environmentId)}/node-pack`;

export const nodePackOf = keyed(environmentId => createLive<Reading<NodePackState>>({
  initial: unread(), read: readFrom(route(environmentId)), delay: () => null,
}));

async function accept(environmentId: string, reply: Promise<NodePackState>) {
  const state = await reply;
  nodePackOf(environmentId).set({ data: state, error: null });
  return state;
}
export const installNodePack = (environmentId: string) => accept(environmentId, appRequest(`${route(environmentId)}/install`, { body: {} }));
/** What an update would change; `updateNodePack` takes the review's id. */
export const previewNodePackUpdate = (environmentId: string): Promise<NodePackState & { reviewId?: string }> =>
  appRequest(`${route(environmentId)}/update/preview`, { body: {} });
export const updateNodePack = (environmentId: string, reviewId: string) =>
  accept(environmentId, appRequest(`${route(environmentId)}/update`, { body: { reviewId } }));
