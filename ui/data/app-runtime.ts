// This AWIW's own server: its state, restart and stop. Read when "This AWIW" opens and on "refresh"; after a restart or
// stop the state is polled until it is confirmed (the restart API contract: a new instanceId means the new server runs).
import { appRequest } from '../../shared/app-request.js';
import type { AppRuntime } from './settings-types.ts';

const REQUEST_TIMEOUT = 5000;

export const readAppRuntime = (signal?: AbortSignal): Promise<AppRuntime> =>
  appRequest('/api/app/runtime', { cache: 'no-store', signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT)]) : AbortSignal.timeout(REQUEST_TIMEOUT) });

type RuntimeOutcome =
  | { kind: 'restarted'; runtime: AppRuntime }
  | { kind: 'stopped' }
  | { kind: 'other-server'; runtime: AppRuntime } // a stop found a different server answering
  | { kind: 'failed'; runtime: AppRuntime }       // the same server answers with its last error
  | { kind: 'timeout' };

type Wait = { pollMs?: number; timeoutMs?: number; signal?: AbortSignal; sleep?: (ms: number) => Promise<void>;
  /** The server took the request; from here on the page waits for the outcome. */
  onAccepted?: () => void };
const pause = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

/** Asks for a restart or stop, then reads the state every second (30 s at most) until the outcome is known. */
export async function controlApp(action: 'restart' | 'stop', from: AppRuntime, { pollMs = 1000, timeoutMs = 30000, signal, sleep = pause, onAccepted }: Wait = {}): Promise<RuntimeOutcome> {
  await appRequest(`/api/app/runtime/${action}`, { body: {}, cache: 'no-store', signal });
  onAccepted?.();
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    signal?.throwIfAborted();
    let next: AppRuntime;
    try { next = await readAppRuntime(signal); }
    catch (error) {
      if ((error as { name?: string }).name === 'AbortError' && signal?.aborted) throw error;
      const { status, name } = error as { status?: number; name?: string };
      if (action === 'stop' && !status && name !== 'TimeoutError') return { kind: 'stopped' }; // nothing answers: it stopped
      continue; // restarting: the old server is gone and the new one not up yet
    }
    if (next.instanceId === from.instanceId && next.state === 'running' && next.lastError) return { kind: 'failed', runtime: next };
    if (action === 'restart' && next.instanceId !== from.instanceId && next.state === 'running') return { kind: 'restarted', runtime: next };
    if (action === 'stop' && next.instanceId !== from.instanceId) return { kind: 'other-server', runtime: next };
  }
  return { kind: 'timeout' };
}
