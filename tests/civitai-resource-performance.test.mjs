import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createLibrary } from '../backend/library.mjs';

const sha='A'.repeat(64);
async function fixture(t){
  const dataDir=await mkdtemp(path.join(tmpdir(),'awiw-resource-read-'));
  let reads=0;
  const model={id:'local',name:'Model',file:'model.safetensors',kind:'LoRA',path:path.join(dataDir,'model.safetensors'),sizeBytes:10,modifiedAt:'2026-01-01',hash:sha,hashStatus:'ready',hashes:[],availability:'available'};
  const library={listResourceModels(){reads++;return [structuredClone(model)];},listModels(){assert.fail('Relation lookup must not build browsing facets');},listSources:()=>[],getModel:()=>structuredClone(model)};
  const service=await createCivitaiService({dataDir,library,fetchImpl:async()=>assert.fail('Local resolution must not fetch remote data')});
  const db=new DatabaseSync(path.join(dataDir,'civitai.sqlite3'));
  t.after(async()=>{db.close();await service.close();assert.equal(path.dirname(dataDir),tmpdir());assert.ok(path.basename(dataDir).startsWith('awiw-resource-read-'));await rm(dataDir,{recursive:true,force:true});});
  const version={id:11,modelId:10,modelName:'Cached model',name:'Version',type:'LoRA',baseModel:'Pony',triggerWords:['original'],files:[{id:12,format:'SafeTensor',hashes:{SHA256:sha}}],images:Array.from({length:20},(_,i)=>({type:'image',url:`https://image.civitai.com/preview-${i}/width=450/image.jpg`}))};
  const save=(v,updatedAt='same-timestamp')=>db.prepare('INSERT INTO versions VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at').run(v.id,JSON.stringify(v),updatedAt);
  return {service,db,model,version,save,get reads(){return reads;}};
}

test('empty local references skip catalog work; relation lookup only registers the selected preview',async t=>{
  const f=await fixture(t);f.save(f.version);
  assert.deepEqual(await f.service.resolveResources([]),[]);assert.equal(f.reads,0);
  const [unknown]=await f.service.resolveResources([{name:'unrelated'}]);assert.equal(unknown.status,'unresolved');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM media').get().n,0);
  const [found]=await f.service.resolveResources([{algorithm:'SHA256',hash:sha}]);
  assert.equal(found.remote.versionId,11);assert.equal(found.candidates[0].confidence,'exact');
  assert.equal(f.db.prepare('SELECT COUNT(*) AS n FROM media').get().n,1);
  assert.match(found.remote.previewUrl,/^\/api\/civitai\/media\//);
});

test('compact version cache observes external replacements/deletions, own writes, and preview settings',async t=>{
  const f=await fixture(t),refs=[{versionId:11}];f.save(f.version);
  let [found]=await f.service.resolveResources(refs);assert.equal(found.remote.name,'Cached model');
  found.remote.triggerWords.push('caller mutation');
  [found]=await f.service.resolveResources(refs);assert.deepEqual(found.remote.triggerWords,['original']);
  f.save({...f.version,modelName:'Externally changed'});
  [found]=await f.service.resolveResources(refs);assert.equal(found.remote.name,'Externally changed');
  f.service.storeVersion({...f.version,modelName:'Changed by sync'});
  [found]=await f.service.resolveResources(refs);assert.equal(found.remote.name,'Changed by sync');
  await f.service.handle({method:'POST',path:'/api/civitai/settings',body:{mediaEnabled:false}});
  [found]=await f.service.resolveResources(refs);assert.equal(found.remote.previewUrl,null);
  f.db.prepare('DELETE FROM versions WHERE id=11').run();
  [found]=await f.service.resolveResources(refs);assert.equal(found.remote,null);
});

test('cached local provider evidence is revalidated on every lookup and rejects changed or conflicting identities',async t=>{
  const f=await fixture(t);f.save(f.version);
  const revision=[f.model.id,f.model.path,f.model.sizeBytes,f.model.modifiedAt,f.model.hash].join('|');
  f.db.prepare('INSERT INTO matches VALUES(?,?,?)').run(f.model.id,revision,JSON.stringify({status:'matched',algorithm:'SHA256',digest:sha,version:f.version,fileId:12}));
  let [found]=await f.service.resolveResources([{versionId:11}]);assert.equal(found.candidates[0].confidence,'resource');
  f.model.sizeBytes++;
  [found]=await f.service.resolveResources([{versionId:11}]);assert.deepEqual(found.candidates,[]);
  f.model.sizeBytes--;f.model.availability='missing';
  [found]=await f.service.resolveResources([{algorithm:'SHA256',hash:sha}]);assert.deepEqual(found.candidates,[]);
  f.model.availability='available';
  [found]=await f.service.resolveResources([{versionId:11,fileId:999,algorithm:'SHA256',hash:sha}]);assert.equal(found.remote,null);assert.deepEqual(found.candidates,[]);
});

test('compact library relation candidates preserve current hash and availability evidence without metadata blobs',async t=>{
  const root=await mkdtemp(path.join(tmpdir(),'awiw-resource-library-')),dataDir=path.join(root,'data'),folder=path.join(root,'loras');
  await mkdir(folder);await writeFile(path.join(folder,'one.ckpt'),'opaque file');
  const library=await createLibrary({dataDir});
  t.after(async()=>{await library.close();assert.equal(path.dirname(root),tmpdir());assert.ok(path.basename(root).startsWith('awiw-resource-library-'));await rm(root,{recursive:true,force:true});});
  const source=await library.addSource(folder);await library.scanSource(source.id);
  while(library.listSources()[0].status==='scanning')await new Promise(resolve=>setTimeout(resolve,5));
  const [full]=library.listModels().items;
  await library.hashModel(full.id,{profile:'sha256'});await library.waitForHash(full.id);
  const expected=library.getModel(full.id),[compact]=library.listResourceModels();
  for(const field of ['id','name','file','kind','path','sizeBytes','modifiedAt','availability','hash','hashStatus'])assert.equal(compact[field],expected[field],field);
  assert.deepEqual(compact.hashes.map(({algorithm,digest,status})=>({algorithm,digest,status})),expected.hashes.map(({algorithm,digest,status})=>({algorithm,digest,status})));
  assert.equal('metadata' in compact,false);assert.equal('metadataSummary' in compact,false);
});
