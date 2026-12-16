import { DatabaseSync } from 'node:sqlite';

// One way to open an app database: write-ahead log, wait instead of failing when another reader holds it, and
// every commit on disk before it returns. New stores use this; older ones still open their own (to be moved here).
export function openAppDatabase(path, { synchronous = 'FULL' } = {}) {
  const db = new DatabaseSync(path);
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA synchronous=${synchronous === 'NORMAL' ? 'NORMAL' : 'FULL'}; PRAGMA foreign_keys=ON;`);
  return db;
}

// Runs fn inside one write transaction: all of it lands, or none of it.
export function inTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE');
  try { const result = fn(); db.exec('COMMIT'); return result; }
  catch (error) { try { db.exec('ROLLBACK'); } catch { /* already rolled back */ } throw error; }
}
