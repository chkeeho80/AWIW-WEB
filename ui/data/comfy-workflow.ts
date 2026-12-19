// What the ComfyUI workspace asks the server about workflows: the check of a workflow against the environment, the
// LoRA file transfer into its models folder, and one picture's record (for "open from a picture"). Also the one value
// the ComfyUI pages share about a new workflow left half made: the "Continue workflow creation" strip.
import { appRequest } from '../../shared/app-request.js';
import type { LoraTransfer, WorkflowCheck } from './comfy-types.ts';
import { createLive } from './live.ts';

const environment = (id: string) => `/api/comfy/environments/${encodeURIComponent(id)}`;

export const validateWorkflow = (environmentId: string, workflow: unknown): Promise<WorkflowCheck> =>
  appRequest(`${environment(environmentId)}/validate-workflow`, { body: { workflow } });

/** `fileRevision` (from the first answer) makes the second call place the file the person saw. */
export const transferLora = (environmentId: string, request: { modelId: string; fileRevision?: string }): Promise<LoraTransfer> =>
  appRequest(`${environment(environmentId)}/lora-transfer`, { body: request });

/** One picture with its generation record (old src/comfy-workspace.js read it with its own fetch). */
export const readImage = (id: string): Promise<Record<string, unknown>> =>
  appRequest(`/api/gallery/images/${encodeURIComponent(id)}`);

/**
 * A new workflow the person left to prepare something (models in the model hub, an update, or ComfyUI in Launcher):
 * its picture's name, where they went ('models' | 'updates'; none = Launcher), the environment it belongs to and the
 * window's choices, kept whole (the window's own form; this module does not read it).
 * The workspace sets it, Launcher · Model hub · Updates show the strip, the workspace opens the window again from it.
 * Memory only, as the old workspace kept it (src/comfy.js metadataResume); null = nothing waits.
 */
export type WorkflowResume = { name: string; destination?: 'models' | 'updates'; environmentId: string | null; form: unknown };
export const workflowResume = createLive<WorkflowResume | null>({ initial: null, read: async current => current, delay: () => null });
