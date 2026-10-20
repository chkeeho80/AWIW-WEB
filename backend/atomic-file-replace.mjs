import { rename as nativeRename } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';

const RETRY_DELAYS = [10, 20, 40, 80, 160];
const BUSY_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY']);

// Retry only replacement of the same already-staged bytes. The caller retains
// its lock, validates ownership before every attempt, and owns staging/cleanup.
// Never delete the previous target to work around a Windows sharing lock.
export async function replaceAtomicFile(stagedPath, targetPath, {
  rename = nativeRename, beforeAttempt = () => {}, wait = delay,
} = {}) {
  for (let attempt = 0; ; attempt++) {
    await beforeAttempt();
    try { await rename(stagedPath, targetPath); return; }
    catch (error) {
      if (!BUSY_ERRORS.has(error?.code) || attempt >= RETRY_DELAYS.length) throw error;
      await wait(RETRY_DELAYS[attempt]);
    }
  }
}
