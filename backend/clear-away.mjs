import { promises as fs } from 'node:fs';

/** Takes away a file or folder nobody needs any more. Windows may hold it for a moment (a virus scanner, the indexer): it is
 *  tried again, and what still stays is written in the log. The work it belonged to is done and must not fail over it.
 *  @param {string} target */
export async function clearAway(target) {
  try { await fs.rm(target, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
  catch (error) { console.error('A leftover could not be removed:', error.message); }
}
