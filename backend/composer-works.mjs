import { mkdir, readFile, readdir, lstat } from 'node:fs/promises';
import path from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createWorksStore } from './works-store.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { applyAuthoringStatePatches } from './authoring-state-patch.mjs';
import { fail } from './app-error.mjs';
import { readVideoProjects, setVideoProjectsAside } from './video-works.mjs';
import { savedVideoFile } from './comfy-video-project-records.mjs';
import { COMPOSER_WORK_LIMIT } from '../shared/composer-work-merge.js';
import { isObject as object } from './plain-values.mjs';

const kinds=['image','music','voice','motion','video'];
const MAX_BYTES=32*1024*1024;
const timestamp=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(value)&&Number.isFinite(Date.parse(value));
const identifier=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
const stamp=value=>Date.parse(value)||0;
function deletionMarkers(value){
  if(value===undefined)return [];
  if(!Array.isArray(value))throw fail(400,'Invalid deleted work markers.');
  const markers=new Map();
  for(const row of value){
    if(!object(row)||!identifier(row.id)||!timestamp(row.deletedAt))throw fail(400,'Invalid deleted work marker.');
    const prior=markers.get(row.id);if(!prior||stamp(row.deletedAt)>stamp(prior.deletedAt))markers.set(row.id,{id:row.id,deletedAt:row.deletedAt});
  }
  return [...markers.values()];
}
export function normalizeComposerWorks(value) {
  if(!object(value)||!Array.isArray(value.items)||!Array.isArray(value.openIds)||value.openIds.length>16)throw fail(400,'Invalid composer work collection.');
  const identifiers=new Set();
  const items=value.items.map(item=>{
    if(!object(item)||!identifier(item.id)||identifiers.has(item.id))throw fail(400,'Invalid or duplicate work identifier.');
    identifiers.add(item.id);
    if(typeof item.title!=='string'||!item.title.trim()||item.title.length>160||/[\u0000-\u001f]/.test(item.title))throw fail(400,'Invalid work name.');
    if(!object(item.snapshot))throw fail(400,'Invalid work snapshot.');
    if(typeof item.updatedAt!=='string'||!Number.isFinite(Date.parse(item.updatedAt)))throw fail(400,'Invalid work date.');
    if(item.saveKind!==undefined&&!['auto','manual'].includes(item.saveKind))throw fail(400,'Invalid work save kind.');
    // kept: the person named, saved or copied it, so it stands in the list of works before anything was made in it.
    // autoTitle: the name the app gave from the work's content. It only counts while it still equals the title.
    if(item.autoTitle!==undefined&&(typeof item.autoTitle!=='string'||item.autoTitle.length>160))throw fail(400,'Invalid automatic work name.');
    for(const key of ['savedAt','deletedAt','restoredAt'])if(item[key]!==undefined&&!timestamp(item[key]))throw fail(400,'Invalid work '+key+'.');
    if(item.deletedAt&&item.restoredAt&&Date.parse(item.deletedAt)<=Date.parse(item.restoredAt))throw fail(400,'Invalid work deletion date.');
    return {id:item.id,title:item.title.trim(),snapshot:structuredClone(item.snapshot),updatedAt:item.updatedAt,
      ...(item.saveKind?{saveKind:item.saveKind}:{}),...(item.kept===true?{kept:true}:{}),...(item.autoTitle&&item.autoTitle===item.title.trim()?{autoTitle:item.autoTitle}:{}),...Object.fromEntries(['savedAt','deletedAt','restoredAt'].filter(key=>item[key]!==undefined).map(key=>[key,item[key]]))};
  });
  if(items.filter(item=>!item.deletedAt).length>COMPOSER_WORK_LIMIT)throw fail(400,`One kind keeps at most ${COMPOSER_WORK_LIMIT} works outside the trash. Delete some before adding more.`);
  const openIds=[...new Set(value.openIds)];
  if(openIds.length!==value.openIds.length||openIds.some(id=>!identifiers.has(id)||items.find(item=>item.id===id).deletedAt)||typeof value.activeId!=='string'||(value.activeId&&!openIds.includes(value.activeId))||(!value.activeId&&openIds.length))throw fail(400,'Invalid open work tabs.');
  const markers=deletionMarkers(value.tombstones),result={items,openIds,activeId:value.activeId,...(markers.length?{tombstones:markers}:{})};
  if(Buffer.byteLength(JSON.stringify(result))>MAX_BYTES)throw fail(413,'Composer work collection exceeds 32 MiB.');
  return result;
}

// Deleted authoring belongs in the server archive, not the live catalog sent to
// every browser. Compact identity markers remain indefinitely: omission by an
// older client is never permission to resurrect the work or discard its archive.
function compactWorks(value){
  const markers=new Map(deletionMarkers(value.tombstones).map(row=>[row.id,row]));
  for(const item of value.items)if(item.deletedAt){const prior=markers.get(item.id);if(!prior||stamp(item.deletedAt)>stamp(prior.deletedAt))markers.set(item.id,{id:item.id,deletedAt:item.deletedAt});}
  const items=value.items.filter(item=>!item.deletedAt).filter(item=>{
    const marker=markers.get(item.id);if(!marker)return true;
    if(stamp(item.restoredAt)>stamp(marker.deletedAt)){markers.delete(item.id);return true;}
    return false;
  });
  const ids=new Set(items.map(item=>item.id)),openIds=value.openIds.filter(id=>ids.has(id)),activeId=openIds.includes(value.activeId)?value.activeId:openIds[0]||'';
  return normalizeComposerWorks({items,openIds,activeId,...(markers.size?{tombstones:[...markers.values()]}:{})});
}

// Full-collection writes from an older client must not erase a tombstone or
// mistake an omitted deletion field for an explicit restore.
function preserveWorkLifecycle(incoming,previous){
  const candidates=new Map(incoming.items.map(item=>[item.id,item]));
  const markers=new Map(deletionMarkers(previous.tombstones).map(row=>[row.id,row]));
  for(const marker of deletionMarkers(incoming.tombstones)){const prior=markers.get(marker.id);if(!prior||stamp(marker.deletedAt)>stamp(prior.deletedAt))markers.set(marker.id,marker);}
  for(const prior of previous.items){
    const next=candidates.get(prior.id);
    if(prior.restoredAt){
      if(!next)candidates.set(prior.id,structuredClone(prior));
      else if(next.deletedAt&&Date.parse(next.deletedAt)<=Date.parse(prior.restoredAt))candidates.set(prior.id,structuredClone(prior));
      else if(!next.deletedAt&&(!next.restoredAt||Date.parse(next.restoredAt)<Date.parse(prior.restoredAt)))next.restoredAt=prior.restoredAt;
    }else if(!next&&!markers.has(prior.id))candidates.set(prior.id,structuredClone(prior));
    const retained=candidates.get(prior.id);
    if(retained&&retained.saveKind===undefined&&isDeepStrictEqual(retained.snapshot,prior.snapshot)){
      if(prior.saveKind)retained.saveKind=prior.saveKind;
      if(prior.savedAt)retained.savedAt=prior.savedAt;
    }
  }
  const items=[...candidates.values()],openIds=incoming.openIds.filter(id=>!candidates.get(id)?.deletedAt);
  const activeId=openIds.includes(incoming.activeId)?incoming.activeId:openIds[0]||'';
  return compactWorks(normalizeComposerWorks({items,openIds,activeId,...(markers.size?{tombstones:[...markers.values()]}:{})}));
}

// videoProject: a saved video work as Reminique reads it, with its takes looked up in the ComfyUI jobs.
export async function createComposerWorksService({dataDir,memoryHistory,referenceMutation=task=>task(),onCopiesReleased=()=>{},onWorkDeleted=()=>{},videoProject=()=>null,faces=()=>({})}) {
  if(typeof referenceMutation!=='function')throw new TypeError('Use the shared reference mutation guard.');
  await mkdir(dataDir,{recursive:true});
  const file=path.join(dataDir,'composer-works.json');
  let collections={};const pendingArchives=new Map();let fromFile=false;
  try {
    const stored=JSON.parse(await readFile(file,'utf8'));
    if(![1,2].includes(stored.schemaVersion))throw new Error('Unsupported composer work storage version.');
    for(const kind of kinds)if(stored.collections?.[kind]){
      const row=stored.collections[kind];
      if(!Number.isSafeInteger(row.revision)||row.revision<0)throw new Error('Invalid composer work storage revision.');
      const legacy=normalizeComposerWorks(row.state);
      for(const item of legacy.items)if(item.deletedAt)pendingArchives.set(kind+':'+item.id,{kind,item});
      collections[kind]={revision:row.revision,state:compactWorks(legacy)};
    }
    fromFile=true;
  }catch(error){if(error.code!=='ENOENT')throw error;}
  // Saved works live in works.sqlite3 (2026-12-16). A kind still only in the old file is brought in once, read back and
  // compared; when every kind matches, the old file is set aside as composer-works.json.moved-<time> (kept, not
  // deleted). If anything does not match, nothing is moved and the old file keeps being used as before.
  const works=createWorksStore({dataDir});let useDatabase=true;
  try {
    const moved=[];
    // While the old file is still there the move is unfinished and the file is the truth: it is brought in again.
    for(const kind of kinds){
      if(!fromFile&&works.has(kind)){collections[kind]=works.read(kind);continue;}
      if(!collections[kind]){if(fromFile&&works.has(kind))works.forget(kind);continue;}
      works.bringIn(kind,collections[kind],'composer-works.json');moved.push(kind);
      if(!isDeepStrictEqual(works.read(kind),collections[kind]))throw new Error('The saved '+kind+' works did not read back the same from the database.');
    }
    if(fromFile)await replaceAtomicFile(file,file+'.moved-'+new Date().toISOString().replace(/[:.]/g,'-'));
  }catch(error){
    // Without the old file the database is the only copy: keep it and refuse to start rather than start empty.
    if(!fromFile){works.close();throw fail(503,'The saved works could not be read from works.sqlite3. They were kept unchanged; restart AWIW before editing works. ('+error.message+')');}
    // The old file stays in use, so the database copy is cleared: the next start must not read an older copy.
    for(const kind of kinds)works.forget(kind);
    console.error('AWIW saved works stay in composer-works.json:',error.message);useDatabase=false;
  }
  // Create > Video kept one project file per work until 2026-12-23. They are brought in once, read back and compared; then the
  // folder is set aside, not deleted. If that fails the other kinds work as usual and Video says why it cannot be opened.
  const videoProjects=path.join(dataDir,'comfy','video-projects');let videoProblem='';
  try{
    const old=await readVideoProjects(videoProjects);
    if(old&&!useDatabase)throw new Error('works.sqlite3 is not in use yet.');
    if(old){
      const kept=collections.video,known=new Set([...(kept?.state.items||[]),...(kept?.state.tombstones||[])].map(item=>item.id));
      const next={revision:(kept?.revision||0)+1,state:compactWorks(normalizeComposerWorks({openIds:[],activeId:'',...kept?.state,items:[...old.items.filter(item=>!known.has(item.id)),...(kept?.state.items||[])]}))};
      works.bringIn('video',next,'comfy/video-projects');
      if(!isDeepStrictEqual(works.read('video'),next))throw new Error('The saved video works did not read back the same from the database.');
      await setVideoProjectsAside(videoProjects);collections.video=next;
      if(old.left.length)console.log('AWIW kept these old video works only in the folder set aside, as they join several clips or cannot be read: '+old.left.join(', '));
    }
  }catch(error){videoProblem=error.message;if(collections.video)works.bringIn('video',collections.video,'');else works.forget('video');console.error('AWIW could not bring in the saved video works. Their files were kept:',error.message);}
  const store=useDatabase?null:createAtomicStateStore({path:file,initialState:{schemaVersion:2,collections}});
  let mutations=Promise.resolve();
  const get=kind=>structuredClone(collections[kind]||{revision:0,state:{items:[],openIds:[],activeId:''}});
  async function commit(kind,state,revision) {
    return referenceMutation(async()=>{
      if(get(kind).revision!==revision)throw fail(409,'This work collection was changed in another window. Your local changes have been preserved.');
      const safeState=preserveWorkLifecycle(state,get(kind).state);
      const previous=get(kind).state,deletedMarkers=new Map((safeState.tombstones||[]).map(row=>[row.id,row])),alreadyDeleted=new Set((previous.tombstones||[]).map(row=>row.id));
      for(const item of state.items)if(deletedMarkers.has(item.id)&&!alreadyDeleted.has(item.id))pendingArchives.set(kind+':'+item.id,{kind,item:{...structuredClone(item),deletedAt:deletedMarkers.get(item.id).deletedAt}});
      for(const item of previous.items)if(deletedMarkers.has(item.id)&&!alreadyDeleted.has(item.id)&&!pendingArchives.has(kind+':'+item.id))pendingArchives.set(kind+':'+item.id,{kind,item:{...structuredClone(item),deletedAt:deletedMarkers.get(item.id).deletedAt}});
      // Archive first, publish the deletion marker second. If either write fails,
      // the previous live catalog remains authoritative and can safely retry.
      for(const {kind:archiveKind,item} of pendingArchives.values()){
        const directory=path.join(dataDir,'composer-work-archive',archiveKind);await mkdir(directory,{recursive:true});
        const archive=createAtomicStateStore({path:path.join(directory,createHash('sha256').update(item.id).digest('hex')+'.json'),initialState:null});
        const prior=archiveKind===kind?previous.items.find(row=>row.id===item.id):null;
        await archive.save({schemaVersion:1,kind:archiveKind,work:item,...(prior&&!isDeepStrictEqual(prior.snapshot,item.snapshot)?{previousWork:prior}:{})});await archive.flush();
      }
      const next={...collections,[kind]:{revision:revision+1,state:safeState}};
      const deletedNow=[...pendingArchives.values()];
      if(useDatabase)works.save(kind,next[kind]);else await store.save({schemaVersion:2,collections:next});pendingArchives.clear();
      if(kind==='video')rememberVideos(collections[kind]?.state,safeState);else memoryHistory?.commit(kind,collections[kind]?.state,safeState);
      collections=next;
      for(const {kind:deletedKind,item} of deletedNow){
        announceDeleted(deletedKind,[item]);
        void Promise.resolve().then(()=>onWorkDeleted(deletedKind,item.id)).catch(error=>console.error('AWIW could not remove what belonged to a deleted '+deletedKind+' work:',error.message));
      }
      // The working copies (edit pictures, start pictures, clips) only a deleted work named are deleted with it.
      for(const {kind:deletedKind,item} of deletedNow)try{void Promise.resolve(onCopiesReleased({reason:'deleted-'+deletedKind+'-work',label:item.title||item.name||item.id,text:JSON.stringify(item)})).catch(()=>{});}catch{/* never blocks the deletion */}
      return get(kind);
    });
  }
  // One save carries a single set of one-use control receipts for all changed works.
  function rememberVideos(before,after){
    if(!memoryHistory)return;
    const old=new Map((before?.items||[]).map(item=>[item.id,item])),now=new Map(after.items.map(item=>[item.id,item]));
    const previous=[],current=[];
    for(const id of new Set([...old.keys(),...now.keys()])){
      const a=old.get(id),b=now.get(id);if(isDeepStrictEqual(a,b))continue;
      const prior=a&&videoProject(a),next=b&&videoProject(b);
      if(prior)previous.push(prior);
      if(next)current.push(next);
    }
    if(previous.length||current.length)memoryHistory.commit('video',previous,current,savedVideoFile);
  }
  // A take finishes after its work was saved. Its result is remembered once, when its file is known.
  const finished=new Set();
  function videoRunFinished(promptId){
    const item=collections.video?.state.items.find(row=>row.snapshot.jobIds?.includes(promptId));
    if(!memoryHistory||!item||finished.has(promptId))return;
    const after=videoProject(item),take=after?.scenes[0].candidates.find(row=>row.promptId===promptId);
    try{if(take?.status!=='complete')return;savedVideoFile(take);}catch{return;}
    finished.add(promptId);
    memoryHistory.commit('video',{...after,scenes:after.scenes.map(scene=>({...scene,candidates:scene.candidates.filter(row=>row!==take)}))},after,savedVideoFile);
  }
  // A deleted work takes the runs it alone owned along (its snapshot's jobIds). The owner of those runs follows the
  // deletions of its kind: it hears the run IDs no live work still lists, once when it starts following (works deleted
  // before, kept in composer-work-archive) and after each deletion. Deleted works have no restore, so deletion is final.
  const followers=new Map();
  const workRunIds=item=>[item?.snapshot,item?.previousWork?.snapshot].flatMap(snapshot=>Array.isArray(snapshot?.jobIds)?snapshot.jobIds:[]).filter(id=>typeof id==='string');
  function orphanedRuns(kind,items){
    const live=new Set((collections[kind]?.state?.items||[]).filter(item=>!item.deletedAt).flatMap(workRunIds));
    return [...new Set(items.flatMap(workRunIds))].filter(id=>!live.has(id));
  }
  function announceDeleted(kind,items,only){
    const ids=orphanedRuns(kind,items);if(!ids.length)return;
    for(const forget of only?[only]:followers.get(kind)||[])Promise.resolve().then(()=>forget(ids)).catch(error=>console.error('AWIW could not remove the runs of a deleted '+kind+' work:',error.message));
  }
  function followDeletedWorkRuns(kind,forget){
    if(!kinds.includes(kind)||typeof forget!=='function')throw new TypeError('Follow the deleted works of one known kind with a run-removal function.');
    if(!followers.has(kind))followers.set(kind,new Set());followers.get(kind).add(forget);
    void enqueue(async()=>{
      const directory=path.join(dataDir,'composer-work-archive',kind),archived=[];
      for(const entry of await readdir(directory,{withFileTypes:true}).catch(()=>[])){
        if(!/^[a-f0-9]{64}\.json$/.test(entry.name)||!entry.isFile())continue;
        try{const record=JSON.parse(await readFile(path.join(directory,entry.name),'utf8'));archived.push({...record?.work,previousWork:record?.previousWork});}catch{/* an unreadable archive names no runs */}
      }
      announceDeleted(kind,archived,forget);
    }).catch(error=>console.error('AWIW could not read the deleted '+kind+' works:',error.message));
    return ()=>followers.get(kind)?.delete(forget);
  }
  function enqueue(operation) {
    const result=mutations.then(operation);
    mutations=result.catch(()=>{});
    return result;
  }
  function save(kind,body) {
    const state=normalizeComposerWorks(body?.state), revision=body?.revision;
    if(!Number.isSafeInteger(revision)||revision<0)throw fail(400,'Invalid work revision.');
    return enqueue(()=>commit(kind,state,revision));
  }
  // A completed transcription adds one closed, manually saved Voice work.
  // Admission and publication share the normal collection mutation queue, so
  // other browser edits, active tabs and deletion markers cannot be replaced.
  function saveVoiceTranscriptWork(item,runId) {
    if(!identifier(runId)||!object(item)||item.id!=='voice-transcript-'+runId)throw fail(400,'Choose one exact completed Voice transcription.');
    return enqueue(async()=>{
      const current=get('voice');
      if(current.state.tombstones?.some(row=>row.id===item.id))throw fail(409,'This saved Voice work was deleted. It was not restored.');
      const existing=current.state.items.find(row=>row.id===item.id);
      if(existing){
        if(!existing.snapshot.jobIds?.includes(runId))throw fail(409,'This work identity belongs to different Voice content.');
        return {workId:existing.id,type:'voice-work',route:'#composer/voice'};
      }
      const next=normalizeComposerWorks({...current.state,items:[...current.state.items,item]});
      await commit('voice',next,current.revision);
      return {workId:item.id,type:'voice-work',route:'#composer/voice'};
    });
  }
  // Which saved Create works hold these pictures (live and trashed drafts), by name, to say why a file was kept.
  async function referencingWorks(assetIds){
      const wanted=new Set([...assetIds].filter(id=>typeof id==='string'&&id)),found=[];if(!wanted.size)return found;
      const holds=value=>{let hit=new Set();const visit=v=>{if(Array.isArray(v)){for(const x of v)visit(x);}else if(v&&typeof v==='object')for(const [key,item] of Object.entries(v)){
        if(['assetId','galleryId','sourceAssetId','sourceId','resultAssetId','thumbnailAssetId','originalAssetId'].includes(key)&&typeof item==='string'&&wanted.has(item))hit.add(item);else if(item&&typeof item==='object')visit(item);}};visit(value);return hit;};
      const add=(kind,item,deleted)=>{for(const assetId of holds(item))found.push({assetId,kind,id:String(item.id||''),title:String(item.title||'').slice(0,200),deleted,workspace:String(item.snapshot?.workspace||'')});};
      for(const kind of kinds)for(const item of collections[kind]?.state?.items||[])add(kind,item,Boolean(item.deletedAt));
      for(const {kind,item} of pendingArchives.values())add(kind,item,true);
      for(const kind of kinds){
        const directory=path.join(dataDir,'composer-work-archive',kind);
        const entries=await readdir(directory,{withFileTypes:true}).catch(()=>[]);
        for(const entry of entries){if(!/^[a-f0-9]{64}\.json$/.test(entry.name)||!entry.isFile())continue;
          try{const item=JSON.parse(await readFile(path.join(directory,entry.name),'utf8'));add(kind,item?.item||item,true);}catch{/* unreadable archive: not named */}}
      }
      return found;
  }
  async function referenceUsage(){
      const assetIds=new Set(),promptIds=new Set();
      const visit=value=>{if(Array.isArray(value)){for(const item of value)visit(item);}else if(value&&typeof value==='object')for(const [key,item] of Object.entries(value)){
        if(['assetId','galleryId','sourceAssetId','sourceId'].includes(key)&&typeof item==='string'||['resultAssetId','thumbnailAssetId'].includes(key)&&typeof item==='string'&&/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(item))assetIds.add(item);
        else if(['promptId','jobId'].includes(key)&&typeof item==='string')promptIds.add(item);
        else if(key==='jobIds'&&Array.isArray(item)){for(const id of item)if(typeof id==='string')promptIds.add(id);visit(item);}
        else if(item&&typeof item==='object')visit(item);
      }};
      visit(collections);for(const item of pendingArchives.values())visit(item);
      // Deleted drafts remain restorable, so their exact references still
      // protect media. Read the existing archive only for a deletion review.
      for(const kind of kinds){
        const directory=path.join(dataDir,'composer-work-archive',kind);
        const info=await lstat(directory).catch(error=>{if(error.code==='ENOENT')return null;throw error;});
        if(!info)continue;if(!info.isDirectory()||info.isSymbolicLink())throw fail(409,'The saved-work archive cannot be verified.');
        for(const entry of await readdir(directory,{withFileTypes:true})){
          if(!/^[a-f0-9]{64}\.json$/.test(entry.name))continue;
          const file=path.join(directory,entry.name),stat=await lstat(file);
          if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_BYTES*2)throw fail(409,'The saved-work archive cannot be verified.');
          visit(JSON.parse(await readFile(file,'utf8')));
        }
      }
      return {assetIds,promptIds};
  }
  return {
    reminiqueWorks: async collect => { await mutations; collect(collections); },
    reminiqueVideos: async collect => { await mutations; return collect((collections.video?.state.items||[]).map(videoProject).filter(Boolean),savedVideoFile); },
    videoRunFinished,
    itemsOf:async kind=>{await mutations;return get(kind).state.items;},
    referenceUsage,
    referencingWorks,
    referencedAssetIds:async()=>(await referenceUsage()).assetIds,
    saveVoiceTranscriptWork,
    followDeletedWorkRuns,
    async handle({method,path:route,body,query}) {
      if (route === '/api/composer/works/music/mcp/work') {
        const values = query instanceof URLSearchParams ? Object.fromEntries(query) : query || {};
        if (method === 'GET') {
          if (Object.keys(values).some(key => key !== 'workId') || !identifier(values.workId)) throw fail(400, 'Choose one exact Music work.');
          const current = get('music'), item = current.state.items.find(item => item.id === values.workId && !item.deletedAt);
          if (!item || current.state.tombstones?.some(row => row.id === values.workId)) throw fail(404, 'The active Music work was not found.');
          const snapshot = item.snapshot, draft = snapshot.draft;
          if (!object(draft)) throw fail(409, 'This Music work has no native generation draft.');
          const text = (value, maximum) => typeof value === 'string' ? value.slice(0, maximum) : '';
          const materials = Object.fromEntries(['theme','keyphrase','mood','viewpoint','progression','repetition','language','themeIdea'].filter(key => typeof snapshot.materials?.[key] === 'string').map(key => [key, text(snapshot.materials[key], 2000)]));
          if (snapshot.materials?.locks) materials.locks = Object.fromEntries(['theme','keyphrase','mood','viewpoint','progression','repetition','language'].filter(key => Object.hasOwn(snapshot.materials.locks, key)).map(key => [key, snapshot.materials.locks[key] === true]));
          const sound = Object.fromEntries(['preset','vocalist','vocals','instruments','tempo'].filter(key => typeof snapshot.sound?.[key] === 'string').map(key => [key, text(snapshot.sound[key], 100)]));
          if (Number.isFinite(snapshot.sound?.version)) sound.version = snapshot.sound.version;
          if (snapshot.sound?.locks) sound.locks = Object.fromEntries(['preset','vocalist','vocals','instruments','tempo','customStyle'].filter(key => Object.hasOwn(snapshot.sound.locks, key)).map(key => [key, snapshot.sound.locks[key] === true]));
          // This is a writing context, not a shortened replacement snapshot.
          // The exact original style can remain private/large: a digest supports
          // equality while the patch touches only explicitly changed fields.
          return { data: { revision: current.revision, item: { ...Object.fromEntries(['id','title','updatedAt','savedAt','saveKind'].filter(key => item[key] !== undefined).map(key => [key,item[key]])),
            snapshot: { draft: {}, styleLocked: snapshot.styleLocked === true, ...(object(snapshot.materials) ? { materials } : {}), ...(object(snapshot.sound) ? { sound } : {}) } },
            styleDigest: createHash('sha256').update(JSON.stringify(draft.style ?? '')).digest('hex'),
            contextOnly: true, omittedFieldsPreserved: true } };
        }
        if (method === 'PATCH') {
          if (!object(body) || Object.keys(body).some(key => !['revision','workId','patches'].includes(key)) || !identifier(body.workId) || !Number.isSafeInteger(body.revision) || body.revision < 0) throw fail(400, 'Choose one exact Music work revision and writing change set.');
          const current = get('music');
          if (current.revision !== body.revision) throw fail(409, 'Music works changed. Read the current revision.');
          const index = current.state.items.findIndex(item => item.id === body.workId && !item.deletedAt);
          if (index < 0 || current.state.tombstones?.some(row => row.id === body.workId)) throw fail(404, 'The active Music work was not found.');
          const validPath = address => Array.isArray(address) && (['title','updatedAt','savedAt','saveKind'].includes(address[0]) && address.length === 1
            || address[0] === 'snapshot' && (address[1] === 'draft' && address.length === 3 && ['style','lyrics'].includes(address[2])
              || ['materials','sound'].includes(address[1]) && address.length >= 2));
          if (!Array.isArray(body.patches) || body.patches.some(patch => !['add','replace','remove'].includes(patch?.op) || !validPath(patch.path) || patch.from && !validPath(patch.from))) throw fail(400, 'Music writing patches cannot change engine selection, work identity, tabs or lifecycle.');
          current.state.items[index] = applyAuthoringStatePatches(current.state.items[index], body.patches, { roots: ['title','snapshot','updatedAt','savedAt','saveKind'] });
          const saved = await save('music', { revision: current.revision, state: current.state });
          return { data: { revision: saved.revision, workId: body.workId, committed: true, otherWorkAndSettingsPreserved: true } };
        }
        throw fail(405, 'Use the exact Music writing context read or patch method.');
      }
      // What each saved work is known by in the list: its newest results that are still kept.
      const shown=route.match(/^\/api\/composer\/works\/(image|music|voice|motion|video)\/faces$/);
      if(shown){
        if(method!=='GET')throw fail(405,'Method not allowed.');
        return {status:200,data:{faces:await faces(shown[1],collections[shown[1]]?.state.items||[])}};
      }
      const match=route.match(/^\/api\/composer\/works\/(image|music|voice|motion|video)$/);
      if(!match)return null;
      if(match[1]==='video'&&videoProblem)throw fail(503,'The saved video works could not be brought in. Their files were kept unchanged; restart AWIW to try again. ('+videoProblem+')');
      if(method==='GET')return {status:200,data:get(match[1])};
      if(method==='PUT')return {status:200,data:await save(match[1],body)};
      throw fail(405,'Method not allowed.');
    },
    async close(){await mutations;if(store)await store.flush();works.close();},
  };
}
