import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,readFile,readdir,rm,rename,symlink,stat,unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promises as filesystem } from 'node:fs';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';

async function setup(t,{watch=true}={}){const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-cache-')),dataDir=join(dir,'data'),source=join(dir,'images');await mkdir(source);const original=await sharp({create:{width:800,height:1200,channels:3,background:'#527d61'}}).png().toBuffer();await writeFile(join(source,'one.png'),original);await writeFile(join(source,'two.png'),original);let service=await createGalleryService({dataDir,preparationDelayMs:60000,watchDebounceMs:40});t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});const s=await service.addSource(source,{watch});await service.waitForScans();return{dir,dataDir,source,original,get service(){return service;},s,async restart(whileStopped=async()=>{}){await service.close();await whileStopped();service=await createGalleryService({dataDir,preparationDelayMs:60000,watchDebounceMs:40});return service;}};}
async function thumbnail(service,id){const result=await service.handle({method:'GET',path:'/api/gallery/images/'+id+'/thumbnail'});try{return{mime:result.file.mime,bytes:await result.file.handle.readFile()};}finally{await result.file.handle.close();}}
async function until(predicate){const end=Date.now()+5000;while(!predicate()&&Date.now()<end)await delay(25);assert.ok(predicate(),'Gallery did not reach the expected state.');}

test('disk thumbnails are bounded WebP, cached by signature and preserve originals',async t=>{
 const{dataDir,source,original,service,s}=await setup(t,{watch:false}),image=service.listImages({q:'one.png'}).items[0];assert.ok(image.thumbnailUrl.includes('/thumbnail?v='));const [a,b]=await Promise.all([thumbnail(service,image.id),thumbnail(service,image.id)]);assert.equal(a.mime,'image/webp');assert.deepEqual(a.bytes,b.bytes);const meta=await sharp(a.bytes).metadata();assert.equal(meta.width,256);assert.equal(meta.height,384);assert.deepEqual(await readFile(join(source,'one.png')),original);assert.equal((await readdir(join(dataDir,'gallery-thumbnails'))).filter(f=>f.endsWith('.webp')).length,1);
 const next=await sharp({create:{width:600,height:300,channels:3,background:'#ac6735'}}).png().toBuffer();await writeFile(join(source,'one.png'),next);assert.deepEqual((await thumbnail(service,image.id)).bytes,a.bytes);await assert.rejects(service.handle({method:'GET',path:`/api/gallery/images/${image.id}/file`}),e=>e.statusCode===409);await service.scanSource(s.id);await service.waitForScans();assert.equal(service.listImages({q:'one.png'}).items[0].stale,true);await service.waitForPreparation();const fresh=service.listImages({q:'one.png'}).items[0];assert.notEqual(fresh.thumbnailUrl,image.thumbnailUrl);const c=await thumbnail(service,image.id);assert.notDeepEqual(c.bytes,a.bytes);const newMeta=await sharp(c.bytes).metadata();assert.equal(newMeta.width,384);assert.equal(newMeta.height,192);
});
test('cached thumbnails remain available offline while original actions and linked cache paths stay protected',async t=>{
 const{dataDir,source,service}=await setup(t,{watch:false}),image=service.listImages({q:'one.png'}).items[0];await thumbnail(service,image.id);await rename(join(source,'one.png'),join(source,'hidden.txt'));assert.equal((await thumbnail(service,image.id)).mime,'image/webp');await assert.rejects(service.handle({method:'GET',path:`/api/gallery/images/${image.id}/file`}));await rename(join(source,'hidden.txt'),join(source,'one.png'));await service.scanSource(service.listSources()[0].id);await service.waitForScans();
 const cache=join(dataDir,'gallery-thumbnails'),backup=join(dataDir,'old-cache');await rename(cache,backup);try{await symlink(backup,cache,process.platform==='win32'?'junction':'dir');}catch(e){if(['EPERM','EACCES'].includes(e.code)){t.diagnostic('OS did not allow creating the linked-cache fixture.');await rename(backup,cache);return;}throw e;}await assert.rejects(thumbnail(service,image.id),e=>e.statusCode===403);
});
test('registered folders watch additions, deletions and restorations by default; disable stops new scans',async t=>{
 const{source,original,service,s}=await setup(t);assert.equal(service.listSources()[0].watchEnabled,true);assert.equal(service.listSources()[0].watching,true);
 await writeFile(join(source,'watched.png'),original);const deadline=Date.now()+5000;while(Date.now()<deadline&&service.listImages().total!==3)await delay(50);await service.waitForScans();assert.equal(service.listImages().total,3);
 const watched=service.listImages({q:'watched.png'}).items[0];await unlink(join(source,'watched.png'));await until(()=>service.listImages({q:'watched.png'}).items[0]?.availability==='missing');
 await writeFile(join(source,'watched.png'),original);await until(()=>service.listImages({q:'watched.png'}).items[0]?.availability==='available');assert.equal(service.listImages({q:'watched.png'}).items[0].id,watched.id);
 await service.handle({method:'POST',path:`/api/gallery/sources/${s.id}/watch`,body:{enabled:false}});await writeFile(join(source,'not-watched.png'),original);await delay(200);assert.equal(service.listImages().total,3);assert.equal(service.listSources()[0].watching,false);
});

test('registration attaches watchers with one initial traversal and batch registration preserves that default',async t=>{
 const f=await setup(t),single=join(f.dir,'single'),batch=join(f.dir,'batch');for(const folder of [single,batch]){await mkdir(folder);await writeFile(join(folder,'first.png'),f.original);}
 const original=filesystem.opendir,visited=[];filesystem.opendir=async(...args)=>{visited.push(String(args[0]));return original(...args);};
 try{
   const registered=await f.service.addSource(single,{scan:false});assert.equal(registered.watchEnabled,true);assert.equal(registered.watching,true);assert.equal(registered.status,'idle');
   await delay(100);assert.equal(f.service.listImages({sourceId:registered.id}).total,0);assert.equal(visited.filter(folder=>folder===single).length,0);
   await f.service.scanSource(registered.id);await f.service.waitForScans();assert.equal(visited.filter(folder=>folder===single).length,1);
   const result=await f.service.handle({method:'POST',path:'/api/gallery/sources/batch',body:{paths:[batch]}});await f.service.waitForScans();
   assert.equal(result.data.registered,1);assert.equal(result.data.items[0].source.watchEnabled,true);assert.equal(result.data.items[0].source.watching,true);assert.equal(visited.filter(folder=>folder===batch).length,1);
 }finally{filesystem.opendir=original;}
});

test('explicitly disabled watching stays disabled after restart and can be enabled again',async t=>{
 const f=await setup(t);await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.s.id}/watch`,body:{enabled:false}});
 await f.restart();await f.service.waitForScans();assert.equal(f.service.listSources()[0].watchEnabled,false);assert.equal(f.service.listSources()[0].watching,false);
 await writeFile(join(f.source,'later.png'),f.original);await delay(200);assert.equal(f.service.listImages({q:'later.png'}).total,0);
 await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.s.id}/watch`,body:{enabled:true}});await f.service.waitForScans();assert.equal(f.service.listImages({q:'later.png'}).total,1);
});
test('multi-image favorite and collection actions are atomic and never modify originals',async t=>{
 const{source,original,service}=await setup(t),ids=service.listImages().items.map(i=>i.id),call=body=>service.handle({method:'POST',path:'/api/gallery/batch',body});
 await assert.rejects(call({ids:[ids[0],'missing-image'],action:'favorite',favorite:true}),e=>e.statusCode===404);assert.equal(service.listImages({favorite:true}).total,0);
 const favorites=await call({ids,action:'favorite',favorite:true});assert.equal(favorites.data.updated,2);assert.equal(service.listImages({favorite:true}).total,2);
 const collection=await service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Selected images'}});await call({ids,action:'collection',collectionId:collection.data.id,mode:'add'});assert.equal(service.listImages({collectionId:collection.data.id}).total,2);await call({ids:[ids[0]],action:'collection',collectionId:collection.data.id,mode:'remove'});assert.equal(service.listImages({collectionId:collection.data.id}).total,1);assert.deepEqual(await readFile(join(source,'one.png')),original);
});

test('restart serves cached rows immediately, reconciles all registered folders, and resumes only required preparation',async t=>{
 const f=await setup(t),dormant=join(f.dir,'disabled-images');await mkdir(dormant);await writeFile(join(dormant,'old.png'),f.original);
 const disabled=await f.service.addSource(dormant,{watch:false});await f.service.waitForPreparation();
 const one=f.service.listImages({q:'one.png'}).items[0],two=f.service.listImages({q:'two.png'}).items[0],prior=await thumbnail(f.service,one.id);
 const cache=join(f.dataDir,'gallery-thumbnails'),before=new Map(await Promise.all((await readdir(cache)).map(async name=>[name,await stat(join(cache,name),{bigint:true})])));
 await f.restart(async()=>{await writeFile(join(f.source,'two.png'),await sharp({create:{width:200,height:100,channels:3,background:'#915827'}}).png().toBuffer());await writeFile(join(f.source,'offline-added.png'),f.original);await writeFile(join(dormant,'also-indexed.png'),f.original);});
 assert.equal(f.service.listImages().total,3);assert.deepEqual((await thumbnail(f.service,one.id)).bytes,prior.bytes);
 await f.service.waitForScans();assert.equal(f.service.listImages({q:'offline-added.png'}).total,1);assert.equal(f.service.listImages({sourceId:disabled.id}).total,2);
 const changed=f.service.listImages({q:'two.png'}).items[0];assert.equal(changed.id,two.id);assert.equal(changed.stale,true);assert.equal(changed.thumbnailUrl,two.thumbnailUrl);
 await f.service.waitForPreparation();assert.equal(f.service.listImages({q:'two.png'}).items[0].stale,false);assert.equal((await f.service.detail(two.id)).width,200);assert.deepEqual((await thumbnail(f.service,one.id)).bytes,prior.bytes);
 const unchanged=f.service.listImages({q:'one.png'}).items[0];assert.equal(unchanged.thumbnailUrl,one.thumbnailUrl);for(const name of await readdir(cache)){if(!before.has(name))continue;const current=await stat(join(cache,name),{bigint:true}),old=before.get(name);assert.equal(current.ino,old.ino);assert.equal(current.birthtimeNs,old.birthtimeNs);}
 assert.equal(f.service.listSources().find(s=>s.id===disabled.id).watchEnabled,false);assert.equal(f.service.listSources().find(s=>s.id===disabled.id).watching,false);
});

test('unavailable source preserves cached images and exposes an error after background startup verification',async t=>{
 const f=await setup(t);await f.service.waitForPreparation();const id=f.service.listImages().items[0].id,prior=await thumbnail(f.service,id);
 await f.restart(()=>rename(f.source,f.source+'-offline'));assert.equal(f.service.listImages().total,2);assert.deepEqual((await thumbnail(f.service,id)).bytes,prior.bytes);await f.service.waitForScans();
 assert.equal(f.service.listSources()[0].status,'error');assert.equal(f.service.listSources()[0].progress.status,'error');assert.ok(f.service.listImages().items.every(image=>image.availability==='unverified'));
});

test('pause survives restart and resume catches offline additions without changing originals',async t=>{
 const f=await setup(t);await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.s.id}/pause`,body:{}});
 await f.restart(()=>writeFile(join(f.source,'offline-added.png'),f.original));await f.service.waitForScans();assert.equal(f.service.listImages().total,2);assert.equal(f.service.listSources()[0].paused,true);assert.equal(f.service.listSources()[0].progress.status,'paused');
 await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.s.id}/resume`,body:{}});await f.service.waitForPreparation();assert.equal(f.service.listImages().total,3);assert.equal(f.service.listSources()[0].progress.status,'complete');assert.deepEqual(await readFile(join(f.source,'one.png')),f.original);
});

test('cancellation during the final filesystem check cannot mark absent files missing or finish the scan as ready',async t=>{
 const f=await setup(t,{watch:false});await unlink(join(f.source,'two.png'));
 const originalRealpath=filesystem.realpath;let sourceChecks=0,release,entered;
 const gate=new Promise(resolve=>{release=resolve;}),atFinalCheck=new Promise(resolve=>{entered=resolve;});
 filesystem.realpath=async(...args)=>{const result=await originalRealpath(...args);if(args[0]===f.source&&++sourceChecks===2){entered();await gate;}return result;};
 try{
  await f.service.scanSource(f.s.id);await Promise.race([atFinalCheck,delay(1500).then(()=>{throw new Error('The final source check was not reached.');})]);
  await f.service.handle({method:'POST',path:`/api/gallery/sources/${f.s.id}/cancel`,body:{}});release();await f.service.waitForScans();
  assert.equal(f.service.listSources()[0].status,'paused');assert.equal(f.service.listSources()[0].progress.status,'paused');assert.equal(f.service.listImages().total,2);assert.ok(f.service.listImages().items.every(image=>image.availability==='available'));
 }finally{release();filesystem.realpath=originalRealpath;}
});
