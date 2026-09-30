import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {createApp} from '../server.mjs';
import {createLibrary} from '../backend/library.mjs';
import {createModelActionsService} from '../backend/model-actions.mjs';

test('HTTP source removal preserves quarantined files and becomes available after reviewed restore',async t=>{
  const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-http-recovery-'));
  const folder=path.join(fixture,'checkpoints'),original=path.join(folder,'Recoverable.ckpt'),content=Buffer.from('isolated model fixture');
  await fs.mkdir(folder);await fs.writeFile(original,content);
  const app=await createApp({dataDir:path.join(fixture,'data')});
  t.after(async()=>{
    await app.close();
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(fixture));
    assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(fixture).startsWith('awiw-http-recovery-'));
    await fs.rm(fixture,{recursive:true,force:true});
  });
  await new Promise((resolve,reject)=>{app.server.once('error',reject);app.server.listen(0,'127.0.0.1',resolve);});
  const base='http://127.0.0.1:'+app.server.address().port;
  async function request(route,{method='GET',body}={}){
    const response=await fetch(base+route,{method,headers:body===undefined?{}:{'Content-Type':'application/json','X-AWIW-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
    return {status:response.status,data:await response.json()};
  }
  const added=await request('/api/model-sources',{method:'POST',body:{path:folder}});assert.equal(added.status,201);
  const sourceId=added.data.id;assert.equal((await request('/api/model-sources/'+sourceId+'/scan',{method:'POST',body:{}})).status,202);
  const deadline=Date.now()+5000;
  while(Date.now()<deadline){
    const {data}=await request('/api/model-sources');
    if(data.items.find(item=>item.id===sourceId)?.status==='ready')break;
    await delay(20);
  }
  const indexed=await request('/api/models');assert.equal(indexed.data.total,1);const model=indexed.data.items[0];assert.equal(model.availability,'available');
  const review=await request('/api/model-actions/review',{method:'POST',body:{action:'quarantine',modelId:model.id}});assert.equal(review.status,200);
  const apply=await request('/api/model-actions/apply',{method:'POST',body:{reviewId:review.data.review.id,nonce:review.data.review.nonce}});assert.equal(apply.status,200);
  const quarantined=review.data.review.files.find(file=>file.role==='model').to;
  assert.deepEqual(await fs.readFile(quarantined),content);await assert.rejects(fs.stat(original),{code:'ENOENT'});

  const blocked=await request('/api/model-sources/'+sourceId,{method:'DELETE',body:{}});
  assert.equal(blocked.status,409);assert.match(blocked.data.error.message,/quarantine|recover|restore/i);
  assert.ok((await request('/api/model-sources')).data.items.some(item=>item.id===sourceId));
  assert.deepEqual(await fs.readFile(quarantined),content);assert.equal((await request('/api/models/'+model.id)).data.id,model.id);

  const restore=await request('/api/model-actions/restore/review',{method:'POST',body:{operationId:review.data.review.id}});assert.equal(restore.status,200);
  const restored=await request('/api/model-actions/apply',{method:'POST',body:{reviewId:restore.data.review.id,nonce:restore.data.review.nonce}});assert.equal(restored.status,200);
  assert.deepEqual(await fs.readFile(original),content);
  const removed=await request('/api/model-sources/'+sourceId,{method:'DELETE',body:{}});assert.equal(removed.status,200);assert.equal(removed.data.removed,true);
  assert.deepEqual(await fs.readFile(original),content);assert.equal((await request('/api/model-sources')).data.items.length,0);
});

for(const location of ['destination','both','original','copy-intact'])test(`interrupted ${location} recovery preserves verified content and rejects unsampled edits`,async t=>{
  const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-crash-review-')),folder=path.join(fixture,'checkpoints'),dataDir=path.join(fixture,'data'),original=path.join(folder,'Original.ckpt');
  await fs.mkdir(folder);await fs.writeFile(original,Buffer.alloc(1024*1024,65));
  let library=await createLibrary({dataDir}),service;
  t.after(async()=>{
    await service?.close();await library?.close();
    const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(fixture));
    assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(fixture).startsWith('awiw-crash-review-'));
    await fs.rm(fixture,{recursive:true,force:true});
  });
  const source=await library.addSource(folder);
  async function finish(){const end=Date.now()+5000;while(library.isSourceBusy(source.id)&&Date.now()<end)await delay(10);assert.equal(library.isSourceBusy(source.id),false);}
  await library.scanSource(source.id);await finish();const model=library.listModels().items[0];
  await library.hashModel(model.id);await finish();const beforeHash=library.getModel(model.id).hash;assert.match(beforeHash,/^[a-f0-9]{64}$/i);
  service=await createModelActionsService({dataDir,library});
  const call=async(route,body)=>(await service.handle({method:'POST',path:'/api/model-actions/'+route,body})).data;
  const {review}=await call('review',{action:'rename',modelId:model.id,newName:'Interrupted'});
  const journal=new DatabaseSync(path.join(dataDir,'model-actions.sqlite3'));
  const operation=JSON.parse(journal.prepare('SELECT payload FROM model_operations WHERE id=?').get(review.id).payload),file=operation.files.find(f=>f.role==='model');
  if(location!=='original'){
    if(location==='copy-intact')await fs.copyFile(file.from,file.to);else await fs.link(file.from,file.to);
    const prepared=await fs.lstat(file.to,{bigint:true}),sourceStat=await fs.lstat(file.from,{bigint:true});
    const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
    Object.assign(file,{createdIdentity:[prepared.dev,prepared.ino].map(String).join(':'),transfer:location==='copy-intact'?'copy':'link',phase:'prepared',preparedSource:signature(sourceStat),preparedDestination:signature(prepared),...(location==='copy-intact'?{digest:beforeHash.toLowerCase()}:{})});
  }
  operation.status='applying';journal.prepare("UPDATE model_operations SET status='applying',payload=? WHERE id=?").run(JSON.stringify(operation),review.id);journal.close();
  // Crash boundary: unlink succeeded but finalSignature has not reached the journal.
  if(location==='destination'||location==='copy-intact')await fs.unlink(file.from);
  await service.close();await library.close();service=null;library=null;
  const retained=location==='original'?file.from:file.to;
  if(location!=='copy-intact'){const edit=await fs.open(retained,'r+');try{await edit.write(Buffer.from('CHANGED'),0,7,256*1024);}finally{await edit.close();}}
  const changedBytes=await fs.readFile(retained),actualHash=createHash('sha256').update(changedBytes).digest('hex');
  if(location!=='copy-intact')assert.notEqual(actualHash,beforeHash.toLowerCase());
  library=await createLibrary({dataDir});service=await createModelActionsService({dataDir,library});
  let restore;
  try{restore=await call('restore/review',{operationId:review.id});}
  catch(error){if(location==='copy-intact')throw error;assert.equal(error.statusCode,409);assert.deepEqual(await fs.readFile(retained),changedBytes);assert.equal(library.getModel(model.id).availability,'unverified');assert.equal(library.getModel(model.id).hash,'');return;}
  await call('apply',{reviewId:restore.review.id,nonce:restore.review.nonce});
  const restored=library.getModel(model.id);
  assert.deepEqual(await fs.readFile(original),changedBytes);
  assert.ok(!restored.hash||restored.hash.toLowerCase()===actualHash,'Recovery may preserve files, but it must reject changed content or invalidate/recompute its previous verified hash.');
});

test('rollback preserves an externally changed destination and invalidates its previous verified library hash',async t=>{
  const fixture=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-rollback-review-')),folder=path.join(fixture,'checkpoints'),dataDir=path.join(fixture,'data');
  await fs.mkdir(folder);const original=path.join(folder,'Original.ckpt'),destination=path.join(folder,'Changed.ckpt');
  await fs.writeFile(original,Buffer.alloc(1024*1024,65));await fs.writeFile(path.join(folder,'Original.preview.jpg'),'preview fixture');
  const library=await createLibrary({dataDir});let service,injected=false;
  t.after(async()=>{await service?.close();await library.close();const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(fixture));assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(fixture).startsWith('awiw-rollback-review-'));await fs.rm(fixture,{recursive:true,force:true});});
  const source=await library.addSource(folder);
  async function finish(){const end=Date.now()+5000;while(library.isSourceBusy(source.id)&&Date.now()<end)await delay(10);assert.equal(library.isSourceBusy(source.id),false);}
  await library.scanSource(source.id);await finish();const model=library.listModels().items[0];await library.hashModel(model.id);await finish();assert.match(library.getModel(model.id).hash,/^[a-f0-9]{64}$/i);
  const io={...fs,unlink:async file=>{
    if(!injected&&file===path.join(folder,'Original.preview.jpg')){
      injected=true;const edit=await fs.open(destination,'r+');try{await edit.write(Buffer.from('CHANGED'),0,7,256*1024);}finally{await edit.close();}
      throw Object.assign(new Error('Injected failure after an external destination change'),{code:'EPERM'});
    }
    return fs.unlink(file);
  }};
  service=await createModelActionsService({dataDir,library,io});
  const call=async(method,route,body)=>(await service.handle({method,path:'/api/model-actions/'+route,body})).data;
  const {review}=await call('POST','review',{action:'rename',modelId:model.id,newName:'Changed'});
  await assert.rejects(call('POST','apply',{reviewId:review.id,nonce:review.nonce}),error=>error.statusCode===409);
  assert.equal((await fs.readFile(destination)).subarray(256*1024,256*1024+7).toString(),'CHANGED');
  const invalidated=library.getModel(model.id);assert.equal(invalidated.availability,'unverified');assert.equal(invalidated.hash,'');assert.deepEqual(invalidated.hashes,[]);assert.equal(invalidated.hashStatus,'error');
  assert.equal((await call('GET','operations')).items.find(item=>item.id===review.id).status,'recovery_required');
});
