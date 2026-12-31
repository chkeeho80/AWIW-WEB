import { DatabaseSync } from 'node:sqlite';
import { renameSync } from 'node:fs';
import { basename } from 'node:path';

// One way to open an app database: write-ahead log, wait instead of failing when another reader holds it, and
// every commit on disk before it returns. New stores use this; older ones still open their own (to be moved here).
export function openAppDatabase(path, { synchronous = 'FULL' } = {}) {
  const db = new DatabaseSync(path);
  try { db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=${synchronous === 'NORMAL' ? 'NORMAL' : 'FULL'}; PRAGMA foreign_keys=ON;`); }
  catch (error) { db.close(); throw error; }
  return db;
}

// A history (talks, what ran, what a writing AI was asked) or a store that can be fetched again (Civitai's news) that is
// damaged never stops the app: SQLite says the file is no
// database or is corrupt, then it is set aside beside its place (nothing is deleted), a new one is opened, and onSetAside is
// told the file and the name it now has. A history kept as JSON says so itself with `damaged` on the error. A file that is only locked or refused is left alone. `open` closes what it opened when it fails.
const CORRUPT = 11, NOT_A_DATABASE = 26;
/** What SQLite says of a file that is damaged (not of one that is only locked or refused). */
export const isDamagedDatabase = error => [CORRUPT, NOT_A_DATABASE].includes(error?.errcode & 0xff);
export async function openHistory(filename, open, onSetAside = () => {}) {
  try { return await open(); }
  catch (error) {
    if (!error?.damaged && !isDamagedDatabase(error)) throw error;
    const aside = `${filename}.damaged-${Date.now()}`;
    for (const part of ['', '-wal', '-shm']) try { renameSync(filename + part, aside + part); } catch (failure) { if (!part || failure.code !== 'ENOENT') throw failure; }
    console.error('A damaged history was set aside:', basename(aside));
    const made = await open();
    onSetAside({ file: basename(filename), aside: basename(aside) });
    return made;
  }
}

// Runs fn inside one write transaction: all of it lands, or none of it.
export function inTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw error; }
}
