import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { openAppDatabase, openHistory } from './app-database.mjs';
import { queuedReferences } from './reminique-assist.mjs';

export const isActive = run => run.status === 'queued' || run.status === 'running';

// Requests a screen makes of a writing AI: kept in a small table of their own, worked through in order, canceled,
// and marked interrupted when the app stops under them. A service says what is asked and how its answer is read.
//   file, table     where they are kept; updatedColumn for tables made with an updated_at column
//   shown, keep     how many a list holds, and how many finished ones are kept (0: all of them)
//   limit           how many may wait or run at once
//   kind, summary   what the activity record is told
//   errors          { stopping, missing, tooLarge, busy, endpoint }: each makes the error to throw
//   interrupted     [message, code] for a request the app stopped under; failure(run, error) the same for one that failed
//   tidy(run)       puts a request's own parts right when it ends early or late
export async function createAiRuns(options) {
  const { dataDir, file, onActivity = () => {} } = options, filename = path.join(dataDir, file);
  await mkdir(dataDir, { recursive: true });
  return openHistory(filename, () => {
    const db = openAppDatabase(filename);
    try { return openRuns(db, options); } catch (error) { db.close(); throw error; }
  }, data => onActivity({ kind: 'history-set-aside', data }));
}
function openRuns(db, { table, updatedColumn = false, shown, keep = 0, maxBytes, limit = 1, idPrefix, kind, summary, errors, interrupted, failure, tidy = () => {}, onActivity = () => {} }) {
  const dated = updatedColumn ? 'updated_at TEXT NOT NULL,' : '';
  db.exec(`CREATE TABLE IF NOT EXISTS ${table}(id TEXT PRIMARY KEY,status TEXT NOT NULL,created_at TEXT NOT NULL,${dated}payload TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS ${table}_created ON ${table}(created_at DESC); CREATE INDEX IF NOT EXISTS ${table}_status ON ${table}(status);`);
  const rows = (tail, ...values) => db.prepare(`SELECT payload FROM ${table} ${tail}`).all(...values).map(row => JSON.parse(row.payload));
  const upsert = db.prepare(updatedColumn
    ? `INSERT INTO ${table}(id,status,created_at,updated_at,payload) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at,payload=excluded.payload`
    : `INSERT INTO ${table}(id,status,created_at,payload) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,payload=excluded.payload`);
  const waiting = [], references = queuedReferences();
  let starting = 0, closed = false, closing = null, active = null, draining = null;
  const stamp = () => new Date().toISOString();
  const assertOpen = () => { if (closed) throw errors.stopping(); };
  const list = () => rows('ORDER BY created_at DESC,rowid DESC LIMIT ?', shown);
  function stored(id) {
    const run = typeof id === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(id) ? rows('WHERE id=?', id)[0] : null;
    if (!run) throw errors.missing();
    return run;
  }
  function save(run) {
    run.updatedAt = stamp();
    const payload = JSON.stringify(run);
    if (Buffer.byteLength(payload) > maxBytes) throw errors.tooLarge();
    upsert.run(run.id, run.status, run.createdAt, ...(updatedColumn ? [run.updatedAt] : []), payload);
    if (keep) db.prepare(`DELETE FROM ${table} WHERE id IN (SELECT id FROM ${table} WHERE status NOT IN ('queued','running') ORDER BY created_at DESC,rowid DESC LIMIT -1 OFFSET ?)`).run(keep);
    // Recording the activity never holds up or fails the request itself.
    try { Promise.resolve(onActivity({ kind, data: summary(run) })).catch(() => {}); } catch { /* the same */ }
  }
  function finish(run, status, error = '', errorCode = '') {
    Object.assign(run, { status, phase: status, error, errorCode, finishedAt: stamp() });
    tidy(run); save(run);
  }
  const interruptLeft = () => { for (const run of rows("WHERE status IN ('queued','running')")) finish(run, 'interrupted', ...interrupted); };
  interruptLeft();

  /** Throws once the request was canceled or the app is stopping: asked after every wait. */
  function check(signal) { if (closed || signal.aborted) throw Object.assign(new Error('The request was canceled.'), { name: 'AbortError' }); }
  async function drain() {
    while (!closed && waiting.length) {
      const { run, work } = waiting.shift(), controller = new AbortController();
      active = { run, controller };
      try { await references.run(run.id, () => work(run, controller.signal)); }
      catch (error) {
        if (closed) finish(run, 'interrupted', ...interrupted);
        else if (controller.signal.aborted || error.name === 'AbortError') finish(run, 'canceled');
        else finish(run, 'failed', ...failure(run, error));
      } finally { active = null; }
    }
  }
  function kick() {
    draining ??= Promise.resolve().then(drain).finally(() => { draining = null; if (!closed && waiting.length) kick(); });
    draining.catch(() => {});
  }
  /** prepare() checks what is needed and answers { run: its own fields, work(run, signal) }; the request is saved, and worked on in its turn. */
  async function submit(prepare) {
    assertOpen();
    if (starting + waiting.length + (active ? 1 : 0) >= limit) throw errors.busy();
    starting++;
    try {
      const { run: fields, work } = await prepare(); assertOpen();
      const createdAt = stamp(), run = { id: idPrefix + randomUUID(), status: 'queued', phase: 'queued', createdAt, updatedAt: createdAt, finishedAt: '', error: '', errorCode: '', completedStages: 0, cancelRequested: false, ...fields };
      save(run); references.capture(run.id); waiting.push({ run, work });
      const answer = structuredClone(run); kick(); return answer;
    } finally { starting--; }
  }
  const read = id => { assertOpen(); return stored(id); };
  function cancel(id) {
    const run = read(id);
    if (!isActive(run)) return run;
    if (active?.run.id === id) { active.run.cancelRequested = true; save(active.run); active.controller.abort(); return structuredClone(active.run); }
    const place = waiting.findIndex(entry => entry.run.id === id); if (place >= 0) waiting.splice(place, 1);
    references.forget(id); run.cancelRequested = true; finish(run, 'canceled'); return run;
  }
  const summaries = () => { assertOpen(); return list().map(summary); };
  /** What a status answer says of the requests. */
  function overview() { const runs = list(); return { activeRun: runs.find(run => run.status === 'running') || runs.find(isActive) || null, runs: runs.map(summary) }; }
  /** The addresses under prefix: the service's own ("GET /status": ask => answer), and reading or canceling one request. */
  async function handle(prefix, routes, { method, path: route, body = {}, query }, shape = run => ({ run })) {
    if (route !== prefix && !route.startsWith(prefix + '/')) return null;
    assertOpen();
    const rest = route.slice(prefix.length), own = Object.hasOwn(routes, `${method} ${rest}`) && routes[`${method} ${rest}`];
    if (own) return own({ body, query });
    const match = /^\/runs\/([A-Za-z0-9_-]{1,200})(\/cancel)?$/.exec(rest);
    if (match && method === (match[2] ? 'POST' : 'GET')) return { data: shape(match[2] ? cancel(match[1]) : read(match[1])) };
    throw errors.endpoint();
  }
  function close() {
    if (closing) return closing;
    closed = true; active?.controller.abort();
    // (One still being prepared is not waited for: it stops at the check above, before anything is saved.)
    closing = Promise.allSettled([draining]).then(() => { interruptLeft(); db.close(); });
    return closing;
  }
  return { assertOpen, check, save, finish, submit, read, cancel, summaries, overview, handle, close };
}
