// Reads each file's generation details and makes its thumbnail in the background, one at a time.
// Part of the Gallery service (gallery.mjs), split out by what it does. Shared state comes in through g,
// which reads the service's own values when they are used.
import { encodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { galleryMetadataRevision, normalizeGeneration } from './gallery-metadata.mjs';
import { isAudio } from './gallery-audio.mjs';
import { isVideo } from './gallery-media-types.mjs';
import { fileSignature as signature } from './file-paths.mjs';
import { workflowPresence } from './gallery-records.mjs';
import { failure, json } from './gallery-common.mjs';

export function createGalleryPreparation(g){
  async function readMetadata(r,options={}){
    if(g.closed)throw failure(503,'Gallery is closed.');
    if(g.deletionSources.has(r.source_id))throw failure(409,'This Gallery folder has an active file operation.');
    const task=readMetadataFile(r,options);g.metadataJobs.set(task,r.source_id);try{return await task;}finally{g.metadataJobs.delete(task);}
  }
  async function readMetadataFile(r,{background=false}={}){
    const opened=await g.openFile(r);
    try{
      const metadata=await readOpenedMetadata(r,opened,{background});
      if(signature(await opened.handle.stat({bigint:true}))!==r.signature||g.closed||g.row(r.id).signature!==r.signature)throw failure(409,'The image changed while reading metadata.');
      publishMetadata(r,metadata);
      g.scheduleSearch();
      return metadata;
    }finally{await opened.handle.close();}
  }
  async function readOpenedMetadata(r,opened,{background=false}={}){
    if(isVideo(r.format)||isAudio(r.format))return (isAudio(r.format)?g.videoProcessor.readAudio:g.videoProcessor.read)(opened.handle,opened.size,{filename:r.file,assertCurrent:async()=>{if(g.closed||signature(await opened.handle.stat({bigint:true}))!==r.signature)throw failure(409,'The video changed while reading metadata.');}});
    const native=await g.metadataReader.read(opened.handle,opened.size,{filename:r.file},{priority:background?'background':'foreground'});
    if(r.format!=='avif')return native;
    const preview=await g.openImagePreview(r);if(!preview)return native;
    try{
      const source=await g.metadataReader.read(preview.handle,preview.size,{}, {priority:background?'background':'foreground'});
      if(signature(await preview.handle.stat({bigint:true}))!==preview.previewSignature)throw failure(409,'The HDR preview changed while reading its generation data.');
      const saved=json(g.db.prepare('SELECT provenance FROM gallery_image_postprocessing WHERE image_id=?').get(r.id)?.provenance,{});
      // HDR's native graph describes color conversion, not a newly generated
      // image. Recover the preserved creation recipe from the matching SDR
      // preview while retaining the actual AVIF embedded fields for inspection.
      const expected=saved?.originalGeneration,keys=expected&&typeof expected==='object'&&!Array.isArray(expected)?Object.keys(expected):Object.keys(source.raw||{}).filter(name=>name!=='awiw_postprocessing');
      const raw=Object.fromEntries(keys.filter(name=>typeof source.raw?.[name]==='string').map(name=>[name,source.raw[name]]));
      const generation=normalizeGeneration(raw);
      return {...generation,width:native.width,height:native.height,format:native.format,bitDepth:native.bitDepth,
        generationSource:'sdr-preview-original-recipe',sourceGenerationRaw:generation.raw,raw:native.raw,keys:native.keys};
    }finally{await preview.handle.close();}
  }
  function publishMetadata(r,metadata){
    const previous=r.metadata_signature===r.signature?json(r.summary,{}):{};
    const summary={...previous,metadataSource:metadata.source,metadataStatus:metadata.status,...workflowPresence(metadata),width:metadata.width,height:metadata.height,referenceCount:metadata.references.length,civitaiStatus:previous.civitaiStatus||'not-checked',...(metadata.video?{video:metadata.video,duration:metadata.video.duration}: {}),...(metadata.audio?{audio:metadata.audio,duration:metadata.audio.duration}: {})};
    // Compact storage may omit duplicate graph bodies. Publish both presence
    // flags in the same UPDATE so list/presence SQL never has to restore them.
    g.db.prepare('UPDATE images SET metadata=?,metadata_revision=?,metadata_signature=?,width=?,height=?,summary=? WHERE id=? AND signature=?').run(encodeGalleryMetadata(metadata),galleryMetadataRevision(r.format),r.signature,metadata.width||0,metadata.height||0,JSON.stringify(summary),r.id,r.signature);
    if(metadata.status==='invalid')g.preparationIssues.record(r.id,r.signature,'metadata',new Error(metadata.error||'The embedded image metadata could not be read.'));
    else if(metadata.status==='unsupported')g.preparationIssues.record(r.id,r.signature,'metadata',Object.assign(new Error('This image format is not supported by the metadata reader.'),{reasonCode:'metadata-unsupported'}));
    else g.db.prepare("UPDATE preparation SET metadata_state='ready',metadata_error='',metadata_reason='' WHERE image_id=? AND signature=?").run(r.id,r.signature);
  }
  function schedulePreparation(){
    if(g.closed||g.preparing||g.preparationTimer||g.deletionSources.size)return;
    const run=()=>{g.preparationTimer=null;g.preparing=prepareOne().catch(()=>false).then(more=>{g.preparing=null;if(!g.closed&&more)schedulePreparation();});};
    g.preparationTimer=g.preparationDelayMs>0?setTimeout(run,g.preparationDelayMs):setImmediate(run);g.preparationTimer.unref?.();
  }
  function clearPreparationTimer(){if(g.preparationTimer){g.preparationDelayMs>0?clearTimeout(g.preparationTimer):clearImmediate(g.preparationTimer);g.preparationTimer=null;}}
  async function prepareOne(){
    if(g.closed||g.deletionSources.size)return;
    const availableSources=g.db.prepare("SELECT id FROM sources WHERE paused=0 AND status='ready' ORDER BY id").all();let next=null;
    for(let i=0;i<availableSources.length;i++){
      const s=availableSources[g.preparationSourceCursor++%availableSources.length];
      next=g.db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_metadata_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.metadata_state='pending' AND i.availability='available' LIMIT 1").get(s.id)||g.db.prepare("SELECT p.image_id FROM preparation p INDEXED BY preparation_thumbnail_queue JOIN images i ON i.id=p.image_id WHERE p.source_id=? AND p.thumbnail_state='pending' AND i.availability='available' LIMIT 1").get(s.id);
      if(next)break;
    }
    if(!next){for(const s of availableSources)g.preparationProgress(s.id,true);return false;}
    const r=g.row(next.image_id),p=json(g.source(r.source_id).progress);if(p){p.current=r.file;g.writeProgress(r.source_id,p);}
    let task=g.db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task.metadata_state==='pending')try{await readMetadata(r,{background:true});}catch(error){if(!g.closed)g.preparationIssues.record(r.id,r.signature,'metadata',error);}
    if(g.closed||g.removingSources.has(r.source_id)||g.source(r.source_id).paused)return true;
    task=g.db.prepare('SELECT * FROM preparation WHERE image_id=?').get(r.id);
    if(task?.signature===r.signature&&task.thumbnail_state==='pending')try{const file=await g.thumbnail(r.id,{fresh:true,background:true});await file.handle.close();}catch(error){if(!g.closed)g.preparationIssues.record(r.id,r.signature,'thumbnails',error);}
    if(!g.closed){g.preparationProgress(r.source_id);g.scheduleRelations();}return true;
  }
  return{get schedulePreparation(){return schedulePreparation;},get readMetadata(){return readMetadata;},get readOpenedMetadata(){return readOpenedMetadata;},get publishMetadata(){return publishMetadata;},get clearPreparationTimer(){return clearPreparationTimer;},get prepareOne(){return prepareOne;}};
}
