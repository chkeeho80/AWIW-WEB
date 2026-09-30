import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createGallerySearch,GALLERY_SEARCH_REVISION} from '../backend/gallery-search.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-search-'));let gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000});
  const db=new DatabaseSync(join(dir,'gallery.sqlite3'));db.exec('PRAGMA foreign_keys=ON');
  db.prepare(`INSERT INTO sources(id,path,path_key,name,identity,status,paused,progress) VALUES('source',?,?,'Arbitrary collection','fixture','ready',1,?)`).run(join(dir,'unavailable originals'),join(dir,'unavailable originals'),JSON.stringify({status:'paused',phase:'preparing',metadata:{},thumbnails:{}}));
  const insert=db.prepare(`INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,metadata_revision,metadata_signature,width,height,annotation,summary) VALUES(?,'source',?,?,?,?,'png',100,'2026-01-01','stable','',?,2,'stable',?,?,?,?)`);
  function add(id,{file=id+'.png',folder='',metadata={},annotation={},summary={},width=1024,height=768}={}){insert.run(id,file,file,file,folder,JSON.stringify({positive:'',negative:'',references:[],parameters:[],...metadata}),width,height,JSON.stringify(annotation),JSON.stringify(summary));}
  t.after(async()=>{db.close();await gallery.close();await rm(dir,{recursive:true,force:true});});
  return{dir,db,get gallery(){return gallery;},add,async restart(){await gallery.close();gallery=await createGalleryService({dataDir:dir,preparationDelayMs:60000});},async ready(){await gallery.waitForSearch({includePaused:true});}};
}

test('compact trigram search preserves literal Unicode substrings and excludes raw graph keys',async t=>{
  const f=await fixture(t);f.add('one',{file:'ＡＢＣ_한글.png',folder:'Seoul',metadata:{positive:'푸른 하늘과 별빛; Straße ÉCOLE café helloWorld 50%_off a"b x!y +LoRA:1',negative:'blurry',parameters:[{label:'Sampler',value:'DPM++ 2M'},{label:'Seed',value:9988}],raw:{prompt:'raw_only_secret'},workflow:{internal_graph_key:'do_not_index'}},annotation:{positive:'edited prompt',notes:'personal note'},summary:{modelName:'Resolved Model',baseModel:'SDXL 1.0'}});
  f.add('two',{metadata:{positive:'unrelated'}});await f.ready();
  for(const query of ['한','하늘','별빛;','푸른 하늘','abc_한글','École','CAFÉ','STRASSE'.replace('SS','ß'),'lowor','50%_','%','_','a"b','x!y','DPM++','9988','blurry','edited prompt','personal note','resolved model','sdxl'])assert.equal(f.gallery.listImages({q:query}).items[0]?.id,'one',query);
  for(const query of ['raw_only_secret','internal_graph_key','do_not_index','" OR *','missing'])assert.equal(f.gallery.listImages({q:query}).total,0,query);
  assert.deepEqual(f.gallery.listImages().searchIndex,{total:2,completed:2,pending:0,failed:0,metadataPending:0,metadataFailed:0,presencePending:0,partial:false});
  const plan=f.db.prepare(`EXPLAIN QUERY PLAN SELECT d.image_id FROM gallery_search_fts JOIN gallery_search_docs d ON d.rowid=gallery_search_fts.rowid WHERE gallery_search_fts MATCH ?`).all('"lowor"').map(r=>r.detail).join('\n');assert.match(plan,/VIRTUAL TABLE INDEX/);
  assert.ok(f.db.prepare('SELECT length(document) AS n FROM gallery_search_docs WHERE image_id=?').get('one').n<1000);
});

test('queued replacements preserve old snapshot and reset removes edits while retaining original prompts',async t=>{
  const f=await fixture(t);f.add('one',{metadata:{positive:'original phrase'},annotation:{positive:'edited phrase',negative:'new negative',notes:'local note'}});await f.ready();
  assert.equal(f.gallery.listImages({q:'original phrase'}).total,1);assert.equal(f.gallery.listImages({q:'edited phrase'}).total,1);
  f.db.prepare("UPDATE images SET annotation='{}' WHERE id='one'").run();
  assert.equal(f.gallery.listImages({q:'edited phrase'}).total,1,'Last completed snapshot is retained while paused.');assert.equal(f.gallery.listImages().searchIndex.pending,1);
  await f.gallery.waitForSearch();assert.equal(f.gallery.listImages().searchIndex.pending,1,'Normal queue draining respects source pause.');
  await f.ready();assert.equal(f.gallery.listImages({q:'edited phrase'}).total,0);assert.equal(f.gallery.listImages({q:'local note'}).total,0);assert.equal(f.gallery.listImages({q:'original phrase'}).total,1);
  f.db.prepare('UPDATE images SET annotation=?,summary=? WHERE id=?').run(JSON.stringify({positive:''}),JSON.stringify({baseModel:'Pony',modelName:'Fresh Remote Name'}),'one');await f.ready();assert.equal(f.gallery.listImages({q:'original phrase'}).total,1);assert.equal(f.gallery.listImages({q:'fresh remote name'}).total,1);assert.equal(f.gallery.listImages({baseModel:'pony'}).total,1);
  f.db.prepare("UPDATE images SET favorite=1,thumbnail_signature='new-thumb' WHERE id='one'").run();assert.equal(f.gallery.listImages().searchIndex.pending,0,'UI state and thumbnail writes do not requeue search.');
  f.db.prepare("UPDATE images SET availability='missing' WHERE id='one'").run();assert.equal(f.gallery.listImages({q:'original phrase'}).total,1,'Missing originals retain searchable cached metadata.');
  f.db.prepare("DELETE FROM sources WHERE id='source'").run();assert.equal(f.gallery.listImages({q:'original phrase'}).total,0);assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM gallery_search_references').get().n,0);assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM gallery_search_fts WHERE gallery_search_fts MATCH 'original'").get().n,0);
});

test('structured dimensions, base and resource filters combine with paging without hiding unknown coverage',async t=>{
  const f=await fixture(t);for(let i=0;i<12;i++)f.add('image_'+String(i).padStart(2,'0'),{folder:i<10?'album':'other',metadata:{positive:'shared phrase',references:[{kind:'lora',name:'folder\\BrightStyle.safetensors',air:'urn:air:sdxl:lora:civitai:11@22+33.safetensors',hash:'a'.repeat(64),hashes:[{algorithm:'AutoV1',digest:'12345678'}]}]},summary:{baseModel:i<10?'SDXL 1.0':'Pony'},width:i<10?2048:512,height:1024});await f.ready();
  const q={q:'shared',minWidth:1024,maxWidth:4096,minHeight:768,maxHeight:2048,baseModel:'sdxl 1.0',resourceKind:'LORA',resourceName:'bright',resourceVersionId:22,limit:3,offset:3};const page=f.gallery.listImages(q);assert.equal(page.total,10);assert.deepEqual(page.items.map(i=>i.id),['image_03','image_04','image_05']);assert.equal(page.searchIndex.total,12);
  assert.equal(f.gallery.listImages({q:'12345678'}).total,12);assert.equal(f.gallery.listImages({resourceVersionId:99}).total,0);assert.equal(f.gallery.listImages({folder:'album',minWidth:4096}).searchIndex.total,10);
  f.add('unknown',{folder:'album'});f.db.prepare("UPDATE images SET metadata=NULL,metadata_revision=0,metadata_signature='' WHERE id='unknown'").run();const partial=f.gallery.listImages({folder:'album',minWidth:999999,baseModel:'missing'});assert.equal(partial.total,0);assert.equal(partial.searchIndex.total,11);assert.equal(partial.searchIndex.partial,true);assert.equal(partial.searchIndex.pending,1);
  assert.throws(()=>f.gallery.listImages({minWidth:'bad'}),e=>e.statusCode===400);assert.throws(()=>f.gallery.listImages({maxHeight:-1}),e=>e.statusCode===400);
});

test('unindexed filenames are searchable before queued metadata and use Unicode normalization',async t=>{
  const f=await fixture(t);f.add('one',{file:'ÉCOLE_서울.png',metadata:{positive:'later metadata'}});
  assert.equal(f.gallery.listImages({q:'école'}).total,1);assert.equal(f.gallery.listImages({q:'서울'}).total,1);assert.equal(f.gallery.listImages({q:'later metadata'}).total,0);assert.equal(f.gallery.listImages().searchIndex.partial,true);await f.ready();assert.equal(f.gallery.listImages({q:'later metadata'}).total,1);
});

test('migration and restart rebuild stored metadata in bounded batches without opening originals',async t=>{
  const f=await fixture(t);for(let i=0;i<135;i++)f.add('image_'+i,{metadata:{positive:'retained cached phrase '+i,raw:{large:'x'.repeat(32768)}}});await f.ready();
  const before=f.db.prepare('SELECT id,metadata,annotation,summary FROM images ORDER BY id').all();
  // Simulate a previous search projection revision. No synchronous JSON rebuild
  // occurs when the service starts, including sources intentionally paused.
  f.db.exec('UPDATE gallery_search_docs SET revision=0; UPDATE gallery_search_state SET revision=0');await f.restart();assert.equal(f.gallery.listImages().searchIndex.pending,135);assert.equal(f.gallery.listImages({q:'retained cached phrase'}).total,135);
  const search=createGallerySearch(f.db);search.step({includePaused:true});const partial=f.gallery.listImages().searchIndex;assert.ok(partial.completed>0&&partial.completed<=8);assert.equal(partial.pending,135-partial.completed);await f.restart();assert.equal(f.gallery.listImages().searchIndex.completed,partial.completed);
  await f.ready();assert.equal(f.gallery.listImages().searchIndex.pending,0);assert.equal(f.db.prepare('SELECT min(revision) AS revision FROM gallery_search_docs').get().revision,GALLERY_SEARCH_REVISION);assert.deepEqual(f.db.prepare('SELECT id,metadata,annotation,summary FROM images ORDER BY id').all(),before);assert.equal(f.gallery.listSources()[0].progress.search.completed,135);
});

test('index publication failures retain old snapshot, persist a failed state, and retry without originals',async t=>{
  const f=await fixture(t);f.add('one',{metadata:{positive:'old snapshot'}});await f.ready();
  f.db.exec("CREATE TRIGGER fail_search BEFORE UPDATE ON gallery_search_docs BEGIN SELECT RAISE(ABORT,'fixture index failure'); END;");f.db.prepare('UPDATE images SET metadata=? WHERE id=?').run(JSON.stringify({positive:'new snapshot',references:[],parameters:[]}),'one');await f.ready();
  assert.equal(f.gallery.listImages({q:'old snapshot'}).total,1);assert.equal(f.gallery.listImages({q:'new snapshot'}).total,0);assert.deepEqual(f.gallery.listImages().searchIndex,{total:1,completed:0,pending:0,failed:1,metadataPending:0,metadataFailed:0,presencePending:0,partial:true});
  await f.restart();assert.equal(f.gallery.listImages().searchIndex.failed,1);f.db.exec('DROP TRIGGER fail_search');await f.gallery.resumeSource('source');await f.gallery.waitForScans();await f.gallery.waitForSearch();assert.equal(f.gallery.listSources()[0].status,'error','Offline source stays honestly unavailable while cached search preparation succeeds.');assert.equal(f.gallery.listImages({q:'new snapshot'}).total,1);assert.equal(f.gallery.listImages().searchIndex.failed,0);
});

test('a catalog predating search tables starts without eagerly reading every metadata document',async t=>{
  const f=await fixture(t);for(let i=0;i<70;i++)f.add('legacy_'+i,{metadata:{positive:'legacy cached metadata',raw:{large:'z'.repeat(65536)}}});await f.gallery.close();
  for(const name of ['gallery_search_insert','gallery_search_update','gallery_search_fts_insert','gallery_search_fts_delete','gallery_search_fts_update'])f.db.exec(`DROP TRIGGER ${name}`);
  for(const name of ['gallery_search_fts','gallery_search_docs','gallery_search_queue','gallery_search_state','gallery_search_references','gallery_search_hashes'])f.db.exec(`DROP TABLE ${name}`);
  await f.restart();assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM gallery_search_docs').get().n,0);assert.equal(f.gallery.listImages({q:'legacy_69'}).total,1);assert.equal(f.gallery.listImages({q:'legacy cached metadata'}).total,0);assert.equal(f.gallery.listImages().searchIndex.pending,70);
  await f.ready();assert.equal(f.gallery.listImages({q:'legacy cached metadata'}).total,70);assert.equal(f.gallery.listImages().searchIndex.partial,false);
});

test('each background batch selects pending IDs without sorting the entire remaining queue',async t=>{
  const f=await fixture(t);for(let i=0;i<80;i++)f.add('queued_'+i,{metadata:{positive:'queued search document'}});
  const reads=[],writes=[],observed={prepare(sql){reads.push(sql);return f.db.prepare(sql);},exec(sql){writes.push(sql);return f.db.exec(sql);},function(...args){return f.db.function(...args);}};
  const search=createGallerySearch(observed);search.step({includePaused:true});const sql=reads.find(sql=>sql.startsWith('SELECT q.image_id,i.source_id FROM gallery_search_queue'));
  assert.ok(sql);const plan=f.db.prepare('EXPLAIN QUERY PLAN '+sql).all().map(r=>r.detail).join('\n');assert.match(plan,/gallery_search_pending/);assert.doesNotMatch(plan,/TEMP B-TREE/,'Every eight-row batch must not sort all remaining IDs.');
  assert.equal(writes.filter(sql=>sql==='SAVEPOINT gallery_search_batch').length,1);assert.equal(writes.filter(sql=>sql==='RELEASE gallery_search_batch').length,1);const completed=f.gallery.listImages().searchIndex.completed;assert.ok(completed>0&&completed<=8,'The time budget may finish a batch early on a slower machine.');
});
