import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as delay } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../server.mjs';

async function until(read,accept){for(let i=0;i<500;i++){const result=await read();if(accept(result))return result;await delay(10);}assert.fail('Fixture did not become ready.');}
async function image(){
  const png=await sharp({create:{width:16,height:24,channels:3,background:'#729db0'}}).png().toBuffer();
  const type=Buffer.from('tEXt'),data=Buffer.from('parameters\0Original retained landscape\nSteps: 20, CFG scale: 7, Seed: 123, Sampler: Euler'),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);
  let crc=0xffffffff;for(const byte of Buffer.concat([type,data])){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}tail.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([png.subarray(0,-12),head,type,data,tail,png.subarray(-12)]);
}
async function fixture(t){
  const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-delete-http-')),dataDir=path.join(root,'data'),models=path.join(root,'Models'),gallery=path.join(root,'Gallery');await fs.mkdir(models);await fs.mkdir(gallery);
  const modelFile=path.join(models,'Owned.ckpt'),modelSidecar=path.join(models,'Owned.metadata.json'),galleryFile=path.join(gallery,'Saved image.png');
  await fs.writeFile(modelFile,'owned deletion fixture');await fs.writeFile(modelSidecar,'{"notes":"keep this companion"}');await fs.writeFile(path.join(models,'Unrelated.ckpt'),'unrelated');await fs.writeFile(galleryFile,await image());
  const originalFetch=globalThis.fetch,external=[];const rejectExternal=async url=>{external.push(String(url));throw new Error('No external requests are allowed in deletion integration tests.');};globalThis.fetch=rejectExternal;
  let app;
  t.after(async()=>{try{await app?.close();}finally{globalThis.fetch=originalFetch;const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-delete-http-'));await fs.rm(root,{recursive:true,force:true});}});
  app=await createApp({dataDir,civitaiOptions:{fetchImpl:rejectExternal}});await listenForFetch(app.server);const base=`http://127.0.0.1:${app.server.address().port}`;
  const request=async(route,{method='GET',body,guard=true,origin}={})=>{const mutation=method!=='GET',response=await originalFetch(base+route,{method,headers:{...(mutation?{'Content-Type':'application/json',...(guard?{'X-AWIW-Request':'1'}:{})}:{}),...(origin?{Origin:origin}:{})},...(mutation?{body:JSON.stringify(body||{})}:{})});return{status:response.status,data:await response.json()};};
  const modelSource=await app.library.addSource(models);await app.modelActions.handle({method:'PUT',path:'/api/model-actions/watch',body:{sourceId:modelSource.id,enabled:false}});await app.library.scanSource(modelSource.id);await until(()=>app.library.listSources().find(s=>s.id===modelSource.id),s=>s.status==='ready'&&!app.library.isSourceBusy(s.id));
  await app.gallery.addSource(gallery);await app.gallery.waitForPreparation();const model=app.library.listModels({q:'Owned'}).items[0],galleryImage=app.gallery.listImages().items[0];
  return{app,request,root,modelFile,modelSidecar,galleryFile,model,galleryImage,external};
}
async function deleteHistory(f){return(await f.request('/api/activity?view=history&domain=assets')).data.items.filter(item=>['model-delete','gallery-delete'].includes(item.action));}
async function assertActivity(f,{operationId,recordRemoved,route}){
  const records=await deleteHistory(f);assert.equal(records.length,1);const record=records[0];assert.equal(record.status,'complete');assert.equal(record.route,route);
  assert.equal(record.action,route==='#assets/models'?'model-delete':'gallery-delete');
  const scoped=(await f.request('/api/activity?view=history&scope=model-files')).data.items.filter(item=>['model-delete','gallery-delete'].includes(item.action));
  assert.equal(scoped.length,route==='#assets/models'?1:0);
  const response=await f.request('/api/activity/'+record.id);assert.equal(response.status,200);const detail=response.data.detail;assert.equal(detail.operationId,operationId);
  assert.equal(detail.facts.find(f=>f.labelEn==='Deletion method').valueEn,'Permanent deletion');assert.equal(detail.facts.find(f=>f.labelEn==='Metadata records').valueEn,recordRemoved?'Deleted':'Retained');assert.deepEqual(detail.errors,[]);
}

test('deletion HTTP routes require protected requests and an explicit method; review itself keeps files and records',async t=>{
  const f=await fixture(t),body={kind:'model',assetId:f.model.id,deleteMetadata:true,mode:'permanent'},reviewRoute='/api/asset-deletions/review';
  assert.equal((await f.request(reviewRoute,{method:'POST',body,guard:false})).status,403);assert.equal((await f.request(reviewRoute,{method:'POST',body,origin:'https://foreign.example'})).status,403);
  for(const mode of [undefined,'trash','',null]){const invalid={...body};if(mode===undefined)delete invalid.mode;else invalid.mode=mode;assert.equal((await f.request(reviewRoute,{method:'POST',body:invalid})).status,400);}
  const response=await f.request(reviewRoute,{method:'POST',body});assert.equal(response.status,200);const {review}=response.data;assert.equal(review.mode,'permanent');assert.equal(review.deleteMetadata,true);assert.equal(review.files[0].path,f.modelFile);
  assert.equal(await fs.readFile(f.modelFile,'utf8'),'owned deletion fixture');assert.equal((await f.request('/api/models/'+f.model.id)).status,200);assert.deepEqual(await deleteHistory(f),[]);
  const apply={reviewId:review.id,nonce:review.nonce};assert.equal((await f.request('/api/asset-deletions/apply',{method:'POST',body:apply,guard:false})).status,403);assert.equal((await f.request('/api/asset-deletions/apply',{method:'POST',body:apply,origin:'https://foreign.example'})).status,403);
  assert.equal(await fs.readFile(f.modelFile,'utf8'),'owned deletion fixture');assert.equal(f.external.length,0);
});

test('model permanent deletion removes only its reviewed original and purges the real library record with one activity entry',async t=>{
  const f=await fixture(t),response=await f.request('/api/asset-deletions/review',{method:'POST',body:{kind:'model',assetId:f.model.id,mode:'permanent',deleteMetadata:true}});assert.equal(response.status,200);
  const {review}=response.data,body={reviewId:review.id,nonce:review.nonce};assert.ok(await fs.stat(f.modelFile));const result=await f.request('/api/asset-deletions/apply',{method:'POST',body});assert.equal(result.status,200);assert.equal(result.data.operation.status,'completed');assert.equal(result.data.asset.recordRemoved,true);
  await assert.rejects(fs.stat(f.modelFile),e=>e.code==='ENOENT');assert.equal((await f.request('/api/models/'+f.model.id)).status,404);assert.equal((await f.request('/api/models')).data.total,1);assert.equal(await fs.readFile(f.modelSidecar,'utf8'),'{"notes":"keep this companion"}');assert.equal(await fs.readFile(path.join(path.dirname(f.modelFile),'Unrelated.ckpt'),'utf8'),'unrelated');
  assert.equal((await f.request('/api/asset-deletions/apply',{method:'POST',body})).data.operation.id,review.id);await assertActivity(f,{operationId:review.id,recordRemoved:true,route:'#assets/models'});assert.equal(f.external.length,0);
});

test('Gallery permanent deletion retains readable metadata and local annotation in the actual HTTP detail and records that choice',async t=>{
  const f=await fixture(t),id=f.galleryImage.id,detailRoute='/api/gallery/images/'+id;
  const initial=await f.request(detailRoute);assert.equal(initial.status,200);assert.equal(initial.data.originalMetadata.positive,'Original retained landscape');
  assert.equal((await f.request(detailRoute+'/annotation',{method:'POST',body:{positive:'Local edited prompt',negative:'Local negative',notes:'Keep this annotation'}})).status,200);
  assert.equal((await f.request(detailRoute+'/favorite',{method:'POST',body:{favorite:true}})).status,200);
  const response=await f.request('/api/asset-deletions/review',{method:'POST',body:{kind:'image',assetId:id,mode:'permanent',deleteMetadata:false}});assert.equal(response.status,200);assert.ok(await fs.stat(f.galleryFile));
  const {review}=response.data,body={reviewId:review.id,nonce:review.nonce},result=await f.request('/api/asset-deletions/apply',{method:'POST',body});assert.equal(result.status,200);assert.equal(result.data.operation.status,'completed');assert.equal(result.data.asset.recordRemoved,false);
  await assert.rejects(fs.stat(f.galleryFile),e=>e.code==='ENOENT');const retained=await f.request(detailRoute);assert.equal(retained.status,200);assert.equal(retained.data.availability,'missing');assert.equal(retained.data.originalMetadata.positive,'Original retained landscape');assert.equal(retained.data.metadata.positive,'Local edited prompt');assert.equal(retained.data.metadata.negative,'Local negative');assert.equal(retained.data.annotation.notes,'Keep this annotation');assert.equal(retained.data.favorite,true);
  assert.equal((await f.request('/api/gallery/images')).data.total,1);await assertActivity(f,{operationId:review.id,recordRemoved:false,route:'#assets/images'});assert.equal(f.external.length,0);
});

for(const mode of ['recycle','permanent'])test(`${mode} review with metadata deletion selected preserves all saved data until final apply`,async t=>{
  const f=await fixture(t),modelFile=path.join(path.dirname(f.modelFile),'Metadata protected.safetensors');
  const header=Buffer.from(JSON.stringify({__metadata__:{ss_output_name:'Metadata protected',ss_base_model_version:'sdxl',description:'Saved model metadata remains intact'},fixture:{dtype:'F32',shape:[1],data_offsets:[0,4]}})),length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));const modelBytes=Buffer.concat([length,header,Buffer.alloc(4)]);await fs.writeFile(modelFile,modelBytes);
  await f.app.library.scanSource(f.model.sourceId);await until(()=>f.app.library.listSources().find(s=>s.id===f.model.sourceId),s=>s.status==='ready'&&!f.app.library.isSourceBusy(s.id));
  const model=f.app.library.listModels({q:'Metadata protected'}).items[0];assert.ok(model);await f.app.library.hashModel(model.id);await f.app.library.waitForHash(model.id);
  const modelBefore=f.app.library.getModel(model.id);assert.equal(modelBefore.metadata.description,'Saved model metadata remains intact');assert.ok(modelBefore.hash);
  const id=f.galleryImage.id,detailRoute='/api/gallery/images/'+id;
  assert.equal((await f.request(detailRoute+'/annotation',{method:'POST',body:{positive:'Protected local prompt',negative:'Protected negative',notes:'Do not discard these notes'}})).status,200);
  assert.equal((await f.request(detailRoute+'/favorite',{method:'POST',body:{favorite:true}})).status,200);
  const collection=await f.request('/api/gallery/collections',{method:'POST',body:{name:'Protected collection'}});assert.equal(collection.status,201);
  assert.equal((await f.request(detailRoute+'/collections',{method:'POST',body:{ids:[collection.data.id]}})).status,200);
  const imageBefore=(await f.request(detailRoute)).data,imageBytes=await fs.readFile(f.galleryFile),cache=path.join(f.root,'data','gallery-thumbnails'),cachedFiles=new Map(await Promise.all((await fs.readdir(cache)).map(async name=>[name,await fs.readFile(path.join(cache,name))])));assert.ok(cachedFiles.size);
  const reviews=[];
  for(const [kind,assetId] of [['model',model.id],['image',id]]){
    // Deliberately issue only the first confirmation's review request. There
    // is no apply call, no nonce submission, and no OS deletion in this test.
    const response=await f.request('/api/asset-deletions/review',{method:'POST',body:{kind,assetId,mode,deleteMetadata:true}});assert.equal(response.status,200);assert.equal(response.data.review.status,'review');assert.equal(response.data.review.deleteMetadata,true);reviews.push(response.data.review);
  }
  await f.app.gallery.waitForPreparation();await delay(30);
  assert.deepEqual(await fs.readFile(modelFile),modelBytes);assert.deepEqual(await fs.readFile(f.galleryFile),imageBytes);assert.equal(await fs.readFile(f.modelSidecar,'utf8'),'{"notes":"keep this companion"}');
  const modelAfter=f.app.library.getModel(model.id);assert.ok(modelAfter);for(const key of ['id','availability','metadata','metadataDetails','triggerWords','hash','hashes'])assert.deepEqual(modelAfter[key],modelBefore[key],`Model ${key} must remain unchanged during review`);
  const modelHttp=await f.request('/api/models/'+model.id);assert.equal(modelHttp.status,200);assert.equal(modelHttp.data.metadata.description,'Saved model metadata remains intact');
  const imageAfter=await f.request(detailRoute);assert.equal(imageAfter.status,200);for(const key of ['id','availability','originalMetadata','metadata','annotation','favorite','collections','width','height'])assert.deepEqual(imageAfter.data[key],imageBefore[key],`Gallery ${key} must remain unchanged during review`);
  assert.equal((await f.request('/api/gallery/images?collectionId='+collection.data.id)).data.total,1);assert.equal((await f.request('/api/gallery/images?favorite=true')).data.total,1);
  for(const [name,bytes] of cachedFiles)assert.deepEqual(await fs.readFile(path.join(cache,name)),bytes);
  for(const review of reviews)assert.equal((review.kind==='model'?f.app.library:f.app.gallery).getDeletionReceipt(review.id),null);
  const journal=new DatabaseSync(path.join(f.root,'data','asset-deletions.sqlite3'),{readOnly:true});try{assert.deepEqual(journal.prepare('SELECT payload FROM deletions').all().map(row=>JSON.parse(row.payload).status),['review','review']);}finally{journal.close();}
  assert.deepEqual(await deleteHistory(f),[]);assert.equal(f.external.length,0);
});
