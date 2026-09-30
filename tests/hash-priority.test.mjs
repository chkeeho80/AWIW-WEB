import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs,appendFileSync} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {Readable} from 'node:stream';
import {setTimeout as pause} from 'node:timers/promises';
import {createLibrary} from '../backend/library.mjs';
import {computeModelHashes,HASH_PROFILE_VERSION,SHA256_PROFILE_VERSION} from '../backend/model-hashing.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
async function until(read,predicate,message='The operation did not finish'){
 const start=Date.now();while(Date.now()-start<10000){const value=read();if(predicate(value))return value;await pause(5);}assert.fail(message);
}
async function fixture(t){
 const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-hash-priority-')),folder=path.join(root,'models'),dataDir=path.join(root,'data'),file=path.join(folder,'priority.ckpt');
 await fs.mkdir(folder);const bytes=Buffer.alloc(4*1024*1024+31,0x76);await fs.writeFile(file,bytes);const library=await createLibrary({dataDir});
 t.after(async()=>{await library.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));assert.ok(relative&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&path.basename(root).startsWith('awiw-hash-priority-'));await fs.rm(root,{recursive:true,force:true});});
 const source=await library.addSource(folder);await library.scanSource(source.id);await until(()=>library.listSources()[0],value=>value.status==='ready'&&!library.isSourceBusy(source.id));
 const id=library.listModels().items[0].id;
 const hash=async options=>{await library.hashModel(id,options);return library.waitForHash(id);};
 const idle=()=>until(()=>library.canStartBackgroundHash(),Boolean,'The foreground cooldown did not finish');
 return{root,folder,file,bytes,source,id,library,hash,idle};
}

test('SHA-only hashing uses a native SHA pass without reading the safetensors header or calculating auxiliary digests',async()=>{
 const bytes=Buffer.from('native SHA input with an intentionally invalid safetensors header'),progress=[];let streams=0;
 const handle={createReadStream(){streams++;return Readable.from([bytes.subarray(0,11),bytes.subarray(11)]);},read(){assert.fail('SHA-only hashing must not inspect the tensor header');}};
 const result=await computeModelHashes(handle,{extension:'.safetensors',profile:'sha256',total:bytes.length,onProgress:value=>progress.push(value)}),digest=sha(bytes).toUpperCase();
 assert.equal(streams,1);assert.equal(result.bytesRead,bytes.length);assert.equal(result.profileVersion,SHA256_PROFILE_VERSION);
 assert.deepEqual(result.hashes.map(({algorithm,digest})=>({algorithm,digest})),[{algorithm:'SHA256',digest},{algorithm:'AutoV2',digest:digest.slice(0,10)},{algorithm:'SHA256_12',digest:digest.slice(0,12)}]);
 assert.ok(result.hashes.every(item=>item.status==='ready'&&item.source==='computed'));assert.deepEqual(progress.at(-1),{completed:bytes.length,total:bytes.length});
});

test('the SHA profile can upgrade to full and verified full hashes satisfy either profile without another file stream',async t=>{
 const f=await fixture(t),initial=f.library.getModel(f.id),quick=await f.hash({profile:'sha256'});
 assert.equal(quick.hash,sha(f.bytes));assert.equal(quick.hashProfileVersion,SHA256_PROFILE_VERSION);assert.equal(quick.hashEnrichment.status,'pending');assert.equal(quick.fileRevision,initial.fileRevision);assert.equal(quick.hashes.length,3);
 const full=await f.hash({profile:'full'});assert.equal(full.hashProfileVersion,HASH_PROFILE_VERSION);assert.equal(full.hashEnrichment.status,'complete');assert.equal(full.hashes.length,8);assert.equal(full.hash,quick.hash);
 const opened=await fs.open(f.file),prototype=Object.getPrototypeOf(opened),original=prototype.createReadStream;await opened.close();let streams=0;
 prototype.createReadStream=function(...args){streams++;return original.apply(this,args);};
 try{assert.equal((await f.hash({profile:'sha256'})).hashProfileVersion,HASH_PROFILE_VERSION);assert.equal((await f.hash()).hash,full.hash);}finally{prototype.createReadStream=original;}
 assert.equal(streams,0,'A validated profile cache must not reread model bytes');assert.deepEqual(await fs.readFile(f.file),f.bytes);
});

test('background enrichment keeps SHA usable, reports its separate failure, and waitForHash waits for lease release',async t=>{
 const f=await fixture(t),quick=await f.hash({profile:'sha256'});await f.idle();const events=[];
 f.library.subscribe(event=>{if(event.type==='hash-finished')events.push({...event,busy:f.library.isSourceBusy(f.source.id,{includeBackground:true})});});
 const started=await f.library.hashModel(f.id,{profile:'full',priority:'background',onProgress:value=>{if(value.completed>0)throw new Error('Auxiliary digest fixture failure');}});
 assert.equal(started.hashStatus,'ready');assert.equal(started.hash,quick.hash);assert.equal(started.hashEnrichment.status,'running');assert.equal(f.library.isSourceBusy(f.source.id),false);assert.equal(f.library.isSourceBusy(f.source.id,{includeBackground:true}),true);assert.equal(f.library.isForegroundBusy(),false);assert.equal(f.library.canStartBackgroundHash(),false);
 const failed=await f.library.waitForHash(f.id);assert.equal(failed.hashStatus,'ready');assert.equal(failed.availability,'available');assert.equal(failed.hash,quick.hash);assert.deepEqual(failed.hashes,quick.hashes);assert.equal(failed.hashEnrichment.status,'error');assert.match(failed.hashEnrichment.error,/Auxiliary digest/);assert.equal(events.at(-1).busy,false);assert.equal(events.at(-1).priority,'background');assert.equal(events.at(-1).modelId,f.id);
 await f.library.hashModel(f.id,{profile:'full',priority:'background'});const complete=await f.library.waitForHash(f.id);assert.equal(complete.hashEnrichment.status,'complete');assert.equal(complete.hash,quick.hash);assert.equal(f.library.isSourceBusy(f.source.id,{includeBackground:true}),false);
});

test('a new scan interrupts background enrichment instead of returning a source-busy conflict',async t=>{
 const f=await fixture(t),quick=await f.hash({profile:'sha256'});await f.idle();let reached;const firstChunk=new Promise(resolve=>reached=resolve);
 await f.library.hashModel(f.id,{profile:'full',priority:'background',onProgress:value=>{if(value.completed>0)reached();}});await firstChunk;
 const starting=await f.library.scanSource(f.source.id);assert.equal(starting.status,'scanning');assert.equal(f.library.isForegroundBusy(),true);assert.equal(f.library.canStartBackgroundHash(),false);
 const interrupted=await f.library.waitForHash(f.id);assert.equal(interrupted.hash,quick.hash);assert.equal(interrupted.hashStatus,'ready');assert.equal(interrupted.hashEnrichment.status,'pending');
 await until(()=>f.library.listSources()[0],value=>value.status==='ready'&&!f.library.isSourceBusy(f.source.id));assert.equal(f.library.getModel(f.id).hash,quick.hash);assert.deepEqual(await fs.readFile(f.file),f.bytes);
});

test('folder removal and foreground hashing can preempt background work and preserve originals',async t=>{
 const f=await fixture(t);await f.hash({profile:'sha256'});await f.idle();const controller=new AbortController();
 await f.library.hashModel(f.id,{profile:'full',priority:'background',signal:controller.signal});
 const foreground=await f.library.hashModel(f.id,{profile:'sha256'});assert.equal(foreground.hashStatus,'hashing');const quick=await f.library.waitForHash(f.id);assert.equal(quick.hash,sha(f.bytes));assert.equal(quick.hashProfileVersion,SHA256_PROFILE_VERSION);
 await f.idle();await f.library.hashModel(f.id,{profile:'full',priority:'background'});assert.equal(await f.library.removeSource(f.source.id),true);assert.equal(f.library.getModel(f.id),null);assert.deepEqual(await fs.readFile(f.file),f.bytes);assert.equal(f.library.isForegroundBusy(),false);
});

test('background cancellation restores pending SHA state while a file change invalidates it',async t=>{
 const f=await fixture(t),quick=await f.hash({profile:'sha256'});await f.idle();const controller=new AbortController();
 await f.library.hashModel(f.id,{profile:'full',priority:'background',signal:controller.signal,onProgress:value=>{if(value.completed>0)controller.abort();}});const aborted=await f.library.waitForHash(f.id);
 assert.equal(aborted.hash,quick.hash);assert.deepEqual(aborted.hashes,quick.hashes);assert.equal(aborted.hashEnrichment.status,'pending');assert.equal(aborted.hashStatus,'ready');assert.equal(f.library.isSourceBusy(f.source.id,{includeBackground:true}),false);
 let changed=false;await f.library.hashModel(f.id,{profile:'full',priority:'background',onProgress:value=>{if(value.completed>0&&!changed){changed=true;appendFileSync(f.file,' changed externally');}}});const stale=await f.library.waitForHash(f.id);
 assert.equal(stale.hash,'');assert.equal(stale.hashStatus,'error');assert.equal(stale.availability,'unverified');assert.equal(stale.hashEnrichment.status,'unavailable');assert.deepEqual(await fs.readFile(f.file),Buffer.concat([f.bytes,Buffer.from(' changed externally')]));
});

test('only one background hash starts globally and foreground file leases take priority',async t=>{
 const f=await fixture(t);await f.hash({profile:'sha256'});
 const secondFolder=path.join(f.root,'second-models');await fs.mkdir(secondFolder);await fs.writeFile(path.join(secondFolder,'second.ckpt'),f.bytes);const secondSource=await f.library.addSource(secondFolder);await f.library.scanSource(secondSource.id);
 await until(()=>f.library.listSources().find(source=>source.id===secondSource.id),value=>value.status==='ready'&&!f.library.isSourceBusy(secondSource.id));
 const second=f.library.listModels({sourceId:secondSource.id}).items[0];await f.library.hashModel(second.id,{profile:'sha256'});await f.library.waitForHash(second.id);await f.idle();
 await f.library.hashModel(f.id,{profile:'full',priority:'background'});await assert.rejects(f.library.hashModel(second.id,{profile:'full',priority:'background'}),error=>error.statusCode===409);
 await f.library.yieldBackgroundHashes();assert.equal(f.library.isSourceBusy(f.source.id,{includeBackground:true}),false);assert.equal(f.library.canStartBackgroundHash(),false,'A foreground request establishes a quiet period');
 const release=f.library.acquireSourceLease([secondSource.id]);assert.equal(f.library.isForegroundBusy(),true);await assert.rejects(f.library.hashModel(f.id,{priority:'background'}),error=>error.statusCode===409);release();assert.equal(f.library.isForegroundBusy(),false);
});

test('closing during background enrichment keeps the verified SHA cache usable after restart',async t=>{
 const f=await fixture(t),quick=await f.hash({profile:'sha256'});await f.idle();let reached;const firstChunk=new Promise(resolve=>reached=resolve);
 await f.library.hashModel(f.id,{profile:'full',priority:'background',onProgress:value=>{if(value.completed>0)reached();}});await firstChunk;await f.library.close();
 const reopened=await createLibrary({dataDir:path.join(f.root,'data')});
 try{const restored=reopened.getModel(f.id);assert.equal(restored.hash,quick.hash);assert.deepEqual(restored.hashes,quick.hashes);assert.equal(restored.hashStatus,'ready');assert.equal(restored.hashEnrichment.status,'pending');assert.equal(restored.availability,'available');assert.equal(reopened.listSources()[0].status,'ready');assert.deepEqual(await fs.readFile(f.file),f.bytes);}finally{await reopened.close();}
});
