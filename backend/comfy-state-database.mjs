import { join } from 'node:path';
import { openAppDatabase, inTransaction } from './app-database.mjs';

// The ComfyUI service's environments, workflows and generation jobs in comfy/state.sqlite3. Each job is one row, so a
// save writes only the jobs that changed; before, the whole state.json (120 MB with 2,400 jobs) was copied twice,
// stringified and rewritten at every job status change, holding the server for about 1.5 s each time.
// Same contract as the atomic state store it replaces: save(snapshot) queues, a later save replaces one that has not
// started, flush() waits, and onRecordCommitted(job) runs for every job whose saved text changed.

// A snapshot is text only, so it cannot change after it is taken: no deep copies of the state are needed.
export function comfyStateSnapshot(state) {
  const { jobs = [], ...rest } = state, seen = new Set();
  return { meta: JSON.stringify(rest), jobs: jobs.map((job, index) => {
    let id = typeof job?.id === 'string' && job.id ? job.id : '#' + index;
    if (seen.has(id)) id += '\u0000' + index;
    seen.add(id);
    return [id, JSON.stringify(job)];
  }) };
}
export const comfyStateFromSnapshot = snapshot => ({ ...JSON.parse(snapshot.meta), jobs: snapshot.jobs.map(([, body]) => JSON.parse(body)) });
export const sameComfySnapshot = (a, b) => a.meta === b.meta && a.jobs.length === b.jobs.length && a.jobs.every(([id, body], index) => id === b.jobs[index][0] && body === b.jobs[index][1]);

export function createComfyStateDatabase({ directory, onRecordCommitted = () => {} }) {
  const db = openAppDatabase(join(directory, 'state.sqlite3'));
  db.exec(`CREATE TABLE IF NOT EXISTS comfy_state(name TEXT PRIMARY KEY, body TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS comfy_jobs(id TEXT PRIMARY KEY, seq REAL NOT NULL, body TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS comfy_jobs_seq ON comfy_jobs(seq);`);
  const q = { meta: db.prepare("SELECT body FROM comfy_state WHERE name='state'"), jobs: db.prepare('SELECT id,seq,body FROM comfy_jobs ORDER BY seq'),
    putMeta: db.prepare("INSERT INTO comfy_state(name,body) VALUES('state',?) ON CONFLICT(name) DO UPDATE SET body=excluded.body"),
    putJob: db.prepare('INSERT INTO comfy_jobs(id,seq,body) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET seq=excluded.seq,body=excluded.body'),
    dropJob: db.prepare('DELETE FROM comfy_jobs WHERE id=?'),
    clear: [db.prepare('DELETE FROM comfy_state'), db.prepare('DELETE FROM comfy_jobs')] };
  // What the database holds now: the state text, and per job its place in the order and its text.
  let held = { meta: null, jobs: new Map() };

  function load() {
    const meta = q.meta.get(); if (!meta) return null;
    const rows = q.jobs.all();
    held = { meta: meta.body, jobs: new Map(rows.map(row => [row.id, { seq: row.seq, body: row.body }])) };
    return { meta: meta.body, jobs: rows.map(row => [row.id, row.body]) };
  }
  // Places in the order: a kept job keeps its number and a new one goes between its neighbours (after the last one,
  // as jobs are added); if the order of kept jobs itself changed, every job is numbered again.
  function places(jobs) {
    const known = jobs.map(([id]) => held.jobs.get(id)?.seq), out = new Array(jobs.length);
    let previous = -Infinity, ordered = true;
    for (const seq of known) if (seq !== undefined) { if (seq <= previous) { ordered = false; break; } previous = seq; }
    if (ordered) {
      let next = undefined; const after = new Array(jobs.length);
      for (let i = jobs.length - 1; i >= 0; i--) { after[i] = next; if (known[i] !== undefined) next = known[i]; }
      previous = 0;
      for (let i = 0; i < jobs.length; i++) {
        let seq = known[i];
        if (seq === undefined) seq = after[i] === undefined ? Math.floor(previous) + 1 : (previous + after[i]) / 2;
        if (!(seq > previous) || after[i] !== undefined && !(seq < after[i])) { ordered = false; break; }
        out[i] = previous = seq;
      }
    }
    if (!ordered) for (let i = 0; i < jobs.length; i++) out[i] = i + 1;
    return out;
  }
  function write(snapshot) {
    const seqs = places(snapshot.jobs), next = new Map(), changed = [];
    inTransaction(db, () => {
      if (snapshot.meta !== held.meta) q.putMeta.run(snapshot.meta);
      snapshot.jobs.forEach(([id, body], index) => {
        const before = held.jobs.get(id), seq = seqs[index];
        next.set(id, { seq, body });
        if (before?.body !== body) changed.push(body);
        if (before?.body !== body || before.seq !== seq) q.putJob.run(id, seq, body);
      });
      for (const id of held.jobs.keys()) if (!next.has(id)) q.dropJob.run(id);
    });
    held = { meta: snapshot.meta, jobs: next };
    return changed;
  }
  // Brings in the state from the old file: everything is replaced, in its order.
  function bringIn(snapshot) {
    inTransaction(db, () => { for (const statement of q.clear) statement.run(); });
    held = { meta: null, jobs: new Map() };
    write(snapshot);
  }
  function forget() { inTransaction(db, () => { for (const statement of q.clear) statement.run(); }); held = { meta: null, jobs: new Map() }; }

  let pending = null, worker = null, lastError = null, revision = 0, settledRevision = 0, closed = false;
  const settled = (at, error = null) => { if (at < settledRevision) return; settledRevision = at; lastError = error; };
  async function drain() {
    while (pending) {
      const batch = pending; pending = null;
      let changed;
      try { changed = write(batch.snapshot); }
      catch (error) { settled(batch.revision, error); for (const waiter of batch.waiters) waiter.reject(error); continue; }
      settled(batch.revision);
      // Observers get their own copy. A failing observer cannot turn a saved state into a failed save.
      for (const body of changed) { try { Promise.resolve(onRecordCommitted(JSON.parse(body))).catch(() => {}); } catch { /* best effort */ } }
      for (const waiter of batch.waiters) waiter.resolve();
    }
  }
  function start() {
    if (worker) return;
    worker = Promise.resolve().then(drain).finally(() => { worker = null; if (pending) start(); });
  }
  function save(snapshot) {
    const at = ++revision, waiters = pending?.waiters || [];
    const result = new Promise((resolve, reject) => waiters.push({ resolve, reject }));
    result.catch(() => {});
    pending = { revision: at, snapshot, waiters };
    start();
    return result;
  }
  async function flush() { while (worker) await worker; if (lastError) throw lastError; }
  function close() { if (!closed) { closed = true; db.close(); } }
  return { load, bringIn, forget, save, flush, close };
}
