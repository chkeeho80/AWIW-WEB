import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {promises as filesystem} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import sharp from 'sharp';
import {createGalleryService} from '../backend/gallery.mjs';

async function fixture(t,options={}){
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-detail-cache-')),source=join(dir,'images'),dataDir=join(dir,'data');
  await mkdir(source);await writeFile(join(source,'cached.png'),await sharp({create:{width:24,height:32,channels:3,background:'#528066'}}).png().toBuffer());
  const service=await createGalleryService({dataDir,preparationDelayMs:60000,...options});
  t.after(async()=>{await service.close();await rm(dir,{recursive:true,force:true});});
  await service.addSource(source,{watch:false});await service.waitForPreparation();
  const id=service.listImages().items[0].id;
  return{service,source,dataDir,id};
}

test('unchanged cached details do not reopen originals, rewrite search data or recount the library',async t=>{
  const {service,source,id}=await fixture(t);
  const expected=await service.detail(id);await service.waitForSearch();
  const statements=[],prepare=DatabaseSync.prototype.prepare,open=filesystem.open;
  t.mock.method(DatabaseSync.prototype,'prepare',function(sql){statements.push(sql);return prepare.call(this,sql);});
  t.mock.method(filesystem,'open',async function(file,...args){assert.ok(!String(file).startsWith(source),'Cached metadata must not open its original.');return open.call(this,file,...args);});
  for(let n=0;n<3;n++){
    const detail=await service.detail(id);assert.deepEqual(detail.metadata,expected.metadata);assert.equal(detail.cacheState,'ready');
  }
  assert.ok(statements.every(sql=>!/^\s*(UPDATE|INSERT|DELETE|REPLACE)\b/i.test(sql)),statements.join('\n'));
  assert.ok(statements.every(sql=>!sql.includes('AS metadataReady')&&!sql.includes('AS total')), 'Opening cached details must not aggregate library progress.');
});

test('annotation edits remain immediately searchable without rebuilding unchanged details',async t=>{
  const {service,id}=await fixture(t);await service.detail(id);
  const edited=await service.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{positive:'cobalt waterfall',negative:'magenta noise'}});
  assert.equal(edited.data.metadata.positive,'cobalt waterfall');
  assert.equal(service.listImages({q:'cobalt waterfall'}).items[0].id,id);
  assert.equal(service.listImages({q:'magenta noise'}).items[0].id,id);
  await service.handle({method:'POST',path:`/api/gallery/images/${id}/annotation`,body:{reset:true}});
  assert.equal(service.listImages({q:'cobalt waterfall'}).total,0);
});

test('Gallery preparation never looks up images or models and cached details exclude supporting resources',async t=>{
  const calls=[];
  const {service,id,dataDir,source}=await fixture(t,{resolveResources:async(refs,options)=>{
    calls.push({refs,options});return refs.map(reference=>({reference,candidates:[],remote:null,status:'unresolved'}));
  }});
  assert.equal(calls.length,0,'Scanning and thumbnail preparation must not invoke a provider resolver.');
  const raw={parameters:'A forest\nSteps: 12, Model: landscape',civitai:JSON.stringify({resources:[
    {type:'checkpoint',name:'landscape',modelVersionId:100},
    {type:'vae',name:'auxiliary.safetensors',modelVersionId:200},
    {type:'upscaler',name:'enlarger.pth',modelVersionId:300},
  ]})};
  const legacy={source:'A1111 / Forge',status:'available',positive:'A forest',negative:'',parameters:[],references:[{kind:'checkpoint',name:'landscape'},{kind:'vae',name:'auxiliary.safetensors'},{kind:'model',name:'enlarger.pth'}],raw};
  const db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));
  try{db.prepare('UPDATE images SET metadata=? WHERE id=?').run(JSON.stringify(legacy),id);}finally{db.close();}
  const open=filesystem.open;
  t.mock.method(filesystem,'open',async function(file,...args){assert.ok(!String(file).startsWith(source),'Existing metadata corrections must not reread original images.');return open.call(this,file,...args);});
  const detail=await service.detail(id);
  assert.equal(detail.metadata.metadataFormat,'parameters-text');assert.equal(detail.metadata.source,'Generation parameters');
  assert.deepEqual(calls.map(c=>c.options),[{remote:false}]);
  assert.ok(calls[0].refs.length>0);assert.ok(calls[0].refs.every(ref=>ref.kind==='checkpoint'));
  assert.ok(detail.relations.length>0);assert.ok(detail.relations.every(r=>r.reference.kind==='checkpoint'));
  assert.ok(detail.originalMetadata.references.some(ref=>ref.kind==='vae'),'Supporting evidence is kept for metadata inspection.');
  assert.deepEqual(detail.originalMetadata.raw,raw);
});
