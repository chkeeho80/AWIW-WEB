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

// Audio transport alone says nothing about the kind of work. Use the
// gallery's current classification and refuse conflicting or test receipts.
function audioScope(db,domain){
  const {hasAudioReceipts,cachedAudioReady,audioKindExpression}=galleryAudioClassification(db);
  const voice=domain==='voice';
  const other=voice?'music':'voice';
  const conflict=hasAudioReceipts?` AND NOT EXISTS (
    SELECT 1 FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature
      AND CASE WHEN json_valid(g.generation) THEN
         json_extract(g.generation,'$.kind') IN ('sfx','effect','radio','${other}')
         OR json_extract(g.generation,'$.creationSource')='test'
         OR json_extract(g.generation,'$.recipeId')='stable-audio-3-sfx'
         OR json_extract(g.generation,'$.settings.recipeId')='stable-audio-3-sfx'
      ELSE 1 END)`:'';
  const receipt=hasAudioReceipts?`(SELECT CASE WHEN json_valid(g.generation) THEN
      CASE WHEN json_extract(g.generation,'$.kind')='voice' AND json_type(g.generation,'$.settings.text')='text'
        THEN json_extract(g.generation,'$.settings.text') ELSE '' END END
      FROM gallery_music_generations g WHERE g.image_id=i.id AND g.signature=i.signature)`:'NULL';
  const line=voice?`, COALESCE(${receipt},CASE WHEN ${cachedAudioReady}
      THEN json_extract(i.metadata,'$.voice.settings.text') END) AS line`:'';
  return {line,where:` AND ${audioKindExpression}='${domain}'${conflict}`};
}

// Use the Gallery connection that owns character and production projections.
// Voice IDs carry a per-query group token. Neither text nor a persistent text
// fingerprint leaves this function. Preserve punctuation and case.
export function pairingSignalIds(db,ids,tests,domain='image'){
  const voice=domain==='voice',audio=voice||domain==='music';
  if(!audio&&domain!=='image'&&domain!=='video')throw new TypeError('Unknown choice domain');
  const scope=libraryPictures(audio?'audio':domain),allowed=voice?new Map():new Set();
  const {where,line}=audio?audioScope(db,domain):{where:'',line:''};
  const rows=db.prepare(`SELECT i.id,i.signature${line} FROM images i JOIN sources s ON s.id=i.source_id
    WHERE i.id IN (SELECT value FROM json_each(?)) AND ${scope.sql}${where}`).iterate(JSON.stringify(ids),...scope.args);
  const groups=new Map();
  for(const row of rows){
    if(tests?.has(revisionKey(row.id,row.signature)))continue;
    if(!voice){allowed.add(row.id);continue;}
    const text=typeof row.line==='string'&&row.line.normalize('NFC').trim().replace(/\s+/gu,' ');
    if(!text)continue;
    if(!groups.has(text))groups.set(text,Symbol());
    allowed.set(row.id,groups.get(text));
  }
  return allowed;
}
