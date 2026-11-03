import { createCharacterDraft, normalizeCharacterCollection } from './character-studio-state.js';

const RECOVERY_KEY='awiw.character-studio.shared-recovery.v1',MIGRATION_KEY='awiw.character-studio.shared-migration.v1',LEGACY_KEY='awiw.character-studio.v1';
const clone=value=>JSON.parse(JSON.stringify(value));
const fail=(code,message,status)=>Object.assign(new Error(message),{code,...(status?{status}:{})});
const stable=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);
const normalize=value=>normalizeCharacterCollection(value,{strict:true});
const equal=(left,right)=>stable(left)===stable(right);
function response(value){if(!value||!Number.isSafeInteger(value.revision)||value.revision<0)throw fail('CHARACTER_REPLY_INVALID','The application returned an invalid character revision.');return {...value,state:normalize(value.state)};}
function substantive(state){const empty=createCharacterDraft(),content=row=>({...row,id:'',updatedAt:'',environmentId:''});return state.items.filter(row=>!equal(content(row),content(empty)));}
async function hash(text){const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');}

/** Server acknowledgements are authoritative. Legacy browser data is never overwritten. */
export function createCharacterStudioSync({api,localStore,storage,onState=()=>{},onStatus=()=>{},onError=()=>{}}={}){
  if(!api?.getCollection||!api?.saveCollection||!api?.importCollection)throw new TypeError('Use the shared character API.');
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  let revision=null,latest=null,pending=null,blocked=null,tail=Promise.resolve(),initialization=null,sequence=0,editSequence=0,settledToken=0,disposed=false,recovering=false,legacyHash='',legacyCandidate=null,legacyWarning='',recoveryWarning='',recoveryProtected=false;
  let status={phase:'loading',revision:null,pending:false,message:'',cacheWarning:''};
  const observe=(callback,...args)=>{try{callback(...args);}catch{/* Observers cannot change a durable save outcome. */}};
  function publish(phase,message=''){status={phase,revision,pending:Boolean(pending),message,cacheWarning:[legacyWarning,recoveryWarning].filter(Boolean).join(' ')};observe(onStatus,{...status});}
  function cache(state,baseRevision,phase='pending'){
    if(recoveryProtected)return;
    try{if(!storage?.setItem)throw Error('Browser recovery storage is unavailable; application saving remains available.');storage.setItem(RECOVERY_KEY,JSON.stringify({version:1,phase,baseRevision,state}));recoveryWarning='';}
    catch(error){recoveryWarning=error.message||'Browser recovery storage is unavailable; application saving remains available.';}
  }
  function migrationMarker(){try{return JSON.parse(storage?.getItem?.(MIGRATION_KEY)||'null');}catch{return null;}}
  function markMigrated(){if(!legacyHash)return;try{storage?.setItem?.(MIGRATION_KEY,JSON.stringify({version:1,sourceHash:legacyHash}));}catch(error){recoveryWarning=error.message;}}
  function accept(value){const saved=response(value);revision=saved.revision;latest=saved;return saved;}
  function report(error){blocked=error;publish(error.status===409||error.code==='CHARACTER_CONFLICT'?'conflict':'error',error.message);observe(onError,error);return error;}
  function open(){if(disposed)throw fail('CHARACTER_SYNC_CLOSED','Character synchronization is closed.');}
  function apply(value,reason){observe(onState,clone(value.state),{revision:value.revision,reason});}
  function recovery(){
    try{const raw=storage?.getItem?.(RECOVERY_KEY);if(!raw)return null;if(new TextEncoder().encode(raw).length>4*1024*1024+65536)throw Error('Browser recovery data is oversized and was preserved.');const row=JSON.parse(raw);if(row?.version!==1)throw Error('Browser recovery data needs recovery and was preserved.');if(row.phase!=='pending')return null;return {state:normalize(row.state),baseRevision:row.baseRevision};}
    catch(error){recoveryWarning=error.message;recoveryProtected=true;return null;}
  }
  function initialize(){
    open();if(initialization)return initialization;const startedEdits=editSequence;
    initialization=(async()=>{
      await tail;if(blocked&&pending)throw blocked;publish('loading');let legacy=null;
      try{if(localStore?.load){const state=normalize(localStore.load()),items=substantive(state);if(items.length){const openIds=state.openIds.filter(id=>items.some(row=>row.id===id));legacy={items,openIds,activeId:openIds.includes(state.activeId)?state.activeId:openIds[0]||''};let raw;try{raw=storage?.getItem?.(LEGACY_KEY);}catch{}legacyHash=await hash(raw??localStore.exportJSON?.(state)??stable(state));}}}
      catch(error){legacyWarning='Existing browser characters were preserved but could not be imported: '+error.message;}
      legacyCandidate=legacy;const recovered=pending?{state:pending.state,baseRevision:pending.baseRevision??revision}:recovery();let migrated=false;
      try{
        let saved=accept(await api.getCollection());
        if(legacy&&(!saved.state.items.length||migrationMarker()?.sourceHash!==legacyHash)){
          const intent={token:++sequence,state:legacy};if(editSequence===startedEdits)pending=intent;cache(pending?.state||legacy,revision);
          saved=accept(await api.importCollection({revision,state:legacy}));markMigrated();migrated=true;if(pending?.token===intent.token)pending=null;
        }
        if(editSequence===startedEdits&&recovered&&!(migrated&&equal(recovered.state,legacy))&&!equal(recovered.state,saved.state)){
          const intent={token:++sequence,state:recovered.state};pending=intent;
          if(recovered.baseRevision!==revision)throw fail('CHARACTER_CONFLICT','A browser recovery draft differs from shared characters. Preserve it as a separate version before continuing.',409);
          saved=accept(await api.saveCollection({revision,state:recovered.state}));if(pending?.token===intent.token)pending=null;
        }
        blocked=null;
        if(editSequence!==startedEdits){if(pending)cache(pending.state,revision);publish('saving');return clone(saved);}
        cache(saved.state,revision,'committed');apply(saved,'initialize');publish('saved');return clone(saved);
      }catch(error){if(!pending&&legacy)pending={token:++sequence,state:legacy};if(pending&&editSequence===startedEdits)apply({state:pending.state,revision},'initialize-pending');throw report(error);}
    })().finally(()=>{initialization=null;});return initialization;
  }
  function stage(state){
    open();const safe=normalize(state);pending={token:++sequence,state:safe,baseRevision:revision};editSequence++;cache(safe,revision);publish(blocked?status.phase:'saving',blocked?.message||'');return clone(safe);
  }
  function save(state){
    open();const safe=normalize(state);if(!pending||!equal(pending.state,safe))stage(safe);const intent=pending;
    if(recovering){const error=fail('CHARACTER_CONFLICT','Newer edits were preserved while recovery was running. Finish recovery, then preserve these edits as another version.',409);publish('conflict',error.message);return Promise.reject(error);}
    const ready=initialization;
    const result=tail.then(async()=>{
      if(ready)await ready;
      if(intent.token<=settledToken)return clone(latest);
      if(blocked)throw blocked;if(revision===null)throw fail('CHARACTER_NOT_LOADED','Read shared characters before saving; your browser draft is preserved.');
      publish('saving');cache(pending?.state||intent.state,revision);
      const saved=accept(await api.saveCollection({revision,state:intent.state}));settledToken=Math.max(settledToken,intent.token);
      if(pending?.token===intent.token){pending=null;cache(saved.state,revision,'committed');}else if(pending)cache(pending.state,revision);
      publish(pending?'saving':'saved');return clone(saved);
    }).catch(error=>{throw report(error);});tail=result.catch(()=>{});return result;
  }
  async function flush(state){if(state!==undefined)return save(state);await tail;if(blocked)throw blocked;if(pending)return save(pending.state);return latest?clone(latest):null;}
  async function loadLatest({apply:shouldApply=false}={}){
    open();if(shouldApply){await tail;if(pending||blocked)throw fail('CHARACTER_CONFLICT','Keep your unsaved browser draft before reloading shared characters.',409);}
    const startedEdits=editSequence,saved=response(await api.getCollection());
    if(shouldApply){if(pending||blocked||startedEdits!==editSequence||saved.revision<revision)throw fail('CHARACTER_CONFLICT','Characters changed while reloading. Your current draft was preserved.',409);accept(saved);apply(saved,'reload');publish('saved');}
    return clone(saved);
  }
  function retryPreservingLocal(){
    open();
    const result=tail.then(async()=>{
      const intent=pending;recovering=true;publish('saving');
      try{
        let saved=accept(await api.getCollection());let importedLegacy=false;
        if(legacyCandidate&&(!saved.state.items.length||migrationMarker()?.sourceHash!==legacyHash)){saved=accept(await api.importCollection({revision,state:legacyCandidate}));markMigrated();importedLegacy=true;}
        if(intent&&!(importedLegacy&&equal(intent.state,legacyCandidate)))saved=accept(await api.importCollection({revision,state:intent.state}));
        if(pending&&pending.token!==intent?.token){cache(pending.state,revision);throw fail('CHARACTER_CONFLICT','Recovery finished, and your newer edits remain unsaved. Preserve them as a separate version before continuing.',409);}
        if(intent)settledToken=Math.max(settledToken,intent.token);pending=null;blocked=null;cache(saved.state,revision,'committed');apply(saved,'retry');publish('saved');return clone(saved);
      }finally{recovering=false;}
    }).catch(error=>{throw report(error);});tail=result.catch(()=>{});return result;
  }
  return {initialize,stage,save,flush,loadLatest,retryPreservingLocal,getStatus:()=>({...status}),getPending:()=>pending?clone(pending.state):null,async close(){await flush();disposed=true;}};
}
