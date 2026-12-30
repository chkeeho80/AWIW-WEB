// Opens library files safely: originals, previews (HDR), thumbnails and sound waveforms.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { audioThumbnail } from './gallery-audio.mjs';
import { constants, promises as fs } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { fileIdentity as identity, containsPath as inside, fileSignature as signature, pathKey as key } from './file-paths.mjs';
import { isAudio, isVideo } from './gallery-media-types.mjs';
import path from 'node:path';
import { failure } from './gallery-common.mjs';
import { MEDIA_MIME } from './media-types.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export function createGalleryFileAccess({cacheDir,cacheReal,db,deletionSources,preparationIssues,preparationProgress,removingSources,renderThumbnail,row,thumbName,thumbnailJobSources,thumbnailJobs,thumbnailRequests,thumbnailWaiters,videoProcessor,waveformRequests,waveforms,live}){
  let thumbnailActive=0;
  // While files are deleted or moved, only those files are out of reach; the rest of their folder still opens.
  const held=r=>removingSources.has(r.source_id)||!!deletionSources.get(r.source_id)?.snapshots.has(r.id);
  async function validateRoot(s){const info=await fs.lstat(s.path,{bigint:true}).catch(()=>{throw failure(409,'The registered Gallery folder is unavailable.');});if(!info.isDirectory()||info.isSymbolicLink()||identity(info)!==s.identity)throw failure(409,'The registered Gallery folder changed. Register it again.');const real=await fs.realpath(s.path);if(key(real)!==key(s.path))throw failure(409,'The Gallery folder points to a different location.');}
  async function checked(s,relative){
    if(typeof relative!=='string'||path.isAbsolute(relative)||relative.includes('\0'))throw failure(403,'Invalid Gallery file path.');
    const full=path.resolve(s.path,relative);if(!inside(s.path,full))throw failure(403,'The image is outside the registered Gallery folder.');await validateRoot(s);
    let current=s.path;for(const part of path.relative(s.path,full).split(path.sep).filter(Boolean)){current=path.join(current,part);const info=await fs.lstat(current);if(info.isSymbolicLink())throw failure(403,'Linked Gallery files are not opened.');}
    const real=await fs.realpath(full);if(!inside(s.path,real)||key(real)!==key(full))throw failure(403,'The image is outside its Gallery folder.');return full;
  }
  async function openFile(r,{revision=true}={}){
    const s={path:r.source_path,identity:r.source_identity};const full=await checked(s,r.relative_path);
    const handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));
    try{const info=await handle.stat({bigint:true});if(!info.isFile())throw failure(404,'The image is not a file.');const pathInfo=await fs.lstat(full,{bigint:true});if(signature(info)!==signature(pathInfo)||revision&&signature(info)!==r.signature)throw failure(409,'The image changed. Rescan its folder.');await validateRoot(s);return{handle,mime:MEDIA_MIME[path.extname(r.file).toLowerCase()],size:Number(info.size)};}catch(e){await handle.close();throw e;}
  }
  function audioWaveform(id,{bins,signal}={}){
    const read=()=>{const record=db.prepare('SELECT i.id,i.source_id,i.file,i.format,i.relative_path,i.signature,s.path AS source_path,s.identity AS source_identity FROM images i JOIN sources s ON s.id=i.source_id WHERE i.id=?').get(id);if(!record)throw failure(404,'The audio asset could not be found.');return record;};
    const task=(async()=>{
      if(live.closed)throw failure(503,'Gallery is closed.');
      const record=read();if(!isAudio(record.format))throw failure(400,'Choose an audio asset for a waveform preview.');
      if(held(record))throw failure(409,'This Gallery folder has an active file operation.');
      const opened=await openFile(record);
      try{return await waveforms.read({...opened,bins,signal,revision:createHash('sha256').update(record.id+':'+record.signature).digest('hex'),assertCurrent:async()=>{if(live.closed)throw failure(503,'Gallery is closed.');const current=read();if(current.signature!==record.signature)throw failure(409,'The audio changed. Rescan its folder.');const verified=await openFile(current);await verified.handle.close();}});}
      finally{await opened.handle.close();}
    })().finally(()=>waveformRequests.delete(task));
    waveformRequests.add(task);return task;
  }
  async function readImageForEdit(id,{original:originalBytes=false}={}){
    const r=row(id);
    if(!['.png','.jpg','.jpeg','.webp','.avif'].includes(path.extname(r.file).toLowerCase()))throw failure(400,'Choose a still image for editing.');
    if(held(r))throw failure(409,'This Gallery folder has an active file operation.');
    const original=await openFile(r);let opened=original;
    try{
      opened=originalBytes?original:await openImagePreview(r)||original;
      if(opened.size>64*1024*1024)throw failure(413,'Images for editing must be at most 64 MB.');
      const buffer=Buffer.alloc(opened.size);let offset=0;
      while(offset<buffer.length){const {bytesRead}=await opened.handle.read(buffer,offset,buffer.length-offset,offset);if(!bytesRead)throw failure(409,'The image changed. Rescan its folder.');offset+=bytesRead;}
      if(signature(await original.handle.stat({bigint:true}))!==r.signature)throw failure(409,'The image changed. Rescan its folder.');
      if(opened.previewSignature&&signature(await opened.handle.stat({bigint:true}))!==opened.previewSignature)throw failure(409,'The HDR preview changed. Save the HDR image again.');
      return{buffer,name:opened.previewSignature?path.parse(r.file).name+'.png':r.file};
    }finally{if(opened!==original)await opened.handle.close();await original.handle.close();}
  }
  // A tone-mapped preview is part of one immutable HDR save, never a replacement
  // for its original. Both revisions are checked before the derived SDR pixels
  // can be used by the 8-bit editor or thumbnail renderer.
  async function openImagePreview(r){
    const saved=db.prepare('SELECT signature,preview_path,preview_signature FROM gallery_image_postprocessing WHERE image_id=?').get(r.id);
    if(!saved?.preview_path)return null;
    if(saved.signature!==r.signature||r.availability!=='available')throw failure(409,'The HDR image changed. Save it again before using its preview.');
    // The preview lives in the output folder it was saved in, which is not the picture's folder once the picture moved.
    const owner=[{path:r.source_path,identity:r.source_identity},...db.prepare('SELECT path,identity FROM sources').all()].find(s=>inside(s.path,saved.preview_path));
    if(!owner)throw failure(409,'The HDR preview is outside the registered Gallery folders. Save it again before using its preview.');
    const relative=path.relative(owner.path,saved.preview_path);
    const preview=await openFile({...r,source_path:owner.path,source_identity:owner.identity,relative_path:relative,file:path.basename(saved.preview_path),signature:saved.preview_signature});
    return{...preview,previewSignature:saved.preview_signature};
  }
  async function cacheFile(filename){
    if(!/^[\da-f]{64}\.webp$/.test(filename))throw failure(403,'Invalid Gallery thumbnail identity.');
    const full=path.join(cacheDir,filename);
    if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');
    let info;try{info=await fs.lstat(full);}catch(e){if(e.code==='ENOENT')return null;throw e;}
    if(info.isSymbolicLink()||!info.isFile()||!inside(cacheReal,await fs.realpath(full)))throw failure(403,'Invalid thumbnail cache file.');
    const handle=await fs.open(full,constants.O_RDONLY|(constants.O_NOFOLLOW||0));const opened=await handle.stat();
    if(opened.dev!==info.dev||opened.ino!==info.ino||opened.size!==info.size){await handle.close();throw failure(409,'The cached thumbnail changed.');}
    return{handle,mime:'image/webp',size:opened.size,cacheKey:filename};
  }
  async function discardThumbnail(r,sig){
    if(!sig||sig===row(r.id).thumbnail_signature)return;
    const name=thumbName(r,sig),cached=await cacheFile(name);if(!cached)return;await cached.handle.close();
    await fs.unlink(path.join(cacheDir,name)).catch(()=>{});
  }
  async function thumbnail(id,options={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const r=row(id);
    if(held(r))throw failure(409,'This Gallery folder has an active file operation.');
    // Include cache lookup and queue admission: a request may yield before a
    // renderer job exists, so waiting for thumbnailJobs alone leaves a race.
    const task=thumbnailFile(id,options);thumbnailRequests.set(task,r.source_id);try{return await task;}finally{thumbnailRequests.delete(task);}
  }
  async function thumbnailCache(filename){
    const cached=await cacheFile(filename);
    if(live.closed){await cached?.handle.close();throw failure(503,'Gallery is closed.');}
    return cached;
  }
  // Never fall through to decoding an original or serving a previous revision.
  async function cachedPicturePreview({id,revision},signal){
    const r=row(id);
    if(live.closed||r.signature!==revision||r.thumbnail_signature!==revision||r.availability!=='available'||
       r.source_status!=='ready'||held(r))return;
    const cached=await thumbnailCache(thumbName(r));
    if(!cached)return;
    try{
      if(cached.size<=2*1024*1024)return await cached.handle.readFile({signal});
    }finally{await cached.handle.close();}
  }
  // Two pictures are drawn at a time, those someone is looking at before those prepared in the background. "use" gets the
  // drawn bytes while the original is still held open.
  async function drawn(r,use,{background=false,...options}={}){
    if(thumbnailActive>=2)await new Promise((resolve,reject)=>{const waiter={resolve,reject};background?thumbnailWaiters.push(waiter):thumbnailWaiters.unshift(waiter);});
    if(live.closed)throw failure(503,'Gallery is closed.');thumbnailActive++;
    let original=null,preview=null;
    try{
      original=await openFile(r);
      if(live.closed)throw failure(503,'Gallery is closed.');
      if(!isAudio(r.format)&&!isVideo(r.format))preview=await openImagePreview(r);
      const output=await (isAudio(r.format)?audioThumbnail:isVideo(r.format)?videoProcessor.thumbnail:renderThumbnail)({...preview||original,filename:r.file,width:r.width,height:r.height,...options,assertCurrent:async()=>{if(live.closed)throw failure(503,'Gallery is closed.');if(signature(await original.handle.stat({bigint:true}))!==r.signature||preview&&signature(await preview.handle.stat({bigint:true}))!==preview.previewSignature)throw failure(409,'The asset changed while creating its thumbnail.');}});
      return await use(output);
    }catch(error){
      // The picture reader (sharp) gives a plain error for a file it cannot decode; everything else carries a code.
      if(error.constructor!==Error||error.statusCode||error.code)throw error;
      console.error('AWIW could not read a picture:',error.message);
      throw Object.assign(failure(422,'This file is damaged or incomplete and cannot be read.'),{cause:error});
    }finally{await preview?.handle.close();await original?.handle.close();thumbnailActive--;thumbnailWaiters.shift()?.resolve();}
  }
  // A still picture at the size of a screen, for places that show it large but not whole. Drawn anew each time and kept
  // nowhere: the library wall picks other pictures at every visit, so a kept one would hardly be asked for again.
  async function screenPicture(id){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const r=row(id);
    if(isAudio(r.format)||isVideo(r.format))throw failure(400,'Choose a still image.');
    if(held(r))throw failure(409,'This Gallery folder has an active file operation.');
    const task=drawn(r,buffer=>({buffer,mime:'image/webp'}),{edge:1600,quality:82});thumbnailRequests.set(task,r.source_id);try{return await task;}finally{thumbnailRequests.delete(task);}
  }
  async function thumbnailFile(id,{fresh=false,background=false}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    const r=row(id);
    if(held(r))throw failure(409,'This Gallery folder has an active file operation.');
    // A registered asset owns its derived file even while the original is offline
    // or being replaced. Original-file actions still go through openFile().
    if(!fresh&&r.thumbnail_signature){const cached=await thumbnailCache(thumbName(r,r.thumbnail_signature));if(cached)return cached;}
    const name=thumbName(r);
    const cached=await thumbnailCache(name);if(cached){db.prepare('UPDATE images SET thumbnail_signature=? WHERE id=? AND signature=?').run(r.signature,id,r.signature);db.prepare("UPDATE preparation SET thumbnail_state='ready',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL WHERE image_id=? AND signature=?").run(id,r.signature);return cached;}
    const omitted=db.prepare("SELECT thumbnail_error,thumbnail_reason FROM preparation WHERE image_id=? AND signature=? AND thumbnail_state='skipped'").get(id,r.signature);
    if(omitted)throw Object.assign(failure(413,omitted.thumbnail_error),{reasonCode:omitted.thumbnail_reason});
    if(!thumbnailJobs.has(name)){
      if(thumbnailJobs.size>=120)throw failure(429,'Thumbnail processing is busy. Try again shortly.');
      const job=(async()=>{
        await drawn(r,async output=>{
          if(live.closed||removingSources.has(r.source_id)||row(id).signature!==r.signature)throw failure(409,'The image index changed while creating its thumbnail.');
          if(key(await fs.realpath(cacheDir))!==key(cacheReal)||(await fs.lstat(cacheDir)).isSymbolicLink())throw failure(403,'The Gallery thumbnail cache moved.');
          const temporary=path.join(cacheDir,'.'+name+'.'+randomUUID()+'.tmp');
          try{await fs.writeFile(temporary,output,{flag:'wx'});await replaceAtomicFile(temporary,path.join(cacheDir,name));}finally{await fs.unlink(temporary).catch(()=>{});}
          db.prepare('UPDATE images SET thumbnail_signature=? WHERE id=? AND signature=?').run(r.signature,id,r.signature);
          db.prepare("UPDATE preparation SET thumbnail_state='ready',thumbnail_error='',thumbnail_reason='',thumbnail_limit_bytes=NULL WHERE image_id=? AND signature=?").run(id,r.signature);
          await discardThumbnail(r,r.thumbnail_signature);
        },{background});
      })().finally(()=>{thumbnailJobs.delete(name);thumbnailJobSources.delete(name);});thumbnailJobs.set(name,job);thumbnailJobSources.set(name,r.source_id);
    }
    try{await thumbnailJobs.get(name);}catch(error){if(!live.closed){preparationIssues.record(id,r.signature,'thumbnails',error);preparationProgress(r.source_id);}throw error;}if(live.closed)throw failure(503,'Gallery is closed.');
    const current=row(id);if(current.signature!==r.signature)throw failure(409,'The image changed. Request its new thumbnail.');
    const result=await thumbnailCache(name);if(!result)throw failure(503,'The thumbnail was evicted. Try again.');return result;
  }
  return{get cachedPicturePreview(){return cachedPicturePreview;},get readImageForEdit(){return readImageForEdit;},get cacheFile(){return cacheFile;},get openFile(){return openFile;},get openImagePreview(){return openImagePreview;},get thumbnail(){return thumbnail;},get screenPicture(){return screenPicture;},get validateRoot(){return validateRoot;},get checked(){return checked;},get audioWaveform(){return audioWaveform;}};
}
