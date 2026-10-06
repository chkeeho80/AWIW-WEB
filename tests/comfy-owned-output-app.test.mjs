import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyManagedSetup } from '../backend/comfy-managed-install.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

const managedSetup=()=>({managed:true,origin:'awiw',installationId:'owned-fixture'});

async function fixture(t,{separateData=false}={}) {
  const parent=await ensureDevelopmentDirectory(workspaceRoot,'runs'),root=await mkdtemp(join(parent,'owned-output-app-')),appRoot=separateData?join(root,'application'):root,dataDir=join(root,'application-data'),engine=join(root,'engine');
  let app,base,prepared=0;
  t.after(async()=>{await app?.close();const local=relative(parent,resolve(root));assert.ok(local.startsWith('owned-output-app-')&&!local.includes(sep)&&!local.includes('..'));await rm(root,{recursive:true,force:true});});
  const rejectNetwork=async()=>{throw new Error('Owned output fixture must remain offline.');};
  const createEngine=async path=>{await mkdir(join(path,'comfy'),{recursive:true});await writeFile(join(path,'main.py'),'Fixture must never execute.');
    await writeFile(join(path,'python.exe'),'Fixture must never execute.');await writeFile(join(path,'comfy','cli_args.py'),'parser.add_argument("--output-directory")\nparser.add_argument("--extra-model-paths-config")');};
  await mkdir(appRoot,{recursive:true});await createEngine(engine);
  const start=async()=>{
    app=await createApp({appRoot,dataDir,civitaiOptions:{fetchImpl:rejectNetwork},nativeFolderPicker:{close(){}},
      serviceFactories:{comfy:options=>createComfyService({...options,setupInstallationInspector:async({path,python})=>({root:path,python:{exists:true,path:python}}),
        serviceFactories:{managedSetup:async options=>{const service=await createComfyManagedSetup(options);return{...service,prepareDefault:async()=>{prepared++;throw new Error('Fixture must not install or start an engine.');}};}}})}});
    await listenForFetch(app.server);base='http://127.0.0.1:'+app.server.address().port;
  };
  await start();
  return{root,appRoot,dataDir,engine,createEngine,get app(){return app;},get prepared(){return prepared;},
    async register(path=engine,setup){return(await app.comfy.environments.registerLocal({name:'Fixture Comfy',root:path,python:join(path,'python.exe'),port:8188},setup?{setup}:undefined)).item;},
    async request(path,body){const response=await fetch(base+path,{method:body?'POST':'GET',headers:body?{'Content-Type':'application/json','X-AWIW-Request':'1'}:{},body:body?JSON.stringify(body):undefined});return{status:response.status,data:await response.json()};},
    async restart(){await app.close();await start();}};
}

test('trusted managed registration indexes the canonical app output while external registration leaves data unregistered',async t=>{
  const f=await fixture(t),output=join(f.appRoot,'output','comfy');
  assert.deepEqual(f.app.gallery.listSources(),[]);assert.equal(f.prepared,0);
  const external=await f.register();assert.equal(external.setup,undefined);assert.deepEqual(f.app.gallery.listSources(),[]);
  await f.app.comfy.environments.remove(external.id);
  const managed=await f.register(f.engine,managedSetup());
  assert.equal(managed.setup.origin,'awiw');const sources=f.app.gallery.listSources();assert.equal(sources.length,1);assert.equal(sources[0].path,output);
  const options=await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id});assert.equal(options.config.outputDirectory,output);
  const another=await f.app.gallery.addManagedOutputSource(managed);assert.equal(another.id,sources[0].id);assert.equal(f.app.gallery.listSources().length,1);
  assert.equal(f.prepared,0);assert.equal((await f.app.comfy.runtime.readRuntime({environmentId:managed.id})).runtime.owned,false);
  // The trusted exception cannot be opted into by a normal browser request.
  assert.equal((await f.request('/api/gallery/sources',{path:f.dataDir,managedOutput:true})).status,400);
  assert.equal((await f.request('/api/gallery/sources',{path:join(f.dataDir,'outputs')})).status,400);
});

test('the default generated-output registration belongs to the visible app folder even when private data is stored separately',async t=>{
  const f=await fixture(t,{separateData:true}),output=join(f.appRoot,'output','comfy');
  const source=await f.app.gallery.addManagedOutputSource();assert.equal(source.path,output);assert.equal(source.watchEnabled,true);
  assert.equal((await f.app.gallery.addManagedOutputSource()).id,source.id);assert.equal(f.app.gallery.listSources().length,1);
  assert.equal((await f.request('/api/gallery/sources',{path:f.dataDir,managedOutput:true})).status,400);
  assert.equal(f.prepared,0);
});

test('managed output assets remain available when the engine folder is replaced and startup reuses one Gallery registration',async t=>{
  const f=await fixture(t),output=join(f.appRoot,'output','comfy');
  const managed=await f.register(f.engine,managedSetup()),source=f.app.gallery.listSources()[0];
  const image=join(output,'preserved.png'),bytes=await sharp({create:{width:16,height:12,channels:3,background:'#3a6481'}}).png().toBuffer();
  await writeFile(image,bytes);await f.app.gallery.scanSource(source.id);await f.app.gallery.waitForScans();
  const before=f.app.gallery.listImages({sourceId:source.id});assert.equal(before.items.length,1);const id=before.items[0].id;
  await f.app.close();await rename(f.engine,join(f.root,'preserved-engine'));await f.createEngine(f.engine);await f.restart();
  assert.equal(f.app.gallery.listSources().length,1);assert.equal(f.app.gallery.listSources()[0].id,source.id);assert.equal(f.app.gallery.listSources()[0].path,output);
  assert.deepEqual(await readFile(image),bytes);assert.equal(f.app.gallery.listImages({sourceId:source.id}).items[0].id,id);
  assert.equal((await f.app.gallery.readImageForEdit(id)).buffer.length,bytes.length);
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id})).config.outputDirectory,output);
  assert.equal(f.prepared,0);assert.equal((await f.app.comfy.runtime.readRuntime({environmentId:managed.id})).runtime.owned,false);
});

test('canonical output uses appRoot rather than custom private data and keeps asset identity after engine replacement and app restart',async t=>{
  const f=await fixture(t,{separateData:true}),output=join(f.appRoot,'output','comfy');
  const managed=await f.register(f.engine,managedSetup()),source=f.app.gallery.listSources()[0];
  assert.equal(managed.ownership,'internal');assert.equal(source.path,output);
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id})).config.outputDirectory,output);
  assert.equal((await f.app.gallery.addManagedOutputSource(managed)).id,source.id);
  const bytes=await sharp({create:{width:18,height:14,channels:3,background:'#745c8a'}}).png().toBuffer(),image=join(output,'preserved-native.png');
  await writeFile(image,bytes);await f.app.gallery.scanSource(source.id);await f.app.gallery.waitForScans();
  const asset=f.app.gallery.listImages({sourceId:source.id}).items[0];assert.ok(asset);
  assert.equal((await f.request('/output/comfy/preserved-native.png')).status,404,'visible local storage is not a public static route');
  await f.app.close();await rename(f.engine,join(f.root,'preserved-native-engine'));await f.createEngine(f.engine);await f.restart();
  await f.app.gallery.waitForScans();
  const sources=f.app.gallery.listSources();assert.equal(sources.length,1);assert.equal(sources[0].id,source.id);assert.equal(sources[0].path,output);
  assert.equal(f.app.gallery.listImages({sourceId:source.id}).items[0].id,asset.id);
  assert.deepEqual((await f.app.gallery.readImageForEdit(asset.id)).buffer,bytes);assert.deepEqual(await readFile(image),bytes);
  assert.equal(f.app.comfy.environments.get(managed.id).ownership,'internal');
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id})).config.outputDirectory,output);
  assert.equal(f.prepared,0);assert.equal((await f.app.comfy.runtime.readRuntime({environmentId:managed.id})).runtime.owned,false);
});

test('multiple trusted managed installations share one canonical output registration across restart',async t=>{
  const f=await fixture(t,{separateData:true}),secondEngine=join(f.root,'new-engine');await f.createEngine(secondEngine);
  const first=await f.register(f.engine,managedSetup()),second=await f.register(secondEngine,{...managedSetup(),installationId:'second-fixture'});
  const output=join(f.appRoot,'output','comfy'),before=f.app.gallery.listSources();assert.equal(before.length,1);assert.equal(before[0].path,output);
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:first.id})).config.outputDirectory,output);
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:second.id})).config.outputDirectory,output);
  await f.restart();
  assert.deepEqual(f.app.gallery.listSources().map(row=>({id:row.id,path:row.path})).sort((a,b)=>a.path.localeCompare(b.path)),before.map(row=>({id:row.id,path:row.path})).sort((a,b)=>a.path.localeCompare(b.path)));
  assert.equal(f.prepared,0);
});

test('a saved explicit output preset survives the canonical managed default and an app restart',async t=>{
  const f=await fixture(t,{separateData:true}),managed=await f.register(f.engine,managedSetup()),explicit=join(f.root,'chosen-by-user');await mkdir(explicit);
  const saved=await f.app.comfy.runtime.updateLaunchPreset({environmentId:managed.id,action:'save',name:'Explicit output',config:{outputDirectory:explicit}});
  await f.app.comfy.runtime.updateLaunchPreset({environmentId:managed.id,action:'default',id:saved.selectedPresetId});
  assert.equal((await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id})).config.outputDirectory,explicit);
  await f.restart();
  const preferences=await f.app.comfy.runtime.readLaunchOptions({environmentId:managed.id});
  assert.equal(preferences.config.outputDirectory,explicit);assert.equal(preferences.defaultPresetId,saved.selectedPresetId);assert.equal(preferences.selectedPresetId,saved.selectedPresetId);
  assert.equal(f.app.gallery.listSources().length,1);assert.equal(f.app.gallery.listSources()[0].path,join(f.appRoot,'output','comfy'));
  assert.equal(f.prepared,0);assert.equal((await f.app.comfy.runtime.readRuntime({environmentId:managed.id})).runtime.owned,false);
});
