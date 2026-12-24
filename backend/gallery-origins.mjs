// Where a library item was made. What the person made themselves, or brought in, is the general list. Two kinds of things stay
// out of it:
//   canvas  what a canvas made — told by the canvases themselves (gallery_production_links: used / earlier takes)
//   test    development tests — told by the folder they are written to, and noted here once
// What stayed behind from a canvas deleted for good is noted here as 'library': it is in the general list from then on.
// (Until 2026-12-24 there were five more sections, for features that are gone and for work from before jobs said who asked.)
import { bumpGalleryTableRevision } from './gallery-table-revision.mjs';
import { canvasFolderExclusion } from './canvas-output-folder.mjs';
import { OWNED_OUTPUT_FOLDERS } from '../shared/generation-output-folders.js';
import { fail as appFail } from './app-error.mjs';
const failure = message => appFail(400, message);
const CANVAS_ROLES = { used: ['canvas-made', 'canvas-kept'], discarded: ['canvas-earlier'] };
const WORK = /^[A-Za-z0-9_-]{1,200}$/;

// Folders of the managed output that hold development tests, whatever wrote the file there.
const TEST_FOLDERS = [OWNED_OUTPUT_FOLDERS.tests.toLowerCase(), '.development', 'awiw/development', 'awiw/director/tests', 'awiw/ai influencer/tests'];

export function initializeGalleryOrigins(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS gallery_origin(
    image_id TEXT PRIMARY KEY REFERENCES images(id) ON DELETE CASCADE,
    feature TEXT NOT NULL, source TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS gallery_origin_feature ON gallery_origin(feature,image_id);`);
}

// The part of a listing's WHERE that keeps it to one section. `own` says the section is not the general list, so the
// rule that keeps working results out of the general list must not be applied on top of it.
export function galleryOriginScope(query = {}, prefix = 'i.') {
  const origin = query.origin || 'library';
  // (What the person kept from a canvas is in the general list, wherever its file lies. So is what
  // stayed when its canvas was deleted for good, because a character or another work uses it: noted as 'library'. What another canvas uses stays that canvas's.)
  if (origin === 'library') { const canvas = canvasFolderExclusion(prefix); return { sql: `${prefix}id NOT IN(SELECT image_id FROM gallery_origin WHERE feature<>'library') AND (${canvas.sql} OR ${prefix}id IN(SELECT image_id FROM gallery_production_links WHERE final=1) OR (${prefix}id IN(SELECT image_id FROM gallery_origin WHERE feature='library') AND ${prefix}id NOT IN(SELECT image_id FROM gallery_production_links)))`, args: canvas.args, own: false }; }
  if (origin === 'canvas') { const state = query.originState || 'used'; if (!['used', 'discarded', 'all'].includes(state)) throw failure('Choose used, discarded or all.');
    const roles = state === 'all' ? [...CANVAS_ROLES.used, ...CANVAS_ROLES.discarded] : CANVAS_ROLES[state], work = query.workId;
    if (work !== undefined && work !== '' && !WORK.test(String(work))) throw failure('Choose a canvas.');
    // (Something a canvas still uses is not among its discarded ones, even when an earlier take of another card made it.)
    const used = state === 'discarded' ? ` AND origin_link.image_id NOT IN(SELECT image_id FROM gallery_production_links WHERE role IN(${CANVAS_ROLES.used.map(() => '?').join(',')})${work ? ' AND work_id=?' : ''})` : '';
    return { sql: `${prefix}id IN(SELECT origin_link.image_id FROM gallery_production_links origin_link WHERE origin_link.role IN(${roles.map(() => '?').join(',')})${work ? ' AND origin_link.work_id=?' : ''}${used})`,
      args: [...roles, ...(work ? [String(work)] : []), ...(used ? [...CANVAS_ROLES.used, ...(work ? [String(work)] : [])] : [])], own: true }; }
  if (origin !== 'test') throw failure('Choose a section of the library.');
  return { sql: `${prefix}id IN(SELECT image_id FROM gallery_origin WHERE feature=?)`, args: [origin], own: true };
}

export function createGalleryOrigins(db) {
  initializeGalleryOrigins(db);
  // The sections there used to be: what still stood in them is in the general list.
  if (db.prepare("DELETE FROM gallery_origin WHERE feature IN('set-studio','film','internal','legacy')").run().changes) bumpGalleryTableRevision(db);
  // Written once: what is noted stays.
  function record(rows, source = 'job') {
    if (!Array.isArray(rows) || rows.length > 200000) throw failure('Provide a bounded list.');
    const insert = db.prepare('INSERT OR IGNORE INTO gallery_origin(image_id,feature,source) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM images WHERE id=?)'); let added = 0;
    db.exec('SAVEPOINT gallery_origin_record');
    try { for (const row of rows) { if (typeof row?.assetId !== 'string' || !/^[a-z-]{1,40}$/.test(row.feature)) continue; added += Number(insert.run(row.assetId, row.feature, source, row.assetId).changes || 0); } db.exec('RELEASE gallery_origin_record'); }
    catch (error) { db.exec('ROLLBACK TO gallery_origin_record; RELEASE gallery_origin_record'); throw error; }
    if (added) bumpGalleryTableRevision(db); return { added };
  }
  // The tests' folders in the given sources (the managed output).
  function recordFolders(sourceIds) { let added = 0;
    for (const sourceId of sourceIds || []) for (const folder of TEST_FOLDERS)
      added += Number(db.prepare("INSERT OR IGNORE INTO gallery_origin(image_id,feature,source) SELECT id,'test','folder' FROM images WHERE source_id=? AND replace(relative_key,char(92),'/') LIKE ?").run(sourceId, folder + '/%').changes || 0);
    if (added) bumpGalleryTableRevision(db); return { added }; }
  return { record, recordFolders };
}
