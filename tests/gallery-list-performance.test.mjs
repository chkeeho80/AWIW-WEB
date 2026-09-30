import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';

test('cached pages avoid sorting every tied image or scanning large metadata for favorite counts',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-list-plan-')),gallery=await createGalleryService({dataDir:dir}),db=new DatabaseSync(join(dir,'gallery.sqlite3'));
 t.after(async()=>{db.close();await gallery.close();await rm(dir,{recursive:true,force:true});});
 db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status,paused) VALUES('fixture',?,?,'Synthetic SQL fixture','fixture','ready',1)").run(join(dir,'not-an-original'),join(dir,'not-an-original'));
 const insert=db.prepare("INSERT INTO images(id,source_id,relative_path,relative_key,file,folder,format,size,modified,signature,seen_token,metadata,favorite) VALUES(?,'fixture',?,?,?,'','png',100,'2026-01-01','fixture','',?,?)");
 db.exec('BEGIN');for(let i=0;i<130;i++){const id=`image_${String(i).padStart(3,'0')}`,file=id+'.png';insert.run(id,file,file,file,JSON.stringify({raw:'x'.repeat(65536),positive:i===100?'specific_metadata_match':'sample'}),i%10===0?1:0);}db.exec('COMMIT');
 const pagePlan=db.prepare('EXPLAIN QUERY PLAN SELECT i.id,i.file,i.summary,s.name FROM images i JOIN sources s ON s.id=i.source_id ORDER BY i.modified DESC,i.id LIMIT 60 OFFSET 60').all().map(r=>r.detail).join('\n');
 assert.doesNotMatch(pagePlan,/TEMP B-TREE/,'Tied timestamps must not sort the entire library before returning a page.');
 const countPlan=db.prepare('EXPLAIN QUERY PLAN SELECT COUNT(*) FROM images WHERE favorite=1').all().map(r=>r.detail).join('\n');assert.match(countPlan,/COVERING INDEX/);assert.doesNotMatch(countPlan,/^SCAN images$/m);
 const first=gallery.listImages(),second=gallery.listImages({offset:60});assert.equal(first.total,130);assert.equal(first.favorites,13);assert.deepEqual(first.items.map(i=>i.id),Array.from({length:60},(_,i)=>`image_${String(i).padStart(3,'0')}`));assert.equal(second.items[0].id,'image_060');assert.equal(second.items.at(-1).id,'image_119');assert.ok(first.items.every(item=>!Object.hasOwn(item,'metadata')&&!Object.hasOwn(item,'annotation')));
 assert.equal(gallery.listImages({favorite:true}).total,13);await gallery.waitForSearch({includePaused:true});assert.equal(gallery.listImages({q:'specific_metadata_match'}).items[0].id,'image_100');
 await gallery.handle({method:'POST',path:'/api/gallery/images/image_001/favorite',body:{favorite:true}});assert.equal(gallery.listImages().favorites,14);
});
