// Library rows whose wording the metadata reader could not find when they were read, and now can (a node it has learnt, or
// the pieces gathered past one it does not know). Read again from the graph that is stored with them: the picture files stay
// closed. Once for each version of the reader, a few rows at a time in the background.
import { decodeGalleryMetadata, encodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { normalizeCachedGeneration } from './gallery-metadata.mjs';
import { startGalleryPass } from './gallery-metadata-compaction.mjs';

export const WORDS_READ = 'words-read', READER = '1';

export function readWordsAgainBatch(db, { afterRowid = 0, limit = 3 } = {}) {
  const rows = db.prepare(`SELECT rowid AS r,id,file,metadata FROM images WHERE rowid>? AND format IN ('png','webp','jpg','jpeg','avif')
    AND json_valid(metadata) AND trim(coalesce(json_extract(metadata,'$.positive'),''))='' ORDER BY rowid LIMIT ?`).all(afterRowid, limit);
  const update = db.prepare('UPDATE images SET metadata=? WHERE id=? AND metadata=?');
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  let read = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of rows) {
      const stored = decodeGalleryMetadata(row.metadata);
      if (!Array.isArray(stored?.references)) continue;
      const fresh = normalizeCachedGeneration(stored, { filename: row.file });
      if (!fresh.positive?.trim()) continue;
      const waiting = db.prepare('SELECT 1 FROM gallery_relation_queue WHERE image_id=?').get(row.id);
      if (!update.run(encodeGalleryMetadata(fresh), row.id, row.metadata).changes) continue;
      // Its models are the same ones: only the search has something new to read.
      if (!waiting && same(stored.references, fresh.references)) db.prepare('DELETE FROM gallery_relation_queue WHERE image_id=?').run(row.id);
      read++;
    }
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
  return { done: rows.length < limit, lastRowid: rows.at(-1)?.r ?? afterRowid, count: read };
}

export const startReadingWordsAgain = (db, options = {}) => startGalleryPass(db, { ...options, name: WORDS_READ, version: READER, batch: readWordsAgainBatch,
  finish: total => `Gallery: the wording of ${total} earlier pictures was read from their workflows.` });
