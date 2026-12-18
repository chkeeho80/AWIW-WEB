import { promises as fs } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const RETRY_DELAYS = [10, 20, 40, 80, 160];
/** @type {ReadonlySet<unknown>} */
const BUSY_ERRORS = new Set(['EPERM', 'EACCES', 'EBUSY']);

/**
 * @typedef {object} AtomicReplaceOptions
 * @property {(from: string, to: string) => Promise<void>} [rename]
 * @property {() => unknown} [beforeAttempt]
 * @property {(milliseconds: number) => unknown} [wait]
 */

// Retry only replacement of the same already-staged bytes. The caller retains
// its lock, validates ownership before every attempt, and owns staging/cleanup.
// Never delete the previous target to work around a Windows sharing lock.
/**
 * @param {string} stagedPath
 * @param {string} targetPath
 * @param {AtomicReplaceOptions} [options]
 * @returns {Promise<void>}
 */
export async function replaceAtomicFile(stagedPath, targetPath, {
  // Read from the fs object at call time, so whatever stands in for fs.rename (a test's gate, say) is the one that runs.
  rename = (from, to) => fs.rename(from, to), beforeAttempt = () => {}, wait = delay,
} = {}) {
  for (let attempt = 0; ; attempt++) {
    await beforeAttempt();
    try { await rename(stagedPath, targetPath); return; }
    catch (error) {
      if (!BUSY_ERRORS.has((/** @type {{code?: unknown} | null | undefined} */ (error))?.code) || attempt >= RETRY_DELAYS.length) throw error;
      await wait(RETRY_DELAYS[attempt]);
    }
  }
}
