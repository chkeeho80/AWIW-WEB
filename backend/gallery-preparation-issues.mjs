import { galleryMediaTypeSql } from './gallery-media-types.mjs';

export const THUMBNAIL_BUFFER_LIMIT=64*1024*1024;
export const THUMBNAIL_INPUT_LIMIT=512*1024*1024;
export const THUMBNAIL_OUTPUT_LIMIT=2*1024*1024;
export const THUMBNAIL_PIXEL_LIMIT=100000000;

// A resource bound is an intentional omission, not evidence of a damaged file.
// Keep this list narrow: decoder errors and disk/permission errors are failures.
export function classifyPreparationIssue(stage,error){
  const message=String(error?.message||error||'The preparation task did not complete.');
  if(['metadata','thumbnails'].includes(stage)&&['video-tool-unavailable','video-input-limit','video-pixel-limit','video-process-timeout','video-metadata-limit','video-output-limit'].includes(error?.reasonCode))return{status:'skipped',reasonCode:error.reasonCode,error:message,...(error.limitBytes?{limitBytes:error.limitBytes}:{})};
  if(stage==='metadata'&&error?.reasonCode==='metadata-unsupported')return{status:'skipped',reasonCode:'metadata-unsupported',error:message};
  if(stage==='thumbnails'){
    if(error?.reasonCode==='thumbnail-input-limit'||message==='This original exceeds the thumbnail input limit. Open the original image instead.')return{status:'skipped',reasonCode:'thumbnail-input-limit',error:message,limitBytes:error?.limitBytes??THUMBNAIL_BUFFER_LIMIT};
    if(error?.reasonCode==='thumbnail-output-limit'||message==='The thumbnail exceeds its cache limit.')return{status:'skipped',reasonCode:'thumbnail-output-limit',error:message,limitBytes:THUMBNAIL_OUTPUT_LIMIT};
    if(error?.reasonCode==='thumbnail-pixel-limit'||/^Input image exceeds pixel limit\.?$/i.test(message))return{status:'skipped',reasonCode:'thumbnail-pixel-limit',error:message};
  }
  const reasonCode=['EACCES','EPERM'].includes(error?.code)?'permission-denied':error?.code==='ENOENT'?'file-unavailable':error?.statusCode===409&&/changed/i.test(message)?'file-changed':stage==='metadata'?'metadata-read-failed':stage==='search'?'search-index-failed':'thumbnail-failed';
  return{status:'failed',reasonCode,error:message};
}

export function createGalleryPreparationIssues(db){
  const columns=new Set(db.prepare('PRAGMA table_info(preparation)').all().map(c=>c.name));
  for(const name of ['metadata_error','thumbnail_error','metadata_reason','thumbnail_reason'])if(!columns.has(name))db.exec(`ALTER TABLE preparation ADD COLUMN ${name} TEXT NOT NULL DEFAULT ''`);
  if(!columns.has('thumbnail_limit_bytes'))db.exec('ALTER TABLE preparation ADD COLUMN thumbnail_limit_bytes INTEGER');
  db.exec('CREATE INDEX IF NOT EXISTS preparation_image_status ON preparation(image_id,signature,metadata_state,thumbnail_state)');
  const writeMetadata=db.prepare('UPDATE preparation SET metadata_state=?,metadata_error=?,metadata_reason=? WHERE image_id=? AND signature=?');
  const writeThumbnail=db.prepare('UPDATE preparation SET thumbnail_state=?,thumbnail_error=?,thumbnail_reason=?,thumbnail_limit_bytes=? WHERE image_id=? AND signature=?');
  function record(id,signature,stage,error){
    const issue=classifyPreparationIssue(stage,error);
    if(stage==='metadata')writeMetadata.run(issue.status,issue.error,issue.reasonCode,id,signature);
    else writeThumbnail.run(issue.status,issue.error,issue.reasonCode,issue.limitBytes??null,id,signature);
    return issue;
  }
  // Only inspect outstanding legacy errors. Do not reparse cached metadata or
  // queue successful assets again, and never remove originals or previews.
  for(const r of db.prepare("SELECT image_id,signature,metadata_state,thumbnail_state,error,metadata_error,thumbnail_error FROM preparation WHERE (metadata_state='failed' AND metadata_error='') OR (thumbnail_state='failed' AND thumbnail_error='')").all()){
    if(r.metadata_state==='failed'&&!r.metadata_error)record(r.image_id,r.signature,'metadata',r.error||'The metadata task did not complete.');
    if(r.thumbnail_state==='failed'&&!r.thumbnail_error)record(r.image_id,r.signature,'thumbnails',r.error||'The thumbnail task did not complete.');
  }
  // The old reader buffered compressed originals and skipped files over 64 MiB.
  // Retry only omissions newly supported by the file-backed renderer. Existing
  // ready thumbnails, metadata and genuine decode failures stay untouched.
  db.prepare(`UPDATE preparation SET thumbnail_state='pending',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL,error=''
    WHERE thumbnail_state='skipped' AND image_id IN (
      SELECT i.id FROM images i WHERE i.signature=preparation.signature AND i.availability='available' AND i.size<=?
        AND (i.width<=0 OR i.height<=0 OR i.width*1.0*i.height<=?)
    ) AND ((thumbnail_reason='thumbnail-input-limit' AND COALESCE(thumbnail_limit_bytes,0)<?)
      OR (thumbnail_reason='thumbnail-pixel-limit' AND image_id IN (SELECT id FROM images WHERE width>0 AND height>0 AND width*1.0*height<=?)))`
  ).run(THUMBNAIL_INPUT_LIMIT,THUMBNAIL_PIXEL_LIMIT,THUMBNAIL_INPUT_LIMIT,THUMBNAIL_PIXEL_LIMIT);
  function list({sourceId,mediaType,offset=0,limit=50}={}){
    // '+i.source_id': start from the few problem rows, not from every picture of the folder (a big folder took a second).
    const scopedMedia=['image','video','audio'].includes(mediaType),scope=(sourceId?' AND +i.source_id=?':'')+(scopedMedia?` AND ${galleryMediaTypeSql('i.')}=?`:''),args=[...(sourceId?[sourceId]:[]),...(scopedMedia?[mediaType]:[])];
    const projection="i.id AS assetId,i.file,i.relative_path AS relativePath,i.source_id AS sourceId,s.name AS sourceName,i.size";
    const preparationJoin='FROM preparation p JOIN images i ON i.id=p.image_id JOIN sources s ON s.id=i.source_id';
    const sql=`SELECT ${projection},'metadata' AS stage,p.metadata_state AS status,p.metadata_reason AS reasonCode,p.metadata_error AS error,NULL AS limitBytes ${preparationJoin} WHERE p.metadata_state IN ('failed','skipped') AND i.availability='available'${scope}
      UNION ALL SELECT ${projection},'thumbnails' AS stage,p.thumbnail_state AS status,p.thumbnail_reason AS reasonCode,p.thumbnail_error AS error,p.thumbnail_limit_bytes AS limitBytes ${preparationJoin} WHERE p.thumbnail_state IN ('failed','skipped') AND i.availability='available'${scope}
      UNION ALL SELECT ${projection},'search' AS stage,q.state AS status,'search-index-failed' AS reasonCode,q.error AS error,NULL AS limitBytes FROM gallery_search_queue q JOIN images i ON i.id=q.image_id JOIN sources s ON s.id=i.source_id WHERE q.state='failed' AND i.availability='available'${scope}
      UNION ALL SELECT ${projection},'relations' AS stage,q.state AS status,'relations-index-failed' AS reasonCode,q.error AS error,NULL AS limitBytes FROM gallery_relation_queue q JOIN images i ON i.id=q.image_id JOIN sources s ON s.id=i.source_id WHERE q.state='failed' AND i.availability='available'${scope}`;
    const bindings=[...args,...args,...args,...args],total=db.prepare(`SELECT COUNT(*) AS n FROM (${sql})`).get(...bindings).n;
    const items=db.prepare(`SELECT * FROM (${sql}) ORDER BY sourceName COLLATE NOCASE,relativePath COLLATE NOCASE,assetId,stage LIMIT ? OFFSET ?`).all(...bindings,limit,offset).map(r=>{const item={...r,id:`${r.assetId}:${r.stage}`};if(item.limitBytes===null)delete item.limitBytes;return item;});
    return{items,total,offset,limit};
  }
  return{record,list};
}
