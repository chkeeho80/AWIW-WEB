import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createImageComposer } from '../src/composer-image.js';
import { composerExecutionRequest, newComposerEnvironment, retainComposerEnvironment } from '../src/composer-execution-environment.js';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyExecutionAdapter } from '../backend/comfy-execution-adapter.mjs';
import { createExecutionEnvironmentManager } from '../backend/execution-environments.mjs';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const binding = (id, identity = id) => ({ adapterId:'comfy', environmentId:id, registryId:'comfy:'+id, identity,
  ownership:'external', profileRevision:'one', profile:{version:'one'} });
const row = (id, extra = {}) => ({ id, executionBinding:binding(id), ...extra });
async function until(check) { for(let n=0;n<200;n++){ if(check())return; await pause(5); } assert.fail('The bound Composer did not settle.'); }

test('idle authoring selects the explicit current default and keeps its draft when the old installation disappears', () => {
  const state = { environmentId:'old', executionBinding:binding('old'), draft:{prompt:'Keep this draft'}, environments:[row('old',{defaultForNewWork:false}),row('new',{defaultForNewWork:true})] };
  assert.equal(retainComposerEnvironment(state),true);
  assert.equal(state.environmentId,'new');assert.deepEqual(state.executionBinding,binding('new'));
  assert.equal(newComposerEnvironment(state.environments,state.environmentId).environmentId,'new');
  state.environments=[row('new',{defaultForNewWork:true})];
  assert.equal(retainComposerEnvironment(state),true);assert.equal(state.environmentId,'new');
  assert.deepEqual(state.draft,{prompt:'Keep this draft'});
  const request=composerExecutionRequest(state,{settings:{prompt:'Keep this draft'}});
  request.executionBinding.profile.version='caller edit';
  assert.equal(state.executionBinding.profile.version,'one');
});

test('same-registration replacement refreshes the next execution binding while authoring survives',()=>{
  const state={environmentId:'engine',executionBinding:binding('engine','old-installation'),draft:{prompt:'Keep this draft'},environments:[row('engine',{defaultForNewWork:true,executionBinding:binding('engine','replacement')})]};
  assert.equal(retainComposerEnvironment(state),true);assert.equal(state.executionBinding.identity,'replacement');assert.equal(state.draft.prompt,'Keep this draft');
});

test('new execution prefers the observed running engine over a stopped saved default',()=>{
  const rows=[row('saved',{defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline',connection:'connected'}),row('running',{defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready'})];
  const state={environmentId:'saved',executionBinding:binding('saved'),environments:rows,draft:{prompt:'Keep my authoring'},jobEnvironments:{earlier:'saved'}};
  assert.equal(retainComposerEnvironment(state),true);assert.equal(state.environmentId,'running');assert.deepEqual(state.executionBinding,binding('running'));
  assert.deepEqual(state.draft,{prompt:'Keep my authoring'});assert.deepEqual(state.jobEnvironments,{earlier:'saved'});assert.equal(rows[0].defaultForNewWork,true);
  const busy={...state,environmentId:'saved',executionBinding:binding('saved')};
  assert.equal(retainComposerEnvironment(busy,{busy:true}),true);assert.equal(busy.environmentId,'saved');assert.deepEqual(busy.executionBinding,binding('saved'));
});

test('runtime availability is authoritative while older connected rows remain supported',()=>{
  const rows=[row('saved',{defaultForNewWork:true,runtimeState:'offline',connection:'connected'}),row('running',{defaultForNewWork:false,runtimeState:'ready'})];
  assert.equal(newComposerEnvironment(rows,'saved').environmentId,'running');
  rows[1].runtimeState='offline';assert.equal(newComposerEnvironment(rows,'running').environmentId,'saved');
  delete rows[1].runtimeState;rows[1].connection='connected';assert.equal(newComposerEnvironment(rows,'saved').environmentId,'running');
  rows[0].runtimeState='ready';assert.equal(newComposerEnvironment(rows,'running').environmentId,'saved');
  rows[1].currentForNewWork=true;assert.equal(newComposerEnvironment(rows,'saved').environmentId,'running');
});

test('submitted work freezes its original owner until it finishes even if the current default or installation changes',()=>{
  const original=binding('old','admitted-original'),state={environmentId:'old',executionBinding:structuredClone(original),environments:[row('old',{defaultForNewWork:false,executionBinding:binding('old','replacement')}),row('new',{defaultForNewWork:true})]};
  assert.equal(retainComposerEnvironment(state,{busy:true}),true);assert.equal(state.environmentId,'old');assert.deepEqual(state.executionBinding,original);
  state.environments=[row('new',{defaultForNewWork:true})];
  assert.equal(retainComposerEnvironment(state,{busy:true}),false);assert.equal(state.environmentId,'old');assert.deepEqual(state.executionBinding,original);
  assert.equal(retainComposerEnvironment(state),true);assert.equal(state.environmentId,'new');assert.deepEqual(state.executionBinding,binding('new'));
});

test('a missing explicit default never falls back to an arbitrary surviving engine or the stored draft target',()=>{
  const rows=[row('surviving',{defaultForNewWork:false}),row('old',{defaultForNewWork:false})];
  assert.throws(()=>newComposerEnvironment(rows,'old'),{code:'execution_default_unavailable'});
  const state={environmentId:'old',executionBinding:binding('old'),draft:{prompt:'Keep'},environments:rows};
  assert.throws(()=>retainComposerEnvironment(state),{code:'execution_default_unavailable'});
  assert.equal(state.environmentId,'old');assert.equal(state.draft.prompt,'Keep');
  state.environments=[];assert.equal(retainComposerEnvironment(state),false);assert.equal(state.environmentId,'');assert.equal(state.executionBinding,null);assert.equal(state.draft.prompt,'Keep');
});

test('native submission rechecks its admitted installation after the final schema await and before prompt POST', async t => {
  const parent=join(dirname(fileURLToPath(import.meta.url)),'..','.development','test-data');await mkdir(parent,{recursive:true});
  const directory=await mkdtemp(join(parent,'composer-bind-final-')),source=join(directory,'source'),preserved=join(directory,'preserved');await mkdir(source);
  await writeFile(join(source,'python.exe'),'Fixture metadata only.');await writeFile(join(source,'keep.txt'),'Original material.');
  let ready,release,posted=0;const reached=new Promise(resolve=>{ready=resolve;});
  const schema={Fixture:{input:{required:{text:['STRING']}},output:[]}};
  const server=createServer(async(req,res)=>{res.setHeader('Content-Type','application/json');
    if(req.url==='/object_info'){ready();await new Promise(resolve=>{release=resolve;});return res.end(JSON.stringify(schema));}
    if(req.url==='/system_stats')return res.end(JSON.stringify({system:{comfyui_version:'fixture'},devices:[]}));
    if(req.url==='/queue')return res.end(JSON.stringify({queue_pending:[],queue_running:[]}));
    if(req.url==='/prompt'){posted++;return res.end(JSON.stringify({prompt_id:'never-submit'}));}res.statusCode=404;res.end('{}');
  });await listenForFetch(server);
  const comfy=await createComfyService({dataDir:join(directory,'data'),setupInstallationInspector:async({path,python})=>({root:path,python:{exists:true,path:python}})});
  const manager=await createExecutionEnvironmentManager({dataDir:join(directory,'data'),adapters:{comfy:createComfyExecutionAdapter({comfy})}});comfy.attachExecutionManager(manager);
  t.after(async()=>{release?.();await comfy.close();await manager.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));const path=relative(parent,directory);assert.ok(path.startsWith('composer-bind-')&&!path.includes('..'));await rm(directory,{recursive:true,force:true});});
  const environment=(await comfy.environments.registerLocal({root:source,python:join(source,'python.exe'),port:server.address().port,name:'Fixture'})).item;
  await manager.refresh();const savedBinding=await manager.bindNewWork({adapterId:'comfy',environmentId:environment.id});
  const submission=comfy.handle({method:'POST',path:`/api/comfy/environments/${environment.id}/submit`,body:{executionBinding:savedBinding,workflow:{'1':{class_type:'Fixture',inputs:{text:'Keep this work'}}}}});
  const rejected=assert.rejects(submission,{code:'execution_binding_changed',statusCode:409});
  await reached;await rename(source,preserved);await mkdir(source);await writeFile(join(source,'python.exe'),'Replacement fixture metadata.');release();await rejected;
  assert.equal(posted,0);assert.equal(comfy.activityJobs().filter(job=>job.promptId).length,0);
  const operations=(await manager.listOperations({reconcile:false})).items;assert.equal(operations.length,1);assert.equal(operations[0].phase,'released');assert.equal(operations[0].outcome.status,'failed');assert.equal(operations[0].owner,undefined);
  assert.equal(await readFile(join(preserved,'keep.txt'),'utf8'),'Original material.');
});

test('actual Image Composer refreshes its selected installation before submitting a preserved draft', async t => {
  const parent=join(dirname(fileURLToPath(import.meta.url)),'..','.development','test-data'); await mkdir(parent,{recursive:true});
  const directory=await mkdtemp(join(parent,'composer-bind-')), dataDir=join(directory,'data'), source=join(directory,'source'), replacement=join(directory,'replacement');
  for(const folder of [source,replacement]){await mkdir(folder);await writeFile(join(folder,'python.exe'),'Fixture metadata only.');await writeFile(join(folder,'keep.txt'),'Original material.');}
  const comfy=await createComfyService({dataDir,setupInstallationInspector:async ({path,python})=>({root:path,python:{exists:true,path:python}})});
  const manager=await createExecutionEnvironmentManager({dataDir,adapters:{comfy:createComfyExecutionAdapter({comfy})}});
  comfy.attachExecutionManager(manager);
  const first=(await comfy.environments.registerLocal({root:source,python:join(source,'python.exe'),port:65421,name:'Fixture engine'})).item;
  await manager.refresh();
  const initialBinding=await manager.bindNewWork({adapterId:'comfy',environmentId:first.id});
  const dom=new JSDOM('<main></main>',{url:'http://localhost/',pretendToBeVisual:true}), old=new Map();
  const canvas=installEditorCanvas(dom.window);
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){old.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const saved=new Map([['awiw.composer.image.v1',JSON.stringify({environmentId:first.id,executionBinding:initialBinding,draft:{recipeId:'sdxl-checkpoint',modelName:'fixture.safetensors',prompt:'A paper boat'}})]]), calls=[];let submittedJob=null;
  const recipe={id:'sdxl-checkpoint',name:'SDXL',available:true,modelSelection:true,modelChoices:['fixture.safetensors'],vaeChoices:[],supportsNegativePrompt:true,defaults:{width:1024,height:1024,steps:20,cfg:7,seed:0,sampler:'euler',scheduler:'normal'}};
  const fetcher=async (url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body});
    if(url.endsWith('/image/catalog'))return Response.json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:[]}});
    if(url.endsWith('/image/generate')){submittedJob={promptId:'mock-current-installation',environmentId:body.executionBinding.environmentId,executionBinding:body.executionBinding,status:'complete',files:[],settings:body.settings};return Response.json({job:submittedJob,settings:body.settings},{status:202});}
    if(url.endsWith('/image/jobs'))return Response.json({items:submittedJob?[submittedJob]:[]});
    if(url.endsWith('/image/jobs/mock-current-installation'))return Response.json(submittedJob);
    if(url.startsWith('/api/image/remix/'))return Response.json({models:[],groups:[],runs:[],activeRun:null});
    try { const result=await comfy.handle({method:options.method||'GET',path:url,body});assert.ok(result,url);return Response.json(result.data,{status:result.status||200}); }
    catch(error){return Response.json({error:{code:error.code,message:error.message}},{status:error.statusCode||500});}
  };
  const client=createImageComposer({fetcher,storage:{getItem:key=>saved.get(key),setItem:(key,value)=>saved.set(key,value)},pollMs:100000,loadEditorBitmap:canvas.loadBitmap});
  t.after(async()=>{client.unmount();dom.window.close();for(const[key,value]of old)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];await comfy.close();await manager.close();const path=relative(parent,directory);assert.ok(!isAbsolute(path)&&path.startsWith('composer-bind-')&&!path.includes('..'));await rm(directory,{recursive:true,force:true});});
  const host=document.querySelector('main');client.mount(host);
  await until(()=>host.querySelector('button[type=submit]')?.disabled===false);
  await comfy.environments.registerLocal({id:first.id,root:replacement,python:join(replacement,'python.exe'),port:65421,name:'Replacement engine'});
  await manager.refresh();
  const currentBinding=await manager.bindNewWork({adapterId:'comfy',environmentId:first.id});assert.notEqual(currentBinding.identity,initialBinding.identity);
  const beforeSubmit=calls.length;
  host.querySelector('.ci-form').dispatchEvent(new dom.window.Event('submit',{bubbles:true,cancelable:true}));
  try { await until(()=>calls.some(call=>call.url.endsWith('/image/generate'))&&host.querySelector('button[type=submit]')?.disabled===false); }
  catch(error){assert.fail(JSON.stringify({message:error.message,calls:calls.map(item=>item.url),text:host.textContent,invalid:[...host.querySelectorAll(':invalid')].map(item=>({name:item.name,value:item.value}))}));}
  const request=calls.find(call=>call.url.endsWith('/image/generate')).body;
  assert.deepEqual(request.executionBinding,currentBinding);
  assert.equal(request.settings.prompt,'A paper boat');
  const admissionCalls=calls.slice(beforeSubmit),generateIndex=admissionCalls.findIndex(call=>call.url.endsWith('/image/generate'));
  assert.ok(admissionCalls.slice(0,generateIndex).some(call=>call.url==='/api/comfy/environments'));
  assert.ok(admissionCalls.slice(0,generateIndex).some(call=>call.url.endsWith('/image/catalog')));
  assert.equal(comfy.activityJobs().filter(job=>job.promptId).length,0);
  assert.deepEqual((await manager.listOperations({reconcile:false})).items,[]);
  assert.deepEqual(JSON.parse(saved.get('awiw.composer.image.v1')).executionBinding,currentBinding);
  assert.equal(JSON.parse(saved.get('awiw.composer.image.v1')).draft.prompt,'A paper boat');
  host.querySelector('[data-ci-action=refresh]').click();
  await until(()=>!host.querySelector('[data-ci-action=refresh]').disabled&&host.querySelector('button[type=submit]')?.disabled===false);
  assert.ok(!host.textContent.includes('different installation'));assert.deepEqual(JSON.parse(saved.get('awiw.composer.image.v1')).executionBinding,currentBinding);
  assert.equal(await readFile(join(source,'keep.txt'),'utf8'),'Original material.');
});
