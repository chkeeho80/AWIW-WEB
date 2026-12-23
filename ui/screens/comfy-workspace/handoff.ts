// What other screens hand to the workspace (the old entrances openWorkflow · openLora · openMetadataWorkflow): a make
// screen's or an asset's workflow (the import strip), a LoRA from Assets › Models (the LoRA strip), a draft from a picture's
// record (the new workflow window). The app shell calls these through the ComfyUI shell's entry and then opens the
// workspace; the first workspace shown takes what waits. Rebuilt 2026-12-20 (round 6) from the old workspace's methods.
import { workflowResume } from '../../data/comfy-workflow.ts';
import type { LoraAsset } from './lora.ts';
import { ti, tt } from './text.ts';
import { workflowPayload, type WorkflowPayload } from './view.ts';
import { acceptDraft, freshForm, type Form } from './windows/templates-view.ts';

type Waiting = { workflow?: WorkflowPayload; lora?: LoraAsset; form?: Form };
let waiting: Waiting = {};
let opening = false;
type Toast = (text: string, options?: { kind?: 'success' | 'error' | 'info' }) => void;

/** The import strip says while a workflow is being applied in the canvas; a second one then waits for nothing and is
 *  refused with "already opening" (old src/comfy-workflow-import.js:95). */
export function markOpening(on: boolean) { opening = on; }
export const workflowOpening = () => opening;
/** A workflow to open in a new ComfyUI tab: the workspace leaf to show (with its environment when the sender names one),
 *  or '' when it is not a workflow or another one is still opening. */
export function handWorkflow(data: unknown, toast: Toast) {
  if (opening) { toast(ti('busy')); return ''; }
  const payload = workflowPayload(data, ti('untitled'));
  if (!payload) { toast(ti('invalid'), { kind: 'error' }); return ''; }
  waiting = { ...waiting, workflow: payload };
  const environmentId = (data as { environmentId?: unknown } | null)?.environmentId;
  return typeof environmentId === 'string' && environmentId ? `workspace?environmentId=${encodeURIComponent(environmentId)}` : 'workspace';
}
/** A LoRA to add to the open workflow. */
export function handLora(data: unknown) {
  const asset = data as LoraAsset | null;
  if (asset && typeof asset.modelId === 'string' && asset.modelId) waiting = { ...waiting, lora: { modelId: asset.modelId, name: asset.name, file: asset.file } };
  return 'workspace';
}
/** A draft from a picture's record: the new workflow window opens with it (a waiting "Continue workflow creation" is dropped). */
export function handDraft(data: unknown, toast: Toast) {
  const draft = acceptDraft(data);
  if (!draft) { toast(tt('invalidMetadata'), { kind: 'error' }); return ''; }
  workflowResume.set(null);
  waiting = { ...waiting, form: freshForm(draft) };
  return 'workspace';
}
/** What waits, taken once by the workspace that shows. */
export function takeHanded(): Waiting {
  const handed = waiting;
  waiting = {};
  return handed;
}
