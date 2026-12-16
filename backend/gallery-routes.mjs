// The /api/gallery addresses: reads the request, calls the service parts, answers.
// Part of the Gallery service (gallery.mjs), split out by what it does. Shared state comes in through g,
// which reads the service's own values when they are used.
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

export function createGalleryRoutes(g){
  const galleryTableMedia=value=>{if(value!==undefined&&!['image','video'].includes(value))throw failure(400,'The library table shows pictures or videos.');};
  async function handle({method,path:route,query={},body={},signal}){
    if(!/^\/api\/gallery(?:\/|$)/.test(route))return null;if(g.closed)throw failure(503,'Gallery is closed.');
    const annotationBody=body;
    const q=query instanceof URLSearchParams?Object.fromEntries(query):query||{};body=body||{};
    const recentTiming=route==='/api/gallery/recent'&&method==='GET'&&q.timing==='1'?{started:performance.now(),background:runtimeLatencySnapshot(),productionReused:Boolean(g.productionRefreshing),projection:{}}:null;
    if(route==='/api/gallery/recent'&&q.timing!==undefined&&q.timing!=='1')throw failure(400,'Choose the numeric recent-media timing view.');
    const productionStarted=recentTiming?performance.now():0;
    // A later page of the same list keeps the links its first page just read:
    // re-reading them for every page made scrolling through the library wait.
    const laterPage=route==='/api/gallery/images'&&Number(q.offset)>0;
    const productionState=laterPage?{...g.productionLinksState}:method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route)?await g.refreshProductionLinks(recentTiming?{onStage:(stage,ms)=>{const row=recentTiming.projection[stage]||={ms:0,calls:0};row.ms+=ms;row.calls++;}}:{}):null;
    if(recentTiming)recentTiming.productionMs=performance.now()-productionStarted;
    const characterStarted=recentTiming?performance.now():0;
    if(!laterPage&&method==='GET'&&['/api/gallery/sources','/api/gallery/images','/api/gallery/recent','/api/gallery/collections','/api/gallery/facets','/api/gallery/origins','/api/gallery/table'].includes(route))await g.refreshCharacterLinks();
    if(recentTiming)recentTiming.characterMs=performance.now()-characterStarted;
    if(route==='/api/gallery/preparation/issues'){
      if(method!=='GET')throw failure(405,'Method not allowed');
      if(q.sourceId)g.source(q.sourceId);
      mediaScope(q.mediaType);
      return{data:g.preparationIssues.list({sourceId:q.sourceId,mediaType:q.mediaType,offset:finite(q.offset,0,0,100000000),limit:finite(q.limit,50,1,200)})};
    }
    if(route==='/api/gallery/sources/batch'){
      if(method!=='POST')throw failure(405,'Method not allowed');
      return{data:await registerSourceBatch(body.paths,{register:p=>g.addSource(p,{scan:false}),scan:g.scanSource})};
    }
    if(route==='/api/gallery/sources'){
      if(method==='GET')return{data:{items:g.listSources(q),...g.productionStatus(productionState)}};
      if(method==='POST')return{status:201,data:await g.addSource(body.path)};
    }
    let match=route.match(/^\/api\/gallery\/sources\/([^/]+)(\/scan|\/cancel|\/watch|\/pause|\/resume)?$/);
    if(match){const id=match[1];g.source(id);if(g.removingSources.has(id)||g.deletionSources.has(id))throw failure(409,'This Gallery folder has an active file operation.');
      if(method==='POST'&&['/scan','/resume'].includes(match[2]))return{status:202,data:await g.resumeSource(id)};
      if(method==='POST'&&['/cancel','/pause'].includes(match[2]))return{data:await g.pauseSource(id)};
      if(method==='POST'&&match[2]==='/watch'){if(typeof body.enabled!=='boolean')throw failure(400,'Folder watching must be enabled or disabled.');g.db.prepare("UPDATE sources SET watch_enabled=?,watch_error='' WHERE id=?").run(body.enabled?1:0,id);if(body.enabled)await g.startWatch(id);else g.stopWatch(id);return{data:g.listSources().find(s=>s.id===id)};}
      if(method==='DELETE'&&!match[2]){if(g.deletionSources.has(id))throw failure(409,'Wait for this folder file operation before removing it.');g.removingSources.add(id);g.clearProgressTimer(id);g.progressTimes.delete(id);try{g.stopWatch(id);const scan=g.scans.get(id);if(scan){scan.cancel=true;await scan.promise;}await g.preparing;await Promise.allSettled([...g.thumbnailJobs].filter(([name])=>g.thumbnailJobSources.get(name)===id).map(([,job])=>job));if(g.closed)throw failure(503,'Gallery is closed.');const old=g.db.prepare("SELECT id,signature,thumbnail_signature FROM images WHERE source_id=?").all(id);const removedSource=g.source(id);g.db.prepare('DELETE FROM sources WHERE id=?').run(id);g.onActivity({kind:'source',sourceKind:'gallery',action:'removed',data:removedSource});g.queries.invalidateFolders();for(const r of old)for(const sig of new Set([r.signature,r.thumbnail_signature].filter(Boolean))){const cached=await g.cacheFile(g.thumbName(r,sig));if(cached){await cached.handle.close();await fs.unlink(path.join(g.cacheDir,g.thumbName(r,sig))).catch(()=>{});}}return{data:{removed:true}};}finally{g.removingSources.delete(id);}}
    }
    if(route==='/api/gallery/facets'&&method==='GET')return{data:await g.facetReader.read({query:q,characterIds:g.db.prepare('SELECT awiw_gallery_character_ids() AS ids').get().ids})};
    if(route==='/api/gallery/recent'){
      if(method!=='GET')throw failure(405,'Recent media is read-only.');
      const queryStarted=recentTiming?performance.now():0,filters={...q};delete filters.timing;
      const result=g.queries.listRecentImages(filters);
      return{data:{...result,...(recentTiming?{timings:{productionMs:recentTiming.productionMs,characterMs:recentTiming.characterMs,queryMs:performance.now()-queryStarted,totalMs:performance.now()-recentTiming.started,productionReused:recentTiming.productionReused,projection:recentTiming.projection,background:runtimeLatencySince(recentTiming.background)}}:{})}};
    }
    if(route==='/api/gallery/origins'&&method==='GET')return{data:await g.originCounts(q)};
    if(route==='/api/gallery/table'||route==='/api/gallery/table/status'){
      if(method!=='GET')throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      return{data:await(route.endsWith('/status')?g.table.status(q.mediaType||'image'):g.table.read(q.mediaType||'image'))};
    }
    match=route.match(/^\/api\/gallery\/table\/sheets\/(\d{1,4})$/);
    if(match){
      if(!['GET','HEAD'].includes(method))throw failure(405,'The library table is read-only.');
      galleryTableMedia(q.mediaType);
      // A sheet asked for by the version it was drawn at never changes under that address: the browser keeps it.
      const file=await g.table.sheet(q.mediaType||'image',Number(match[1])),drawn=file.cacheKey.split(':').slice(0,2).join('-');
      if(typeof q.v==='string'&&q.v===drawn)file.immutable=true;
      return{file};
    }
    if(route==='/api/gallery/images'&&method==='GET')return{data:{...g.listImages(q),...g.productionStatus(productionState)}};
    if(route==='/api/gallery/batch'&&method==='POST'){
      if(!Array.isArray(body.ids)||!body.ids.length||body.ids.length>500||body.ids.some(value=>typeof value!=='string'))throw failure(400,'Select between 1 and 500 Gallery images.');
      const ids=[...new Set(body.ids)];for(const id of ids)g.row(id);
      if(body.action==='favorite'){if(typeof body.favorite!=='boolean')throw failure(400,'Favorite must be enabled or disabled.');}
      else if(body.action==='collection'){if(typeof body.collectionId!=='string'||!g.db.prepare('SELECT id FROM collections WHERE id=?').get(body.collectionId)||!['add','remove'].includes(body.mode))throw failure(400,'Choose an existing collection and add or remove action.');}
      else throw failure(400,'This batch action is not supported.');
      g.db.exec('BEGIN');try{for(const id of ids){if(body.action==='favorite')g.db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);else if(body.mode==='add')g.db.prepare('INSERT OR IGNORE INTO collection_images VALUES(?,?)').run(body.collectionId,id);else g.db.prepare('DELETE FROM collection_images WHERE collection_id=? AND image_id=?').run(body.collectionId,id);}g.db.exec('COMMIT');}catch(error){g.db.exec('ROLLBACK');throw error;}
      return{data:{updated:ids.length,ids}};
    }
    match=route.match(/^\/api\/gallery\/images\/([^/]+)(\/file|\/thumbnail|\/waveform|\/resolve|\/favorite|\/annotation|\/collections|\/model-links|\/model-lookup|\/record)?$/);
    if(match){const id=match[1];
      if(match[2]==='/waveform'){
        if(method!=='GET')throw failure(405,'Use GET for an audio waveform preview.');
        const entries=query instanceof URLSearchParams?[...query]:Object.entries(query);
        if(entries.length>1||entries.some(([key])=>key!=='bins'))throw failure(400,'Choose only a waveform bin count.');
        return{data:await g.audioWaveform(id,{bins:waveformBins(q.bins),signal})};
      }
      if(match[2]==='/record'){if(method!=='DELETE')throw failure(405,'Method not allowed');return{data:await g.removeImageRecord(id)};}
      if(!match[2]&&method==='GET')return{data:await g.detail(id)};
      if(match[2]==='/file'&&['GET','HEAD'].includes(method)){const r=g.row(id);return{file:await g.openFile(r)};}
      if(match[2]==='/thumbnail'&&['GET','HEAD'].includes(method))return{file:await g.thumbnail(id)};
      if(match[2]==='/resolve'&&method==='POST')return{data:await g.detail(id,{remote:true})};
      if(match[2]==='/model-lookup'&&method==='POST'){
        if(body.force!==undefined&&typeof body.force!=='boolean')throw failure(400,'Retry must be enabled or disabled.');
        if(!g.requestFilenameLookup)throw failure(503,'Civitai filename lookup is unavailable.');
        // One visible image grants lookup scope. Verify its current registered
        // original before queuing names, never every image in a scanned folder.
        const before=g.row(id),verified=await g.openFile(before);await verified.handle.close();
        const current=g.row(id);
        if(current.signature!==before.signature||current.metadata_signature!==current.signature||current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const details=await g.detail(id);
        // The user's answer to an offered file-name match: it is kept per file name, so it holds for every picture that names that file.
        if(body.choice!==undefined){
          if(!g.answerFilenameMatch)throw failure(503,'Civitai filename lookup is unavailable.');
          const asked=details.relations.find(relation=>relation.referenceKey===body.referenceKey);
          if(!asked||!asked.canLink||asked.userLink)throw failure(409,'The model reference changed. Reload the image details.');
          if(body.modelId!==undefined&&(typeof body.modelId!=='string'||body.choice!=='clear'&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&candidate.offer)&&!(asked.candidates||[]).some(candidate=>candidate.id===body.modelId&&String(candidate.basis).startsWith('filename'))))throw failure(409,'The model reference changed. Reload the image details.');
          g.answerFilenameMatch(asked.reference,body.choice,body.modelId);g.scheduleRelations();return{data:await g.detail(id)};
        }
        for(const relation of details.relations){
          // A model waiting for the user's yes or no about a library file is not sent to Civitai meanwhile.
          if(!relation.canLink||relation.userLink||relation.remote||(relation.candidates||[]).some(candidate=>['exact','resource'].includes(candidate.confidence)||candidate.offer))continue;
          g.requestFilenameLookup(relation.reference,{force:body.force===true});
        }
        return{data:await g.detail(id)};
      }
      if(match[2]==='/model-links'&&['POST','DELETE'].includes(method)){
        const before=g.row(id),verified=await g.openFile(before);await verified.handle.close();
        const current=g.row(id);if(current.signature!==before.signature)throw failure(409,'The image changed. Reload its details before changing model links.');
        if(current.metadata_revision!==galleryMetadataRevision(current.format))throw failure(409,'Image metadata is still being prepared. Reload its details shortly.');
        const references=generationModelReferences(normalizeCachedGeneration(decodeGalleryMetadata(current.metadata,{}),{filename:current.file}));
        if(method==='POST')g.modelLinks.link(current,references,body);else g.modelLinks.unlink(current,references,body);
        g.scheduleRelations();return{data:await g.detail(id)};
      }
      if(match[2]==='/favorite'&&method==='POST'){g.row(id);g.db.prepare('UPDATE images SET favorite=? WHERE id=?').run(body.favorite?1:0,id);return{data:{id,favorite:!!body.favorite}};}
      if(match[2]==='/annotation'&&method==='POST'){
        if(!annotationBody||typeof annotationBody!=='object'||Array.isArray(annotationBody))throw failure(400,'Image annotations must be an object.');
        const current=g.row(id),saved=json(current.annotation,{});
        const annotation=saved&&typeof saved==='object'&&!Array.isArray(saved)?{...saved}:{};
        for(const k of ['positive','negative','notes'])if(body[k]!==undefined){if(typeof body[k]!=='string'||body[k].length>32768)throw failure(400,'Image annotations are limited to 32,768 characters.');annotation[k]=body[k];}
        if(body.tags!==undefined)annotation.tags=normalizeGalleryTags(body.tags,{strict:true});
        // A title the user gives a sound or picture. The file and its own tags stay as they are; an empty title takes it away.
        if(body.title!==undefined){if(typeof body.title!=='string'||body.title.length>160||/[ -]/.test(body.title))throw failure(400,'A title is one line of at most 160 characters.');const title=body.title.trim();if(title)annotation.title=title;else delete annotation.title;}
        // Publish the saved annotation and its search projection together.
        // A manual edit is immediately searchable even when its source is paused.
        g.db.exec('SAVEPOINT gallery_annotation_write');
        try{
          g.db.prepare('UPDATE images SET annotation=? WHERE id=?').run(JSON.stringify(body.reset===true?{}:annotation),id);
          g.searchIndex.update(id);g.db.exec('RELEASE gallery_annotation_write');
        }catch(error){g.db.exec('ROLLBACK TO gallery_annotation_write; RELEASE gallery_annotation_write');throw error;}
        g.preparationProgress(current.source_id);g.scheduleSearch();
        return{data:await g.detail(id)};
      }
      if(match[2]==='/collections'&&method==='POST'){g.row(id);if(!Array.isArray(body.ids)||body.ids.length>100)throw failure(400,'Choose at most 100 collections.');const ids=[...new Set(body.ids)];if(ids.some(cid=>!g.db.prepare('SELECT id FROM collections WHERE id=?').get(String(cid))))throw failure(400,'A collection no longer exists.');g.db.exec('BEGIN');try{g.db.prepare('DELETE FROM collection_images WHERE image_id=?').run(id);for(const cid of ids)g.db.prepare('INSERT INTO collection_images VALUES(?,?)').run(cid,id);g.db.exec('COMMIT');}catch(e){g.db.exec('ROLLBACK');throw e;}return{data:{id,collections:ids}};}
    }
    if(route==='/api/gallery/collections'){
      if(method==='GET')return{data:{items:g.listCollections(q),...g.productionStatus(productionState)}};
      if(method==='POST'){const name=typeof body.name==='string'?body.name.trim():'';if(!name||name.length>120)throw failure(400,'Enter a collection name (up to 120 characters).');if(g.db.prepare('SELECT id FROM collections WHERE name=?').get(name))throw failure(409,'A collection already uses this name.');const id='collection_'+randomUUID();g.db.prepare('INSERT INTO collections VALUES(?,?,?)').run(id,name,now());return{status:201,data:{id,name}};}
    }
    match=route.match(/^\/api\/gallery\/collections\/([^/]+)$/);
    if(match&&method==='DELETE'){g.db.prepare('DELETE FROM collections WHERE id=?').run(match[1]);return{data:{removed:true}};}
    throw failure(405,'This Gallery action is not supported.');
  }
  return{get handle(){return handle;}};
}
