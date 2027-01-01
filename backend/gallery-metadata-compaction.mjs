// Library rows stored before the packed form (gallery-metadata-codec) keep the raw text of their ComfyUI graphs
// as it is, the oldest ones twice. The preparation step already writes new rows packed; this rewrites the old
// ones the same way, a few at a time in the background, and asks the next start to give the freed space back to
// the disk (VACUUM before anything else opens the file).
import { decodeGalleryMetadata, encodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { workflowPresence } from './gallery-workflow-flags.mjs';

const DONE = 'metadata-compacted', SHRINK = 'shrink-wanted';
const PACKED = '2'; // the codec's newest storage version; '1' kept each graph once, unpacked
const SHRINK_MIN_BYTES = 256 * 1024 * 1024;

export function initializeGalleryMaintenance(db) {
  db.exec('CREATE TABLE IF NOT EXISTS gallery_maintenance(name TEXT PRIMARY KEY,value TEXT NOT NULL)');
}

const getFlag = (db, name) => db.prepare('SELECT value FROM gallery_maintenance WHERE name=?').get(name)?.value;
const setFlag = (db, name, value) => db.prepare('INSERT INTO gallery_maintenance(name,value) VALUES(?,?) ON CONFLICT(name) DO UPDATE SET value=excluded.value').run(name, value);

/** Run once at open, before any other work: returns the bytes given back, or 0. */
export function shrinkGalleryFileIfWanted(db, log = () => {}) {
  if (getFlag(db, SHRINK) !== '1') return 0;
  const pages = name => Number(Object.values(db.prepare(`PRAGMA ${name}`).get())[0]);
  const free = pages('freelist_count') * pages('page_size');
  db.prepare('DELETE FROM gallery_maintenance WHERE name=?').run(SHRINK);
  if (free < SHRINK_MIN_BYTES) return 0;
  const started = Date.now();
  log(`Gallery: giving ${Math.round(free / 1048576)} MB of freed space back to the disk...`);
  db.exec('VACUUM');
  // In WAL mode VACUUM writes the new file through the log; fold it back so the log does not stay that size.
  db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
  log(`Gallery: done in ${((Date.now() - started) / 1000).toFixed(1)} s.`);
  return free;
}

/**
 * Rewrites up to `limit` old rows after `afterRowid`. A row changes only when the compact text decodes to
 * exactly the same metadata. Search and relation indexes read fields this does not touch, so the queue
 * entries the update triggers add are taken back out unless the row was already waiting.
 */
export function compactStoredMetadataBatch(db, { afterRowid = 0, limit = 4 } = {}) {
  const rows = db.prepare(`SELECT rowid AS r,id,metadata,summary FROM images WHERE rowid>? AND metadata IS NOT NULL
    AND length(metadata)>4096 AND instr(metadata,'"__awiwGalleryMetadata":{"version":${PACKED}')=0 ORDER BY rowid LIMIT ?`).all(afterRowid, limit);
  let rewritten = 0, count = 0;
  const queued = (table, id) => !!db.prepare(`SELECT 1 FROM ${table} WHERE image_id=?`).get(id);
  const update = db.prepare('UPDATE images SET metadata=?,summary=? WHERE id=? AND metadata=?');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of rows) {
      const metadata = decodeGalleryMetadata(row.metadata, undefined);
      if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) continue;
      const compact = encodeGalleryMetadata(metadata);
      if (compact.length >= row.metadata.length) continue;
      if (JSON.stringify(decodeGalleryMetadata(compact, undefined)) !== JSON.stringify(metadata)) continue;
      // Old summaries without the presence flags make the list read them from the stored graphs; keep the same answer.
      let summary = row.summary;
      try {
        const parsed = JSON.parse(row.summary || '{}'), flags = workflowPresence(metadata);
        if (parsed && typeof parsed === 'object' && typeof parsed.hasWorkflow !== 'boolean' && flags.hasWorkflow !== null) summary = JSON.stringify({ ...parsed, ...flags });
      } catch { /* leave an unreadable summary as it is */ }
      const waiting = { search: queued('gallery_search_queue', row.id), relation: queued('gallery_relation_queue', row.id) };
      if (!update.run(compact, summary, row.id, row.metadata).changes) continue;
      if (!waiting.search) db.prepare('DELETE FROM gallery_search_queue WHERE image_id=?').run(row.id);
      if (!waiting.relation) db.prepare('DELETE FROM gallery_relation_queue WHERE image_id=?').run(row.id);
      rewritten++; count += row.metadata.length - compact.length;
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { done: rows.length < limit, lastRowid: rows.at(-1)?.r ?? afterRowid, rewritten, count };
}

/** Background loop over the library, once for a `version`: one small batch per tick so the server stays responsive. Returns a stop function. */
export function startGalleryPass(db, { name, version, batch, finish, cursor = name + '-cursor', log = () => {}, startMs = 5000, delayMs = 40, isBusy = () => false }) {
  if (getFlag(db, name) === version) return () => {};
  let afterRowid = Number(getFlag(db, cursor) || 0), timer = null, stopped = false, total = 0;
  const tick = () => {
    timer = null;
    if (stopped) return;
    if (isBusy()) { timer = setTimeout(tick, 1000); timer.unref?.(); return; }
    try {
      const step = batch(db, { afterRowid });
      afterRowid = step.lastRowid; total += step.count;
      setFlag(db, cursor, String(afterRowid));
      if (step.done) {
        setFlag(db, name, version);
        db.prepare('DELETE FROM gallery_maintenance WHERE name=?').run(cursor);
        log(finish(total));
        return;
      }
    } catch (error) {
      if (!/busy|locked/i.test(String(error?.message))) { log(`Gallery: ${name} stopped: ${error.message}`); return; }
    }
    timer = setTimeout(tick, delayMs); timer.unref?.();
  };
  timer = setTimeout(tick, startMs); timer.unref?.();
  return () => { stopped = true; if (timer) clearTimeout(timer); };
}

export const startMetadataCompaction = (db, options = {}) => startGalleryPass(db, { ...options, name: DONE, version: PACKED, cursor: 'metadata-packing-cursor', batch: compactStoredMetadataBatch,
  finish: saved => {
    setFlag(db, SHRINK, '1');
    db.exec("DELETE FROM gallery_maintenance WHERE name='metadata-compaction-cursor'");
    return `Gallery: stored generation data compacted (${Math.round(saved / 1048576)} MB this run); the next start gives the space back.`;
  } });
