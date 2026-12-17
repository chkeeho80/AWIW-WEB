// The /api/gallery addresses: reads the request, calls the service parts, answers.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { decodeGalleryMetadata } from './gallery-metadata-codec.mjs';
import { promises as fs } from 'node:fs';
import { galleryMetadataRevision, generationModelReferences, normalizeCachedGeneration } from './gallery-metadata.mjs';
import { galleryMediaScope as mediaScope } from './gallery-queries.mjs';
import { normalizeGalleryTags } from './gallery-tags.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { registerSourceBatch } from './source-registration.mjs';
import { runtimeLatencySince, runtimeLatencySnapshot } from './runtime-latency-probe.mjs';
import { waveformBins } from './gallery-waveform.mjs';
import { failure, finite, json, now } from './gallery-common.mjs';

export function createGalleryRoutes({addSource,answerFilenameMatch,audioWaveform,cacheDir,cacheFile,clearProgressTimer,db,deletionSources,detail,facetReader,listCollections,listImages,listSources,modelLinks,onActivity,openFile,originCounts,pauseSource,preparationIssues,preparationProgress,productionStatus,progressTimes,queries,refreshCharacterLinks,refreshProductionLinks,removeImageRecord,removingSources,requestFilenameLookup,resumeSource,row:imageRow,scanSource,scans,scheduleRelations,scheduleSearch,searchIndex,source,startWatch,stopWatch,table,thumbName,thumbnail,thumbnailJobSources,thumbnailJobs,live}){
  const galleryTableMedia=value=>{if(value!==undefined&&!['image','video'].includes(value))throw failure(400,'The library table shows pictures or videos.');};
  async function handle({method,path:route,query={},body={},signal}){
    if(!/^\/api\/gallery(?:\/|$)/.test(route))return null;if(live.closed)throw failure(503,'Gallery is closed.');
    const annotationBody=body;
    const q=query instanceof URLSearchParams?Object.fromEntries(query):query||{};body=body||{};
    const recentTiming=route==='/api/gallery/recent'&&method==='GET'&&q.timing==='1'?{started:performance.now(),background:runtimeLatencySnapshot(),productionReused:Boolean(live.productionRefreshing),projection:{}}:null;
    if(route==='/api/gallery/recent'&&q.timing!==undefined&&q.timing!=='1')throw failure(400,'Choose the numeric recent-media timing view.');
    const productionStarted=recentTiming?performance.now():0;
    // A later page of the same list keeps the links its first page just read:
    // re-reading them for every page made scrolling through the library wait.
    const laterPage=route==='/api/gallery/images'&&Number(q.offset)>0;
    const productionState=laterPage?{...live.productionLinksState}:method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route)?await refreshProductionLinks(recentTiming?{onStage:(stage,ms)=>{const row=recentTiming.projection[stage]||={ms:0,calls:0};row.ms+=ms;row.calls++;}}:{}):null;
    if(recentTiming)recentTiming.productionMs=performance.now()-productionStarted;
    const characterStarted=recentTiming?performance.now():0;
    if(!laterPage&&method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route))await refreshCharacterLinks();
    if(recentTiming)recentTiming.characterMs=performance.now()-characterStarted;
    if(route==='/api/gallery/preparation/issues'){
      if(method!=='GET')throw failure(405,'Method not allowed');
      if(q.sourceId)source(q.sourceId);
      mediaScope(q.mediaType);
      return{data:preparationIssues.list({sourceId:q.sourceId,mediaType:q.mediaType,offset:finite(q.offset,0,0,100000000),limit:finite(q.limit,50,1,200)})};
    }
    if(route==='/api/gallery/sources/batch'){
      if(method!=='POST')throw failure(405,'Method not allowed');
      return{data:await registerSourceBatch(body.paths,{register:p=>addSource(p,{scan:false}),scan:scanSource})};
    }
    if(route==='/api/gallery/sources'){
      if(method==='GET')return{data:{items:listSources(q),...productionStatus(productionState)}};
      if(method==='POST')return{status:201,data:await addSource(body.path)};
    }
    let match=route.match(/^\/api\/gallery\/sources\/([^/]+)(\/scan|\/cancel|\/watch|\/pause|\/resume)?$/);
    if(match){const id=match[1];source(id);if(removingSources.has(id)||deletionSources.has(id))throw failure(409,'This Gallery folder has an active file operation.');
      if(method==='POST'&&['/scan','/resume'].includes(match[2]))return{status:202,data:await resumeSource(id)};
      if(method==='POST'&&['/cancel','/pause'].includes(match[2]))return{data:await pauseSource(id)};
      if(method==='POST'&&match[2]==='/watch'){if(typeof body.enabled!=='boolean')throw failure(400,'Folder watching must be enabled or disabled.');db.prepare("UPDATE sources SET watch_enabled=?,watch_error='' WHERE id=?").run(body.enabled?1:0,id);if(body.enabled)await startWatch(id);else stopWatch(id);return{data:listSources().find(s=>s.id===id)};}
      if(method==='DELETE'&&!match[2]){if(deletionSources.has(id))throw failure(409,'Wait for this folder file operation before removing it.');removingSources.add(id);clearProgressTimer(id);progressTimes.delete(id);try{stopWatch(id);const scan=scans.get(id);if(scan){scan.cancel=true;await scan.promise;}await live.preparing;await Promise.allSettled([...thumbnailJobs].filter(([name])=>thumbnailJobSources.get(name)===id).map(([,job])=>job));if(live.closed)throw failure(503,'Gallery is closed.');const old=db.prepare("SELECT id,signature,thumbnail_signature FROM images WHERE source_id=?").all(id);const removedSource=source(id);db.prepare('DELETE FROM sources WHERE id=?').run(id);onActivity({kind:'source',sourceKind:'gallery',action:'removed',data:removedSource});queries.invalidateFolders();for(const r of old)for(const sig of new Set([r.signature,r.thumbnail_signature].filter(Boolean))){const cached=await cacheFile(thumbName(r,sig));if(cached){await cached.handle.close();await fs.unlink(path.join(cacheDir,thumbName(r,sig))).catch(()=>{});}}return{data:{removed:true}};}finally{removingSources.delete(id);}}
    }
    if(route==='/api/gallery/facets'&&method==='GET')return{data:await facetReader.read({query:q,characterIds:db.prepare('SELECT awiw_gallery_character_ids() AS ids').get().ids})};
    if(route==='/api/gallery/recent'){
      if(method!=='GET')throw failure(405,'Recent media is read-only.');
      const queryStarted=recentTiming?performance.now():0,filters={...q};delete filters.timing;
      const result=queries.listRecentImages(filters);
      return{data:{...result,...(recentTiming?{timings:{productionMs:recentTiming.productionMs,characterMs:recentTiming.characterMs,queryMs:performance.now()-queryStarted,totalMs:performance.now()-recentTiming.started,productionReused:recentTiming.productionReused,projection:recentTiming.projection,background:runtimeLatencySince(recentTiming.background)}}:{})}};
    }
    if(route==='/api/gallery/origins'&&method==='GET')return{data:await originCounts(q)};
    if(route==='/api/gallery/table'||route==='/api/gallery/table/status'){
      if(method!=='GET')throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      return{data:await(route.endsWith('/status')?table.status(q.mediaType||'image'):table.read(q.mediaType||'image'))};
    }
    match=route.match(/^\/api\/gallery\/table\/sheets\/(\d{1,4})$/);
    if(match){
      if(!['GET','HEAD'].includes(method))throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      // A sheet asked for by the version it was drawn at never changes under that address: the browser keeps it.
      const file=await table.sheet(q.mediaType||'image',Number(match[1])),drawn=file.cacheKey.split(':').slice(0,2).join('-');
      if(typeof q.v==='string'&&q.v===drawn)file.immutable=true;
      return{file};
    }
    if(route==='/api/gallery/images'&&method==='GET')return{data:{...listImages(q),...productionStatus(productionState)}};
    if(route==='/api/gallery/batch'&&method==='POST'){
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>500||body.ids.some(value=>typeof value!=='string'))throw failure(400,'Select between 1 and 500 Gallery images.');
      const ids=[...new Set(body.ids)];for(const id of ids)imageRow(id);
      if(body.action==='favorite'){if(typeof body.favorite!=='boolean')throw failure(400,'Favorite must be enabled or disabled.');}
      else if(body.action==='collection'){if(typeof body.collectionId!=='string'||!db.prepare('SELECT id FROM collections WHERE id=?').get(body.collectionId)||!['add','remove'].includes(body.mode))throw failure(400,'Choose an existing collection and add or remove action.');}
      else throw failure(400,'This batch action is not supported.');
      db.exec('BEGIN');try{for(const id of ids){if(body.action==='favorite')db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);else if(body.mode==='add')db.prepare('INSERT OR IGNORE INTO collection_images VALUES(?,?)').run(body.collectionId,id);else db.prepare('DELETE FROM collection_images WHERE collection_id=? AND image_id=?').run(body.collectionId,id);}db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}
      return{data:{updated:ids.length,ids}};
    }
    match=route.match(/^\/api\/gallery\/images\/([^/]+)(\/file|\/thumbnail|\/waveform|\/resolve|\/favorite|\/annotation|\/collections|\/model-links|\/model-lookup|\/record)?$/);
    if(match){const id=match[1];
      if(match[2]==='/waveform'){
        if(method!=='GET')throw failure(405,'Use GET for an audio waveform preview.');
        const entries=query instanceof URLSearchParams?[...query]:Object.entries(query);
        if(entries.length>1||entries.some(([key])=>key!=='bins'))throw failure(400,'Choose only a waveform bin count.');
        return{data:await audioWaveform(id,{bins:waveformBins(q.bins),signal})};
      }
      if(match[2]==='/record'){if(method!=='DELETE')throw failure(405,'Method not allowed');return{data:await removeImageRecord(id)};}
      if(!match[2]&&method==='GET')return{data:await detail(id)};
      if(match[2]==='/file'&&['GET','HEAD'].includes(method)){const r=imageRow(id);return{file:await openFile(r)};}
      if(match[2]==='/thumbnail'&&['GET','HEAD'].includes(method))return{file:await thumbnail(id)};
      if(match[2]==='/resolve'&&method==='POST')return{data:await detail(id,{remote:true})};
      if(match[2]==='/model-lookup'&&method==='POST'){
        if(body.force!==undefined&&typeof body.force!=='boolean')throw failure(400,'Retry must be enabled or disabled.');
        if(!requestFilenameLookup)throw failure(503,'Civitai filename lookup is unavailable.');
        // One visible image grants lookup scope. Verify its current registered
        // original before queuing names, never every image in a scanned folder.
        const before=imageRow(id),verified=await openFile(before);await verified.handle.close();
        const current=imageRow(id);
        if(current.signature!==before.signature||current.metadata_signature!==current.signature||current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const details=await detail(id);
        // The user's answer to an offered file-name match: it is kept per file name, so it holds for every picture that names that file.
        if(body.choice!==undefined){
          if(!answerFilenameMatch)throw failure(503,'Civitai filename lookup is unavailable.');
          const asked=details.relations.find(relation=>relation.referenceKey===body.referenceKey);
          if(!asked||!asked.canLink||asked.userLink)throw failure(409,'The model reference changed. Reload the image details.');
          if(body.modelId!==undefined&&(typeof body.modelId!=='string'||body.choice!=='clear'&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&candidate.offer)&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&String(candidate.basis).startsWith('filename'))))throw failure(409,'The model reference changed. Reload the image details.');
          answerFilenameMatch(asked.reference,body.choice,body.modelId);scheduleRelations();return{data:await detail(id)};
        }
        for(const relation of details.relations){
          // A model waiting for the user's yes or no about a library file is not sent to Civitai meanwhile.
          if(!relation.canLink||relation.userLink||relation.remote||(relation.candidates||[]).some(candidate=>['exact','resource'].includes(candidate.confidence)||candidate.offer))continue;
          requestFilenameLookup(relation.reference,{force:body.force===true});
        }
        return{data:await detail(id)};
      }
      if(match[2]==='/model-links'&&['POST','DELETE'].includes(method)){
        const before=imageRow(id),verified=await openFile(before);await verified.handle.close();
        const current=imageRow(id);if(current.signature!==before.signature)throw failure(409,'The image changed. Reload its details before changing model links.');
        if(current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const references=generationModelReferences(normalizeCachedGeneration(decodeGalleryMetadata(current.metadata,{}),{filename:current.file}));
        if(method==='POST')modelLinks.link(current,references,body);else modelLinks.unlink(current,references,body);
        scheduleRelations();return{data:await detail(id)};
      }
      if(match[2]==='/favorite'&&method==='POST'){imageRow(id);db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);return{data:{id,favorite:!!body.favorite}};}
      if(match[2]==='/annotation'&&method==='POST'){
        if(!annotationBody||typeof annotationBody!=='object'||Array.isArray(annotationBody))throw failure(400,'Image annotations must be an object.');
        const current=imageRow(id),saved=json(current.annotation,{});
        const annotation=saved&&typeof saved==='object'&&!Array.isArray(saved)?{...saved}:{};
        for(const k of ['positive','negative','notes'])if(body[k]!==undefined){if(typeof body[k]!=='string'||body[k].length>32768)throw failure(400,'Image annotations are limited to 32,768 characters.');annotation[k]=body[k];}
        if(body.tags!==undefined)annotation.tags=normalizeGalleryTags(body.tags,{strict:true});
        // A title the user gives a sound or picture. The file and its own tags stay as they are; an empty title takes it away.
        if(body.title!==undefined){if(typeof body.title!=='string'||body.title.length>160||/[ -]/.test(body.title))throw failure(400,'A title is one line of at most 160 characters.');const title=body.title.trim();if(title)annotation.title=title;else delete annotation.title;}
        // Publish the saved annotation and its search projection together.
        // A manual edit is immediately searchable even when its source is paused.
        db.exec('SAVEPOINT gallery_annotation_write');
        try{
          db.prepare('UPDATE images SET annotation=? WHERE id=?').run(JSON.stringify(body.reset===true?{}:annotation),id);
          searchIndex.update(id);db.exec('RELEASE gallery_annotation_write');
        }catch(error){db.exec('ROLLBACK TO gallery_annotation_write; RELEASE gallery_annotation_write');throw error;}
        preparationProgress(current.source_id);scheduleSearch();
        return{data:await detail(id)};
      }
      if(match[2]==='/collections'&&method==='POST'){imageRow(id);if(!Array.isArray(body.ids)||body.ids.length>100)throw failure(400,'Choose at most 100 collections.');const ids=[...new Set(body.ids)];if(ids.some(cid=>!db.prepare('SELECT id FROM collections WHERE id=?').get(String(cid))))throw failure(400,'A collection no longer exists.');db.exec('BEGIN');try{db.prepare('DELETE FROM collection_images WHERE image_id=?').run(id);for(const cid of ids)db.prepare('INSERT INTO collection_images VALUES(?,?)').run(cid,id);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}return{data:{id,collections:ids}};}
    }
    if(route==='/api/gallery/collections'){
      if(method==='GET')return{data:{items:listCollections(q),...productionStatus(productionState)}};
      if(method==='POST'){const name=typeof body.name==='string'?body.name.trim():'';if(!name||name.length>120)throw failure(400,'Enter a collection name (up to 120 characters).');if(db.prepare('SELECT id FROM collections WHERE name=?').get(name))throw failure(409,'A collection already uses this name.');const id='collection_'+randomUUID();db.prepare('INSERT INTO collections VALUES(?,?,?)').run(id,name,now());return{status:201,data:{id,name}};}
    }
    match=route.match(/^\/api\/gallery\/collections\/([^/]+)$/);
    if(match&&method==='DELETE'){db.prepare('DELETE FROM collections WHERE id=?').run(match[1]);return{data:{removed:true}};}
    throw failure(405,'This Gallery action is not supported.');
  }
  return{get handle(){return handle;}};
}
