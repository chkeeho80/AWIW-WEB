// Where a library item was made, as the section of the library it stands in (2026-12-02).
// What the person made themselves, or brought in, is the general list. What a feature made while working stands in that
// feature's own section and is used from there — it never moves into the general list, and nothing has to be "kept" first:
//   canvas      what a canvas made — told by the canvases themselves (gallery_production_links: used / earlier takes)
//   set-studio  the Set studio's pictures and videos (a room made real, stage cuts, spins, acting)
//   film        the film and music video features' takes
//   internal    a job no feature spoke for
//   test        development tests
// Sections other than the canvas are written here once and stay (the job history they come from is cut after about 2000 jobs).
import { bumpGalleryTableRevision } from './gallery-table-revision.mjs';
import { canvasFolderExclusion } from './canvas-output-folder.mjs';
import { OWNED_OUTPUT_FOLDERS } from '../shared/generation-output-folders.js';
import { fail as appFail } from './app-error.mjs';
const failure = message => appFail(400, message);
export const CANVAS_LEFT = 'canvas-left';
export const ORIGIN_SECTIONS = ['set-studio', 'film', 'internal', 'test', 'legacy'];
// Before 2026-12-02 a job did not say who asked for it. What the generating folders of the managed output hold from before
// then, and no canvas claims, cannot be told apart any more — the Set studio's trials, scripts' tests and the person's own
// composer work lie there together. It stands in "earlier work": out of the general list, all in one place, nothing removed.
export const LEGACY_BEFORE = '2026-12-02T08:00:00.000Z', LEGACY_FOLDERS = ['images/edits', 'images/generated', 'videos/generated', 'video/motion', 'sam3', 'director/set spins', 'awiw/verification'];
export const CANVAS_ROLES = { used: ['canvas-made', 'canvas-kept'], discarded: ['canvas-earlier'] };
const WORK = /^[A-Za-z0-9_-]{1,200}$/;

// Folders of the managed output that are a section by themselves, whatever wrote the file there.
export const ORIGIN_FOLDERS = [[OWNED_OUTPUT_FOLDERS.tests.toLowerCase(), 'test'], ['awiw/film', 'film'], ['awiw/musicvideo', 'film'],
  ['.development', 'test'], ['awiw/development', 'test'], ['awiw/director/tests', 'test'], ['awiw/ai influencer/tests', 'test']];

// Which section a job's results stand in, or null for the general list. A job says who asked for it (madeBy, from 2026-12-02);
// older jobs are told by what only that feature writes.
export function originOfJob(job) {
  const who = job?.madeBy; if (who?.test === true) return 'test';
  if (who?.feature) return ORIGIN_SECTIONS.includes(who.feature) ? who.feature : null;
  const words = String(job?.settings?.prompt || job?.settings?.replacementPrompt || ''), name = String(job?.name || '');
  if (/^An unbroken .{0,40}live action shot\b/.test(words) || /^This is a (?:plain )?gray clay model of\b/.test(words) || /^The same photograph of the same room, exactly\b/.test(words) || /^Motion · /.test(name)) return 'set-studio';
  return null;
}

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
  // (What the person kept from a canvas is in the general list, wherever its file lies.)
  if (origin === 'library') { const canvas = canvasFolderExclusion(prefix); return { sql: `${prefix}id NOT IN(SELECT image_id FROM gallery_origin) AND (${canvas.sql} OR ${prefix}id IN(SELECT image_id FROM gallery_production_links WHERE final=1))`, args: canvas.args, own: false }; }
  // What lies in the canvas folder and no canvas names any more: left from canvases that were deleted for good. Nothing is ever
  // out of every list.
  if (origin === CANVAS_LEFT) { const canvas = canvasFolderExclusion(prefix); return { sql: `NOT (${canvas.sql}) AND ${prefix}id NOT IN(SELECT image_id FROM gallery_origin) AND ${prefix}id NOT IN(SELECT image_id FROM gallery_production_links)`, args: canvas.args, own: true }; }
  if (origin === 'canvas') { const state = query.originState || 'used'; if (!['used', 'discarded', 'all'].includes(state)) throw failure('Choose used, discarded or all.');
    const roles = state === 'all' ? [...CANVAS_ROLES.used, ...CANVAS_ROLES.discarded] : CANVAS_ROLES[state], work = query.workId;
    if (work !== undefined && work !== '' && !WORK.test(String(work))) throw failure('Choose a canvas.');
    // (Something a canvas still uses is not among its discarded ones, even when an earlier take of another card made it.)
    const used = state === 'discarded' ? ` AND origin_link.image_id NOT IN(SELECT image_id FROM gallery_production_links WHERE role IN(${CANVAS_ROLES.used.map(() => '?').join(',')})${work ? ' AND work_id=?' : ''})` : '';
    return { sql: `${prefix}id IN(SELECT origin_link.image_id FROM gallery_production_links origin_link WHERE origin_link.role IN(${roles.map(() => '?').join(',')})${work ? ' AND origin_link.work_id=?' : ''}${used})`,
      args: [...roles, ...(work ? [String(work)] : []), ...(used ? [...CANVAS_ROLES.used, ...(work ? [String(work)] : [])] : [])], own: true }; }
  if (!ORIGIN_SECTIONS.includes(origin)) throw failure('Choose a section of the library.');
  return { sql: `${prefix}id IN(SELECT image_id FROM gallery_origin WHERE feature=?)`, args: [origin], own: true };
}

export function createGalleryOrigins(db) {
  initializeGalleryOrigins(db);
  // Written once: what is already in a section stays there (a later guess never moves it).
  function record(rows, source = 'job') {
    if (!Array.isArray(rows) || rows.length > 200000) throw failure('Provide a bounded list.');
    const insert = db.prepare('INSERT OR IGNORE INTO gallery_origin(image_id,feature,source) SELECT ?,?,? WHERE EXISTS(SELECT 1 FROM images WHERE id=?)'); let added = 0;
    db.exec('SAVEPOINT gallery_origin_record');
    try { for (const row of rows) { if (typeof row?.assetId !== 'string' || !ORIGIN_SECTIONS.includes(row.feature)) continue; added += Number(insert.run(row.assetId, row.feature, source, row.assetId).changes || 0); } db.exec('RELEASE gallery_origin_record'); }
    catch (error) { db.exec('ROLLBACK TO gallery_origin_record; RELEASE gallery_origin_record'); throw error; }
    if (added) bumpGalleryTableRevision(db); return { added };
  }
  // The folders that are a section by themselves, in the given sources (the managed output).
  function recordFolders(sourceIds) { let added = 0;
    for (const sourceId of sourceIds || []) for (const [folder, feature] of ORIGIN_FOLDERS)
      added += Number(db.prepare("INSERT OR IGNORE INTO gallery_origin(image_id,feature,source) SELECT id,?,'folder' FROM images WHERE source_id=? AND replace(relative_key,char(92),'/') LIKE ?").run(feature, sourceId, folder + '/%').changes || 0);
    if (added) bumpGalleryTableRevision(db); return { added }; }
  // (Run once the canvases have said what is theirs: what a canvas made is the canvas's, not earlier work.)
  function recordLegacy(sourceIds) { let added = 0;
    for (const sourceId of sourceIds || []) for (const folder of LEGACY_FOLDERS)
      added += Number(db.prepare("INSERT OR IGNORE INTO gallery_origin(image_id,feature,source) SELECT id,'legacy','legacy-folder' FROM images WHERE source_id=? AND modified<? AND (replace(relative_key,char(92),'/') LIKE ?) AND id NOT IN(SELECT image_id FROM gallery_production_links)").run(sourceId, LEGACY_BEFORE, folder + '/%').changes || 0);
    if (added) bumpGalleryTableRevision(db); return { added }; }
  return { record, recordFolders, recordLegacy };
}
