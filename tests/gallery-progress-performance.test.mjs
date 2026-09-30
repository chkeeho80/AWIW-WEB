import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createGallerySearch,GALLERY_SEARCH_REVISION} from '../backend/gallery-search.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-progress-plan-'));
  const gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000});
  const db=new DatabaseSync(join(dir,'gallery.sqlite3'));
  db.exec('PRAGMA foreign_keys=ON');
  t.after(async()=>{await gallery.close();db.close();await rm(dir,{recursive:true,force:true});});
  const source=db.prepare(`INSERT INTO sources(id,path,path_key,name,identity,status,paused,progress) VALUES(?,?,?,?,'fixture','ready',1,?)`);
  for(const id of ['main','other','empty']){
    const path=join(dir,'unavailable originals',id);
    source.run(id,path,path,id,JSON.stringify({status:'paused',phase:'preparing',metadata:{},thumbnails:{}}));
  }
  const insert=db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,availability,seen_token,metadata,metadata_revision,metadata_signature,summary) VALUES(?,?,?,?,?,'','png',100,'2026-01-01','stable',?,'',?,2,'stable','{}')`);
  const prepare=db.prepare('INSERT INTO preparation(image_id,source_id,signature,metadata_state,thumbnail_state) VALUES(?,?,\'stable\',?,?)');
  const document=db.prepare('INSERT INTO gallery_search_docs(image_id,document,revision) VALUES(?,?,?)');
  // Wide cached graphs/documents must stay out of progress reads. Timings are
  // deliberately not asserted: the query plan is independent of machine load.
  const metadata=JSON.stringify({positive:'cached prompt',workflow:{nodes:[],extra:'x'.repeat(65536)}});
  db.exec('BEGIN');
  for(const [id,sourceId,availability,metadataState,thumbnailState,revision] of [
    ['ready','main','available','ready','ready',GALLERY_SEARCH_REVISION],
    ['pending','main','available','pending','pending',GALLERY_SEARCH_REVISION],
    ['metadata_failed','main','available','failed','ready',GALLERY_SEARCH_REVISION],
    ['thumbnail_failed','main','available','ready','failed',GALLERY_SEARCH_REVISION],
    ['missing','main','missing','ready','ready',GALLERY_SEARCH_REVISION],
    ['stale','other','available','ready','ready',0],
  ]){
    const file=id+'.png';insert.run(id,sourceId,file,file,file,availability,metadata);
    prepare.run(id,sourceId,metadataState,thumbnailState);
    document.run(id,'searchable cached document '+id+' '+ 'z'.repeat(8192),revision);
  }
  db.exec("DELETE FROM gallery_search_queue; INSERT INTO gallery_search_queue(image_id,state) VALUES('pending','pending'),('metadata_failed','failed'); COMMIT");
  return{gallery,db};
}

function plan(db,sql,args=[]){return db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail).join('\n');}

test('actual preparation progress reads covering indexes and keeps missing, failed and paused counts accurate',async t=>{
  const {gallery,db}=await fixture(t),reads=[],original=DatabaseSync.prototype.prepare;
  t.mock.method(DatabaseSync.prototype,'prepare',function(sql,...args){reads.push(sql);return original.call(this,sql,...args);});
  await gallery.waitForSearch();
  const sql=reads.find(sql=>sql.startsWith('SELECT COUNT(*) AS total,SUM(metadata_state='));
  assert.ok(sql,'Capture the aggregate actually used to publish Gallery progress.');
  const details=plan(db,sql,['main']);
  assert.match(details,/SEARCH p USING COVERING INDEX preparation_progress/);
  assert.match(details,/SEARCH i USING COVERING INDEX images_progress_availability/);
  assert.doesNotMatch(details,/TEMP B-TREE|USING INDEX /,'Progress must not visit the wide image or preparation table rows.');
  const progress=gallery.listSources().find(source=>source.id==='main').progress;
  assert.equal(progress.status,'paused');
  assert.deepEqual(progress.metadata,{completed:2,total:4,failed:1});
  assert.deepEqual(progress.thumbnails,{completed:2,total:4,failed:1});
  assert.deepEqual(progress.search,{completed:3,total:5,failed:1},'Missing originals retain their searchable cached documents.');
  const empty=gallery.listSources().find(source=>source.id==='empty').progress;
  assert.deepEqual(empty.metadata,{completed:0,total:0,failed:0});
  assert.deepEqual(empty.thumbnails,{completed:0,total:0,failed:0});
});

test('actual search coverage joins use covering indexes without changing scoped readiness semantics',async t=>{
  const {db}=await fixture(t),reads=[];
  const observed={prepare(sql){reads.push(sql);return db.prepare(sql);},exec(sql){return db.exec(sql);},function(...args){return db.function(...args);}};
  const search=createGallerySearch(observed);
  reads.length=0;
  assert.deepEqual(search.counts('WHERE i.source_id=?',['main']),{total:5,completed:3,pending:1,failed:1});
  const sql=reads.find(sql=>sql.startsWith('SELECT COUNT(*) AS total,SUM(d.revision='));
  assert.ok(sql,'Inspect createGallerySearch.counts itself, not a duplicate test query.');
  const details=plan(db,sql,['main']);
  assert.match(details,/SEARCH i USING COVERING INDEX /);
  assert.match(details,/SEARCH d USING COVERING INDEX gallery_search_revision_lookup/);
  assert.match(details,/SEARCH q USING COVERING INDEX gallery_search_state_lookup/);
  assert.doesNotMatch(details,/TEMP B-TREE|USING INDEX /,'Coverage must not fetch cached metadata or full search documents.');
  assert.deepEqual(search.counts('WHERE i.source_id=?',['other']),{total:1,completed:0,pending:1,failed:0},'An old projection revision is still pending.');
  assert.deepEqual(search.counts('WHERE i.source_id=?',['empty']),{total:0,completed:0,pending:0,failed:0});
  assert.deepEqual(search.counts(),{total:6,completed:3,pending:2,failed:1});
});
