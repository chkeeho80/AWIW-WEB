import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,writeFile,lstat,rename} from 'node:fs/promises';
import {promises as fs} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {createHubFixture} from './fixtures/model-hub.mjs';
import {createHubInventory} from '../backend/comfy-model-hub-inventory.mjs';

const model=result=>(result.bundle||result.bundles[0]).components[0].variants[0];
const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
const check=(f,patch={})=>f.call('/inventory/check',{...f.request,files:f.request.files.slice(0,1),...patch});
async function local(f,file='renamed_weights.safetensors',folder=path.join(f.root,'models/diffusion_models')){
  await mkdir(folder,{recursive:true});const full=path.join(folder,file);await writeFile(full,f.payloads.get('diffusion_models/fixture.safetensors'));return full;
}

test('explicit existing-file check finds renamed identical weights and review skips downloading',async t=>{
  const f=await createHubFixture(t),file=await local(f);
  assert.equal(model(await f.call()).status,'candidates');
  const result=await check(f);assert.equal(model(result).status,'verified');assert.deepEqual(model(result).verifiedPaths,[file]);assert.equal(model(result).matches[0].match,'sha256');assert.equal(f.calls.length,0);
  const review=await f.call('/review',{...f.request,files:f.request.files.slice(0,1)});assert.equal(review.downloadSize,0);assert.equal(review.files[0].destination,file);
});

test('Assets full SHA cache recognizes renamed files without requiring a manual check',async t=>{
  let items=[];const f=await createHubFixture(t,{serviceOptions:{getLocalModels:async()=>items}}),file=await local(f);
  items=[{path:file,sizeBytes:f.catalog.bundles[0].components[0].variants[0].sizeBytes,sha256:f.catalog.bundles[0].components[0].variants[0].sha256,signature:signature(await lstat(file,{bigint:true}))}];
  assert.equal(model(await f.call()).status,'verified');assert.equal(f.calls.length,0);
  await writeFile(file,Buffer.alloc(items[0].sizeBytes,64));
  assert.equal(model(await f.call()).status,'candidates');assert.equal(model(await check(f)).status,'missing');
});

test('Launcher selected YAML directories are searched, reported and categorized by role',async t=>{
  const f=await createHubFixture(t),extra=path.join(f.base,'other-drive'),file=await local(f,'renamed_weights.safetensors',path.join(extra,'weights'));
  const yaml=path.join(f.base,'launcher-extra.yaml');await writeFile(yaml,`awiw:\n  base_path: ${JSON.stringify(extra.replaceAll('\\','/'))}\n  diffusion_models: weights\n`);f.context.launchConfig.extraModelPathsConfigs=[yaml];
  const result=await check(f);assert.equal(model(result).status,'verified');assert.equal(model(result).matches[0].path,file);assert.equal(model(result).matches[0].configured,true);assert.ok(result.inventory.extraConfigFiles.includes(yaml));assert.ok(result.inventory.folders.some(folder=>folder.path===path.dirname(file)));
});

test('same filename with different size remains visible with expected and actual identity',async t=>{
  const f=await createHubFixture(t),file=await local(f,'fixture.safetensors');await writeFile(file,'not the official model');const result=model(await f.call());
  assert.equal(result.status,'conflict');assert.deepEqual(result.installedPaths,[file]);assert.equal(result.matches[0].sizeBytes,22);assert.equal(result.matches[0].match,'mismatch');assert.notEqual(result.matches[0].sizeBytes,result.sizeBytes);
});

test('same name and same size are only a candidate until full digest verification',async t=>{
  const f=await createHubFixture(t),file=await local(f,'fixture.safetensors'),size=f.payloads.get('diffusion_models/fixture.safetensors').length;await writeFile(file,Buffer.alloc(size,42));
  assert.equal(model(await f.call()).status,'present');const checked=model(await check(f));assert.equal(checked.status,'conflict');assert.equal(checked.matches[0].sha256.length,64);assert.notEqual(checked.matches[0].sha256,checked.sha256);
});

test('manual existing-folder lookup persists a read-only hint and distinguishes files outside Comfy paths',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.base,'my-existing-models'),file=await local(f,'my_model.safetensors',folder),result=await check(f,{folderPath:folder});
  assert.equal(model(result).status,'outside-paths');assert.equal(model(result).matches[0].configured,false);assert.deepEqual(model(result).verifiedPaths,[file]);assert.ok(result.inventory.manualFolders.some(item=>item.path===folder));
  await assert.rejects(f.call('/review',{...f.request,files:f.request.files.slice(0,1)}),{code:'existing-outside-model-paths'});
  await f.reopen();assert.equal(model(await f.call()).status,'outside-paths');assert.equal(f.context.launchConfig.extraModelPathsConfigs,undefined);
});

test('an identical file in an unrelated Comfy category is owned but not usable for the selected role',async t=>{
  let items=[];const f=await createHubFixture(t,{serviceOptions:{getLocalModels:async()=>items}}),file=await local(f,'renamed_weights.safetensors',path.join(f.root,'models/vae'));
  items=[{path:file,sizeBytes:f.catalog.bundles[0].components[0].variants[0].sizeBytes,sha256:f.catalog.bundles[0].components[0].variants[0].sha256,signature:signature(await lstat(file,{bigint:true}))}];
  assert.equal(model(await f.call()).status,'outside-paths');
});

test('hub verification cache is invalidated by a replaced file of equal size',async t=>{
  const f=await createHubFixture(t),file=await local(f);assert.equal(model(await check(f)).status,'verified');await rename(file,file+'.backup');await writeFile(file,Buffer.alloc(f.payloads.get('diffusion_models/fixture.safetensors').length,7));assert.equal(model(await f.call()).status,'candidates');assert.equal(model(await f.call()).candidateCount,1);assert.equal(model(await check(f)).candidateCount,0);
});

test('manual folder discovery rejects missing folders without creating them',async t=>{
  const f=await createHubFixture(t);await assert.rejects(check(f,{folderPath:path.join(f.base,'does-not-exist')}),/existing folder/);assert.deepEqual((await f.call()).inventory.manualFolders,[]);
});

test('one bundle check never hashes different-sized files or contacts a remote service',async t=>{
  const f=await createHubFixture(t);await local(f,'large-other.safetensors');await writeFile(path.join(f.root,'models/diffusion_models/large-other.safetensors'),Buffer.alloc(100));const result=await check(f);assert.equal(model(result).status,'missing');assert.equal(f.calls.length,0);
});

test('simultaneous shared-file candidates inspect once but completed checks are never cached across file replacement',async t=>{
  const f=await createHubFixture(t),file=await local(f),stat=await lstat(file,{bigint:true}),db=new DatabaseSync(':memory:');t.after(()=>db.close());
  const inventory=createHubInventory({db}),component=f.catalog.bundles[0].components[0],spec=component.variants[0],ctx={folders:{diffusion_models:[{path:path.dirname(file)}]}};
  const index={roles:new Map([['diffusion_models',{files:[{path:file,sizeBytes:Number(stat.size),sha256:spec.sha256,signature:signature(stat)}]}]]),extra:{files:[]},library:[],issues:[]};
  const original=fs.lstat;let reads=0;fs.lstat=async(target,...args)=>{if(target===file)reads++;return original(target,...args);};t.after(()=>{fs.lstat=original;});
  const results=await Promise.all([inventory.candidates(ctx,component,spec,index),inventory.candidates(ctx,component,spec,index)]);
  assert.equal(reads,1);assert.equal(results[0][0].match,'sha256');assert.equal(results[1][0].match,'sha256');assert.equal(index.inspectionTasks.size,0);
  await rename(file,file+'.previous');await writeFile(file,Buffer.alloc(Number(stat.size),17));
  const changed=await inventory.candidates(ctx,component,spec,index);assert.equal(reads,2);assert.equal(changed[0].match,'candidate');assert.equal(changed[0].sha256,'');
});

test('an unverified same-name file in a searched external folder remains a candidate until the exact hash is checked',async t=>{
  const f=await createHubFixture(t),folder=path.join(f.base,'owned-outside-paths'),file=await local(f,'fixture.safetensors',folder);
  const db=new DatabaseSync(path.join(f.dataDir,'comfy-model-hub','hub.sqlite3'));
  try{db.prepare('INSERT INTO inventory_folders VALUES(?,?)').run('fixture',folder);}finally{db.close();}
  const result=model(await f.call());assert.equal(result.status,'candidates');assert.equal(result.matches[0].configured,false);assert.deepEqual(result.installedPaths,[file]);
  assert.equal(model(await check(f)).status,'outside-paths');assert.equal(f.calls.length,0);
});

test('one verified compatible alternative satisfies published-file coverage while the missing default remains accurately identified',async t=>{
  let items=[];const f=await createHubFixture(t,{serviceOptions:{getLocalModels:async()=>items}}),bundle=f.catalog.bundles[0],component=bundle.components[0];
  const payload=Buffer.from('different larger precision fixture model weights'),alternative={...component.variants[0],id:'bf16',label:'BF16',filename:'bf16.safetensors',sizeBytes:payload.length,sha256:createHash('sha256').update(payload).digest('hex')};component.variants.push(alternative);
  const file=await local(f,alternative.filename);await writeFile(file,payload);
  const encoder=bundle.components[1].variants[0],encoderFolder=path.join(f.root,'models/text_encoders');await mkdir(encoderFolder,{recursive:true});const encoderFile=path.join(encoderFolder,encoder.filename);await writeFile(encoderFile,f.payloads.get('text_encoders/fixture-encoder.safetensors'));
  items=await Promise.all([[file,alternative],[encoderFile,encoder]].map(async([path,spec])=>({path,sizeBytes:spec.sizeBytes,sha256:spec.sha256,signature:signature(await lstat(path,{bigint:true}))})));
  const result=(await f.call()).bundles[0];assert.equal(result.components[0].variants[0].status,'missing');assert.equal(result.components[0].variants[1].status,'verified');assert.equal(result.components[0].preferredVariantId,'bf16');assert.equal(result.availabilityStatus,'verified');assert.deepEqual(result.availability.missingComponentIds,[]);assert.equal(f.calls.length,0);
});
