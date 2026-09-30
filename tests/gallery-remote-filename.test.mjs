import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,relative,resolve,isAbsolute,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';

const sha='A'.repeat(64);
const rawVersion=(overrides={})=>({id:22,modelId:11,name:'V1',baseModel:'SDXL 1.0',trainedWords:['fixture'],images:[],files:[{id:33,name:'Fanta_B.safetensors',type:'Model',metadata:{format:'SafeTensor'},hashes:{SHA256:sha}}],...overrides});
const rawModel=version=>({id:11,name:'Fanta B',type:'Checkpoint',creator:{username:'Fixture'},modelVersions:[version]});
const normalized=(overrides={})=>({id:22,modelId:11,name:'V1',modelName:'Fanta B',type:'Checkpoint',baseModel:'SDXL 1.0',creator:'Fixture',triggerWords:[],images:[],files:[{id:33,name:'Fanta_B.safetensors',type:'Model',format:'safetensors',hashes:{SHA256:sha}}],...overrides});
const local=(overrides={})=>({id:'model_1',kind:'checkpoint',name:'renamed',file:'renamed.safetensors',path:'X:/fixture/renamed.safetensors',sizeBytes:12,modifiedAt:'2026-01-01',availability:'available',hash:sha,hashStatus:'ready',hashes:[{algorithm:'SHA256',digest:sha,status:'ready'}],...overrides});
const chunk=(key,value)=>{const body=Buffer.from(key+'\0'+value),head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write('tEXt',4);return Buffer.concat([head,body,Buffer.alloc(4)]);};
const image=references=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]),chunk('civitai',JSON.stringify({resources:references})),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);

async function fixture(t,{models=[],references=[{type:'checkpoint',name:'Fanta_B'}],responseVersion=rawVersion(),searchGate=null,empty=false}={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-filename-')),dataDir=join(dir,'data'),folder=join(dir,'images');await mkdir(folder);
 const original=image(references);await writeFile(join(folder,'one.png'),original);await writeFile(join(folder,'two.png'),original);
 const calls=[];let gallery,civitai;
 const library={listResourceModels:()=>models,listModels:()=>({items:models,total:models.length}),listSources:()=>[],getModel:id=>models.find(model=>model.id===id)};
 const fetchImpl=async(url,options)=>{
   calls.push({url,body:options.body});const parsed=new URL(url);
   if(parsed.pathname==='/api/v1/models'){await searchGate?.();return Response.json({items:empty?[]:[rawModel(responseVersion)]});}
   if(parsed.pathname==='/api/v1/model-versions/22')return Response.json(responseVersion);
   if(parsed.pathname==='/api/v1/models/11')return Response.json(rawModel(responseVersion));
   throw new Error('Unexpected fixture network request: '+parsed.pathname);
 };
 async function start(){civitai=await createCivitaiService({dataDir,library,fetchImpl});gallery=await createGalleryService({dataDir,library,preparationDelayMs:60000,resolveResources:civitai.resolveResources,getCachedVersion:civitai.getCachedVersion,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations,requestFilenameLookup:civitai.requestFilenameLookup});}
 await start();const source=await gallery.addSource(folder,{watch:false});await gallery.waitForScans();const ids=gallery.listImages().items.map(image=>image.id);for(const id of ids)await gallery.detail(id);await gallery.waitForRelations();
 t.after(async()=>{await gallery.close();await civitai.close();const rel=relative(resolve(tmpdir()),resolve(dir));assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));await rm(dir,{recursive:true,force:true});});
 return {dataDir,folder,original,source,ids,models,calls,get gallery(){return gallery;},get civitai(){return civitai;},async reopen(){await gallery.close();await civitai.close();await start();await gallery.waitForScans();},detail(id=ids[0]){return gallery.detail(id);},async lookup(id=ids[0],body={}){return(await gallery.handle({method:'POST',path:`/api/gallery/images/${id}/model-lookup`,body})).data;}};
}

test('opening details and preparing relations stay offline; visible lookup is nonblocking and shares one request across images',async t=>{
 let release;const gate=new Promise(resolve=>{release=resolve;});const f=await fixture(t,{searchGate:()=>gate});
 assert.equal((await f.detail()).relations[0].filenameLookup.status,'idle');assert.equal(f.calls.length,0);
 const first=await Promise.race([f.lookup(),new Promise((_,reject)=>setTimeout(()=>reject(new Error('lookup waited for remote data')),1000).unref())]);
 assert.ok(['queued','searching'].includes(first.relations[0].filenameLookup.status));
 const second=await f.lookup(f.ids[1]);assert.equal(second.relations[0].filenameLookup.key,first.relations[0].filenameLookup.key);assert.equal(second.relations[0].remote,null);
 release();await f.civitai.filenameLookup.waitForIdle();
 assert.equal(f.calls.filter(call=>new URL(call.url).pathname==='/api/v1/models').length,1);
 for(const id of f.ids){const d=await f.detail(id);assert.equal(d.relations[0].remote.versionId,22);assert.equal(d.relations[0].remote.fileId,33);assert.equal(d.relations[0].remote.confidence,'resource');assert.equal(d.relations[0].remote.basis,'filename');assert.equal(d.relations[0].reference.name,'Fanta_B');assert.equal(d.relations[0].userLink,undefined);}
 assert.ok(f.calls.every(call=>call.body===undefined&&!call.url.includes('one.png')&&!call.url.includes(f.folder)));
 const db=new DatabaseSync(join(f.dataDir,'civitai.sqlite3'),{readOnly:true});assert.equal(db.prepare('SELECT COUNT(*) n FROM civitai_filename_lookups').get().n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM versions').get().n,1);db.close();
 await f.reopen();const before=f.calls.length;assert.equal((await f.detail(f.ids[1])).relations[0].remote.versionId,22);await f.lookup();assert.equal(f.calls.length,before);assert.deepEqual(await readFile(join(f.folder,'one.png')),f.original);
});

test('exact filename cache also verifies renamed owned files and prepares both reverse image relations',async t=>{
 const f=await fixture(t,{models:[local()]});assert.equal((await f.detail()).relations[0].candidates.length,0);
 await f.lookup();await f.civitai.filenameLookup.waitForIdle();await f.gallery.waitForRelations();
 const d=await f.detail();assert.equal(d.relations[0].candidates[0].id,'model_1');assert.equal(d.relations[0].candidates[0].confidence,'resource');assert.equal(d.relations[0].candidates[0].basis,'filename + Civitai SHA256');assert.equal((await f.gallery.relatedImages('model_1')).total,2);
 // Changed cached filename invalidates these name-based links with indexed
 // filename evidence; the original image metadata never needs rereading.
 f.civitai.storeVersion(normalized({files:[{id:33,name:'different.safetensors',type:'Model',hashes:{SHA256:sha}}]}));await f.gallery.waitForRelations();
 assert.equal((await f.detail()).relations[0].remote,null);assert.equal((await f.gallery.relatedImages('model_1')).total,0);
});

test('accepted local filenames, explicit image identities and user choices never queue discovery',async t=>{
 const f=await fixture(t,{models:[local({file:'Fanta_B.safetensors',name:'Fanta_B'})]});
 assert.equal((await f.detail()).relations[0].candidates[0].confidence,'resource');assert.equal((await f.detail()).relations[0].filenameLookup,undefined);await f.lookup();await f.civitai.filenameLookup.waitForIdle();assert.equal(f.calls.length,0);
 const stronger=await fixture(t,{references:[{type:'checkpoint',name:'Fanta_B',hashes:{SHA256:'B'.repeat(64)}}]});await stronger.lookup();assert.equal((await stronger.detail()).relations[0].filenameLookup,undefined);assert.equal(stronger.calls.length,0);
 const manual=await fixture(t);manual.civitai.storeVersion(normalized({files:[{id:33,name:'another.safetensors',type:'Model',hashes:{SHA256:sha}}]}));const d=await manual.detail();
 await manual.gallery.handle({method:'POST',path:`/api/gallery/images/${manual.ids[0]}/model-links`,body:{referenceKey:d.relations[0].referenceKey,modelLinksRevision:d.modelLinksRevision,versionId:22,fileId:33}});
 await manual.lookup();const saved=await manual.detail();assert.equal(saved.relations[0].userLink.versionId,22);assert.equal(saved.relations[0].filenameLookup,undefined);assert.equal(manual.calls.length,0);
});

test('negative results are shared across images and restart; lookup validates image and retry input',async t=>{
 const f=await fixture(t,{empty:true});await f.lookup();await f.civitai.filenameLookup.waitForIdle();const before=f.calls.length;assert.ok(before>0);
 assert.equal((await f.detail()).relations[0].filenameLookup.status,'not-found');await f.lookup(f.ids[1]);await f.civitai.filenameLookup.waitForIdle();assert.equal(f.calls.length,before);
 await f.reopen();await f.lookup();assert.equal(f.calls.length,before);assert.equal((await f.detail()).relations[0].filenameLookup.status,'not-found');
 await assert.rejects(f.lookup(f.ids[0],{force:'yes'}),error=>error.statusCode===400);
 await assert.rejects(f.lookup('missing'),error=>error.statusCode===404);
 await writeFile(join(f.folder,'one.png'),image([{type:'checkpoint',name:'new_model'}]));const id=f.gallery.listImages().items.find(item=>item.file==='one.png').id;
 await assert.rejects(f.lookup(id),error=>error.statusCode===409);assert.equal(f.calls.length,before);
});
