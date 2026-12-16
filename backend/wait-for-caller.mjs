import { fail } from './app-error.mjs';

// The caller (an HTTP request or an AI tool call) may stop waiting while the work it started goes on: the work's own
// result is still delivered to whoever else waits for it. Without a signal the work's promise is returned as it is;
// on abort the wait ends with a 499 and the message saying what kept going.
export function waitForCaller(work, signal, message) {
  if (!signal) return work;
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (settle, value) => { if (settled) return; settled = true; signal.removeEventListener('abort', abort); settle(value); };
    const abort = () => finish(reject, fail(499, message));
    signal.addEventListener('abort', abort, { once: true });
    work.then(value => finish(resolve, value), error => finish(reject, error));
    if (signal.aborted) abort();
  });
}
