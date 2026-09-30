import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createGalleryPresence} from '../backend/gallery-presence.mjs';
import {GALLERY_METADATA_REVISION,GALLERY_EXIF_METADATA_REVISION,normalizeGeneration} from '../backend/gallery-metadata.mjs';

const graph={'1':{class_type:'SaveImage',inputs:{filename_prefix:'sample'}}},workflow={nodes:[{id:1,type:'SaveImage'}]};
const generated=options=>normalizeGeneration(options);
const ids=result=>result.items.map(item=>item.id).sort();
async function fixture(t){
  const dir=await mkdtemp(path.join(tmpdir(),'awiw-gallery-presence-'));
  let gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000});
  const db=new DatabaseSync(path.join(dir,'gallery.sqlite3'));
  t.after(async()=>{db.close();await gallery.close();await rm(dir,{recursive:true,force:true});});
  const source=db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,paused,progress) VALUES(?,?,?,?,'fixture','ready',1,'{}')");
  for(const id of ['first','second'])source.run(id,path.join(dir,id),path.join(dir,id),id);
  const insert=db.prepare('INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_signature,metadata_revision,summary,width,height,favorite) VALUES(?,?,?,?,?,?,?,100,?,?,\'\',?,?,?,?,?,?,?)');
  function add(id,{metadata=generated({}),summary,format='png',folder='',sourceId='first',favorite=false,signature='current',revision=format==='jpg'?GALLERY_EXIF_METADATA_REVISION:GALLERY_METADATA_REVISION,preparation,width=512,height=768}={}){
    const file=id+'.'+format,relative=path.join(folder,file);
    insert.run(id,sourceId,relative,relative.toLowerCase(),file,folder,format,'2026-01-01','current',metadata?JSON.stringify(metadata):null,signature,revision,JSON.stringify(summary||{metadataStatus:metadata?.status||'not_read'}),width,height,favorite?1:0);
    if(preparation)db.prepare('INSERT INTO preparation(image_id,source_id,signature,metadata_state) VALUES(?,?,?,?)').run(id,sourceId,'current',preparation);
  }
  return{dir,db,add,get gallery(){return gallery;},async restartWithoutIndex(){
    await gallery.close();
    db.exec('DROP TRIGGER gallery_presence_insert;DROP TRIGGER gallery_presence_update;DROP TABLE gallery_presence;DROP TABLE gallery_presence_backfill;');
    gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000});
  }};
}

test('Gallery presence filters span the library before pagination and combine with existing filters',async t=>{
  const f=await fixture(t);
  for(let i=0;i<70;i++)f.add('plain-'+String(i).padStart(3,'0'));
  f.add('z-workflow',{metadata:generated({workflow:JSON.stringify(workflow)}),folder:path.join('sets','nested'),favorite:true});
  f.add('z-both',{metadata:generated({workflow:JSON.stringify(workflow),prompt:JSON.stringify(graph)}),folder:'sets',favorite:true});
  f.add('z-graph',{metadata:generated({prompt:JSON.stringify(graph)}),sourceId:'second'});
  f.add('z-text',{metadata:generated({parameters:'A beach, testing search\nSteps: 12, Seed: 4'}),folder:'sets',favorite:true});
  f.add('z-video',{metadata:generated({workflow:JSON.stringify(workflow)}),format:'mp4'});
  await f.gallery.waitForSearch({includePaused:true});
  assert.equal(f.gallery.listImages({sort:'name'}).items.length,60);
  assert.equal(f.gallery.listImages({metadata:'present',limit:2}).total,5);
  const page1=f.gallery.listImages({metadata:'present',sort:'name',limit:2}),page2=f.gallery.listImages({metadata:'present',sort:'name',limit:2,offset:2}),page3=f.gallery.listImages({metadata:'present',sort:'name',limit:2,offset:4});
  assert.deepEqual([...page1.items,...page2.items,...page3.items].map(item=>item.id),['z-both','z-graph','z-text','z-video','z-workflow']);
  assert.equal(f.gallery.listImages({metadata:'absent'}).total,70);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present'})),['z-both','z-video','z-workflow']);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'graph'})),['z-both','z-graph']);
  assert.equal(f.gallery.listImages({workflow:'absent'}).total,71,'Generation text is metadata, but neither a workflow nor an API graph');
  assert.equal(f.gallery.listImages({metadata:'unknown'}).total,0);
  assert.equal(f.gallery.listImages({workflow:'unknown'}).total,0);
  assert.deepEqual(ids(f.gallery.listImages({metadata:'present',workflow:'present',sourceId:'first',folder:'sets',mediaType:'image',favorite:'true',minWidth:500,q:'z-'})),['z-both','z-workflow']);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present',mediaType:'video'})),['z-video']);
  assert.deepEqual(ids(f.gallery.listImages({metadata:'present',workflow:'absent',q:'testing search'})),['z-text']);
  f.db.exec("INSERT INTO collections VALUES('selected','Selected','2026-01-01');INSERT INTO collection_images VALUES('selected','z-workflow');");
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present',collectionId:'selected'})),['z-workflow']);
  assert.deepEqual(ids(f.gallery.listImages({metadata:'all',workflow:'all',format:'mp4'})),['z-video']);
  const response=await f.gallery.handle({method:'GET',path:'/api/gallery/images',query:new URLSearchParams('metadata=present&workflow=absent')});
  assert.deepEqual(ids(response.data),['z-text']);
  for(const query of [{metadata:'synced'},{workflow:'bogus'}])await assert.rejects(f.gallery.handle({method:'GET',path:'/api/gallery/images',query}),{statusCode:400});
});

test('Unread, invalid, failed and stale metadata is unknown, and changed cached evidence is reflected immediately',async t=>{
  const f=await fixture(t),plain=generated({}),withWorkflow=generated({workflow:JSON.stringify(workflow)});
  f.add('available',{metadata:withWorkflow});f.add('absent');
  f.add('unread',{metadata:null,signature:''});
  f.add('invalid',{metadata:{status:'invalid'}});f.add('unsupported',{metadata:{status:'unsupported'}});
  f.add('stale',{metadata:withWorkflow,signature:'old'});
  f.add('failed',{metadata:plain,preparation:'failed'});f.add('skipped',{metadata:plain,preparation:'skipped'});
  f.add('old-exif',{metadata:plain,format:'jpg',revision:GALLERY_METADATA_REVISION});
  f.add('compact',{metadata:null,summary:{metadataStatus:'available',hasWorkflow:true,hasPromptGraph:false}});
  const unknown=['failed','invalid','old-exif','skipped','stale','unread','unsupported'];
  assert.deepEqual(ids(f.gallery.listImages({metadata:'unknown'})),unknown);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'unknown'})),unknown);
  assert.deepEqual(ids(f.gallery.listImages({metadata:'absent'})),['absent']);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'absent'})),['absent']);
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present'})),['available','compact']);
  f.db.prepare('UPDATE images SET metadata=?,summary=? WHERE id=?').run(JSON.stringify(withWorkflow),JSON.stringify({metadataStatus:'available',hasWorkflow:true,hasPromptGraph:false}),'absent');
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present'})),['absent','available','compact']);
  f.db.exec("UPDATE images SET signature='changed' WHERE id='available'");
  assert.deepEqual(ids(f.gallery.listImages({workflow:'present'})),['absent','compact']);
  f.db.exec("UPDATE preparation SET metadata_state='ready' WHERE image_id='failed'");
  assert.deepEqual(ids(f.gallery.listImages({metadata:'absent'})),['failed']);
});

test('Legacy cache backfill yields, avoids original reads, and filtered counts use covering presence indexes',async t=>{
  const f=await fixture(t);
  for(let i=0;i<70;i++)f.add('legacy-'+String(i).padStart(3,'0'),{metadata:generated(i%2?{workflow:JSON.stringify(workflow)}:{parameters:'A beach\nSteps: 12, Seed: 4'})});
  f.add('compact',{metadata:null,summary:{metadataStatus:'available',hasWorkflow:true,hasPromptGraph:false}});
  const originals=f.db.prepare('SELECT id,metadata,summary,metadata_signature,metadata_revision FROM images ORDER BY id').all();
  await f.restartWithoutIndex();
  const pending=f.gallery.listImages({workflow:'unknown'});
  assert.equal(pending.searchIndex.presencePending,71);assert.equal(pending.searchIndex.partial,true);
  assert.equal(pending.total,71,'Unclassified caches are not falsely declared absent');
  await f.gallery.waitForSearch({includePaused:true});
  const ready=f.gallery.listImages({workflow:'present'});
  assert.equal(ready.total,36);assert.equal(ready.searchIndex.presencePending,0);
  assert.equal(f.gallery.listImages({metadata:'present'}).total,71);
  assert.equal(f.gallery.listImages({workflow:'absent'}).total,35);
  assert.deepEqual(f.db.prepare('SELECT id,metadata,summary,metadata_signature,metadata_revision FROM images ORDER BY id').all(),originals,'Classification only derives compact state; cached metadata and originals remain untouched');
  const presence=createGalleryPresence(f.db,{metadataRevisionSql:()=>String(GALLERY_METADATA_REVISION)});
  for(const [kind,value,index]of [['metadata','present','gallery_presence_metadata'],['workflow','present','gallery_presence_workflow'],['workflow','graph','gallery_presence_graph']]){
    const sql='SELECT COUNT(*) FROM images i WHERE '+presence.query(kind,value),plan=f.db.prepare('EXPLAIN QUERY PLAN '+sql).all().map(row=>row.detail).join('\n');
    assert.match(plan,new RegExp('COVERING INDEX '+index));
    assert.match(plan,/SEARCH i USING COVERING INDEX/, 'Readiness checks must not make the count fetch the large image records');
    assert.ok(!f.db.prepare('EXPLAIN '+sql).all().some(row=>/json_(?:valid|extract|type)/.test(String(row.p4))),'List counts never parse metadata JSON');
  }
  f.db.exec("DELETE FROM sources WHERE id='first'");
  assert.equal(f.gallery.listImages({metadata:'present'}).total,0);
});

test('Large cached graphs are only projected after the bounded page, including scoped filters and every sort',async t=>{
  const f=await fixture(t),large=generated({workflow:JSON.stringify({...workflow,padding:'x'.repeat(262144)})});
  for(let i=0;i<130;i++)f.add('large-'+String(i).padStart(3,'0'),{metadata:large,folder:i%2?'album':'other',favorite:true,width:1024,height:768});
  await f.gallery.waitForSearch({includePaused:true});
  const original=DatabaseSync.prototype.prepare,queries=[];
  try{
    DatabaseSync.prototype.prepare=function(sql){queries.push(sql);return original.call(this,sql);};
    for(const sort of ['recent','oldest','name','largest']){
      const page=f.gallery.listImages({metadata:'present',workflow:'present',sourceId:'first',folder:'album',format:'png',mediaType:'image',favorite:true,minWidth:1000,maxWidth:2000,minHeight:700,maxHeight:900,sort,offset:5,limit:5});
      assert.equal(page.total,65);assert.equal(page.items.length,5);
      assert.ok(page.items.every(item=>item.hasWorkflow===true&&item.folder==='album'));
    }
  }finally{DatabaseSync.prototype.prepare=original;}
  const counts=queries.filter(sql=>sql.startsWith('SELECT COUNT(*) AS n FROM images i INDEXED BY images_presence_catalog'));
  const pages=queries.filter(sql=>sql.startsWith('WITH gallery_page AS MATERIALIZED'));
  assert.equal(counts.length,4);assert.equal(pages.length,4);
  const args=['first','album','album'+path.sep+'%','png','mp4','webm','mov','m4v','mkv','avi',1000,2000,700,900];
  for(const sql of counts){
    const plan=f.db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args).map(row=>row.detail).join('\n');
    assert.match(plan,/USING COVERING INDEX images_presence_catalog/);
    assert.doesNotMatch(plan,/SEARCH i USING INDEX sqlite_autoindex_images_1/,'Even combined dimensions and folder filters must count from compact indexes');
  }
  for(const sql of pages){
    const cte=sql.slice(0,sql.indexOf(') SELECT i.id')+1);
    assert.doesNotMatch(cte,/i\.(?:metadata|summary)(?:\W|$)/,'Candidate selection does not access large cached payload columns');
    assert.match(cte,/LIMIT \? OFFSET \?/);
    const plan=f.db.prepare('EXPLAIN QUERY PLAN '+sql).all(...args,5,5).map(row=>row.detail).join('\n');
    assert.match(plan,/MATERIALIZE gallery_page/);assert.match(plan,/USING COVERING INDEX images_presence_catalog/);
  }
});
