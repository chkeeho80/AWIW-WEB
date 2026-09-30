import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { createModelActionsService } from '../backend/model-actions.mjs';
const code = expected => error => error.statusCode === expected;
async function until(read,accept) {const end=Date.now()+10000;while(Date.now()<end){const value=await read();if(accept(value))return value;await delay(20);}assert.fail('Background operation timed out.');}
async function writeModel(file) {const header=Buffer.from(JSON.stringify({__metadata__:{'modelspec.architecture':'stable-diffusion-xl-v1-base'},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}}));const size=Buffer.alloc(8);size.writeBigUInt64LE(BigInt(header.length));const bytes=Buffer.concat([size,header,Buffer.from([4,2])]);await fs.writeFile(file,bytes);return bytes;}
async function fixture(t,{io,wrapLibrary}={}) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-model-actions-')),folder=path.join(root,'checkpoints'),target=path.join(root,'loras'),dataDir=path.join(root,'data');await fs.mkdir(folder);await fs.mkdir(target);await fs.mkdir(path.join(target,'XL'));
  const original=path.join(folder,'Original.safetensors'),bytes=await writeModel(original);await fs.writeFile(path.join(folder,'Original.preview.jpg'),'preview');await fs.writeFile(path.join(folder,'Original.civitai.info'),JSON.stringify({name:'Original'}));await fs.writeFile(path.join(folder,'Original.metadata.json'),JSON.stringify({baseModel:'SDXL'}));await fs.writeFile(path.join(folder,'Original.safetensors.metadata.json'),'{}');await fs.writeFile(path.join(folder,'notes.txt'),'unrelated');
  let library=await createLibrary({dataDir});const source=await library.addSource(folder),destination=await library.addSource(target);await library.scanSource(source.id);await until(()=>library.listSources().find(s=>s.id===source.id),s=>s.status!=='scanning');await library.scanSource(destination.id);await until(()=>library.listSources().find(s=>s.id===destination.id),s=>s.status!=='scanning');
  const model=library.listModels().items[0];await library.hashModel(model.id);await until(()=>library.getModel(model.id),m=>m.hashStatus!=='hashing');const hash=library.getModel(model.id).hash;
  let service=await createModelActionsService({dataDir,library:wrapLibrary?wrapLibrary(library):library,io});
  t.after(async()=>{await service.close();await library.close();const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-model-actions-'));await fs.rm(root,{recursive:true,force:true});});
  return {root,folder,target,dataDir,original,bytes,source,destination,model,hash,get library(){return library;},call:async(method,route,body)=>(await service.handle({method,path:'/api/model-actions/'+route,body})).data,restart:async(whileStopped=async()=>{},reconcile=false)=>{await service.close();await library.close();await whileStopped();library=await createLibrary({dataDir});service=await createModelActionsService({dataDir,library,io});if(reconcile)library.reconcileSources({delay:5});}};
}
async function apply(f,review){return f.call('POST','apply',{reviewId:review.id,nonce:review.nonce});}

test('reviewed rename carries known companions, preserves original ID/hash and can undo',async t=>{
  const f=await fixture(t),result=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Renamed'});
  assert.equal(result.review.files.length,5);assert.equal(await fs.readFile(f.original).then(b=>b.equals(f.bytes)),true);
  const outcome=await apply(f,result.review);assert.equal(outcome.operation.status,'committed');assert.equal(f.library.getModel(f.model.id).file,'Renamed.safetensors');assert.equal(f.library.getModel(f.model.id).hash,f.hash);
  await assert.rejects(fs.stat(f.original));assert.equal(await fs.readFile(path.join(f.folder,'notes.txt'),'utf8'),'unrelated');assert.equal(await fs.readFile(path.join(f.folder,'Renamed.preview.jpg'),'utf8'),'preview');assert.equal(await fs.readFile(path.join(f.folder,'Renamed.safetensors.metadata.json'),'utf8'),'{}');
  assert.equal((await apply(f,result.review)).operation.id,outcome.operation.id);
  const restore=await f.call('POST','restore/review',{operationId:outcome.operation.id});await apply(f,restore.review);assert.deepEqual(await fs.readFile(f.original),f.bytes);assert.equal(f.library.getModel(f.model.id).hash,f.hash);
});
test('move to another registered source preserves IDs/hash and applies target folder family',async t=>{
  const f=await fixture(t),{review}=await f.call('POST','review',{action:'move',modelId:f.model.id,targetSourceId:f.destination.id,targetFolder:'XL'});await apply(f,review);
  const moved=f.library.getModel(f.model.id);assert.equal(moved.sourceId,f.destination.id);assert.equal(moved.family,'XL');assert.equal(moved.hash,f.hash);assert.equal(moved.path,path.join(f.target,'XL','Original.safetensors'));assert.equal(moved.hasPreview,true);
});
test('quarantine remains recoverable across scan and restart without losing identity or hashes',async t=>{
  const f=await fixture(t),{review}=await f.call('POST','review',{action:'quarantine',modelId:f.model.id});await apply(f,review);assert.equal(f.library.getModel(f.model.id).availability,'missing');await assert.rejects(fs.stat(f.original));
  const quarantinePath=review.files.find(file=>file.role==='model').to;assert.deepEqual(await fs.readFile(quarantinePath),f.bytes);
  await f.library.scanSource(f.source.id);await until(()=>f.library.listSources().find(s=>s.id===f.source.id),s=>s.status!=='scanning');assert.equal(f.library.getModel(f.model.id).hash,'');
  await f.restart();const restore=await f.call('POST','restore/review',{operationId:review.id});await apply(f,restore.review);assert.deepEqual(await fs.readFile(f.original),f.bytes);assert.equal(f.library.getModel(f.model.id).hash,f.hash);assert.equal(f.library.getModel(f.model.id).availability,'available');assert.equal((await f.call('GET','operations')).items.find(op=>op.id===review.id).status,'restored');
});
test('nonce, stale file, new companion, outside-root and occupied-target checks reject without overwrite',async t=>{
  const f=await fixture(t),first=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'First'});
  await assert.rejects(f.call('POST','apply',{reviewId:first.review.id,nonce:'not-the-token'}),code(403));assert.deepEqual(await fs.readFile(f.original),f.bytes);
  await fs.writeFile(path.join(f.folder,'Original.png'),'new preview');await assert.rejects(apply(f,first.review),code(409));await fs.unlink(path.join(f.folder,'Original.png'));
  const second=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Second'});await fs.appendFile(f.original,'changed');await assert.rejects(apply(f,second.review),code(409));
  await assert.rejects(f.call('POST','review',{action:'move',modelId:f.model.id,targetSourceId:f.destination.id,targetFolder:'../outside'}),code(409));
  await f.library.scanSource(f.source.id);await until(()=>f.library.listSources().find(s=>s.id===f.source.id),s=>s.status!=='scanning');
  await assert.rejects(f.call('POST','review',{action:'move',modelId:f.model.id,targetSourceId:f.destination.id,targetFolder:'../outside'}),code(400));
  await fs.writeFile(path.join(f.folder,'Occupied.safetensors'),'keep');await assert.rejects(f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Occupied'}),code(409));assert.equal(await fs.readFile(path.join(f.folder,'Occupied.safetensors'),'utf8'),'keep');
});
test('shared stem companions are preserved and junction destinations are rejected',async t=>{
  const f=await fixture(t);await fs.writeFile(path.join(f.folder,'Original.ckpt'),'another');await f.library.scanSource(f.source.id);await until(()=>f.library.listSources().find(s=>s.id===f.source.id),s=>s.status!=='scanning');
  const rename=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Unique'});assert.equal(rename.review.preservedShared.length,3);assert.equal(rename.review.files.length,2);await apply(f,rename.review);assert.equal(await fs.readFile(path.join(f.folder,'Original.preview.jpg'),'utf8'),'preview');
  const outside=path.join(f.root,'outside');await fs.mkdir(outside);const linked=path.join(f.target,'linked');
  try {await fs.symlink(outside,linked,process.platform==='win32'?'junction':'dir');} catch(error){if(error.code==='EPERM'){t.diagnostic('Symlink privileges unavailable; junction assertion skipped.');return;}throw error;}
  await assert.rejects(f.call('POST','review',{action:'move',modelId:f.model.id,targetSourceId:f.destination.id,targetFolder:'linked'}),code(409));assert.deepEqual(await fs.readdir(outside),[]);
});
test('cross-volume copy path verifies bytes and preserves cached model hashes',async t=>{
  let copies=0;const io={...fs,link:async()=>{copies++;throw Object.assign(new Error('Different volume'),{code:'EXDEV'});}};
  const f=await fixture(t,{io}),{review}=await f.call('POST','review',{action:'move',modelId:f.model.id,targetSourceId:f.destination.id,targetFolder:'XL'});await apply(f,review);assert.ok(copies>=5);assert.deepEqual(await fs.readFile(path.join(f.target,'XL','Original.safetensors')),f.bytes);assert.equal(f.library.getModel(f.model.id).hash,f.hash);
});
test('mid-transfer unlink failure rolls back earlier moves and removes only owned staging copies',async t=>{
  let injected=false;
  const io={...fs,unlink:async file=>{if(!injected&&file.endsWith('Original.preview.jpg')){injected=true;throw Object.assign(new Error('Injected sharing violation'),{code:'EPERM'});}return fs.unlink(file);}};
  const f=await fixture(t,{io}),{review}=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Midway'});
  await assert.rejects(apply(f,review),code(409));assert.deepEqual(await fs.readFile(f.original),f.bytes);assert.equal(await fs.readFile(path.join(f.folder,'Original.preview.jpg'),'utf8'),'preview');assert.equal((await fs.readdir(f.folder)).some(name=>name.startsWith('Midway')),false);assert.equal((await f.call('GET','operations')).items[0].status,'rolled_back');assert.equal(f.library.getModel(f.model.id).hash,f.hash);
});
test('late index failure rolls every file back and keeps the original model reusable',async t=>{
  const f=await fixture(t,{wrapLibrary:library=>({...library,commitFileAction:async input=>{if(input.action==='rename')throw new Error('Injected index failure');return library.commitFileAction(input);}})});
  const {review}=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Failure'});await assert.rejects(apply(f,review),code(409));assert.deepEqual(await fs.readFile(f.original),f.bytes);await assert.rejects(fs.stat(path.join(f.folder,'Failure.safetensors')));assert.equal(await fs.readFile(path.join(f.folder,'Original.preview.jpg'),'utf8'),'preview');assert.equal(f.library.getModel(f.model.id).hash,f.hash);assert.equal((await f.call('GET','operations')).items[0].status,'rolled_back');
  await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'TryAgain'});
});
test('expired review and occupied restore are refused, and interrupted receipt recovers after restart',async t=>{
  const f=await fixture(t),{review}=await f.call('POST','review',{action:'quarantine',modelId:f.model.id});
  const db=new DatabaseSync(path.join(f.dataDir,'model-actions.sqlite3')),op=JSON.parse(db.prepare('SELECT payload FROM model_operations WHERE id=?').get(review.id).payload);op.expiresAt='2000-01-01T00:00:00.000Z';db.prepare('UPDATE model_operations SET payload=? WHERE id=?').run(JSON.stringify(op),review.id);db.close();await assert.rejects(apply(f,review),code(409));
  const next=await f.call('POST','review',{action:'quarantine',modelId:f.model.id});await apply(f,next.review);await fs.writeFile(f.original,'new user file');await assert.rejects(f.call('POST','restore/review',{operationId:next.review.id}),code(409));assert.equal(await fs.readFile(f.original,'utf8'),'new user file');await fs.unlink(f.original);
  const journal=new DatabaseSync(path.join(f.dataDir,'model-actions.sqlite3')),entry=JSON.parse(journal.prepare('SELECT payload FROM model_operations WHERE id=?').get(next.review.id).payload);entry.status='applying';journal.prepare("UPDATE model_operations SET status='applying',payload=? WHERE id=?").run(JSON.stringify(entry),next.review.id);journal.close();await f.restart();assert.equal((await f.call('GET','operations')).items.find(item=>item.id===next.review.id).status,'committed');
});
test('registered sources watch by default, debounce changes, wait for busy leases and preserve explicit opt-out across restart',async t=>{
  const f=await fixture(t);assert.ok((await f.call('GET','watch')).items.every(item=>item.enabled&&item.watching));assert.ok(f.library.listSources().every(item=>item.watchEnabled&&item.watching&&item.watchStatus==='watching'));
  await f.call('PUT','watch',{sourceId:f.source.id,enabled:true,debounceMs:250});const release=f.library.acquireSourceLease([f.source.id]);
  await fs.writeFile(path.join(f.folder,'Second.ckpt'),'new model');await until(()=>f.call('GET','watch'),state=>state.items.find(item=>item.sourceId===f.source.id).pending);assert.equal(f.library.listModels().total,1);release();
  await until(()=>f.library.listModels(),state=>state.total===2);await until(()=>f.library.listSources().find(s=>s.id===f.source.id),s=>s.status!=='scanning');
  assert.equal(f.library.getModel(f.model.id).hash,f.hash,'Adding another file must preserve the existing hash cache.');
  await f.restart();assert.equal((await f.call('GET','watch')).items.find(item=>item.sourceId===f.source.id).enabled,true);await f.call('PUT','watch',{sourceId:f.source.id,enabled:false});assert.equal((await f.call('GET','watch')).items.find(item=>item.sourceId===f.source.id).status,'off');
  await f.restart();assert.equal(f.library.listSources().find(item=>item.id===f.source.id).watchEnabled,false);await fs.writeFile(path.join(f.folder,'Unwatched.ckpt'),'leave pending');await delay(350);assert.equal(f.library.listModels({status:'available'}).total,2);
  await f.call('PUT','watch',{sourceId:f.source.id,enabled:true,debounceMs:250});await until(()=>f.library.listModels({status:'available'}),state=>state.total===3);
});

test('new registration immediately enables watching and indexes nested additions and deletions without rehashing unchanged models',async t=>{
  const f=await fixture(t),folder=path.join(f.root,'My arbitrary assets');await fs.mkdir(folder);
  const source=await f.library.addSource(folder);assert.equal(source.watchEnabled,true);
  await until(()=>f.library.listSources().find(item=>item.id===source.id),item=>item.watching);
  await f.call('PUT','watch',{sourceId:source.id,enabled:true,debounceMs:250});
  const nested=path.join(folder,'nested');await fs.mkdir(nested);const file=path.join(nested,'Added.ckpt');await fs.writeFile(file,'new model');
  const indexed=await until(()=>f.library.listModels({sourceId:source.id,status:'available'}),state=>state.total===1);
  await until(()=>f.library.listSources().find(item=>item.id===source.id),item=>item.status==='ready');
  assert.equal(f.library.listSources().find(item=>item.id===source.id).progress.scope,'changes');
  await fs.unlink(file);await until(()=>f.library.getModel(indexed.items[0].id),item=>item.availability==='missing');
  assert.equal(f.library.listModels({sourceId:source.id,status:'available'}).total,0);
  assert.equal(f.library.getModel(f.model.id).hash,f.hash);assert.equal(f.library.getModel(f.model.id).hashStatus,'ready');
});

test('startup reconciliation reuses cached model data and detects offline deletion with default watches active',async t=>{
  const f=await fixture(t),other=path.join(f.folder,'While offline.ckpt');
  await f.restart(async()=>{await fs.unlink(f.original);await fs.writeFile(other,'added while stopped');},true);
  assert.equal(f.library.getModel(f.model.id).availability,'available','Cached rows are immediately available before the background check.');
  assert.equal(f.library.listSources().find(item=>item.id===f.source.id).watching,true);
  await until(()=>f.library.getModel(f.model.id),item=>item.availability==='missing');
  await until(()=>f.library.listModels({sourceId:f.source.id,status:'available'}),result=>result.items.some(item=>item.file==='While offline.ckpt'));
});

test('missing settings migrate to automatic watches while an explicitly disabled source stays disabled',async t=>{
  const f=await fixture(t);await f.restart(async()=>{
    const db=new DatabaseSync(path.join(f.dataDir,'model-actions.sqlite3'));
    db.prepare('DELETE FROM model_watches WHERE source_id=?').run(f.source.id);
    db.prepare('UPDATE model_watches SET enabled=0 WHERE source_id=?').run(f.destination.id);db.close();
  });
  const rows=(await f.call('GET','watch')).items;
  assert.equal(rows.find(item=>item.sourceId===f.source.id).watching,true);
  assert.equal(rows.find(item=>item.sourceId===f.destination.id).enabled,false);
  assert.equal(rows.find(item=>item.sourceId===f.destination.id).watching,false);
});

test('a disappeared registered folder exposes a watch error instead of claiming to be active',async t=>{
  const f=await fixture(t),detached=path.join(f.root,'detached');
  await f.restart(async()=>fs.rename(f.target,detached));
  const source=f.library.listSources().find(item=>item.id===f.destination.id);
  assert.equal(source.watchEnabled,true);assert.equal(source.watching,false);assert.equal(source.watchStatus,'error');assert.match(source.watchError,/ENOENT/);
});

test('notifications arriving during an asynchronous scan launch are not dropped',async t=>{
  let releaseLaunch,entered=false;const launchGate=new Promise(resolve=>{releaseLaunch=resolve;});
  const f=await fixture(t,{wrapLibrary:library=>({...library,async scanSource(id,options){if(!entered&&options?.paths){entered=true;await launchGate;}return library.scanSource(id,options);}})});
  t.after(()=>releaseLaunch());await f.call('PUT','watch',{sourceId:f.source.id,enabled:true,debounceMs:250});
  await fs.writeFile(path.join(f.folder,'First event.ckpt'),'first');await until(()=>entered,Boolean);
  await fs.writeFile(path.join(f.folder,'Second event.ckpt'),'second');
  await until(()=>f.call('GET','watch'),state=>state.items.find(item=>item.sourceId===f.source.id).pending);releaseLaunch();
  await until(()=>f.library.listModels({sourceId:f.source.id,status:'available'}),state=>state.total===3);
});
test('restart recovery reviews and removes only duplicate hardlinks left by an interrupted staging phase',async t=>{
  const f=await fixture(t),{review}=await f.call('POST','review',{action:'rename',modelId:f.model.id,newName:'Interrupted'});
  const journal=new DatabaseSync(path.join(f.dataDir,'model-actions.sqlite3')),entry=JSON.parse(journal.prepare('SELECT payload FROM model_operations WHERE id=?').get(review.id).payload);
  for(const file of entry.files){await fs.link(file.from,file.to);const info=await fs.lstat(file.to,{bigint:true});file.createdIdentity=[info.dev,info.ino].map(String).join(':');file.transfer='link';file.phase='prepared';}
  entry.status='applying';journal.prepare("UPDATE model_operations SET status='applying',payload=? WHERE id=?").run(JSON.stringify(entry),review.id);journal.close();
  await f.restart();assert.equal((await f.call('GET','operations')).items.find(item=>item.id===review.id).status,'interrupted');
  const restore=await f.call('POST','restore/review',{operationId:review.id});assert.ok(restore.review.files.every(file=>file.mode==='removeDuplicate'));await apply(f,restore.review);assert.deepEqual(await fs.readFile(f.original),f.bytes);assert.equal((await fs.readdir(f.folder)).some(name=>name.startsWith('Interrupted')),false);assert.equal(f.library.getModel(f.model.id).hash,f.hash);
});
