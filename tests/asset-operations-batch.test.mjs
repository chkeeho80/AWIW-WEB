import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import sharp from 'sharp';
import {setTimeout as delay} from 'node:timers/promises';
import {DatabaseSync} from 'node:sqlite';
import {createLibrary} from '../backend/library.mjs';
import {createGalleryService} from '../backend/gallery.mjs';
import {createAssetMovesService} from '../backend/asset-moves.mjs';
import {createAssetDeletionsService} from '../backend/asset-deletions.mjs';

const png=await sharp({create:{width:4,height:4,channels:3,background:'#778866'}}).png().toBuffer();
async function scan(service,kind,id){await service.scanSource(id);if(kind==='image')await service.waitForScans();else{for(let i=0;i<1000&&service.listSources().find(s=>s.id===id).status==='scanning';i++)await delay(5);assert.equal(service.listSources().find(s=>s.id===id).status,'ready');}}
async function fixture(t,kind='model',options={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-asset-ops-')),from=path.join(root,'source'),to=path.join(root,'target'),dataDir=path.join(root,'data');await fs.mkdir(from);await fs.mkdir(to);await fs.mkdir(path.join(to,'nested'));
 const ext=kind==='model'?'.ckpt':'.png';for(const name of ['First','Second'])await fs.writeFile(path.join(from,name+ext),kind==='model'?name+' bytes':png);
 if(kind==='model')await fs.writeFile(path.join(from,'First.metadata.json'),'{"description":"retained companion"}');
 const service=kind==='model'?await createLibrary({dataDir}):await createGalleryService({dataDir,preparationDelayMs:60000});const source=await service.addSource(from),destination=await service.addSource(to);await scan(service,kind,source.id);await scan(service,kind,destination.id);
 const list=()=>kind==='model'?service.listModels().items:service.listImages().items,items=list().sort((a,b)=>a.file.localeCompare(b.file));
 const library=kind==='model'?service:null,gallery=kind==='image'?service:null,settings={dataDir,library,gallery,...options};const moves=await createAssetMovesService(settings),deletions=await createAssetDeletionsService({...settings,removeFile:async(file,o)=>{await o.validate();await fs.unlink(file);}});
 t.after(async()=>{await moves.close();await deletions.close();await service.close();const relative=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative)&&path.basename(root).startsWith('awiw-asset-ops-'));await fs.rm(root,{recursive:true,force:true});});
 const selected=items.map(i=>({kind,assetId:i.id}));return{root,from,to,dataDir,source,destination,items,selected,service,moves,deletions,kind,ext};
}
const apply=(service,review,extra={})=>service.apply({reviewId:review.id,nonce:review.nonce,...extra});
for(const kind of ['model','image'])test(`${kind}: batch deletion preserves every file/record until the final method choice`,async t=>{
 const f=await fixture(t,kind),{review}=await f.deletions.review({items:f.selected,deleteMetadata:true});assert.equal(review.mode,null);assert.equal(review.items.length,2);
 await assert.rejects(apply(f.deletions,review),{statusCode:400});for(const i of f.items){await fs.stat(path.join(f.from,i.file));assert.ok(f.service.getDeletionAsset(i.id));}
 const done=await apply(f.deletions,review,{mode:'permanent'});assert.equal(done.operation.status,'completed');assert.equal(done.assets.length,2);assert.ok(done.assets.every(a=>a.recordRemoved));assert.equal((await apply(f.deletions,review,{mode:'recycle'})).operation.mode,'permanent');
});
test('batch deletion stale second item rejects before deleting the first',async t=>{
 const f=await fixture(t),{review}=await f.deletions.review({items:f.selected,deleteMetadata:true});await fs.appendFile(path.join(f.from,f.items[1].file),'changed');await assert.rejects(apply(f.deletions,review,{mode:'permanent'}),{statusCode:409});assert.equal(await fs.readFile(path.join(f.from,f.items[0].file),'utf8'),'First bytes');
});
for(const kind of ['model','image'])test(`${kind}: move retains IDs, metadata and local associations across rescans`,async t=>{
 const f=await fixture(t,kind),id=f.items[0].id;let hash;
 if(kind==='model'){await f.service.hashModel(id);await f.service.waitForHash(id);hash=f.service.getModel(id).hash;}
 else{await f.service.detail(id);await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/favorite`,body:{favorite:true}});await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{positive:'keep my edit',notes:'keep'}});const {data:c}=await f.service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Saved'}});await f.service.handle({method:'POST',path:`/api/gallery/images/${id}/collections`,body:{ids:[c.id]}});}
 const {review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id,relativePath:'nested'}});assert.equal(review.files.length,kind==='model'?3:2);for(const i of f.items)await fs.stat(path.join(f.from,i.file));
 const done=await apply(f.moves,review);assert.equal(done.operation.status,'completed',JSON.stringify(done));assert.equal(done.assets.length,2);for(const i of f.items){await assert.rejects(fs.stat(path.join(f.from,i.file)),{code:'ENOENT'});await fs.stat(path.join(f.to,'nested',i.file));assert.equal(f.service.getDeletionAsset(i.id).sourceId,f.destination.id);}
 await scan(f.service,kind,f.source.id);await scan(f.service,kind,f.destination.id);
 if(kind==='model'){assert.equal(f.service.getModel(id).hash,hash);assert.equal(await fs.readFile(path.join(f.to,'nested','First.metadata.json'),'utf8'),'{"description":"retained companion"}');}
 else{const detail=await f.service.detail(id);assert.equal(detail.favorite,true);assert.equal(detail.annotation.positive,'keep my edit');assert.equal(detail.collections.length,1);}
 assert.equal((await apply(f.moves,review)).operation.status,'completed');
});
test('registered folder browsing includes empty subfolders and rejects traversal/junctions',async t=>{
 const f=await fixture(t);const list=await f.moves.destinations({kind:'model',sourceId:f.destination.id});assert.equal(list.folders[0].relativePath,'nested');await assert.rejects(f.moves.destinations({kind:'model',sourceId:f.destination.id,relativePath:'../source'}),{statusCode:400});
 await fs.symlink(f.from,path.join(f.to,'linked'),process.platform==='win32'?'junction':'dir');assert.equal((await f.moves.destinations({kind:'model',sourceId:f.destination.id})).folders.some(x=>x.name==='linked'),false);await assert.rejects(f.moves.review({items:f.selected,destination:{sourceId:f.destination.id,relativePath:'linked'}}),{statusCode:409});
});
test('destination collision after review rejects the whole batch without overwriting',async t=>{
 const f=await fixture(t),{review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}});await fs.writeFile(path.join(f.to,f.items[1].file),'do not overwrite');await assert.rejects(apply(f.moves,review),{statusCode:409});for(const i of f.items)await fs.stat(path.join(f.from,i.file));assert.equal(await fs.readFile(path.join(f.to,f.items[1].file),'utf8'),'do not overwrite');
});
test('cross-volume fallback verifies bytes and retains model hashes',async t=>{
 const f=await fixture(t,'model',{io:{...fs,link:async()=>{throw Object.assign(new Error('other volume'),{code:'EXDEV'});}}});const id=f.items[0].id;await f.service.hashModel(id);await f.service.waitForHash(id);const hash=f.service.getModel(id).hash;
 const {review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}}),done=await apply(f.moves,review);assert.equal(done.operation.status,'completed',done.operation.error);assert.equal(await fs.readFile(path.join(f.to,'First.ckpt'),'utf8'),'First bytes');assert.equal(f.service.getModel(id).hash,hash);
});
test('unlink failure rolls back its item without deleting other successful transfers',async t=>{
 let failed=false;const f=await fixture(t,'model',{io:{...fs,unlink:async file=>{if(!failed&&path.basename(file)==='First.metadata.json'){failed=true;throw new Error('locked companion');}return fs.unlink(file);}}});const {review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}}),done=await apply(f.moves,review);assert.equal(done.operation.status,'partial',JSON.stringify(done));assert.equal(done.operation.items[0].status,'failed');assert.equal(done.operation.items[1].status,'completed');assert.equal(await fs.readFile(path.join(f.from,'First.ckpt'),'utf8'),'First bytes');await assert.rejects(fs.stat(path.join(f.to,'First.ckpt')),{code:'ENOENT'});assert.equal(f.service.getDeletionAsset(f.items[0].id).sourceId,f.source.id);
});
test('saved missing destination record blocks moving into that identity',async t=>{
 const f=await fixture(t);await fs.writeFile(path.join(f.to,'First.ckpt'),'former file');await scan(f.service,'model',f.destination.id);await fs.unlink(path.join(f.to,'First.ckpt'));await scan(f.service,'model',f.destination.id);await assert.rejects(f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}}),/saved model record/);
});

test('new model sidecar after review requires a new review instead of leaving it behind',async t=>{
 const f=await fixture(t),{review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}});await fs.writeFile(path.join(f.from,'First.preview.jpg'),'new');await assert.rejects(apply(f.moves,review),/contents changed/);assert.equal(await fs.readFile(path.join(f.from,'First.ckpt'),'utf8'),'First bytes');
});
test('Gallery destination source cannot be unregistered while a move lease is held',async t=>{
 const f=await fixture(t,'image'),release=await f.service.acquireAssetLease(f.items.map(i=>i.id),{sourceIds:[f.destination.id]});try{await assert.rejects(f.service.handle({method:'DELETE',path:'/api/gallery/sources/'+f.destination.id}),{statusCode:409});}finally{release();}
});
test('Gallery move keeps the prepared thumbnail and workflow metadata at the new revision',async t=>{
 const f=await fixture(t,'image'),id=f.items[0].id;await f.service.detail(id);await f.service.waitForPreparation();const db=new DatabaseSync(path.join(f.dataDir,'gallery.sqlite3'));const before=db.prepare('SELECT metadata,metadata_revision,thumbnail_signature FROM images WHERE id=?').get(id);assert.ok(before.thumbnail_signature);
 const {review}=await f.moves.review({items:[f.selected[0]],destination:{sourceId:f.destination.id}});const done=await apply(f.moves,review);assert.equal(done.operation.status,'completed',done.operation.error);const after=db.prepare('SELECT metadata,metadata_revision,metadata_signature,thumbnail_signature,signature FROM images WHERE id=?').get(id);assert.equal(after.metadata,before.metadata);assert.equal(after.metadata_revision,before.metadata_revision);assert.equal(after.metadata_signature,after.signature);assert.equal(after.thumbnail_signature,after.signature);db.close();
});
test('journal restart reports completed moves without moving the file a second time',async t=>{
 const f=await fixture(t),{review}=await f.moves.review({items:f.selected,destination:{sourceId:f.destination.id}});await apply(f.moves,review);const db=new DatabaseSync(path.join(f.dataDir,'asset-moves.sqlite3'));const op=JSON.parse(db.prepare('SELECT payload FROM moves WHERE id=?').get(review.id).payload);op.status='applying';db.prepare('UPDATE moves SET payload=? WHERE id=?').run(JSON.stringify(op),review.id);db.close();
 const recovered=await createAssetMovesService({dataDir:f.dataDir,library:f.service});try{assert.equal((await apply(recovered,review)).operation.status,'completed');}finally{await recovered.close();}
});
