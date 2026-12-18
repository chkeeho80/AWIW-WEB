// Moving and deleting library files with their records, under leases so nothing else touches them meanwhile.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { constants, promises as fs } from 'node:fs';
import { galleryAssetSummary as dto } from './gallery-records.mjs';
import { fileIdentity as identity, containsPath as inside, relativeKey as relativeKeyOf, fileSignature as signature, pathKey as key } from './file-paths.mjs';
import path from 'node:path';
import { failure, json } from './gallery-common.mjs';

export function createGalleryFileOperations({cacheDir,cacheFile,checked,clearPreparationTimer,clearProgressTimer,db,deletionSources,metadataJobs,openFile,preparationProgress,productionLinks,publishMetadata,queries,readOpenedMetadata,removingSources,row,scanSource,scans,schedulePreparation,scheduleRelations,scheduleSearch,source,thumbName,thumbnailJobSources,thumbnailJobs,thumbnailRequests,validateRoot,live}){
  function assertFileOperation(id){
    // Stop rejects new work, but a leased file operation must still be able to
    // commit or roll back filesystem changes before the catalog is disposed.
    if(live.catalogDisposed||live.closed&&![...deletionSources.values()].some(entry=>!entry.released&&entry.snapshots.has(id)))throw failure(503,'Gallery is closed.');
  }
  function getDeletionAsset(id){
    assertFileOperation(id);const r=row(id),full=path.resolve(r.source_path,r.relative_path);
    if(!inside(r.source_path,full)||key(full)===key(r.source_path))throw failure(409,'The recorded image path is outside its Gallery folder.');
    return{id,kind:'image',sourceId:r.source_id,path:full,name:r.file,signature:r.signature,root:r.source_path,rootIdentity:r.source_identity,availability:dto(r).availability};
  }
  async function refreshDeletionAsset(id){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const before=getDeletionAsset(id),r=row(id),entry=deletionSources.get(r.source_id),snapshot=entry?.snapshots.get(id);
    if(!snapshot||entry.released)throw failure(409,'The image needs a file-operation lease before refreshing.');
    const assertSnapshot=()=>{
      if(live.closed)throw failure(503,'Gallery is closed.');
      const current=getDeletionAsset(id);
      if(deletionSources.get(r.source_id)!==entry||entry.released||entry.snapshots.get(id)!==snapshot||
        ['sourceId','path','root','rootIdentity','signature','availability'].some(field=>current[field]!==before[field]||snapshot[field]!==before[field]))throw failure(409,'The indexed image changed while refreshing the file operation.');
      if(current.availability!=='available')throw failure(409,'Verify the Gallery folder before changing this file.');
    };
    assertSnapshot();
    const indexedIdentity=r.signature.split(':');
    if(indexedIdentity.length!==5)throw failure(409,'The indexed file identity is invalid. Rescan its folder.');
    const opened=await openFile(r,{revision:false});
    try{
      const info=await opened.handle.stat({bigint:true}),nextSignature=signature(info);
      if(identity(info)!==indexedIdentity.slice(0,2).join(':'))throw failure(409,'The indexed file was replaced. Rescan its folder before deleting.');
      const current={...r,signature:nextSignature};
      const needsMetadata=nextSignature!==r.signature;
      // Read under the caller's existing lease. Publish nothing until the
      // current file, path and catalog binding agree after metadata preparation.
      const metadata=needsMetadata?await readOpenedMetadata(current,opened):null;
      const full=await checked({path:r.source_path,identity:r.source_identity},r.relative_path),pathInfo=await fs.lstat(full,{bigint:true});
      if(!pathInfo.isFile()||pathInfo.isSymbolicLink()||signature(pathInfo)!==nextSignature||signature(await opened.handle.stat({bigint:true}))!==nextSignature)throw failure(409,'The image changed while refreshing its metadata.');
      await validateRoot({path:r.source_path,identity:r.source_identity});
      if(signature(await fs.lstat(full,{bigint:true}))!==nextSignature||signature(await opened.handle.stat({bigint:true}))!==nextSignature)throw failure(409,'The image changed before refreshing its metadata could be saved.');
      assertSnapshot();
      if(needsMetadata){
        db.exec('BEGIN IMMEDIATE');
        try{
          const updated=db.prepare("UPDATE images SET size=?,modified=?,signature=?,availability='available' WHERE id=? AND source_id=? AND signature=?").run(Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),nextSignature,id,r.source_id,r.signature);
          if(updated.changes!==1)throw failure(409,'The indexed image changed while refreshing its metadata.');
          db.prepare("INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,metadata_state=excluded.metadata_state,thumbnail_state=excluded.thumbnail_state,error='',metadata_error='',metadata_reason='',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL").run(id,r.source_id,nextSignature,'pending',r.thumbnail_signature===nextSignature?'ready':'pending');
          publishMetadata(current,metadata);db.exec('COMMIT');
        }catch(error){db.exec('ROLLBACK');throw error;}
        queries.invalidateFolders();scheduleSearch();scheduleRelations();
      }
      const refreshed=getDeletionAsset(id);entry.snapshots.set(id,refreshed);return refreshed;
    }finally{await opened.handle.close();}
  }
  async function acquireGalleryLease(ids,{sourceIds=[],missingRecords=false}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const snapshots=new Map([...new Set(ids)].map(id=>[id,getDeletionAsset(id)])),sources=[...new Set([...sourceIds,...[...snapshots.values()].map(a=>a.sourceId)])];
    for(const sourceId of sources){const s=source(sourceId);if(removingSources.has(sourceId)||deletionSources.has(sourceId))throw failure(409,'This Gallery folder has an active file operation.');if(missingRecords&&(!['ready','paused'].includes(s.status)||scans.has(sourceId)))throw failure(409,'Only confirmed missing files can have their records removed. Scan the Gallery folder first.');}
    let finish;const finished=new Promise(resolve=>{finish=resolve;});
    const entries=sources.map(sourceId=>{const entry={snapshots,released:false,rescan:false,finished};deletionSources.set(sourceId,entry);clearProgressTimer(sourceId);return[sourceId,entry];});clearPreparationTimer();
    if(live.searchTimer){clearImmediate(live.searchTimer);live.searchTimer=null;}if(live.relationTimer){clearTimeout(live.relationTimer);live.relationTimer=null;}
    const release=()=>{
      const released=[];
      for(const [sourceId,entry] of entries){if(entry.released)continue;entry.released=true;if(deletionSources.get(sourceId)===entry)deletionSources.delete(sourceId);released.push([sourceId,entry]);}
      finish();
      for(const [sourceId,entry] of released){if(live.closed)continue;if(entry.rescan&&!source(sourceId).paused)void scanSource(sourceId,{trigger:'file-action'}).catch(()=>{});preparationProgress(sourceId,true);}
      if(!live.closed){schedulePreparation();scheduleSearch();scheduleRelations();}
    };
    try{
      for(const [sourceId,entry] of entries){const scan=scans.get(sourceId);if(scan){entry.rescan=true;scan.cancel=true;await scan.promise;}}
      await live.preparing;
      await Promise.allSettled([...metadataJobs].filter(([,target])=>sources.includes(target)).map(([task])=>task));
      await Promise.allSettled([...thumbnailRequests].filter(([,target])=>sources.includes(target)).map(([task])=>task));
      await Promise.allSettled([...thumbnailJobs].filter(([name])=>sources.includes(thumbnailJobSources.get(name))).map(([,task])=>task));
      await live.searching;await live.relating;
      for(const [id,before] of snapshots){const current=getDeletionAsset(id);
        if(current.path!==before.path||current.signature!==before.signature)throw failure(409,'The image changed while preparing the file operation.');
        if(missingRecords?current.availability!=='missing':current.availability!=='available')throw failure(409,missingRecords?'Only confirmed missing files can have their records removed. Scan the Gallery folder first.':'Verify the Gallery folder before changing this file.');}
      for(const sourceId of sources)await validateRoot(source(sourceId));return release;
    }catch(cause){release();throw cause;}
  }
  const acquireAssetLease=(ids,{sourceIds=[]}={})=>acquireGalleryLease(ids,{sourceIds});
  const acquireDeletionLease=id=>acquireAssetLease([id]);
  async function removeImageRecord(id){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const before=getDeletionAsset(id);
    if(before.availability!=='missing')throw failure(409,'Only confirmed missing files can have their records removed. Scan the Gallery folder first.');
    const release=await acquireGalleryLease([id],{missingRecords:true});
    try{
      const s=source(before.sourceId);
      const assertUnchanged=()=>{
        if(live.closed)throw failure(503,'Gallery is closed.');
        const current=getDeletionAsset(id);
        if(['sourceId','path','root','rootIdentity','signature','availability'].some(field=>current[field]!==before[field])||!['ready','paused'].includes(source(before.sourceId).status))throw failure(409,'The indexed file changed. Reload its details before removing its record.');
      };
      const assertAbsent=async()=>{
        await validateRoot(s);
        // A genuinely absent subfolder is valid. Access failures and redirected
        // parents are not proof that the original file is missing.
        let parent=s.path;
        for(const part of path.relative(s.path,path.dirname(before.path)).split(path.sep).filter(Boolean)){
          parent=path.join(parent,part);
          try{const info=await fs.lstat(parent);if(!info.isDirectory()||info.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
          catch(cause){if(cause.code==='ENOENT')break;throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
        }
        try{await fs.lstat(before.path);}
        catch(cause){if(cause.code==='ENOENT')return;throw failure(409,'The file location cannot be verified. Scan the Gallery folder again.');}
        throw failure(409,'The file exists again. Scan the Gallery folder to restore it to the library.');
      };
      assertUnchanged();await assertAbsent();await assertAbsent();assertUnchanged();
      // Only catalog rows are removed. Foreign keys also remove this asset's
      // search, collections, preparation and provenance projections. Originals,
      // companion files and cached previews are never changed by this action.
      db.prepare('DELETE FROM images WHERE id=?').run(id);
      queries.invalidateFolders();
      return{removed:true,id};
    }finally{release();}
  }
  function assertMoveDestination({sourceId,path:target,id}){
    if(live.catalogDisposed)throw failure(503,'Gallery is closed.');
    const s=source(sourceId);if(!inside(s.path,target)||key(s.path)===key(target))throw failure(409,'The destination is outside its registered Gallery folder.');
    const relative=path.relative(s.path,target),relativeKey=relativeKeyOf(relative);
    if(db.prepare('SELECT id FROM images WHERE source_id=? AND relative_key=? AND id<>?').get(sourceId,relativeKey,id))throw failure(409,'The destination already has a saved Gallery record. Choose another folder.');
  }
  function getMoveReceipt(operationId){if(live.catalogDisposed)throw failure(503,'Gallery is closed.');const receipt=db.prepare('SELECT result FROM gallery_move_receipts WHERE operation_id=?').get(operationId);return receipt?json(receipt.result):null;}
  async function commitMove({id,operationId,sourceId,path:target,previousPath,signature:expectedSignature}){
    assertFileOperation(id);const receipt=getMoveReceipt(operationId);if(receipt){if(receipt.id!==id)throw failure(409,'The move operation identity was reused.');return receipt;}
    const r=row(id),entry=deletionSources.get(r.source_id),snapshot=entry?.snapshots.get(id),destination=source(sourceId);
    if(!snapshot||!deletionSources.has(sourceId))throw failure(409,'The source and destination need a file-operation lease.');
    if(key(path.join(r.source_path,r.relative_path))!==key(previousPath))throw failure(409,'The indexed image location changed.');
    assertMoveDestination({sourceId,path:target,id});await validateRoot(destination);
    let parent=path.dirname(target);while(true){const stat=await fs.lstat(parent);if(!stat.isDirectory()||stat.isSymbolicLink())throw failure(409,'The destination folder changed.');if(parent===path.dirname(parent))break;parent=path.dirname(parent);}
    const info=await fs.lstat(target,{bigint:true}),nextSignature=signature(info);
    if(!info.isFile()||info.isSymbolicLink()||nextSignature!==expectedSignature||key(await fs.realpath(target))!==key(target))throw failure(409,'The moved image changed before indexing.');
    // Image IDs are stable. Copy the small cached thumbnail to its new file revision,
    // while leaving the old cache intact until the metadata transaction succeeds.
    let thumbnailSignature=r.thumbnail_signature;
    if(r.thumbnail_signature===r.signature){
      const cached=await cacheFile(thumbName(r,r.signature));
      if(cached){await cached.handle.close();const next=path.join(cacheDir,thumbName(r,nextSignature));if(next!==path.join(cacheDir,thumbName(r,r.signature)))await fs.copyFile(path.join(cacheDir,thumbName(r,r.signature)),next,constants.COPYFILE_EXCL).catch(e=>{if(e.code!=='EEXIST')throw e;});thumbnailSignature=nextSignature;}else thumbnailSignature='';
    }
    if(signature(await fs.lstat(target,{bigint:true}))!==nextSignature)throw failure(409,'The moved image changed during cache preparation.');
    const relative=path.relative(destination.path,target),relativeKey=relativeKeyOf(relative),result={kind:'image',id,sourceId,path:target,availability:'available'};
    assertFileOperation(id);
    db.exec('BEGIN IMMEDIATE');try{
      db.prepare("UPDATE images SET source_id=?,relative_path=?,relative_key=?,file=?,folder=?,size=?,modified=?,signature=?,metadata_signature=?,thumbnail_signature=?,availability='available' WHERE id=?").run(sourceId,relative,relativeKey,path.basename(target),path.dirname(relative)==='.'?'':path.dirname(relative),Number(info.size),new Date(Number(info.mtimeMs)).toISOString(),nextSignature,r.metadata_signature===r.signature?nextSignature:r.metadata_signature,thumbnailSignature,id);
      db.prepare('UPDATE preparation SET source_id=?,signature=? WHERE image_id=?').run(sourceId,nextSignature,id);
      db.prepare('UPDATE gallery_video_generations SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      db.prepare('UPDATE gallery_music_generations SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      db.prepare('UPDATE gallery_music_videos SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      // An HDR picture keeps its saved preview and edit settings when it moves (the preview stays where it was saved).
      db.prepare('UPDATE gallery_image_postprocessing SET signature=? WHERE image_id=? AND signature=?').run(nextSignature,id,r.signature);
      productionLinks.moveSignature(id,r.signature,nextSignature);
      db.prepare('INSERT INTO gallery_move_receipts VALUES(?,?,?)').run(operationId,id,JSON.stringify(result));db.exec('COMMIT');
    }catch(error){db.exec('ROLLBACK');throw error;}
    queries.invalidateFolders();return result;
  }
  function getDeletionReceipt(operationId){
    if(live.catalogDisposed)throw failure(503,'Gallery is closed.');const receipt=db.prepare('SELECT result FROM gallery_deletion_receipts WHERE operation_id=?').get(operationId);
    return receipt?json(receipt.result):null;
  }
  async function commitDeletion({id,deleteMetadata,operationId}={}){
    assertFileOperation(id);
    if(typeof deleteMetadata!=='boolean'||typeof operationId!=='string'||!operationId||operationId.length>200)throw failure(400,'Provide a deletion operation and metadata choice.');
    const receipt=db.prepare('SELECT * FROM gallery_deletion_receipts WHERE operation_id=?').get(operationId);
    if(receipt){if(receipt.image_id!==id||receipt.delete_metadata!==Number(deleteMetadata))throw failure(409,'The deletion operation identity was reused.');return json(receipt.result);}
    const current=getDeletionAsset(id),entry=deletionSources.get(current.sourceId);
    const snapshot=entry?.snapshots.get(id);if(!snapshot)throw failure(409,'The image needs a deletion lease.');
    if(current.path!==snapshot.path||current.signature!==snapshot.signature)throw failure(409,'The indexed image changed during deletion.');
    const s=source(current.sourceId);await validateRoot(s);
    let parent=s.path;
    for(const part of path.relative(s.path,path.dirname(current.path)).split(path.sep).filter(Boolean)){
      parent=path.join(parent,part);try{const info=await fs.lstat(parent);if(!info.isDirectory()||info.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(409,'The deleted image location changed.');}catch(cause){if(cause.code==='ENOENT')break;throw cause;}
    }
    const absent=async()=>{try{await fs.lstat(current.path);}catch(cause){if(cause.code==='ENOENT')return;throw failure(409,'The deleted image location cannot be verified.');}throw failure(409,'The image file still exists or was replaced.');};
    await absent();await validateRoot(s);await absent();assertFileOperation(id);
    const r=row(id),result={kind:'image',id,recordRemoved:deleteMetadata,availability:deleteMetadata?'removed':'missing'};
    if(deleteMetadata)for(const sig of new Set([r.signature,r.thumbnail_signature].filter(Boolean))){const name=thumbName(r,sig),cached=await cacheFile(name);if(cached){await cached.handle.close();await fs.unlink(path.join(cacheDir,name));}}
    // Cache I/O yields; prove the original has not reappeared before committing.
    await validateRoot(s);await absent();assertFileOperation(id);
    db.exec('BEGIN IMMEDIATE');try{
      if(deleteMetadata)db.prepare('DELETE FROM images WHERE id=?').run(id);
      else{db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(id);db.prepare('DELETE FROM preparation WHERE image_id=?').run(id);}
      db.prepare('INSERT INTO gallery_deletion_receipts VALUES(?,?,?,?)').run(operationId,id,Number(deleteMetadata),JSON.stringify(result));db.exec('COMMIT');
    }catch(cause){db.exec('ROLLBACK');throw cause;}
    queries.invalidateFolders();return result;
  }
  return{get getDeletionAsset(){return getDeletionAsset;},get refreshDeletionAsset(){return refreshDeletionAsset;},get acquireDeletionLease(){return acquireDeletionLease;},get acquireAssetLease(){return acquireAssetLease;},get assertMoveDestination(){return assertMoveDestination;},get commitMove(){return commitMove;},get getMoveReceipt(){return getMoveReceipt;},get commitDeletion(){return commitDeletion;},get getDeletionReceipt(){return getDeletionReceipt;},get removeImageRecord(){return removeImageRecord;}};
}
