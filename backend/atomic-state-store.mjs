import { writeFile, rename } from 'node:fs/promises';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

// Callers keep their domain state and file format. This queue only publishes
// immutable snapshots, replacing superseded writes that have not started yet.
// compact: write without indentation, for a large file saved often (about half the bytes and time).
export function createAtomicStateStore({ path, initialState, records = () => [], recordKey = record => record.id,
  onRecordCommitted = () => {}, fs = { writeFile, rename }, compact = false }) {
  const recordSnapshot = state => new Map(records(state).map(record => [recordKey(record), JSON.stringify(record)]));
  let committedRecords = recordSnapshot(initialState), pending = null, worker = null, lastError = null;
  let revision = 0, settledRevision = 0;
  function settled(at, error = null) {
    if (at < settledRevision) return;
    settledRevision = at;
    lastError = error;
  }

  async function drain() {
    while (pending) {
      const batch = pending;
      pending = null;
      try {
        await fs.writeFile(path + '.tmp', batch.serialized, { mode: 0o600 });
        await replaceAtomicFile(path + '.tmp', path, { rename: (from, to) => fs.rename(from, to) });
      } catch (error) {
        settled(batch.revision, error);
        for (const waiter of batch.waiters) waiter.reject(error);
        continue;
      }
      settled(batch.revision);
      const previous = committedRecords;
      committedRecords = batch.records;
      for (const [key, serialized] of committedRecords) {
        if (previous.get(key) === serialized) continue;
        // Observers receive their own copy. An Activity failure cannot turn a
        // successfully persisted state into a failed save or block later work.
        try { Promise.resolve(onRecordCommitted(JSON.parse(serialized))).catch(() => {}); } catch { /* Best effort notification. */ }
      }
      for (const waiter of batch.waiters) waiter.resolve();
    }
  }

  function start() {
    if (worker) return;
    worker = Promise.resolve().then(drain).finally(() => {
      worker = null;
      if (pending) start();
    });
  }

  function save(state) {
    const at = ++revision;
    let serialized, snapshots;
    try { serialized = compact ? JSON.stringify(state) : JSON.stringify(state, null, 2); snapshots = recordSnapshot(state); }
    catch (error) {
      settled(at, error);
      const failed = Promise.reject(error);
      failed.catch(() => {});
      return failed;
    }
    const waiters = pending?.waiters || [];
    const result = new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    // Awaiting still reports failures; fire-and-forget call sites cannot cause
    // an unhandled rejection while their explicit error reporter runs.
    result.catch(() => {});
    pending = { revision: at, serialized, records: snapshots, waiters };
    start();
    return result;
  }

  async function flush() {
    while (worker) await worker;
    if (lastError) throw lastError;
  }

  return { save, flush };
}
