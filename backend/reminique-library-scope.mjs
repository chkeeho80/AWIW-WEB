import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryLibraryScope } from './gallery-library-scope.mjs';
import { galleryAudioClassification } from './gallery-audio-kind.mjs';
import { revisionKey } from './reminique-evidence.mjs';

// Reproducible evidence requires a completed scan, even if the gallery
// can already display a cached thumbnail while the source is refreshing.
export function libraryPictures(media='image'){
  if(!['image','video','audio'].includes(media))throw new TypeError('Unknown medium');
  const scope=galleryLibraryScope({},'i.');
  return {sql:`i.availability='available' AND s.status='ready' AND ${galleryMediaTypeSql('i.')}='${media}'
    AND ${scope.sql}`,args:scope.args};
}

// File extensions and the audio transport cannot establish that a clip is a
// song. Only a gallery music classification is admissible. Also reject a
// conflicting explicit effect or test receipt even with cached song tags.
function musicOnly(db){
  const {hasAudioReceipts,audioKindExpression}=galleryAudioClassification(db);
  const conflict=hasAudioReceipts?` AND NOT EXISTS (
    SELECT 1 FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature
      AND CASE WHEN json_valid(g.generation) THEN
         json_extract(g.generation,'$.kind') IN ('sfx','effect','voice','radio')
         OR json_extract(g.generation,'$.creationSource')='test'
         OR json_extract(g.generation,'$.recipeId')='stable-audio-3-sfx'
         OR json_extract(g.generation,'$.settings.recipeId')='stable-audio-3-sfx'
      ELSE 1 END)`:'';
  return ` AND ${audioKindExpression}='music'${conflict}`;
}

// Use the Gallery connection that owns character and production projections.
export function pairingSignalIds(db,ids,tests,domain='image'){
  const music=domain==='music';
  if(!music&&domain!=='image'&&domain!=='video')throw new TypeError('Unknown choice domain');
  const scope=libraryPictures(music?'audio':domain),allowed=new Set();
  const rows=db.prepare(`SELECT i.id,i.signature FROM images i JOIN sources s ON s.id=i.source_id
    WHERE i.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}${music?musicOnly(db):''}`).iterate(JSON.stringify(ids),...scope.args);
  for(const row of rows)if(!tests?.size||!tests.has(revisionKey(row.id,row.signature)))allowed.add(row.id);
  return allowed;
}
