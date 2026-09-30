import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp,mkdir,writeFile,readFile,rm,rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createGalleryService } from '../backend/gallery.mjs';
const chunk=(key,text)=>{const data=Buffer.from(key+'\0'+text);const head=Buffer.alloc(8);head.writeUInt32BE(data.length);head.write('tEXt',4);return Buffer.concat([head,data,Buffer.alloc(4)]);};
function image(prompt='sunny hillside'){const head=Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]);return Buffer.concat([head,chunk('parameters',prompt+'\nSteps: 20, Seed: 13, Model: hillside, Model hash: abcdef1234'),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);}
async function setup(t,options={}){const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-')),source=join(dir,'images'),dataDir=join(dir,'data');await mkdir(join(source,'nested'),{recursive:true});const original=image();await writeFile(join(source,'one.png'),original);await writeFile(join(source,'nested','two.png'),image('second scene'));await writeFile(join(source,'ignore.txt'),'not an image');const service=await createGalleryService({dataDir,preparationDelayMs:60000,...options});t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});return{dir,source,dataDir,original,service};}

test('recursive index persists favorites, annotations and collections without changing originals',async t=>{
 const{source,original,service}=await setup(t);const s=await service.addSource(source);await service.waitForScans();assert.equal(service.listSources()[0].status,'ready');assert.equal(service.listImages().total,2);const row=service.listImages({q:'one.png'}).items[0];const detail=await service.detail(row.id);assert.equal(detail.metadata.positive,'sunny hillside');assert.equal(detail.width,2);
 await service.handle({method:'POST',path:`/api/gallery/images/${row.id}/favorite`,body:{favorite:true}});assert.equal(service.listImages({favorite:true}).total,1);
 await service.handle({method:'POST',path:`/api/gallery/images/${row.id}/annotation`,body:{positive:'local edit',negative:'blur',notes:'Review'}});const edited=await service.detail(row.id);assert.equal(edited.metadata.positive,'local edit');assert.equal(edited.originalMetadata.positive,'sunny hillside');
 const c=await service.handle({method:'POST',path:'/api/gallery/collections',body:{name:'Study'}});await service.handle({method:'POST',path:`/api/gallery/images/${row.id}/collections`,body:{ids:[c.data.id]}});assert.equal(service.listImages({collectionId:c.data.id}).total,1);assert.equal(service.listImages({q:'local edit'}).total,1);
 assert.deepEqual(await readFile(join(source,'one.png')),original);await service.scanSource(s.id);await service.waitForScans();assert.equal(service.listImages({favorite:true}).items[0].id,row.id);assert.equal((await service.detail(row.id)).metadata.positive,'local edit');
 await service.handle({method:'DELETE',path:`/api/gallery/sources/${s.id}`,body:{}});assert.equal(service.listImages().total,0);assert.deepEqual(await readFile(join(source,'one.png')),original);
});
test('missing files are retained as missing; changed files invalidate metadata cache',async t=>{
 const{source,service}=await setup(t);const s=await service.addSource(source);await service.waitForScans();const row=service.listImages({q:'one.png'}).items[0];await service.detail(row.id);await writeFile(join(source,'one.png'),image('different content and size'));assert.equal((await service.detail(row.id)).metadata.positive,'sunny hillside');await assert.rejects(service.handle({method:'GET',path:`/api/gallery/images/${row.id}/file`}),e=>e.statusCode===409);await service.scanSource(s.id);await service.waitForScans();assert.equal(service.listImages({q:'one.png'}).items[0].stale,true);await service.waitForPreparation();assert.equal((await service.detail(row.id)).metadata.positive,'different content and size');await rename(join(source,'one.png'),join(source,'one.txt'));await service.scanSource(s.id);await service.waitForScans();assert.equal(service.listImages({q:'one.png'}).items[0].availability,'missing');
});
test('path traversal and changed root identity cannot expose files outside the authorized source',async t=>{
 const{dir,source,dataDir,service}=await setup(t);await service.addSource(source);await service.waitForScans();const row=service.listImages({q:'one.png'}).items[0];await writeFile(join(dir,'secret.png'),image('outside'));const db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));try{db.prepare('UPDATE images SET relative_path=? WHERE id=?').run('..'+(process.platform==='win32'?'\\':'/')+'secret.png',row.id);await assert.rejects(service.handle({method:'GET',path:`/api/gallery/images/${row.id}/file`}),e=>e.statusCode===403);db.prepare('UPDATE images SET relative_path=? WHERE id=?').run('one.png',row.id);}finally{db.close();}await rename(source,source+'-old');await mkdir(source);await writeFile(join(source,'one.png'),image('replacement'));await assert.rejects(service.handle({method:'GET',path:`/api/gallery/images/${row.id}/file`}),e=>e.statusCode===409);
});
test('registration rejects overlapping roots and filters use literal search characters',async t=>{
 const{source,service}=await setup(t);await service.addSource(source);await service.waitForScans();await assert.rejects(service.addSource(join(source,'nested')),e=>e.statusCode===409);assert.equal(service.listImages({q:'%'}).total,0);assert.equal(service.listImages({folder:'nested'}).total,1);assert.equal(service.listImages({format:'webp'}).total,0);assert.equal(service.listImages({offset:1,limit:1}).items.length,1);
});
test('resource resolver is local by default and network is invoked only by explicit resolve action',async t=>{
 const calls=[];const{source,service}=await setup(t,{resolveResources:async(references,options)=>{calls.push(options);return references.map(reference=>({reference,candidates:[],remote:options.remote?{modelId:'1',versionId:'2',confidence:'resource'}:null,status:'unresolved'}));}});await service.addSource(source);await service.waitForScans();const id=service.listImages().items[0].id;await service.detail(id);assert.ok(calls.length>=1);assert.ok(calls.every(call=>call.remote===false));await service.handle({method:'POST',path:`/api/gallery/images/${id}/resolve`,body:{}});await service.waitForRelations();assert.equal(calls.filter(call=>call.remote===true).length,1,'Only the explicit resolve action may contact Civitai');assert.ok(calls.filter(call=>call.remote===false).length>=1,'Background relation preparation stays local');
});
test('local relation fallback distinguishes unknown short hashes from confirmed full algorithm matches',async t=>{
 const model={id:'model_one',name:'hillside',file:'hillside.safetensors',availability:'available',hashes:[{algorithm:'AUTOV2',digest:'ABCDEF1234',status:'ready'}]};const{source,service}=await setup(t,{library:{listModels:()=>({items:[model],total:1})}});await service.addSource(source);await service.waitForScans();const d=await service.detail(service.listImages().items[0].id);assert.equal(d.relations[0].status,'candidate');assert.equal(d.relations[0].candidates[0].confidence,'candidate');assert.equal(d.relations[0].candidates[0].basis,'AutoV2');
});

test('editing reads a bounded original snapshot and rejects changed or unregistered files',async t=>{
 const{source,original,service}=await setup(t);await service.addSource(source);await service.waitForScans();
 const row=service.listImages({q:'one.png'}).items[0];
 const snapshot=await service.readImageForEdit(row.id);assert.equal(snapshot.name,'one.png');assert.deepEqual(snapshot.buffer,original);
 snapshot.buffer.fill(0);assert.deepEqual(await readFile(join(source,'one.png')),original,'The editor only receives an independent memory copy');
 await assert.rejects(service.readImageForEdit('../one.png'),error=>error.statusCode===404);
 await writeFile(join(source,'one.png'),image('changed since registration'));
 await assert.rejects(service.readImageForEdit(row.id),error=>error.statusCode===409);
});

test('offline fallback links one exact filename but keeps duplicate names and conflicting identifiers separate',async t=>{
 const model={id:'owned',name:'Unrelated display title',kind:'checkpoint',file:'ApexBlend_v10.safetensors',availability:'available',hashes:[{algorithm:'SHA256',digest:'A'.repeat(64),status:'ready'}]};
 const models=[model,{...model,id:'missing-copy',availability:'missing'},{...model,id:'wrong-kind',kind:'lora'}];
 const {source,service}=await setup(t,{library:{listModels:()=>({items:models,total:models.length})}});
 const definitions={name:{type:'checkpoint',name:'SDXL\\APEXBLEND_v10.safetensors'},conflict:{type:'checkpoint',name:model.file,hashes:{SHA256:'B'.repeat(64)}},external:{type:'checkpoint',name:model.file,versionId:12}};
 for(const [name,reference]of Object.entries(definitions))await writeFile(join(source,name+'.png'),Buffer.concat([image().subarray(0,33),chunk('civitai',JSON.stringify({resources:[reference]})),image().subarray(-12)]));
 await service.addSource(source);await service.waitForScans();
 const detail=async name=>service.detail(service.listImages().items.find(item=>item.file===name+'.png').id);
 const linked=await detail('name');assert.equal(linked.relations[0].status,'matched');assert.deepEqual(linked.relations[0].candidates,[{id:'owned',name:model.name,confidence:'resource',basis:'filename'}]);
 for(const name of ['conflict','external'])assert.deepEqual((await detail(name)).relations[0].candidates,[]);
 models.push({...model,id:'duplicate'});const ambiguous=await detail('name');assert.equal(ambiguous.relations[0].status,'candidate');assert.equal(ambiguous.relations[0].candidates.length,2);assert.ok(ambiguous.relations[0].candidates.every(candidate=>candidate.confidence==='candidate'));
});

