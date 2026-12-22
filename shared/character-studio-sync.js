import { createCharacterDraft, normalizeCharacterCollection } from './character-studio-state.js';
import { mergeCharacterCollections, sameCharacterState, withCharacterView } from './character-studio-merge.js';

const RECOVERY_KEY='awiw.character-studio.shared-recovery.v1',RESOLVED_KEY='awiw.character-studio.shared-recovery-resolved.v1',TAB_RECOVERY_KEY='awiw.character-studio.shared-recovery.v2',MIGRATION_KEY='awiw.character-studio.shared-migration.v1',LEGACY_KEY='awiw.character-studio.v1';
const clone=value=>value===null?null:structuredClone(value);
const fail=(code,message,status)=>Object.assign(new Error(message),{code,...(status?{status}:{})});
const normalize=value=>normalizeCharacterCollection(value,{strict:true});
const equal=sameCharacterState,sameItems=(left,right)=>equal(left.items,right.items);
function response(value){if(!value||!Number.isSafeInteger(value.revision)||value.revision<0)throw fail('CHARACTER_REPLY_INVALID','The application returned an invalid character revision.');return {...value,state:normalize(value.state)};}
function substantive(state){const empty=createCharacterDraft(),content=row=>({...row,id:'',updatedAt:'',environmentId:''});return state.items.filter(row=>!equal(content(row),content(empty)));}
async function hash(text){const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');}

/** Shared content is reconciled against its acknowledged ancestor; views stay tab-local. */
export function createCharacterStudioSync({api,localStore,storage,sessionStorage,onState=()=>{},onStatus=()=>{},onError=()=>{}}={}){
  if(!api?.getCollection||!api?.saveCollection||!api?.importCollection)throw new TypeError('Use the shared character API.');
  if(storage===undefined){try{storage=globalThis.localStorage;}catch{storage=null;}}
  if(sessionStorage===undefined){try{sessionStorage=globalThis.sessionStorage;}catch{sessionStorage=null;}}
  // sessionStorage is scoped to a tab; the fallback cannot overwrite another
  // instance's pending recovery entry or the old shared v1 recovery entry.
  const recoveryStorage=sessionStorage||storage,recoveryKey=sessionStorage?TAB_RECOVERY_KEY:TAB_RECOVERY_KEY+'.'+globalThis.crypto.randomUUID();
  let revision=null,latest=null,visibleState=null,pending=null,blocked=null,tail=Promise.resolve(),initialization=null,inFlight=null,sequence=0,editSequence=0,disposed=false,recovering=false,legacyHash='',legacyCandidate=null,legacyWarning='',recoveryWarning='',recoveryProtected=false;
  const staged=new WeakSet();
  let status={phase:'loading',revision:null,pending:false,message:'',cacheWarning:''};
  const observe=(callback,...args)=>{try{callback(...args);}catch{/* Observers cannot change a durable save outcome. */}};
  function publish(phase,message=''){status={phase,revision,pending:Boolean(pending),message,cacheWarning:[legacyWarning,recoveryWarning].filter(Boolean).join(' ')};observe(onStatus,{...status});}
  function cache(){
    if(recoveryProtected||!visibleState)return;
    try{
      if(!recoveryStorage?.setItem)throw Error('Browser recovery storage is unavailable; application saving remains available.');
      recoveryStorage.setItem(recoveryKey,JSON.stringify({version:2,phase:pending?'pending':'committed',baseRevision:pending?.baseRevision??revision,baseline:pending?pending.baseline:latest?.state||null,legacySourceHash:pending?.legacySourceHash||'',state:visibleState}));recoveryWarning='';
    }catch(error){recoveryWarning=error.message||'Browser recovery storage is unavailable; application saving remains available.';}
  }
  function migrationMarker(){try{return JSON.parse(storage?.getItem?.(MIGRATION_KEY)||'null');}catch{return null;}}
  function markMigrated(){if(!legacyHash)return;try{storage?.setItem?.(MIGRATION_KEY,JSON.stringify({version:1,sourceHash:legacyHash}));}catch(error){recoveryWarning=error.message;}}
  function wasResolved(sourceHash){try{const marker=JSON.parse(storage?.getItem?.(RESOLVED_KEY)||'null');return marker?.version===1&&marker.sourceHash===sourceHash;}catch{return false;}}
  function markResolved(sourceHash){if(!sourceHash)return;try{storage?.setItem?.(RESOLVED_KEY,JSON.stringify({version:1,sourceHash}));}catch(error){recoveryWarning=error.message;}}
  function accept(value){const saved=response(value);revision=saved.revision;latest=saved;return saved;}
  function report(error){blocked=error;cache();publish(error.status===409||error.code==='CHARACTER_CONFLICT'?'conflict':'error',error.message);observe(onError,error);return error;}
  function open(){if(disposed)throw fail('CHARACTER_SYNC_CLOSED','Character synchronization is closed.');}
  function apply(reason){if(visibleState)observe(onState,clone(visibleState),{revision,reason,pending:Boolean(pending)});}
  async function recovery(){
    try{
      const own=recoveryStorage?.getItem?.(recoveryKey),raw=own||storage?.getItem?.(RECOVERY_KEY);if(!raw)return null;
      if(new TextEncoder().encode(raw).length>8*1024*1024+65536)throw Error('Browser recovery data is oversized and was preserved.');
      const row=JSON.parse(raw);if(row?.version!==(own?2:1)||!['pending','committed'].includes(row.phase))throw Error('Browser recovery data needs recovery and was preserved.');
      const legacySourceHash=own?/^[a-f0-9]{64}$/.test(row.legacySourceHash||'')?row.legacySourceHash:'':row.phase==='pending'?await hash(raw):'';
      if(!own&&legacySourceHash&&wasResolved(legacySourceHash))return null;
      return {phase:row.phase,state:normalize(row.state),baseRevision:row.baseRevision,baseline:own&&row.baseline?normalize(row.baseline):null,legacySourceHash};
    }catch(error){recoveryWarning=error.message;recoveryProtected=true;return null;}
  }
  function stage(state){
    open();const safe=normalize(state),previous=pending,token=++sequence;editSequence++;visibleState=safe;staged.add(state);
    if(latest&&sameItems(safe,latest.state)&&!inFlight&&!recovering){
      pending=null;blocked=null;cache();publish('saved');return clone(safe);
    }
    pending={token,state:safe,baseRevision:previous?.baseRevision??revision,baseline:clone(previous?previous.baseline:latest?.state||null),legacySourceHash:previous?.legacySourceHash||''};
    cache();publish(blocked?status.phase:'saving',blocked?.message||'');return clone(safe);
  }
  function mergeIntent(intent,saved){
    // An exact-revision v1 recovery has a known ancestor. For stale v1 data,
    // only safe equality/new identities can merge without inventing a baseline.
    const baseline=intent.baseline||(intent.baseRevision===saved.revision?saved.state:null);
    return {...intent,state:mergeCharacterCollections({baseline,local:intent.state,remote:saved.state}),baseRevision:saved.revision,baseline:clone(saved.state)};
  }
  function rebase(saved,intent){
    accept(saved);
    const own=intent?mergeIntent(intent,saved):null,current=pending?mergeIntent(pending,saved):null;
    if(current&&sameItems(current.state,saved.state))markResolved(current.legacySourceHash);
    pending=current&&!sameItems(current.state,saved.state)?current:null;
    visibleState=current?.state||withCharacterView(saved.state,visibleState||saved.state);blocked=null;cache();apply('rebase');publish(pending?'saving':'saved');return own;
  }
  function acknowledge(saved,intent){
    accept(saved);
    markResolved(intent.legacySourceHash);
    if(pending&&pending.token!==intent.token){
      // Newer edits descend from the submitted snapshot, including the remote
      // changes incorporated before retrying it. Never replay its old ancestor.
      const state=mergeCharacterCollections({baseline:intent.state,local:pending.state,remote:saved.state});
      pending={...pending,state,baseRevision:saved.revision,baseline:clone(saved.state)};visibleState=state;
      if(sameItems(state,saved.state))pending=null;
    }else{pending=null;visibleState=withCharacterView(saved.state,visibleState||intent.state);}
    blocked=null;cache();apply('save');publish(pending?'saving':'saved');return clone(saved);
  }
  async function writePending(){
    if(!pending)return latest?clone(latest):null;
    if(revision===null)throw fail('CHARACTER_NOT_LOADED','Read shared characters before saving; your browser draft is preserved.');
    let intent=mergeIntent(clone(pending),latest);
    if(!sameItems(intent.state,pending.state)){pending={...intent,token:pending.token};visibleState=pending.state;cache();apply('rebase');}
    for(let attempt=0;;attempt++){
      if(sameItems(intent.state,latest.state)){
        markResolved(intent.legacySourceHash);if(pending?.token===intent.token)pending=null;visibleState=pending?.state||withCharacterView(latest.state,visibleState||intent.state);blocked=null;cache();apply('save');publish(pending?'saving':'saved');return clone(latest);
      }
      publish('saving');cache();
      try{inFlight=intent;return acknowledge(response(await api.saveCollection({revision,state:intent.state})),intent);}
      catch(error){if(error.status!==409&&error.code!=='CHARACTER_CONFLICT'||attempt>=3)throw error;intent=rebase(response(await api.getCollection()),intent);}
      finally{inFlight=null;}
    }
  }
  function initialize(){
    open();if(initialization)return initialization;const previous=tail,startedEdits=editSequence;
    initialization=(async()=>{
      await previous;publish('loading');let legacy=null;
      try{if(localStore?.load){const state=normalize(localStore.load()),items=substantive(state);if(items.length){const openIds=state.openIds.filter(id=>items.some(row=>row.id===id));legacy={items,openIds,activeId:openIds.includes(state.activeId)?state.activeId:openIds[0]||''};let raw;try{raw=storage?.getItem?.(LEGACY_KEY);}catch{}legacyHash=await hash(raw??localStore.exportJSON?.(state)??JSON.stringify(state));}}}
      catch(error){legacyWarning='Existing browser characters were preserved but could not be imported: '+error.message;}
      legacyCandidate=legacy;const recovered=visibleState?null:await recovery();
      try{
        let saved=accept(await api.getCollection()),migrated=false;
        if(legacy&&(!saved.state.items.length||migrationMarker()?.sourceHash!==legacyHash)){
          for(let attempt=0;;attempt++)try{saved=accept(await api.importCollection({revision,state:legacy}));markMigrated();migrated=true;break;}catch(error){if(error.status!==409&&error.code!=='CHARACTER_CONFLICT'||attempt>=3)throw error;accept(await api.getCollection());}
        }
        if(!visibleState)visibleState=withCharacterView(saved.state,recovered?.state||saved.state);
        if(migrated&&recovered?.phase==='pending'&&equal(recovered.state,legacy))markResolved(recovered.legacySourceHash);
        if(editSequence===startedEdits&&recovered?.phase==='pending'&&!(migrated&&equal(recovered.state,legacy))){pending={token:++sequence,state:recovered.state,baseRevision:recovered.baseRevision,baseline:recovered.baseline,legacySourceHash:recovered.legacySourceHash};visibleState=pending.state;}
        if(pending){rebase(saved);saved=await writePending();}
        else{visibleState=withCharacterView(saved.state,visibleState);blocked=null;cache();apply('initialize');publish('saved');}
        return clone(saved);
      }catch(error){if(!pending&&legacy){pending={token:++sequence,state:legacy,baseline:null,baseRevision:revision};visibleState=legacy;}if(pending)apply('initialize-pending');throw report(error);}
    })().finally(()=>{initialization=null;});return initialization;
  }
  function enqueue(task){
    const ready=initialization,result=tail.then(async()=>{if(ready)await ready;open();return task();}).catch(error=>{throw report(error);});tail=result.catch(()=>{});return result;
  }
  function save(state){
    open();normalize(state);
    // An older asynchronous caller may finish after a newer snapshot was staged.
    // Coalesce known saves instead of restaging their stale content.
    if(!staged.has(state))stage(state);
    return enqueue(()=>writePending());
  }
  async function flush(state){if(state!==undefined)return save(state);return enqueue(()=>writePending());}
  async function loadLatest({apply:shouldApply=false}={}){
    open();if(!shouldApply)return clone(response(await api.getCollection()));
    return enqueue(async()=>{const saved=response(await api.getCollection());if(latest&&saved.revision<revision)return clone(latest);rebase(saved);if(pending)return writePending();return clone(saved);});
  }
  function retryPreservingLocal(){
    open();return enqueue(async()=>{
      const intent=pending;recovering=true;publish('saving');
      try{
        let saved=accept(await api.getCollection()),importedLegacy=false;
        if(legacyCandidate&&(!saved.state.items.length||migrationMarker()?.sourceHash!==legacyHash)){saved=accept(await api.importCollection({revision,state:legacyCandidate}));markMigrated();importedLegacy=true;}
        if(intent&&!(importedLegacy&&equal(intent.state,legacyCandidate)))saved=accept(await api.importCollection({revision,state:intent.state}));
        markResolved(intent?.legacySourceHash);
        if(pending&&pending.token!==intent?.token){cache();throw fail('CHARACTER_CONFLICT','Recovery finished, and your newer edits remain unsaved. Preserve them as a separate version before continuing.',409);}
        pending=null;blocked=null;visibleState=clone(saved.state);cache();apply('retry');publish('saved');return clone(saved);
      }finally{recovering=false;}
    });
  }
  return {initialize,stage,save,flush,loadLatest,retryPreservingLocal,getStatus:()=>({...status}),getPending:()=>pending?clone(pending.state):null,async close(){await flush();disposed=true;}};
}
