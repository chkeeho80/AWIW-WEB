// One rule for waiting until a job that AWIW started is over (a ComfyUI prompt, a composer job, a voice run…).
// Every service that waits for its own work uses this, so they all behave the same way:
// - it reads the job, and between reads it pauses (stopping at once when the caller stops);
// - a finished job that still lists no files can be read again a few more times (settleReads);
// - on every way out that is not "finished" (stopped, too long, lost contact, a read that fails)
//   it cancels that one job (cancel), never anything else on the engine;
// - a failing read either ends the wait at once (readErrorsMs: 0) or, when it is lost contact (lostContact), is
//   tolerated for a while, but never forever;
// - with progress (job => a value that changes while the engine works on it), timeoutMs is the time the job may go without
//   moving, not its whole running time: a long job that keeps moving is never stopped, one that stands still is.
import { setTimeout as pause } from 'node:timers/promises';
import { fail as problem } from './app-error.mjs';
import { plainEngineError } from './comfy-engine-state.mjs';
export const jobStopped = (code) => problem(499, 'Stopped.', code);
export const jobTooLong = () => problem(504, 'This took too long and was stopped.');
export const jobLost = () => problem(503, 'AWIW lost contact with the engine while waiting for this job, so it was stopped.', 'job_wait_lost');
// How long contact may be lost before a tolerant wait gives up.
export const LOST_CONTACT_MS = 120000;

export async function waitForJob({
  read, done, settling = () => false, settleReads = 0,
  signal, intervalMs, timeoutMs = Infinity, sleepFirst = false, readErrorsMs = 0, lostContact = () => true, progress,
  sleep = (ms, signal) => pause(ms, undefined, signal ? { signal } : undefined), now = Date.now,
  cancel, stopped = () => jobStopped(), timedOut = jobTooLong, lost = jobLost,
}) {
  if (typeof read !== 'function' || typeof done !== 'function' || !(intervalMs > 0)) throw new TypeError('waitForJob needs read, done and intervalMs.');
  let started = now(), failingSince = 0, settled = 0, seen;
  const giveUp = async error => { try { await cancel?.(); } catch {} throw error; };
  const rest = async () => {
    try { await sleep(intervalMs, signal); }
    catch (error) { if (signal?.aborted) await giveUp(stopped()); throw error; }
  };
  if (sleepFirst) await rest();
  for (;;) {
    if (signal?.aborted) await giveUp(stopped());
    let job, fresh = false;
    try { job = await read(); fresh = true; failingSince = 0; }
    catch (error) {
      if (signal?.aborted) await giveUp(stopped());
      if (!readErrorsMs || !lostContact(error)) await giveUp(error);
      failingSince ||= now();
      if (now() - failingSince > readErrorsMs) await giveUp(lost(error));
    }
    if (fresh && done(job) && !(settling(job) && settled++ < settleReads)) return job;
    if (fresh && progress) { const moved = JSON.stringify(progress(job) ?? null); if (moved !== seen) { seen = moved; started = now(); } }
    if (now() - started > timeoutMs) await giveUp(timedOut());
    await rest();
  }
}

// ComfyUI's own record of one prompt: finished when it says completed or error.
export const comfyHistoryDone = record => Boolean(record?.status?.completed || record?.status?.status_str === 'error');
export const comfyHistoryError = record => record?.status?.status_str === 'error'
  ? plainEngineError(String(record.status.messages?.find(row => row[0] === 'execution_error')?.[1]?.exception_message || ''))
  : null;
// AWIW's job records: over once they reach one of these; a complete job may still be listing its files.
export const JOB_OVER = Object.freeze(['complete', 'failed', 'canceled', 'interrupted']);
export const jobOver = job => JOB_OVER.includes(job?.status);
// What shows an AWIW job record is moving: its state, its place in the engine queue, and the engine's own progress
// (nodes done, the step of the running node; a voice run's phase and fraction). For waitForJob's progress option.
export const jobMoved = job => [job?.status, job?.queuePosition, job?.phase, job?.message, job?.progress];
// A finished result is read again for a while when only the contact was lost: what it took to make is not thrown away for one
// lost answer. ComfyUI saying no (a file that is gone) ends it at once.
export const contactLost = error => error?.statusCode === 502 && !(error.upstreamStatus < 500);
export async function readFinished(read, { signal, forMs = 20000, sleep = (ms, signal) => pause(ms, undefined, signal ? { signal } : undefined) } = {}) {
  const until = Date.now() + forMs;
  for (;;) {
    try { return await read(); }
    catch (error) { if (signal?.aborted || !contactLost(error) || Date.now() >= until) throw error; }
    await sleep(1000, signal);
  }
}
// A voice run moves while it waits in the voice queue too: the queue runs one at a time and every run in it has its own time
// limit (voice-runtime.mjs), so waiting there always ends; only a run that has started and then stands still is stopped.
export const voiceRunMoved = (job, now = Date.now) => job?.status === 'queued' ? ['queued', now()] : jobMoved(job);
export const jobListingFiles = job => job?.status === 'complete' && job.outputsFinalized === false;
// Waiting on ComfyUI's own record of one prompt (for services that read it directly rather than through a job record).
// Stopped (the caller's own abort reason is passed on) or too long, that prompt and only it is cancelled. A prompt that
// ComfyUI no longer has (started again meanwhile, or taken out of its queue) never comes into its record: every few reads the
// queue is asked too, and in neither twice, the wait ends.
export const JOB_GONE = 'ComfyUI no longer has this job: it left the queue without finishing.';
export function waitForComfyPrompt({ request, item, promptId, signal, cancel, lostContact = () => true, inLine, ...options }) {
  let empty = 0, missing = 0;
  const record = async () => (await request(item, 'history/' + encodeURIComponent(promptId), { signal }))?.[promptId];
  return waitForJob({
    stopped: () => signal.reason, ...options, signal, lostContact: error => error?.code !== 'comfy_job_gone' && lostContact(error),
    read: async () => {
      const found = await record(); if (found || ++empty % 4) return found;
      const queue = await request(item, 'queue', { signal }), rows = [queue?.queue_running, queue?.queue_pending];
      if (rows.every(Array.isArray)) inLine?.(rows[1].some(row => row?.[1] === promptId));
      if (!rows.every(Array.isArray) || rows.flat().some(row => row?.[1] === promptId)) { missing = 0; return; }
      const late = await record(); if (!late && ++missing > 1) throw problem(502, JOB_GONE, 'comfy_job_gone');
      return late;
    },
    done: comfyHistoryDone, cancel: cancel && (() => cancel(item, promptId)),
  });
}

/** For a request from a screen: nothing is handed to the engine once nobody waits for the answer any more. */
export const whileAwaited = signal => ({ assertExecutionAdmission: async () => signal?.throwIfAborted() });
