import {DatabaseSync} from 'node:sqlite';
import {promises as fs} from 'node:fs';
import path from 'node:path';

const stamp=()=>new Date().toISOString();
const revision=model=>String(model.fileRevision||[model.id,model.path,model.sizeBytes,model.modifiedAt].join('|'));
const full=model=>Number(model?.hashProfileVersion)>=2;
const verified=model=>model?.hashStatus==='ready'&&/^[\da-f]{64}$/i.test(model.hash||'')&&Number(model.hashProfileVersion)>=1;

// Optional supplementary hashes have their own queue. They never delay SHA
// lookup or change the validity of an already verified SHA-256 cache.
export async function createHashEnrichment({dataDir,library,isForegroundBusy=()=>false,isSourcePaused=()=>false,idleMs=5000,pollMs=1000}={}){
  await fs.mkdir(dataDir,{recursive:true});const db=new DatabaseSync(path.join(dataDir,'hash-enrichment.sqlite3'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS enrichment_queue(model_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,revision TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',error TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS enrichment_pending ON enrichment_queue(state,model_id);
    CREATE INDEX IF NOT EXISTS enrichment_source ON enrichment_queue(source_id);
    UPDATE enrichment_queue SET state='pending' WHERE state='running';`);
  let closed=false,timer=null,ticking=null,active=null,lastActivity=Date.now(),lastBusyCheck=0;let dirtyAll=true;const dirtySources=new Set(),dirtyModels=new Set();
  const sources=()=>library.listSources?.()||[];
  const safeModel=id=>{try{return library.getModel(id);}catch(error){if(error.statusCode===404)return null;throw error;}};
  const busy=()=>Boolean(library.isForegroundBusy?.()||isForegroundBusy());
  function sourceReady(id){const s=sources().find(s=>s.id===id);return!!s&&s.status==='ready'&&!s.userPaused&&!s.paused&&!isSourcePaused(id);}
  function touch(){lastActivity=Date.now();active?.controller.abort();}
  function schedule(ms=pollMs){if(closed||timer)return;timer=setTimeout(()=>{timer=null;tick().catch(()=>{});},Math.max(1,ms));timer.unref?.();}
  function updateModel(model){
    if(!model)return;const old=db.prepare('SELECT * FROM enrichment_queue WHERE model_id=?').get(model.id),rev=revision(model);
    if(full(model)){if(old)db.prepare("UPDATE enrichment_queue SET source_id=?,revision=?,state='complete',error='',updated_at=? WHERE model_id=?").run(model.sourceId,rev,stamp(),model.id);return;}
    if(!verified(model)){if(old&&old.revision!==rev)db.prepare('DELETE FROM enrichment_queue WHERE model_id=?').run(model.id);return;}
    if(old?.revision===rev){if(old.source_id!==model.sourceId)db.prepare('UPDATE enrichment_queue SET source_id=? WHERE model_id=?').run(model.sourceId,model.id);return;}
    const failed=model.hashEnrichment?.status==='error';
    db.prepare(`INSERT INTO enrichment_queue(model_id,source_id,revision,state,error,updated_at) VALUES(?,?,?,?,?,?) ON CONFLICT(model_id) DO UPDATE SET source_id=excluded.source_id,revision=excluded.revision,state=excluded.state,error=excluded.error,updated_at=excluded.updated_at`).run(model.id,model.sourceId,rev,failed?'error':'pending',failed?model.hashEnrichment.error||'Supplementary hash preparation failed.':'',stamp());
  }
  function reconcileSource(id){
    const s=sources().find(s=>s.id===id);if(!s){db.prepare('DELETE FROM enrichment_queue WHERE source_id=?').run(id);return;}
    const seen=new Set();let offset=0;
    db.exec('SAVEPOINT hash_enrichment_reconcile');try{
      while(true){const page=library.listModels({sourceId:id,offset,limit:500});for(const model of page.items){if(model.sourceId!==id)continue;seen.add(model.id);updateModel(model);}offset+=page.items.length;if(!page.items.length||offset>=page.total)break;}
      for(const row of db.prepare('SELECT model_id FROM enrichment_queue WHERE source_id=?').all(id))if(!seen.has(row.model_id))db.prepare('DELETE FROM enrichment_queue WHERE model_id=?').run(row.model_id);
      db.exec('RELEASE hash_enrichment_reconcile');
    }catch(error){db.exec('ROLLBACK TO hash_enrichment_reconcile; RELEASE hash_enrichment_reconcile');throw error;}
  }
  function reconcile(){
    if(dirtyAll){dirtyAll=false;const registered=new Set(sources().map(s=>s.id));for(const id of registered)dirtySources.add(id);for(const r of db.prepare('SELECT DISTINCT source_id FROM enrichment_queue').all())if(!registered.has(r.source_id))db.prepare('DELETE FROM enrichment_queue WHERE source_id=?').run(r.source_id);}
    for(const id of dirtySources){reconcileSource(id);}dirtySources.clear();
    for(const id of dirtyModels){const model=safeModel(id);if(model)updateModel(model);else db.prepare('DELETE FROM enrichment_queue WHERE model_id=?').run(id);}dirtyModels.clear();
  }
  function markFailure(item,error){db.prepare("UPDATE enrichment_queue SET state='error',error=?,updated_at=? WHERE model_id=? AND revision=?").run(String(error?.message||error||'Supplementary hash preparation failed.').slice(0,1024),stamp(),item.model_id,item.revision);}
  function tick(){
    if(closed)return Promise.resolve();if(ticking)return ticking;
    ticking=Promise.resolve().then(async()=>{
      if(closed)return;
      if(active){if(busy()||!sourceReady(active.sourceId)){touch();}schedule();return;}
      reconcile();if(busy()){lastActivity=Date.now();schedule();return;}
      const quiet=Date.now()-lastActivity;if(quiet<idleMs){schedule(Math.min(pollMs,idleMs-quiet));return;}
      if(library.canStartBackgroundHash&&!library.canStartBackgroundHash()){schedule();return;}
      const eligibleSources=new Set(sources().filter(s=>sourceReady(s.id)).map(s=>s.id));if(!eligibleSources.size){schedule();return;}
      const rows=db.prepare("SELECT * FROM enrichment_queue WHERE state='pending' ORDER BY model_id").all();let item=null;
      for(const candidate of rows){if(!eligibleSources.has(candidate.source_id))continue;const model=safeModel(candidate.model_id);if(!model||revision(model)!==candidate.revision){if(model)updateModel(model);else db.prepare('DELETE FROM enrichment_queue WHERE model_id=?').run(candidate.model_id);continue;}if(full(model)){updateModel(model);continue;}if(!verified(model)||model.availability!=='available')continue;item=candidate;break;}
      if(!item){schedule();return;}
      const controller=new AbortController();active={modelId:item.model_id,sourceId:item.source_id,controller,promise:null,completed:0,total:null};lastBusyCheck=0;
      db.prepare("UPDATE enrichment_queue SET state='running',error='',updated_at=? WHERE model_id=?").run(stamp(),item.model_id);
      const onProgress=bytes=>{if(!active)return;active.completed=bytes.completed||0;active.total=bytes.total??null;if(Date.now()-lastBusyCheck>=100){lastBusyCheck=Date.now();if(busy()||!sourceReady(item.source_id))touch();}};
      active.promise=(async()=>{
        try{
          await library.hashModel(item.model_id,{profile:'full',priority:'background',signal:controller.signal,onProgress});
          const result=library.waitForHash?await library.waitForHash(item.model_id):safeModel(item.model_id);
          const current=result||safeModel(item.model_id);
          if(!current||revision(current)!==item.revision){dirtySources.add(item.source_id);return;}
          if(full(current))db.prepare("UPDATE enrichment_queue SET state='complete',error='',updated_at=? WHERE model_id=? AND revision=?").run(stamp(),item.model_id,item.revision);
          else if(controller.signal.aborted||current.hashEnrichment?.status==='pending')db.prepare("UPDATE enrichment_queue SET state='pending',error='',updated_at=? WHERE model_id=? AND revision=?").run(stamp(),item.model_id,item.revision);
          else markFailure(item,current.hashEnrichment?.error||current.hashError||'Supplementary hash preparation did not complete.');
        }catch(error){
          if(controller.signal.aborted||error.name==='AbortError'||error.statusCode===409&&busy()){db.prepare("UPDATE enrichment_queue SET state='pending',updated_at=? WHERE model_id=? AND revision=?").run(stamp(),item.model_id,item.revision);lastActivity=Date.now();}
          else markFailure(item,error);
        }finally{active=null;schedule();}
      })();schedule();
    }).finally(()=>{ticking=null;});return ticking;
  }
  function event(value){
    if(closed)return;const {type,sourceId,modelId,priority}=value||{};
    if(type==='foreground-requested'||type==='scan-started'||type==='hash-started'&&priority!=='background'){touch();}
    if(type==='source-removed'){if(active?.sourceId===sourceId)touch();db.prepare('DELETE FROM enrichment_queue WHERE source_id=?').run(sourceId);dirtySources.delete(sourceId);}
    else if(type==='model-record-removed'&&modelId){if(active?.modelId===modelId)touch();db.prepare('DELETE FROM enrichment_queue WHERE model_id=?').run(modelId);dirtyModels.delete(modelId);}
    else if(type==='hash-finished'&&modelId)dirtyModels.add(modelId);
    else if(['source-added','scan-finished','file-action','auto-sync-changed'].includes(type)&&sourceId)dirtySources.add(sourceId);
    if(!['hash-started','hash-finished'].includes(type)||priority!=='background')lastActivity=Date.now();
    schedule(1);
  }
  const unsubscribe=library.subscribe?.(event);
  function getStatus(){const n=db.prepare("SELECT COUNT(*) AS total,SUM(state='pending') AS pending,SUM(state='complete') AS completed,SUM(state='error') AS failed FROM enrichment_queue").get();return{status:active?'running':n.pending?'waiting':n.failed?'error':'idle',total:n.total,pending:n.pending||0,completed:n.completed||0,failed:n.failed||0,quietUntil:new Date(lastActivity+idleMs).toISOString(),...(active?{modelId:active.modelId,sourceId:active.sourceId,bytesDone:active.completed,bytesTotal:active.total}:{}),foregroundBusy:busy()};}
  function decorateModel(model){
    if(!model||!verified(model)||full(model)||model.hashEnrichment?.status==='running')return model;
    const item=db.prepare('SELECT revision,state,error FROM enrichment_queue WHERE model_id=?').get(model.id);
    return item?.revision===revision(model)&&item.state==='error'?{...model,hashEnrichment:{...model.hashEnrichment,status:'error',error:item.error}}:model;
  }
  schedule(1);
  return{getStatus,decorateModel,list:()=>db.prepare('SELECT model_id AS modelId,source_id AS sourceId,state,error,updated_at AS updatedAt FROM enrichment_queue ORDER BY model_id').all(),wake(){if(busy())touch();schedule(1);},async waitForIdle({ignoreIdle=false}={}){for(let n=0;n<10000;n++){if(ignoreIdle)lastActivity=0;await tick();if(active)await active.promise;reconcile();if(!db.prepare("SELECT 1 FROM enrichment_queue WHERE state='pending' LIMIT 1").get()||busy()||!sources().some(s=>sourceReady(s.id)))return getStatus();await new Promise(resolve=>setTimeout(resolve,Math.min(pollMs,5)));}throw Error('Supplementary hashes did not become idle.');},async close(){if(closed)return;closed=true;if(timer)clearTimeout(timer);unsubscribe?.();active?.controller.abort();await ticking;await active?.promise;db.close();}};
}
