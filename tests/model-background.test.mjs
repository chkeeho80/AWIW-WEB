import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {syncBuiltinESMExports} from 'node:module';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import {setTimeout as delay} from 'node:timers/promises';
import {createLibrary} from '../backend/library.mjs';
async function until(read, accept) {const end=Date.now()+15000;while(Date.now()<end){const value=await read();if(accept(value))return value;await delay(5);}assert.fail('Background operation timed out');}
async function fixture(t) {
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-model-background-')),folder=path.join(root,'My assets 7'),dataDir=path.join(root,'state');await fs.mkdir(folder);
  let library=await createLibrary({dataDir});
  t.after(async()=>{await library.close();assert.ok(path.basename(root).startsWith('awiw-model-background-')&&path.dirname(root)===path.resolve(os.tmpdir()));await fs.rm(root,{recursive:true,force:true});});
  return {root,folder,dataDir,get library(){return library;},restart:async()=>{await library.close();library=await createLibrary({dataDir});}};
}
async function model(file,title='Sample') {const header=Buffer.from(JSON.stringify({__metadata__:{'modelspec.title':title},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}}));const length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));await fs.writeFile(file,Buffer.concat([length,header,Buffer.from([3,7])]));}
async function picture(file,background='#8844aa') {await sharp({create:{width:100,height:160,channels:3,background}}).png().toFile(file);}
async function scan(library,id,options) {await library.scanSource(id,options);return until(()=>library.listSources().find(s=>s.id===id),s=>s.status!=='scanning');}

test('unchanged model content is not reopened; sidecars refresh metadata but preserve computed hashes',async t=>{
  const f=await fixture(t),file=path.join(f.folder,'arbitrary.safetensors');await model(file);const source=await f.library.addSource(f.folder);await scan(f.library,source.id);
  const id=f.library.listModels().items[0].id;await f.library.hashModel(id);const hashed=await until(()=>f.library.getModel(id),m=>m.hashStatus==='ready');
  const original=fs.open;let modelOpens=0;fs.open=async(filePath,...args)=>{if(path.resolve(filePath)===file)modelOpens++;return original(filePath,...args);};syncBuiltinESMExports();
  try {
    const unchanged=await scan(f.library,source.id);assert.equal(modelOpens,0);assert.equal(unchanged.progress.unchanged,1);assert.equal(unchanged.progress.indexed,1);assert.equal(unchanged.progress.total,1);
    await fs.writeFile(path.join(f.folder,'arbitrary.metadata.json'),JSON.stringify({versionName:'Changed companion',baseModel:'SDXL'}));
    const changed=await scan(f.library,source.id);assert.equal(changed.progress.updated,1);assert.ok(modelOpens>0);assert.equal(f.library.getModel(id).metadataSummary.version,'Changed companion');assert.equal(f.library.getModel(id).hash,hashed.hash);
    modelOpens=0;await scan(f.library,source.id);assert.equal(modelOpens,0);
    await fs.unlink(path.join(f.folder,'arbitrary.metadata.json'));await scan(f.library,source.id);assert.equal(f.library.getModel(id).metadataSummary.title,'Sample');assert.equal(f.library.getModel(id).hash,hashed.hash);
  }finally{fs.open=original;syncBuiltinESMExports();}
});

test('WebP preview survives restart, scan, source unavailability and updates only when replacement is ready',async t=>{
  const f=await fixture(t),file=path.join(f.folder,'item.safetensors'),preview=path.join(f.folder,'item.png');await model(file);await picture(preview);
  const source=await f.library.addSource(f.folder);await scan(f.library,source.id);const old=f.library.listModels().items[0];assert.equal(old.hasCachedPreview,true);
  let cached=await f.library.previewFile(old.id);assert.equal(cached.mime,'image/webp');const oldBytes=await cached.handle.readFile();await cached.handle.close();assert.equal((await sharp(oldBytes).metadata()).format,'webp');
  const original=await f.library.previewFile(old.id,{original:true});assert.equal(original.mime,'image/png');await original.handle.close();
  await f.restart();await f.library.scanSource(source.id);const during=f.library.getModel(old.id);assert.equal(during.availability,'available');assert.equal(during.hasPreview,true);assert.equal(during.refreshState,'refreshing');cached=await f.library.previewFile(old.id);assert.equal(cached.cached,true);await cached.handle.close();await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');
  const moved=path.join(f.root,'temporarily detached');await fs.rename(f.folder,moved);const failed=await scan(f.library,source.id);assert.equal(failed.status,'error');assert.equal(f.library.getModel(old.id).availability,'unverified');assert.equal(f.library.getModel(old.id).hasPreview,true);cached=await f.library.previewFile(old.id);assert.deepEqual(await cached.handle.readFile(),oldBytes);await cached.handle.close();
  await fs.rename(moved,f.folder);await picture(preview,'#00cc88');await scan(f.library,source.id);const changed=f.library.getModel(old.id);assert.notEqual(changed.previewRevision,old.previewRevision);cached=await f.library.previewFile(old.id);assert.notDeepEqual(await cached.handle.readFile(),oldBytes);await cached.handle.close();
});

test('targeted watch scans touch only the named file or companion directory; partial success does not clear a source error',async t=>{
  const f=await fixture(t);await fs.mkdir(path.join(f.folder,'nested'));
  await model(path.join(f.folder,'first.safetensors'));await model(path.join(f.folder,'nested','second.safetensors'));await fs.mkdir(path.join(f.folder,'folder.v2'));await model(path.join(f.folder,'folder.v2','fourth.safetensors'));
  const source=await f.library.addSource(f.folder);await scan(f.library,source.id);const first=f.library.listModels().items.find(m=>m.file==='first.safetensors');
  await model(path.join(f.folder,'third.safetensors'));
  let result=await scan(f.library,source.id,{paths:['third.safetensors']});assert.equal(result.progress.total,1);assert.equal(result.progress.added,1);assert.equal(f.library.listModels().total,4);
  await fs.writeFile(path.join(f.folder,'first.metadata.json'),JSON.stringify({versionName:'Sidecar event'}));result=await scan(f.library,source.id,{paths:['first.metadata.json']});assert.equal(result.progress.total,2);assert.equal(f.library.getModel(first.id).metadataSummary.version,'Sidecar event');
  await fs.unlink(path.join(f.folder,'nested','second.safetensors'));result=await scan(f.library,source.id,{paths:[path.join('nested','second.safetensors')]});assert.equal(result.progress.missing,1);assert.equal(f.library.listModels({status:'available'}).total,3);
  await fs.rename(path.join(f.folder,'folder.v2'),path.join(f.root,'detached'));result=await scan(f.library,source.id,{paths:['folder.v2']});assert.equal(result.progress.missing,1);assert.equal(f.library.listModels({status:'available'}).total,2);
  const db=new DatabaseSync(path.join(f.dataDir,'library.sqlite3'));db.prepare("UPDATE sources SET status='error',error='Full traversal failed' WHERE id=?").run(source.id);db.close();
  result=await scan(f.library,source.id,{paths:['first.safetensors']});assert.equal(result.status,'error');assert.equal(result.error,'Full traversal failed');await scan(f.library,source.id);assert.equal(f.library.listSources()[0].status,'ready');
  await assert.rejects(f.library.scanSource(source.id,{paths:['../outside']}),e=>e.statusCode===400);
});

test('pause keeps prepared rows, restart preserves user pause, resume reuses completed metadata',async t=>{
  const f=await fixture(t);for(let i=0;i<80;i++)await model(path.join(f.folder,`asset-${i}.safetensors`));
  const source=await f.library.addSource(f.folder);await f.library.scanSource(source.id);
  await until(()=>f.library.listModels().total,count=>count>=3);
  const paused=await f.library.pauseScan(source.id),count=f.library.listModels().total;assert.equal(paused.progress.status,'paused');assert.ok(count>=3&&count<80);assert.ok(f.library.listModels().items.every(m=>m.availability==='available'));
  await f.restart();f.library.reconcileSources({delay:0});await delay(30);assert.equal(f.library.listSources()[0].status,'paused');assert.equal(f.library.listModels().total,count);
  await f.library.resumeScan(source.id);const complete=await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');assert.equal(complete.status,'ready');assert.equal(complete.progress.total,80);assert.ok(complete.progress.unchanged>=count);assert.equal(f.library.listModels().total,80);
});

test('startup reconciliation returns cached rows immediately then discovers offline changes; empty installations stay empty',async t=>{
  const f=await fixture(t);f.library.reconcileSources({delay:0});await delay(10);assert.equal(f.library.listSources().length,0);
  await model(path.join(f.folder,'existing.safetensors'));const source=await f.library.addSource(f.folder);await scan(f.library,source.id);const previous=f.library.listModels().items[0];
  await f.restart();await model(path.join(f.folder,'offline-new.safetensors'));f.library.reconcileSources({delay:20});assert.equal(f.library.listModels().total,1);assert.equal(f.library.getModel(previous.id).availability,'available');
  await until(()=>f.library.listModels().total,count=>count===2);const done=await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');assert.equal(done.progress.unchanged,1);assert.equal(done.progress.added,1);
});

test('delayed startup reconciliation does not rescan a newly registered and already scanned source',async t=>{
  const f=await fixture(t);await model(path.join(f.folder,'fresh.safetensors'));
  f.library.reconcileSources({delay:250});
  const source=await f.library.addSource(f.folder),completed=await scan(f.library,source.id);
  await delay(300);await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');
  const current=f.library.listSources()[0];assert.equal(current.lastScanAt,completed.lastScanAt,'The startup timer must not adopt folders registered after startup.');assert.equal(current.progress.startedAt,completed.progress.startedAt);
  const release=f.library.acquireSourceLease([source.id]);release();
});

test('delayed startup reconciliation yields to an explicit scan performed after scheduling',async t=>{
  const f=await fixture(t);await model(path.join(f.folder,'existing.safetensors'));const source=await f.library.addSource(f.folder);await scan(f.library,source.id);
  f.library.reconcileSources({delay:250});
  const completed=await scan(f.library,source.id);
  await delay(300);await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');
  const current=f.library.listSources()[0];assert.equal(current.lastScanAt,completed.lastScanAt,'A newer explicit scan supersedes the startup checkpoint.');assert.equal(current.progress.startedAt,completed.progress.startedAt);
});
