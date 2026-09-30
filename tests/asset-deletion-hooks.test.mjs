import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import { createLibrary } from '../backend/library.mjs';
import { createGalleryService } from '../backend/gallery.mjs';

const status = code => cause => cause.statusCode === code;
const statSignature = s => [s.dev,s.ino,s.size,s.mtimeNs,s.ctimeNs].map(String).join(':');
const chunk = (key,text) => { const data=Buffer.from(key+'\0'+text),head=Buffer.alloc(8);head.writeUInt32BE(data.length);head.write('tEXt',4);return Buffer.concat([head,data,Buffer.alloc(4)]); };
const png = () => Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]),chunk('parameters','retained landscape\nSteps: 20, Seed: 13, Model: Meadow, Model hash: abcdef1234'),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);
async function scanModels(service,id) {
  await service.scanSource(id);
  for(let i=0;i<1000;i++){ const s=service.listSources().find(s=>s.id===id);if(s.status!=='scanning'){assert.equal(s.status,'ready');return;}await delay(5); }
  assert.fail('Model scan did not finish.');
}
async function fixture(t,kind) {
  const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-delete-hooks-')),folder=path.join(root,'source'),dataDir=path.join(root,'data');
  await fs.mkdir(folder);const extension=kind==='model'?'.ckpt':'.png',original=path.join(folder,'Meadow'+extension),companion=path.join(folder,'Meadow.metadata.json');
  await fs.writeFile(original,kind==='model'?'model fixture':png());await fs.writeFile(path.join(folder,'Kept'+extension),kind==='model'?'unrelated model':png());await fs.writeFile(companion,'{"description":"companion retained"}');
  const make=()=>kind==='model'?createLibrary({dataDir}):createGalleryService({dataDir,preparationDelayMs:60000});let service=await make();
  t.after(async()=>{await service.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-delete-hooks-'));await fs.rm(root,{recursive:true,force:true});});
  const source=await service.addSource(folder);if(kind==='model')await scanModels(service,source.id);else await service.waitForScans();
  const item=(kind==='model'?service.listModels({q:'Meadow'}):service.listImages({q:'Meadow'})).items[0];
  return{root,folder,dataDir,original,companion,source,item,get service(){return service;},async reopen(){await service.close();service=await make();return service;}};
}
function readDatabase(f,fn){const db=new DatabaseSync(path.join(f.dataDir,f.item.id.startsWith('model_')?'library.sqlite3':'gallery.sqlite3'));try{return fn(db);}finally{db.close();}}
async function cachedThumb(f,id=f.item.id){
  const snapshot=f.service.getDeletionAsset(id),name=createHash('sha256').update(`awiw-thumb-v1:384:webp:${id}:${snapshot.signature}`).digest('hex')+'.webp',full=path.join(f.dataDir,'gallery-thumbnails',name);
  await fs.writeFile(full,'cached thumbnail fixture');readDatabase(f,db=>db.prepare('UPDATE images SET thumbnail_signature=signature WHERE id=?').run(id));return full;
}

for(const kind of ['model','image'])test(`${kind} deletion requires an exclusive lease, proves absence and binds durable receipts to the choice`,async t=>{
  const f=await fixture(t,kind),svc=f.service,id=f.item.id,operationId='delete-one';
  const snapshot=svc.getDeletionAsset(id);assert.equal(snapshot.kind,kind);assert.equal(snapshot.path,f.original);assert.equal(snapshot.root,f.folder);assert.equal(snapshot.signature,statSignature(await fs.lstat(f.original,{bigint:true})));
  await assert.rejects(svc.commitDeletion({id,deleteMetadata:false,operationId}),status(409));
  const release=await svc.acquireDeletionLease(id);
  try{
    await assert.rejects(svc.acquireDeletionLease(id),status(409));await assert.rejects(svc.scanSource(f.source.id),status(409));
    await assert.rejects(svc.commitDeletion({id,deleteMetadata:false,operationId}),/still exists/);
    assert.ok(await fs.readFile(f.original));
    await assert.rejects(svc.commitDeletion({id,deleteMetadata:'false',operationId}),status(400));
    await fs.unlink(f.original);
    assert.deepEqual(await svc.commitDeletion({id,deleteMetadata:false,operationId}),{kind,id,recordRemoved:false,availability:'missing'});
  }finally{release();release();}
  const receipt=svc.getDeletionReceipt(operationId);assert.deepEqual(await svc.commitDeletion({id,deleteMetadata:false,operationId}),receipt);
  await assert.rejects(svc.commitDeletion({id,deleteMetadata:true,operationId}),/identity was reused/);
  await assert.rejects(svc.commitDeletion({id:'different',deleteMetadata:false,operationId}),/identity was reused/);
  assert.equal(await fs.readFile(f.companion,'utf8'),'{"description":"companion retained"}');
  assert.deepEqual((await f.reopen()).getDeletionReceipt(operationId),receipt);
});

test('model retain keeps full hashes and embedded metadata through future missing scans',async t=>{
  const f=await fixture(t,'model'),svc=f.service,id=f.item.id;
  await svc.hashModel(id);await svc.waitForHash(id);const before=svc.getModel(id);assert.ok(before.hash);
  const raw=readDatabase(f,db=>db.prepare('SELECT metadata,hashes,hash_profile_version FROM models WHERE id=?').get(id));
  const release=await svc.acquireDeletionLease(id);try{await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:false,operationId:'retain-model'});}finally{release();}
  await scanModels(svc,f.source.id);
  assert.equal(svc.getModel(id).availability,'missing');assert.equal(svc.getModel(id).hash,before.hash);
  assert.deepEqual(readDatabase(f,db=>db.prepare('SELECT metadata,hashes,hash_profile_version FROM models WHERE id=?').get(id)),raw);
});

test('model purge emits catalog cleanup and protects unrelated files and quarantine recovery',async t=>{
  const f=await fixture(t,'model'),svc=f.service,id=f.item.id,events=[];svc.subscribe(e=>events.push(e));
  readDatabase(f,db=>db.prepare('INSERT INTO model_action_snapshots VALUES(?,?)').run(id,'{}'));
  assert.throws(()=>svc.getDeletionAsset(id),/quarantined/);await assert.rejects(svc.acquireDeletionLease(id),/quarantined/);
  readDatabase(f,db=>db.prepare('DELETE FROM model_action_snapshots WHERE model_id=?').run(id));
  const release=await svc.acquireDeletionLease(id);try{await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:true,operationId:'purge-model'});}finally{release();}
  assert.equal(svc.getModel(id),null);assert.equal(svc.listModels().total,1);assert.equal(await fs.readFile(path.join(f.folder,'Kept.ckpt'),'utf8'),'unrelated model');
  assert.deepEqual(events.filter(e=>e.type==='model-record-removed'),[{type:'model-record-removed',sourceId:f.source.id,modelId:id}]);
  await fs.writeFile(f.original,'new replacement');await scanModels(svc,f.source.id);assert.notEqual(svc.listModels({q:'Meadow'}).items[0].id,id);
});

test('Gallery retain preserves saved metadata, edits, favorite, collection and thumbnail without reopening the missing original',async t=>{
  const f=await fixture(t,'image'),svc=f.service,id=f.item.id;await svc.detail(id);
  await svc.handle({method:'POST',path:`/api/gallery/images/${id}/favorite`,body:{favorite:true}});
  await svc.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{positive:'local retained edit',notes:'retain note'}});
  const {data:c}=await svc.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Study'}});await svc.handle({method:'POST',path:`/api/gallery/images/${id}/collections`,body:{ids:[c.id]}});
  const thumb=await cachedThumb(f),release=await svc.acquireDeletionLease(id);
  try{await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:false,operationId:'retain-image'});}finally{release();}
  await svc.scanSource(f.source.id);await svc.waitForScans();const detail=await svc.detail(id);
  assert.equal(detail.availability,'missing');assert.equal(detail.metadata.positive,'local retained edit');assert.equal(detail.originalMetadata.positive,'retained landscape');assert.equal(detail.favorite,true);assert.deepEqual(detail.collections,[c.id]);assert.equal(await fs.readFile(thumb,'utf8'),'cached thumbnail fixture');
  assert.equal(readDatabase(f,db=>db.prepare('SELECT count(*) AS n FROM preparation WHERE image_id=?').get(id).n),0);
});

test('Gallery purge cascades every image index and membership but keeps collections, other images and their thumbnails',async t=>{
  const f=await fixture(t,'image'),svc=f.service,id=f.item.id;await svc.detail(id);await svc.waitForRelations();
  const {data:c}=await svc.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Study'}});await svc.handle({method:'POST',path:`/api/gallery/images/${id}/collections`,body:{ids:[c.id]}});
  const kept=svc.listImages({q:'Kept'}).items[0],thumb=await cachedThumb(f),keptThumb=await cachedThumb(f,kept.id),release=await svc.acquireDeletionLease(id);
  try{await fs.unlink(f.original);assert.deepEqual(await svc.commitDeletion({id,deleteMetadata:true,operationId:'purge-image'}),{kind:'image',id,recordRemoved:true,availability:'removed'});}finally{release();}
  await svc.waitForRelations();await assert.rejects(svc.detail(id),status(404));assert.equal(svc.listImages().total,1);assert.equal(svc.listImages({collectionId:c.id}).total,0);
  readDatabase(f,db=>{
    for(const table of ['collection_images','preparation','gallery_search_docs','gallery_search_queue','gallery_search_references','gallery_search_hashes','gallery_presence','gallery_model_links','gallery_relation_documents','gallery_model_relations','gallery_relation_queue'])assert.equal(db.prepare(`SELECT count(*) AS n FROM ${table} WHERE image_id=?`).get(id).n,0,table);
    assert.equal(db.prepare('SELECT count(*) AS n FROM collections WHERE id=?').get(c.id).n,1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM gallery_search_fts WHERE gallery_search_fts MATCH 'retained'").get().n,0);
  });
  await assert.rejects(fs.stat(thumb),e=>e.code==='ENOENT');assert.equal(await fs.readFile(keptThumb,'utf8'),'cached thumbnail fixture');assert.ok(await fs.readFile(path.join(f.folder,'Kept.png')));
  const receipt=svc.getDeletionReceipt('purge-image');assert.deepEqual((await f.reopen()).getDeletionReceipt('purge-image'),receipt);
});

test('Gallery unprepared missing records remain readable without queueing work for an absent original',async t=>{
  const f=await fixture(t,'image'),svc=f.service,id=f.item.id,release=await svc.acquireDeletionLease(id);
  try{await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:false,operationId:'unprepared'});}finally{release();}
  const detail=await svc.detail(id);assert.equal(detail.metadata.status,'not_read');assert.equal(detail.availability,'missing');
  assert.equal(readDatabase(f,db=>db.prepare('SELECT count(*) AS n FROM preparation WHERE image_id=?').get(id).n),0);
});

for(const kind of ['model','image'])test(`${kind} refuses replacements, changed roots and corrupt indexed paths`,async t=>{
  const f=await fixture(t,kind),svc=f.service,id=f.item.id,release=await svc.acquireDeletionLease(id);
  try{
    await fs.unlink(f.original);await fs.writeFile(f.original,'replacement');await assert.rejects(svc.commitDeletion({id,deleteMetadata:true,operationId:'replacement'}),/still exists|replaced/);assert.equal(await fs.readFile(f.original,'utf8'),'replacement');
    await fs.unlink(f.original);await fs.rename(f.folder,f.folder+'-old');await fs.mkdir(f.folder);await assert.rejects(svc.commitDeletion({id,deleteMetadata:true,operationId:'changed-root'}),status(409));assert.equal(svc.getDeletionReceipt('changed-root'),null);
  }finally{release();}
  readDatabase(f,db=>db.prepare(`UPDATE ${kind==='model'?'models':'images'} SET relative_path=? WHERE id=?`).run(path.join('..','outside'),id));assert.throws(()=>svc.getDeletionAsset(id),/outside/);
});

test('Gallery deletion waits for foreground metadata reads and cancels then resumes an existing scan',async t=>{
  const f=await fixture(t,'image'),svc=f.service,id=f.item.id,originalOpen=fs.open;let enteredResolve,unblockResolve;
  const entered=new Promise(r=>{enteredResolve=r;}),unblock=new Promise(r=>{unblockResolve=r;});
  fs.open=async(file,...args)=>{if(file===f.original){enteredResolve();await unblock;}return originalOpen(file,...args);};
  let release;
  try{
    const detail=svc.detail(id);await entered;let acquired=false;const lease=svc.acquireDeletionLease(id).then(r=>{release=r;acquired=true;});await delay(20);assert.equal(acquired,false);
    unblockResolve();await detail;await lease;assert.equal(acquired,true);await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:false,operationId:'drained'});
  }finally{unblockResolve();fs.open=originalOpen;release?.();}
  const kept=svc.listImages({q:'Kept'}).items[0];await svc.scanSource(f.source.id);const releaseScan=await svc.acquireDeletionLease(kept.id);
  try{await assert.rejects(svc.scanSource(f.source.id),status(409));}finally{releaseScan();}
  await svc.waitForScans();assert.equal(svc.listSources()[0].status,'ready');assert.equal(svc.listImages({q:'Meadow'}).items[0].availability,'missing');
});

test('Gallery deletion drains thumbnail requests already awaiting cache lookup before a rendering job is registered',async t=>{
  const f=await fixture(t,'image'),svc=f.service,id=f.item.id,thumb=await cachedThumb(f),originalRealpath=fs.realpath;let enteredResolve,unblockResolve,intercepted=false;
  const entered=new Promise(r=>{enteredResolve=r;}),unblock=new Promise(r=>{unblockResolve=r;});
  fs.realpath=async(file,...args)=>{if(!intercepted&&file===path.dirname(thumb)){intercepted=true;enteredResolve();await unblock;}return originalRealpath(file,...args);};
  let release;
  try{
    const request=svc.handle({method:'GET',path:`/api/gallery/images/${id}/thumbnail`});await entered;
    let acquired=false;const lease=svc.acquireDeletionLease(id).then(r=>{release=r;acquired=true;});await delay(20);assert.equal(acquired,false);
    unblockResolve();const response=await request;await response.file.handle.close();await lease;
    await fs.unlink(f.original);await svc.commitDeletion({id,deleteMetadata:true,operationId:'drain-thumbnail'});
    await assert.rejects(fs.stat(thumb),e=>e.code==='ENOENT');await assert.rejects(svc.handle({method:'GET',path:`/api/gallery/images/${id}/thumbnail`}),status(404));
  }finally{unblockResolve();fs.realpath=originalRealpath;release?.();}
});
