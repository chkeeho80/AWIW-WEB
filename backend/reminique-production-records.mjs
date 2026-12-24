import { recordedEditSource, recordedSoundType } from './reminique-library-scope.mjs';
import { revisionKey } from './reminique-evidence.mjs';
import { CANVAS_EARLIER } from './director-canvas-assets.mjs';
import { galleryMediaTypeSql, mediaTypeOf } from './gallery-media-types.mjs';

const ordinary=`NOT EXISTS(SELECT 1 FROM gallery_origin o WHERE o.image_id=i.id AND o.feature IN ('test','internal'))`;
// Apply the same restrictions after job resolution. A direct card, timeline
// or retained job must not reintroduce an excluded or unavailable output.
const productionSource=`${ordinary} AND (${recordedEditSource} OR (s.status='idle' AND
  ${galleryMediaTypeSql('i.')}='audio' AND EXISTS(SELECT 1 FROM gallery_music_generations g
    WHERE g.image_id=i.id AND g.signature=i.signature)))`;

export function linkedAssets(db,ids,tests) {
  const found = new Map();
  for (let i = 0; i < ids.length; i += 500) {
    const page = ids.slice(i,i+500);
    const sql = `SELECT i.id,i.signature,i.file AS name,i.format FROM images i JOIN sources s ON i.source_id=s.id
      WHERE i.id IN (${page.map(() => '?').join(',')}) AND i.availability='available' AND ${tests ? productionSource : "s.status<>'error'"}`;
    for (const row of db.prepare(sql).iterate(...page)) {
      if (tests?.size && tests.has(revisionKey(row.id,row.signature))) continue;
      const media = mediaTypeOf(row.format);
      found.set(row.id, { id:row.id, name:row.name, media });
    }
  }
  return found;
}

// Only read saved outputs and their exact Library references. Avoid the
// full gallery, raw file paths and metadata parsing for unrelated files.
export function readProductionRecords(db,collect,evidence,{earlier,tests,includeFilmArchive=false}={}) {
  if (evidence) {
    // Classify only owned outputs. A reference or an unrelated version
    // with the same id must not acquire a project's constraints.
    for (const row of db.prepare(`SELECT o.image_id AS id,o.feature,NULL AS role FROM gallery_origin o
        WHERE o.feature IN ('test','film','internal','set-studio')
        UNION ALL SELECT l.image_id AS id,NULL,l.role FROM gallery_production_links l
        JOIN images i ON l.image_id=i.id AND l.signature=i.signature
        WHERE l.generated=1`).iterate()) evidence.catalog(row);
  }
  const tested=row=>tests?.size && tests.has(revisionKey(row.id,row.signature));
  // Production membership is broader than the current cards. The caller
  // must also confirm ownership against the still-open board's own job list.
  // Drive these joins from the small production tables. Otherwise SQLite
  // may scan every available gallery item once for each receipt type.
  if (earlier) {
    for (const row of db.prepare(`SELECT i.id,i.signature,l.work_id AS owner
        FROM gallery_production_links l CROSS JOIN images i ON i.id=l.image_id AND i.signature=l.signature
        CROSS JOIN sources s ON s.id=i.source_id
        WHERE l.generated=1 AND l.role=? AND i.availability='available' AND s.status='ready' AND ${ordinary}`).iterate(CANVAS_EARLIER)) {
      if (!tested(row)) earlier(row.owner,row.id);
    }
  }
  for (const [table, field, kind] of [
    ['gallery_video_generations','generation','video'],
    ['gallery_music_generations','generation','sound'],
    ['gallery_image_postprocessing','provenance','image'],
    ['gallery_music_videos','provenance','musicVideo'],
    ['gallery_director_films','provenance','film'],
  ]) {
    // This older table has no file signature. Keep its saved composition
    // visible on request, never use it to validate today's media or learn.
    if (kind==='film' && !includeFilmArchive) continue;
    const sound=kind==='sound', media=sound?'audio':kind==='image'?'image':'video';
    const pin=kind==='film'?'':' AND g.signature=i.signature';
    // Both direct registrations below are pinned to the receipt signature.
    const status=sound||kind==='image'?"s.status IN ('ready','idle')":"s.status='ready'";
    const type=sound?recordedSoundType(db):`'${kind}'`;
    for (const row of db.prepare(`SELECT i.id,i.signature,g.${field} AS receipt,${type} AS type
        FROM ${table} g CROSS JOIN images i ON g.image_id=i.id${pin}
        CROSS JOIN sources s ON s.id=i.source_id
        WHERE i.availability='available' AND ${status}
          AND ${galleryMediaTypeSql('i.')}='${media}'
          AND ${ordinary}`).iterate()) {
      if (tested(row)) continue;
      let value;
      try { value=JSON.parse(row.receipt); } catch { continue; }
      if (!value || typeof value!=='object' || Array.isArray(value) || value.creationSource==='test') continue;
      if (evidence?.checkRevisions) evidence.catalog(row);
      // Keep the original receipt intact. Its digest identifies a saved event.
      collect(row.type,row.id,value);
    }
  }
}
