// The jobs a canvas starts on the engines: which canvas they are of, how they are waited on and how they are stopped.
import { fail } from './app-error.mjs';
import { ID } from './canvas-layout.mjs';
import { jobListingFiles, jobMoved, jobOver, waitForJob } from './job-wait.mjs';

export const stopped = () => fail(499, 'Stopped.', 'canvas_stopped');
export const sourceId = value => { const id = value?.source?.id || value?.id; if (!ID.test(id || '')) throw fail(502, 'A wired card could not be handed to the engine.'); return id; };
// Every job a card starts is written on its canvas — the takes it passes over too — so the library knows whose they are.
export const mark = (job, id) => { job.promptId = id; (job.made ||= []).push(id); };
export const noted = (next, job) => { if (job.made?.length) next.made = [...new Set([...(next.made || []), ...job.made])].slice(-20000); };
export const binding = board => board.executionBinding ? { executionBinding: board.executionBinding } : {};
// The saved output is what a card holds, not the preview written beside it while it was being made.
export const fileIndex = (job, pattern) => { const files = job.files || [], saved = files.findIndex(file => file.type === 'output' && pattern.test(file.filename || '')); return saved >= 0 ? saved : files.findIndex(file => pattern.test(file.filename || '')); };

export function createCanvasJobs({ boards, update, pollMs, videoCancel }) {
  const sources = new Map();
  // A picture, video or sound is handed to an engine once per run of the app, then reused.
  const once = (key, make) => { if (!sources.has(key)) sources.set(key, make().catch(error => { sources.delete(key); throw error; })); return sources.get(key); };
  // Cancels one ComfyUI prompt AWIW started (videoCancel cancels any of them by its ID, never other work on the engine).
  const stopPrompt = (env, promptId) => promptId ? Promise.resolve(videoCancel?.(env, promptId)).catch(() => {}) : undefined;
  // Every card waits through the one shared wait (job-wait.mjs). `stop` cancels this card's own job: stopped, too long,
  // or a read that fails, the engine does not keep working on it. limitMs is how long the job may stand still (no change in
  // its state, queue place or the engine's progress), not its whole running time: a long job that keeps moving is not stopped.
  // (A finished job lists its files a moment after it says it is complete: it is read again until they are there, for a short while.)
  // (A job the engine lost when it stopped — "interrupted" — is over too: waiting on it ran the card to its 45-minute limit.)
  async function wait(read, job, signal, limitMs, stop, moved = jobMoved) {
    if (!jobOver(job) || jobListingFiles(job)) job = await waitForJob({ read, signal, intervalMs: pollMs, timeoutMs: limitMs, sleepFirst: true, progress: moved,
      done: jobOver, settling: jobListingFiles, settleReads: 30, cancel: stop, stopped });
    const reason = typeof job.error === 'string' ? job.error : typeof job.error?.message === 'string' ? job.error.message : '';
    if (job.status !== 'complete') throw fail(409, reason || (job.status === 'canceled' ? 'Stopped.' : 'The engine could not make this.'), job.status === 'canceled' ? 'canvas_stopped' : undefined);
    return job;
  }
  // (Every picture made on the side for a canvas is written on the canvas it was made for, like a card's takes: the library keeps
  // them out of its general list, and they are cleared with the canvas.)
  const madeOn = (boardId, promptId) => boardId && boards.has(boardId) && ID.test(promptId || '') ? update(boardId, next => { next.made = [...new Set([...(next.made || []), promptId])].slice(-20000); }).catch(() => {}) : null;
  /** What a card being made is at before its model begins, told on it: its words are put into English, or room is made for the video model. */
  const doing = (id, nodeId, what) => update(id, next => { const row = next.results[nodeId]; if (row?.status !== 'running' || (row.doing || '') === what) return; if (what) row.doing = what; else delete row.doing; });
  return { once, stopPrompt, wait, madeOn, doing };
}
