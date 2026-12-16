import { bumpGalleryTableRevision } from './gallery-table-revision.mjs';
// One in-memory browsing projection. File/ID access is never restricted here.
// Its owner supplies exact, retained generation receipts; this is not a second
// Character approval store and reading a page never mutates the Gallery DB.
const initialized = new WeakSet();
export function initializeGalleryCharacterScope(db) {
  // Standalone query fixtures also need the empty default function.
  if (!initialized.has(db)) { db.function('awiw_gallery_character_ids', () => '[]'); initialized.add(db); }
}

export function galleryCharacterScope(scope = 'library', prefix = 'i.') {
  if (!['library', 'all'].includes(scope)) throw Object.assign(new Error('Choose library or all Character scopes.'), { statusCode: 400 });
  return { sql: scope === 'all' ? '' : `${prefix}id NOT IN(SELECT value FROM json_each(awiw_gallery_character_ids()))`, args: [] };
}

export function createGalleryCharacterLinks(db) {
  initializeGalleryCharacterScope(db);
  let ids = '[]', retained = [];
  db.function('awiw_gallery_character_ids', () => ids);
  function replace(rows) {
      if (!Array.isArray(rows) || rows.length > 200000) throw new TypeError('Use bounded exact Character output receipts.');
      const read = db.prepare('SELECT signature FROM images WHERE id=?'), matched = new Set();
      for (const row of rows) {
        if (typeof row?.assetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(row.assetId)
          || typeof row.signature !== 'string' || row.signature.length > 2000) throw new TypeError('Use exact Character asset revisions.');
        if (read.get(row.assetId)?.signature === row.signature) matched.add(row.assetId);
      }
      const next = JSON.stringify([...matched].sort()), changed = next !== ids; ids = next; retained = rows; if (changed) bumpGalleryTableRevision(db);
      return { changed, count: matched.size };
  }
  return { replace, refresh: () => replace(retained) };
}
