import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as filesystem} from 'node:fs';
import {join,relative,resolve,sep,isAbsolute} from 'node:path';
import {tmpdir} from 'node:os';
import {Worker} from 'node:worker_threads';
import {EventEmitter} from 'node:events';
import {PassThrough} from 'node:stream';
import {setTimeout as delay} from 'node:timers/promises';
import sharp from 'sharp';
import {createGalleryService} from '../backend/gallery.mjs';
import {createAssetMovesService} from '../backend/asset-moves.mjs';
import {createAssetDeletionsService} from '../backend/asset-deletions.mjs';

const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');

function deferred(){let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};}
async function deadline(promise,label){
  let timer;
  try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error(label)),2000);})]);}
  finally{clearTimeout(timer);}
}
async function fixture(t,{files=['one.png'],expectedCloseError=null,...options}={}){
  const dir=await filesystem.mkdtemp(join(tmpdir(),'awiw-gallery-shutdown-')),source=join(dir,'media'),dataDir=join(dir,'data');
  await filesystem.mkdir(source);
  const png=await sharp({create:{width:4,height:6,channels:3,background:'#527d61'}}).png().toBuffer();
  for(const name of files)await filesystem.writeFile(join(source,name),name.endsWith('.png')?png:Buffer.alloc(32));
  const service=await createGalleryService({dataDir,preparationDelayMs:60000,...options});
  const dependents=[];
  t.after(async()=>{
    for(const cleanup of dependents)await cleanup();
    try{await service.close();}catch(error){
      if(!expectedCloseError)throw error;
      assert.ok(error instanceof AggregateError&&error.errors.includes(expectedCloseError));
    }finally{
      const rel=relative(resolve(tmpdir()),resolve(dir));assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));
      await filesystem.rm(dir,{recursive:true,force:true});
    }
  });
  await service.addSource(source,{watch:false});await service.waitForScans();
  return{dir,service,source,dataDir,cleanup:work=>dependents.push(work)};
}

test('close terminates a blocked metadata worker before waiting for background preparation',async t=>{
  const f=await fixture(t),entered=deferred(),original=Worker.prototype.postMessage;
  let held;
  Worker.prototype.postMessage=function(message,...rest){held={worker:this,message,rest};entered.resolve();};
  const preparation=f.service.waitForPreparation();
  try{
    await deadline(entered.promise,'The metadata worker was not reached.');
    const first=f.service.close();assert.equal(f.service.close(),first);
    await deadline(first,'Gallery close waited for a worker it had not stopped.');
    await deadline(preparation,'Background preparation did not settle after worker termination.');
    const reopened=await createGalleryService({dataDir:f.dataDir,preparationDelayMs:60000});
    try{
      await reopened.waitForScans();assert.equal(reopened.listImages().total,1);
      const image=reopened.listImages().items[0];assert.equal(image.preparationStatus,'pending');
      assert.equal((await reopened.handle({method:'GET',path:'/api/gallery/preparation/issues'})).data.total,0);
    }finally{await reopened.close();}
  }finally{
    Worker.prototype.postMessage=original;
    // Release a still-live worker if the regression causes close to time out.
    if(held)try{original.call(held.worker,held.message,...held.rest);}catch{}
  }
});

test('stop cancels active video work and queued thumbnail consumers while leaving SQLite open',async t=>{
  const entered=deferred();let killed=0,spawns=0;
  function spawnProcess(){
    spawns++;const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.kill=()=>{killed++;queueMicrotask(()=>{child.stdout.end();child.stderr.end();child.emit('close',null);});return true;};
    entered.resolve();return child;
  }
  const f=await fixture(t,{files:['one.mp4','two.mp4','three.mp4','four.mp4'],videoProcessorOptions:{spawnProcess}});
  const items=f.service.listImages().items;
  const metadata=f.service.detail(items[0].id);const metadataResult=Promise.allSettled([metadata]);
  await deadline(entered.promise,'The video decoder was not reached.');
  const thumbnailAdmission=deferred(),original=filesystem.open;let admitted=0;
  filesystem.open=async function(file,...options){
    const opened=await original.call(this,file,...options);
    if(String(file).startsWith(f.source+sep)&&++admitted===2)thumbnailAdmission.resolve();
    return opened;
  };
  try{
    const thumbnails=items.map(item=>f.service.handle({method:'GET',path:`/api/gallery/images/${item.id}/thumbnail`}));
    const thumbnailResults=Promise.allSettled(thumbnails);
    await deadline(thumbnailAdmission.promise,'Two thumbnail jobs were not admitted.');await delay(5);
    // Two thumbnail jobs wait in the video processor, while the remaining two
    // wait for Gallery's active-thumbnail slots. All must reject on stop.
    const stopping=f.service.stop();assert.equal(f.service.stop(),stopping);
    await deadline(stopping,'Gallery stop did not cancel the active decoder.');
    const results=[...(await metadataResult),...(await thumbnailResults)];
    assert.ok(results.every(result=>result.status==='rejected'&&[409,503].includes(result.reason.statusCode)));
    assert.equal(killed,1);assert.equal(spawns,1);
    assert.equal(f.service.listImages().total,4);
    await assert.rejects(f.service.handle({method:'GET',path:'/api/gallery/images'}),error=>error.statusCode===503);
    await deadline(f.service.close(),'Gallery close did not finish after stop.');
  }finally{filesystem.open=original;}
});

test('close waits for a thumbnail request still performing cache admission',async t=>{
  const f=await fixture(t),item=f.service.listImages().items[0],entered=deferred(),release=deferred(),original=filesystem.lstat;
  filesystem.lstat=async function(file,...options){
    if(String(file).startsWith(join(f.dataDir,'gallery-thumbnails')+sep)&&String(file).endsWith('.webp')){entered.resolve();await release.promise;}
    return original.call(this,file,...options);
  };
  const thumbnail=f.service.handle({method:'GET',path:`/api/gallery/images/${item.id}/thumbnail`}),result=Promise.allSettled([thumbnail]);
  try{
    await deadline(entered.promise,'The thumbnail cache check was not reached.');
    let closed=false;const closing=f.service.close().then(()=>{closed=true;});
    await delay(20);assert.equal(closed,false);assert.equal(f.service.listImages().total,1);
    release.resolve();
    const [settled]=await result;assert.equal(settled.status,'rejected');assert.equal(settled.reason.statusCode,503);
    await deadline(closing,'Thumbnail cache admission did not drain before SQLite close.');
  }finally{release.resolve();filesystem.lstat=original;}
});

test('close waits for a foreground metadata descriptor opened before worker admission',async t=>{
  const f=await fixture(t),item=f.service.listImages().items[0],entered=deferred(),release=deferred(),original=filesystem.open;
  let descriptor;
  filesystem.open=async function(file,...options){
    const opened=await original.call(this,file,...options);
    if(String(file)===join(f.source,'one.png')){descriptor=opened;entered.resolve();await release.promise;}
    return opened;
  };
  const metadata=f.service.detail(item.id),result=Promise.allSettled([metadata]);
  try{
    await deadline(entered.promise,'The metadata file was not opened.');
    let closed=false;const closing=f.service.close().then(()=>{closed=true;});
    await delay(20);assert.equal(closed,false);assert.equal(f.service.listImages().total,1);
    assert.ok(descriptor.fd>=0);release.resolve();
    const [settled]=await result;assert.equal(settled.status,'rejected');assert.equal(settled.reason.statusCode,503);
    await deadline(closing,'Foreground metadata admission did not drain before SQLite close.');
    assert.equal(descriptor.fd,-1);
  }finally{release.resolve();filesystem.open=original;}
});

test('a decoder stop error is retained after admitted work drains and SQLite closes',async t=>{
  const entered=deferred(),cause=new Error('The decoder stop reported an error after releasing its process.');
  function spawnProcess(){
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.kill=()=>{
      child.stdout.end();child.stderr.end();child.emit('close',null);
      throw cause;
    };
    entered.resolve();return child;
  }
  const f=await fixture(t,{files:['one.mp4'],expectedCloseError:cause,videoProcessorOptions:{spawnProcess}}),item=f.service.listImages().items[0];
  const metadata=f.service.detail(item.id),result=Promise.allSettled([metadata]);
  await deadline(entered.promise,'The video decoder was not reached.');
  const stopping=f.service.stop();
  await assert.rejects(stopping,error=>error instanceof AggregateError&&error.errors.includes(cause));
  assert.equal(f.service.stop(),stopping);
  const closing=f.service.close();
  const [settled]=await deadline(result,'Metadata did not drain after the decoder stop error.');
  assert.equal(settled.status,'rejected');assert.equal(settled.reason.statusCode,503);
  await assert.rejects(deadline(closing,'Gallery skipped its request drain after a stop error.'),error=>error instanceof AggregateError&&error.cause===cause&&error.errors.includes(cause));
  assert.equal(f.service.close(),closing);
  assert.throws(()=>f.service.listImages(),/database is not open/i);
});

test('direct close waits for a move lease through index commit and rollback',async t=>{
  const f=await fixture(t,{files:['one.png','other.png']}),target=join(f.dir,'target');
  await filesystem.mkdir(target);const destination=await f.service.addSource(target,{watch:false});await f.service.waitForScans();
  const item=f.service.listImages({q:'one.png'}).items[0],unleased=f.service.listImages({q:'other.png'}).items[0];
  const before=f.service.getDeletionAsset(item.id),moved=join(target,'one.png');
  const release=await f.service.acquireAssetLease([item.id],{sourceIds:[destination.id]});
  try{
    await filesystem.rename(before.path,moved);await f.service.stop();
    let disposed=false;const closing=f.service.close().then(()=>{disposed=true;});
    await delay(20);assert.equal(disposed,false);
    await assert.rejects(f.service.acquireAssetLease([item.id]),error=>error.statusCode===503);
    assert.throws(()=>f.service.getDeletionAsset(unleased.id),error=>error.statusCode===503);
    const committed=await f.service.commitMove({id:item.id,operationId:'stop-move',sourceId:destination.id,path:moved,previousPath:before.path,signature:signature(await filesystem.lstat(moved,{bigint:true}))});
    assert.equal(f.service.getDeletionAsset(item.id).path,moved);assert.deepEqual(f.service.getMoveReceipt('stop-move'),committed);
    await filesystem.rename(moved,before.path);
    const rolledBack=await f.service.commitMove({id:item.id,operationId:'stop-rollback',sourceId:before.sourceId,path:before.path,previousPath:moved,signature:signature(await filesystem.lstat(before.path,{bigint:true}))});
    assert.equal(f.service.getDeletionAsset(item.id).path,before.path);assert.deepEqual(f.service.getMoveReceipt('stop-rollback'),rolledBack);
    assert.equal(disposed,false);release();
    await deadline(closing,'Gallery closed before the leased move/rollback completed.');
    await assert.rejects(filesystem.stat(moved),{code:'ENOENT'});assert.ok((await filesystem.stat(before.path)).isFile());
    assert.throws(()=>f.service.getMoveReceipt('stop-move'),error=>error.statusCode===503);
  }finally{release();}
});

for(const rollback of [false,true])test(`accepted Gallery move ${rollback?'rolls back':'commits'} after stop follows filesystem removal`,async t=>{
  const f=await fixture(t),item=f.service.listImages().items[0],original=join(f.source,item.file),target=join(f.dir,'target'),entered=deferred(),resume=deferred();
  await filesystem.mkdir(target);const destination=await f.service.addSource(target,{watch:false});await f.service.waitForScans();
  let deferredRemoval=false;
  const moves=await createAssetMovesService({dataDir:f.dataDir,gallery:f.service,io:{...filesystem,async unlink(file){
    await filesystem.unlink(file);
    if(file===original&&!deferredRemoval){deferredRemoval=true;entered.resolve();await resume.promise;if(rollback)throw new Error('The file removal reported an error after finishing.');}
  }}});
  f.cleanup(()=>moves.close());
  const {review}=await moves.review({items:[{kind:'image',assetId:item.id}],destination:{sourceId:destination.id}});
  const applying=moves.apply({reviewId:review.id,nonce:review.nonce});
  try{
    await deadline(entered.promise,'The accepted move did not remove its original.');
    await f.service.stop();await assert.rejects(f.service.acquireAssetLease([item.id]),error=>error.statusCode===503);resume.resolve();
    const result=await deadline(applying,'The accepted move did not settle after Gallery stop.');
    assert.equal(result.operation.status,rollback?'failed':'completed',JSON.stringify(result));
    assert.equal(result.operation.items[0].status,rollback?'failed':'completed');
    const indexed=f.service.listImages().items[0];assert.equal(indexed.id,item.id);assert.equal(indexed.availability,'available');
    const expectedPath=rollback?original:join(target,item.file);
    // The lease has been released, so inspect the persistent catalog through its
    // read-only query and receipt rather than admitting another file operation.
    assert.equal(indexed.sourceId,rollback?f.service.listSources().find(source=>source.path===f.source).id:destination.id);
    const receiptId=review.id+(rollback?':rollback:0':':0'),receipt=f.service.getMoveReceipt(receiptId);
    assert.equal(receipt.path,expectedPath);assert.equal(receipt.availability,'available');
    const currentSignature=signature(await filesystem.lstat(expectedPath,{bigint:true}));
    const reopened=await createGalleryService({dataDir:f.dataDir,preparationDelayMs:60000});
    try{
      const record=reopened.getDeletionAsset(item.id);assert.equal(record.path,expectedPath);assert.equal(record.signature,currentSignature);
      await reopened.waitForScans();
    }finally{await reopened.close();}
    await assert.rejects(filesystem.stat(rollback?join(target,item.file):original),{code:'ENOENT'});
    if(rollback)assert.ok(!result.operation.items[0].error.includes('index could not be refreshed'));
  }finally{resume.resolve();await applying.catch(()=>{});}
});

for(const deleteMetadata of [false,true])test(`accepted Gallery deletion ${deleteMetadata?'purges':'retains'} its record after stop follows unlink`,async t=>{
  const f=await fixture(t,{files:['one.png','other.png']}),item=f.service.listImages({q:'one.png'}).items[0],entered=deferred(),resume=deferred();
  const deletions=await createAssetDeletionsService({dataDir:f.dataDir,gallery:f.service,async removeFile(file,options){
    await options.validate();await filesystem.unlink(file);entered.resolve();await resume.promise;
  }});
  f.cleanup(()=>deletions.close());
  const {review}=await deletions.review({items:[{kind:'image',assetId:item.id}],deleteMetadata});
  const applying=deletions.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'});
  try{
    await deadline(entered.promise,'The accepted deletion did not unlink its original.');
    await f.service.stop();await assert.rejects(f.service.acquireDeletionLease(item.id),error=>error.statusCode===503);resume.resolve();
    const result=await deadline(applying,'The accepted deletion did not settle after Gallery stop.');
    assert.equal(result.operation.status,'completed',JSON.stringify(result));assert.equal(result.assets[0].recordRemoved,deleteMetadata);
    const receipt=f.service.getDeletionReceipt(review.id+':0');assert.equal(receipt.recordRemoved,deleteMetadata);
    const stored=f.service.listImages().items.find(record=>record.id===item.id);
    if(deleteMetadata)assert.equal(stored,undefined);else assert.equal(stored.availability,'missing');
    await assert.rejects(filesystem.stat(join(f.source,item.file)),{code:'ENOENT'});
  }finally{resume.resolve();await applying.catch(()=>{});}
});
