import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiService } from '../backend/civitai.mjs';
import { createLibrary } from '../backend/library.mjs';
import { validateDownloadRouting, validateDownloadPath, inspectDownloadDirectory, assertDownloadDirectory, createDownloadDirectory, routeDownload, downloadRegistrationRoot } from '../backend/download-routing.mjs';

const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const header = Buffer.from(JSON.stringify({__metadata__:{ss_network_module:'networks.lora',ss_base_model_version:'Krea 2'},weight:{dtype:'F16',shape:[1],data_offsets:[0,2]}}));
const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
const bytes = Buffer.concat([length,header,Buffer.alloc(2)]), sha = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const emptyRouting = () => ({defaultPath:'',kinds:{},categories:{}});
async function until(read, predicate) { for(let attempt=0;attempt<1000;attempt++){const result=read();if(predicate(result))return result;await pause(5);}throw new Error('Fixture operation did not finish'); }
async function fixture(t,{real=false}={}) {
  const temp=await fs.mkdtemp(path.join(tmpdir(),'awiw-download-routing-')),dataDir=path.join(temp,'data');
  const state={sources:[],scans:[],calls:[],type:'LORA',baseModel:'Krea 2',fileType:'Model',filename:'model.safetensors'};
  const library=real?await createLibrary({dataDir}):{
    listSources:()=>state.sources,listModels:()=>({items:[],total:0}),
    addSource:async(folder,{autoSync})=>{const existing=state.sources.find(source=>source.path===folder);if(existing)return existing;const source={id:'source-'+state.sources.length,path:folder,civitaiAutoSync:autoSync};state.sources.push(source);return source;},
    scanSource:async(id,options)=>{state.scans.push({id,...options});},
  };
  const raw=()=>({id:11,modelId:10,name:'Fixture version',baseModel:state.baseModel,files:[{id:12,name:state.filename,type:state.fileType,metadata:{format:'SafeTensor'},hashes:{SHA256:sha}},{id:13,name:'companion.vae.safetensors',type:'VAE',metadata:{format:'SafeTensor'},hashes:{SHA256:sha}}],images:[]});
  const fetchImpl=async url=>{
    state.calls.push(url);
    if(url.includes('/api/v1/model-versions/'))return Response.json(raw());
    if(url.includes('/api/v1/models/10'))return Response.json({id:10,name:'Fixture model',type:state.type});
    if(url.includes('/api/download/models/')){if(state.onTransfer)await state.onTransfer();return new Response(bytes,{headers:{'content-length':String(bytes.length)}});}
    return new Response('{}',{status:404});
  };
  let service=await createCivitaiService({dataDir,library,fetchImpl}),closed=false;
  const call=(route,body={})=>service.handle({method:'POST',path:'/api/civitai'+route,body});
  const finish=id=>until(()=>service.jobs().find(job=>job.id===id),job=>job&&!['queued','running'].includes(job.status));
  const close=async()=>{if(!closed){await service.close();closed=true;}};
  t.after(async()=>{await close();await library.close?.();assert.ok(path.relative(tmpdir(),temp).startsWith('awiw-download-routing-'));await fs.rm(temp,{recursive:true,force:true});});
  return {temp,dataDir,state,library,call,finish,close,get service(){return service;},async reopen(){await close();service=await createCivitaiService({dataDir,library,fetchImpl});closed=false;}};
}

test('download routing honors exact category then kind then default, with central Other and manual source override',()=>{
  const root=path.join(tmpdir(),'routing-root'),kind=path.join(tmpdir(),'routing-loras'),exact=path.join(tmpdir(),'routing-krea'),manual=path.join(tmpdir(),'routing-manual');
  const args={version:{id:11,type:'LORA',baseModel:'Krea 2'},file:{id:12,name:'anything.safetensors',type:'Model'},fallbackPath:root,sources:[{id:'manual',path:manual}],routing:emptyRouting()};
  assert.deepEqual(routeDownload(args),{versionId:11,fileId:12,group:'loras',family:'KR2',rule:'default',directory:path.join(root,'LoRA','KR2'),filename:'anything.safetensors',path:path.join(root,'LoRA','KR2','anything.safetensors'),registrationRoot:root});
  args.routing.kinds.loras=kind;assert.equal(routeDownload(args).directory,path.join(kind,'KR2'));assert.equal(routeDownload(args).rule,'kind');
  args.routing.categories['loras:KR2']=exact;assert.equal(routeDownload(args).directory,exact);assert.equal(routeDownload(args).rule,'category');
  assert.equal(routeDownload({...args,sourceId:'manual'}).directory,manual);assert.equal(routeDownload({...args,sourceId:'manual'}).rule,'manual');
  args.version.baseModel='Unrecognized future family';assert.equal(routeDownload(args).directory,path.join(root,'Other'));
  args.routing.kinds.other=exact;assert.equal(routeDownload(args).directory,exact);
  args.version={id:11,type:'Checkpoint',baseModel:'Pony'};assert.equal(routeDownload(args).directory,path.join(root,'Checkpoints','PONY'));
  args.version={id:11,type:'Checkpoint',baseModel:'Flux.1 D'};assert.equal(routeDownload(args).directory,path.join(root,'Diffusion','F1D'));
  args.file.type='VAE';assert.deepEqual([routeDownload(args).group,routeDownload(args).family],['other','OTHER']);
});

test('routing validates known keys and bounded absolute paths without normalizing traversal into acceptance',()=>{
  const folder=path.join(tmpdir(),'routing-valid');
  for(const invalid of [null,[],{defaultPath:null},{defaultPath:4},{kinds:[]},{categories:null},{categories:null,unexpected:folder},{kinds:{LoRA:folder}},{categories:{'loras:OTHER':folder}},{categories:{'other:KR2':folder}},{categories:{'loras:KR2':42}},{defaultPath:'relative'},{defaultPath:folder+path.sep+'..'+path.sep+'outside'},{defaultPath:folder+'\u0000'},{defaultPath:folder+'x'.repeat(4097)},{defaultPath:path.join(folder,'CON')},{defaultPath:path.join(folder,'bad:stream')}])assert.throws(()=>validateDownloadRouting(invalid));
  assert.throws(()=>validateDownloadPath('\\\\?\\C:\\models'));
  assert.deepEqual(validateDownloadRouting({defaultPath:'',kinds:{loras:''},categories:{'loras:KR2':''}}),emptyRouting());
});

test('saving routes is atomic, creates no folders, survives reload and only migrates the explicitly saved legacy source',async t=>{
  const f=await fixture(t),unrelated=path.join(f.temp,'unrelated'),legacy=path.join(f.temp,'legacy'),custom=path.join(f.temp,'custom');
  await fs.mkdir(unrelated);await fs.mkdir(legacy);f.state.sources.push({id:'unrelated',path:unrelated},{id:'legacy',path:legacy});
  assert.equal(f.service.settings().downloadDefaultPath,path.join(f.dataDir,'downloads'));
  await f.call('/settings',{downloadSourceId:'legacy'});assert.equal(f.service.settings().downloadDefaultPath,legacy);
  const routing={defaultPath:custom,kinds:{loras:path.join(f.temp,'kind')},categories:{'loras:KR2':path.join(f.temp,'category')}};
  await f.call('/settings',{downloadRouting:routing});assert.deepEqual(f.service.settings().downloadRouting,routing);
  for(const folder of [custom,...Object.values(routing.kinds),...Object.values(routing.categories)])await assert.rejects(fs.stat(folder),{code:'ENOENT'});
  await assert.rejects(f.call('/settings',{apiKey:'must-not-be-saved',mediaEnabled:false,downloadRouting:{...routing,categories:{'invalid:key':custom}}}));
  assert.equal(f.service.settings().configured,false);assert.equal(f.service.settings().mediaEnabled,true);assert.deepEqual(f.service.settings().downloadRouting,routing);
  await f.reopen();assert.deepEqual(f.service.settings().downloadRouting,routing);
  await f.call('/settings',{downloadRouting:emptyRouting()});await f.reopen();assert.equal(f.service.settings().downloadDefaultPath,path.join(f.dataDir,'downloads'));assert.equal(f.service.settings().downloadFallbackPath,path.join(f.dataDir,'downloads'));
});

test('download location notice defaults on and persists explicit choices without changing routes or credentials',async t=>{
  const f=await fixture(t);
  const initial=(await f.service.handle({method:'GET',path:'/api/civitai/settings'})).data;
  assert.equal(initial.showDownloadLocationNotice,true);
  assert.equal(initial.downloadDefaultPath,path.join(f.dataDir,'downloads'));
  const routing={...emptyRouting(),defaultPath:path.join(f.temp,'chosen-root'),categories:{'loras:KR2':path.join(f.temp,'chosen-krea')}};
  await f.call('/settings',{apiKey:'notice-fixture-secret',downloadRouting:routing,mediaEnabled:false});
  const saved=(await f.call('/settings',{showDownloadLocationNotice:false})).data;
  assert.equal(saved.showDownloadLocationNotice,false);assert.deepEqual(saved.downloadRouting,routing);assert.equal(saved.mediaEnabled,false);assert.equal(await f.service.tokenProvider(),'notice-fixture-secret');
  await f.reopen();assert.equal(f.service.settings().showDownloadLocationNotice,false);assert.deepEqual(f.service.settings().downloadRouting,routing);assert.equal(await f.service.tokenProvider(),'notice-fixture-secret');
  await f.call('/settings',{showDownloadLocationNotice:true});await f.reopen();assert.equal(f.service.settings().showDownloadLocationNotice,true);assert.deepEqual(f.service.settings().downloadRouting,routing);
  assert.equal(f.service.jobs().length,0);assert.equal(f.state.sources.length,0);assert.equal(f.state.calls.length,0);
  await assert.rejects(fs.stat(routing.defaultPath),{code:'ENOENT'});
});

test('invalid notice preferences and mixed invalid settings cannot partially change saved settings',async t=>{
  const f=await fixture(t),routing={...emptyRouting(),defaultPath:path.join(f.temp,'unchanged')};
  await f.call('/settings',{apiKey:'original-secret',downloadRouting:routing,showDownloadLocationNotice:false});
  for(const value of [null,'false',0,1,[],{}]){
    await assert.rejects(f.call('/settings',{showDownloadLocationNotice:value,apiKey:'must-not-persist',mediaEnabled:false,downloadRouting:emptyRouting()}),error=>error.statusCode===400&&/notice/.test(error.message));
    assert.equal(f.service.settings().showDownloadLocationNotice,false);assert.equal(f.service.settings().mediaEnabled,true);assert.deepEqual(f.service.settings().downloadRouting,routing);assert.equal(await f.service.tokenProvider(),'original-secret');
  }
  await assert.rejects(f.call('/settings',{showDownloadLocationNotice:true,apiKey:'must-not-persist',downloadRouting:{defaultPath:'relative'}}),error=>error.statusCode===400);
  await f.reopen();assert.equal(f.service.settings().showDownloadLocationNotice,false);assert.deepEqual(f.service.settings().downloadRouting,routing);assert.equal(await f.service.tokenProvider(),'original-secret');
});

test('only a stored boolean false disables the download location notice',async t=>{
  const f=await fixture(t);
  for(const value of [null,'false',0,{},false]){
    await f.close();
    const db=new DatabaseSync(path.join(f.dataDir,'civitai.sqlite3'));db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run('showDownloadLocationNotice',JSON.stringify(value));db.close();
    await f.reopen();assert.equal(f.service.settings().showDownloadLocationNotice,value!==false);
  }
});

test('persisted routing is schema-checked again when the service opens',async t=>{
  const f=await fixture(t);await f.close();
  const db=new DatabaseSync(path.join(f.dataDir,'civitai.sqlite3'));db.prepare('INSERT INTO settings(key,value) VALUES(?,?)').run('downloadRouting',JSON.stringify({defaultPath:'relative/unsafe',kinds:{},categories:{}}));db.close();
  await assert.rejects(createCivitaiService({dataDir:f.dataDir,library:f.library}),/absolute/);
});

test('planning uses cached metadata, resolves the selected file, and creates neither directories nor sources nor jobs',async t=>{
  const f=await fixture(t),first=(await f.call('/download/plan',{versionId:11,fileId:12})).data;
  assert.equal(first.directory,path.join(f.dataDir,'downloads','LoRA','KR2'));assert.equal(first.sourceId,undefined);assert.equal(first.rule,'default');assert.equal(f.service.jobs().length,0);assert.equal(f.state.sources.length,0);
  const count=f.state.calls.length;assert.ok(count>0);
  assert.deepEqual((await f.call('/download/plan',{versionId:11,fileId:12})).data,first);assert.equal(f.state.calls.length,count);
  const companion=(await f.call('/download/plan',{versionId:11,fileId:13})).data;assert.equal(companion.group,'other');assert.equal(companion.directory,path.join(f.dataDir,'downloads','Other'));
  await assert.rejects(f.call('/download/plan',{versionId:11,fileId:999}),/no longer belongs/);
  await assert.rejects(fs.stat(path.join(f.dataDir,'downloads')),{code:'ENOENT'});
});

test('fresh metadata and routing changes reject a stale reviewed destination before creating a folder or transferring bytes',async t=>{
  const f=await fixture(t),plan=(await f.call('/download/plan',{versionId:11,fileId:12})).data;
  f.state.baseModel='Pony';let job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:plan.path})).data;
  assert.match((await f.finish(job.id)).error,/destination changed/);assert.equal(f.state.calls.some(url=>url.includes('/api/download/')),false);assert.equal(f.state.sources.length,0);await assert.rejects(fs.stat(path.join(f.dataDir,'downloads')),{code:'ENOENT'});
  const current=(await f.call('/download/plan',{versionId:11,fileId:12})).data;
  const custom=path.join(f.temp,'new-downloads');await f.call('/settings',{downloadRouting:{...emptyRouting(),defaultPath:custom}});
  job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:current.path})).data;assert.match((await f.finish(job.id)).error,/destination changed/);await assert.rejects(fs.stat(custom),{code:'ENOENT'});assert.equal(f.state.calls.some(url=>url.includes('/api/download/')),false);
});

test('an automatic download registers its chosen root once with auto sync and scans only completed targets into Assets',async t=>{
  const f=await fixture(t,{real:true}),plan=(await f.call('/download/plan',{versionId:11,fileId:12})).data;
  const job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:plan.path})).data,result=await f.finish(job.id);assert.equal(result.status,'complete',result.error);assert.deepEqual(await fs.readFile(plan.path),bytes);
  const source=f.library.listSources()[0];assert.equal(source.path,path.join(f.dataDir,'downloads'));assert.equal(source.civitaiAutoSync,true);
  await until(()=>f.library.listModels().total,total=>total===1);assert.equal(f.library.listModels().items[0].path,plan.path);assert.equal(f.library.listSources()[0].progress.scope,'changes');
  await f.service.waitForSourceSync();f.state.filename='second.safetensors';
  const second=(await f.call('/download',{versionId:11,fileId:12})).data;assert.equal((await f.finish(second.id)).status,'complete');
  await until(()=>f.library.listModels().total,total=>total===2);assert.equal(f.library.listSources().length,1);
});

test('routing reuses a covering source and an explicit manual source remains its exact root',async t=>{
  const f=await fixture(t),covering=path.join(f.temp,'registered');await fs.mkdir(covering);f.state.sources.push({id:'covering',path:covering});
  await f.call('/settings',{downloadRouting:{...emptyRouting(),defaultPath:path.join(covering,'downloads')}});
  const plan=(await f.call('/download/plan',{versionId:11,fileId:12})).data;assert.equal(plan.sourceId,'covering');
  const job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:plan.path})).data;assert.equal((await f.finish(job.id)).status,'complete');assert.equal(f.state.sources.length,1);assert.deepEqual(f.state.scans,[{id:'covering',paths:[plan.path]}]);
  const manual=(await f.call('/download/plan',{versionId:11,fileId:12,sourceId:'covering'})).data;assert.equal(manual.directory,covering);assert.equal(manual.rule,'manual');
});

test('registration avoids duplicate overlapping sources on other branches',()=>{
  const root=path.join(tmpdir(),'routing-register'),directory=path.join(root,'LoRA','KR2'),plan={directory,registrationRoot:root};
  assert.deepEqual(downloadRegistrationRoot(plan,[{id:'checkpoints',path:path.join(root,'Checkpoints')}]),{path:path.join(root,'LoRA')});
  assert.deepEqual(downloadRegistrationRoot(plan,[{id:'loras',path:path.join(root,'LoRA')}]),{source:{id:'loras',path:path.join(root,'LoRA')}});
  assert.throws(()=>downloadRegistrationRoot(plan,[{id:'nested',path:path.join(directory,'nested')}]),/overlaps/);
});

test('path snapshots reject replaced folders and links before creating descendant directories',async t=>{
  const f=await fixture(t),root=path.join(f.temp,'destination'),outside=path.join(f.temp,'outside');await fs.mkdir(root);await fs.mkdir(outside);
  const snapshot=await inspectDownloadDirectory(path.join(root,'LoRA','KR2'));
  await fs.rename(root,root+'-old');await fs.mkdir(root);
  await assert.rejects(assertDownloadDirectory(snapshot),/folder changed/);await assert.rejects(createDownloadDirectory(snapshot),/folder changed/);assert.deepEqual(await fs.readdir(root),[]);
  const link=path.join(f.temp,'linked');try{await fs.symlink(outside,link,process.platform==='win32'?'junction':'dir');}catch(error){if(['EPERM','EACCES','ENOTSUP'].includes(error.code)){t.diagnostic('Directory links are unavailable in this environment.');return;}throw error;}
  await assert.rejects(f.call('/settings',{downloadRouting:{...emptyRouting(),defaultPath:link}}),/symbolic links or junctions/);
  await assert.rejects(inspectDownloadDirectory(path.join(link,'new')),/symbolic links or junctions/);assert.deepEqual(await fs.readdir(outside),[]);
});

test('a reviewed directory replaced before execution fails without transfer, and a transfer-time replacement never publishes',async t=>{
  const f=await fixture(t),root=path.join(f.temp,'reviewed');await fs.mkdir(root);await f.call('/settings',{downloadRouting:{...emptyRouting(),defaultPath:root}});
  const plan=(await f.call('/download/plan',{versionId:11,fileId:12})).data;
  await fs.rename(root,root+'-old');await fs.mkdir(root);
  let job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:plan.path})).data;assert.match((await f.finish(job.id)).error,/folder changed/);assert.equal(f.state.calls.some(url=>url.includes('/api/download/')),false);assert.deepEqual(await fs.readdir(root),[]);
  await f.call('/download/plan',{versionId:11,fileId:12});
  f.state.onTransfer=async()=>{const folder=path.join(root,'LoRA','KR2');await fs.rename(folder,folder+'-old');await fs.mkdir(folder);};
  job=(await f.call('/download',{versionId:11,fileId:12,expectedDestination:plan.path})).data;assert.match((await f.finish(job.id)).error,/folder changed/);assert.deepEqual(await fs.readdir(path.dirname(plan.path)),[]);assert.deepEqual(await fs.readdir(path.dirname(plan.path)+'-old'),[]);
});
