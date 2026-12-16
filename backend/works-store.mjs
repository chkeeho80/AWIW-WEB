import { join } from 'node:path';
import { openAppDatabase, inTransaction } from './app-database.mjs';

// Saved works of every kind in one database (works.sqlite3): one row per work, the deletion markers, and per kind the
// collection revision and the open tabs. A save writes only the works that changed, instead of rewriting a whole file.
// The services keep their own rules (revisions, merges, lifecycles); this only stores what they hand over, exactly.
export function createWorksStore({ dataDir }) {
  const db = openAppDatabase(join(dataDir, 'works.sqlite3'));
  db.exec(`CREATE TABLE IF NOT EXISTS works(kind TEXT NOT NULL,id TEXT NOT NULL,position INTEGER NOT NULL,title TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT '',deleted_at TEXT,body TEXT NOT NULL,PRIMARY KEY(kind,id));
    CREATE INDEX IF NOT EXISTS works_kind_position ON works(kind,position);
    CREATE TABLE IF NOT EXISTS work_tombstones(kind TEXT NOT NULL,id TEXT NOT NULL,position INTEGER NOT NULL,body TEXT NOT NULL,PRIMARY KEY(kind,id));
    CREATE TABLE IF NOT EXISTS work_collections(kind TEXT PRIMARY KEY,revision INTEGER NOT NULL,tabs TEXT NOT NULL,moved_from TEXT NOT NULL DEFAULT '',moved_at TEXT NOT NULL DEFAULT '');`);
  // What each row held when last written, so a save can skip the unchanged ones.
  const written = new Map();
  const rowKey = (kind, table, id) => kind + '\u0000' + table + '\u0000' + id;
  const select = { collection: db.prepare('SELECT revision,tabs FROM work_collections WHERE kind=?'),
    works: db.prepare('SELECT id,position,body FROM works WHERE kind=? ORDER BY position'),
    tombstones: db.prepare('SELECT id,position,body FROM work_tombstones WHERE kind=? ORDER BY position') };
  const write = {
    collection: db.prepare(`INSERT INTO work_collections(kind,revision,tabs,moved_from,moved_at) VALUES(?,?,?,?,?)
      ON CONFLICT(kind) DO UPDATE SET revision=excluded.revision,tabs=excluded.tabs`),
    work: db.prepare(`INSERT INTO works(kind,id,position,title,updated_at,deleted_at,body) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET position=excluded.position,title=excluded.title,updated_at=excluded.updated_at,deleted_at=excluded.deleted_at,body=excluded.body`),
    dropWork: db.prepare('DELETE FROM works WHERE kind=? AND id=?'),
    tombstone: db.prepare(`INSERT INTO work_tombstones(kind,id,position,body) VALUES(?,?,?,?)
      ON CONFLICT(kind,id) DO UPDATE SET position=excluded.position,body=excluded.body`),
    dropTombstone: db.prepare('DELETE FROM work_tombstones WHERE kind=? AND id=?'),
    dropKind: [db.prepare('DELETE FROM works WHERE kind=?'), db.prepare('DELETE FROM work_tombstones WHERE kind=?'), db.prepare('DELETE FROM work_collections WHERE kind=?')] };

  function has(kind) { return Boolean(select.collection.get(kind)); }
  // The collection as the service keeps it: { revision, state: { items, ...tabs, tombstones? } }.
  function read(kind) {
    const row = select.collection.get(kind); if (!row) return null;
    const { tombstonesPresent, ...tabs } = JSON.parse(row.tabs), state = { items: [], ...tabs };
    for (const work of select.works.all(kind)) { state.items.push(JSON.parse(work.body)); written.set(rowKey(kind, 'w', work.id), work.position + '\u0000' + work.body); }
    const tombstones = select.tombstones.all(kind);
    if (tombstones.length || tombstonesPresent) state.tombstones = tombstones.map(one => { written.set(rowKey(kind, 't', one.id), one.position + '\u0000' + one.body); return JSON.parse(one.body); });
    return { revision: row.revision, state };
  }
  function tabsOf(state) {
    const tabs = {}; for (const [key, value] of Object.entries(state)) if (key !== 'items' && key !== 'tombstones') tabs[key] = value;
    if (Array.isArray(state.tombstones)) tabs.tombstonesPresent = true;
    return JSON.stringify(tabs);
  }
  function apply(kind, collection, movedFrom = '') {
    const { revision, state } = collection, keep = { w: new Set(), t: new Set() };
    write.collection.run(kind, revision, tabsOf(state), movedFrom, movedFrom ? new Date().toISOString() : '');
    state.items.forEach((item, position) => {
      const body = JSON.stringify(item), key = rowKey(kind, 'w', item.id), stamp = position + '\u0000' + body; keep.w.add(item.id);
      if (written.get(key) === stamp) return;
      write.work.run(kind, item.id, position, String(item.title || item.name || ''), String(item.updatedAt || ''), item.deletedAt || null, body); written.set(key, stamp);
    });
    (state.tombstones || []).forEach((one, position) => {
      const body = JSON.stringify(one), key = rowKey(kind, 't', one.id), stamp = position + '\u0000' + body; keep.t.add(one.id);
      if (written.get(key) === stamp) return;
      write.tombstone.run(kind, one.id, position, body); written.set(key, stamp);
    });
    for (const key of [...written.keys()]) {
      const [rowKind, table, id] = key.split('\u0000'); if (rowKind !== kind || keep[table].has(id)) continue;
      (table === 'w' ? write.dropWork : write.dropTombstone).run(kind, id); written.delete(key);
    }
  }
  // After a failed (rolled back) write the memory of written rows is rebuilt from what the database really holds.
  function resync(kind) { for (const key of [...written.keys()]) if (key.startsWith(kind + '\u0000')) written.delete(key); try { read(kind); } catch {} }
  // Saves one kind's collection: only changed rows are written, all in one transaction.
  function save(kind, collection) { try { inTransaction(db, () => apply(kind, collection)); } catch (error) { resync(kind); throw error; } }
  // Brings a kind in from its old file; read back and compared by the caller before the old file is set aside.
  function bringIn(kind, collection, movedFrom) {
    try { inTransaction(db, () => { for (const statement of write.dropKind) statement.run(kind); for (const key of [...written.keys()]) if (key.startsWith(kind + '\u0000')) written.delete(key); apply(kind, collection, movedFrom); }); } catch (error) { resync(kind); throw error; }
  }
  function forget(kind) { inTransaction(db, () => { for (const statement of write.dropKind) statement.run(kind); }); for (const key of [...written.keys()]) if (key.startsWith(kind + '\u0000')) written.delete(key); }
  let closed = false;
  return { has, read, save, bringIn, forget, close: () => { if (!closed) { closed = true; db.close(); } } };
}
