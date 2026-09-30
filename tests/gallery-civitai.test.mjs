import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {createGalleryService} from '../backend/gallery.mjs';
import {createCivitaiService} from '../backend/civitai.mjs';

function fixtureImage(prompt='A quiet hillside') {
  const text=Buffer.from('parameters\0'+prompt+'\nNegative prompt: blur\nSteps: 30, CFG scale: 5, Seed: 123, Model: landscape.safetensors, Model hash: abcdef1234');
  const chunk=Buffer.alloc(8);chunk.writeUInt32BE(text.length);chunk.write('tEXt',4);
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,4,0,0,0,6,0,8,2,0,0,0,0,0,0,0]),chunk,text,Buffer.alloc(4),Buffer.from([0,0,0,0,73,69,78,68,0,0,0,0])]);
}

test('real Gallery flow sends only explicit model identity, retains Civitai card/detail metadata across restart and invalidates changed image',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'awiw-gallery-connected-')),dataDir=join(dir,'data'),source=join(dir,'images');await mkdir(source);
  const original=fixtureImage(),file=join(source,'one.png');await writeFile(file,original);
  const calls=[],library={listModels:()=>({items:[],total:0})};
  const version={id:22,modelId:11,name:'v1',baseModel:'Illustrious',trainedWords:['brushwork'],files:[{id:33,name:'landscape.safetensors',hashes:{AutoV2:'ABCDEF1234',SHA256:'A'.repeat(64)}}],images:[]};
  const fetchImpl=async(url,options)=>{calls.push({url,body:options.body});if(url.endsWith('/by-hash/ABCDEF1234'))return Response.json(version);if(url.endsWith('/models/11'))return Response.json({id:11,name:'Landscape model',type:'Checkpoint',creator:{username:'Painter'},modelVersions:[version]});throw new Error('Unexpected request');};
  let civitai=await createCivitaiService({dataDir,library,fetchImpl}),gallery=await createGalleryService({dataDir,preparationDelayMs:60000,library,resolveResources:civitai.resolveResources});
  t.after(async()=>{await gallery.close();await civitai.close();await rm(dir,{recursive:true,force:true});});
  const folder=await gallery.addSource(source);await gallery.waitForScans();const id=gallery.listImages().items[0].id;
  const local=await gallery.detail(id);assert.equal(calls.length,0);assert.equal(local.metadata.positive,'A quiet hillside');assert.equal(local.summary.civitaiStatus,'not-checked');
  const linked=await gallery.detail(id,{remote:true});assert.equal(calls.length,2);assert.ok(calls.every(c=>c.body===undefined&&!c.url.includes('quiet')&&!c.url.includes('one.png')));
  assert.equal(linked.summary.civitaiStatus,'identified');assert.equal(linked.summary.baseModel,'Illustrious');assert.equal(linked.relations[0].remote.creator,'Painter');assert.deepEqual(linked.relations[0].remote.triggerWords,['brushwork']);assert.equal(linked.relations[0].remote.confidence,'resource');assert.equal(linked.relations[0].candidates.length,0);
  assert.equal(gallery.listImages().items[0].summary.modelName,'Landscape model');assert.equal(linked.originalMetadata.positive,'A quiet hillside');
  await gallery.close();await civitai.close();civitai=await createCivitaiService({dataDir,library,fetchImpl});gallery=await createGalleryService({dataDir,preparationDelayMs:60000,library,resolveResources:civitai.resolveResources});
  assert.equal(gallery.listImages().items[0].summary.civitaiStatus,'identified');const cached=await gallery.detail(id);assert.equal(calls.length,2);assert.equal(cached.relations[0].remote.versionId,22);assert.equal(cached.summary.checkedAt,linked.summary.checkedAt);assert.deepEqual(await readFile(file),original);
  // An extractor revision refreshes metadata; a rescan invalidates image-derived summaries.
  const db=new DatabaseSync(join(dataDir,'gallery.sqlite3'));db.prepare("UPDATE images SET metadata_revision=1,metadata=? WHERE id=?").run(JSON.stringify({positive:'old incomplete metadata'}),id);db.close();
  assert.equal((await gallery.detail(id)).metadata.positive,'A quiet hillside');
  await writeFile(file,fixtureImage('A different landscape'));await gallery.scanSource(folder.id);await gallery.waitForScans();assert.equal(gallery.listImages().items[0].summary.civitaiStatus,'identified');assert.equal(gallery.listImages().items[0].stale,true);await gallery.waitForPreparation();assert.equal((await gallery.detail(id)).metadata.positive,'A different landscape');assert.equal(calls.length,2);
});
