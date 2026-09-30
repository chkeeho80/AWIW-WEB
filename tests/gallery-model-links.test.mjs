import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {join,relative,resolve,isAbsolute,sep} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';
import {galleryReferenceKey,canLinkGalleryReference} from '../backend/gallery-model-links.mjs';

const sha='A'.repeat(64),otherSha='B'.repeat(64);
const version=(overrides={})=>({id:22,modelId:11,name:'Version one',modelName:'A historic model',type:'Checkpoint',baseModel:'SDXL 1.0',creator:'Fixture',triggerWords:[],images:[],files:[{id:33,name:'new-filename.safetensors',type:'Model',format:'safetensors',hashes:{SHA256:sha}}],...overrides});
const local=(overrides={})=>({id:'model_1',kind:'checkpoint',name:'new-filename',file:'new-filename.safetensors',path:'X:/fixture/new-filename.safetensors',sizeBytes:12,modifiedAt:'2026-01-01',availability:'available',hash:sha,hashStatus:'ready',hashes:[{algorithm:'SHA256',digest:sha,status:'ready'}],...overrides});
const chunk=(key,value)=>{const body=Buffer.from(key+'\0'+value),head=Buffer.alloc(8);head.writeUInt32BE(body.length);head.write('tEXt',4);return Buffer.concat([head,body,Buffer.alloc(4)]);};
const image=references=>Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,2,0,0,0,3,8,2,0,0,0,0,0,0,0]),chunk('civitai',JSON.stringify({resources:references})),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);

async function fixture(t,{models=[local()],references=[{type:'checkpoint',name:'old-filename.safetensors'}]}={}){
 const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-links-')),dataDir=join(dir,'data'),folder=join(dir,'images'),file=join(folder,'historic.png');await mkdir(folder);const original=image(references);await writeFile(file,original);
 let outbound=0,gallery,civitai;const library={listResourceModels:()=>models,listModels:()=>({items:models,total:models.length}),listSources:()=>[],getModel:id=>models.find(model=>model.id===id)};
 async function start(){civitai=await createCivitaiService({dataDir,library,fetchImpl:async()=>{outbound++;throw new Error('Manual model links must stay offline');}});gallery=await createGalleryService({dataDir,library,preparationDelayMs:60000,resolveResources:civitai.resolveResources,getCachedVersion:civitai.getCachedVersion,getRelationCatalog:civitai.relationCatalog,createRelationResolver:civitai.createResourceResolver,subscribeRelations:civitai.subscribeRelations});}
 await start();const source=await gallery.addSource(folder,{watch:false});await gallery.waitForScans();const id=gallery.listImages().items[0].id;await gallery.detail(id);await gallery.waitForRelations();
 t.after(async()=>{await gallery.close();await civitai.close();const rel=relative(resolve(tmpdir()),resolve(dir));assert.ok(rel&&!isAbsolute(rel)&&rel!=='..'&&!rel.startsWith('..'+sep));await rm(dir,{recursive:true,force:true});});
 return {dir,dataDir,file,original,source,id,models,get gallery(){return gallery;},get civitai(){return civitai;},outbound:()=>outbound,async reopen(){await gallery.close();await civitai.close();await start();await gallery.waitForScans();},async detail(){return gallery.detail(id);},async mutate(method,details,extra={}){return(await gallery.handle({method,path:`/api/gallery/images/${id}/model-links`,body:{referenceKey:details.relations[0].referenceKey,modelLinksRevision:details.modelLinksRevision,...extra}})).data;}};
}

test('name-only link choices persist compactly, retain original evidence and never perform a network request',async t=>{
 const f=await fixture(t);f.civitai.storeVersion(version());const before=await f.detail();assert.equal(before.relations[0].canLink,true);assert.equal(before.relations[0].status,'unresolved');
 const result=await f.mutate('POST',before,{versionId:22,fileId:33});assert.equal(result.relations[0].remote.name,'A historic model');assert.equal(result.relations[0].reference.name,'old-filename.safetensors');assert.deepEqual(result.generationReferences,before.generationReferences);assert.deepEqual(result.originalMetadata,before.originalMetadata);
 assert.equal(result.relations[0].userLink.versionId,22);assert.equal(result.relations[0].userLink.fileId,33);assert.equal(result.relations[0].candidates[0].confidence,'resource');assert.equal(result.relations[0].candidates[0].basis,'User-selected Civitai file');assert.notEqual(result.modelLinksRevision,before.modelLinksRevision);
 const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'),{readOnly:true}),rows=db.prepare('SELECT * FROM gallery_model_links').all();assert.equal(rows.length,1);assert.ok(!Object.hasOwn(rows[0],'metadata')&&!Object.hasOwn(rows[0],'data'));assert.equal(rows[0].version_id,22);db.close();
 const cached=(await f.civitai.handle({method:'GET',path:'/api/civitai/versions/22',query:new URLSearchParams({cached:'1'})})).data;assert.deepEqual(cached.files[0].ownedIds,['model_1']);
 await f.reopen();const restored=await f.detail();assert.deepEqual(restored.relations[0].userLink,result.relations[0].userLink);assert.equal(restored.modelLinksRevision,result.modelLinksRevision);assert.deepEqual(await readFile(f.file),f.original);assert.equal(f.outbound(),0);
});

test('manual links reject stale revisions, uncached versions, foreign files, support files and incompatible model roles',async t=>{
 const f=await fixture(t);f.civitai.storeVersion(version());f.civitai.storeVersion(version({id:23,type:'LoRA'}));f.civitai.storeVersion(version({id:24,type:'VAE'}));f.civitai.storeVersion(version({id:25,files:[{id:34,type:'VAE',hashes:{}}]}));const before=await f.detail();
 for(const [extra,status] of [[{versionId:999},404],[{versionId:22,fileId:999},409],[{versionId:23},409],[{versionId:24},409],[{versionId:25,fileId:34},409],[{versionId:'22'},400],[{versionId:22,fileId:-1},400],[{versionId:22,modelLinksRevision:''},400],[{versionId:22,referenceKey:'f'.repeat(64)},409]])await assert.rejects(f.mutate('POST',before,extra),error=>error.statusCode===status);
 const linked=await f.mutate('POST',before,{versionId:22,fileId:33});await assert.rejects(f.mutate('POST',before,{versionId:22}),error=>error.statusCode===409);await assert.rejects(f.mutate('DELETE',before),error=>error.statusCode===409);
 const removed=await f.mutate('DELETE',linked);assert.equal(removed.relations[0].userLink,undefined);assert.equal(removed.relations[0].status,'unresolved');await assert.rejects(f.mutate('DELETE',removed),error=>error.statusCode===404);assert.equal(f.outbound(),0);
});

test('embedded identifiers cannot be overwritten by a manual filename selection',async t=>{
 const f=await fixture(t,{references:[{type:'checkpoint',name:'old-filename.safetensors',hashes:{SHA256:sha}}]});f.civitai.storeVersion(version());const d=await f.detail();assert.equal(d.relations[0].canLink,false);await assert.rejects(f.mutate('POST',d,{versionId:22,fileId:33}),error=>error.statusCode===409);
 for(const evidence of [{hash:'not-even-valid'},{air:'invalid'},{url:'https://civitai.com/models/11'},{versionId:'22'},{hashes:[{algorithm:'AutoV2',digest:'A'.repeat(10)}]}])assert.equal(canLinkGalleryReference({kind:'checkpoint',name:'model',...evidence}),false);
 assert.equal(canLinkGalleryReference({kind:'vae',name:'support'}),false);assert.equal(galleryReferenceKey({name:'A',kind:'lora'}),galleryReferenceKey({kind:'lora',name:'A'}));
});

test('link and unlink refresh reverse relations without scanning originals; duplicate local copies stay ambiguous',async t=>{
 const f=await fixture(t,{models:[local(),local({id:'model_2',name:'copy',file:'copy.safetensors'})]});f.civitai.storeVersion(version());const before=await f.detail();assert.equal((await f.gallery.relatedImages('model_1')).total,0);
 const linked=await f.mutate('POST',before,{versionId:22,fileId:33});await f.gallery.waitForRelations();const related=await f.gallery.relatedImages('model_1');assert.equal(related.total,1);assert.equal(related.items[0].confidence,'candidate');assert.equal(related.items[0].basis,'ambiguous local matches');
 await f.mutate('DELETE',linked);await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages('model_1')).total,0);assert.equal((await f.gallery.relatedImages('model_2')).total,0);assert.equal(f.outbound(),0);
});

test('a model downloaded later and subsequent provider hash changes incrementally refresh saved image links',async t=>{
 const f=await fixture(t,{models:[]});f.civitai.storeVersion(version());const linked=await f.mutate('POST',await f.detail(),{versionId:22,fileId:33});await f.gallery.waitForRelations();assert.equal(linked.relations[0].candidates.length,0);
 f.models.push(local());f.gallery.refreshRelations();await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages('model_1')).total,1);assert.equal((await f.detail()).relations[0].candidates[0].id,'model_1');
 f.civitai.storeVersion(version({files:[{id:33,name:'replacement.safetensors',type:'Model',format:'safetensors',hashes:{SHA256:otherSha}}]}));await f.gallery.waitForRelations();assert.equal((await f.gallery.relatedImages('model_1')).total,0);assert.equal((await f.detail()).relations[0].candidates.length,0);
});

test('file replacement invalidates choices and removed Gallery folders cascade compact saved links',async t=>{
 const f=await fixture(t);f.civitai.storeVersion(version());const linked=await f.mutate('POST',await f.detail(),{versionId:22,fileId:33});await writeFile(f.file,image([{type:'checkpoint',name:'replacement.safetensors'}]));await assert.rejects(f.mutate('DELETE',linked),error=>error.statusCode===409);
 await f.gallery.scanSource(f.source.id);await f.gallery.waitForScans();await f.detail();const db=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'),{readOnly:true});assert.equal(db.prepare('SELECT COUNT(*) n FROM gallery_model_links').get().n,0);db.close();
 // Read the new original metadata before another explicit selection.
 await f.gallery.waitForPreparation();const next=await f.detail();const added=await f.mutate('POST',next,{versionId:22,fileId:33});assert.ok(added.relations[0].userLink);
 await f.gallery.handle({method:'DELETE',path:`/api/gallery/sources/${f.source.id}`});const after=new DatabaseSync(join(f.dataDir,'gallery.sqlite3'),{readOnly:true});assert.equal(after.prepare('SELECT COUNT(*) n FROM gallery_model_links').get().n,0);assert.equal(after.prepare('PRAGMA foreign_key_check').all().length,0);after.close();assert.equal(f.outbound(),0);
});
