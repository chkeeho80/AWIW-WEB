import {parentPort,workerData} from 'node:worker_threads';
import {DatabaseSync} from 'node:sqlite';
import {dirname} from 'node:path';
import {createActivityStore} from './activity-store.mjs';
import {createGalleryQueries} from './gallery-queries.mjs';
import {createGalleryPresenceQuery} from './gallery-presence.mjs';
import {galleryMetadataRevisionSql} from './gallery-metadata.mjs';
import {createGalleryFacetRevision} from './gallery-facet-revision.mjs';

let clock=Date.now(),read,db,characterIds='[]';
if(workerData.kind==='activity'){
  const store=await createActivityStore({dataDir:dirname(workerData.filename),readOnly:true,ownerStartedAt:workerData.ownerStartedAt,clock:()=>clock});
  read=payload=>{clock=payload.now;return store.list(payload.query);};
}else if(workerData.kind==='gallery-facets'){
  db=new DatabaseSync(workerData.filename,{readOnly:true});db.exec('PRAGMA busy_timeout=1000');
  const queries=createGalleryQueries({db,presenceIndex:{query:createGalleryPresenceQuery(galleryMetadataRevisionSql)},facetRevision:createGalleryFacetRevision(db,{readOnly:true})});
  db.function('awiw_gallery_character_ids',()=>characterIds);
  read=payload=>{
    if(characterIds!==payload.characterIds){characterIds=payload.characterIds;queries.invalidateFolders();}
    db.exec('BEGIN');try{const value=queries.listFacets(payload.query);db.exec('COMMIT');return value;}catch(cause){db.exec('ROLLBACK');throw cause;}
  };
}else throw new Error('Unsupported catalog reader.');
parentPort.on('message',message=>{
  try{parentPort.postMessage({id:message.id,result:read(message.payload)});}
  catch(cause){parentPort.postMessage({id:message.id,error:{statusCode:cause.statusCode||503,message:cause.statusCode?cause.message:'The catalog could not be read.'}});}
});
