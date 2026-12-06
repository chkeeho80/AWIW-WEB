import {fail} from './civitai-client.mjs';
import {createSourceSyncActions} from './civitai-source-sync-actions.mjs';

const now=()=>new Date().toISOString();
export const sourceAssetRevision=model=>String(model.fileRevision||[model.id,model.path,model.sizeBytes,model.modifiedAt].join('|'));
const failurePhases=new Set(['hashing','metadata','thumbnail']);
// By-hash lookups ran 120 in a row at about 8 a second without a 429. Keep a
// small gap anyway, and follow Retry-After when Civitai sends one.
const QUICK_GAP_MS=150,QUICK_RETRY_MS=5000;
const legacyHashMatchError='The returned files do not identify one exact match for this hash.';
const exactMatchErrors=new Set([legacyHashMatchError,'The remote file could not be verified.','Multiple returned Civitai files have this hash; an exact file could not be selected.']);

// Folder intent belongs to the library; durable remote work belongs here. No
// source path is opened by this scheduler and no Gallery asset is enumerated.
export function createCivitaiSourceSync({db,library,syncOne,quickMatch=null,manualBusy=()=>false,retryBaseMs=30000,onActivity=()=>{}}={}){
  const activityObserver=onActivity;onActivity=event=>{try{Promise.resolve(activityObserver(event)).catch(()=>{});}catch{ /* Logging cannot block the operation. */ }};
  let transactionId=0;
  function transaction(work){
    const name=`civitai_source_sync_${++transactionId}`;db.exec(`SAVEPOINT ${name}`);
    try{const value=work();db.exec(`RELEASE ${name}`);return value;}
    catch(error){db.exec(`ROLLBACK TO ${name}; RELEASE ${name}`);throw error;}
  }
  transaction(()=>{
    db.exec(`CREATE TABLE IF NOT EXISTS source_sync_state(source_id TEXT PRIMARY KEY,paused INTEGER NOT NULL DEFAULT 0,phase TEXT NOT NULL DEFAULT 'waiting',current TEXT NOT NULL DEFAULT '',bytes_done INTEGER,bytes_total INTEGER,error TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS source_sync_items(asset_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,revision TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',outcome TEXT NOT NULL DEFAULT '',cached INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',preview_error TEXT NOT NULL DEFAULT '',retry_at INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS source_sync_pending ON source_sync_items(state,retry_at,asset_id);
    CREATE INDEX IF NOT EXISTS source_sync_source ON source_sync_items(source_id,state);
    CREATE TABLE IF NOT EXISTS source_sync_control(id INTEGER PRIMARY KEY CHECK(id=1),retry_at INTEGER NOT NULL DEFAULT 0,blocked INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '');
    INSERT OR IGNORE INTO source_sync_control(id) VALUES(1);
    UPDATE source_sync_items SET state='queued' WHERE state='running';
    UPDATE source_sync_state SET phase='waiting',current='',bytes_done=NULL,bytes_total=NULL;`);
    if(!db.prepare('PRAGMA table_info(source_sync_items)').all().some(column=>column.name==='failure_phase'))db.exec("ALTER TABLE source_sync_items ADD COLUMN failure_phase TEXT NOT NULL DEFAULT ''");
    if(!db.prepare('PRAGMA table_info(source_sync_items)').all().some(column=>column.name==='reason_code'))db.exec("ALTER TABLE source_sync_items ADD COLUMN reason_code TEXT NOT NULL DEFAULT ''");
    // '' = the provisional AutoV1 lookup has not run for this revision yet.
    if(!db.prepare('PRAGMA table_info(source_sync_items)').all().some(column=>column.name==='quick_state'))db.exec("ALTER TABLE source_sync_items ADD COLUMN quick_state TEXT NOT NULL DEFAULT ''");
    // The old message covered both zero and multiple matching files. Do not
    // manufacture a no-match result: recheck it once under normal folder consent,
    // pause and provider backoff rules. The marker also bypasses a last-good cache.
    const migrated=db.prepare("UPDATE source_sync_items SET state='queued',error='',failure_phase='',reason_code='legacy-hash-recheck',retry_at=0 WHERE state='error' AND reason_code='' AND preview_error='' AND failure_phase IN ('','metadata') AND error=? RETURNING source_id").all(legacyHashMatchError);
    for(const id of new Set(migrated.map(row=>row.source_id)))db.prepare("UPDATE source_sync_state SET error=COALESCE((SELECT error FROM source_sync_items WHERE source_id=? AND error<>'' ORDER BY updated_at DESC,asset_id LIMIT 1),'') WHERE source_id=?").run(id,id);
  });
  let closed=false,timer=null,active=null,reconciling=false,closePromise;
  const dirty=new Set(),reconcileRetry=new Map(),unsettled=new Map();
  const sources=()=>library.listSources?.()||[];
  const source=id=>sources().find(s=>s.id===id);
  const model=id=>{try{return library.getModel(id);}catch(error){if(error.statusCode===404)return null;throw error;}};
  const state=id=>db.prepare('SELECT * FROM source_sync_state WHERE source_id=?').get(id);
  const control=()=>db.prepare('SELECT * FROM source_sync_control WHERE id=1').get();
  function ensure(id){db.prepare('INSERT OR IGNORE INTO source_sync_state(source_id,updated_at) VALUES(?,?)').run(id,now());return state(id);}
  function refreshSourceError(id){
    db.prepare("UPDATE source_sync_state SET error=COALESCE((SELECT error FROM source_sync_items WHERE source_id=? AND error<>'' ORDER BY updated_at DESC,asset_id LIMIT 1),'') WHERE source_id=?").run(id,id);
  }
  function pruneMissing(id){
    // A completed local scan can confirm deletion even when remote sync is
    // disabled or paused. Offline/unverified assets are retained until a scan
    // establishes that the file is missing; no remote request is needed here.
    for(const row of db.prepare('SELECT asset_id FROM source_sync_items WHERE source_id=?').all(id)){
      const item=model(row.asset_id);
      if(!item||item.availability==='missing')db.prepare('DELETE FROM source_sync_items WHERE asset_id=?').run(row.asset_id);
    }
    refreshSourceError(id);
  }
  function abort(id){if(active&&(!id||active.sourceId===id))active.controller.abort();}
  function ready(s){return !!s&&s.civitaiAutoSync===true&&!s.userPaused&&!s.paused&&s.status==='ready'&&!library.isSourceBusy?.(s.id);}
  function schedule(ms=0){if(closed)return;if(timer)clearTimeout(timer);timer=setTimeout(()=>{timer=null;run().catch(()=>schedule(Math.max(250,retryBaseMs)));},Math.max(0,ms));timer.unref?.();}
  function reconcile(id){
    const s=source(id);if(!s){transaction(()=>{db.prepare('DELETE FROM source_sync_items WHERE source_id=?').run(id);db.prepare('DELETE FROM source_sync_state WHERE source_id=?').run(id);});return;}
    if(!s.civitaiAutoSync||!ready(s)){transaction(()=>pruneMissing(id));return;}
    const seen=new Set();let offset=0;
    transaction(()=>{
      ensure(id);
      while(true){const page=library.listModels({sourceId:id,offset,limit:500});for(const model of page.items){if(model.sourceId!==id||model.availability!=='available'||model.componentKind)continue;seen.add(model.id);const rev=sourceAssetRevision(model),old=db.prepare('SELECT revision,state FROM source_sync_items WHERE asset_id=?').get(model.id);
        if(old?.revision===rev){if(old.state==='complete')db.prepare('UPDATE source_sync_items SET cached=1 WHERE asset_id=?').run(model.id);continue;}
        db.prepare(`INSERT INTO source_sync_items(asset_id,source_id,revision,updated_at) VALUES(?,?,?,?) ON CONFLICT(asset_id) DO UPDATE SET source_id=excluded.source_id,revision=excluded.revision,state='queued',quick_state='',outcome='',cached=0,error='',preview_error='',failure_phase='',reason_code='',retry_at=0,attempts=0,updated_at=excluded.updated_at`).run(model.id,id,rev,now());
      }offset+=page.items.length;if(!page.items.length||offset>=page.total)break;}
      for(const row of db.prepare('SELECT asset_id FROM source_sync_items WHERE source_id=?').all(id))if(!seen.has(row.asset_id))db.prepare('DELETE FROM source_sync_items WHERE asset_id=?').run(row.asset_id);
      refreshSourceError(id);
      db.prepare("UPDATE source_sync_state SET phase='waiting',updated_at=? WHERE source_id=?").run(now(),id);
    });
  }
  // Provisional AutoV1 matches live in the Civitai matches table, present only
  // where the quick pass is wired to that database.
  const provisionalCount=quickMatch?"SUM(state<>'complete' AND EXISTS(SELECT 1 FROM matches WHERE matches.asset_id=source_sync_items.asset_id AND json_valid(matches.data) AND json_extract(matches.data,'$.provisional')=1))":'0';
  function progress(s){
    const r=state(s.id),c=control(),n=db.prepare(`SELECT COUNT(*) AS total,SUM(state IN('complete','error')) AS completed,SUM(state='error') AS failed,SUM(outcome='matched') AS matched,SUM(outcome='no-match') AS no_match,SUM(cached=1) AS cached,SUM(preview_error<>'') AS preview_failed,SUM(state IN('complete','error') OR quick_state<>'') AS quick_checked,${provisionalCount} AS provisional,MAX(CASE WHEN state='error' THEN updated_at END) AS failure_revision FROM source_sync_items WHERE source_id=?`).get(s.id);
    const total=n.total,completed=n.completed||0,pending=total-completed,enabled=s.civitaiAutoSync===true;
    const waitingWork=pending>0||dirty.has(s.id);
    let status=!enabled?'disabled':r?.paused||s.userPaused||s.paused?'paused':c.blocked&&waitingWork?'error':active?.sourceId===s.id?'running':reconcileRetry.has(s.id)?'error':!ready(s)?'waiting':c.retry_at>Date.now()&&waitingWork?'waiting':waitingWork?'queued':n.failed?'error':'complete';
    return{updatedAt:r?.updated_at||null,enabled,status,phase:status==='running'?r?.phase||'waiting':status==='complete'?'complete':'waiting',current:status==='running'?r?.current||'':'',total,completed,failed:n.failed||0,pending,matched:n.matched||0,noMatch:n.no_match||0,cached:n.cached||0,previewFailed:n.preview_failed||0,quickChecked:quickMatch?n.quick_checked||0:total,provisional:n.provisional||0,failureRevision:n.failure_revision||null,...(status==='running'&&r?.phase==='hashing'?{bytesDone:r.bytes_done||0,bytesTotal:r.bytes_total??null}:{}),...(c.retry_at>Date.now()&&pending?{retryAt:new Date(c.retry_at).toISOString()}:{}),error:enabled?(waitingWork&&(c.blocked||c.retry_at>Date.now())?c.error:r?.error||''):''};
  }
  const decorateSource=s=>({...s,civitaiSync:progress(s)});
  const list=()=>sources().map(decorateSource);
  function failures({sourceId='',offset=0,limit=50}={}){
    const numeric=(value,min,max)=>((typeof value==='number'||typeof value==='string'&&/^\d+$/.test(value))&&Number.isSafeInteger(Number(value))&&Number(value)>=min&&Number(value)<=max);
    if(!numeric(offset,0,Number.MAX_SAFE_INTEGER)||!numeric(limit,1,100))throw fail(400,'Choose a valid failure offset and a limit between 1 and 100.');
    if(typeof sourceId!=='string')throw fail(400,'Choose a registered model folder.');
    const registered=new Map(sources().map(s=>[s.id,s]));
    if(sourceId&&!registered.has(sourceId))throw fail(404,'The model folder is no longer registered.');
    offset=Number(offset);limit=Number(limit);
    const where="state='error'"+(sourceId?' AND source_id=?':''),params=sourceId?[sourceId]:[];
    const total=db.prepare(`SELECT COUNT(*) AS total FROM source_sync_items WHERE ${where}`).get(...params).total;
    const items=db.prepare(`SELECT asset_id,source_id,error,preview_error,failure_phase,reason_code,updated_at FROM source_sync_items WHERE ${where} ORDER BY updated_at DESC,asset_id LIMIT ? OFFSET ?`).all(...params,limit,offset).map(row=>{
      const item=model(row.asset_id),folder=registered.get(row.source_id);
      // Older queues did not record a stage. Infer only errors whose stage is
      // unambiguous; an arbitrary provider or filesystem error stays unknown.
      const phase=failurePhases.has(row.failure_phase)?row.failure_phase:row.preview_error?'thumbnail':exactMatchErrors.has(row.error)?'metadata':'sync';
      return{assetId:row.asset_id,sourceId:row.source_id,file:item?.file||item?.name||row.asset_id,sourceName:folder?.name||row.source_id,phase,error:row.error||row.preview_error||'The synchronization failed without a recorded reason.',updatedAt:row.updated_at,...(row.reason_code?{reasonCode:row.reason_code}:exactMatchErrors.has(row.error)?{reasonCode:'identity-mismatch'}:{})};
    });
    return{items,total,offset,limit};
  }
  function notify(id){const s=source(id);if(s)onActivity({kind:'source-sync',data:decorateSource(s),issues:failures({sourceId:id,limit:50}).items});}
  function commitAction(ids,action){
    transaction(()=>{
      for(const id of ids){
        ensure(id);
        if(action==='pause')db.prepare('UPDATE source_sync_state SET paused=1 WHERE source_id=?').run(id);
        if(['enable','resume','retry'].includes(action)){
          db.prepare("UPDATE source_sync_state SET paused=0,error='',phase='waiting' WHERE source_id=?").run(id);
          db.prepare(`UPDATE source_sync_items SET state='queued',retry_at=0,error='',preview_error='',failure_phase='',reason_code=CASE WHEN reason_code='legacy-hash-recheck' THEN reason_code ELSE '' END,attempts=0 WHERE source_id=? AND state ${action==='enable'?"='error'":"IN ('error','queued')"}`).run(id);
        }
      }
      if(['resume','retry'].includes(action))db.prepare("UPDATE source_sync_control SET blocked=0,retry_at=0,error='' WHERE id=1").run();
    });
  }
  const actions=createSourceSyncActions({library,source,list,failures,ready,commit:commitAction,abort,resetRetry:id=>reconcileRetry.delete(id),markDirty:id=>dirty.add(id),notify,schedule});
  async function run(){
    if(closed||active||reconciling||actions.isBusy())return;reconciling=true;
    try{
      // A storage failure while recording a provider error must not leave a
      // running row stranded until the next application restart.
      for(const [assetId,item]of unsettled){if(item.retryAt>Date.now())continue;transaction(()=>db.prepare("UPDATE source_sync_items SET state='queued' WHERE asset_id=? AND revision=? AND state='running'").run(assetId,item.revision));unsettled.delete(assetId);}
      for(const id of [...dirty]){
        if((reconcileRetry.get(id)||0)>Date.now())continue;
        try{reconcile(id);dirty.delete(id);reconcileRetry.delete(id);if(!ready(source(id))&&source(id)?.civitaiAutoSync)dirty.add(id);}
        catch{
          // Keep failed discovery in the scheduler. An exception on page two
          // must neither publish page one nor silently lose the scan event.
          reconcileRetry.set(id,Date.now()+Math.max(250,retryBaseMs));
          try{transaction(()=>{ensure(id);db.prepare("UPDATE source_sync_state SET phase='waiting',error=?,updated_at=? WHERE source_id=?").run('The folder synchronization queue could not be refreshed. Retry the folder sync after its local scan finishes.',now(),id);});}catch{}
        }
      }
    }finally{reconciling=false;}
    if(closed||manualBusy()){schedule(250);return;}
    const c=control();if(c.blocked)return;if(c.retry_at>Date.now()){schedule(Math.min(c.retry_at-Date.now(),2147483647));return;}
    const eligible=sources().filter(s=>ready(s)&&!state(s.id)?.paused&&!reconcileRetry.has(s.id));let next=null;
    if(quickMatch){
      // Every waiting file first gets the 64 KiB provisional lookup, so a large
      // folder shows its Civitai names in minutes; full SHA-256 passes follow.
      let quick=null;for(const s of eligible){quick=db.prepare("SELECT * FROM source_sync_items WHERE source_id=? AND state='queued' AND quick_state='' AND retry_at<=? ORDER BY asset_id LIMIT 1").get(s.id,Date.now());if(quick)break;}
      if(quick){await runQuick(quick);return;}
    }
    for(const s of eligible){next=db.prepare("SELECT * FROM source_sync_items WHERE source_id=? AND state='queued' AND retry_at<=? ORDER BY asset_id LIMIT 1").get(s.id,Date.now());if(next)break;}
    if(!next){if(dirty.size||unsettled.size||sources().some(s=>s.civitaiAutoSync&&!s.userPaused&&!s.paused&&!state(s.id)?.paused&&s.status==='ready'&&library.isSourceBusy?.(s.id)&&db.prepare("SELECT 1 FROM source_sync_items WHERE source_id=? AND state='queued' LIMIT 1").get(s.id)))schedule(500);return;}
    const item=model(next.asset_id);if(!item||item.availability!=='available'||item.componentKind||sourceAssetRevision(item)!==next.revision){dirty.add(next.source_id);schedule();return;}
    const controller=new AbortController(),currentRun={sourceId:next.source_id,assetId:next.asset_id,controller,promise:null};active=currentRun;
    let lastBytes=0,lastPhase='sync';const onPhase=(phase,bytes={})=>{if(closed||controller.signal.aborted)return;lastPhase=failurePhases.has(phase)?phase:'sync';if(phase==='hashing'&&Date.now()-lastBytes<200&&bytes.completed!==bytes.total)return;lastBytes=Date.now();db.prepare('UPDATE source_sync_state SET phase=?,bytes_done=?,bytes_total=?,updated_at=? WHERE source_id=?').run(phase,bytes.completed??null,bytes.total??null,now(),next.source_id);};
    currentRun.promise=Promise.resolve().then(async()=>{
      try{
        controller.signal.throwIfAborted();
        transaction(()=>{
          db.prepare("UPDATE source_sync_items SET state='running',attempts=attempts+1,updated_at=? WHERE asset_id=? AND revision=?").run(now(),next.asset_id,next.revision);
          ensure(next.source_id);db.prepare("UPDATE source_sync_state SET phase='waiting',current=?,bytes_done=NULL,bytes_total=NULL,error='',updated_at=? WHERE source_id=?").run(item.file||item.name,now(),next.source_id);
        });
        notify(next.source_id);
        controller.signal.throwIfAborted();
        const result=await syncOne(next.asset_id,controller.signal,{force:next.reason_code==='legacy-hash-recheck',prefetch:true,onPhase});controller.signal.throwIfAborted();
        const current=model(next.asset_id);if(!current||current.availability!=='available'||sourceAssetRevision(current)!==next.revision){dirty.add(next.source_id);return;}
        const limited=result.previewErrorCode===429,retryAt=limited?Date.now()+Math.max(result.previewRetryAfterMs||0,Math.min(900000,retryBaseMs*2**Math.min(next.attempts,5))):0;
        transaction(()=>{
          db.prepare("UPDATE source_sync_items SET state=?,outcome=?,cached=?,error=?,preview_error=?,failure_phase=?,reason_code=?,retry_at=?,updated_at=? WHERE asset_id=? AND revision=?").run(limited?'queued':result.previewError?'error':'complete',result.status,result.cached?1:0,result.previewError||'',result.previewError||'',result.previewError?'thumbnail':'',result.previewError?'':result.reasonCode||'',retryAt,now(),next.asset_id,next.revision);
          if(result.previewError)db.prepare('UPDATE source_sync_state SET error=? WHERE source_id=?').run(result.previewError,next.source_id);else refreshSourceError(next.source_id);
          if(limited)db.prepare('UPDATE source_sync_control SET retry_at=?,blocked=0,error=? WHERE id=1').run(retryAt,result.previewError);
        });
      }catch(error){
        if(controller.signal.aborted||closed){db.prepare("UPDATE source_sync_items SET state='queued',updated_at=? WHERE asset_id=? AND revision=? AND state='running'").run(now(),next.asset_id,next.revision);return;}
        const code=error.statusCode,transient=[429,502,503,504].includes(code),auth=[401,403].includes(code);
        const retryAt=transient?Date.now()+Math.max(Number(error.retryAfterMs)||0,Math.min(900000,retryBaseMs*2**Math.min(next.attempts,5))):0;
        transaction(()=>{
          db.prepare("UPDATE source_sync_items SET state=?,error=?,failure_phase=?,reason_code=?,retry_at=?,updated_at=? WHERE asset_id=? AND revision=?").run(transient||auth?'queued':'error',error.message,lastPhase,next.reason_code==='legacy-hash-recheck'&&(transient||auth)?next.reason_code:error.reasonCode||'',retryAt,now(),next.asset_id,next.revision);
          db.prepare('UPDATE source_sync_state SET error=? WHERE source_id=?').run(error.message,next.source_id);
          if(transient||auth)db.prepare('UPDATE source_sync_control SET retry_at=?,blocked=?,error=? WHERE id=1').run(retryAt,auth?1:0,error.message);
        });
      }finally{if(active===currentRun)active=null;try{notify(next.source_id);}finally{if(!closed)schedule();}}
    }).catch(()=>{unsettled.set(next.asset_id,{revision:next.revision,retryAt:Date.now()+Math.max(250,retryBaseMs)});if(!closed)schedule(Math.max(250,retryBaseMs));});await currentRun.promise;
  }
  let lastQuickNotice=0;
  async function runQuick(next){
    const finish=()=>db.prepare("UPDATE source_sync_items SET quick_state='done' WHERE asset_id=? AND revision=? AND quick_state=''").run(next.asset_id,next.revision);
    const item=model(next.asset_id);if(!item||item.availability!=='available'||item.componentKind||sourceAssetRevision(item)!==next.revision){dirty.add(next.source_id);schedule();return;}
    const controller=new AbortController(),currentRun={sourceId:next.source_id,assetId:next.asset_id,controller,promise:null};active=currentRun;
    currentRun.promise=Promise.resolve().then(async()=>{
      try{
        transaction(()=>{ensure(next.source_id);db.prepare("UPDATE source_sync_state SET phase='quick',current=?,bytes_done=NULL,bytes_total=NULL,updated_at=? WHERE source_id=?").run(item.file||item.name,now(),next.source_id);});
        await quickMatch(next.asset_id,controller.signal);finish();
      }catch(error){
        if(controller.signal.aborted||closed)return;
        // A provider limit pauses the whole queue as the full pass does. Any
        // other failure leaves this file to the SHA-256 pass, which reports it.
        if([429,503,504].includes(error.statusCode)){const retryAt=Date.now()+(Number(error.retryAfterMs)||Math.min(QUICK_RETRY_MS,retryBaseMs*2));db.prepare('UPDATE source_sync_control SET retry_at=?,blocked=0,error=? WHERE id=1').run(retryAt,error.message);}
        else finish();
      }finally{if(active===currentRun)active=null;try{if(Date.now()-lastQuickNotice>1000){lastQuickNotice=Date.now();notify(next.source_id);}}finally{if(!closed)schedule(Math.min(QUICK_GAP_MS,retryBaseMs));}}
    }).catch(()=>{if(!closed)schedule(Math.max(250,retryBaseMs));});await currentRun.promise;
  }
  function changed(event){
    if(closed||!['source-added','source-removed','model-record-removed','scan-started','scan-finished','file-action','auto-sync-changed'].includes(event?.type))return;
    const id=event?.sourceId;if(!id)return;
    try{
      if(event.type==='source-removed'){
        abort(id);transaction(()=>{db.prepare('DELETE FROM source_sync_items WHERE source_id=?').run(id);db.prepare('DELETE FROM source_sync_state WHERE source_id=?').run(id);});dirty.delete(id);reconcileRetry.delete(id);
      }else if(event.type==='model-record-removed'){
        if(!event.modelId)return;
        if(active?.assetId===event.modelId)active.controller.abort();
        transaction(()=>{db.prepare('DELETE FROM source_sync_items WHERE asset_id=? AND source_id=?').run(event.modelId,id);refreshSourceError(id);});dirty.add(id);
      }else{if(event.type==='scan-started'||!source(id)?.civitaiAutoSync)abort(id);dirty.add(id);}
      schedule();
    }catch{dirty.add(id);schedule(Math.max(250,retryBaseMs));}
  }
  const unsubscribe=library.subscribe?.(changed);
  for(const s of sources())dirty.add(s.id);schedule();
  function stop(){if(closed)return;closed=true;actions.stop();if(timer)clearTimeout(timer);unsubscribe?.();abort();}
  function close(){if(closePromise)return closePromise;stop();closePromise=Promise.allSettled([actions.close(),active?.promise]).then(()=>{});return closePromise;}
  async function waitForIdle(){
    for(let n=0;n<10000;n++){
      await actions.wait();if(active)await active.promise;if(closed)return;await run();
      const c=control();
      if(!active&&(c.blocked||c.retry_at>Date.now()||!sources().some(s=>ready(s)&&!state(s.id)?.paused&&!reconcileRetry.has(s.id)&&db.prepare("SELECT 1 FROM source_sync_items WHERE source_id=? AND state='queued' LIMIT 1").get(s.id))))return;
      await new Promise(resolve=>setImmediate(resolve));
    }
    throw Error('Folder synchronization did not become idle.');
  }
  return{operations:actions.operations,decorateSource,list,failures,action:actions.action,reconcile:id=>{if(closed)return;reconcileRetry.delete(id);dirty.add(id);schedule();},wake:()=>schedule(),waitForIdle,stop,close};
}
