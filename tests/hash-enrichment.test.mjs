import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {createHashEnrichment} from '../backend/hash-enrichment.mjs';

async function until(read,predicate){for(let i=0;i<1000;i++){const value=read();if(predicate(value))return value;await pause(3);}assert.fail('The supplementary hash queue did not reach the expected state.');}
async function fixture(t,{count=2,idleMs=15,pollMs=3,chunkMs=2}={}){
  const dataDir=await mkdtemp(join(tmpdir(),'awiw-enrichment-')),listeners=new Set(),models=new Map(),sources=[{id:'source',status:'ready',userPaused:false}],tasks=new Map(),calls=[],failures=new Set(),remotePaused=new Set();let foreground=false,external=false,worker,listCalls=0;
  const add=id=>{const model={id,sourceId:'source',file:id+'.safetensors',fileRevision:'revision-'+id,hash:'a'.repeat(64),hashStatus:'ready',hashProfileVersion:1,availability:'available',hashEnrichment:{status:'pending'}};models.set(id,model);return model;};for(let i=0;i<count;i++)add('model_'+i);
  const emit=(type,values={})=>{for(const listener of listeners)listener({type,sourceId:'source',...values});};
  const library={listSources:()=>structuredClone(sources),getModel:id=>models.has(id)?structuredClone(models.get(id)):null,listModels:({sourceId,offset=0,limit=60}={})=>{listCalls++;const all=[...models.values()].filter(m=>!sourceId||m.sourceId===sourceId);return{items:structuredClone(all.slice(offset,offset+limit)),total:all.length};},subscribe:fn=>{listeners.add(fn);return()=>listeners.delete(fn);},isForegroundBusy:()=>foreground,canStartBackgroundHash:()=>!foreground&&!tasks.size,
    async hashModel(id,options){assert.equal(options.profile,'full');assert.equal(options.priority,'background');calls.push(id);const model=models.get(id);model.hashEnrichment={status:'running'};emit('hash-started',{modelId:id,priority:'background'});
      const promise=(async()=>{try{for(let chunk=1;chunk<=12;chunk++){options.signal.throwIfAborted();await pause(chunkMs);options.onProgress?.({completed:chunk,total:12});}options.signal.throwIfAborted();if(failures.has(id))throw Error('Fixture full hash failed');model.hashProfileVersion=2;model.hashEnrichment={status:'complete'};}
      catch(error){model.hashEnrichment={status:options.signal.aborted?'pending':'error',error:options.signal.aborted?'':error.message};}
      finally{tasks.delete(id);emit('hash-finished',{modelId:id,priority:'background'});}return structuredClone(model);})();tasks.set(id,promise);return structuredClone(model);},async waitForHash(id){return tasks.has(id)?tasks.get(id):library.getModel(id);}};
  const open=()=>createHashEnrichment({dataDir,library,idleMs,pollMs,isForegroundBusy:()=>external,isSourcePaused:id=>remotePaused.has(id)});worker=await open();t.after(async()=>{await worker.close();await rm(dataDir,{recursive:true,force:true});});
  return{dataDir,models,sources,library,calls,failures,remotePaused,add,emit,get listCalls(){return listCalls;},get worker(){return worker;},set foreground(value){foreground=value;emit('foreground-requested');},set external(value){external=value;},async reopen(){await worker.close();worker=await open();}};
}

test('supplementary hashes wait for quiet time, run sequentially, and never rehash complete caches',async t=>{
  const f=await fixture(t,{idleMs:60});f.add('already_full').hashProfileVersion=2;await pause(20);assert.equal(f.calls.length,0);await f.worker.waitForIdle();assert.deepEqual(f.calls,['model_0','model_1']);assert.equal(f.worker.getStatus().completed,2);assert.ok(f.models.get('model_0').hashStatus==='ready');assert.ok(f.listCalls<=2,'Progress callbacks must not enumerate the whole catalog.');
  f.emit('scan-finished');await f.worker.waitForIdle({ignoreIdle:true});await f.reopen();await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,2);
});

test('foreground work interrupts an auxiliary pass while SHA remains usable, then resumes after quiet time',async t=>{
  const f=await fixture(t,{count:1,idleMs:30,chunkMs:4});await until(()=>f.worker.getStatus().status,s=>s==='running');f.foreground=true;await until(()=>f.worker.getStatus().status,s=>s!=='running');assert.equal(f.models.get('model_0').hash,'a'.repeat(64));assert.equal(f.models.get('model_0').hashStatus,'ready');assert.equal(f.models.get('model_0').hashProfileVersion,1);assert.equal(f.worker.getStatus().pending,1);const count=f.calls.length;await pause(20);assert.equal(f.calls.length,count);
  f.foreground=false;await pause(10);assert.equal(f.calls.length,count);await f.worker.waitForIdle();assert.equal(f.models.get('model_0').hashProfileVersion,2);assert.equal(f.calls.length,count+1);
});

test('Gallery or Civitai activity preempts work through polling without library events',async t=>{
  const f=await fixture(t,{count:1,idleMs:10,chunkMs:5});f.external=true;await pause(30);assert.equal(f.calls.length,0);f.external=false;await until(()=>f.worker.getStatus().status,s=>s==='running');f.external=true;await until(()=>f.worker.getStatus().status,s=>s!=='running');assert.equal(f.models.get('model_0').hashProfileVersion,1);f.external=false;await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.models.get('model_0').hashProfileVersion,2);
});

test('pending work survives close/restart and failed supplementary hashes do not retry in a loop',async t=>{
  const f=await fixture(t,{count:2,idleMs:10,chunkMs:4});f.failures.add('model_1');await until(()=>f.worker.getStatus().status,s=>s==='running');await f.reopen();assert.equal(f.models.get('model_0').hashStatus,'ready');await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.worker.getStatus().failed,1);assert.equal(f.worker.getStatus().completed,1);const count=f.calls.length;await pause(30);f.models.get('model_1').hashEnrichment={status:'pending'};await f.reopen();await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,count);const decorated=f.worker.decorateModel(f.library.getModel('model_1'));assert.equal(decorated.hashEnrichment.status,'error');assert.equal(decorated.hashStatus,'ready');assert.match(decorated.hashEnrichment.error,/Fixture full hash failed/);
  f.failures.clear();const model=f.models.get('model_1');model.fileRevision='replacement';model.hashEnrichment={status:'pending'};f.emit('hash-finished',{modelId:model.id,priority:'foreground'});await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.worker.getStatus().failed,0);assert.equal(f.worker.getStatus().completed,2);
});

test('local and remote source pauses exclude optional work, and source removal cleans durable queue rows',async t=>{
  const f=await fixture(t,{count:1,idleMs:10});f.sources[0].userPaused=true;await pause(30);assert.equal(f.calls.length,0);f.sources[0].userPaused=false;f.remotePaused.add('source');await pause(30);assert.equal(f.calls.length,0);f.remotePaused.clear();await f.worker.waitForIdle({ignoreIdle:true});assert.equal(f.calls.length,1);
  f.sources.splice(0);f.emit('source-removed');await pause(10);assert.deepEqual(f.worker.list(),[]);
});

test('only verified SHA caches are eligible and newly finished SHA work is discovered without a source rescan',async t=>{
  const f=await fixture(t,{count:0,idleMs:10});const unverified=f.add('unverified');unverified.hash='';unverified.hashStatus='idle';unverified.hashProfileVersion=0;const sha=f.add('fresh_sha');await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.calls,['fresh_sha']);
  unverified.hash='b'.repeat(64);unverified.hashStatus='ready';unverified.hashProfileVersion=1;f.emit('hash-finished',{modelId:unverified.id,priority:'foreground'});await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.calls,['fresh_sha','unverified']);assert.equal(sha.hashStatus,'ready');
});

test('record removal deletes only its supplementary queue entry and ignores a late hash-finished callback',async t=>{
  const f=await fixture(t,{count:2,idleMs:10,chunkMs:10});await until(()=>f.worker.getStatus().modelId,id=>id==='model_0');
  f.models.delete('model_0');f.emit('model-record-removed',{modelId:'model_0'});
  assert.deepEqual(f.worker.list().map(item=>item.modelId),['model_1']);
  const getModel=f.library.getModel;f.library.getModel=id=>{const item=getModel(id);if(!item)throw Object.assign(Error('The model record was removed.'),{statusCode:404});return item;};
  await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.worker.list().map(item=>[item.modelId,item.state]),[['model_1','complete']]);
  assert.deepEqual(f.calls,['model_0','model_1']);await f.reopen();await f.worker.waitForIdle({ignoreIdle:true});assert.deepEqual(f.worker.list().map(item=>item.modelId),['model_1']);
});
