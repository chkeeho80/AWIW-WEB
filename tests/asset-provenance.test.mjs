import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {createAssetProvenanceService} from '../backend/asset-provenance.mjs';
const HASH='a'.repeat(64),OTHER='b'.repeat(64),COMMIT='c'.repeat(40),STAMP='2026-09-27T01:00:00.000Z';
const model=(id,hash=HASH)=>({id,hash,hashStatus:'ready',availability:'available',file:id+'.safetensors',path:'C:/fixture/'+id+'.safetensors'});
const version={id:11,modelId:22,modelName:'Civitai title',name:'v1',description:'Original description',creator:'maker',baseModel:'XL',checkedAt:STAMP,files:[{id:33,name:'model.safetensors',hashes:{SHA256:HASH.toUpperCase()}}]};
async function fixture(t,{cached=false,fetchImpl,resolve}={}){
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'awiw-provenance-')),models=new Map([['first',model('first')],['second',model('second')],['different',model('different',OTHER)]]);let requests=0,hashes=0,match=cached?{status:'matched',version,digest:HASH,checkedAt:STAMP}:null;
 const library={getModel:id=>models.get(id)||null,async hashModel(id){hashes++;},async waitForHash(id){return models.get(id);},findModelsBySha256:hash=>[...models.values()].filter(m=>m.hash===hash).map(({id,file,path,availability})=>({id,file,path,availability}))};
 const civitai={decorate:m=>({...m,civitai:match}),client:{resolve:resolve||(async()=>({versions:[version]}))},storeVersion:()=>{}};
 const request=fetchImpl||(async url=>url.startsWith('https://civarchive.com/')?new Response('not currently public',{status:404}):url.includes('/raw/')?new Response('# Model card\nNice model',{status:200}):new Response(JSON.stringify({id:'maker/model',sha:COMMIT,author:'maker',siblings:[{rfilename:'weights/model.safetensors',size:123,lfs:{sha256:HASH,size:123}}],cardData:{license:'apache-2.0',base_model:'base'},tags:['text-to-image']}),{status:200}));
 const service=await createAssetProvenanceService({dataDir:root,library,civitai,fetchImpl:async(...args)=>{requests++;return request(...args);},clock:()=>Date.parse(STAMP)+10000});
 t.after(async()=>{await service.close();const rel=path.relative(path.resolve(os.tmpdir()),path.resolve(root));assert.ok(rel&&!rel.startsWith('..')&&!path.isAbsolute(rel)&&path.basename(root).startsWith('awiw-provenance-'));await fs.rm(root,{recursive:true,force:true});});return{service,models,library,civitai,dataDir:root,requests:()=>requests,hashes:()=>hashes,setMatch:m=>match=m};
}
test('reading source details is cache-only and exact SHA groups sources without merging local files',async t=>{
 const f=await fixture(t,{cached:true}),data=f.service.read('first');assert.equal(f.requests(),0);assert.equal(f.hashes(),0);assert.equal(data.sources.length,1);assert.equal(data.sources[0].matchBasis,'full-sha256');assert.equal(data.asset.localInstances.length,2);assert.equal(data.asset.primarySourceId,data.sources[0].id);assert.equal(f.service.read('different').sources.length,0);assert.equal(f.models.size,3);
});
test('explicit HF source verifies LFS SHA and retains official role as user-declared',async t=>{
 const f=await fixture(t,{cached:true});let data=await f.service.add('first',{url:'https://huggingface.co/maker/model',official:true});const hf=data.sources.find(s=>s.provider==='huggingface');assert.equal(hf.verified,true);assert.equal(hf.officialBasis,'user-declared');assert.equal(data.asset.primarySourceId,hf.id);assert.equal(hf.metadata.commit,COMMIT);assert.match(hf.metadata.files[0].downloadUrl,/resolve\/cccc/);assert.equal(f.hashes(),1);
 const other=f.service.read('second');assert.equal(other.sources.find(s=>s.id===hf.id).verified,true);const c=data.sources.find(s=>s.provider==='civitai');data=f.service.primary('first',{sourceId:c.id});assert.equal(data.asset.primarySourceId,c.id);assert.equal(f.service.read('second').asset.primarySourceId,c.id);
});
test('repository commit or git blob hashes are never accepted as file SHA256',async t=>{
 const f=await fixture(t,{fetchImpl:async()=>new Response(JSON.stringify({sha:HASH,siblings:[{rfilename:'weights.bin',blobId:HASH}]}))});const data=await f.service.add('first',{url:'https://huggingface.co/maker/wrong'}),source=data.sources[0];assert.equal(source.verified,false);assert.equal(source.status,'not-found');assert.equal(source.primaryEligible,false);assert.equal(data.asset.primarySourceId,null);
});
test('network, not-public and access errors retain exact-match metadata and primary selection',async t=>{
 let status=200;const f=await fixture(t,{fetchImpl:async url=>{if(status===0)throw new Error('secret https://token:password@host');return url.includes('/raw/')?new Response('description',{status:200}):new Response(status===200?JSON.stringify({sha:COMMIT,siblings:[{rfilename:'m',lfs:{sha256:HASH}}]}):'',{status});}});
 const initial=await f.service.add('first',{url:'https://huggingface.co/maker/model'}),id=initial.sources[0].id;f.service.primary('first',{sourceId:id});
 for(const [code,expected] of [[0,'error'],[404,'not-found'],[403,'auth-required']]){status=code;const data=await f.service.sync('first',{sourceId:id}),source=data.sources[0];assert.equal(source.status,expected);assert.equal(source.verified,true);assert.equal(source.metadata.description,'description');assert.equal(data.asset.primarySourceId,id);assert.doesNotMatch(source.error,/secret|password/);}
});
test('explicit archive checks use public metadata, while an unavailable page remains unverified and cannot be primary',async t=>{
 const f=await fixture(t);let data=await f.service.add('first',{url:'https://civarchive.com/sha256/'+HASH});assert.equal(f.requests(),1);assert.equal(data.sources[0].verified,false);assert.equal(data.sources[0].status,'not-found');assert.equal(data.capabilities.civarchive.sync,true);assert.equal(data.sources[0].deletionConfirmed,false);await assert.rejects(f.service.add('first',{url:'https://civarchive.com/sha256/'+OTHER}),{statusCode:409});assert.throws(()=>f.service.primary('first',{sourceId:data.sources[0].id}),{statusCode:409});
});
test('Civitai lookup succeeds once then no duplicate placeholder remains; removed links stay hidden',async t=>{
 const f=await fixture(t);const first=await f.service.sync('first');assert.equal(first.sources.length,1);assert.equal(first.sources[0].provider,'civitai');assert.equal(first.sources[0].verified,true);const id=first.sources[0].id;f.setMatch({status:'matched',version,checkedAt:STAMP});assert.equal(f.service.remove('first',id).sources.length,0);assert.equal(f.service.read('first').sources.length,0);
});
test('Civitai no-match source can recover later without duplicate rows',async t=>{
 let available=false;const f=await fixture(t,{resolve:async()=>{if(!available)throw Object.assign(new Error('not found'),{statusCode:404});return{versions:[version]};}});let data=await f.service.sync('first');assert.equal(data.sources.filter(source=>source.provider==='civitai').length,1);assert.equal(data.sources.find(source=>source.provider==='civitai').status,'not-found');available=true;data=await f.service.sync('first');assert.equal(data.sources.filter(source=>source.provider==='civitai').length,1);assert.equal(data.sources.find(source=>source.provider==='civitai').verified,true);
});
test('rejects unsupported hosts and credentials before hashing or making a network request',async t=>{
 const f=await fixture(t);for(const url of ['http://huggingface.co/maker/model','https://localhost/maker/model','https://user:pass@huggingface.co/maker/model','https://huggingface.co/datasets/a','https://civarchive.com/api/x'])await assert.rejects(f.service.add('first',{url}),{statusCode:400});assert.equal(f.requests(),0);assert.equal(f.hashes(),0);
});
test('a local file revision changing during a source check cannot inherit the old source match',async t=>{
 let f;f=await fixture(t,{fetchImpl:async url=>{if(url.includes('/raw/'))return new Response('card');f.models.set('first',model('first',OTHER));return new Response(JSON.stringify({sha:COMMIT,siblings:[{rfilename:'m',lfs:{sha256:HASH}}]}));}});await assert.rejects(f.service.add('first',{url:'https://huggingface.co/maker/model'}),{statusCode:409});assert.equal(f.service.read('first').sources.length,0);assert.equal(f.service.read('second').sources.length,0);
});

test('representative metadata decorates display only and leaves the underlying local record intact',async t=>{
 const f=await fixture(t,{cached:true});await f.service.add('first',{url:'https://huggingface.co/maker/model',official:true});const original={...f.models.get('first'),metadata:{user:'keep'},metadataSummary:{notes:'local note'}};const decorated=f.service.decorate(original);assert.equal(decorated.displayName,'maker/model');assert.equal(decorated.metadataSummary.source,'huggingface');assert.equal(decorated.metadataSummary.notes,'local note');assert.deepEqual(decorated.metadata,{user:'keep'});assert.equal(original.displayName,undefined);
});
test('same-name Civitai files with another full hash remain references and cannot decorate or become primary',async t=>{
 const different={...version,modelName:'Do not import this title',description:'Do not import this description',images:[{type:'image',url:'https://image.civitai.com/a/b/c/image.jpeg'}],files:[{id:44,name:'first.safetensors',hashes:{SHA256:OTHER}}]},f=await fixture(t,{resolve:async()=>({versions:[different]})});
 const data=await f.service.add('first',{url:'https://civitai.com/models/22?modelVersionId=11'}),source=data.sources[0],original=f.models.get('first');
 assert.equal(source.verified,false);assert.equal(source.primaryEligible,false);assert.deepEqual(source.metadata,{images:[]});assert.equal(data.asset.primarySourceId,null);assert.equal(data.relatedReferences.length,1);assert.equal(data.relatedReferences[0].sha256,OTHER);assert.equal(data.relatedReferences[0].localSha256,HASH);assert.equal(data.relatedReferences[0].metadataSynced,false);assert.deepEqual(f.service.decorate(original),original);assert.throws(()=>f.service.primary('first',{sourceId:source.id}),{statusCode:409});
});

test('unchanged cached reads do not rewrite source rows but same-timestamp status transitions remain visible',async t=>{
 const f=await fixture(t,{cached:true});f.service.read('first');
 const db=new DatabaseSync(path.join(f.dataDir,'asset-provenance.sqlite3'));
 try{
  db.exec('CREATE TABLE test_writes(value INTEGER); CREATE TRIGGER count_source_update AFTER UPDATE ON sources BEGIN INSERT INTO test_writes VALUES(1); END;');
  f.service.read('first');f.service.read('second');f.service.read('first');
  assert.equal(db.prepare('SELECT count(*) AS n FROM test_writes').get().n,0);
  f.setMatch({status:'unavailable',version,checkedAt:STAMP});
  assert.equal(f.service.read('first').sources[0].status,'not-found');
  assert.equal(db.prepare('SELECT count(*) AS n FROM test_writes').get().n,1);
  f.service.read('first');
  assert.equal(db.prepare('SELECT count(*) AS n FROM test_writes').get().n,1);
 }finally{db.close();}
});
