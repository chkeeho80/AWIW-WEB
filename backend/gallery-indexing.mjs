// Puts files on the list: registered folders, folder reads (scans), watching folders, and results the app saved.
// Part of the Gallery service (gallery.mjs), split out by what it does. It gets only what it uses; live holds the
// service's values that change while it runs, read when they are used.
import { promises as fs, watch as watchDirectory } from 'node:fs';
import { fileIdentity as identity, containsPath as inside, caseKey as relativeKeyOf, fileSignature as signature, pathKey as key } from './file-paths.mjs';
import { isAudio, isVideo } from './gallery-media-types.mjs';
import { managedComfyOutputDirectory, managedComfyPaths } from './comfy-managed-paths.mjs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { setImmediate as yieldTurn } from 'node:timers/promises';
import { failure, insertFileRow, json, now, refreshFileRow } from './gallery-common.mjs';
import { IMAGE_MIME, MEDIA_MIME } from './media-types.mjs';

export function createGalleryIndexing({appRoot,cacheDir,checked,dataDir,db,deletionSources,enqueuePreparation,listSources,memoryHistory,onActivity,preparationProgress,queries,relationIndex,removingSources,scans,schedulePreparation,scheduleSearch,searchIndex,source,startup,validateRoot,watchDebounceMs,watchStarts,watchers,writeProgress,live}){
  function stopWatch(id){
    const item=watchers.get(id);if(!item)return;clearTimeout(item.timer);item.watcher?.close();watchers.delete(id);
    const scan=scans.get(id);if(scan?.watchEntry===item)scan.cancel=true;
  }
  const currentWatch=(id,item)=>!live.closed&&!removingSources.has(id)&&watchers.get(id)===item;
  function queueWatch(id,filename,{retry=false}={}){
    const item=watchers.get(id);if(!item||!currentWatch(id,item))return;
    if(!retry){if(!filename)item.full=true;else if(item.paths.size<512)item.paths.add(String(filename));else item.full=true;}
    clearTimeout(item.timer);
    item.timer=setTimeout(async()=>{
      if(!currentWatch(id,item)||source(id).paused)return;
      if(scans.has(id)||deletionSources.has(id)){queueWatch(id,null,{retry:true});return;}
      const paths=item.full?null:[...item.paths];item.paths.clear();item.full=false;
      try{await scanSource(id,{watchEntry:item,paths});}
      catch(error){if(currentWatch(id,item))db.prepare('UPDATE sources SET watch_error=? WHERE id=?').run(error.message,id);}
    },Math.max(25,watchDebounceMs));item.timer.unref?.();
  }
  // A file being deleted or moved is out of reach; a new one beside it can be put on the list meanwhile.
  const held=(id,full)=>removingSources.has(id)||[...deletionSources.get(id)?.snapshots.values()||[]].some(item=>key(item.path)===key(full));
  function startWatch(id,{reconcile=true}={}){
    if(live.closed)return Promise.resolve();stopWatch(id);const s=source(id);if(!s.watch_enabled||removingSources.has(id))return Promise.resolve();
    const item={watcher:null,timer:null,paths:new Set(),full:false,starting:true,cancelReconcile:false};watchers.set(id,item);
    const task=(async()=>{
      try{
        await validateRoot(s);if(!currentWatch(id,item))return;
        item.watcher=watchDirectory(s.path,{recursive:true,persistent:false},(_event,filename)=>queueWatch(id,filename));item.watcher.on('error',error=>{if(currentWatch(id,item)){stopWatch(id);db.prepare('UPDATE sources SET watch_error=? WHERE id=?').run(error.message,id);}});
        db.prepare("UPDATE sources SET watch_error='' WHERE id=?").run(id);item.starting=false;
        if(reconcile&&!s.paused&&!item.cancelReconcile){if(scans.has(id))queueWatch(id);else await scanSource(id,{watchEntry:item});}
      }catch(error){if(currentWatch(id,item)){stopWatch(id);db.prepare("UPDATE sources SET status='error',error=?,watch_error=? WHERE id=?").run(error.message,error.message,id);const p=json(source(id).progress);if(p){p.status='error';p.error=error.message;writeProgress(id,p);}}}
    })().finally(()=>watchStarts.delete(task));watchStarts.add(task);return task;
  }
  async function registerSource(p,{scan=true,watch=true,managedOutput=false}={}){
    if(typeof watch!=='boolean')throw failure(400,'Folder watching must be enabled or disabled.');
    if(typeof p!=='string'||!path.isAbsolute(p)||p.length>32768)throw failure(400,'Enter the full image folder path.');
    const full=await fs.realpath(p).catch(()=>{throw failure(400,'The image folder does not exist.');});const info=await fs.lstat(full,{bigint:true});if(!info.isDirectory())throw failure(400,'Choose a folder.');
    const ownedOutput=managedOutput&&key(full)===key(managedComfyPaths(appRoot).outputDirectory);
    if((inside(dataDir,full)||inside(full,dataDir))&&!ownedOutput)throw failure(400,'Choose an image folder separate from the AWIW data folder.');
    const existing=db.prepare('SELECT * FROM sources').all();if(existing.some(s=>inside(s.path,full)||inside(full,s.path)))throw failure(409,'This folder overlaps an existing Gallery folder.');
    const id='gallery_source_'+randomUUID();db.prepare('INSERT INTO sources(id,path,path_key,name,identity,watch_enabled) VALUES(?,?,?,?,?,?)').run(id,full,key(full),path.basename(full)||full,identity(info),watch?1:0);
    onActivity({kind:'source',sourceKind:'gallery',data:{id,name:path.basename(full)||full,path:full}});
    // Attach before the first scan so concurrent changes are observed, without
    // starting a second full reconciliation for registration or batch imports.
    if(watch)await startWatch(id,{reconcile:false});
    if(scan)await scanSource(id);return listSources().find(s=>s.id===id);
  }
  const addSource=(p,options)=>registerSource(p,options);
  async function addManagedOutputSource(environment){
    // Every AWIW managed environment uses the same visible product output root.
    // Browser requests cannot opt into indexing private application state.
    const output=environment?managedComfyOutputDirectory(environment,{appRoot:appRoot}):managedComfyPaths(appRoot).outputDirectory;
    if(!output)throw failure(400,'Choose an AWIW managed environment.');
    await fs.mkdir(output,{recursive:true});
    if(key(await fs.realpath(output))!==key(output)||(await fs.lstat(output)).isSymbolicLink())throw failure(403,'The AWIW output folder was redirected.');
    // (A folder the person added above it holds these pictures already.)
    const existing=listSources().find(s=>inside(s.path,output));
    if(existing)return existing;
    const within=listSources().filter(s=>inside(output,s.path)).map(s=>s.id);
    return within.length?widenToOutput(output,within):registerSource(output,{managedOutput:true});
  }
  // Folders inside the output folder (an edit saved before the built-in ComfyUI was there) become the output folder itself.
  // The pictures keep their records, so favorites, tags and collections stay.
  async function widenToOutput(output,ids){
    if(ids.some(id=>removingSources.has(id)||deletionSources.has(id)))throw failure(409,'This Gallery folder has an active file operation.');
    const [id]=ids;
    for(const old of ids){removingSources.add(old);stopWatch(old);}
    try{
      for(const old of ids){const scan=scans.get(old);if(scan){scan.cancel=true;await scan.promise;}}
      await live.preparing;if(live.closed)throw failure(503,'Gallery is closed.');
      const info=await fs.lstat(output,{bigint:true}),place=db.prepare('UPDATE images SET source_id=?,relative_path=?,relative_key=?,folder=? WHERE id=?');
      db.exec('BEGIN IMMEDIATE');try{
        // The longest path first: a new path never meets one that still waits for its own.
        for(const old of ids){const root=source(old).path;for(const r of db.prepare('SELECT id,relative_path FROM images WHERE source_id=? ORDER BY length(relative_key) DESC').all(old)){
          const relative=path.relative(output,path.join(root,r.relative_path)),folder=path.dirname(relative);place.run(id,relative,relativeKeyOf(relative),folder==='.'?'':folder,r.id);
        }}
        for(const old of ids.slice(1)){db.prepare('UPDATE preparation SET source_id=? WHERE source_id=?').run(id,old);db.prepare('DELETE FROM sources WHERE id=?').run(old);}
        db.prepare("UPDATE sources SET path=?,path_key=?,name=?,identity=?,status='idle',error='',scan=NULL,progress=NULL,watch_enabled=1,watch_error='' WHERE id=?").run(output,key(output),path.basename(output),identity(info),id);
        db.exec('COMMIT');
      }catch(error){db.exec('ROLLBACK');throw error;}
      queries.invalidateFolders();
    }finally{for(const old of ids)removingSources.delete(old);}
    await startWatch(id,{reconcile:false});await scanSource(id);return listSources().find(s=>s.id===id);
  }
  // The folder a saved result is listed under when none holds it yet: the whole output folder for anything inside it.
  async function sourceForSaved(output,options){
    return inside(managedComfyPaths(appRoot).outputDirectory,output)?addManagedOutputSource():registerSource(output,options);
  }
  async function indexImageAsset(filename,{outputRoot,expectedSignature,previewPath='',postprocessing}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(typeof filename!=='string'||!path.isAbsolute(filename)||!IMAGE_MIME[path.extname(filename).toLowerCase()])throw failure(400,'Choose a saved still image.');
    const full=path.resolve(filename),info=await fs.lstat(full,{bigint:true});
    if(!info.isFile()||info.isSymbolicLink()||key(await fs.realpath(full))!==key(full))throw failure(403,'Only an unchanged regular image can be indexed.');
    const revision=signature(info);
    if(expectedSignature!==undefined&&revision!==expectedSignature)throw failure(409,'The saved image changed before it could be indexed.');
    const output=typeof outputRoot==='string'&&path.isAbsolute(outputRoot)&&inside(outputRoot,full)?path.resolve(outputRoot):path.dirname(full);
    let previewRevision='';
    if(previewPath){
      if(typeof previewPath!=='string'||!path.isAbsolute(previewPath)||!inside(output,previewPath)||key(previewPath)===key(full)||path.extname(previewPath).toLowerCase()!=='.png')throw failure(400,'Choose the matching SDR preview inside the saved image folder.');
      previewPath=path.resolve(previewPath);const preview=await fs.lstat(previewPath,{bigint:true});
      if(!preview.isFile()||preview.isSymbolicLink()||key(await fs.realpath(previewPath))!==key(previewPath))throw failure(403,'The SDR preview must be an unchanged regular image.');
      previewRevision=signature(preview);
    }
    const provenance=postprocessing===undefined?null:JSON.stringify(postprocessing);
    if(provenance&&Buffer.byteLength(provenance)>1024*1024)throw failure(413,'The image postprocessing record is too large.');
    let registered=listSources().find(s=>inside(s.path,full));
    if(!registered)registered=await sourceForSaved(output,{scan:false,watch:false});
    const s=source(registered.id);
    if(held(s.id,full))throw failure(409,'This image folder has an active file operation.');
    if(scans.has(s.id))await scans.get(s.id).promise;
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(held(s.id,full))throw failure(409,'This image folder has an active file operation.');
    await validateRoot(s);
    // Existing sources may cover a parent of outputRoot. Reuse the normal
    // registered-file checks so linked intermediate folders are rejected too.
    await checked(s,path.relative(s.path,full));
    if(previewPath)await checked(s,path.relative(s.path,previewPath));
    if(signature(await fs.lstat(full,{bigint:true}))!==revision||previewPath&&signature(await fs.lstat(previewPath,{bigint:true}))!==previewRevision)throw failure(409,'The saved image or its preview changed before indexing.');
    const relative=path.relative(s.path,full),relativeKey=relativeKeyOf(relative);
    let record=db.prepare('SELECT id,source_id,format,signature,availability FROM images WHERE source_id=? AND relative_key=?').get(s.id,relativeKey);
    if(record)record=refreshFileRow(db,record,info,revision);
    else record=insertFileRow(db,s.id,relative,info,revision);
    if(provenance||previewPath)db.prepare('INSERT INTO gallery_image_postprocessing(image_id,signature,preview_path,preview_signature,provenance) VALUES(?,?,?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,preview_path=excluded.preview_path,preview_signature=excluded.preview_signature,provenance=excluded.provenance').run(record.id,revision,previewPath,previewRevision,provenance||'{}');
    enqueuePreparation(record);queries.invalidateFolders();schedulePreparation();scheduleSearch();
    memoryHistory?.saved(record.id, Boolean(provenance),postprocessing);
    return{assetId:record.id,sourceId:s.id,path:full};
  }
  async function indexSavedOutput(filename,{film,musicVideo,voiceVideo,audioTrack,videoGeneration,musicGeneration,expectedSignature,outputRoot}={},mediaType='video'){
    const music=mediaType==='audio',generation=music?musicGeneration:voiceVideo?{...structuredClone(voiceVideo),kind:'voice-video',...(audioTrack?{audioTrack:structuredClone(audioTrack)}:{})}:videoGeneration,generationTable=music?'gallery_music_generations':'gallery_video_generations';
    if(live.closed)throw failure(503,'Gallery is closed.');
    if(typeof filename!=='string'||!path.isAbsolute(filename)||!(music?isAudio:isVideo)(path.extname(filename).slice(1)))throw failure(400,`Choose a saved ${music?'music':'video'} file.`);
    const full=path.resolve(filename),info=await fs.lstat(full,{bigint:true});
    if(!info.isFile()||info.isSymbolicLink()||key(await fs.realpath(full))!==key(full))throw failure(403,'Only an unchanged regular film can be indexed.');
    if(expectedSignature!==undefined&&signature(info)!==expectedSignature)throw failure(409,'The saved video changed before it could be indexed.');
    const generationText=generation?JSON.stringify(generation):null;
    const musicVideoText=musicVideo?JSON.stringify(musicVideo):null;
    if(musicVideoText&&musicVideoText.length>2*1024*1024)throw failure(413,'The music video production record is too large.');
    if(generationText&&generationText.length>256*1024)throw failure(413,'The video generation record is too large.');
    let registered=listSources().find(s=>inside(s.path,full));
    if(!registered){
      const output=generation&&typeof outputRoot==='string'&&path.isAbsolute(outputRoot)&&inside(outputRoot,full)?outputRoot:path.dirname(full);
      registered=await sourceForSaved(output,{scan:false,watch:!generation});
    }
    const s=source(registered.id);if(held(s.id,full))throw failure(409,'This film folder has an active file operation.');
    if(scans.has(s.id))await scans.get(s.id).promise;
    if(live.closed)throw failure(503,'Gallery is closed.');if(held(s.id,full))throw failure(409,'This film folder has an active file operation.');
    await validateRoot(s);
    let parent=path.dirname(full);while(key(parent)!==key(s.path)){const entry=await fs.lstat(parent);if(!entry.isDirectory()||entry.isSymbolicLink()||key(await fs.realpath(parent))!==key(parent))throw failure(403,'Film folders cannot be redirected.');parent=path.dirname(parent);}
    const current=await fs.lstat(full,{bigint:true});if(signature(current)!==signature(info))throw failure(409,'The film changed before it could be indexed.');
    if(live.closed)throw failure(503,'Gallery is closed.');
    const relative=path.relative(s.path,full),relativeKey=relativeKeyOf(relative);
    let record=db.prepare('SELECT id,source_id,format,signature,availability FROM images WHERE source_id=? AND relative_key=?').get(s.id,relativeKey);
    if(record&&generation){
      const saved=db.prepare(`SELECT signature,generation FROM ${generationTable} WHERE image_id=?`).get(record.id),previous=json(saved?.generation);
      if(saved&&saved.signature!==signature(info)&&previous?.environmentId===generation.environmentId&&previous?.promptId===generation.promptId&&previous?.fileIndex===generation.fileIndex)throw failure(409,'This recorded media was replaced after its settings were linked. Its previous generation settings cannot be attached to the changed file.');
    }
    if(record)record=refreshFileRow(db,record,info,signature(info));
    else record=insertFileRow(db,s.id,relative,info,signature(info));
    if(film){const provenance=JSON.stringify(film);if(provenance.length>256*1024)throw failure(413,'The saved film provenance is too large.');db.prepare('INSERT INTO gallery_director_films VALUES(?,?) ON CONFLICT(image_id) DO UPDATE SET provenance=excluded.provenance').run(record.id,provenance);}
    if(generationText)db.prepare(`INSERT INTO ${generationTable} VALUES(?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,generation=excluded.generation`).run(record.id,signature(info),generationText);
    if(musicVideoText)db.prepare('INSERT INTO gallery_music_videos VALUES(?,?,?) ON CONFLICT(image_id) DO UPDATE SET signature=excluded.signature,provenance=excluded.provenance').run(record.id,signature(info),musicVideoText);
    enqueuePreparation(record);queries.invalidateFolders();schedulePreparation();scheduleSearch();
    memoryHistory?.saved(record.id,true,film||musicVideo||generation);
    return{assetId:record.id,sourceId:s.id,path:full};
  }
  const indexSavedFilm=(filename,options)=>indexSavedOutput(filename,options,'video');
  const indexGeneratedMusic=(filename,options)=>indexSavedOutput(filename,options,'audio');
  async function scanSource(id,{watchEntry=null,paths=null,trigger=watchEntry?'watch':'manual'}={}){
    if(live.closed)throw failure(503,'Gallery is closed.');if(removingSources.has(id))throw failure(409,'This Gallery folder is being removed.');
    if(deletionSources.has(id))throw failure(409,'This Gallery folder has an active file operation.');
    if(watchEntry&&!currentWatch(id,watchEntry))return;
    const s=source(id),active=scans.get(id);
    if(active){
      // The active traversal may already have enumerated the changed folder.
      // Keep one follow-up reconciliation instead of acknowledging and losing
      // an explicit refresh. Overlapping requests share that full scan; normal
      // watcher notifications still use their existing debounced subtree scan.
      if(!active.followup||!watchEntry)active.followup={trigger,watchEntry};
      return listSources().find(x=>x.id===id);
    }
    if(s.paused)return listSources().find(x=>x.id===id);
    // A successful notification for one file cannot verify a previously failed
    // folder traversal. Recover that source with a complete reconciliation.
    if(paths&&s.status==='error')paths=null;
    const control={cancel:false,promise:null,watchEntry};
    const progress={runId:randomUUID(),trigger,status:'running',phase:'discovering',discovered:0,total:null,indexed:0,unchanged:0,updated:0,added:0,missing:0,metadata:{completed:0,total:null,failed:0},thumbnails:{completed:0,total:null,failed:0},search:{completed:0,total:null,failed:0},current:'',startedAt:now(),updatedAt:now(),error:''};
    let skipped=0;db.prepare("UPDATE sources SET status='scanning',error='',scan=? WHERE id=?").run(JSON.stringify({count:0,skipped}),id);writeProgress(id,progress);scans.set(id,control);
    const assertActive=()=>{if(control.cancel||live.closed)throw failure(409,'Scan paused. Previously indexed images are retained.');};
    control.promise=(async()=>{
      try{
        await validateRoot(s);assertActive();const targets=[];
        for(const candidate of paths?.length?paths:['']){
          if(typeof candidate!=='string'||path.isAbsolute(candidate)||candidate.includes('\0'))throw failure(403,'Invalid watcher path.');
          const full=path.resolve(s.path,candidate);if(!inside(s.path,full))throw failure(403,'Invalid watcher path.');
          const relative=path.relative(s.path,full);
          if(relative.split(path.sep).includes('.awiw-image-previews'))continue;
          if(!targets.some(t=>inside(t.full,full))){for(let i=targets.length-1;i>=0;i--)if(inside(full,targets[i].full))targets.splice(i,1);targets.push({full,relative});}
        }
        const files=[],seen=new Set(),queue=targets.map(t=>({...t,depth:0}));
        while(queue.length){
          assertActive();const current=queue.pop();if(current.depth>64)throw failure(400,'The folder hierarchy is too deep.');
          let info;try{info=await fs.lstat(current.full);}catch(error){if(error.code==='ENOENT'||error.code==='ENOTDIR')continue;throw error;}
          if(info.isSymbolicLink()){skipped++;continue;}
          if(current.relative)await checked(s,current.relative);
          if(info.isDirectory()){
            const dir=await fs.opendir(current.full);
            for await(const entry of dir){assertActive();if(entry.isSymbolicLink()){skipped++;continue;}const full=path.join(current.full,entry.name),relative=path.relative(s.path,full);
              if(entry.isDirectory()&&entry.name!=='.awiw-image-previews')queue.push({full,relative,depth:current.depth+1});
              else if(entry.isFile()&&MEDIA_MIME[path.extname(entry.name).toLowerCase()]){files.push({full,relative});progress.discovered++;if(progress.discovered>250000)throw failure(400,'This folder exceeds the 250,000 media file scan limit.');if(progress.discovered%256===0){progress.current=relative;writeProgress(id,progress);await yieldTurn();}}
            }
          }else if(info.isFile()&&MEDIA_MIME[path.extname(current.full).toLowerCase()]){files.push(current);progress.discovered++;}
        }
        progress.total=files.length;progress.phase='indexing';writeProgress(id,progress);
        const cachedNames=paths?null:new Set(await fs.readdir(cacheDir));
        for(let offset=0;offset<files.length;offset+=64){
          assertActive();const batch=[];
          for(const file of files.slice(offset,offset+64)){
            let info;try{info=await fs.lstat(file.full,{bigint:true});}catch(error){if(error.code==='ENOENT'){skipped++;continue;}throw error;}
            if(info.isSymbolicLink()||!info.isFile()){skipped++;continue;}batch.push({...file,info});
          }
          db.exec('BEGIN');try{
            for(const file of batch){
              const rel=file.relative,relkey=relativeKeyOf(rel),sig=signature(file.info);
              let old=db.prepare('SELECT id,source_id,format,signature,availability,metadata_signature,metadata_revision,thumbnail_signature FROM images WHERE source_id=? AND relative_key=?').get(id,relkey);
              if(old){seen.add(old.id);if(old.signature===sig&&old.availability==='available')progress.unchanged++;
                else{old=refreshFileRow(db,old,file.info,sig);progress.updated++;}
              }else{
                old=insertFileRow(db,id,rel,file.info,sig);seen.add(old.id);progress.added++;
              }
              enqueuePreparation(old,{cachedNames});progress.indexed++;progress.current=rel;
            }
            db.exec('COMMIT');
          }catch(error){db.exec('ROLLBACK');throw error;}
          queries.invalidateFolders();db.prepare('UPDATE sources SET scan=? WHERE id=?').run(JSON.stringify({count:progress.indexed,skipped}),id);writeProgress(id,progress);scheduleSearch();await yieldTurn();
        }
        await validateRoot(s);assertActive();
        const candidates=targets.some(t=>!t.relative)?db.prepare('SELECT id,relative_path,availability FROM images WHERE source_id=?').all(id):targets.flatMap(t=>{
          const relativeKey=relativeKeyOf(t.relative),prefix=relativeKey+path.sep;
          return db.prepare('SELECT id,relative_path,availability FROM images WHERE source_id=? AND (relative_key=? OR (relative_key>=? AND relative_key<?))').all(id,relativeKey,prefix,prefix+'\u{10ffff}');
        });
        for(let offset=0;offset<candidates.length;offset+=128){
          assertActive();db.exec('BEGIN');try{for(const old of candidates.slice(offset,offset+128)){
            if(!seen.has(old.id)&&old.availability!=='missing'&&targets.some(t=>inside(t.full,path.join(s.path,old.relative_path)))){db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(old.id);db.prepare('DELETE FROM preparation WHERE image_id=?').run(old.id);progress.missing++;}
          }db.exec('COMMIT');}catch(error){db.exec('ROLLBACK');throw error;}await yieldTurn();
        }
        assertActive();progress.phase='preparing';db.prepare("UPDATE sources SET status='ready',error='',scan=?,last_scan_at=? WHERE id=?").run(JSON.stringify({count:progress.indexed,skipped}),now(),id);writeProgress(id,progress);
        // Receipts are visible now, even while thumbnails and search catch up.
        memoryHistory?.modelExperience?.resultReviews?.wake();
      }catch(error){
        if(!live.closed&&!removingSources.has(id)){const paused=control.cancel||source(id).paused;progress.status=paused?'paused':'error';progress.error=paused?'':error.message;db.prepare("UPDATE sources SET status=?,error=?,scan=? WHERE id=?").run(paused?'paused':'error',paused?'':error.message,JSON.stringify({count:progress.indexed,skipped}),id);writeProgress(id,progress);}
      }finally{
        scans.delete(id);
        if(!live.closed&&!removingSources.has(id)){
          if(control.followup&&!source(id).paused&&!deletionSources.has(id))void scanSource(id,control.followup).catch(()=>{});
          preparationProgress(id,true);schedulePreparation();scheduleSearch();
        }
      }
    })();return listSources().find(x=>x.id===id);
  }
  async function pauseSource(id){
    const s=source(id);db.prepare("UPDATE sources SET paused=1,status='paused' WHERE id=?").run(id);const scan=scans.get(id);if(scan)scan.cancel=true;const item=watchers.get(id);if(item){clearTimeout(item.timer);item.cancelReconcile=true;}
    const p=json(s.progress);if(p){p.status='paused';writeProgress(id,p);}return listSources().find(x=>x.id===id);
  }
  async function waitForScans(){
    // A finishing scan can admit its coalesced successor. Drain until the
    // source owner is idle rather than observing only the first snapshot.
    for(;;){
      const pending=[...startup,...watchStarts,...[...scans.values()].map(scan=>scan.promise)];
      if(!pending.length)return;
      await Promise.allSettled(pending);
    }
  }
  async function resumeSource(id){
    source(id);db.prepare("UPDATE sources SET paused=0,error='' WHERE id=?").run(id);
    // Admit the refresh through the same owner while a prior scan drains.
    // Waiting here would release concurrent API requests in separate waves,
    // each scheduling another traversal after the first follow-up began.
    // A deliberate rescan can retry videos after decoder installation or a
    // temporary limit. Ordinary watcher events do not loop over omissions.
    for(const stage of ['metadata','thumbnail'])db.prepare(`UPDATE preparation SET ${stage}_state='pending',${stage}_error='',${stage}_reason='' WHERE source_id=? AND ${stage}_state='skipped' AND ${stage}_reason LIKE 'video-%'`).run(id);
    db.prepare("UPDATE preparation SET metadata_error=CASE WHEN metadata_state='failed' THEN '' ELSE metadata_error END,metadata_reason=CASE WHEN metadata_state='failed' THEN '' ELSE metadata_reason END,thumbnail_error=CASE WHEN thumbnail_state='failed' THEN '' ELSE thumbnail_error END,thumbnail_reason=CASE WHEN thumbnail_state='failed' THEN '' ELSE thumbnail_reason END,metadata_state=CASE WHEN metadata_state='failed' THEN 'pending' ELSE metadata_state END,thumbnail_state=CASE WHEN thumbnail_state='failed' THEN 'pending' ELSE thumbnail_state END,error='' WHERE source_id=?").run(id);
    searchIndex.retry(id);relationIndex.retry(id);scheduleSearch();
    if(source(id).watch_enabled&&!watchers.has(id))await startWatch(id,{reconcile:false});
    return scanSource(id);
  }
  return{get waitForScans(){return waitForScans;},get addSource(){return addSource;},get addManagedOutputSource(){return addManagedOutputSource;},get indexImageAsset(){return indexImageAsset;},get indexSavedFilm(){return indexSavedFilm;},get indexGeneratedMusic(){return indexGeneratedMusic;},get scanSource(){return scanSource;},get pauseSource(){return pauseSource;},get resumeSource(){return resumeSource;},get startWatch(){return startWatch;},get stopWatch(){return stopWatch;}};
}
