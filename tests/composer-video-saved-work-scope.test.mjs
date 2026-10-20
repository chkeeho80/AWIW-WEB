import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoComposer } from '../src/composer-video.js';
import { inspectVideoCatalog } from '../backend/comfy-video-workflow.mjs';
import { h3RefFixtureSchemas } from './helpers/comfy-video-h3-ref-fixture.mjs';

const storageKey='awiw.composer.video.v1';
const binding=id=>({adapterId:'comfy',registryId:'comfy:'+id,environmentId:id,identity:'installation-'+id});
async function until(check,message='Saved video work did not settle'){
  for(let index=0;index<240;index++){if(check())return;await pause(10);}assert.fail(typeof message==='function'?message():message);
}
function serverFixture(){
  const catalog=inspectVideoCatalog({schemas:h3RefFixtureSchemas()}),fl=catalog.recipes.find(item=>item.id==='minimax-h3'),ref=catalog.recipes.find(item=>item.id==='minimax-h3-ref2va');
  const work=(id,owner,name,reference=false)=>({id,environmentId:owner,name,revision:1,saveKind:'manual',savedAt:'2026-10-17T10:00:00Z',deletedAt:null,autoReleaseMemory:true,
    scenes:[{id:'scene-'+id,name:'Scene 1',settings:{...structuredClone((reference?ref:fl).defaults),recipeId:reference?ref.id:fl.id,mode:reference?'reference':'text',generateAudio:false,
      prompt:reference?'<Picture 1> moves beside <Picture 2>.':'Existing work A prompt',...(reference?{referenceSourceIds:['saved-character','saved-scene'],refImageSize:'max',guideSourceId:'saved-guide'}:{})},
      random:false,continuation:null,selectedCandidateId:'',trimStart:0,trimEnd:null,candidates:[]}],clips:[],timeline:[],clipNames:[],hiddenJobIds:[],audioTrack:null,run:null,exports:[]});
  const projects=[work('work-a','env-a','Work saved in A'),work('work-b','env-b','Reference work saved in B',true)];
  return {catalog,projects,calls:[],failLoad:new Set(),environments:[
    {id:'env-a',name:'Current engine A',defaultForNewWork:true,currentForNewWork:true,runtimeState:'ready',connection:'connected',executionBinding:binding('env-a')},
    {id:'env-b',name:'Original owner B',defaultForNewWork:false,currentForNewWork:false,runtimeState:'ready',connection:'connected',executionBinding:binding('env-b')},
  ]};
}
function savedClient(server,owner,projectId){
  const project=server.projects.find(item=>item.id===projectId),saved={environmentId:owner,generationEnvironmentId:'env-a',executionBinding:binding('env-a'),
    openedProjectIds:{[owner]:project?[project.id]:[]},projectRefs:project?{[owner]:{id:project.id,sceneId:project.scenes[0].id}}:{}};
  if(project)saved.draft=structuredClone(project.scenes[0].settings);
  return new Map([[storageKey,JSON.stringify(saved)]]);
}
async function browser(t,server,{store,label='client'}={}){
  const dom=new JSDOM('<main id="root"></main>',{url:'http://localhost:4173'}),originals={};
  for(const key of ['document','window','AbortController','DOMException','FileReader']){originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');this.dispatchEvent(new dom.window.Event('close'));};
  const root=dom.window.document.querySelector('#root'),messages=[];store ||=new Map();let stopped=false;
  const json=(value,status=200)=>Response.json(structuredClone(value),{status});
  const fetcher=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;server.calls.push({client:label,url,body,method:options.method||'GET'});
    if(url==='/api/comfy/environments')return json({items:server.environments});
    if(url==='/api/comfy/model-notices/minimax-h3')return json({id:'minimax-h3',version:'2026-10-05-v1',acknowledged:true,acknowledgedAt:'2026-10-17T00:00:00Z',licenseUrl:'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE',requestUrl:'https://platform.minimax.io/h3-license'});
    if(url==='/api/comfy/video/projects')return json({items:server.projects.filter(item=>!item.deletedAt).map(item=>({...item,environmentRegistered:server.environments.some(environment=>environment.id===item.environmentId)}))});
    const scoped=/^\/api\/comfy\/environments\/([^/]+)\/video\/(.*)$/.exec(url);
    if(!scoped)throw Error('Unexpected saved-work request '+url);
    const owner=decodeURIComponent(scoped[1]),route=scoped[2];
    if(route==='catalog')return json(server.catalog);
    if(route==='storage')return json({models:[],issues:[]});
    if(route==='jobs')return json({items:[]});
    if(route==='projects'||route==='projects?includeDeleted=true')return json({items:server.projects.filter(item=>item.environmentId===owner&&(route.includes('includeDeleted')||!item.deletedAt))});
    if(route==='sources')return json({id:body.sourceId,name:body.sourceId+'.png',width:864,height:480,url:`/api/comfy/environments/${owner}/video/sources/${body.sourceId}/file`});
    const match=/^projects\/([^/]+)(?:\/(save|delete|restore))?$/.exec(route);
    if(match){
      const project=server.projects.find(item=>item.id===match[1]&&item.environmentId===owner);
      if(!project)return json({error:{message:'Wrong project owner'}},404);
      if(!match[2])return server.failLoad.has(project.id)?json({error:{message:'Saved work could not be loaded'}},503):json(project);
      assert.equal(body.revision,project.revision,'Mutations must use the original project revision');
      if(match[2]==='save')Object.assign(project,body,{revision:project.revision+1});
      if(match[2]==='delete'||match[2]==='restore'){project.deletedAt=match[2]==='delete'?'2026-10-17T12:00:00Z':null;project.revision++;}
      return json(project);
    }
    throw Error('Unexpected saved-work operation '+url);
  };
  const client=createVideoComposer({fetcher,storage:{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)},pollMs:100000,toast:message=>messages.push(message)});
  const close=()=>{if(stopped)return;stopped=true;client.unmount();dom.window.close();for(const [key,value]of Object.entries(originals)){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}};
  t.after(close);client.mount(root);
  const ready=()=>root.querySelector('[data-cv-action=refresh]')?.disabled===false;
  await until(ready,()=>messages.join('; '));
  const click=(action,id)=>{const control=[...root.querySelectorAll(`[data-cv-action="${action}"]`)].find(item=>id===undefined||item.dataset.value===id);assert.ok(control,action+' '+(id||''));assert.equal(control.disabled,false);control.click();};
  const open=async()=>{click('open-projects');await until(()=>server.calls.some(call=>call.client===label&&call.url==='/api/comfy/video/projects')&&root.querySelectorAll('[data-cv-project-row]').length===server.projects.filter(item=>!item.deletedAt).length);};
  const rows=()=>[...root.querySelectorAll('[data-cv-project-row]')].map(row=>row.dataset.cvProjectRow).sort();
  return {client,dom,root,store,messages,close,click,open,rows,snapshot:()=>JSON.parse(store.get(storageKey)),
    inputPrompt(value){const field=root.querySelector('[data-cv-field=prompt]');assert.ok(field);field.value=value;field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));}};
}

test('independent browser stores list the same server-saved video work and open Ref2VA by its original owner while keeping current execution',async t=>{
  const server=serverFixture(),storeOne=savedClient(server,'env-b','work-b'),storeTwo=savedClient(server,'env-a');
  const first=await browser(t,server,{store:storeOne,label:'iab'});await first.open();const expected=first.rows();assert.deepEqual(expected,['work-a','work-b']);first.close();
  const second=await browser(t,server,{store:storeTwo,label:'chrome'});await second.open();assert.deepEqual(second.rows(),expected);assert.notEqual(storeOne,storeTwo);
  second.click('select-project','work-b');await until(()=>second.snapshot().environmentId==='env-b'&&second.root.querySelectorAll('.cv-reference-thumb > img').length===2,()=>second.messages.join('; '));
  assert.ok(server.calls.some(call=>call.client==='chrome'&&call.url==='/api/comfy/environments/env-b/video/projects/work-b'));
  assert.equal(second.snapshot().generationEnvironmentId,'env-a');assert.deepEqual(second.snapshot().executionBinding,binding('env-a'));
  assert.deepEqual(second.snapshot().draft.referenceSourceIds,['saved-character','saved-scene']);assert.equal(second.snapshot().draft.refImageSize,'max');assert.equal(second.snapshot().draft.guideSourceId,'saved-guide');
  assert.ok([...second.root.querySelectorAll('.cv-reference-thumb > img')].every(image=>image.getAttribute('src').startsWith('/api/comfy/environments/env-b/video/sources/')));
  assert.equal(server.calls.some(call=>/\/(generate|prompt)$/.test(call.url)),false);
});

test('Open saved work excludes deleted records and exposes no deleted-work management controls',async t=>{
  const server=serverFixture(),deleted=structuredClone(server.projects[1]);deleted.id='deleted-work';deleted.name='Previously deleted reference work';deleted.deletedAt='2026-10-17T09:00:00Z';server.projects.push(deleted);
  const f=await browser(t,server,{store:savedClient(server,'env-a')});await f.open();
  assert.deepEqual(f.rows(),['work-a','work-b']);assert.equal(f.root.querySelector('[data-cv-action=toggle-deleted-projects]'),null);
  assert.equal(f.root.querySelector('[data-cv-action=restore-project]'),null);assert.equal(f.root.textContent.includes('Previously deleted reference work'),false);
  assert.equal(server.calls.some(call=>call.url.includes('includeDeleted')||call.url.endsWith('/restore')),false);
  assert.equal(server.projects.find(item=>item.id==='deleted-work').deletedAt,'2026-10-17T09:00:00Z');
});

test('opening a saved work from another environment first flushes existing unsaved edits to their original owner',async t=>{
  const server=serverFixture(),f=await browser(t,server,{store:savedClient(server,'env-a','work-a')});
  await until(()=>f.root.querySelector('[data-cv-field=prompt]')?.value==='Existing work A prompt');f.inputPrompt('Keep this unsaved edit in A');
  await f.open();f.click('select-project','work-b');await until(()=>f.snapshot().environmentId==='env-b'&&f.root.querySelector('[data-cv-field=prompt]')?.value.includes('<Picture 1>'));
  const save=server.calls.findIndex(call=>call.url==='/api/comfy/environments/env-a/video/projects/work-a/save'&&call.body.scenes[0].settings.prompt==='Keep this unsaved edit in A');
  const load=server.calls.findIndex(call=>call.url==='/api/comfy/environments/env-b/video/projects/work-b');
  assert.ok(save>=0&&load>save,'Original owner A must receive the authored edit before B is opened');
  assert.equal(server.projects.find(item=>item.id==='work-a').scenes[0].settings.prompt,'Keep this unsaved edit in A');
  assert.equal(server.calls.some(call=>call.url==='/api/comfy/environments/env-b/video/projects/work-a/save'),false);
  assert.equal(server.calls.some(call=>/\/(generate|prompt)$/.test(call.url)),false);
});

test('a failed cross-environment load keeps the prior work and its current execution context intact',async t=>{
  const server=serverFixture(),f=await browser(t,server,{store:savedClient(server,'env-a','work-a')});
  await until(()=>f.root.querySelector('[data-cv-field=prompt]')?.value==='Existing work A prompt');server.failLoad.add('work-b');
  await f.open();f.click('select-project','work-b');await until(()=>f.messages.some(message=>message.includes('could not be loaded')));
  assert.equal(f.root.querySelector('[data-cv-field=prompt]').value,'Existing work A prompt');assert.equal(f.snapshot().environmentId,'env-a');
  assert.equal(f.snapshot().projectRefs['env-a'].id,'work-a');assert.equal(f.snapshot().generationEnvironmentId,'env-a');assert.deepEqual(f.snapshot().executionBinding,binding('env-a'));
  assert.equal(server.calls.some(call=>/\/(generate|prompt)$/.test(call.url)),false);
});
