import { performance } from 'node:perf_hooks';
import { setTimeout as pause } from 'node:timers/promises';

const active = new Set(['queued', 'running', 'canceling']);
export const DIRECTOR_OPERATION_WAIT_MS = 20_000;
/** @param {string | undefined} status */
export const directorOperationWaitMs = status => typeof status === 'string' && active.has(status) ? DIRECTOR_OPERATION_WAIT_MS : 0;
// An unknown result must return immediately, but must not invite a tight
// follow-up poll. Waiting within this response and delaying the next read differ.
/** @param {string | undefined} status @param {number} [pollMs] */
export const directorOperationPollAfterMs = (status, pollMs = 1500) => status === 'unknown'
  ? Math.max(1500, Number.isFinite(pollMs) ? pollMs : 1500) : directorOperationWaitMs(status);

// One bounded read of an existing owner operation. This neither dispatches work
// nor schedules a future host turn; losing this read never cancels its job.
/**
 * @template {{operation: {id: string, status: string}}} T
 * @param {{read: () => T, waitMs?: number, closing?: () => boolean, signal?: AbortSignal}} options
 */
export async function waitForDirectorOperation({ read, waitMs = 0, closing = () => false, signal }) {
  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > DIRECTOR_OPERATION_WAIT_MS)
    throw Object.assign(Error('Use waitMs between 0 and 20000 for the original operation.'), { statusCode: 400, code: 'director_external_invalid' });
  signal?.throwIfAborted();
  const started = performance.now();
  let result = read();
  const originalId = result.operation?.id;
  if (!originalId) throw Object.assign(Error('Read an exact retained operation.'), { statusCode: 409, code: 'director_external_operation_invalid' });
  while (!closing() && active.has(result.operation.status) && performance.now() - started < waitMs) {
    await pause(Math.min(500, Math.max(1, waitMs - (performance.now() - started))), undefined, { signal });
    signal?.throwIfAborted();
    if (closing()) break;
    result = read();
    if (result.operation?.id !== originalId) throw Object.assign(Error('The read must retain its original operation.'), { statusCode: 409, code: 'director_external_operation_invalid' });
  }
  signal?.throwIfAborted();
  return { ...result, readWait: { requestedMs: waitMs, elapsedMs: Math.max(0, performance.now() - started),
    endedBy: closing() ? 'owner-closing' : result.operation.status === 'unknown' ? 'unknown-outcome'
      : active.has(result.operation.status) ? 'bounded-timeout' : 'current-operation-terminal',
    executionStartedByRead: false, callerWaitCancellationCancelsJob: false,
    hostAutomaticallyReinvoked: false } };
}
