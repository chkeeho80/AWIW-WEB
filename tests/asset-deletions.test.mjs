import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createAssetDeletionsService} from '../backend/asset-deletions.mjs';

async function setup(t,options={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-delete-service-')),root=path.join(dir,'assets');await fs.mkdir(root);
  const file=path.join(root,'model.safetensors');await fs.writeFile(file,'reviewed model');
  const stat=await fs.lstat(file,{bigint:true}),signature=[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
  const asset={id:'asset',kind:'model',name:'model',path:file,root,sourceId:'source',availability:'available',signature};
  const receipts=new Map(),commits=[],events=[],modes=[];let locked=false,removed=0,time=Date.now();
  const library={getDeletionAsset(id){assert.equal(id,'asset');return {...asset};},async acquireDeletionLease(){if(locked)throw Object.assign(new Error('busy'),{statusCode:409});locked=true;return()=>{locked=false;};},getDeletionReceipt:id=>receipts.get(id),async commitDeletion(input){assert.equal(locked,true);await assert.rejects(fs.stat(file),{code:'ENOENT'});commits.push(input);if(options.commitFails||(options.commitPurgeFails&&input.deleteMetadata))throw new Error('database blocked');const result={id:'asset',kind:'model',recordRemoved:input.deleteMetadata,availability:'missing'};receipts.set(input.operationId,result);return result;}};
  const settings={dataDir:path.join(dir,'data'),library,gallery:library,clock:()=>time,onActivity:e=>events.push(e),removeFile:async(file,opts)=>{removed++;modes.push(opts.mode);await opts.validate();if(options.removeFails)throw new Error('file locked');await fs.unlink(file);}};
  let service=await createAssetDeletionsService(settings);t.after(async()=>{await service.close();await fs.rm(dir,{recursive:true,force:true});});
  return{asset,root,file,commits,events,modes,removed:()=>removed,service,advance:ms=>time+=ms,async restart(){await service.close();service=await createAssetDeletionsService(settings);return service;}};
}
test('review does not delete; final apply binds checkbox and is idempotent',async t=>{
  const x=await setup(t),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:true});
  assert.equal(x.removed(),0);assert.equal(review.files.length,1);assert.equal(review.deleteMetadata,true);
  await assert.rejects(x.service.apply({reviewId:review.id,nonce:'0'.repeat(64)}),{statusCode:403});
  assert.equal(x.removed(),0);
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce,deleteMetadata:false});
  assert.equal(result.operation.status,'completed');assert.equal(result.asset.recordRemoved,true);assert.equal(x.commits[0].deleteMetadata,true);
  const afterRestart=await x.restart();await afterRestart.apply({reviewId:review.id,nonce:review.nonce});assert.equal(x.removed(),1);
});
test('retains metadata by explicit checkbox choice and leaves companion files alone',async t=>{
  const x=await setup(t),companion=path.join(x.root,'model.metadata.json');await fs.writeFile(companion,'{"saved":true}');
  const {review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:false});
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce});assert.equal(result.asset.recordRemoved,false);assert.equal(await fs.readFile(companion,'utf8'),'{"saved":true}');
});
test('replaced file after review is never deleted',async t=>{
  const x=await setup(t),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:true});
  await fs.writeFile(x.file,'changed externally');await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce}),{statusCode:409});assert.equal(x.removed(),0);assert.equal(x.commits.length,0);
});
test('expired confirmation requires a fresh review',async t=>{
  const x=await setup(t),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:false});x.advance(600001);
  await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce}),{statusCode:409});assert.equal(x.removed(),0);
});
test('OS deletion failure keeps the file and never purges records',async t=>{
  const x=await setup(t,{removeFails:true}),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:true});
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce});assert.equal(result.operation.status,'failed');assert.equal(x.commits.length,0);await fs.stat(x.file);
});
test('database failure after removing file is partial, not successful',async t=>{
  const x=await setup(t,{commitFails:true}),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:true});
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce});assert.equal(result.operation.status,'partial');assert.match(result.operation.error,/database blocked/);assert.equal(x.commits.at(-1).deleteMetadata,false);
});
test('rejects missing choice, unknown kind and out-of-root file',async t=>{
  const x=await setup(t);await assert.rejects(x.service.review({mode:'recycle',kind:'model',assetId:'asset'}),{statusCode:400});await assert.rejects(x.service.review({kind:'other',assetId:'asset',deleteMetadata:false}),{statusCode:400});
  x.asset.root=path.join(x.root,'unrelated');await assert.rejects(x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:false}),{statusCode:409});assert.equal(x.removed(),0);
});
test('redirected parent is rejected before final deletion',async t=>{
  const x=await setup(t),{review}=await x.service.review({mode:'recycle',kind:'model',assetId:'asset',deleteMetadata:false});
  const moved=x.root+'-moved';await fs.rename(x.root,moved);await fs.symlink(moved,x.root,process.platform==='win32'?'junction':'dir');
  await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce}),{statusCode:409});assert.equal(x.removed(),0);await fs.unlink(x.root);
});
test('final confirmation cannot change the reviewed deletion method',async t=>{
  const x=await setup(t),{review}=await x.service.review({mode:'permanent',kind:'model',assetId:'asset',deleteMetadata:false});
  assert.equal(review.mode,'permanent');await x.service.apply({reviewId:review.id,nonce:review.nonce,mode:'recycle'});assert.deepEqual(x.modes,['permanent']);
});

test('restart preserves partial result when metadata purge fell back to retention',async t=>{
  const x=await setup(t,{commitPurgeFails:true}),{review}=await x.service.review({mode:'permanent',kind:'model',assetId:'asset',deleteMetadata:true});
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce});assert.equal(result.operation.status,'partial');assert.equal(result.asset.recordRemoved,false);
  const db=new DatabaseSync(path.join(path.dirname(x.root),'data','asset-deletions.sqlite3'));
  const payload=JSON.parse(db.prepare('SELECT payload FROM deletions WHERE id=?').get(review.id).payload);payload.status='applying';db.prepare('UPDATE deletions SET payload=? WHERE id=?').run(JSON.stringify(payload),review.id);db.close();
  const restarted=await x.restart(),recovered=await restarted.apply({reviewId:review.id,nonce:review.nonce});assert.equal(recovered.operation.status,'partial');assert.equal(recovered.asset.recordRemoved,false);assert.equal(x.removed(),1);
});

const fileSignature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
async function videoBatch(t,{refresh=true}={}){
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-delete-video-review-'));
  const root=path.join(dir,'videos');await fs.mkdir(root);
  const rootStat=await fs.lstat(root,{bigint:true}),rootIdentity=[rootStat.dev,rootStat.ino].map(String).join(':');
  const assets=new Map(),refreshes=[],removals=[],commits=[];let leased=false;
  for(const id of ['film-one','film-two','unselected']){
    const file=path.join(root,id+'.mp4');await fs.writeFile(file,'isolated Director video fixture: '+id);
    const stat=await fs.lstat(file,{bigint:true});
    // Indexed content, path and identity still match; only the recorded ctime is old.
    const staleSignature=[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs-1n].map(String).join(':');
    assets.set(id,{id,kind:'image',name:id+'.mp4',path:file,root,rootIdentity,sourceId:'video-source',availability:'available',signature:staleSignature});
  }
  const provider={
    getDeletionAsset(id){const asset=assets.get(id);assert.ok(asset);return {...asset};},
    async acquireAssetLease(ids){assert.equal(leased,false);assert.deepEqual(ids,['film-one','film-two']);leased=true;return()=>{leased=false;};},
    async commitDeletion(input){assert.equal(leased,true);await assert.rejects(fs.stat(assets.get(input.id).path),{code:'ENOENT'});commits.push(input);return{id:input.id,kind:'image',recordRemoved:input.deleteMetadata,availability:'missing'};},
  };
  if(refresh)provider.refreshDeletionAsset=async id=>{
    assert.equal(leased,true,'metadata refresh must hold the selected source lease');refreshes.push(id);
    const asset=assets.get(id),stat=await fs.lstat(asset.path,{bigint:true});asset.signature=fileSignature(stat);
    return {...asset};
  };
  const service=await createAssetDeletionsService({dataDir:path.join(dir,'data'),library:provider,gallery:provider,
    removeFile:async(file,options)=>{removals.push(file);await options.validate();await fs.unlink(file);},
  });
  t.after(async()=>{await service.close();await fs.rm(dir,{recursive:true,force:true});});
  return{dir,root,assets,provider,service,refreshes,removals,commits,
    request:{items:[{kind:'image',assetId:'film-one'},{kind:'image',assetId:'film-two'}],deleteMetadata:true},
  };
}

test('bulk video review refreshes only the selected stale indexed files under lease',async t=>{
  const x=await videoBatch(t),unselected=x.assets.get('unselected').signature;
  const {review}=await x.service.review(x.request);
  assert.deepEqual(x.refreshes,['film-one','film-two']);assert.equal(x.assets.get('unselected').signature,unselected);
  assert.deepEqual(review.items.map(item=>item.name),['film-one.mp4','film-two.mp4']);
  assert.deepEqual(review.files.map(file=>file.path),['film-one','film-two'].map(id=>x.assets.get(id).path));
  for(const file of review.files)assert.equal(file.sizeBytes,Number((await fs.lstat(file.path)).size));
  const db=new DatabaseSync(path.join(x.dir,'data','asset-deletions.sqlite3'),{readOnly:true});
  try{
    const stored=JSON.parse(db.prepare('SELECT payload FROM deletions WHERE id=?').get(review.id).payload);
    for(const item of stored.items){
      const current=fileSignature(await fs.lstat(item.snapshot.path,{bigint:true}));
      assert.equal(item.snapshot.signature,current);assert.equal(item.checked.signature,current);
      assert.equal(item.snapshot.id,item.assetId);assert.equal(item.snapshot.sourceId,'video-source');
    }
  }finally{db.close();}
  assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);
  const result=await x.service.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'});
  assert.equal(result.operation.status,'completed');assert.equal(x.removals.length,2);assert.equal(x.commits.length,2);
  assert.deepEqual(x.refreshes,['film-one','film-two'],'final apply must not refresh the reviewed snapshots');
  await fs.stat(x.assets.get('unselected').path);
});

test('a changed second video after review rejects the whole batch before deleting the first',async t=>{
  const x=await videoBatch(t),{review}=await x.service.review(x.request);
  const second=x.assets.get('film-two');await fs.appendFile(second.path,' changed after confirmation');
  // An ordinary external index update cannot renew the already reviewed authorization.
  second.signature=fileSignature(await fs.lstat(second.path,{bigint:true}));
  await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'}),{statusCode:409});
  assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);assert.deepEqual(x.refreshes,['film-one','film-two']);
  await Promise.all(['film-one','film-two'].map(id=>fs.stat(x.assets.get(id).path)));
});

test('providers without a targeted refresh still reject stale indexed video signatures',async t=>{
  const x=await videoBatch(t,{refresh:false});
  await assert.rejects(x.service.review(x.request),{statusCode:409,message:'The file changed since it was indexed. Rescan it before deleting.'});
  assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);
});

test('preparing a fresh review cannot redirect the selected indexed video identity',async t=>{
  for(const field of ['id','path','root','sourceId','rootIdentity']){
    const x=await videoBatch(t),refresh=x.provider.refreshDeletionAsset;
    x.provider.refreshDeletionAsset=async id=>{
      const asset=x.assets.get(id);
      asset[field]=field==='path'?x.assets.get('unselected').path:field==='root'?path.dirname(x.root):'changed-'+field;
      return refresh(id);
    };
    await assert.rejects(x.service.review(x.request),{statusCode:409});
    assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);
    await Promise.all(['film-one','film-two','unselected'].map(id=>fs.stat(path.join(x.root,id+'.mp4'))));
  }
});

test('refreshing metadata does not authorize a replaced video inode',async t=>{
  const x=await videoBatch(t),asset=x.assets.get('film-one'),oldSignature=asset.signature;
  await fs.rename(asset.path,asset.path+'.old');await fs.writeFile(asset.path,'replacement at the same video path');
  assert.notEqual(fileSignature(await fs.lstat(asset.path,{bigint:true})).split(':').slice(0,2).join(':'),oldSignature.split(':').slice(0,2).join(':'));
  await assert.rejects(x.service.review(x.request),{statusCode:409});
  assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);
  await fs.stat(asset.path);await fs.stat(asset.path+'.old');
});

test('video paths and source registration stay bound to the reviewed batch',async t=>{
  for(const field of ['path','root','sourceId']){
    const x=await videoBatch(t),{review}=await x.service.review(x.request),asset=x.assets.get('film-two');
    asset[field]=field==='path'?x.assets.get('unselected').path:field==='root'?path.join(x.root,'other-root'):'new-source';
    await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'}),{statusCode:409});
    assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);assert.deepEqual(x.refreshes,['film-one','film-two']);
  }
});

test('redirected video parent remains forbidden after a refreshed review',async t=>{
  const x=await videoBatch(t),{review}=await x.service.review(x.request),moved=x.root+'-moved';
  await fs.rename(x.root,moved);await fs.symlink(moved,x.root,process.platform==='win32'?'junction':'dir');
  try{
    await assert.rejects(x.service.apply({reviewId:review.id,nonce:review.nonce,mode:'permanent'}),{statusCode:409});
    assert.equal(x.removals.length,0);assert.equal(x.commits.length,0);assert.deepEqual(x.refreshes,['film-one','film-two']);
  }finally{await fs.unlink(x.root);}
});
