import { SFX_RECIPE } from './comfy-sfx-workflow.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryLibraryScope } from './gallery-library-scope.mjs';
import { galleryAudioClassification } from './gallery-audio-kind.mjs';
import { GALLERY_RELATIONS_REVISION } from './gallery-relations-index.mjs';
import { galleryMetadataRevisionSql } from './gallery-metadata.mjs';
import { revisionKey } from './reminique-evidence.mjs';

// A saved edit can predate the folder's first scan. Admit that version
// only for edit evidence, never general model pairing or inferred parents.
/** A folder whose pictures are known. Each start of the app goes through a large one again for minutes, and what was known stays true meanwhile. */
export const openSource="s.status IN ('ready','scanning')";
export const recordedEditSource=`(${openSource} OR (s.status='idle' AND EXISTS(
  SELECT 1 FROM gallery_image_postprocessing e WHERE e.image_id=i.id AND e.signature=i.signature AND e.provenance<>'')))`;

// `canvas`, the canvas a card is being written on, adds what the other canvases
// made and still use, and leaves out what stands on this one already. Those
// pictures stay out of the library itself.
export function libraryPictures(media='image',{edits=false,canvas=''}={}){
  if(!['image','video','audio'].includes(media))throw new TypeError('Unknown medium');
  const library=galleryLibraryScope({},'i.'),made=canvas&&galleryLibraryScope({origin:'canvas'},'i.');
  const scope=made?{sql:`((${library.sql}) OR (${made.sql}))
    AND i.id NOT IN(SELECT image_id FROM gallery_production_links WHERE work_id=?)`,args:[...library.args,...made.args,canvas]}:library;
  const status=edits&&media==='image'?recordedEditSource:media==='audio'?"s.status IN ('ready','scanning','idle')":openSource;
  return {sql:`i.availability='available' AND ${status} AND ${galleryMediaTypeSql('i.')}='${media}'
    AND ${scope.sql}`,args:scope.args};
}

const recipe=`'${SFX_RECIPE}'`;
const effectMarker=`COALESCE(json_extract(g.generation,'$.kind'),'') IN ('sfx','effect')
  OR COALESCE(json_extract(g.generation,'$.recipeId'),'')=${recipe}
  OR COALESCE(json_extract(g.generation,'$.settings.recipeId'),'')=${recipe}`;
const effectDescription=`(SELECT CASE WHEN json_valid(g.generation) THEN
  CASE WHEN COALESCE(json_extract(g.generation,'$.kind'),'music') IN ('music','sfx','effect')
    AND COALESCE(json_extract(g.generation,'$.creationSource'),'')<>'test'
    AND COALESCE(json_extract(g.generation,'$.recipeId'),${recipe})=${recipe}
    AND COALESCE(json_extract(g.generation,'$.settings.recipeId'),${recipe})=${recipe}
    AND (${effectMarker})
    AND json_type(g.generation,'$.settings.style')='text'
    AND json_type(g.generation,'$.settings.text') IS NULL
    AND json_type(g.generation,'$.settings.lyrics') IS NULL
  THEN json_extract(g.generation,'$.settings.style') END END
  FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature)`;

// A saved audio receipt and a catalog comparison must use the same evidence.
// A stale audio tag can veto an effect, but cannot supply a missing recipe.
export function recordedSoundType(db) {
  const {audioKindExpression,recordedAudioKind}=galleryAudioClassification(db);
  return `CASE WHEN json_valid(g.generation) THEN CASE
    WHEN ${effectMarker} THEN CASE WHEN ${audioKindExpression}='other' AND trim(${effectDescription})<>''
      THEN 'sfx' ELSE 'audio' END
    WHEN ${recordedAudioKind} IN ('voice','radio') THEN 'sound'
    WHEN COALESCE(json_extract(g.generation,'$.kind'),'music')='music'
      AND ${recordedAudioKind}='music' THEN 'sound'
    ELSE 'audio' END END`;
}

/** Which of these the library shows: nothing of a character, a canvas or a test. Uses the Gallery connection, which owns those links. */
export function shownPictures(db,ids,tests,{canvas=''}={}){
  const scope=libraryPictures('image',{edits:true,canvas}),allowed=new Set();
  const rows=db.prepare(`SELECT i.id,i.signature FROM images i JOIN sources s ON s.id=i.source_id
    WHERE i.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}`).iterate(JSON.stringify(ids),...scope.args);
  for(const row of rows)if(!tests?.size||!tests.has(revisionKey(row.id,row.signature)))allowed.add(row.id);
  return allowed;
}

// Only pictures whose current relation documents are ready. Bind the library parameters before the exclusions.
export function pairingScope(excluded,options) {
  const scope=libraryPictures('image',options);
  return {sql:`${scope.sql}
    AND i.metadata_signature=i.signature AND i.metadata_revision=${galleryMetadataRevisionSql('i.')}
    AND d.revision=${GALLERY_RELATIONS_REVISION} AND d.signature=i.signature AND d.metadata_revision=i.metadata_revision
    AND NOT EXISTS(SELECT 1 FROM gallery_relation_queue q WHERE q.image_id=i.id)
    AND i.id NOT IN (SELECT value FROM json_each(?))`,args:[...scope.args,JSON.stringify([...excluded])]};
}
