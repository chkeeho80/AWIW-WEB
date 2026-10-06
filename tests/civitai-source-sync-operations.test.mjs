import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as pause} from 'node:timers/promises';
import {createCivitaiSourceSync,sourceAssetRevision} from '../backend/civitai-source-sync.mjs';

const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
async function until(read,predicate){for(let i=0;i<600;i++){const value=read();if(predicate(value))return value;await pause(3);}assert.fail('Folder synchronization did not reach the expected state.');}

async function fixture(t,{count=1,sourceCount=1,onActivity=()=>{}}={}){
  const db=new DatabaseSync(':memory:'),listeners=new Set(),sources=Array.from({length:sourceCount},(_,index)=>({id:index?'second':'first',name:'Folder '+index,status:'ready',civitaiAutoSync:false,userPaused:false,details:{label:'original'}}));
  const models=new Map(),calls=[],setCalls=[];let sync,provider=async()=>({status:'no-match',cached:false}),setHook=null,pageHook=null;
  for(let i=0;i<count;i++){const id='model_'+i;models.set(id,{id,sourceId:'first',file:id+'.safetensors',availability:'available',fileRevision:'revision-'+i});}
  const emit=(type,sourceId='first',modelId)=>{for(const listener of listeners)listener({type,sourceId,modelId});};
  const library={listSources:()=>sources,getModel:id=>models.get(id)||null,listModels:input=>{
    if(pageHook)return pageHook(input);
    const items=[...models.values()].filter(item=>item.sourceId===input.sourceId);return{items:items.slice(input.offset,input.offset+input.limit),total:items.length};
  },subscribe:listener=>{listeners.add(listener);return()=>listeners.delete(listener);},async setSourceAutoSync(id,enabled){setCalls.push({id,enabled});if(setHook)await setHook(id,enabled);const source=sources.find(item=>item.id===id);source.civitaiAutoSync=enabled;emit('auto-sync-changed',id);return source;},isSourceBusy:()=>false};
  const open=()=>createCivitaiSourceSync({db,library,onActivity,retryBaseMs:1,syncOne:async(...args)=>{calls.push(args[0]);return provider(...args);}});
  sync=open();await sync.waitForIdle();
  t.after(async()=>{await sync.close();db.close();});
  return{db,library,sources,models,calls,setCalls,emit,get sync(){return sync;},set provider(value){provider=value;},set setHook(value){setHook=value;},set pageHook(value){pageHook=value;},async reopen(){await sync.close();sync=open();},progress:()=>sync.decorateSource(sources[0]).civitaiSync};
}

test('folder sync shared operations are frozen promises, copy inputs and isolate nested returned source data',async t=>{
  const f=await fixture(t),ops=f.sync.operations;
  assert.equal(Object.isFrozen(ops),true);assert.deepEqual(Object.keys(ops),['listSourceSync','listSourceSyncFailures','changeSourceSync']);
  const read=ops.listSourceSync();assert.ok(read instanceof Promise);const result=await read;
  result.items[0].details.label='caller edit';assert.equal(f.sources[0].details.label,'original');
  const input={sourceIds:['first'],action:'pause'},changed=ops.changeSourceSync(input);input.sourceIds[0]='unregistered';input.action='enable';
  const change=await changed;assert.equal(change.items[0].civitaiSync.status,'disabled');assert.equal(f.db.prepare('SELECT paused FROM source_sync_state').get().paused,1);assert.equal(f.setCalls.length,0);
  assert.deepEqual(await ops.listSourceSyncFailures(),{items:[],total:0,offset:0,limit:50});
  assert.deepEqual(f.sync.list(),(await ops.listSourceSync()).items,'The direct list contract remains available.');
  assert.deepEqual(await f.sync.action(['first'],'resume'),(await ops.listSourceSync()).items);
});

test('source operations reject malformed boundaries and pre-aborted mutations without changing folder consent',async t=>{
  const f=await fixture(t),ops=f.sync.operations;
  for(const input of [null,[],new Date(),{callback(){}}])await assert.rejects(ops.listSourceSync(input),{statusCode:400});
  for(const options of [null,[],{signal:{}},{signal:null}])await assert.rejects(ops.listSourceSync({},options),{statusCode:400});
  for(const sourceIds of [[],['missing'],[3],Array(101).fill('first')])await assert.rejects(ops.changeSourceSync({sourceIds,action:'enable'}),{statusCode:400});
  await assert.rejects(ops.changeSourceSync({sourceIds:['first'],action:'invented'}),{statusCode:400});
  const controller=new AbortController();controller.abort();await assert.rejects(ops.changeSourceSync({sourceIds:['first'],action:'enable'},{signal:controller.signal}),{statusCode:499});
  assert.equal(f.sources[0].civitaiAutoSync,false);assert.equal(f.setCalls.length,0);assert.equal(f.calls.length,0);
  await f.sync.close();for(const run of Object.values(ops))await assert.rejects(run(),{statusCode:503});
});

test('close drains accepted folder consent changes and returns one shutdown promise',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred();f.setHook=async()=>{entered.resolve();await release.promise;};
  const action=f.sync.operations.changeSourceSync({sourceIds:['first'],action:'enable'});await entered.promise;
  let finished=false;const close=f.sync.close();assert.equal(f.sync.close(),close);close.then(()=>finished=true);await pause(5);assert.equal(finished,false);
  release.resolve();const result=await action;await close;
  assert.equal(result.items[0].civitaiAutoSync,true);assert.equal(f.sources[0].civitaiAutoSync,true);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_state').get().n,1);
  assert.equal(f.calls.length,0,'Shutdown drains consent without starting remote work.');
});

test('disconnecting after a local action is admitted finishes its persisted consent change',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred(),controller=new AbortController();f.setHook=async()=>{entered.resolve();await release.promise;};
  const action=f.sync.operations.changeSourceSync({sourceIds:['first'],action:'enable'},{signal:controller.signal});await entered.promise;controller.abort();release.resolve();
  assert.equal((await action).items[0].civitaiAutoSync,true);await f.sync.waitForIdle();assert.equal(f.progress().completed,1);
});

test('conflicting folder actions serialize through the same direct and shared boundary',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred();let first=true;
  f.setHook=async()=>{if(first){first=false;entered.resolve();await release.promise;}};
  const enabled=f.sync.action(['first'],'enable');await entered.promise;
  const disabled=f.sync.operations.changeSourceSync({sourceIds:['first','first'],action:'disable'});
  await pause(5);assert.equal(f.setCalls.length,1);release.resolve();await enabled;await disabled;await f.sync.waitForIdle();
  assert.deepEqual(f.setCalls,[{id:'first',enabled:true},{id:'first',enabled:false}]);assert.equal(f.sources[0].civitaiAutoSync,false);assert.equal(f.calls.length,0);
});

test('a failed multi-folder consent change restores earlier folders and starts no provider work',async t=>{
  const f=await fixture(t,{sourceCount:2});f.setHook=(id,enabled)=>{if(id==='second'&&enabled)throw Error('Second folder storage failed.');};
  await assert.rejects(f.sync.action(['first','second'],'enable'),/Second folder storage failed/);
  assert.deepEqual(f.sources.map(source=>source.civitaiAutoSync),[false,false]);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_state').get().n,0);
  assert.deepEqual(f.setCalls,[{id:'first',enabled:true},{id:'second',enabled:true},{id:'first',enabled:false}]);await f.sync.waitForIdle();assert.equal(f.calls.length,0);
});

test('queue transaction failure restores consent and every folder state instead of publishing a partial batch',async t=>{
  const f=await fixture(t,{sourceCount:2});
  f.db.exec("CREATE TRIGGER reject_second_resume BEFORE UPDATE ON source_sync_state WHEN NEW.source_id='second' AND NEW.paused=0 BEGIN SELECT RAISE(ABORT,'Injected second folder queue failure'); END;");
  await assert.rejects(f.sync.action(['first','second'],'enable'),/Injected second folder queue failure/);
  assert.deepEqual(f.sources.map(source=>source.civitaiAutoSync),[false,false]);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_state').get().n,0);
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,0);assert.deepEqual({...f.db.prepare('SELECT * FROM source_sync_control').get()},{id:1,retry_at:0,blocked:0,error:''});
  f.db.exec('DROP TRIGGER reject_second_resume');await f.sync.action(['first','second'],'enable');await f.sync.waitForIdle();assert.equal(f.progress().completed,1);
});

test('a completion checkpoint rolls back its match and preview fields when the provider cooldown commit fails',async t=>{
  const f=await fixture(t);f.provider=async()=>({status:'matched',previewError:'Preview rate limit',previewErrorCode:429,previewRetryAfterMs:1000});
  f.db.exec("CREATE TRIGGER reject_cooldown BEFORE UPDATE ON source_sync_control WHEN NEW.retry_at>0 BEGIN SELECT RAISE(ABORT,'Injected cooldown commit failure'); END;");
  await f.sync.action(['first'],'enable');await f.sync.waitForIdle();
  const item=f.db.prepare('SELECT * FROM source_sync_items').get();assert.equal(item.state,'error');assert.equal(item.outcome,'');assert.equal(item.preview_error,'');assert.match(item.error,/Injected cooldown commit failure/);assert.equal(f.db.prepare('SELECT retry_at FROM source_sync_control').get().retry_at,0);
  f.db.exec('DROP TRIGGER reject_cooldown');f.provider=async()=>({status:'matched'});await f.sync.action(['first'],'retry');await f.sync.waitForIdle();assert.equal(f.progress().matched,1);assert.equal(f.progress().failed,0);assert.equal(f.progress().error,'');
});

test('a failed error checkpoint retries an orphaned running row after storage recovers without restarting',async t=>{
  const f=await fixture(t);let attempt=0;f.provider=async()=>{if(!attempt++)throw Object.assign(Error('Provider limit'),{statusCode:429});return{status:'no-match'};};
  f.db.exec("CREATE TRIGGER reject_failure_checkpoint BEFORE UPDATE ON source_sync_control WHEN NEW.retry_at>0 BEGIN SELECT RAISE(ABORT,'Injected failure checkpoint'); END;");
  await f.sync.action(['first'],'enable');await f.sync.waitForIdle();assert.equal(f.db.prepare('SELECT state FROM source_sync_items').get().state,'running');
  f.db.exec('DROP TRIGGER reject_failure_checkpoint');await until(f.progress,value=>value.completed===1);
  assert.equal(f.calls.length,2);assert.equal(f.progress().status,'complete');assert.equal(f.db.prepare('SELECT state FROM source_sync_items').get().state,'complete');
});

test('failed second-page discovery publishes no partial queue and retains the reconciliation for automatic retry',async t=>{
  const f=await fixture(t,{count:2});let broken=true;
  f.pageHook=({offset})=>{if(offset===1&&broken)throw Error('Local page temporarily unavailable.');return{items:[...f.models.values()].slice(offset,offset+1),total:2};};
  await f.sync.action(['first'],'enable');await f.sync.waitForIdle();
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,0);assert.equal(f.progress().status,'error');assert.match(f.progress().error,/could not be refreshed/);assert.equal(f.calls.length,0);
  broken=false;await until(f.progress,value=>value.completed===2);assert.equal(f.calls.length,2);assert.equal(f.progress().error,'');
});

test('confirmed source removal commits its queue and state together and retries failed cleanup',async t=>{
  const f=await fixture(t);await f.sync.action(['first'],'enable');await f.sync.waitForIdle();
  f.db.exec("CREATE TRIGGER reject_source_removal BEFORE DELETE ON source_sync_state BEGIN SELECT RAISE(ABORT,'Injected source cleanup failure'); END;");
  f.sources.splice(0);f.emit('source-removed');assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,1);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_state').get().n,1);
  f.db.exec('DROP TRIGGER reject_source_removal');await f.sync.waitForIdle();assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_items').get().n,0);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM source_sync_state').get().n,0);
});

test('an ignored provider abort cannot persist late completion or phase updates after pause and restart',async t=>{
  const f=await fixture(t),entered=deferred(),release=deferred();let signal,progress;
  f.provider=async(_id,value,options)=>{signal=value;progress=options.onPhase;progress('metadata');entered.resolve();await release.promise;progress('thumbnail');return{status:'matched'};};
  await f.sync.action(['first'],'enable');await entered.promise;await f.sync.action(['first'],'pause');assert.equal(signal.aborted,true);release.resolve();await f.sync.waitForIdle();
  assert.equal(f.progress().status,'paused');assert.equal(f.progress().completed,0);assert.equal(f.progress().matched,0);assert.equal(f.db.prepare('SELECT phase FROM source_sync_state').get().phase,'metadata');assert.equal(f.db.prepare('SELECT state FROM source_sync_items').get().state,'queued');
  await f.reopen();await f.sync.waitForIdle();assert.equal(f.calls.length,1);assert.equal(f.progress().status,'paused');f.provider=async()=>({status:'matched'});await f.sync.action(['first'],'resume');await f.sync.waitForIdle();assert.equal(f.progress().matched,1);
});

test('a rejected asynchronous activity observer cannot fail consent or automatic provider checkpoints',async t=>{
  const f=await fixture(t,{onActivity:async()=>{throw Error('Observer failed.');}});await f.sync.action(['first'],'enable');await f.sync.waitForIdle();await pause(5);
  assert.equal(f.progress().status,'complete');assert.equal(f.calls.length,1);
});

test('stopping at the claimed work checkpoint drains it without starting a provider request',async t=>{
  let current,closing;
  const f=await fixture(t,{onActivity:event=>{if(event.data.civitaiSync.status==='running')closing=current.close();}});current=f.sync;
  await f.sync.action(['first'],'enable');await f.sync.waitForIdle();await closing;
  assert.equal(f.calls.length,0);assert.equal(f.db.prepare('SELECT state FROM source_sync_items').get().state,'queued');
});

test('startup recovery rolls back queue changes if a later migration write fails',()=>{
  const db=new DatabaseSync(':memory:');try{
    db.exec("CREATE TABLE source_sync_state(source_id TEXT PRIMARY KEY,paused INTEGER NOT NULL DEFAULT 0,phase TEXT NOT NULL DEFAULT 'waiting',current TEXT NOT NULL DEFAULT '',bytes_done INTEGER,bytes_total INTEGER,error TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL);CREATE TABLE source_sync_items(asset_id TEXT PRIMARY KEY,source_id TEXT NOT NULL,revision TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'queued',outcome TEXT NOT NULL DEFAULT '',cached INTEGER NOT NULL DEFAULT 0,error TEXT NOT NULL DEFAULT '',preview_error TEXT NOT NULL DEFAULT '',retry_at INTEGER NOT NULL DEFAULT 0,attempts INTEGER NOT NULL DEFAULT 0,updated_at TEXT NOT NULL);INSERT INTO source_sync_state(source_id,phase,current,updated_at) VALUES('first','hashing','Local model','2026-01-01');INSERT INTO source_sync_items(asset_id,source_id,revision,state,updated_at) VALUES('model','first','revision','running','2026-01-01');CREATE TRIGGER reject_startup_reset BEFORE UPDATE ON source_sync_state BEGIN SELECT RAISE(ABORT,'Injected startup failure'); END;");
    assert.throws(()=>createCivitaiSourceSync({db,library:{listSources:()=>[]}}),/Injected startup failure/);
    assert.equal(db.prepare('SELECT state FROM source_sync_items').get().state,'running');assert.equal(db.prepare('SELECT phase FROM source_sync_state').get().phase,'hashing');assert.equal(db.prepare("SELECT name FROM sqlite_master WHERE name='source_sync_control'").get(),undefined);
  }finally{db.close();}
});

test('recorded failures retain exact model revision and direct failure paging semantics',async t=>{
  const f=await fixture(t);f.provider=async()=>{throw Object.assign(Error('Exact file mismatch'),{statusCode:409,reasonCode:'identity-mismatch'});};await f.sync.action(['first'],'enable');await f.sync.waitForIdle();
  const result=await f.sync.operations.listSourceSyncFailures({sourceId:'first',offset:'0',limit:'1'});assert.deepEqual(result,f.sync.failures({sourceId:'first',offset:0,limit:1}));assert.equal(result.items[0].reasonCode,'identity-mismatch');
  assert.equal(f.db.prepare('SELECT revision FROM source_sync_items').get().revision,sourceAssetRevision(f.models.get('model_0')));result.items[0].error='caller edit';assert.equal(f.sync.failures().items[0].error,'Exact file mismatch');
});
