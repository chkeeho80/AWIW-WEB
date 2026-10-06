import {fail} from './civitai-client.mjs';

const plainObject=value=>value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const assertActive=signal=>{if(signal?.aborted)throw fail(499,'The folder synchronization operation was cancelled.');};
const consentActions=new Set(['enable','disable']);
const resumeActions=new Set(['enable','resume','retry']);
const supportedActions=new Set(['enable','disable','pause','resume','retry']);

// Configuration and action admission are separate from the remote scheduler.
// Accepted local actions drain at shutdown; they do not inherit a disconnected
// request's cancellation signal after their initial admission check.
export function createSourceSyncActions({library,source,list,failures,ready,commit,abort,resetRetry,markDirty,notify,schedule}){
  const active=new Set();let closing=false,executing=false,tail=Promise.resolve(),closePromise;
  function track(call){active.add(call);void call.finally(()=>active.delete(call)).catch(()=>{});return call;}
  function selectedIds(ids){
    if(!Array.isArray(ids)||!ids.length||ids.length>100||ids.some(id=>typeof id!=='string'||!id||id.length>200||!source(id)))throw fail(400,'Choose registered model folders.');
    return [...new Set(ids)];
  }
  async function apply(ids,action){
    ids=selectedIds(ids);
    if(!supportedActions.has(action))throw fail(400,'This synchronization action is not supported.');
    if(consentActions.has(action)&&!library.setSourceAutoSync)throw fail(503,'Automatic folder synchronization is unavailable.');
    const previous=new Map(ids.map(id=>[id,source(id).civitaiAutoSync===true]));let committed=false;executing=true;
    try{
      // Folder consent lives in another store. Stage it before the synchronous
      // queue transaction, and restore prior consent if that commit fails.
      // Never hold a SQLite savepoint open across an asynchronous library call.
      if(consentActions.has(action))for(const id of ids)await library.setSourceAutoSync(id,action==='enable');
      selectedIds(ids);commit(ids,action);committed=true;
      for(const id of ids){
        resetRetry(id);
        if(action==='disable'||action==='pause')abort(id);
        if(resumeActions.has(action)){
          markDirty(id);const folder=source(id);
          if(!ready(folder)&&!library.isSourceBusy?.(id)&&!folder.userPaused&&!folder.paused&&library.scanSource)await library.scanSource(id);
        }
      }
      return list().filter(folder=>ids.includes(folder.id));
    }catch(error){
      if(!committed&&consentActions.has(action)){
        let restoreFailed=false;
        for(const [id,enabled]of previous){
          const folder=source(id);if(!folder||folder.civitaiAutoSync===enabled)continue;
          try{await library.setSourceAutoSync(id,enabled);}catch{restoreFailed=true;}
        }
        if(restoreFailed)throw fail(503,'The folder settings could not be restored after the synchronization action failed. Check the selected folder settings before retrying.');
      }
      throw error;
    }finally{
      executing=false;
      for(const id of ids)try{notify(id);}catch{ /* A status read cannot change the committed action. */ }
      schedule();
    }
  }
  function action(ids,name){
    if(closing)return Promise.reject(fail(503,'The service is stopping.'));
    let snapshot;try{snapshot=selectedIds(ids);}catch(error){return Promise.reject(error);}
    const call=tail.then(()=>apply(snapshot,name));tail=call.catch(()=>{});return track(call);
  }
  function operation(work,{mutation=false}={}){
    return(value={},options={})=>{
      if(closing)return Promise.reject(fail(503,'The service is stopping.'));
      let input,signal;
      try{
        if(!plainObject(value)||!plainObject(options)||options.signal!==undefined&&!(options.signal instanceof AbortSignal))throw fail(400,'Provide a folder synchronization action object and valid cancellation options.');
        input=structuredClone(value);signal=options.signal;assertActive(signal);
      }catch(error){return Promise.reject(error.statusCode?error:fail(400,'Provide a copyable folder synchronization action object.'));}
      let call;
      try{call=mutation?Promise.resolve(work(input)):Promise.resolve().then(()=>{assertActive(signal);return work(input);});}
      catch(error){return Promise.reject(error);}
      return track(call.then(result=>structuredClone(result)));
    };
  }
  const operations=Object.freeze({
    listSourceSync:operation(()=>({items:list()})),
    listSourceSyncFailures:operation(input=>failures(input)),
    changeSourceSync:operation(input=>action(input.sourceIds,input.action).then(items=>({items})),{mutation:true}),
  });
  function stop(){closing=true;}
  function close(){if(closePromise)return closePromise;stop();closePromise=Promise.allSettled([...active]).then(()=>{});return closePromise;}
  return{operations,action,isBusy:()=>executing,wait:()=>tail,stop,close};
}
