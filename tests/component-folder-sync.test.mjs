import test from 'node:test';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {setTimeout as pause} from 'node:timers/promises';
import {createHash} from 'node:crypto';
import {createLibrary} from '../backend/library.mjs';
import {createComponentsService} from '../backend/components.mjs';

async function until(read,predicate){
  for(let i=0;i<500;i++){const value=await read();if(predicate(value))return value;await pause(10);}
  assert.fail('Automatic component folder sync did not settle.');
}
async function fixture(t){
  const temporary=await fs.realpath(tmpdir()),root=await fs.mkdtemp(path.join(temporary,'awiw-component-folders-'));
  const dataDir=path.join(root,'data'),comfy=path.join(root,'Comfy');
  await fs.mkdir(comfy);await fs.writeFile(path.join(comfy,'main.py'),'');
  await fs.writeFile(path.join(comfy,'folder_paths.py'),['checkpoints','diffusion_models','loras','vae','model_patches','clip_vision'].map(role=>
    `folder_names_and_paths["${role}"] = ([os.path.join(models_dir, "${role}")], supported_pt_extensions)`).join('\n'));
  const environments=[],context={environment:{id:'local',name:'Local',root:comfy,url:'http://127.0.0.1:8188'},launchConfig:{}};
  let library=await createLibrary({dataDir}),service;
  const open=()=>createComponentsService({dataDir,library,pollMs:5,discoveryPollMs:30,
    listEnvironments:()=>environments,getEnvironment:()=>context});
  service=await open();
  t.after(async()=>{await service.close();await library.close();const relative=path.relative(temporary,path.resolve(root));
    assert.ok(relative&&!path.isAbsolute(relative)&&!relative.startsWith('..')&&path.basename(root).startsWith('awiw-component-folders-'));
    await fs.rm(root,{recursive:true,force:true});});
  return {root,comfy,dataDir,context,environments,get library(){return library;},get service(){return service;},
    async file(relative,bytes=Buffer.alloc(256,13)){const file=path.join(root,relative);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);return file;},
    async reopen(){await service.close();await library.close();library=await createLibrary({dataDir});service=await open();},
    async enable(){environments.push({id:'local'});service.activate();await service.refreshFolders();},
    ready:file=>until(()=>library.listModels({scope:'components'}).items.find(item=>item.path===file),item=>item?.hashStatus==='ready')};
}

test('Launcher folders register and scan automatically, reuse shared identities, and exclude generation/unknown roles',async t=>{
  const f=await fixture(t),patch=await f.file('Comfy/models/model_patches/union.pt'),ordinary=await f.file('Comfy/models/loras/ordinary.pt');
  await f.file('Comfy/models/unknown/not-a-component.pt');
  const source=await f.library.addSource(path.join(f.comfy,'models'),{autoSync:true});
  await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const original=f.library.listModels().items.find(item=>item.path===patch);
  await f.enable();const current=await f.ready(patch);
  assert.equal(current.id,original.id);assert.equal(current.sourceId,source.id);assert.equal(current.componentKind,'model-patch');
  assert.equal(f.library.listSources().length,1);assert.equal(f.library.listSources()[0].civitaiAutoSync,true);
  const generation=f.library.listModels({scope:'models'}).items.find(item=>item.path===ordinary);
  assert.equal(generation.componentKind,'');assert.equal(generation.hashStatus,'idle');
  assert.equal(f.library.listModels({scope:'models'}).items.find(item=>item.file==='not-a-component.pt').componentKind,'');
  let scans=0;const originalScan=f.library.scanSource;f.library.scanSource=(...args)=>{scans++;return originalScan(...args);};
  await f.service.refreshFolders();await pause(110);assert.equal(scans,0,'Unchanged declared folders are not repeatedly scanned');
});

test('periodic discovery sees a newly created declared directory and changed Launcher extra paths without opening Components',async t=>{
  const f=await fixture(t);await f.enable();assert.equal(f.library.listSources().length,0);
  const patch=await f.file('Comfy/models/model_patches/new-union.pt');
  const current=await f.ready(patch);assert.equal(current.componentKind,'model-patch');
  const encoder=await f.file('new-extra/encoder.pt'),yaml=await f.file('extra-paths.yaml',Buffer.from(`extra:\n  base_path: ${JSON.stringify(f.root)}\n  text_encoders: new-extra\n`));
  f.context.launchConfig.extraModelPathsConfigs=[yaml];
  const discovered=await f.ready(encoder);assert.equal(discovered.componentKind,'text-encoder');
  assert.equal(discovered.hash,createHash('sha256').update(await fs.readFile(encoder)).digest('hex'));
  assert.equal(f.library.listSources().length,2);
  assert.ok(f.library.listSources().every(source=>source.civitaiAutoSync===false));
});

test('an empty auxiliary folder stays out of Models navigation and a removed registration stays removed after restart',async t=>{
  const f=await fixture(t),folder=path.join(f.comfy,'models','clip_vision');await fs.mkdir(folder,{recursive:true});
  await f.enable();const source=await until(()=>f.library.listSources().find(item=>item.path===folder),item=>item?.status==='ready');
  assert.equal(f.library.listSources({scope:'models'}).length,0);
  await f.library.removeSource(source.id);await f.service.refreshFolders();assert.equal(f.library.listSources().length,0);
  await f.reopen();await f.service.refreshFolders();await pause(110);assert.equal(f.library.listSources().length,0);
  await f.service.handle({method:'POST',path:'/api/components/sources',body:{folders:[{path:folder,kind:'clip-vision'}]}});
  await until(()=>f.service.getJob(),job=>job?.status==='complete');assert.equal(f.library.listSources().length,1);
});

test('automatic discovery preserves paused sources and manual component root precedence',async t=>{
  const f=await fixture(t),patch=await f.file('Comfy/models/model_patches/union.pt'),models=path.join(f.comfy,'models');
  const source=await f.library.addSource(models);await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  f.library.setComponentRoot(source.id,path.dirname(patch),'controlnet');
  f.library.setComponentRoot(source.id,models,'adapter');
  assert.equal(f.library.listModels().items[0].componentKind,'controlnet','A broader root never overrides a more specific manual root');
  await f.enable();assert.equal((await f.ready(patch)).componentKind,'controlnet');
  const getSources=f.library.listSources;f.library.listSources=(...args)=>getSources(...args).map(item=>({...item,userPaused:true}));
  let scans=0;const scan=f.library.scanSource;f.library.scanSource=(...args)=>{scans++;return scan(...args);};
  await f.file('Comfy/models/vae/unindexed.pt');await f.service.refreshFolders();await pause(110);
  assert.equal(scans,0);assert.equal(f.library.listComponentRoots().length,2);
});

test('conflicting or generation-overlapping Launcher paths are reported and never automatically reclassified',async t=>{
  const f=await fixture(t),file=await f.file('overlap/model.pt');
  await f.file('conflict/model.pt');
  const yaml=await f.file('overlap.yaml',Buffer.from(`paths:\n  base_path: ${JSON.stringify(f.root)}\n  checkpoints: overlap\n  model_patches: overlap\n  vae: conflict\n  clip_vision: conflict\n`));
  f.context.launchConfig.extraModelPathsConfigs=[yaml];await f.enable();
  assert.equal(f.library.listSources().length,0);assert.equal((await fs.stat(file)).size,256);
  assert.ok((await f.service.refreshFolders()).warnings.some(message=>message.includes('overlaps a generation')));
  assert.ok((await f.service.refreshFolders()).warnings.some(message=>message.includes('Multiple component roles')));
});
