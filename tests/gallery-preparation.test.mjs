import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir,unlink,stat} from 'node:fs/promises';
import {promises as filesystem} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';

async function fixture(t,{count=5,delayMs=60000,resolveResources}={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-preparation-')),dataDir=join(dir,'data'),source=join(dir,'images');await mkdir(source);
 const bytes=await sharp({create:{width:32,height:48,channels:3,background:'#527d61'}}).png().toBuffer();
 for(let i=0;i<count;i++)await writeFile(join(source,`${i}.png`),bytes);
 let service=await createGalleryService({dataDir,preparationDelayMs:delayMs,watchDebounceMs:25,resolveResources});
 t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});
 return{dir,dataDir,source,bytes,get service(){return service;},async restart(){await service.close();service=await createGalleryService({dataDir,preparationDelayMs:delayMs,watchDebounceMs:25,resolveResources});return service;}};
}
async function thumbnail(service,id){const result=await service.handle({method:'GET',path:`/api/gallery/images/${id}/thumbnail`});try{return await result.file.handle.readFile();}finally{await result.file.handle.close();}}

test('initial preparation persists independent metadata and WebP progress without opening any detail',async t=>{
 const f=await fixture(t),s=await f.service.addSource(f.source);assert.equal(s.progress.status,'running');assert.equal(s.progress.total,null);assert.equal(s.progress.phase,'discovering');
 await f.service.waitForScans();const indexed=f.service.listSources()[0];assert.equal(indexed.progress.total,5);assert.equal(indexed.progress.indexed,5);assert.equal(indexed.progress.added,5);assert.equal(indexed.progress.phase,'preparing');assert.equal(f.service.listImages().total,5);
 await f.service.waitForPreparation();const prepared=f.service.listSources()[0].progress;assert.equal(prepared.status,'complete');assert.deepEqual(prepared.metadata,{completed:5,total:5,failed:0});assert.deepEqual(prepared.thumbnails,{completed:5,total:5,failed:0});assert.equal((await readdir(join(f.dataDir,'gallery-thumbnails'))).length,5);assert.ok(f.service.listImages().items.every(i=>i.width===32&&i.height===48&&i.cacheState==='ready'));
 assert.deepEqual(await readFile(join(f.source,'0.png')),f.bytes);
});

test('unchanged scans skip expensive work, changed files retain last good data, and only replaced derived files are removed',async t=>{
 const f=await fixture(t),s=await f.service.addSource(f.source,{watch:false});await f.service.waitForPreparation();const old=f.service.listImages({q:'0.png'}).items[0],oldThumb=await thumbnail(f.service,old.id);
 const cache=join(f.dataDir,'gallery-thumbnails'),before=new Map(await Promise.all((await readdir(cache)).map(async name=>[name,await stat(join(cache,name),{bigint:true})])));
 await f.service.scanSource(s.id);await f.service.waitForPreparation();let p=f.service.listSources()[0].progress;assert.equal(p.unchanged,5);assert.equal(p.updated,0);assert.equal(p.added,0);
 for(const [name,oldStat]of before){const next=await stat(join(cache,name),{bigint:true});assert.equal(next.ino,oldStat.ino);assert.equal(next.mtimeNs,oldStat.mtimeNs);}
 await writeFile(join(f.source,'0.png'),await sharp({create:{width:64,height:24,channels:3,background:'#914522'}}).png().toBuffer());await f.service.scanSource(s.id);await f.service.waitForScans();const stale=f.service.listImages({q:'0.png'}).items[0];assert.equal(stale.cacheState,'stale');assert.equal(stale.width,32);assert.equal(stale.thumbnailUrl,old.thumbnailUrl);assert.deepEqual(await thumbnail(f.service,old.id),oldThumb);
 await f.service.waitForPreparation();const fresh=f.service.listImages({q:'0.png'}).items[0];assert.equal(fresh.width,64);assert.equal(fresh.cacheState,'ready');assert.notEqual(fresh.thumbnailUrl,old.thumbnailUrl);assert.equal((await readdir(cache)).length,5);p=f.service.listSources()[0].progress;assert.equal(p.unchanged,4);assert.equal(p.updated,1);
});

test('cached thumbnails avoid original filesystem access and remain protected after source removal',async t=>{
 const f=await fixture(t,{count:1}),s=await f.service.addSource(f.source);await f.service.waitForPreparation();const id=f.service.listImages().items[0].id,expected=await thumbnail(f.service,id),original=filesystem.open;
 filesystem.open=async(file,...args)=>{if(String(file).startsWith(f.source))throw new Error('Cache hit must not open its original');return original(file,...args);};
 try{assert.deepEqual(await thumbnail(f.service,id),expected);}finally{filesystem.open=original;}
 await f.service.handle({method:'DELETE',path:`/api/gallery/sources/${s.id}`});await assert.rejects(thumbnail(f.service,id),e=>e.statusCode===404);assert.equal((await readdir(join(f.dataDir,'gallery-thumbnails'))).length,0);
});

test('pending tasks survive shutdown, failed files do not block others, and missing cache regenerates on next scan',async t=>{
 const f=await fixture(t,{count:3}),s=await f.service.addSource(f.source);await writeFile(join(f.source,'broken.png'),'invalid image');await f.service.waitForScans();await f.service.scanSource(s.id);await f.service.waitForScans();
 await f.restart();assert.equal(f.service.listImages().total,4);await f.service.waitForPreparation();let p=f.service.listSources()[0].progress;assert.equal(p.status,'error');assert.equal(p.phase,'complete');assert.match(p.error,/failed/);assert.equal(p.thumbnails.completed,3);assert.equal(p.thumbnails.failed,1);
 const cache=join(f.dataDir,'gallery-thumbnails'),name=(await readdir(cache))[0];await unlink(join(cache,name));await f.service.scanSource(s.id);await f.service.waitForPreparation();assert.equal((await readdir(cache)).length,3);
 const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'));try{assert.equal(db.prepare("SELECT COUNT(*) AS n FROM preparation WHERE thumbnail_state='pending' OR metadata_state='pending'").get().n,0);}finally{db.close();}
});

test('watcher uses the changed subtree rather than rescanning unrelated directories',async t=>{
 const f=await fixture(t,{count:1}),untouched=join(f.source,'untouched');await mkdir(untouched);await writeFile(join(untouched,'keep.png'),f.bytes);const s=await f.service.addSource(f.source);await f.service.waitForPreparation();await f.service.handle({method:'POST',path:`/api/gallery/sources/${s.id}/watch`,body:{enabled:true}});await f.service.waitForScans();
 const original=filesystem.opendir,visited=[];filesystem.opendir=async(...args)=>{visited.push(String(args[0]));return original(...args);};
 try{await writeFile(join(f.source,'new.png'),f.bytes);for(let i=0;i<150&&f.service.listImages().total<3;i++)await delay(20);await f.service.waitForScans();assert.equal(f.service.listImages().total,3);assert.ok(!visited.includes(untouched),JSON.stringify(visited));}finally{filesystem.opendir=original;}
});

test('a partial notification cannot clear an unresolved full traversal failure',async t=>{
 const f=await fixture(t,{count:1}),nested=join(f.source,'nested');await mkdir(nested);await writeFile(join(nested,'keep.png'),f.bytes);const s=await f.service.addSource(f.source);await f.service.waitForScans();
 const original=filesystem.opendir;filesystem.opendir=async(...args)=>{if(String(args[0])===nested)throw Object.assign(new Error('Fixture permission denied'),{code:'EACCES'});return original(...args);};
 try{await f.service.scanSource(s.id);await f.service.waitForScans();assert.equal(f.service.listSources()[0].status,'error');await f.service.scanSource(s.id,{paths:['0.png']});await f.service.waitForScans();assert.equal(f.service.listSources()[0].status,'error');assert.equal(f.service.listSources()[0].progress.status,'error');assert.equal(f.service.listImages().total,2);}finally{filesystem.opendir=original;}
});

test('removing a source waits for a foreground thumbnail publication and cleans its derived file',async t=>{
 const f=await fixture(t,{count:1}),s=await f.service.addSource(f.source);await f.service.waitForScans();const id=f.service.listImages().items[0].id,original=filesystem.rename;
 let release,entered;const gate=new Promise(r=>{release=r;}),atPublish=new Promise(r=>{entered=r;});
 filesystem.rename=async(...args)=>{if(String(args[1]).includes('gallery-thumbnails')){entered();await gate;}return original(...args);};
 try{
   const request=thumbnail(f.service,id).catch(error=>error);await atPublish;let removed=false;
   const deletion=f.service.handle({method:'DELETE',path:`/api/gallery/sources/${s.id}`}).then(value=>{removed=true;return value;});await delay(20);assert.equal(removed,false);release();await deletion;await request;
   assert.equal(f.service.listImages().total,0);assert.equal((await readdir(join(f.dataDir,'gallery-thumbnails'))).length,0);assert.deepEqual(await readFile(join(f.source,'0.png')),f.bytes);
 }finally{release();filesystem.rename=original;}
});

test('detail resolution cannot label old metadata ready after background replacement',async t=>{
 let entered,release,calls=0;const gate=new Promise(r=>{release=r;}),inResolver=new Promise(r=>{entered=r;});
 const f=await fixture(t,{count:1,resolveResources:async()=>{if(++calls===1){entered();await gate;}return[];}}),s=await f.service.addSource(f.source);await f.service.waitForPreparation();const id=f.service.listImages().items[0].id;
 await writeFile(join(f.source,'0.png'),await sharp({create:{width:64,height:24,channels:3,background:'#914522'}}).png().toBuffer());await f.service.scanSource(s.id);await f.service.waitForScans();
 const request=f.service.detail(id);await inResolver;await f.service.waitForPreparation();release();const result=await request;assert.equal(result.width,64);assert.equal(result.metadata.width,64);assert.equal(result.cacheState,'ready');assert.equal(calls,2);
});

test('automatic preparation coalesces per-image search progress and still publishes the final counts',async t=>{
 // Hold the throttle clock during the burst; this tests query frequency rather
 // than making assumptions about encoding speed on the machine running tests.
 const stamp=Date.now(),clock=t.mock.method(Date,'now',()=>stamp),original=DatabaseSync.prototype.prepare;
 let aggregates=0;
 t.mock.method(DatabaseSync.prototype,'prepare',function(sql){if(sql.includes('AS metadataReady'))aggregates++;return original.call(this,sql);});
 const f=await fixture(t,{count:32,delayMs:0});await f.service.addSource(f.source,{watch:false});await f.service.waitForScans();
 const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'),{readOnly:true});
 try{
   const pending=()=>db.prepare("SELECT COUNT(*) AS n FROM preparation WHERE metadata_state='pending' OR thumbnail_state='pending'").get().n+db.prepare('SELECT COUNT(*) AS n FROM gallery_search_queue').get().n;
   const deadline=performance.now()+10000;while(pending()&&performance.now()<deadline)await delay(10);
   assert.equal(pending(),0,'Background work must finish without a manual drain helper.');
   assert.ok(aggregates<=4,`Progress must not aggregate the library after each image; saw ${aggregates} aggregates for 32 images.`);
   clock.mock.restore();
   const publishedBy=performance.now()+2500;while(f.service.listSources()[0].progress.status!=='complete'&&performance.now()<publishedBy)await delay(20);
   const progress=f.service.listSources()[0].progress;assert.equal(progress.status,'complete');
   for(const name of ['metadata','thumbnails','search'])assert.deepEqual(progress[name],{completed:32,total:32,failed:0});
 }finally{clock.mock.restore();db.close();}
});

test('a deferred progress publication preserves pause and is cancelled when the source is removed',async t=>{
 const f=await fixture(t,{count:1,delayMs:0}),original=filesystem.rename;
 let release,entered;const gate=new Promise(resolve=>{release=resolve;}),publishing=new Promise(resolve=>{entered=resolve;});
 filesystem.rename=async(...args)=>{if(String(args[1]).includes('gallery-thumbnails')){entered();await gate;}return original(...args);};
 try{
   const s=await f.service.addSource(f.source,{watch:false});await publishing;await f.service.pauseSource(s.id);
   await delay(1100);assert.equal(f.service.listSources()[0].progress.status,'paused');
   const removed=f.service.handle({method:'DELETE',path:`/api/gallery/sources/${s.id}`});release();await removed;
   await delay(1100);assert.equal(f.service.listSources().length,0);
 }finally{release();filesystem.rename=original;}
});

test('a late metadata read failure wakes idle relation preparation and reaches a terminal result',async t=>{
 const f=await fixture(t,{count:1,delayMs:150}),open=filesystem.open;
 await f.service.addSource(f.source,{watch:false});await f.service.waitForScans();
 t.mock.method(filesystem,'open',async(file,...args)=>{
  if(String(file).startsWith(f.source))throw Object.assign(new Error('Fixture file is temporarily unreadable'),{code:'EACCES'});
  return open(file,...args);
 });
 // Let automatic scheduling finish; a manual waitForRelations would hide the
 // missing wake-up when metadata fails after the relation queue went idle.
 const deadline=performance.now()+4000;
 while(f.service.listSources()[0].progress.phase!=='complete'&&performance.now()<deadline)await delay(20);
 const p=f.service.listSources()[0].progress;
 assert.equal(p.phase,'complete');assert.equal(p.status,'error');
 assert.equal(p.metadata.failed,1);assert.equal(p.relations.pending,0);assert.equal(p.relations.failed,0);
});
