import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,readFile,rm,rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join,resolve,relative,isAbsolute,sep,basename } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createApp } from '../server.mjs';

const chunk=(key,value)=>{const body=Buffer.from(key+'\0'+value),head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write('tEXt',4);return Buffer.concat([head,body,Buffer.alloc(4)]);};
const image=references=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]),chunk('civitai',JSON.stringify({resources:references})),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);
const modelBytes=()=>{const header=Buffer.from(JSON.stringify({__metadata__:{'modelspec.architecture':'stable-diffusion-xl-v1-base'},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}})),size=Buffer.alloc(8);size.writeBigUInt64LE(BigInt(header.length));return Buffer.concat([size,header,Buffer.from([0,0])]);};
async function until(read,done){for(let i=0;i<1000;i++){const value=await read();if(done(value))return value;await pause(5);}assert.fail('Background operation did not finish');}
async function removeFixture(dir){const rel=relative(resolve(tmpdir()),resolve(dir));assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep)&&basename(dir).startsWith('awiw-related-'));await rm(dir,{recursive:true,force:true});}
async function fixture(t,{duplicate=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-related-')),dataDir=join(dir,'data'),modelDir=join(dir,'checkpoints'),images=join(dir,'images');await mkdir(modelDir);await mkdir(images);
 const bytes=modelBytes();await writeFile(join(modelDir,'landscape.safetensors'),bytes);if(duplicate)await writeFile(join(modelDir,'copy.safetensors'),bytes);
 const library=await createLibrary({dataDir});const modelSource=await library.addSource(modelDir);await library.scanSource(modelSource.id);await until(()=>library.listSources()[0],s=>s.status!=='scanning');
 for(const model of library.listModels().items){await library.hashModel(model.id);await until(()=>library.getModel(model.id),m=>m.hashStatus!=='hashing');}
 const target=library.listModels().items.find(m=>m.file==='landscape.safetensors');assert.equal(target.hashStatus,'ready');
 let outbound=0;const civitai=await createCivitaiService({dataDir,library,fetchImpl:async()=>{outbound++;throw new Error('No network is allowed in related-image reads');}});
 const resolverCalls=[];const gallery=await createGalleryService({dataDir,preparationDelayMs:60000,library,getRelationCatalog:civitai.relationCatalog,subscribeRelations:civitai.subscribeRelations,createRelationResolver:()=>{const resolve=civitai.createResourceResolver();return(refs,options)=>{resolverCalls.push({...options,prepared:true});return resolve(refs,options);};},resolveResources:async(refs,options)=>{resolverCalls.push(options);return civitai.resolveResources(refs,options);}});
 t.after(async()=>{await gallery.close();await civitai.close();await library.close();await removeFixture(dir);});
 async function addImages(definitions){for(const [name,refs]of Object.entries(definitions))await writeFile(join(images,name),image(refs));const source=gallery.listSources()[0]||await gallery.addSource(images,{watch:false});if(gallery.listSources()[0]?.status==='ready')await gallery.scanSource(source.id);await gallery.waitForScans();return source;}
 const get=name=>gallery.listImages({q:name}).items.find(i=>i.file===name);
 async function read(...names){for(const name of names)await gallery.detail(get(name).id);await gallery.waitForRelations();}
 return{dir,dataDir,modelDir,images,library,civitai,gallery,target,modelSource,get,read,addImages,resolverCalls,outbound:()=>outbound};
}
function cacheProvider(f){
 const version={id:22,modelId:11,name:'v1',modelName:'Landscape',type:'Checkpoint',baseModel:'SDXL 1.0',creator:'Fixture',triggerWords:[],images:[],files:[{id:33,name:f.target.file,format:'safetensors',hashes:{SHA256:f.target.hash.toUpperCase()}}]};f.civitai.storeVersion(version);
 const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));try{db.prepare('INSERT INTO matches VALUES(?,?,?)').run(f.target.id,[f.target.id,f.target.path,f.target.sizeBytes,f.target.modifiedAt,f.target.hash].join('|'),JSON.stringify({status:'matched',version,fileId:33,algorithm:'SHA256',digest:f.target.hash.toUpperCase()}));}finally{db.close();}
}

test('related images rank exact/resource before candidates, deduplicate references and report only read-cache coverage',async t=>{
 const f=await fixture(t);cacheProvider(f);const exact={type:'checkpoint',hashes:{SHA256:f.target.hash}};
 await f.addImages({'exact.png':[exact,{...exact,name:'same model again'}],'resource.png':[{type:'checkpoint',air:'urn:air:sdxl:checkpoint:civitai:11@22+33.safetensors'}],'name.png':[{type:'checkpoint',name:'folder\\landscape.safetensors'}],'short.png':[{type:'checkpoint',hashes:{AutoV2:f.target.hash.slice(0,10)}}],'unread.png':[exact],'unknown.png':[{type:'checkpoint',name:'another-model'}]});
 await f.read('exact.png','resource.png','name.png','short.png','unknown.png');
 const originals=await Promise.all(['exact.png','resource.png','unread.png'].map(name=>readFile(join(f.images,name))));
 const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'));const before=db.prepare('SELECT id,metadata,summary,metadata_revision FROM images ORDER BY id').all();
 const local=await f.gallery.detail(f.get('exact.png').id);assert.equal(local.relations[0]?.candidates[0]?.id,f.target.id,JSON.stringify({metadata:local.metadata,relations:local.relations}));
 const preparedCalls=f.resolverCalls.length;
 const result=await f.gallery.relatedImages(f.target.id);assert.equal(result.total,4);assert.deepEqual(result.coverage,{indexedImages:6,metadataReadImages:5});assert.equal(result.limit,24);assert.equal(result.offset,0);
 assert.equal(result.items[0].file,'exact.png');assert.equal(result.items[0].confidence,'exact');assert.deepEqual(new Set(result.items.slice(1,3).map(i=>i.file)),new Set(['resource.png','name.png']));assert.ok(result.items.slice(1,3).every(i=>i.confidence==='resource'));assert.equal(result.items[3].file,'short.png');assert.equal(result.items[3].confidence,'candidate');
 assert.equal(result.items[0].basis,'SHA256');assert.equal(result.items.find(i=>i.file==='resource.png').basis,'Civitai version/file');assert.equal(result.items.find(i=>i.file==='name.png').basis,'filename');assert.equal(result.items.filter(i=>i.file==='exact.png').length,1);assert.ok(result.items.every(i=>i.thumbnailUrl&&i.previewUrl&&i.id));
 const page=await f.gallery.relatedImages(f.target.id,{limit:2,offset:1});assert.equal(page.total,4);assert.deepEqual(page.items.map(i=>i.id),result.items.slice(1,3).map(i=>i.id));assert.deepEqual((await f.gallery.relatedImages(f.target.id,{offset:99})).items,[]);
 assert.equal(f.resolverCalls.length,preparedCalls,'Repeated endpoint reads and pagination only read prepared relations');assert.deepEqual(result.relationIndex,{total:6,completed:5,pending:1,failed:0,partial:true});assert.ok(result.items.every(item=>item.stale===false));
 assert.deepEqual(db.prepare('SELECT id,metadata,summary,metadata_revision FROM images ORDER BY id').all(),before);db.close();assert.equal(f.outbound(),0);assert.ok(f.resolverCalls.every(options=>options.remote===false));
 assert.deepEqual(await Promise.all(['exact.png','resource.png','unread.png'].map(name=>readFile(join(f.images,name)))),originals);
});
test('unread metadata is not extracted by relation reads and outdated metadata keeps stale saved matches',async t=>{
 const f=await fixture(t);await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});assert.deepEqual((await f.gallery.relatedImages(f.target.id)).coverage,{indexedImages:1,metadataReadImages:0});assert.equal(f.resolverCalls.length,0);
 await f.read('one.png');const calls=f.resolverCalls.length,db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'));db.prepare('UPDATE images SET metadata_revision=1').run();db.close();const result=await f.gallery.relatedImages(f.target.id);assert.equal(result.total,1);assert.equal(result.items[0].stale,true);assert.equal(result.relationIndex.pending,1);assert.equal(result.coverage.metadataReadImages,0);assert.equal(f.gallery.listImages().items[0].preparationStatus,'pending');assert.equal(f.resolverCalls.length,calls);
});
test('changed images retain saved relations until detection and refresh in the background after rescan',async t=>{
 const f=await fixture(t),source=await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});await f.read('one.png');assert.equal((await f.gallery.relatedImages(f.target.id)).total,1);
 const id=f.get('one.png').id;await writeFile(join(f.images,'one.png'),image([{type:'checkpoint',name:'another-model'}]));assert.equal((await f.gallery.relatedImages(f.target.id)).total,1);
 await assert.rejects(f.gallery.handle({method:'GET',path:`/api/gallery/images/${id}/file`}),e=>e.statusCode===409,'Original media is validated even while saved relations remain available');
 await f.gallery.scanSource(source.id);await f.gallery.waitForScans();const result=await f.gallery.relatedImages(f.target.id);assert.equal(result.total,1);assert.equal(result.items[0].stale,true);assert.equal(result.coverage.metadataReadImages,0);assert.equal(f.gallery.listImages().items[0].preparationStatus,'pending');
 await f.gallery.waitForPreparation();assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);assert.equal((await f.gallery.relatedImages(f.target.id)).relationIndex.pending,0);
});
test('deleted images leave the related list as soon as a scan marks them missing',async t=>{
 const f=await fixture(t),source=await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});await f.read('one.png');const id=f.get('one.png').id;
 await rm(join(f.images,'one.png'));assert.equal((await f.gallery.relatedImages(f.target.id)).total,1,'Related-list reads do not reopen original files');
 await f.gallery.scanSource(source.id);await f.gallery.waitForScans();assert.equal(f.gallery.listImages().items.find(item=>item.id===id).availability,'missing');assert.equal((await f.gallery.relatedImages(f.target.id)).total,0,'Missing files are hidden before the relation worker runs');
 await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);assert.equal((await f.gallery.relatedImages(f.target.id)).relationIndex.pending,0);
});
test('a cached relation does not bypass original-file path confinement',async t=>{
 const f=await fixture(t);await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});await f.read('one.png');const id=f.get('one.png').id;
 const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'));db.prepare('UPDATE images SET relative_path=? WHERE id=?').run(join('..','outside.png'),id);db.close();
 assert.equal((await f.gallery.relatedImages(f.target.id)).total,1);await assert.rejects(f.gallery.handle({method:'GET',path:`/api/gallery/images/${id}/file`}),e=>e.statusCode===403);assert.equal(f.outbound(),0);
});
test('unverified Gallery folders and replaced folder identities cannot confirm cached relations',async t=>{
 const f=await fixture(t),source=await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});await f.read('one.png');const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'));
 db.prepare("UPDATE sources SET status='error' WHERE id=?").run(source.id);assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);db.prepare("UPDATE sources SET status='ready' WHERE id=?").run(source.id);db.close();
 const id=f.get('one.png').id;await rename(f.images,f.images+'-old');await mkdir(f.images);await writeFile(join(f.images,'one.png'),image([{type:'checkpoint',hashes:{SHA256:f.target.hash}}]));assert.equal((await f.gallery.relatedImages(f.target.id)).total,1,'Saved connections stay visible until the folder change is detected');
 await assert.rejects(f.gallery.handle({method:'GET',path:`/api/gallery/images/${id}/file`}),e=>e.statusCode===409);
 await f.gallery.scanSource(source.id);await f.gallery.waitForScans();assert.equal(f.gallery.listSources()[0].status,'error');assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);
});
test('changed or unverified target model cannot reuse a previously cached full-hash match',async t=>{
 const f=await fixture(t);await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}]});await f.read('one.png');assert.equal((await f.gallery.relatedImages(f.target.id)).total,1);
 const db=new DatabaseSync(join(f.dataDir,'library.sqlite3'));db.prepare("UPDATE sources SET status='error' WHERE id=?").run(f.modelSource.id);assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);db.prepare("UPDATE sources SET status='ready' WHERE id=?").run(f.modelSource.id);db.close();
 await writeFile(f.target.path,Buffer.concat([modelBytes(),Buffer.from('changed')]));assert.equal((await f.gallery.relatedImages(f.target.id)).total,1);
 await f.library.scanSource(f.modelSource.id);await until(()=>f.library.listSources()[0],s=>s.status!=='scanning');await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);
});
test('ambiguous local hash matches remain candidates and invalid models/pages are rejected',async t=>{
 const f=await fixture(t,{duplicate:true});await f.addImages({'one.png':[{type:'checkpoint',hashes:{SHA256:f.target.hash}}],'short.png':[{type:'checkpoint',hashes:{AutoV2:f.target.hash.slice(0,10)}}]});await f.read('one.png','short.png');
 const result=await f.gallery.relatedImages(f.target.id);assert.equal(result.total,2);assert.ok(result.items.every(i=>i.confidence==='candidate'));assert.equal(result.items.find(i=>i.file==='one.png').basis,'ambiguous local matches');
 await assert.rejects(f.gallery.relatedImages('not-a-model'),e=>e.statusCode===404);for(const query of [{limit:0},{limit:121},{offset:-1},{offset:1.5},{limit:'bad'}])await assert.rejects(f.gallery.relatedImages(f.target.id,query),e=>e.statusCode===400);
});
test('a stale Civitai provider cache cannot turn an AIR reference into a confirmed local resource',async t=>{
 const f=await fixture(t);cacheProvider(f);await f.addImages({'resource.png':[{type:'checkpoint',air:'urn:air:sdxl:checkpoint:civitai:11@22+33.safetensors'}]});await f.read('resource.png');
 const current=await f.gallery.relatedImages(f.target.id);assert.equal(current.items[0]?.confidence,'resource');
 const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'));db.prepare("UPDATE matches SET revision='outdated-file-revision'").run();db.close();f.gallery.refreshRelations();await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages(f.target.id)).total,0);assert.equal(f.outbound(),0);
});
test('HTTP models related-images route serves bounded read-only results and valid errors',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'awiw-related-http-'));const app=await createApp({dataDir:join(dir,'data')});t.after(async()=>{await app.close();await removeFixture(dir);});
 const folder=join(dir,'checkpoints');await mkdir(folder);await writeFile(join(folder,'landscape.safetensors'),modelBytes());const source=await app.library.addSource(folder);await app.library.scanSource(source.id);await until(()=>app.library.listSources()[0],s=>s.status!=='scanning');const id=app.library.listModels().items[0].id;
 await listenForFetch(app.server);const origin=`http://127.0.0.1:${app.server.address().port}`;
 const response=await fetch(`${origin}/api/models/${id}/related-images?limit=3&offset=0`);assert.equal(response.status,200);assert.deepEqual(await response.json(),{items:[],total:0,coverage:{indexedImages:0,metadataReadImages:0},limit:3,offset:0,relationIndex:{total:0,completed:0,pending:0,failed:0,partial:false}});
 assert.equal((await fetch(`${origin}/api/models/missing/related-images`)).status,404);assert.equal((await fetch(`${origin}/api/models/${id}/related-images?offset=-1`)).status,400);
});
