import { SFX_RECIPE } from './comfy-sfx-workflow.mjs';
import { galleryMediaTypeSql } from './gallery-media-types.mjs';
import { galleryLibraryScope } from './gallery-library-scope.mjs';
import { galleryAudioClassification } from './gallery-audio-kind.mjs';
import { revisionKey } from './reminique-evidence.mjs';

// A saved edit can predate the folder's first scan. Admit that version
// only for edit evidence, never general model pairing or inferred parents.
export const recordedEditSource=`(s.status='ready' OR (s.status='idle' AND EXISTS(
  SELECT 1 FROM gallery_image_postprocessing e WHERE e.image_id=i.id AND e.signature=i.signature AND e.provenance<>'')))`;

// `canvas`, the canvas a card is being written on, adds what the other canvases
// made and still use, and leaves out what stands on this one already. Those
// pictures stay out of the library itself.
export function libraryPictures(media='image',{edits=false,canvas=''}={}){
  if(!['image','video','audio'].includes(media))throw new TypeError('Unknown medium');
  const library=galleryLibraryScope({},'i.'),made=canvas&&galleryLibraryScope({origin:'canvas'},'i.');
  const scope=made?{sql:`((${library.sql}) OR (${made.sql}))
    AND i.id NOT IN(SELECT image_id FROM gallery_production_links WHERE work_id=?)`,args:[...library.args,...made.args,canvas]}:library;
  const status=edits&&media==='image'?recordedEditSource:media==='audio'?"s.status IN ('ready','idle')":"s.status='ready'";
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

// Audio transport alone says nothing about the kind of work. Use the
// gallery's current classification and refuse conflicting or test receipts.
function audioScope(db,domain){
  const {hasAudioReceipts,cachedAudioReady,audioKindExpression,recordedAudioKind}=galleryAudioClassification(db);
  if(domain==='sfx'){
    // Effects are saved in the music pipeline. Require positive, current
    // generation evidence. Neither an extension nor "other" proves SFX.
    if(!hasAudioReceipts)return {line:'',where:' AND 0'};
    return {line:`, ${effectDescription} AS line`,where:` AND ${audioKindExpression}='other'`};
  }
  const voice=domain==='voice';
  const other=voice?'music':'voice';
  const conflict=hasAudioReceipts?` AND NOT EXISTS (
    SELECT 1 FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature
      AND CASE WHEN json_valid(g.generation) THEN
         ${effectMarker} OR json_extract(g.generation,'$.kind') IN ('radio','${other}')
         OR json_extract(g.generation,'$.creationSource')='test'
      ELSE 1 END)`:'';
  const receipt=hasAudioReceipts?`(SELECT CASE WHEN json_valid(g.generation) THEN
      CASE WHEN json_extract(g.generation,'$.kind')='voice' AND json_type(g.generation,'$.settings.text')='text'
        THEN json_extract(g.generation,'$.settings.text') ELSE '' END END
      FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature)`:'NULL';
  const line=voice?`, COALESCE(${receipt},CASE WHEN ${cachedAudioReady}
      THEN json_extract(i.metadata,'$.voice.settings.text') END) AS line`:'';
  const kind=`CASE WHEN s.status='idle' THEN ${recordedAudioKind} ELSE ${audioKindExpression} END`;
  return {line,where:` AND ${kind}='${domain}'${conflict}`};
}

// The membership query already checks the current revision. Attach only
// those digests to this exact result, without changing Set/Map consumers.
// A new request, a copied result or another domain must recheck its inputs.
const checkedVersions=new WeakMap();
export function takeSignalVersions(allowed,ids,tests,domain){
  const receipt=checkedVersions.get(allowed);
  if(!receipt)return;
  checkedVersions.delete(allowed);
  if(receipt.ids===ids&&receipt.tests===tests&&receipt.domain===domain)return receipt.versions;
}

// Use the Gallery connection that owns character and production projections.
// Voice lines and SFX descriptions share a per-query token. No text or text
// fingerprint leaves this function. Preserve punctuation and case.
export function pairingSignalIds(db,ids,tests,domain='image',{canvas=''}={}){
  const grouped=domain==='voice'||domain==='sfx',audio=grouped||domain==='music';
  if(!audio&&domain!=='image'&&domain!=='video')throw new TypeError('Unknown choice domain');
  const scope=libraryPictures(audio?'audio':domain,{edits:domain==='image',canvas}),allowed=grouped?new Map():new Set();
  const {where,line}=audio?audioScope(db,domain):{where:'',line:''};
  const rows=db.prepare(`SELECT i.id,i.signature${line} FROM images i JOIN sources s ON s.id=i.source_id
    WHERE i.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}${where}`).iterate(JSON.stringify(ids),...scope.args);
  const groups=new Map(),versions=domain==='image'?null:new Map();
  for(const row of rows){
    const version=tests?.size||versions?revisionKey(row.id,row.signature):undefined;
    if(tests?.size && tests.has(version))continue;
    if(grouped){
      const text=typeof row.line==='string'&&row.line.normalize('NFC').trim().replace(/\s+/gu,' ');
      if(!text)continue;
      if(!groups.has(text))groups.set(text,Symbol());
      allowed.set(row.id,groups.get(text));
    }else allowed.add(row.id);
    if(row.signature)versions?.set(row.id,version);
  }
  if(versions)checkedVersions.set(allowed,{ids,tests,domain,versions});
  return allowed;
}
