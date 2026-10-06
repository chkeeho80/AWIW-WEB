import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import {promises as fs} from 'node:fs';
import path from 'node:path';
import {tmpdir} from 'node:os';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as pause} from 'node:timers/promises';
import {createLibrary} from '../backend/library.mjs';
import {createComponentsService} from '../backend/components.mjs';
import {createHubInventory} from '../backend/comfy-model-hub-inventory.mjs';
import {classifyComponent} from '../backend/component-kinds.mjs';
import {createApp} from '../server.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const signature=stat=>[stat.dev,stat.ino,stat.size,stat.mtimeNs,stat.ctimeNs].map(String).join(':');
async function until(read,predicate){for(let n=0;n<1000;n++){const value=await read();if(predicate(value))return value;await pause(10);}assert.fail('Component operation did not reach expected state.');}
async function fixture(t,options={}){
  const root=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'awiw-components-'))),dataDir=path.join(root,'data');let library=await createLibrary({dataDir}),service;
  const open=()=>createComponentsService({dataDir,library,pollMs:10,...options});service=await open();
  t.after(async()=>{await service.close();await library.close();const temporary=await fs.realpath(tmpdir());assert.ok(root.startsWith(temporary+path.sep)&&path.basename(root).startsWith('awiw-components-'));await fs.rm(root,{recursive:true,force:true});});
  return{root,dataDir,get library(){return library;},get service(){return service;},async call(suffix='',body,query){return(await service.handle({method:body?'POST':'GET',path:'/api/components'+suffix,body,query})).data;},async file(relative,bytes=Buffer.alloc(256,7)){const file=path.join(root,relative);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,bytes);return file;},async reopen(){await service.close();await library.close();library=await createLibrary({dataDir});service=await open();},done:()=>until(()=>service.getJob(),job=>job&&['complete','error'].includes(job.status))};
}

test('classification uses path/type evidence and leaves main generation models together',()=>{
  for(const [folder,expected]of Object.entries({vae:'vae',text_encoders:'text-encoder',clip_vision:'clip-vision',controlnet:'controlnet',upscale_models:'upscaler',embeddings:'embedding',ipadapter:'adapter'}))assert.equal(classifyComponent({path:'C:/Comfy/models/'+folder+'/weights.gguf'}),expected);
  assert.equal(classifyComponent({path:'C:/models/my_vae_lora.safetensors'}),'');
  assert.equal(classifyComponent({path:'C:/vae/models/lora.safetensors',group:'loras'}),'');
});

test('preferences are sticky, survive removal/restart, and GET never registers or scans',async t=>{
  const environments=[];const f=await fixture(t,{listEnvironments:()=>environments});
  assert.deepEqual(await f.call('/settings'),{visibility:'auto',activated:false,visible:false});
  await f.call();assert.deepEqual(f.library.listSources(),[]);assert.equal(f.service.getJob(),null);
  environments.push({id:'env'});f.service.activate();environments.length=0;
  await f.reopen();assert.equal((await f.call('/settings')).visible,true);
  await f.service.handle({method:'PUT',path:'/api/components/settings',body:{visibility:'hide'}});
  await f.reopen();assert.deepEqual(await f.call('/settings'),{visibility:'hide',activated:true,visible:false});
  assert.deepEqual(f.library.listSources(),[]);
});

test('selected discovery reads Launcher default and extra paths without file enumeration',async t=>{
  let context;const f=await fixture(t,{getEnvironment:id=>{assert.equal(id,'selected');return context;}}),root=path.join(f.root,'Comfy');
  await f.file('Comfy/main.py');await f.file('Comfy/folder_paths.py',Buffer.from('folder_names_and_paths["vae"] = ([os.path.join(models_dir, "vae")], supported_pt_extensions)\nfolder_names_and_paths["clip_vision"] = ([os.path.join(models_dir, "clip_vision")], supported_pt_extensions)'));
  const selected=await f.file('external/encoder/model.gguf'),yaml=await f.file('selected-paths.yaml',Buffer.from(`local:\n  base_path: ${JSON.stringify(path.join(f.root,'external'))}\n  text_encoders: encoder\n`));
  context={environment:{id:'selected',name:'Selected',root,url:'http://127.0.0.1:8188/'},launchConfig:{extraModelPathsConfigs:[yaml]},launchContext:{configSource:'preset',presetName:'Actual preset'}};
  const result=await f.call('/discovery',null,{environmentId:'selected'});
  assert.ok(result.folders.some(folder=>folder.path===path.dirname(selected)&&folder.kind==='text-encoder'&&folder.exists));
  assert.ok(result.folders.some(folder=>folder.kind==='clip-vision'&&!folder.exists));assert.equal(result.presetName,'Actual preset');
  assert.deepEqual(f.library.listSources(),[]);assert.equal(f.service.getJob(),null);
});

test('registration reuses a broader source and hashes only selected components, preserving source settings and identity',async t=>{
  const f=await fixture(t),component=await f.file('models/vae/a.ckpt'),main=await f.file('models/loras/lora.ckpt');
  const source=await f.library.addSource(path.dirname(path.dirname(component)),{autoSync:true});await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const before=f.library.listModels().items,originalId=before.find(item=>item.path===component).id;
  const result=await f.call('/sources',{folders:[{path:path.dirname(component),kind:'vae'}]});assert.deepEqual(result.reused,[source.id]);
  const job=await f.done();assert.equal(job.status,'complete');assert.equal(job.total,1);assert.equal(f.library.listSources().length,1);assert.equal(f.library.listSources()[0].civitaiAutoSync,true);
  assert.equal(f.library.getModel(originalId).hash,sha(await fs.readFile(component)));assert.equal(f.library.listModels().items.find(item=>item.path===main).hash,'');
  const components=await f.call('',null,{kind:'vae'});assert.equal(components.total,1);assert.equal(components.items[0].id,originalId);
  assert.equal(f.library.listModels({scope:'models'}).total,1);assert.equal(f.library.listSources({scope:'models'})[0].modelCount,1);
  await f.reopen();assert.equal(f.library.getModel(originalId).hash,sha(await fs.readFile(component)));
});

test('new component sources disable automatic remote sync and model source scope excludes component-only folders',async t=>{
  const f=await fixture(t),file=await f.file('arbitrary/weights.bin');
  const result=await f.call('/sources',{folders:[{path:path.dirname(file),kind:'adapter'}]});assert.equal(result.sources[0].civitaiAutoSync,false);assert.equal((await f.done()).status,'complete');
  assert.equal(f.library.listModels({scope:'components'}).items[0].componentKind,'adapter');assert.equal(f.library.listSources({scope:'models'}).length,0);
  const empty=path.join(f.root,'empty');await fs.mkdir(empty);await f.library.addSource(empty);assert.equal(f.library.listSources({scope:'models'}).length,1);
});

test('component pages keep bounded file identities without transferring full inspection metadata',async t=>{
  const f=await fixture(t),header=Buffer.from(JSON.stringify({
    __metadata__:{'modelspec.title':'Shared VAE',description:'Inspection details '.repeat(200)},
    weight:{dtype:'F32',shape:[1],data_offsets:[0,4]},
  })),length=Buffer.alloc(8);length.writeBigUInt64LE(BigInt(header.length));
  const bytes=Buffer.concat([length,header,Buffer.alloc(4)]);
  const first=await f.file('vae/a.safetensors',bytes);await f.file('vae/b.safetensors',bytes);
  const registered=await f.call('/sources',{folders:[{path:path.dirname(first),kind:'vae'}]});
  assert.equal((await f.done()).status,'complete');
  const page=await f.call('',null,{kind:'vae',sourceId:registered.sources[0].id,status:'available',sort:'name',limit:1,offset:0});
  assert.equal(page.total,2);assert.equal(page.items.length,1);assert.equal(page.items[0].summary,true);
  const item=page.items[0],detail=f.library.getModel(item.id);
  assert.equal(detail.metadata.description,'Inspection details '.repeat(200));
  assert.equal(Object.hasOwn(item,'metadata'),false);
  for(const field of ['id','name','file','path','sourceId','componentKind','sizeBytes','availability','hash','hashStatus'])assert.deepEqual(item[field],detail[field],field);
  assert.equal(item.path,first);assert.equal(item.hash,sha(bytes));
  assert.equal(page.facets.kinds.find(facet=>facet.id==='vae').count,2);
  const next=await f.call('',null,{kind:'vae',sourceId:item.sourceId,sort:'name',limit:1,offset:1});
  assert.equal(next.items.length,1);assert.notEqual(next.items[0].id,item.id);assert.equal(next.items[0].summary,true);
});

test('pause and restart require deliberate resume, preserving progress and avoiding any implicit scan',async t=>{
  const f=await fixture(t),file=await f.file('vae/model.pt');await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});
  const paused=await f.call('/hashes',{action:'pause'});assert.equal(paused.job.status,'paused');const id=paused.job.id;
  await f.reopen();await f.call();await pause(50);assert.equal(f.service.getJob().id,id);assert.equal(f.service.getJob().status,'paused');assert.equal(f.library.listModels().total,0);
  await f.call('/hashes',{action:'resume'});assert.equal((await f.done()).status,'complete');
});

test('cached hashes are revalidated on a fresh hash job and changed files never count as complete',async t=>{
  const f=await fixture(t),file=await f.file('vae/model.pt');await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});assert.equal((await f.done()).status,'complete');
  const model=f.library.listModels().items[0];await fs.writeFile(file,Buffer.alloc(256,9));
  await f.call('/hashes',{action:'start'});const job=await f.done();assert.equal(job.status,'error');assert.equal(job.failed,1);assert.equal(f.library.getModel(model.id).hash,'');assert.equal(f.library.getModel(model.id).availability,'unverified');
});

test('pausing an active initial SHA cancels its stream and resume computes the same file safely',async t=>{
  const f=await fixture(t),file=await f.file('vae/large.pt',Buffer.alloc(4*1024*1024,19));
  const original=f.library.hashModel;let paused,once=false;
  f.library.hashModel=(id,options)=>original(id,{...options,onProgress:progress=>{options.onProgress?.(progress);if(progress.completed>0&&!once){once=true;paused=f.call('/hashes',{action:'pause'});}}});
  await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});await until(()=>paused,Boolean);await paused;
  const model=f.library.listModels().items[0];assert.equal(f.service.getJob().status,'paused');assert.equal(model.hash,'');assert.equal(model.hashStatus,'idle');assert.equal(model.availability,'available');
  await f.call('/hashes',{action:'resume'});assert.equal((await f.done()).status,'complete');assert.equal(f.library.getModel(model.id).hash,sha(await fs.readFile(file)));
});

test('Hub proofs import to the same indexed file without rereading content, and reject changed signatures',async t=>{
  let inventory;const f=await fixture(t,{getVerifiedHash:file=>inventory.verifiedHash(file)}),file=await f.file('vae/renamed_weights.pt');
  const db=new DatabaseSync(':memory:');t.after(()=>db.close());inventory=createHubInventory({db,onVerified:proof=>f.library.acceptVerifiedHash(proof)});
  const info=await fs.lstat(file,{bigint:true}),proof={path:file,sizeBytes:Number(info.size),signature:signature(info)};
  const digest=await inventory.verify(proof);assert.equal(digest,sha(await fs.readFile(file)));
  await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});assert.equal((await f.done()).status,'complete');
  const model=f.library.listModels().items[0];assert.equal(model.hash,digest);assert.equal(model.hashes[0].source,'verified-cache');
  const saved=await inventory.verifiedHash(file);await fs.writeFile(file,Buffer.alloc(256,2));assert.equal(await inventory.verifiedHash(file),null);assert.equal(await f.library.acceptVerifiedHash(saved),false);
  await f.library.scanSource(model.sourceId);await f.library.waitForScan(model.sourceId);const changed=await fs.lstat(file,{bigint:true});await inventory.verify({path:file,sizeBytes:Number(changed.size),signature:signature(changed)});
  assert.equal(f.library.getModel(model.id).hash,sha(await fs.readFile(file)),'Hub verification publishes its checked proof to existing indexed files');
});

test('an additive component classification migration preserves prior source/model IDs and SHA',async t=>{
  const f=await fixture(t),file=await f.file('models/clip_vision/image_encoder.pt');const source=await f.library.addSource(path.join(f.root,'models'));await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const model=f.library.listModels().items[0];await f.library.hashModel(model.id,{profile:'sha256'});await f.library.waitForHash(model.id);
  await f.service.close();await f.library.close();const legacy=new DatabaseSync(path.join(f.dataDir,'library.sqlite3'));legacy.exec('DROP INDEX models_component_kind; ALTER TABLE models DROP COLUMN component_kind;');legacy.close();await f.reopen();
  const migrated=f.library.getModel(model.id);assert.equal(migrated.sourceId,source.id);assert.equal(migrated.componentKind,'clip-vision');assert.equal(migrated.hash,sha(await fs.readFile(file)));
});

test('startup catches up indexed pending components without scanning or hashing ordinary models',async t=>{
  const f=await fixture(t),existing=await f.file('models/vae/existing.pt');
  const source=await f.library.addSource(path.join(f.root,'models'));
  await f.call('/sources',{folders:[{path:path.dirname(existing),kind:'vae'}]});const previous=await f.done();
  await f.service.close();
  const pending=await f.file('models/vae/pending.pt',Buffer.alloc(128,13)),ordinary=await f.file('models/loras/ordinary.ckpt');
  await f.file('unregistered/vae/untouched.pt');
  await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const newModel=f.library.listModels({scope:'components'}).items.find(item=>item.path===pending);assert.equal(newModel.hashStatus,'idle');
  await f.reopen();let scans=0;f.library.scanSource=()=>{scans++;throw new Error('Startup must not scan');};
  const recovered=await until(()=>f.service.getJob(),job=>job?.id!==previous.id&&job?.status==='complete');
  assert.equal(recovered.origin,'automatic');assert.equal(recovered.total,1);assert.equal(scans,0);
  assert.equal(f.library.getModel(newModel.id).hash,sha(await fs.readFile(pending)));
  assert.equal(f.library.listModels({scope:'models'}).items.find(item=>item.path===ordinary).hashStatus,'idle');
  assert.equal(f.library.listSources().length,1);assert.equal(f.library.listModels().total,3);
});

test('paused automatic queue stays paused across new scans and restart, then resume includes moved files',async t=>{
  const f=await fixture(t),original=await f.file('old/vae/original.pt',Buffer.alloc(128,6)),destination=path.join(f.root,'new','vae');await fs.mkdir(destination,{recursive:true});
  await f.call('/sources',{folders:[{path:path.dirname(original),kind:'vae'},{path:destination,kind:'vae'}]});await f.done();
  const oldModel=f.library.listModels({scope:'components'}).items[0],target=f.library.listSources().find(source=>source.path===destination);
  f.library.canStartBackgroundHash=()=>false;
  const pending=await f.file('new/vae/pending.pt',Buffer.alloc(128,10));
  await f.library.scanSource(target.id);await f.library.waitForScan(target.id);
  const started=await until(()=>f.service.getJob(),job=>job?.origin==='automatic'&&job.status==='running');
  await f.call('/hashes',{action:'pause',jobId:started.id});
  const moved=path.join(destination,'moved.pt');await fs.rename(original,moved);
  for(const source of f.library.listSources()){await f.library.scanSource(source.id);await f.library.waitForScan(source.id);}
  await f.reopen();await pause(80);
  assert.equal(f.service.getJob().id,started.id);assert.equal(f.service.getJob().status,'paused');
  const pendingModels=f.library.listModels({scope:'components'}).items.filter(item=>item.availability==='available');
  assert.equal(pendingModels.length,2);assert.ok(pendingModels.every(item=>item.hashStatus==='idle'));
  await f.call('/hashes',{action:'resume',jobId:started.id});const completed=await f.done();
  assert.equal(completed.id,started.id);assert.equal(completed.total,2);assert.equal(completed.failed,0);
  for(const model of pendingModels)assert.equal(f.library.getModel(model.id).hash,sha(await fs.readFile(model.path)));
  assert.equal(f.library.getModel(oldModel.id).availability,'missing');assert.notEqual(pending,moved);
});

test('new scans append pending work and replace stale queued revisions without filename-based hash reuse',async t=>{
  const f=await fixture(t),file=await f.file('vae/model.pt',Buffer.alloc(256,3));await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});await f.done();
  const source=f.library.listSources()[0],model=f.library.listModels({scope:'components'}).items[0],originalHash=model.hash;
  const canStart=f.library.canStartBackgroundHash;f.library.canStartBackgroundHash=()=>false;
  await fs.writeFile(file,Buffer.alloc(256,4));await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const current=await until(()=>f.service.getJob(),job=>job?.origin==='automatic'&&job.status==='running');
  await fs.writeFile(file,Buffer.alloc(256,5));const extra=await f.file('vae/extra.pt',Buffer.alloc(256,7));
  await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  await until(()=>f.service.getJob(),job=>job.id===current.id&&job.total===2);
  f.library.canStartBackgroundHash=canStart;const completed=await f.done();
  assert.equal(completed.id,current.id);assert.equal(completed.failed,0);assert.equal(completed.total,2);
  assert.notEqual(f.library.getModel(model.id).hash,originalHash);assert.equal(f.library.getModel(model.id).hash,sha(await fs.readFile(file)));
  const extraModel=f.library.listModels({scope:'components'}).items.find(item=>item.path===extra);assert.equal(extraModel.hash,sha(await fs.readFile(extra)));
});

test('automatic hash failure does not retry forever or restart itself, but a changed revision can recover',async t=>{
  const f=await fixture(t),file=await f.file('vae/model.pt');await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'}]});await f.done();
  const source=f.library.listSources()[0],pending=await f.file('vae/pending.pt',Buffer.alloc(256,2));
  const original=f.library.hashModel;let calls=0;
  f.library.hashModel=async(id,options)=>{calls++;if(calls===1)await fs.writeFile(pending,Buffer.alloc(256,3));return original(id,options);};
  await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const failed=await until(()=>f.service.getJob(),job=>job?.origin==='automatic'&&job.status==='error');
  assert.equal(failed.failed,1);await pause(100);assert.equal(calls,1);
  await f.reopen();await pause(100);assert.equal(f.service.getJob().id,failed.id);assert.equal(f.service.getJob().status,'error');
  const pendingModel=f.library.listModels({scope:'components'}).items.find(item=>item.path===pending);assert.equal(pendingModel.hashStatus,'error');
  await f.library.scanSource(source.id);await f.library.waitForScan(source.id);
  const recovered=await until(()=>f.service.getJob(),job=>job?.id!==failed.id&&job?.status==='complete');
  assert.equal(recovered.total,1);assert.equal(f.library.getModel(pendingModel.id).hash,sha(await fs.readFile(pending)));
});

test('removing missing records or a source skips obsolete automatic queue entries without failing the job',async t=>{
  const f=await fixture(t),file=await f.file('keep/vae/existing.pt'),other=path.join(f.root,'other','vae');await fs.mkdir(other,{recursive:true});
  await f.call('/sources',{folders:[{path:path.dirname(file),kind:'vae'},{path:other,kind:'vae'}]});await f.done();
  const keepSource=f.library.listSources().find(source=>source.path===path.dirname(file)),otherSource=f.library.listSources().find(source=>source.path===other);
  const canStart=f.library.canStartBackgroundHash;f.library.canStartBackgroundHash=()=>false;
  const deleted=await f.file('keep/vae/deleted.pt'),unregistered=await f.file('other/vae/unregistered.pt');
  for(const source of [keepSource,otherSource]){await f.library.scanSource(source.id);await f.library.waitForScan(source.id);}
  await until(()=>f.service.getJob(),job=>job?.origin==='automatic'&&job.status==='running'&&job.total===2);
  const removedModel=f.library.listModels({scope:'components'}).items.find(item=>item.path===deleted);
  await fs.unlink(deleted);await f.library.scanSource(keepSource.id);await f.library.waitForScan(keepSource.id);
  await f.library.removeModelRecord(removedModel.id);await f.library.removeSource(otherSource.id);
  f.library.canStartBackgroundHash=canStart;const complete=await f.done();
  assert.equal(complete.status,'complete');assert.equal(complete.failed,0);assert.equal(complete.completed,2);
  assert.equal(f.library.getModel(removedModel.id),null);assert.equal(f.library.listModels({scope:'components'}).total,1);
  assert.equal((await fs.stat(unregistered)).size,256,'Removing a registration never deletes its file');
});

test('HTTP Comfy registration activates Components before any settings GET and removal never resets it',async t=>{
  const root=await fs.realpath(await fs.mkdtemp(path.join(tmpdir(),'awiw-components-http-')));let app=await createApp({dataDir:root});
  t.after(async()=>{await app.close();const temporary=await fs.realpath(tmpdir());assert.ok(root.startsWith(temporary+path.sep));await fs.rm(root,{recursive:true,force:true});});
  await listenForFetch(app.server);const base='http://127.0.0.1:'+app.server.address().port;
  const request=async(route,method='GET',body)=>{const response=await fetch(base+route,{method,headers:{'Content-Type':'application/json','X-AWIW-Request':'1'},body:body?JSON.stringify(body):undefined});return{status:response.status,data:await response.json()};};
  const added=await request('/api/comfy/environments','POST',{name:'Registered only',url:'http://127.0.0.1:18189'});assert.equal(added.status,201);
  assert.equal((await request('/api/comfy/environments/'+added.data.id,'DELETE')).status,200);
  const settings=await request('/api/components/settings');assert.equal(settings.status,200);assert.equal(settings.data.activated,true);assert.equal(settings.data.visible,true);assert.equal(app.library.listSources().length,0);
  assert.equal((await request('/api/components')).data.total,0);
  await app.close();app=await createApp({dataDir:root});assert.equal(app.components.settings().visible,true);assert.equal(app.library.listSources().length,0);
});
