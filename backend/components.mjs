import {DatabaseSync} from 'node:sqlite';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {resolveHubModelPaths} from './comfy-model-hub-paths.mjs';
import {containsPath,inspectDownloadDirectory,pathKey} from './download-routing.mjs';
import {COMPONENT_KINDS,COMPONENT_ROLES,pairedModelFamilies} from './component-kinds.mjs';
import {createComponentFolderSync} from './component-folder-sync.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (code,message) => appFail(code, message);
const stamp=()=>new Date().toISOString();
const validKind=kind=>COMPONENT_KINDS.some(([id])=>id===kind);
const qget=(query,key)=>query?.get?query.get(key):query?.[key];
const verified=model=>model?.hashStatus==='ready'&&/^[a-f0-9]{64}$/i.test(model.hash||'');
const plainObject=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const signalAborted=Object.getOwnPropertyDescriptor(AbortSignal.prototype,'aborted').get;

// Only preferences and resumable operation state live here. Every model, source,
// classification and content hash remains in the shared Assets library.
export async function createComponentsService({dataDir,library,getEnvironment,listEnvironments=()=>[],getVerifiedHash=async()=>null,onActivity=()=>{},resolvePaths=resolveHubModelPaths,pollMs=300,discoveryPollMs=15000}={}){
  await fs.mkdir(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'components.sqlite3'));
  db.exec("PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY,data TEXT NOT NULL);");
  const read=(key,fallback)=>{const row=db.prepare('SELECT data FROM state WHERE key=?').get(key);return row?JSON.parse(row.data):fallback;};
  const write=(key,value)=>db.prepare('INSERT INTO state VALUES(?,?) ON CONFLICT(key) DO UPDATE SET data=excluded.data').run(key,JSON.stringify(value));
  let preference=read('settings',{visibility:'auto',activated:false}),job=read('job',null),timer=null,running=null,controller=null,activeScan=null,closed=false,registering=false,dirtyAll=true;
  let settingsStopped=false,settingsClosing,closePromise,folderSync;const settingsCalls=new Set();
  const dirtySources=new Set();
  if(job?.status==='running'){job.status='paused';job.error='The previous operation was interrupted. Resume when ready.';job.updatedAt=stamp();write('job',job);}
  function activate(){if(closed)throw fail(503,'Component settings are stopping.');if(!preference.activated){const next={...preference,activated:true};write('settings',next);preference=next;}folderSync?.request();return settings();}
  function settings(){return{...preference,visible:preference.visibility==='show'||preference.visibility==='auto'&&preference.activated};}
  function settingsOperation(work,{mutation=false}={}){
    return(value={},options={})=>{
      if(closed||settingsStopped)return Promise.reject(fail(503,'Component settings are stopping.'));
      let input,signal;
      try{
        if(!plainObject(value)||Object.keys(value).some(key=>!mutation||key!=='visibility')||!plainObject(options)||Object.keys(options).some(key=>key!=='signal'))throw new Error();
        input=structuredClone(value);signal=options.signal;
        if(signal!==undefined){if(!(signal instanceof AbortSignal))throw new Error();signalAborted.call(signal);}
      }catch{return Promise.reject(fail(400,'Provide supported component settings and valid cancellation options.'));}
      if(signal&&signalAborted.call(signal))return Promise.reject(fail(499,'The component settings operation was cancelled.'));
      const call=Promise.resolve().then(()=>{
        // A local save admitted before a disconnect still commits. Reading a
        // cancelled request has no persistence to finish.
        if(!mutation&&signal&&signalAborted.call(signal))throw fail(499,'The component settings operation was cancelled.');
        return structuredClone(work(input));
      });
      settingsCalls.add(call);void call.finally(()=>settingsCalls.delete(call)).catch(()=>{});return call;
    };
  }
  const operations=Object.freeze({readSettings:settingsOperation(settings),saveSettings:settingsOperation(({visibility})=>{
    if(!['auto','show','hide'].includes(visibility))throw fail(400,'Choose automatic, shown or hidden component visibility.');
    const next={...preference,visibility};write('settings',next);preference=next;return settings();
  },{mutation:true})});
  function closeSettings(){if(settingsClosing)return settingsClosing;settingsStopped=true;settingsClosing=Promise.allSettled([...settingsCalls]).then(()=>{});return settingsClosing;}
  if(listEnvironments().length)activate();
  const publicJob=()=>job?Object.fromEntries(Object.entries(job).filter(([key])=>!['scans','scanIndex','queue','cursor','scanFailed'].includes(key))):null;
  const save=()=>{if(!job)return;job.updatedAt=stamp();write('job',job);try{onActivity({kind:'component-hash',data:publicJob()});}catch{}};
  function sources(){const roots=library.listComponentRoots(),items=library.listSources();return items.filter(source=>roots.some(root=>root.sourceId===source.id)||source.componentCount>0).map(source=>({...source,modelCount:source.componentCount}));}
  function candidates(sourceIds,roots=[]){
    const items=[];for(const sourceId of sourceIds){let offset=0;while(true){const page=library.listModels({sourceId,scope:'components',sort:'name',limit:500,offset});for(const model of page.items)if(!roots.length||roots.some(root=>containsPath(root,model.path)))items.push({id:model.id,revision:model.fileRevision});offset+=page.items.length;if(!page.items.length||offset>=page.total)break;}}
    return items;
  }
  function schedule(){if(closed||timer||registering||job?.status==='paused'||job?.status!=='running'&&!dirtyAll&&!dirtySources.size)return;timer=setTimeout(()=>{timer=null;void tick();},pollMs);timer.unref?.();}
  function reconcilePending(){
    if(closed||registering||job?.status==='paused'||job?.status==='running'&&job.phase==='scan')return;
    const known=sources();
    if(dirtyAll){dirtyAll=false;for(const source of known)dirtySources.add(source.id);}
    const incoming=[];
    for(const sourceId of dirtySources){
      const source=known.find(item=>item.id===sourceId);
      if(!source||source.status!=='ready'||source.userPaused)continue;
      let offset=0;
      while(true){
        const page=library.listModels({sourceId,scope:'components',sort:'name',limit:500,offset});
        for(const model of page.items){
          // These are indexed, available revisions, never filename/size matches
          // against a previous location. Errors need a rescan or explicit retry.
          if(model.sourceId===sourceId&&model.availability==='available'&&model.sourceStatus==='ready'&&!verified(model)&&['idle','hashing'].includes(model.hashStatus))incoming.push({id:model.id,revision:model.fileRevision,sourceId,automatic:true});
        }
        offset+=page.items.length;if(!page.items.length||offset>=page.total)break;
      }
    }
    dirtySources.clear();if(!incoming.length)return;
    if(job?.status!=='running'){
      begin([], [...new Set(incoming.map(item=>item.sourceId))],{queue:incoming,origin:'automatic'});return;
    }
    let changed=false;
    for(const item of incoming){
      if(job.queue.some((queued,index)=>index>=job.cursor&&queued.id===item.id&&queued.revision===item.revision))continue;
      const pendingIndex=job.queue.findIndex((queued,index)=>index>=job.cursor&&queued.id===item.id);
      if(pendingIndex>=0)job.queue[pendingIndex]=item;else job.queue.push(item);
      if(!job.sourceIds.includes(item.sourceId))job.sourceIds.push(item.sourceId);
      changed=true;
    }
    if(changed){job.total=job.queue.length;save();}
  }
  async function step(){
    if(closed||job?.status!=='running')return;
    if(job.phase==='scan'){
      const selected=job.scans[job.scanIndex];
      if(selected){
        if(library.isSourceBusy(selected.sourceId)){job.current='Waiting for active source work';save();return;}
        activeScan=selected.sourceId;job.current=selected.paths.join('\n');save();
        try{await library.scanSource(selected.sourceId,{paths:selected.paths});const result=await library.waitForScan(selected.sourceId);if(job.status!=='running'||closed)return;if(result.status!=='ready'){job.failed++;job.scanFailed.push(selected.sourceId);job.error=[job.error,result.error||'The folder scan did not complete.'].filter(Boolean).join('\n');}job.scanIndex++;job.completed=job.scanIndex;save();}
        finally{activeScan=null;}
        return;
      }
      job.queue=candidates(job.sourceIds.filter(id=>!job.scanFailed.includes(id)),job.scans.flatMap(scan=>scan.paths));job.cursor=0;job.phase='hash';job.completed=0;job.total=job.queue.length;save();
    }
    if(job.phase==='waiting')job.phase='hash';
    const item=job.queue[job.cursor];
    if(!item){job.status=job.failed?'error':'complete';job.phase='complete';job.current='';job.finishedAt=stamp();save();return;}
    if(!library.canStartBackgroundHash()){job.phase='waiting';save();return;}
    const model=library.getModel(item.id);
    if(!model||model.fileRevision!==item.revision||model.availability!=='available'||model.sourceStatus!=='ready'){
      if(!item.automatic){job.failed++;job.error='Some component files changed or became unavailable. Scan their folders again.';}
      job.cursor++;job.completed++;save();return;
    }
    job.current=model.path;job.bytesCompleted=0;job.bytesTotal=model.sizeBytes;save();
    controller=new AbortController();
    try{
      if(!verified(model)){
        const proof=await getVerifiedHash(model.path);
        if(proof)await library.acceptVerifiedHash(proof);
        if(job.status!=='running'||closed)return;
      }
      // Even a cached SHA must pass the library's live file signature check.
      // Its ready-cache fast path opens/stats the file without streaming bytes.
      let last=0;
      await library.hashModel(model.id,{profile:'sha256',priority:'background',signal:controller.signal,onProgress:({completed,total})=>{job.bytesCompleted=completed;job.bytesTotal=total;if(Date.now()-last>300){last=Date.now();save();}}});
      await library.waitForHash(model.id);
      if(job.status!=='running'||closed||controller.signal.aborted)return;
      const result=library.getModel(model.id);
      if(!verified(result)){
        if(result?.hashStatus==='idle'){job.phase='waiting';return;}
        job.failed++;job.error=result?.hashError||'A component hash could not be verified.';
      }
      job.cursor++;job.completed++;job.bytesCompleted=job.bytesTotal;save();
    }catch(error){
      if(controller.signal.aborted||job.status!=='running'||closed)return;
      if(error.statusCode===409){job.phase='waiting';save();return;}
      job.failed++;job.error=error.message;job.cursor++;job.completed++;save();
    }finally{controller=null;}
  }
  function tick(){if(running)return running;running=Promise.resolve().then(()=>{reconcilePending();return step();}).catch(error=>{if(job&&!closed){job.status='error';job.error=error.message;save();}}).finally(()=>{running=null;schedule();});return running;}
  function begin(scans,sourceIds,{queue,origin='manual'}={}){
    if(job&&['running','paused'].includes(job.status))throw fail(409,'Finish or resume the current component operation before starting another.');
    const now=stamp();job={id:'components_'+randomUUID(),origin,status:'running',phase:scans.length?'scan':'hash',sourceIds,scans,scanIndex:0,scanFailed:[],queue:queue??(scans.length?[]:candidates(sourceIds)),cursor:0,completed:0,total:scans.length,failed:0,current:'',bytesCompleted:0,bytesTotal:0,error:'',createdAt:now,updatedAt:now};
    if(!scans.length)job.total=job.queue.length;save();schedule();return publicJob();
  }
  async function register(body){
    if(registering||job&&['running','paused'].includes(job.status))throw fail(409,'Finish or resume the current component operation before adding another.');
    registering=true;
    try{
    if(!Array.isArray(body.folders)||!body.folders.length||body.folders.length>30)throw fail(400,'Choose between one and thirty component folders.');
    const selected=[];
    for(const value of body.folders){
      if(!value||typeof value.path!=='string'||!path.isAbsolute(value.path)||value.path.includes('\0')||value.kind!=null&&!validKind(value.kind))throw fail(400,'Choose an absolute component folder and a supported kind.');
      const folder=path.resolve(value.path),checked=await inspectDownloadDirectory(folder);if(checked.absent.length)throw fail(400,'Choose an existing component folder.');
      if(!selected.some(item=>pathKey(item.path)===pathKey(folder)))selected.push({path:folder,kind:value.kind||''});
    }
    // A selected parent cannot absorb registered children: preserve all existing
    // source identities and require the user to choose the narrower folders.
    const existing=library.listSources();
    for(const folder of selected)if(existing.some(source=>containsPath(folder.path,source.path)&&pathKey(folder.path)!==pathKey(source.path)))throw fail(409,'This folder contains an already registered source. Select that source or its component subfolders.');
    const registered=[],reused=[],scans=new Map();
    selected.sort((a,b)=>a.path.length-b.path.length);
    for(const folder of selected){
      let source=library.listSources().find(source=>containsPath(source.path,folder.path));
      if(source)reused.push(source.id);else source=await library.addSource(folder.path,{autoSync:false});
      if(folder.kind)library.setComponentRoot(source.id,folder.path,folder.kind);
      if(!registered.some(item=>item.id===source.id))registered.push(source);
      if(!scans.has(source.id))scans.set(source.id,[]);scans.get(source.id).push(folder.path);
    }
    const result={sources:registered,reused:[...new Set(reused)],job:begin([...scans].map(([sourceId,paths])=>({sourceId,paths})),registered.map(source=>source.id))};
    folderSync?.allow(selected.map(folder=>folder.path));return result;
    }finally{registering=false;schedule();}
  }
  async function discovery(environmentId){
    if(typeof environmentId!=='string'||!environmentId)throw fail(400,'Choose a registered ComfyUI environment.');
    const ctx=await resolvePaths(await getEnvironment(environmentId)),registered=library.listSources(),folders=[],warnings=[];
    for(const [role,values]of Object.entries(ctx.folders)){const kind=COMPONENT_ROLES[role];if(!kind)continue;for(const folder of values){let exists=false,warning='';try{exists=!(await inspectDownloadDirectory(folder.path)).absent.length;}catch(error){warning=error.message;warnings.push(warning);}const source=registered.find(source=>containsPath(source.path,folder.path));folders.push({...folder,kind,exists,registered:Boolean(source),sourceId:source?.id||null,warning});}}
    return{environment:ctx.environment,folders,warnings,configSource:ctx.configSource,presetName:ctx.presetName,extraConfigFiles:ctx.extraConfigFiles};
  }
  async function action(body){
    if(body.jobId&&body.jobId!==job?.id)throw fail(409,'This component operation is no longer current.');
    if(body.action==='start'){
      if(registering)throw fail(409,'Wait for component registration to finish before starting another operation.');
      const known=sources().map(source=>source.id),sourceIds=body.sourceIds??known;
      if(!Array.isArray(sourceIds)||!sourceIds.length||sourceIds.some(id=>!known.includes(id)))throw fail(400,'Choose registered component sources.');
      return{job:begin([],[...new Set(sourceIds)])};
    }
    if(body.action==='pause'){
      if(job?.status!=='running')throw fail(409,'There is no running component operation.');job.status='paused';controller?.abort();clearTimeout(timer);timer=null;
      if(activeScan)await library.pauseScan(activeScan).catch(error=>{if(error.statusCode!==409)throw error;});await running;save();return{job:publicJob()};
    }
    if(body.action==='resume'){
      if(job?.status!=='paused')throw fail(409,'There is no paused component operation.');job.status='running';job.error='';dirtyAll=true;save();schedule();return{job:publicJob()};
    }
    throw fail(400,'Unknown component hash action.');
  }
  const unsubscribe=library.subscribe?.(({type,sourceId})=>{
    if(closed||!sourceId)return;
    if(['scan-finished','file-action'].includes(type)){dirtySources.add(sourceId);schedule();}
    else if(type==='source-removed')dirtySources.delete(sourceId);
  });
  // Recover indexed pending files after an upgrade or a missed watcher event.
  // Hash reconciliation stays separate from Launcher folder discovery/scans.
  const folderState=read('folderSync',{ignoredPaths:[],pendingPaths:[]});
  folderSync=createComponentFolderSync({library,listEnvironments,getEnvironment,resolvePaths,
    intervalMs:discoveryPollMs,...folderState,saveState:value=>write('folderSync',value),
    canSync:()=>!closed&&!registering&&job?.status!=='paused'&&!(job?.status==='running'&&job.phase==='scan')});
  // The main models in the library that load with one component, read from its
  // recorded base. LoRAs of the same line are counted, not listed.
  function worksWith(id){
    if(typeof id!=='string'||!id||id.length>200)throw fail(400,'A component id is required.');
    const item=library.getModel(id);
    if(!item||!item.componentKind)throw fail(404,'Component not found.');
    const families=pairedModelFamilies(item.base),models=[],loras={};
    for(const family of families){
      const page=library.listModels({scope:'models',family,view:'summary',sort:'name',limit:500});
      for(const model of page.items||[]){
        if(model.group==='loras'){loras[family]=(loras[family]||0)+1;continue;}
        if(!['diffusion','checkpoints'].includes(model.group))continue;
        models.push({id:model.id,name:model.displayName||model.name,file:model.file,group:model.group,family:model.family,base:model.base,availability:model.availability,hasPreview:!!model.hasPreview,previewRevision:model.previewRevision||''});
      }
    }
    return{id:item.id,kind:item.componentKind,base:item.base&&item.base!=='Unknown'?item.base:'',baseSource:item.baseSource||'unknown',families,models:models.slice(0,60),modelTotal:models.length,loraCount:Object.values(loras).reduce((sum,count)=>sum+count,0),lorasByFamily:loras};
  }
  schedule();
  return{activate,settings,operations,closeSettings,refreshFolders:()=>folderSync.refresh(),getJob:publicJob,activityJobs:()=>job?[publicJob()]:[],async handle({method,path:route,body={},query,signal}){
    if(!route.startsWith('/api/components'))return null;
    if(route==='/api/components/settings'){
      if(method==='PUT')return{data:await operations.saveSettings(body,{signal})};
      if(method==='GET'||method==='HEAD')return{data:await operations.readSettings({},{signal})};
    }
    if(route==='/api/components'&&method==='GET'){
      const filters=Object.fromEntries(['q','sourceId','status','sort','offset','limit'].map(key=>[key,qget(query,key)]).filter(([,value])=>value!=null&&value!==''));
      return{data:{...library.listModels({...filters,scope:'components',componentKind:qget(query,'kind')||'all',view:'summary'}),sources:sources(),job:publicJob(),settings:settings(),folderSync:folderSync.status()}};
    }
    if(route==='/api/components/works-with'&&method==='GET')return{data:worksWith(qget(query,'id'))};
    if(route==='/api/components/discovery'&&method==='GET')return{data:await discovery(qget(query,'environmentId'))};
    if(route==='/api/components/sources'&&method==='POST')return{status:202,data:await register(body)};
    if(route==='/api/components/hashes'&&method==='POST')return{data:await action(body)};
    throw fail(405,'Unsupported component request.');
  },close(){if(closePromise)return closePromise;closed=true;const settlingSettings=closeSettings(),settlingFolders=folderSync.close();unsubscribe?.();clearTimeout(timer);closePromise=(async()=>{if(job?.status==='running'){job.status='paused';controller?.abort();if(activeScan)await library.pauseScan(activeScan).catch(()=>{});}await settlingSettings;await settlingFolders;await running;if(job?.status==='paused')save();db.close();})();return closePromise;}};
}
