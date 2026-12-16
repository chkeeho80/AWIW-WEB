import { bumpGalleryTableRevision } from './gallery-table-revision.mjs';
import { fail as appFail } from './app-error.mjs';
const failure = message => appFail(400, message);
const text = (value, max) => typeof value === 'string' && value.length > 0 && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value);

// These are derived owner receipts, not another asset catalog. Only an exact
// current revision may affect browsing; direct ID/file access never uses them.
export function initializeGalleryProductionLinks(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gallery_production_links(
    image_id TEXT NOT NULL REFERENCES images(id) ON DELETE CASCADE,
    signature TEXT NOT NULL,work_id TEXT NOT NULL,role TEXT NOT NULL,
    generated INTEGER NOT NULL CHECK(generated IN(0,1)),
    final INTEGER NOT NULL CHECK(final IN(0,1)),proof TEXT NOT NULL,
    PRIMARY KEY(image_id,signature,work_id,role));
    CREATE INDEX IF NOT EXISTS gallery_production_visibility ON gallery_production_links(image_id,signature,generated,final);
    CREATE INDEX IF NOT EXISTS images_production_revision ON images(id,signature);`);
}

export function galleryProductionScope(productionScope = 'library', prefix = 'i.') {
  if (!['library', 'production', 'all'].includes(productionScope)) throw failure('Choose library, production or all production scopes.');
  if (productionScope === 'all') return { sql: '', args: [] };
  // Build the small relationship set first. Reading the outer image signature
  // would make every existing covering catalog/page index fetch large rows.
  const intermediate = `(${prefix}id IN(SELECT production_link.image_id FROM gallery_production_links production_link
    JOIN images production_image INDEXED BY images_production_revision
      ON production_image.id=production_link.image_id AND production_image.signature=production_link.signature
    WHERE production_link.generated=1 AND production_link.final=0
    AND NOT EXISTS(SELECT 1 FROM gallery_production_links final_link
    WHERE final_link.image_id=production_link.image_id AND final_link.signature=production_link.signature AND final_link.final=1)))`;
  return { sql: productionScope === 'production' ? intermediate : `NOT ${intermediate}`, args: [] };
}

export function createGalleryProductionLinks(db) {
  initializeGalleryProductionLinks(db);
  let lastSnapshot = null;
  function replace(rows) {
    if (!Array.isArray(rows) || rows.length > 200000) throw failure('Provide a bounded production relationship snapshot.');
    const current = new Map(), read = db.prepare('SELECT signature FROM images INDEXED BY images_production_revision WHERE id=?');
    const normalized = new Map(); let discarded = 0;
    for (const row of rows) {
      if (!row || !text(row.assetId, 200) || !text(row.signature, 2000) || !text(row.workId, 200)
        || !text(row.role, 100) || typeof row.generated !== 'boolean' || typeof row.final !== 'boolean') throw failure('Use exact asset revisions and typed production roles.');
      const proof = typeof row.proof === 'string' ? row.proof : row.proof && typeof row.proof === 'object' && !Array.isArray(row.proof) ? JSON.stringify(row.proof) : '';
      if (!proof || proof.length > 16000 || proof.includes('\0')) throw failure('Provide bounded owner evidence for a production relationship.');
      if (!current.has(row.assetId)) current.set(row.assetId, read.get(row.assetId)?.signature);
      if (current.get(row.assetId) !== row.signature) { discarded++; continue; }
      const item = [row.assetId, row.signature, row.workId, row.role, Number(row.generated), Number(row.final), proof];
      const key = JSON.stringify(item.slice(0, 4)), previous = normalized.get(key);
      if (previous && JSON.stringify(previous) !== JSON.stringify(item)) throw failure('Use one consistent production relationship per asset revision and role.');
      normalized.set(key, item);
    }
    const values = [...normalized.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, value]) => value);
    const snapshot = JSON.stringify(values);
    if (lastSnapshot === snapshot) return { changed: false, count: values.length, discarded };
    db.exec('SAVEPOINT gallery_production_replace');
    try {
      db.exec('DELETE FROM gallery_production_links');
      const insert = db.prepare('INSERT INTO gallery_production_links(image_id,signature,work_id,role,generated,final,proof) VALUES(?,?,?,?,?,?,?)');
      for (const value of values) insert.run(...value);
      db.exec('RELEASE gallery_production_replace');
    } catch (error) {
      db.exec('ROLLBACK TO gallery_production_replace; RELEASE gallery_production_replace');
      throw error;
    }
    lastSnapshot = snapshot; bumpGalleryTableRevision(db);
    return { changed: true, count: values.length, discarded };
  }
  function moveSignature(assetId, previous, next) {
    db.prepare('UPDATE gallery_production_links SET signature=? WHERE image_id=? AND signature=?').run(next, assetId, previous);
    lastSnapshot = null; bumpGalleryTableRevision(db);
  }
  return { replace, moveSignature };
}
