import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { createGalleryService } from '../backend/gallery.mjs';

const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
const changed=error=>error.statusCode===409;
async function png(prompt='A bright garden',width=20,height=30){
  const bytes=await sharp({create:{width,height,channels:3,background:'#51739a'}}).png().toBuffer();
  const type=Buffer.from('tEXt'),data=Buffer.from('parameters\0'+prompt+'\nSteps: 12, Seed: 71'),head=Buffer.alloc(4),tail=Buffer.alloc(4);head.writeUInt32BE(data.length);
  let crc=0xffffffff;for(const byte of Buffer.concat([type,data])){crc^=byte;for(let i=0;i<8;i++)crc=crc&1?(crc>>>1)^0xedb88320:crc>>>1;}tail.writeUInt32BE((crc^0xffffffff)>>>0);
  return Buffer.concat([bytes.subarray(0,-12),head,type,data,tail,bytes.subarray(-12)]);
}
async function fixture(t,{video=false,spawnProcess}={}){
  const root=await fs.mkdtemp(path.join(tmpdir(),'awiw-gallery-refresh-')),source=path.join(root,'media'),dataDir=path.join(root,'data');await fs.mkdir(source);
  const original=path.join(source,video?'owned.mp4':'owned.png'),kept=path.join(source,'kept.png');await fs.writeFile(original,video?Buffer.alloc(32,7):await png());await fs.writeFile(kept,await png('Unrelated image'));
  const service=await createGalleryService({dataDir,preparationDelayMs:60000,...(spawnProcess?{videoProcessorOptions:{spawnProcess}}:{})});
  t.after(async()=>{await service.close();const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));assert.ok(relative&&!path.isAbsolute(relative)&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&path.basename(root).startsWith('awiw-gallery-refresh-'));await fs.rm(root,{recursive:true,force:true});});
  const sourceDto=await service.addSource(source,{watch:false});await service.waitForScans();
  const item=service.listImages({q:path.basename(original)}).items[0],other=service.listImages({q:'kept.png'}).items[0];
  const database=callback=>{const db=new DatabaseSync(path.join(dataDir,'gallery.sqlite3'));try{return callback(db);}finally{db.close();}};
  const record=id=>database(db=>db.prepare('SELECT * FROM images WHERE id=?').get(id));
  const staleCtime=id=>database(db=>{const row=db.prepare('SELECT signature FROM images WHERE id=?').get(id),parts=row.signature.split(':');parts[4]=String(BigInt(parts[4])-1n);const stale=parts.join(':');db.prepare('UPDATE images SET signature=?,metadata_signature=? WHERE id=?').run(stale,stale,id);return stale;});
  return{root,source,dataDir,original,kept,service,item,other,sourceDto,database,record,staleCtime};
}
function probe(onProbe=async()=>{},errorCode=0){
  return function(){
    const child=new EventEmitter();child.stdout=new PassThrough();child.stderr=new PassThrough();
    child.kill=()=>{queueMicrotask(()=>child.emit('close',null));return true;};
    setImmediate(async()=>{try{await onProbe();child.stdout.end(JSON.stringify({streams:[{codec_type:'video',codec_name:'h264',width:160,height:240,avg_frame_rate:'24/1'}],format:{duration:'10',tags:{parameters:'Current video prompt\nSteps: 4, Seed: 5'}}}));child.stderr.end();child.emit('close',errorCode);}catch(error){child.emit('error',error);}});return child;
  };
}

test('targeted refresh requires the existing lease for that exact selected record',async t=>{
  const f=await fixture(t);await assert.rejects(f.service.refreshDeletionAsset(f.item.id),changed);
  const release=await f.service.acquireDeletionLease(f.item.id);try{await assert.rejects(f.service.refreshDeletionAsset(f.other.id),changed);await assert.rejects(f.service.acquireDeletionLease(f.item.id),changed);assert.ok(await f.service.refreshDeletionAsset(f.item.id));}finally{release();}
});

test('an unchanged unprepared video needs no decoder or metadata mutation to remain deletable',async t=>{
  let probes=0;const f=await fixture(t,{video:true,spawnProcess:probe(async()=>{probes++;},1)}),id=f.item.id,before=f.record(id),preparation=f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id)),release=await f.service.acquireDeletionLease(id);
  try{assert.deepEqual(await f.service.refreshDeletionAsset(id),f.service.getDeletionAsset(id));assert.equal(probes,0);assert.deepEqual(f.record(id),before);assert.deepEqual(f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id)),preparation);}finally{release();}
});

test('ctime-only stale index is fully refreshed without touching originals, unrelated rows or user metadata',async t=>{
  const f=await fixture(t),id=f.item.id;await f.service.detail(id);await f.service.detail(f.other.id);
  await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{positive:'Local prompt',notes:'Retain notes'}});
  await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/favorite`,body:{favorite:true}});
  const {data:collection}=await f.service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Saved'}});await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/collections`,body:{ids:[collection.id]}});
  const old=f.record(id),cacheName=createHash('sha256').update(`awiw-thumb-v1:384:webp:${id}:${old.signature}`).digest('hex')+'.webp',cached=path.join(f.dataDir,'gallery-thumbnails',cacheName);await fs.writeFile(cached,'Original cached preview');
  f.database(db=>db.prepare('UPDATE images SET thumbnail_signature=signature WHERE id=?').run(id));
  const bytes=await fs.readFile(f.original),before=f.record(id),otherBefore=f.record(f.other.id),stale=f.staleCtime(id),release=await f.service.acquireDeletionLease(id);
  try{
    const refreshed=await f.service.refreshDeletionAsset(id),current=f.record(id);assert.notEqual(refreshed.signature,stale);assert.equal(refreshed.signature,signature(await fs.lstat(f.original,{bigint:true})));assert.equal(current.metadata_signature,current.signature);
    assert.deepEqual(JSON.parse(current.metadata),JSON.parse(before.metadata));for(const field of ['favorite','annotation','thumbnail_signature'])assert.equal(current[field],before[field]);
    assert.deepEqual(f.record(f.other.id),otherBefore);assert.equal(f.database(db=>db.prepare('SELECT collection_id FROM collection_images WHERE image_id=?').get(id).collection_id),collection.id);
    const preparation=f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id));assert.equal(preparation.signature,current.signature);assert.equal(preparation.metadata_state,'ready');assert.equal(preparation.thumbnail_state,'ready');
    assert.deepEqual(await fs.readFile(f.original),bytes);assert.equal(await fs.readFile(cached,'utf8'),'Original cached preview');
    const stable=f.record(id);assert.deepEqual(await f.service.refreshDeletionAsset(id),refreshed);assert.deepEqual(f.record(id),stable);
  }finally{release();}
});

test('same physical file with new content publishes current dimensions and metadata before rebasing the lease',async t=>{
  const f=await fixture(t),id=f.item.id;await f.service.detail(id);const before=f.record(id),oldIdentity=before.signature.split(':').slice(0,2).join(':');await fs.writeFile(f.original,await png('A new city scene',48,64));
  const release=await f.service.acquireDeletionLease(id);try{
    const refreshed=await f.service.refreshDeletionAsset(id),current=f.record(id);assert.equal(refreshed.signature.split(':').slice(0,2).join(':'),oldIdentity);assert.equal(current.width,48);assert.equal(current.height,64);assert.equal(JSON.parse(current.metadata).positive,'A new city scene');assert.equal(current.metadata_signature,current.signature);
    assert.equal(f.service.getDeletionAsset(id).signature,refreshed.signature);
    // The selected lease now binds the newly reviewed signature, allowing a
    // normal commit only after that exact temporary test original is absent.
    await fs.unlink(f.original);assert.deepEqual(await f.service.commitDeletion({id,deleteMetadata:false,operationId:'refreshed-fixture'}),{kind:'image',id,recordRemoved:false,availability:'missing'});
  }finally{release();}
  const retained=await f.service.detail(id);assert.equal(retained.originalMetadata.positive,'A new city scene');
});

test('a replaced inode at the same path is rejected without refreshing its stale catalog',async t=>{
  const f=await fixture(t),id=f.item.id;await f.service.detail(id);const before=f.record(id);await fs.rename(f.original,f.original+'.old');await fs.writeFile(f.original,await png('Replacement file'));
  const release=await f.service.acquireDeletionLease(id);try{await assert.rejects(f.service.refreshDeletionAsset(id),error=>changed(error)&&/replaced/.test(error.message));assert.deepEqual(f.record(id),before);assert.ok(await fs.readFile(f.original));assert.ok(await fs.readFile(f.original+'.old'));}finally{release();}
});

test('a replaced registered root is rejected and never rebased',async t=>{
  const f=await fixture(t),id=f.item.id,before=f.record(id),release=await f.service.acquireDeletionLease(id);
  try{await fs.rename(f.source,f.source+'.old');await fs.mkdir(f.source);await fs.writeFile(f.original,await png());await assert.rejects(f.service.refreshDeletionAsset(id),changed);assert.deepEqual(f.record(id),before);}finally{release();}
});

test('a redirected nested parent is rejected while the registered root remains unchanged',async t=>{
  const f=await fixture(t),nested=path.join(f.source,'nested'),outside=path.join(f.root,'outside');await fs.mkdir(nested);await fs.mkdir(outside);await fs.writeFile(path.join(nested,'nested.png'),await png('Original nested image'));await fs.writeFile(path.join(outside,'nested.png'),await png('Outside image'));
  await f.service.scanSource(f.sourceDto.id);await f.service.waitForScans();const item=f.service.listImages({q:'nested.png'}).items[0],before=f.record(item.id),release=await f.service.acquireDeletionLease(item.id);
  try{
    await fs.rename(nested,nested+'.old');await fs.symlink(outside,nested,process.platform==='win32'?'junction':'dir');
    await assert.rejects(f.service.refreshDeletionAsset(item.id),error=>error.statusCode===403||error.statusCode===409);assert.deepEqual(f.record(item.id),before);assert.ok(await fs.readFile(path.join(outside,'nested.png')));
  }finally{release();}
});

test('metadata publication detects a catalog path change during the read',async t=>{
  let f;f=await fixture(t,{video:true,spawnProcess:probe(async()=>{f.database(db=>db.prepare('UPDATE images SET relative_path=? WHERE id=?').run('kept.png',f.item.id));})});f.staleCtime(f.item.id);const before=f.record(f.item.id),release=await f.service.acquireDeletionLease(f.item.id);
  try{await assert.rejects(f.service.refreshDeletionAsset(f.item.id),changed);const after=f.record(f.item.id);for(const field of ['signature','metadata','metadata_signature','width','height','summary'])assert.equal(after[field],before[field]);}finally{release();}
});

test('final file check catches a mutation during the last root validation',async t=>{
  const f=await fixture(t),id=f.item.id;await f.service.detail(id);f.staleCtime(id);const before=f.record(id),release=await f.service.acquireDeletionLease(id),realpath=fs.realpath;let finalRoots=0;
  fs.realpath=async function(file,...options){const result=await realpath.call(this,file,...options);if(file===f.source&&++finalRoots===4)await fs.writeFile(f.original,await png('Changed after metadata read',40,44));return result;};
  try{await assert.rejects(f.service.refreshDeletionAsset(id),changed);assert.equal(finalRoots,4);assert.deepEqual(f.record(id),before);}finally{fs.realpath=realpath;release();}
});

test('video refresh reads current technical/generation metadata and preserves Director provenance',async t=>{
  let probes=0;const f=await fixture(t,{video:true,spawnProcess:probe(async()=>{probes++;})}),id=f.item.id;
  await f.service.indexSavedFilm(f.original,{film:{projectId:'director-fixture',filmId:'film-fixture',source:'Director'}});await f.service.detail(id);const before=f.record(id),provenance=f.database(db=>db.prepare('SELECT provenance FROM gallery_director_films WHERE image_id=?').get(id).provenance);f.staleCtime(id);
  const release=await f.service.acquireDeletionLease(id);try{await f.service.refreshDeletionAsset(id);const current=f.record(id);assert.equal(probes,2);assert.equal(current.width,160);assert.equal(current.height,240);assert.equal(JSON.parse(current.metadata).positive,'Current video prompt');assert.equal(JSON.parse(current.summary).duration,10);assert.equal(current.metadata_signature,current.signature);assert.deepEqual(JSON.parse(current.metadata),JSON.parse(before.metadata));assert.equal(f.database(db=>db.prepare('SELECT provenance FROM gallery_director_films WHERE image_id=?').get(id).provenance),provenance);}finally{release();}
});

test('video mutation while its metadata is being read leaves the index and metadata untouched',async t=>{
  let f;f=await fixture(t,{video:true,spawnProcess:probe(()=>fs.writeFile(f.original,Buffer.alloc(48,9)))});f.staleCtime(f.item.id);const before=f.record(f.item.id),release=await f.service.acquireDeletionLease(f.item.id);
  try{await assert.rejects(f.service.refreshDeletionAsset(f.item.id),changed);assert.deepEqual(f.record(f.item.id),before);}finally{release();}
});

test('decoder failure leaves current and stale stored records unchanged',async t=>{
  const f=await fixture(t,{video:true,spawnProcess:probe(async()=>{},1)}),id=f.item.id;f.staleCtime(id);const before=f.record(id),preparation=f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id)),release=await f.service.acquireDeletionLease(id);
  try{await assert.rejects(f.service.refreshDeletionAsset(id),error=>error.statusCode===422);assert.deepEqual(f.record(id),before);assert.deepEqual(f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id)),preparation);}finally{release();}
});

test('atomic publication failure rolls back both signature and metadata and retains the old lease snapshot',async t=>{
  const f=await fixture(t),id=f.item.id;await f.service.detail(id);f.staleCtime(id);const before=f.record(id),preparation=f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id));
  f.database(db=>db.exec("CREATE TRIGGER reject_refreshed_metadata BEFORE UPDATE OF metadata ON images BEGIN SELECT RAISE(ABORT,'fixture rejects metadata'); END"));
  const release=await f.service.acquireDeletionLease(id);try{await assert.rejects(f.service.refreshDeletionAsset(id),/fixture rejects metadata/);assert.deepEqual(f.record(id),before);assert.deepEqual(f.database(db=>db.prepare('SELECT * FROM preparation WHERE image_id=?').get(id)),preparation);assert.equal(f.service.getDeletionAsset(id).signature,before.signature);}finally{release();}
});
