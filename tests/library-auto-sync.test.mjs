import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs,appendFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {createLibrary} from '../backend/library.mjs';
import {HASH_PROFILE_VERSION} from '../backend/model-hashing.mjs';

async function fixture(t){
 const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-auto-sync-test-')),folder=path.join(root,'models'),dataDir=path.join(root,'data');
 await fs.mkdir(folder);const context={root,folder,dataDir,library:await createLibrary({dataDir})};
 t.after(async()=>{
  await context.library.close();
  const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));
  assert.ok(relative&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&path.basename(root).startsWith('awiw-auto-sync-test-'));
  await fs.rm(root,{recursive:true,force:true});
 });
 return context;
}
async function until(read,predicate,message='Background operation did not finish'){
 const start=Date.now();while(Date.now()-start<10000){const result=read();if(predicate(result))return result;await pause(5);}assert.fail(message);
}
async function scan(library,source){await library.scanSource(source.id);return until(()=>library.listSources().find(item=>item.id===source.id),item=>item.status!=='scanning'&&!library.isSourceBusy(source.id));}
async function waitHash(library,source,id){return until(()=>library.getModel(id),item=>item.hashStatus!=='hashing'&&!library.isSourceBusy(source.id));}
const status=code=>cause=>cause.statusCode===code;
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const cache=row=>({hash:row.hash,hashes:row.hashes,hashProfileVersion:row.hashProfileVersion,hashStatus:row.hashStatus,hashError:row.hashError,availability:row.availability,fileRevision:row.fileRevision});
async function largeModel(context){
 const file=path.join(context.folder,'streamed.ckpt'),bytes=Buffer.alloc(8*1024*1024+137,0x5a);await fs.writeFile(file,bytes);
 const source=await context.library.addSource(context.folder,{autoSync:true});assert.equal((await scan(context.library,source)).status,'ready');
 return{file,bytes,source,id:context.library.listModels().items[0].id};
}

test('existing model folders migrate to auto-sync off without replacing sources, and explicit flags persist',async t=>{
 const f=await fixture(t),source=await f.library.addSource(f.folder);assert.equal(source.civitaiAutoSync,false);
 await f.library.close();const db=new DatabaseSync(path.join(f.dataDir,'library.sqlite3'));
 try{db.exec('ALTER TABLE sources DROP COLUMN civitai_auto');}finally{db.close();}
 f.library=await createLibrary({dataDir:f.dataDir});const migrated=f.library.listSources()[0];
 assert.equal(migrated.id,source.id);assert.equal(migrated.path,source.path);assert.equal(migrated.civitaiAutoSync,false);assert.equal(migrated.status,'idle');
 const events=[],unsubscribe=f.library.subscribe(event=>events.push(event));
 assert.throws(()=>f.library.setSourceAutoSync(source.id,'true'),status(400));assert.equal(f.library.listSources()[0].civitaiAutoSync,false);
 assert.equal(f.library.setSourceAutoSync(source.id,true).civitaiAutoSync,true);assert.deepEqual(events,[{type:'auto-sync-changed',sourceId:source.id}]);unsubscribe();
 const second=path.join(f.root,'second-models');await fs.mkdir(second);await assert.rejects(f.library.addSource(second,{autoSync:1}),status(400));
 const added=await f.library.addSource(second,{autoSync:true});assert.equal(added.civitaiAutoSync,true);assert.equal(added.status,'idle');
 await f.library.close();f.library=await createLibrary({dataDir:f.dataDir});assert.ok(f.library.listSources().every(item=>item.civitaiAutoSync));
 f.library.setSourceAutoSync(source.id,false);await f.library.close();f.library=await createLibrary({dataDir:f.dataDir});
 assert.equal(f.library.listSources().find(item=>item.id===source.id).civitaiAutoSync,false);assert.equal(f.library.listSources().find(item=>item.id===added.id).civitaiAutoSync,true);
});

test('scan completion subscribers run after the source lease is released, and removal subscribers see committed deletion',async t=>{
 const f=await fixture(t),file=path.join(f.folder,'one.ckpt'),bytes=Buffer.from('opaque model bytes');await fs.writeFile(file,bytes);
 const events=[],leaseResults=[];f.library.subscribe(()=>{throw new Error('A consumer must not break the library');});
 const unsubscribe=f.library.subscribe(event=>{
  events.push({...event,busy:f.library.isSourceBusy(event.sourceId),registered:f.library.listSources().some(item=>item.id===event.sourceId),modelCount:f.library.listModels().total});
  if(event.type==='scan-finished'){
   try{const release=f.library.acquireSourceLease([event.sourceId],'auto-sync-test');leaseResults.push('acquired');release();}catch(error){leaseResults.push(error.message);}
  }
 });
 const source=await f.library.addSource(f.folder,{autoSync:true});await scan(f.library,source);
 assert.deepEqual(leaseResults,['acquired']);const completed=events.find(event=>event.type==='scan-finished');assert.equal(completed.busy,false);assert.equal(completed.registered,true);assert.equal(completed.modelCount,1);
 assert.deepEqual(events.filter(event=>event.type.startsWith('scan-')).map(event=>event.type),['scan-started','scan-finished']);
 await f.library.removeSource(source.id);const removed=events.at(-1);assert.equal(removed.type,'source-removed');assert.equal(removed.registered,false);assert.equal(removed.modelCount,0);assert.equal(removed.busy,false);assert.deepEqual(await fs.readFile(file),bytes);
 unsubscribe();const count=events.length;await f.library.addSource(f.folder);assert.equal(events.length,count,'Unsubscribing detaches the worker');
});

test('file revision survives hashing, unchanged scans and restart but invalidates when model bytes change',async t=>{
 const f=await fixture(t),file=path.join(f.folder,'revision.ckpt');await fs.writeFile(file,'first model');
 const source=await f.library.addSource(f.folder);await scan(f.library,source);const initial=f.library.listModels().items[0];assert.match(initial.fileRevision,/^[a-f0-9]{64}$/);
 await f.library.hashModel(initial.id);const hashed=await waitHash(f.library,source,initial.id);assert.equal(hashed.hashStatus,'ready');assert.equal(hashed.fileRevision,initial.fileRevision);
 await scan(f.library,source);assert.deepEqual(cache(f.library.getModel(initial.id)),cache(hashed));
 await fs.writeFile(path.join(f.folder,'revision.metadata.json'),JSON.stringify({description:'Sidecar annotation only'}));await scan(f.library,source);assert.equal(f.library.getModel(initial.id).fileRevision,initial.fileRevision,'Metadata changes do not invent a new file identity');
 await f.library.close();f.library=await createLibrary({dataDir:f.dataDir});assert.equal(f.library.getModel(initial.id).fileRevision,initial.fileRevision);assert.equal(f.library.getModel(initial.id).hash,hashed.hash);
 await fs.writeFile(file,'changed model bytes with a different length');await scan(f.library,source);const changed=f.library.getModel(initial.id);
 assert.equal(changed.id,initial.id);assert.notEqual(changed.fileRevision,initial.fileRevision);assert.equal(changed.hash,'');assert.equal(changed.hashStatus,'idle');assert.deepEqual(changed.hashes,[]);
 await f.library.hashModel(initial.id);const current=await waitHash(f.library,source,initial.id);assert.equal(current.fileRevision,changed.fileRevision);assert.equal(current.hash,sha(await fs.readFile(file)));
});

test('failed and paused scans also publish completion after releasing their lease',async t=>{
 const f=await fixture(t),source=await f.library.addSource(f.folder),events=[];
 f.library.subscribe(event=>{if(event.type==='scan-finished')events.push({busy:f.library.isSourceBusy(source.id),status:f.library.listSources()[0].status});});
 const moved=path.join(f.root,'temporarily-unavailable');await fs.rename(f.folder,moved);assert.equal((await scan(f.library,source)).status,'error');await fs.rename(moved,f.folder);
 await f.library.scanSource(source.id);assert.equal((await f.library.pauseScan(source.id)).status,'paused');
 assert.deepEqual(events,[{busy:false,status:'error'},{busy:false,status:'paused'}]);
 await f.library.resumeScan(source.id);await until(()=>events.length,value=>value===3);assert.deepEqual(events.at(-1),{busy:false,status:'ready'});
});

test('aborting a streaming hash releases its lease and restores the indexed state before a successful retry',async t=>{
 const f=await fixture(t),{file,bytes,source,id}=await largeModel(f),before=f.library.getModel(id),stat=await fs.stat(file,{bigint:true}),controller=new AbortController(),progress=[];
 await f.library.hashModel(id,{signal:controller.signal,onProgress:value=>{progress.push(value);if(value.completed>0)controller.abort();}});
 const stopped=await waitHash(f.library,source,id);assert.equal(controller.signal.aborted,true);assert.deepEqual(cache(stopped),cache(before));assert.equal(f.library.listSources()[0].status,'ready');
 assert.equal(progress[0].completed,0);assert.ok(progress.some(item=>item.completed>0&&item.completed<bytes.length));assert.ok(progress.every(item=>item.total===bytes.length));
 const current=await fs.stat(file,{bigint:true});assert.equal(current.size,stat.size);assert.equal(current.mtimeNs,stat.mtimeNs);assert.equal(current.ctimeNs,stat.ctimeNs);assert.equal(sha(await fs.readFile(file)),sha(bytes));
 const release=f.library.acquireSourceLease([source.id],'after-abort');release();const resumed=[];await f.library.hashModel(id,{onProgress:value=>resumed.push(value)});
 const done=await waitHash(f.library,source,id);assert.equal(done.hashStatus,'ready',done.hashError);assert.equal(done.hash,sha(bytes));assert.equal(done.fileRevision,before.fileRevision);assert.equal(done.hashProfileVersion,HASH_PROFILE_VERSION);
 assert.deepEqual(resumed.at(-1),{completed:bytes.length,total:bytes.length});assert.ok(resumed.every((item,index)=>!index||item.completed>=resumed[index-1].completed));
 const aborted=new AbortController();aborted.abort();await assert.rejects(f.library.hashModel(id,{signal:aborted.signal}),error=>error.name==='AbortError');assert.deepEqual(cache(f.library.getModel(id)),cache(done));assert.equal(f.library.isSourceBusy(source.id),false);
});

test('aborted hash-profile upgrades preserve the previous verified hash cache and can resume',async t=>{
 const f=await fixture(t),{file,bytes,source,id}=await largeModel(f);await f.library.hashModel(id);const verified=await waitHash(f.library,source,id);assert.equal(verified.hash,sha(bytes));
 await f.library.close();const db=new DatabaseSync(path.join(f.dataDir,'library.sqlite3'));
 try{db.prepare('UPDATE models SET hash_profile_version=? WHERE id=?').run(HASH_PROFILE_VERSION-1,id);}finally{db.close();}
 f.library=await createLibrary({dataDir:f.dataDir});const legacy=f.library.getModel(id),controller=new AbortController();let streamed=false;
 await f.library.hashModel(id,{signal:controller.signal,onProgress:value=>{if(value.completed>0&&value.completed<value.total){streamed=true;controller.abort();}}});
 const stopped=await waitHash(f.library,source,id);assert.ok(streamed,'The test must interrupt a real stream rather than the ready-cache shortcut');assert.deepEqual(cache(stopped),cache(legacy));assert.equal(stopped.availability,'available');assert.equal(sha(await fs.readFile(file)),sha(bytes));
 await f.library.hashModel(id);const upgraded=await waitHash(f.library,source,id);assert.equal(upgraded.hash,verified.hash);assert.deepEqual(upgraded.hashes,verified.hashes);assert.equal(upgraded.hashProfileVersion,HASH_PROFILE_VERSION);assert.equal(upgraded.fileRevision,legacy.fileRevision);
});

test('cancelling a hash does not restore a stale available state if the file changed during hashing',async t=>{
 const f=await fixture(t),{file,bytes,source,id}=await largeModel(f),controller=new AbortController();let changed=false;
 await f.library.hashModel(id,{signal:controller.signal,onProgress:value=>{if(value.completed>0&&!changed){changed=true;appendFileSync(file,'external change');controller.abort();}}});
 const stopped=await waitHash(f.library,source,id);assert.ok(changed);assert.equal(stopped.availability,'unverified');assert.equal(stopped.hashStatus,'error');assert.equal(stopped.hash,'');assert.deepEqual(stopped.hashes,[]);
 assert.deepEqual(await fs.readFile(file),Buffer.concat([bytes,Buffer.from('external change')]),'Cancellation must not rewrite externally changed original bytes');
 await assert.rejects(f.library.hashModel(id),status(409));assert.equal((await scan(f.library,source)).status,'ready');await f.library.hashModel(id);const done=await waitHash(f.library,source,id);assert.equal(done.hash,sha(await fs.readFile(file)));
});
