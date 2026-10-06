import {COMPONENT_ROLES} from './component-kinds.mjs';
import {containsPath,inspectDownloadDirectory,pathKey} from './download-routing.mjs';

// Discover only declared auxiliary roles. Folder names are not evidence that an
// arbitrary directory is a component source, and existing sources keep identity.
export function createComponentFolderSync({library,listEnvironments,getEnvironment,resolvePaths,
  canSync=()=>true,intervalMs=15000,ignoredPaths=[],pendingPaths=[],saveState=()=>{}}){
  let closed=false,timer=null,running=null,closePromise;
  const ignored=new Set(ignoredPaths.map(pathKey)),pending=new Set(pendingPaths.map(pathKey)),activeScans=new Set();
  const controller=new AbortController();
  const persist=()=>saveState({ignoredPaths:[...ignored],pendingPaths:[...pending]});
  let snapshot={checkedAt:'',warnings:[]};
  const overlaps=(a,b)=>containsPath(a,b)||containsPath(b,a);
  const excluded=folder=>[...ignored].some(root=>containsPath(root,folder));
  function allow(paths){let changed=false;for(const folder of paths)for(const root of ignored)if(containsPath(root,folder)){ignored.delete(root);changed=true;}if(changed)persist();}
  const unsubscribe=library.subscribe?.(({type,path})=>{
    if(closed||type!=='source-removed'||!path)return;
    ignored.add(pathKey(path));
    for(const folder of pending)if(containsPath(path,folder))pending.delete(folder);
    persist();
  });
  function schedule(delay=intervalMs){if(closed)return;clearTimeout(timer);timer=setTimeout(()=>{timer=null;void refresh();},delay);timer.unref?.();}
  async function synchronize(){
    const warnings=[],folders=new Map(),generation=[];
    if(!canSync())return snapshot;
    for(const item of await listEnvironments()){
      if(closed||!canSync())break;
      try{
        const context=await getEnvironment(item.id),environment=context?.environment;
        // Remote/connection-only environments have no local paths to register.
        if(!environment?.root)continue;
        const ctx=await resolvePaths(context,{signal:controller.signal});
        generation.push(...['checkpoints','diffusion_models','loras'].flatMap(role=>ctx.folders[role]||[]));
        for(const [role,values]of Object.entries(ctx.folders)){
          const kind=COMPONENT_ROLES[role];if(!kind)continue;
          for(const folder of values){
            const key=pathKey(folder.path);if(excluded(folder.path))continue;
            const previous=folders.get(key);
            if(previous&&previous.kind!==kind){previous.conflict=true;warnings.push('Multiple component roles use the same folder: '+folder.path);}
            else if(!previous)folders.set(key,{path:folder.path,kind});
          }
        }
      }catch(error){warnings.push(error.message);}
    }
    const scans=new Map();
    for(const folder of [...folders.values()].sort((a,b)=>a.path.length-b.path.length)){
      if(closed||!canSync())break;
      if(folder.conflict)continue;
      if(generation.some(main=>overlaps(main.path,folder.path))){warnings.push('A component path overlaps a generation model path: '+folder.path);continue;}
      try{
        if((await inspectDownloadDirectory(folder.path)).absent.length)continue;
        if(closed||!canSync()||excluded(folder.path))continue;
        const sources=library.listSources();
        let source=sources.find(item=>containsPath(item.path,folder.path));
        // Never absorb a narrower source into a new parent registration.
        if(!source&&sources.some(item=>containsPath(folder.path,item.path))){warnings.push('A component path contains an existing source: '+folder.path);continue;}
        if(source&&(source.userPaused||library.isSourceBusy(source.id)))continue;
        if(!source)source=await library.addSource(folder.path,{autoSync:false});
        if(closed||!canSync())break;
        const roots=library.listComponentRoots(),existing=roots.find(root=>root.sourceId===source.id&&containsPath(root.path,folder.path));
        // Explicit classifications belong to the user, even when Launcher uses
        // a different role for that path. The cached migration handles new kinds.
        if(!existing){pending.add(pathKey(folder.path));persist();library.setComponentRoot(source.id,folder.path,folder.kind);}
        if((pending.has(pathKey(folder.path))||!source.lastScanAt)&&source.status!=='error'){
          if(!scans.has(source.id))scans.set(source.id,[]);scans.get(source.id).push(folder.path);
        }
      }catch(error){warnings.push(error.message);}
    }
    for(const [sourceId,paths]of scans){
      if(closed||!canSync())break;
      const source=library.listSources().find(item=>item.id===sourceId);
      if(!source||source.userPaused||library.isSourceBusy(sourceId))continue;
      try{
        activeScans.add(sourceId);
        await library.scanSource(sourceId,{paths,trigger:'component-discovery'});
        if(closed)await library.pauseScan(sourceId).catch(()=>{});
        const result=await library.waitForScan(sourceId);
        if(result?.status==='ready'){for(const folder of paths)pending.delete(pathKey(folder));persist();}
        else if(result?.error)warnings.push(result.error);
      }catch(error){warnings.push(error.message);}
      finally{activeScans.delete(sourceId);}
    }
    snapshot={checkedAt:new Date().toISOString(),warnings:[...new Set(warnings)]};return snapshot;
  }
  function refresh(){
    if(closed)return Promise.resolve(snapshot);
    if(running)return running;
    clearTimeout(timer);timer=null;
    running=Promise.resolve().then(synchronize).catch(error=>{snapshot={checkedAt:new Date().toISOString(),warnings:[error.message]};return snapshot;}).finally(()=>{running=null;schedule();});
    return running;
  }
  schedule(50);
  return {refresh,request:()=>schedule(0),allow,status:()=>structuredClone(snapshot),close(){
    if(closePromise)return closePromise;
    closed=true;controller.abort();clearTimeout(timer);unsubscribe?.();
    closePromise=(async()=>{for(const sourceId of activeScans)await library.pauseScan(sourceId).catch(()=>{});await running;})();return closePromise;
  }};
}
