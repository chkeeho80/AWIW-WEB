// Starts a stuck ComfyUI again (comfy-engine-state.mjs isEngineStuck): once for everyone who asks about the same
// environment meanwhile, only one that AWIW itself started, and only when its queue is empty — work already waiting there is let
// finish first, up to ten minutes.
import { setTimeout as pause } from 'node:timers/promises';

const QUEUE_MS = 600000, READY_MS = 180000, JUST_NOW_MS = 30000;
const no = reason => ({ restarted: false, reason });

export function createStartAgain({ readRuntime, restartRuntime, queueBusy, settle = async () => {}, log = () => {}, isClosing = () => false, sleep = pause, now = Date.now }) {
  const underWay = new Map();
  async function startAgain(id) {
    const read = async () => (await readRuntime({ environmentId: id }))?.runtime || null, run = await read().catch(() => null);
    if (!run) return no('runtime unreadable'); if (!run.owned) return no('not started by AWIW'); if (run.state !== 'running' || !run.id) return no(`runtime ${run.state || 'unknown'}`);
    for (const waited = now(); ;) {
      if (isClosing()) return no('closing'); let busy;
      try { busy = await queueBusy(id); } catch (error) { return no('queue unreadable: ' + String(error?.message || error).slice(0, 120)); }
      if (!busy) break; if (now() - waited > QUEUE_MS) return no('queue busy for 10 minutes'); await sleep(3000);
    }
    await settle(id).catch(() => {});
    try { await restartRuntime({ environmentId: id, runId: run.id }); } catch (error) { return no('restart refused: ' + String(error?.message || error).slice(0, 160)); }
    for (const started = now(); now() - started < READY_MS;) {
      if (isClosing()) return no('closing'); await sleep(2000); const next = await read().catch(() => null);
      if (next?.state === 'running' && next.readyAt && next.readyAt !== run.readyAt) return { restarted: true };
      if (next?.state === 'failed') return no('restarted ComfyUI failed to start');
    }
    return no('not ready within 3 minutes');
  }
  /** @param {string} id @returns {Promise<{ restarted: boolean, reason?: string }>} */
  return id => {
    const before = underWay.get(id); if (before && (!before.endedAt || now() - before.endedAt < JUST_NOW_MS)) return before.work;
    const entry = { endedAt: 0, work: startAgain(id).then(result => { entry.endedAt = now(); if (!result.restarted) underWay.delete(id); log(id, result.restarted ? 'info' : 'error', result.restarted ? 'ComfyUI was stuck on a model and was started again.' : `ComfyUI is stuck on a model and was not started again: ${result.reason}.`); return result; }) };
    underWay.set(id, entry); return entry.work;
  };
}
