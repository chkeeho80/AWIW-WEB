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
