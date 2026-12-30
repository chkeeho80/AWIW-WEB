// Storage: what the data folder holds and its cleanup. Read when the page opens; read again every 1.5 s while a
// cleanup task runs (finding takes about a minute), otherwise only after an action.
import { appRequest } from '../../shared/app-request.js';
import { createLive, readFrom, unread, type Reading } from './live.ts';
import type { StorageCleanup } from './settings-types.ts';

export const storageCleanup = createLive<Reading<StorageCleanup>>({
  initial: unread(), read: readFrom('/api/storage-cleanup'), delay: ({ data }) => data?.task ? 1500 : null, pauseWhenHidden: true,
});

/** What a step answers: its result when it finished within 1.5 s, otherwise only that it runs (the state is read again either way). */
export type StepResult = { running?: string; moved?: number; movedBytes?: number; restored?: number; failedCount?: number; deleted?: number; deletedBytes?: number };
async function step(path: string, body: object): Promise<StepResult> {
  try { return await appRequest(`/api/storage-cleanup/${path}`, { body }); }
  finally { storageCleanup.nudge(); }
}
export const findOwnerless = () => step('find', {});
/** The server looks again and moves only what is still ownerless into the cleanup trash (kept 30 days). */
export const moveOwnerless = (findId: string) => step('move', { findId });
export const restoreBatch = (batchId: string) => step('restore', { batchId });
/** Deletes for good — only after the person said yes to the question naming what goes. */
export const emptyTrash = (which: { batchId: string } | { all: true }) => step('empty', { ...which, confirm: true });
