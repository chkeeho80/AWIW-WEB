import { performance } from 'node:perf_hooks';

/** @param {number} milliseconds @returns {Promise<void>} */
const pause = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds));
const active = new Set(['queued', 'running', 'canceling']);

// One bounded read of an existing owner operation. This neither dispatches work
// nor schedules a future host turn; losing this read never cancels its job.
/**
 * @template {{operation: {id: string, status: string}}} T
 * @param {{read: () => T, waitMs?: number, closing?: () => boolean}} options
 */
export async function waitForDirectorOperation({ read, waitMs = 0, closing = () => false }) {
  if (!Number.isSafeInteger(waitMs) || waitMs < 0 || waitMs > 20000)
    throw Object.assign(Error('Use waitMs between 0 and 20000 for the original operation.'), { statusCode: 400, code: 'director_external_invalid' });
  const started = performance.now();
  let result = read();
  const originalId = result.operation?.id;
  if (!originalId) throw Object.assign(Error('Read an exact retained operation.'), { statusCode: 409, code: 'director_external_operation_invalid' });
  while (!closing() && active.has(result.operation.status) && performance.now() - started < waitMs) {
    await pause(Math.min(500, Math.max(1, waitMs - (performance.now() - started))));
    if (closing()) break;
    result = read();
    if (result.operation?.id !== originalId) throw Object.assign(Error('The read must retain its original operation.'), { statusCode: 409, code: 'director_external_operation_invalid' });
  }
  return { ...result, readWait: { requestedMs: waitMs, elapsedMs: Math.max(0, performance.now() - started),
    endedBy: closing() ? 'owner-closing' : result.operation.status === 'unknown' ? 'unknown-outcome'
      : active.has(result.operation.status) ? 'bounded-timeout' : 'current-operation-terminal',
    executionStartedByRead: false, callerWaitCancellationCancelsJob: false,
    hostAutomaticallyReinvoked: false } };
}
