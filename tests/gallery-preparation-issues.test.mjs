import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm,readdir,stat,open} from 'node:fs/promises';
import {promises as filesystem} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import sharp from 'sharp';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {classifyPreparationIssue,THUMBNAIL_INPUT_LIMIT,THUMBNAIL_OUTPUT_LIMIT} from '../backend/gallery-preparation-issues.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-issues-')),dataDir=join(dir,'data'),images=join(dir,'images');await mkdir(images);
  const bytes=await sharp({create:{width:32,height:24,channels:3,background:'#3c6950'}}).png().toBuffer();
  let service=await createGalleryService({dataDir,preparationDelayMs:60000});
  t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});
  return{dir,dataDir,images,bytes,get service(){return service;},async reopen(){service=await createGalleryService({dataDir,preparationDelayMs:60000});},db(){return new DatabaseSync(join(dataDir,'gallery.sqlite3'));}};
}
async function issues(service,query={}){return(await service.handle({method:'GET',path:'/api/gallery/preparation/issues',query})).data;}

test('thumbnail resource limits are skipped while absent metadata succeeds and damaged images fail',async t=>{
  const f=await fixture(t);
  await writeFile(join(f.images,'plain.png'),f.bytes);await writeFile(join(f.images,'broken.png'),f.bytes.subarray(0,50));
  // A sparse valid PNG with trailing bytes exercises the byte bound without
  // allocating/encoding a huge fixture or changing production safeguards.
  const large=await open(join(f.images,'large.png'),'w');try{await large.write(f.bytes);await large.truncate(THUMBNAIL_INPUT_LIMIT+1);}finally{await large.close();}
  const s=await f.service.addSource(f.images,{watch:false});await f.service.waitForPreparation();
  const list=await issues(f.service);assert.equal(list.total,3);
  const skipped=list.items.find(i=>i.file==='large.png'),failed=list.items.find(i=>i.file==='broken.png'&&i.stage==='thumbnails');
  assert.equal(skipped.status,'skipped');assert.equal(skipped.reasonCode,'thumbnail-input-limit');assert.equal(skipped.limitBytes,THUMBNAIL_INPUT_LIMIT);assert.equal(skipped.size,THUMBNAIL_INPUT_LIMIT+1);assert.equal(skipped.stage,'thumbnails');
  assert.equal(failed.status,'failed');assert.equal(failed.reasonCode,'thumbnail-failed');assert.ok(failed.error);assert.equal(failed.stage,'thumbnails');
  const invalidMetadata=list.items.find(i=>i.file==='broken.png'&&i.stage==='metadata');assert.equal(invalidMetadata.status,'failed');assert.equal(invalidMetadata.reasonCode,'metadata-read-failed');assert.match(invalidMetadata.error,/Truncated PNG chunk/);
  const skippedImage=f.service.listImages().items.find(i=>i.file==='large.png');assert.equal(skippedImage.thumbnailStatus,'skipped');assert.equal(skippedImage.preparationStatus,'skipped');assert.equal(skippedImage.cacheState,'partial');
  const skippedDetail=await f.service.detail(skippedImage.id);assert.equal(skippedDetail.thumbnailStatus,'skipped');assert.equal(skippedDetail.preparationStatus,'skipped');
  const plain=f.service.listImages().items.find(i=>i.file==='plain.png');assert.equal(plain.metadataStatus,'not_found');assert.ok(!list.items.some(i=>i.assetId===plain.id));
  const p=f.service.listSources()[0].progress;assert.equal(p.status,'error');assert.deepEqual(p.thumbnails,{completed:1,total:3,failed:1,skipped:1});assert.match(p.error,/^2 preparation/);
  assert.deepEqual(await readFile(join(f.images,'plain.png')),f.bytes);
  // A resume retries true failures, but an unchanged intentional skip remains
  // skipped instead of paying for the same rejected read again.
  await f.service.resumeSource(s.id);await f.service.waitForPreparation();assert.equal((await issues(f.service)).items.find(i=>i.file==='large.png').status,'skipped');
});

test('legacy input-bound failures retry newly supported files without discarding their existing cache',async t=>{
  const f=await fixture(t);await writeFile(join(f.images,'cached.png'),f.bytes);const s=await f.service.addSource(f.images,{watch:false});await f.service.waitForPreparation();
  const id=f.service.listImages().items[0].id,cache=join(f.dataDir,'gallery-thumbnails'),name=(await readdir(cache))[0],before=await stat(join(cache,name),{bigint:true});
  await f.service.close();
  const db=f.db();try{
    db.prepare("UPDATE preparation SET thumbnail_state='failed',error=?,thumbnail_error='',thumbnail_reason='' WHERE image_id=?").run('This original exceeds the thumbnail input limit. Open the original image instead.',id);
  }finally{db.close();}
  await f.reopen();await f.service.waitForPreparation();
  const p=f.service.listSources()[0].progress;assert.equal(p.status,'complete');assert.equal(p.error,'');assert.deepEqual(p.thumbnails,{completed:1,total:1,failed:0});
  const list=await issues(f.service,{sourceId:s.id});assert.equal(list.total,0);
  const after=await stat(join(cache,name),{bigint:true});assert.equal(after.mtimeNs,before.mtimeNs);assert.equal(after.ino,before.ino);assert.equal(f.service.listImages().total,1);assert.deepEqual(await readFile(join(f.images,'cached.png')),f.bytes);
  // Migration is idempotent across another restart.
  await f.service.close();await f.reopen();await f.service.waitForPreparation();assert.equal((await issues(f.service)).total,0);assert.equal(f.service.listSources()[0].progress.thumbnails.completed,1);
});

test('metadata and thumbnail errors remain independent when both stages fail',async t=>{
  const f=await fixture(t);await writeFile(join(f.images,'denied.png'),f.bytes);await f.service.addSource(f.images,{watch:false});await f.service.waitForScans();
  const original=filesystem.open;let reads=0;
  filesystem.open=async(filename,...args)=>{if(String(filename)===join(f.images,'denied.png'))throw Object.assign(new Error(++reads===1?'Metadata file access denied':'Thumbnail file access denied'),{code:'EACCES'});return original(filename,...args);};
  try{await f.service.waitForPreparation();}finally{filesystem.open=original;}
  const result=await issues(f.service);assert.equal(result.total,2);
  assert.equal(result.items.find(i=>i.stage==='metadata').error,'Metadata file access denied');assert.equal(result.items.find(i=>i.stage==='thumbnails').error,'Thumbnail file access denied');assert.ok(result.items.every(i=>i.status==='failed'&&i.reasonCode==='permission-denied'));
});

test('issue pages are scoped and stable, include search errors, and exclude missing or unregistered assets',async t=>{
  const f=await fixture(t);await writeFile(join(f.images,'a.png'),f.bytes);await writeFile(join(f.images,'b.png'),f.bytes);
  const second=join(f.dir,'second');await mkdir(second);await writeFile(join(second,'c.png'),f.bytes);
  const firstSource=await f.service.addSource(f.images,{watch:false}),secondSource=await f.service.addSource(second,{watch:false});await f.service.waitForPreparation();
  const db=f.db();let ids;
  try{
    ids=db.prepare('SELECT id,file FROM images ORDER BY file').all();
    db.prepare("UPDATE preparation SET thumbnail_state='failed',thumbnail_error='Decoder damaged',thumbnail_reason='thumbnail-failed' WHERE image_id=?").run(ids[0].id);
    db.prepare("INSERT OR REPLACE INTO gallery_search_queue(image_id,state,error) VALUES(?,'failed','Search database write failed')").run(ids[1].id);
    db.prepare("UPDATE preparation SET metadata_state='failed',metadata_error='Read failed',metadata_reason='metadata-read-failed' WHERE image_id=?").run(ids[2].id);
    let result=await issues(f.service,{limit:'1',offset:'0'});assert.equal(result.total,3);assert.equal(result.limit,1);assert.equal(result.items.length,1);
    const first=result.items[0].id;result=await issues(f.service,{limit:'1',offset:'1'});assert.equal(result.offset,1);assert.notEqual(result.items[0].id,first);
    result=await issues(f.service,{sourceId:firstSource.id});assert.equal(result.total,2);assert.ok(result.items.every(i=>i.sourceId===firstSource.id));assert.equal(result.items.find(i=>i.stage==='search').error,'Search database write failed');
    assert.equal((await issues(f.service,{sourceId:secondSource.id})).total,1);assert.equal((await issues(f.service,{offset:999})).items.length,0);
    db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(ids[0].id);assert.equal((await issues(f.service)).total,2);
  }finally{db.close();}
  await assert.rejects(issues(f.service,{sourceId:'not-registered'}),e=>e.statusCode===404);
  await assert.rejects(f.service.handle({method:'POST',path:'/api/gallery/preparation/issues'}),e=>e.statusCode===405);
  await f.service.handle({method:'DELETE',path:`/api/gallery/sources/${secondSource.id}`});assert.equal((await issues(f.service)).total,1);
});

test('only recognized thumbnail limits are omissions; decoder, metadata, and filesystem errors stay failures',()=>{
  assert.deepEqual(classifyPreparationIssue('thumbnails',new Error('Input image exceeds pixel limit')),{status:'skipped',reasonCode:'thumbnail-pixel-limit',error:'Input image exceeds pixel limit'});
  assert.equal(classifyPreparationIssue('thumbnails',new Error('The thumbnail exceeds its cache limit.')).limitBytes,THUMBNAIL_OUTPUT_LIMIT);
  for(const message of ['Input buffer contains unsupported image format','Input image has corrupt header','Disk quota exceeded'])assert.equal(classifyPreparationIssue('thumbnails',new Error(message)).status,'failed');
  assert.equal(classifyPreparationIssue('metadata',new Error('Input image exceeds pixel limit')).status,'failed');
  assert.equal(classifyPreparationIssue('thumbnails',Object.assign(new Error('missing'),{code:'ENOENT'})).reasonCode,'file-unavailable');
  assert.equal(classifyPreparationIssue('metadata',Object.assign(new Error('Unsupported metadata format'),{reasonCode:'metadata-unsupported'})).status,'skipped');
});

test('relation preparation failures are reviewable with their original reason; pending and missing assets are excluded',async t=>{
  const f=await fixture(t);await writeFile(join(f.images,'connected.png'),f.bytes);await writeFile(join(f.images,'pending.png'),f.bytes);
  const source=await f.service.addSource(f.images,{watch:false});await f.service.waitForPreparation();
  const items=f.service.listImages().items,failed=items.find(item=>item.file==='connected.png'),pending=items.find(item=>item.file==='pending.png'),db=f.db();
  try{
    db.prepare("INSERT OR REPLACE INTO gallery_relation_queue(image_id,state,error) VALUES(?,'failed',?)").run(failed.id,'Local resolver could not read model index');
    db.prepare("INSERT OR REPLACE INTO gallery_relation_queue(image_id,state,error) VALUES(?,'pending','')").run(pending.id);
    const result=await issues(f.service,{sourceId:source.id});assert.equal(result.total,1);
    assert.equal(result.items[0].assetId,failed.id);assert.equal(result.items[0].stage,'relations');assert.equal(result.items[0].reasonCode,'relations-index-failed');assert.equal(result.items[0].status,'failed');assert.equal(result.items[0].error,'Local resolver could not read model index');
    db.prepare("UPDATE images SET availability='missing' WHERE id=?").run(failed.id);assert.equal((await issues(f.service)).total,0);
  }finally{db.close();}
});

test('unsupported metadata is a terminal omission with its own reason, not a metadata read failure',async t=>{
  const f=await fixture(t);await writeFile(join(f.images,'other.png'),'Not a supported image container');await f.service.addSource(f.images,{watch:false});await f.service.waitForPreparation();
  const result=await issues(f.service),metadata=result.items.find(i=>i.stage==='metadata');assert.equal(metadata.status,'skipped');assert.equal(metadata.reasonCode,'metadata-unsupported');
  assert.deepEqual(f.service.listSources()[0].progress.metadata,{completed:0,total:1,failed:0,skipped:1});
  await f.service.detail(metadata.assetId);assert.equal((await issues(f.service)).items.find(i=>i.stage==='metadata').status,'skipped','Opening details preserves the stage result.');
  const db=f.db();try{db.prepare('UPDATE images SET metadata_revision=0 WHERE id=?').run(metadata.assetId);}finally{db.close();}
  await f.service.scanSource(metadata.sourceId);await f.service.waitForScans();
  assert.equal((await issues(f.service)).items.some(i=>i.stage==='metadata'),false,'A newer metadata reader retries a previously unsupported container.');
  await f.service.waitForPreparation();assert.equal((await issues(f.service)).items.find(i=>i.stage==='metadata').status,'skipped');
});

test('an oversized replacement keeps its previous preview without pretending the skipped thumbnail is still refreshing',async t=>{
  const f=await fixture(t),filename=join(f.images,'replaced.png');await writeFile(filename,f.bytes);
  const source=await f.service.addSource(f.images,{watch:false});await f.service.waitForPreparation();
  const old=f.service.listImages().items[0],request=()=>f.service.handle({method:'GET',path:`/api/gallery/images/${old.id}/thumbnail`});
  let response=await request();const cached=await response.file.handle.readFile();await response.file.handle.close();
  const replacement=await open(filename,'r+');try{await replacement.truncate(THUMBNAIL_INPUT_LIMIT+1);}finally{await replacement.close();}
  await f.service.scanSource(source.id);await f.service.waitForPreparation();
  const current=f.service.listImages().items[0];assert.equal(current.stale,true);assert.equal(current.thumbnailStatus,'skipped');assert.equal(current.preparationStatus,'skipped');assert.equal(current.cacheState,'partial');assert.equal(current.thumbnailUrl,old.thumbnailUrl);
  const detail=await f.service.detail(old.id);assert.equal(detail.stale,true);assert.equal(detail.cacheState,'partial');assert.equal(detail.thumbnailUrl,old.thumbnailUrl);
  response=await request();try{assert.deepEqual(await response.file.handle.readFile(),cached);}finally{await response.file.handle.close();}
  assert.equal((await stat(filename)).size,THUMBNAIL_INPUT_LIMIT+1);
});
