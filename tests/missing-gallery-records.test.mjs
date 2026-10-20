import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createGalleryService } from '../backend/gallery.mjs';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jL1kAAAAASUVORK5CYII=','base64');
const status=expected=>cause=>cause.statusCode===expected;
async function fixture(t,{extension='mp4',http=false,nested=false}={}){
  const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-missing-gallery-')),folder=path.join(root,'media'),dataDir=path.join(root,'data');
  await fs.mkdir(folder);if(nested)await fs.mkdir(path.join(folder,'nested'));
  const original=path.join(folder,nested?'nested':'',`.visual-fixture.${extension}`),companion=original+'.json',kept=path.join(folder,'kept.png');
  await fs.writeFile(original,extension==='png'?png:Buffer.from('test media bytes'));await fs.writeFile(companion,'retained companion');await fs.writeFile(kept,png);
  const app=http?await createApp({dataDir,appRoot:root,civitaiOptions:{fetchImpl:()=>{throw new Error('No external requests in this test.');}}}):null;
  const service=app?.gallery||await createGalleryService({dataDir,preparationDelayMs:60000});
  let url;
  if(app){await listenForFetch(app.server);url=`http://127.0.0.1:${app.server.address().port}`;}
  t.after(async()=>{
    if(app)await app.close();else await service.close();
    const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));assert.ok(relative&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&path.basename(root).startsWith('awiw-missing-gallery-'));
    await fs.rm(root,{recursive:true,force:true});
  });
  const source=await service.addSource(folder,{watch:false});await service.waitForScans();
  const item=service.listImages().items.find(item=>item.file===path.basename(original)),other=service.listImages().items.find(item=>item.file==='kept.png');assert.ok(item);assert.ok(other);
  const database=work=>{const db=new DatabaseSync(path.join(dataDir,'gallery.sqlite3'));try{return work(db);}finally{db.close();}};
  return{root,folder,dataDir,original,companion,kept,source,item,other,service,app,database,
    async missing(){await fs.unlink(original);await service.scanSource(source.id);await service.waitForScans();assert.equal((await service.detail(item.id)).availability,'missing');},
    async request(route,method='GET',headers={}){const response=await fetch(url+route,{method,headers:{'X-AWIW-Request':'1','Content-Type':'application/json',...headers},...(method==='GET'?{}:{body:'{}'})});return{status:response.status,data:await response.json()};},
  };
}

for(const extension of ['mp4','png','wav'])test(`missing ${extension} record removal deletes only its catalog entry and projections`,async t=>{
  const f=await fixture(t,{extension}),id=f.item.id;
  await f.missing();
  await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{notes:'retained until record removal',tags:['cleanup-fixture']}});
  const {data:collection}=await f.service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Saved test assets'}});
  await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/collections`,body:{ids:[collection.id]}});
  await f.service.waitForSearch();await f.service.waitForRelations();
  assert.equal(f.service.activityTarget('image',id).path,f.original);
  assert.equal(f.service.listImages({q:'.visual-fixture'}).total,1);assert.equal(f.service.listCollections()[0].count,1);
  const cache=path.join(f.dataDir,'gallery-thumbnails','a'.repeat(64)+'.webp');await fs.writeFile(cache,'retained cached preview');
  assert.deepEqual(await f.service.removeImageRecord(id),{removed:true,id});
  await assert.rejects(f.service.detail(id),status(404));assert.equal(f.service.listImages().total,1);assert.equal(f.service.listImages({q:'.visual-fixture'}).total,0);
  assert.equal(f.service.listCollections()[0].count,0);assert.equal(f.service.listSources()[0].count,1);
  for(const table of ['collection_images','preparation','gallery_search_docs','gallery_search_queue','gallery_presence','gallery_relation_documents','gallery_relation_queue']){
    if(f.database(db=>db.prepare('SELECT 1 FROM sqlite_master WHERE name=?').get(table)))assert.equal(f.database(db=>db.prepare(`SELECT COUNT(*) AS count FROM ${table} WHERE image_id=?`).get(id).count),0,table);
  }
  assert.equal(await fs.readFile(f.companion,'utf8'),'retained companion');assert.deepEqual(await fs.readFile(f.kept),png);assert.equal(await fs.readFile(cache,'utf8'),'retained cached preview');
  await assert.rejects(f.service.removeImageRecord(id),status(404));
  await fs.writeFile(f.original,extension==='png'?png:Buffer.from('returned media'));await f.service.scanSource(f.source.id);await f.service.waitForScans();
  const returned=f.service.listImages().items.find(item=>item.file===path.basename(f.original));assert.ok(returned);assert.notEqual(returned.id,id);assert.equal(returned.availability,'available');
});

for(const extension of ['png','mp4','wav'])test(`externally moved ${extension} keeps its unregistered backup when its missing record is removed`,async t=>{
  const f=await fixture(t,{extension}),backupFolder=path.join(f.root,'unregistered-backup');await fs.mkdir(backupFolder);
  const backup=path.join(backupFolder,path.basename(f.original)),content=await fs.readFile(f.original);
  await fs.rename(f.original,backup);await f.service.scanSource(f.source.id);await f.service.waitForScans();
  const missing=await f.service.detail(f.item.id);assert.equal(missing.availability,'missing');assert.equal(missing.path,f.original);
  assert.deepEqual(await f.service.removeImageRecord(f.item.id),{removed:true,id:f.item.id});
  await assert.rejects(f.service.detail(f.item.id),status(404));assert.deepEqual(await fs.readFile(backup),content);
  assert.equal(await fs.readFile(f.companion,'utf8'),'retained companion');assert.deepEqual(await fs.readFile(f.kept),png);
});

test('available records and restored files cannot use the missing-record removal path',async t=>{
  const f=await fixture(t);await assert.rejects(f.service.removeImageRecord(f.item.id),status(409));await f.missing();
  await assert.rejects(f.service.acquireDeletionLease(f.item.id),status(409));
  await fs.writeFile(f.original,'restored bytes');await assert.rejects(f.service.removeImageRecord(f.item.id),/exists again/);
  assert.equal((await f.service.detail(f.item.id)).id,f.item.id);assert.equal(await fs.readFile(f.original,'utf8'),'restored bytes');
});

test('the final absence check rejects a file restored while verifying its registered root',async t=>{
  const f=await fixture(t);await f.missing();const lstat=fs.lstat;let roots=0;
  fs.lstat=async(target,...args)=>{if(target===f.folder&&++roots===3)await fs.writeFile(f.original,'returned during verification');return lstat(target,...args);};
  try{await assert.rejects(f.service.removeImageRecord(f.item.id),/exists again/);}finally{fs.lstat=lstat;}
  assert.equal((await f.service.detail(f.item.id)).id,f.item.id);assert.equal(await fs.readFile(f.original,'utf8'),'returned during verification');
});

test('offline, replaced and unverified registered roots preserve their missing records',async t=>{
  const f=await fixture(t);await f.missing();const moved=f.folder+'.old';await fs.rename(f.folder,moved);
  await assert.rejects(f.service.removeImageRecord(f.item.id),/unavailable/);await fs.mkdir(f.folder);
  await assert.rejects(f.service.removeImageRecord(f.item.id),/folder changed/);await fs.rmdir(f.folder);
  await f.service.scanSource(f.source.id);await f.service.waitForScans();assert.equal(f.service.listSources()[0].status,'error');
  await fs.rename(moved,f.folder);await assert.rejects(f.service.removeImageRecord(f.item.id),status(409));assert.equal((await f.service.detail(f.item.id)).id,f.item.id);
});

test('inaccessible and redirected parents are not missing-file evidence, while absent parents are',async t=>{
  const f=await fixture(t,{nested:true});await f.missing();const parent=path.dirname(f.original),lstat=fs.lstat;
  fs.lstat=async(target,...args)=>{if(target===parent)throw Object.assign(new Error('denied'),{code:'EACCES'});return lstat(target,...args);};
  try{await assert.rejects(f.service.removeImageRecord(f.item.id),/cannot be verified/);}finally{fs.lstat=lstat;}
  const redirected=parent+'.old';await fs.rename(parent,redirected);await fs.symlink(redirected,parent,process.platform==='win32'?'junction':'dir');
  await assert.rejects(f.service.removeImageRecord(f.item.id),/cannot be verified/);await fs.unlink(parent);
  assert.deepEqual(await f.service.removeImageRecord(f.item.id),{removed:true,id:f.item.id});
  assert.equal(await fs.readFile(path.join(redirected,path.basename(f.companion)),'utf8'),'retained companion');
});

test('active source operations block record removal and release leaves ordinary deletion protected',async t=>{
  const f=await fixture(t);await f.missing();const release=await f.service.acquireDeletionLease(f.other.id);
  try{await assert.rejects(f.service.removeImageRecord(f.item.id),status(409));}finally{release();}
  assert.deepEqual(await f.service.removeImageRecord(f.item.id),{removed:true,id:f.item.id});
  const nextRelease=await f.service.acquireDeletionLease(f.other.id);nextRelease();assert.deepEqual(await fs.readFile(f.kept),png);
});

test('HTTP missing-record removal is protected, single-purpose and updates list/detail immediately',async t=>{
  const f=await fixture(t,{extension:'png',http:true}),route=`/api/gallery/images/${f.item.id}/record`;
  assert.equal((await f.request(route)).status,405);assert.equal((await f.request(route,'POST')).status,405);assert.equal((await f.request(route,'DELETE')).status,409);
  await f.missing();assert.equal((await f.request(route,'DELETE',{Origin:'https://foreign.example'})).status,403);
  const response=await f.request(route,'DELETE');assert.equal(response.status,200);assert.deepEqual(response.data,{removed:true,id:f.item.id});
  assert.equal((await f.request(`/api/gallery/images/${f.item.id}`)).status,404);assert.equal((await f.request('/api/gallery/images')).data.total,1);assert.equal((await f.request(route,'DELETE')).status,404);
  assert.equal(await fs.readFile(f.companion,'utf8'),'retained companion');assert.deepEqual(await fs.readFile(f.kept),png);
});
