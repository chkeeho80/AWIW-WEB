import * as z from 'zod/v4';
import { createHttpTool, readonlyHints } from './tool-support.mjs';

// Storage cleanup (Settings › Storage): the same owner as the manual panel. Previews over their cap, logs past 90 days
// and cleanup-trash batches past 30 days go by themselves; ownerless working copies move only when asked.
const base = '/api/storage-cleanup', batchId = z.string().regex(/^cleanup_[0-9a-f-]{36}$/);
const effect = (action, confirmation, summary) => ({ domain: 'settings', action, confirmation, summary });
const change = (destructive, idempotent = false) => ({ readOnlyHint: false, destructiveHint: destructive, idempotentHint: idempotent, openWorldHint: false });

export function createAppStorageTools(http) {
  return [
    createHttpTool(http, { name: 'app_storage_cleanup_read', title: 'Read storage use and cleanup',
      description: 'Read how much space each kind of AWIW leftover takes (preview caches with their cap, working-copy stores, logs, and held: what Edit › Video works and unfinished downloads still need, which is not cleaned up here), the last automatic cleanup, the latest ownerless-copy search (found), the cleanup trash batches and any running step (task) or failure. Read again while task is set.',
      inputSchema: z.strictObject({}), request: () => ({ path: base }), annotations: readonlyHints, appEffect: effect('storage-read', 'none', 'Read storage use') }),
    createHttpTool(http, { name: 'app_storage_cleanup_find', title: 'Find ownerless working copies',
      description: 'Look for working copies (edit pictures, video start pictures and clips, finishing inputs, inputs sent to ComfyUI) that no work, project, canvas, job record, deleted-work archive or library item names and that are older than 7 days. Writes nothing. Takes up to a minute: read app_storage_cleanup_read until task is empty, then found lists counts and bytes per store and the findId.',
      inputSchema: z.strictObject({}), request: () => ({ method: 'POST', path: base + '/find', body: {} }), annotations: readonlyHints, appEffect: effect('storage-find', 'none', 'Find ownerless copies') }),
    createHttpTool(http, { name: 'app_storage_cleanup_move', title: 'Move ownerless copies to the cleanup trash',
      description: 'Move the copies of the latest search (its findId) into the cleanup trash inside the AWIW data folder. Right before moving it looks again and moves only what is still ownerless. Nothing is deleted: a batch can be put back with app_storage_cleanup_restore and is deleted for good after 30 days.',
      inputSchema: z.strictObject({ findId: z.string().regex(/^find_[0-9a-f-]{36}$/) }), request: input => ({ method: 'POST', path: base + '/move', body: input }), annotations: change(false), appEffect: effect('storage-move', 'none', 'Move ownerless copies to the cleanup trash') }),
    createHttpTool(http, { name: 'app_storage_cleanup_restore', title: 'Put a cleanup-trash batch back',
      description: 'Move every copy of one cleanup-trash batch back where it was, with the store records taken out with it. A copy whose place is taken again stays in the trash and is reported.',
      inputSchema: z.strictObject({ batchId }), request: input => ({ method: 'POST', path: base + '/restore', body: input }), annotations: change(false, true), appEffect: effect('storage-restore', 'none', 'Put copies back from the cleanup trash') }),
    createHttpTool(http, { name: 'app_storage_cleanup_empty', title: 'Delete the cleanup trash for good',
      description: 'Delete one cleanup-trash batch (batchId) or all of them (all: true) for good. This cannot be undone.',
      inputSchema: z.strictObject({ batchId: batchId.optional(), all: z.literal(true).optional() }).refine(value => Boolean(value.batchId) !== Boolean(value.all), 'Give one batchId or all: true.'),
      request: input => ({ method: 'POST', path: base + '/empty', body: { ...input, confirm: true } }), annotations: change(true, true), appEffect: effect('storage-empty', 'required', 'Delete the cleanup trash for good') }),
  ];
}
