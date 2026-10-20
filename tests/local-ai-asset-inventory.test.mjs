import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {createLocalAiRuntime} from '../backend/local-ai-runtime.mjs';
import {ensureDevelopmentDirectory,workspaceRoot} from '../tools/development-paths.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const identity=stat=>({size:stat.size,mtimeMs:stat.mtimeMs,ino:stat.ino});

async function fixture(t,{projector=true,engine=true,receipt=true}={}){
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'runs');
  const root=await fs.mkdtemp(path.join(parent,'awiw-local-ai-inventory-'));
  const dataDir=path.join(root,'data'),runtimeRoot=path.join(root,'runtime'),modelsDir=path.join(dataDir,'local-ai','models');
  await fs.mkdir(modelsDir,{recursive:true});
  const modelBytes=Buffer.from('owned primary'),projectorBytes=Buffer.from('owned projector'),runtimeBytes=Buffer.from('owned executable');
  const model={id:'owned-a',name:'Owned vision model',family:'Family A',bytes:modelBytes.length,sha256:sha(modelBytes),url:'https://example.invalid/owned-a',projector:{id:'owned-projector',bytes:projectorBytes.length,sha256:sha(projectorBytes),url:'https://example.invalid/projector'}};
  const missing={id:'absent-b',name:'Uninstalled catalog entry',family:'Family B',bytes:4,sha256:sha('none'),url:'https://example.invalid/absent-b'};
  const engineSpec={id:'fixture-engine',executable:'llama-server.exe',bytes:runtimeBytes.length,sha256:sha(runtimeBytes),url:'https://example.invalid/engine'};
  const catalog={defaultModelIds:[model.id,missing.id],runtimes:{'win32-x64':engineSpec},models:[model,missing]};
  const receipts={models:{},runtimes:{}};
  async function record(spec,bytes,filename,section){
    await fs.mkdir(path.dirname(filename),{recursive:true});await fs.writeFile(filename,bytes);
    if(receipt||section==='runtimes')receipts[section][spec.id]={sha256:spec.sha256,identity:identity(await fs.lstat(filename))};
  }
  await record(model,modelBytes,path.join(modelsDir,model.id+'.gguf'),'models');
  if(projector)await record(model.projector,projectorBytes,path.join(modelsDir,model.projector.id+'.gguf'),'models');
  if(engine)await record(engineSpec,runtimeBytes,path.join(runtimeRoot,engineSpec.id,engineSpec.executable),'runtimes');
  // Unowned weights and old experiments must not become asset candidates.
  await fs.writeFile(path.join(modelsDir,'unowned.gguf'),'stray');
  await fs.mkdir(path.join(dataDir,'local-ai','decision-models'),{recursive:true});
  await fs.writeFile(path.join(dataDir,'local-ai','decision-models','experiment.safetensors'),'experiment');
  await fs.writeFile(path.join(dataDir,'local-ai','installed.json'),JSON.stringify(receipts));
  let networkCalls=0,processes=0;
  const runtime=await createLocalAiRuntime({dataDir,runtimeRoot,catalog,platform:'win32',arch:'x64',fetchImpl:()=>{networkCalls++;throw Error('Inventory must not download');},spawnProcess:()=>{processes++;throw Error('Inventory must not launch');}});
  t.after(async()=>{await runtime.close();const relative=path.relative(parent,root);assert.ok(relative.startsWith('awiw-local-ai-inventory-')&&!path.isAbsolute(relative)&&!relative.includes(path.sep));await fs.rm(root,{recursive:true,force:true});});
  return{runtime,modelsDir,dataDir,model,receipts,networkCalls:()=>networkCalls,processes:()=>processes};
}

test('asset inventory groups verified primary and projector without discovery or execution',async t=>{
  const f=await fixture(t),before=await fs.readFile(path.join(f.dataDir,'local-ai','installed.json'),'utf8');
  const result=await f.runtime.assetInventory();
  assert.equal(result.items.length,1);const item=result.items[0];
  assert.equal(item.id,'owned-a');assert.equal(item.path,path.join(f.modelsDir,'owned-a.gguf'));
  assert.deepEqual(item.purposes,['local-ai']);assert.equal(item.sourceId,'local-ai-runtime');
  assert.equal(item.modelReady,true);assert.equal(item.runtimeReady,true);assert.equal(item.ready,true);
  assert.equal(item.sizeBytes,f.model.bytes+f.model.projector.bytes);
  assert.deepEqual(item.files.map(file=>[file.relativePath,file.role,file.present,file.sha256]),[
    ['owned-a.gguf','model',true,f.model.sha256],['owned-projector.gguf','projector',true,f.model.projector.sha256],
  ]);
  assert.ok(item.files.every(file=>path.isAbsolute(file.absolutePath)&&!path.isAbsolute(file.path)));
  assert.deepEqual(result.sources,[{id:'local-ai-runtime',name:'Local AI',path:f.modelsDir,modelCount:1,managed:true,readOnly:true,manageRoute:'#composer/prompt',status:'ready'}]);
  result.items[0].files[0].role='changed';assert.equal((await f.runtime.assetInventory()).items[0].files[0].role,'model');
  assert.equal(await fs.readFile(path.join(f.dataDir,'local-ai','installed.json'),'utf8'),before);
  assert.equal(f.networkCalls(),0);assert.equal(f.processes(),0);
});

test('missing projector remains an internal missing file without an installed placeholder model',async t=>{
  const f=await fixture(t,{projector:false}),result=await f.runtime.assetInventory();
  assert.equal(result.items.length,1);const item=result.items[0];
  assert.equal(item.runtimeReady,true);assert.equal(item.modelReady,false);assert.equal(item.ready,false);
  assert.equal(item.sizeBytes,f.model.bytes);assert.equal(item.files[1].present,false);
  assert.equal(item.files[1].sizeBytes,0);assert.equal(Object.hasOwn(item.files[1],'sha256'),false);
});

test('changed primary identity is excluded while changed projector identity marks the package incomplete',async t=>{
  const f=await fixture(t);
  await fs.appendFile(path.join(f.modelsDir,'owned-projector.gguf'),'changed');
  const partial=await f.runtime.assetInventory();
  assert.equal(partial.items.length,1);assert.equal(partial.items[0].modelReady,false);
  assert.equal(partial.items[0].files[1].present,false);assert.equal(Object.hasOwn(partial.items[0].files[1],'sha256'),false);
  await fs.appendFile(path.join(f.modelsDir,'owned-a.gguf'),'changed');
  const invalid=await f.runtime.assetInventory();assert.deepEqual(invalid.items,[]);assert.equal(invalid.sources[0].modelCount,0);
});

test('unreceipted files are excluded and runtime installation is independent of verified weights',async t=>{
  const unowned=await fixture(t,{receipt:false});assert.deepEqual((await unowned.runtime.assetInventory()).items,[]);
  const offline=await fixture(t,{engine:false}),result=await offline.runtime.assetInventory();
  assert.equal(result.items.length,1);assert.equal(result.items[0].modelReady,true);
  assert.equal(result.items[0].runtimeReady,false);assert.equal(result.items[0].ready,false);
});
