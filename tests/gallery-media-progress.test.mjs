import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGalleryService } from '../backend/gallery.mjs';
import { galleryMetadataRevision } from '../backend/gallery-metadata.mjs';

async function fixture(t) {
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-media-progress-'));
  const service=await createGalleryService({dataDir:dir,preparationDelayMs:60000}),db=new DatabaseSync(join(dir,'gallery.sqlite3'));
  t.after(async()=>{await service.close();db.close();await rm(dir,{recursive:true,force:true});});
  const sourcePath=join(dir,'unavailable-originals');
  db.prepare(`INSERT INTO sources(id,path,path_key,name,identity,status,paused,progress) VALUES('source',?,?,'Mixed','fixture','ready',0,?)`).run(sourcePath,sourcePath,JSON.stringify({status:'running',phase:'preparing',indexed:3,total:3,error:''}));
  const insert=db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,metadata_signature)
    VALUES(?,'source',?,?,?,'',?,100,'2026-01-01','stable','',?,?,'stable')`);
  const prepare=db.prepare(`INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,'source','stable',?,'ready')`);
  for(const [id,format] of [['image','png'],['video','mp4'],['audio','flac']]){
    const file=`${id}.${format}`;
    insert.run(id,file,file,file,format,JSON.stringify({references:[],parameters:[]}),id==='audio'?0:galleryMetadataRevision(format));
    prepare.run(id,id==='audio'?'pending':'ready');
  }
  await service.waitForRelations();
  return{service,db};
}

test('media progress reports only its preparation while preserving shared source work and discovery',async t=>{
  const {service,db}=await fixture(t);
  const global=service.listSources()[0].progress;
  assert.equal(global.status,'running');assert.equal(global.relations.pending,1);
  for(const mediaType of ['image','video']){
    const source=service.listSources({mediaType})[0];
    assert.equal(source.count,1);assert.equal(source.progress.status,'complete');assert.equal(source.progress.phase,'complete');
    assert.equal(source.progress.mediaType,mediaType);assert.equal(source.progress.scanScope,undefined);
    assert.deepEqual(source.progress.metadata,{completed:1,total:1,failed:0});assert.equal(source.progress.relations.pending,0);
    assert.equal(source.sharedProgress.status,'running');assert.equal(source.sharedProgress.relations.pending,1);
  }
  const audio=service.listSources({mediaType:'audio'})[0];
  assert.equal(audio.progress.status,'running');assert.equal(audio.progress.phase,'preparing');assert.equal(audio.progress.metadata.completed,0);assert.equal(audio.progress.metadata.total,1);assert.equal(audio.progress.relations.pending,1);
  const discovering={...global,status:'running',phase:'discovering',discovered:17,total:null,current:'shared directory'};
  db.prepare("UPDATE sources SET status='scanning',progress=? WHERE id='source'").run(JSON.stringify(discovering));
  const shared=service.listSources({mediaType:'image'})[0].progress;
  assert.equal(shared.scanScope,'shared');assert.equal(shared.status,'running');assert.equal(shared.phase,'discovering');assert.equal(shared.discovered,17);assert.equal(shared.total,null);assert.equal(shared.current,'shared directory');
  db.prepare("UPDATE sources SET status='paused',paused=1,progress=? WHERE id='source'").run(JSON.stringify(global));
  assert.equal(service.listSources({mediaType:'image'})[0].progress.status,'paused','Global pause applies immediately even before another preparation publication.');
});

test('scoped progress is cached and scoped preparation reads only covering indexes',async t=>{
  const {service,db}=await fixture(t),reads=[],original=DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype,'prepare',function(sql,...args){reads.push(sql);return original.call(this,sql,...args);});
  for(const mediaType of ['image','video','audio'])service.listSources({mediaType});
  assert.ok(reads.every(sql=>sql.startsWith('SELECT s.*,')),'GET does not aggregate preparation, search or relation queues.');
  reads.length=0;await service.waitForRelations();
  const scoped=reads.filter(sql=>sql.includes('GROUP BY mediaType'));
  const projections=[...new Set(scoped)];
  assert.equal(projections.length,3,'One aggregate per preparation projection, independent of asset count.');
  assert.equal(scoped.length,6,'The explicit search and relation drain helpers each publish final progress once.');
  for(const sql of projections){
    const plan=original.call(db,'EXPLAIN QUERY PLAN '+sql).all('source').map(row=>row.detail).join('\n');
    assert.match(plan,/COVERING INDEX/);assert.doesNotMatch(plan,/USING INDEX /,'Wide metadata and search documents stay out of progress reads.');
  }
});

test('audio failures stay actionable in audio progress and issues while images and videos complete',async t=>{
  const {service,db}=await fixture(t);
  db.exec("UPDATE preparation SET metadata_state='failed',metadata_error='Audio decoder unavailable',metadata_reason='metadata-read-failed' WHERE image_id='audio'");
  await service.waitForRelations();
  assert.equal(service.listSources()[0].progress.status,'error');
  assert.equal(service.listSources({mediaType:'image'})[0].progress.status,'complete');
  assert.equal(service.listSources({mediaType:'video'})[0].progress.status,'complete');
  const audio=service.listSources({mediaType:'audio'})[0].progress;
  assert.equal(audio.status,'error');assert.equal(audio.relations.pending,0);assert.equal(audio.metadata.failed,1);
  const issues=async mediaType=>(await service.handle({method:'GET',path:'/api/gallery/preparation/issues',query:{sourceId:'source',mediaType}})).data;
  assert.equal((await issues('image')).total,0);assert.equal((await issues('video')).total,0);
  const result=await issues('audio');assert.equal(result.total,1);assert.equal(result.items[0].assetId,'audio');assert.equal(result.items[0].error,'Audio decoder unavailable');
  await assert.rejects(issues('unsupported'),error=>error.statusCode===400);
});

test('prepared audio clears persisted running status without touching image and video originals',async t=>{
  const {service,db}=await fixture(t);
  db.prepare("UPDATE images SET metadata_revision=? WHERE id='audio'").run(galleryMetadataRevision('flac'));
  db.exec("UPDATE preparation SET metadata_state='ready' WHERE image_id='audio'");
  await service.waitForRelations();
  assert.equal(service.listSources()[0].progress.status,'complete');
  for(const mediaType of ['image','video','audio']){
    const progress=service.listSources({mediaType})[0].progress;
    assert.equal(progress.status,'complete');assert.equal(progress.relations.completed,1);assert.equal(progress.relations.pending,0);
  }
});

test('missing media completes dependent relations without leaving scoped work pending',async t=>{
  const {service,db}=await fixture(t);
  db.exec("UPDATE images SET availability='missing' WHERE id='audio'; DELETE FROM preparation WHERE image_id='audio'");
  await service.waitForRelations();
  assert.equal(service.listSources()[0].progress.status,'complete');
  const progress=service.listSources({mediaType:'audio'})[0].progress;
  assert.equal(progress.status,'complete');assert.equal(progress.metadata.total,0);assert.equal(progress.relations.pending,0);assert.equal(progress.relations.completed,1);
});
