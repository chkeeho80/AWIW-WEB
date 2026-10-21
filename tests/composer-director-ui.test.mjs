import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause, setImmediate as nextTurn } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { createDirectorComposer, safeDirectorMediaUrl, directorVideoSettings, directorReferencePrompt, directorStoredReferencePrompt, directorStoryMode, directorTakeElapsed, directorNewVideoDefaults, directorDeferredVideoDefaults, directorSimplePlan, directorStoryPlanReady } from '../src/composer-director.js';
import { setLocale } from '../src/i18n.js';
import { directorClientProject } from '../backend/director-client-project.mjs';
import { simplePlanCurrent } from '../backend/director-simple-plan.mjs';

const json = (value,status=200) => new Response(JSON.stringify(value),{status});
const projectState = project => ({id:project.id,revision:project.revision,updatedAt:project.updatedAt,
  aiStatus:project.ai?.status || null,productionStatus:project.production?.status || null,executionStatus:project.execution?.status || null,
  active:['queued','running','planning','revising','canceling'].includes(project.ai?.status)
    || ['queued','running','canceling'].includes(project.production?.status)
    || ['running','queued','stopping','exporting'].includes(project.execution?.status)
    || ['running','queued','stopping'].includes(project.execution?.run?.status)
    || (project.execution?.exports || []).some(item=>['exporting','canceling'].includes(item.status))});
const projectSummary = project => ({...Object.fromEntries(['id','revision','name','createdAt','updatedAt','savedAt','saveKind','deletedAt'].filter(key=>project[key]!==undefined).map(key=>[key,project[key]])),
  ai:project.ai?{status:project.ai.status}:null,production:project.production?{status:project.production.status}:null,
  execution:project.execution?{status:project.execution.status,run:project.execution.run?{status:project.execution.run.status}:null,exports:(project.execution.exports||[]).map(item=>({status:item.status}))}:null});
const models = {primary:'ltx.safetensors',textEncoder:'text.safetensors',projection:'projection.safetensors',vae:'vae.safetensors'};
const recipe = {id:'ltx23',name:'LTX 2.3',available:true,modes:['text','image'],defaults:{width:640,height:384,fps:24,steps:20,cfg:3,seed:0,models,generateAudio:false},models:{primary:[models.primary],textEncoders:[models.textEncoder],projections:[models.projection],vaes:[models.vae]},limits:{width:{min:256,max:1280,step:32},height:{min:256,max:1280,step:32},fps:{min:8,max:60},steps:{min:2,max:60},cfg:{min:1,max:10}}};
const h3 = {...recipe,id:'minimax-h3',name:'MiniMax H3',supportsCfg:false};
const accelerationFile = 'H3\\minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors';
const acceleratedRecipe = () => ({...h3,loraSupport:{available:true,clip:true},samplingProfiles:[
  {id:'base',name:'Base',steps:20,available:true},
  {id:'turbo',name:'Turbo 4',steps:4,sampler:'euler',scheduler:'simple',loraRequired:true,loraPattern:'^minimax_h3_ref2v_turbo_4step_v0\\.1_comfyui_bf16\\.safetensors$',matchingLoras:[accelerationFile],available:true}
]});

test('fresh work chooses the complete installed H3 four-step stack over an incomplete first recipe, without changing catalog defaults', () => {
  const ref={...acceleratedRecipe(),id:'minimax-h3-ref2va',family:'h3'};
  ref.samplingProfiles[1].id='lightx2v-ref2va-4step';
  const catalog={recipes:[{...recipe,models:{...recipe.models,primary:[]}},ref]};
  const original=structuredClone(catalog),chosen=directorNewVideoDefaults(catalog);
  assert.equal(chosen.recipeId,ref.id); assert.equal(chosen.videoSettings.steps,4);
  assert.equal(chosen.videoSettings.samplingProfileId,'lightx2v-ref2va-4step');
  assert.equal(chosen.videoSettings.loras.length,1); assert.equal(chosen.videoSettings.loras[0].name,accelerationFile);
  assert.equal(chosen.videoSettings.loras[0].strengthModel,1); assert.equal(chosen.videoSettings.loras[0].strengthClip,0);
  assert.deepEqual(catalog,original);
  ref.samplingProfiles[1].matchingLoras=[];catalog.recipes.unshift(recipe);
  assert.equal(directorNewVideoDefaults(catalog).recipeId,'ltx23');
});
const makeShot = (id, scene = 1) => ({id,scene,title:'Shot '+id,description:'A courier walks into a garden.',prompt:'A courier in a charcoal jacket walks into a rooftop garden.',duration:5,connection:'cut',sourceId:'',lastSourceId:''});
test('catalog arriving after startup configures only untouched empty work and never an authored profile or active story', () => {
  const ref={...acceleratedRecipe(),id:'minimax-h3-ref2va',family:'h3'};
  ref.samplingProfiles[1].id='lightx2v-ref2va-4step';
  const catalog={recipes:[ref]}, project={recipeId:'minimax-h3',videoSettings:{},story:{title:'A saved story'}};
  const before=structuredClone(project), defaults=directorDeferredVideoDefaults(catalog,project);
  assert.equal(defaults.videoSettings.steps,4); assert.equal(defaults.recipeId,'minimax-h3-ref2va');
  assert.deepEqual(project,before);
  assert.equal(directorDeferredVideoDefaults(null,project),null);
  for (const patch of [{videoSettings:{steps:20}}, {ai:{status:'running'}}, {plan:{shots:[]}}, {execution:{}}, {production:{}}, {recipeId:'ltx23'}])
    assert.equal(directorDeferredVideoDefaults(catalog,{...project,...patch}),null);
});
const makeStory = (changes={}) => ({id:'story-one',status:'confirmed',title:'The rooftop',synopsis:'A courier discovers a rooftop garden.',script:'A courier follows a green shoot to a hidden rooftop garden, waters a plant, and smiles.',bible:'One courier in a charcoal jacket.',endingPrompt:'The courier rests beside the garden.',characters:[{id:'courier',name:'Courier',appearance:'Charcoal jacket',referenceIds:[]}],locations:[{id:'rooftop',name:'Rooftop garden',description:'Amber evening light',referenceIds:[]}],beats:[{id:'discovery',title:'Discovery',description:'The courier opens the door',cause:'A green shoot invites the courier',result:'The garden is found'}],...changes});
const makeProject = (id='project-one',changes={}) => ({id,revision:1,name:id,idea:'A courier discovers a rooftop garden.',script:'',style:'Cinematic',targetSeconds:15,language:'English',modelId:'writer',environmentId:'env',recipeId:'ltx23',videoSettings:{...recipe.defaults},story:makeStory(),plan:{review:{status:'passed',issues:[],summary:'Ready',repairAttempts:0},title:'The rooftop',synopsis:'A courier discovers a rooftop garden.',bible:'Same charcoal jacket.',shots:[makeShot('one'),makeShot('two',2)]},comments:[],ai:null,execution:{shots:[],run:null,exports:[]},...changes});
const filmReceipt = (id='film-one',changes={}) => ({id,status:'complete',filename:'My film.mp4',format:'mp4',width:512,height:768,fps:24,duration:60.04,hasAudio:true,sizeBytes:11220552,fileAvailable:true,storagePath:'C:\\AWIW\\film-output\\'+id+'.mp4',url:'/api/comfy/environments/env/video/project-exports/'+id+'/file',createdAt:'2026-10-07T10:29:31.000Z',finishedAt:'2026-10-07T10:29:41.700Z',clips:Array.from({length:6},()=>({trimStart:0,trimEnd:10})),...changes});
const completedFilmProject = (exports=[]) => makeProject('project-one',{execution:{status:'complete',run:{status:'complete',startedAt:'2026-10-07T09:00:00.000Z',finishedAt:'2026-10-07T10:00:00.000Z'},shots:['one','two'].map(id=>({id,status:'complete',url:'/api/comfy/environments/env/video/jobs/'+id+'/files/0'})),exports}});

test('external Film work opens read-only without local model setup, deferred defaults or legacy autosaves', async t => {
  const originalRequest = '  원문 <script>금지</script> 🌌\n', project = makeProject('external-one', {
    idea: originalRequest, environmentId:'', recipeId:'minimax-h3', videoSettings:{}, ai:null, execution:null,
    authoring:{ mode:'external-mcp', genre:'film', state:'awaiting-ai', originalRequest, requirements:[{id:'req-one',kind:'required',text:'원문과 참고 장면을 보존한다.'}], planStale:true },
    externalFilm:{available:true,editVersion:2,placementCount:3,counts:{operations:1,reviews:4},completed:false,
      delivery:{id:'delivery-old',assetId:'image-old-result',sourceRevision:'a'.repeat(64),duration:12}},
  });
  const f = await fixture(t, {projects:[project],noAI:true,locale:'ko',projectResponse:directorClientProject,pollMs:30});
  const panel = f.root.querySelector('[data-cd-external-authoring]');
  assert.ok(panel && !panel.hidden);
  assert.ok(panel.textContent.includes(originalRequest));
  assert.match(panel.textContent,/MCP에서 후보 생성, 검수 자료와 판정, 사용 구간 선택, 조립과 검수된 완성본 전달을 연결/);
  assert.match(panel.textContent,/필요한 검수가 없으면 완료되지 않습니다/);
  assert.match(panel.textContent,/로컬 작가를 실행하거나 작품을 수정하지/);
  assert.match(panel.textContent,/계획을 저장한 뒤 이야기가 변경/);
  assert.match(panel.querySelector('[data-cd-external-film-state]').textContent,/검수 또는 다음 작업 대기/);
  assert.match(panel.textContent,/편집 2 · 사용 컷 3 · 합본 작업 1 · 판정 4/);
  assert.equal(panel.querySelector('a[href="#assets/videos?asset=image-old-result"]').textContent,'자산에서 저장 영상 열기');
  assert.equal(panel.querySelector('script'),null);
  assert.equal(f.root.querySelector('[data-cd-action=save]'),null);
  assert.equal(f.root.querySelector('.cd-stage-workspace').hidden,true);
  assert.equal(f.root.querySelector('.cd-execution-dock').hidden,true);
  const tab = f.root.querySelector('[role=tab][data-cd-project-id=external-one]');
  tab.dispatchEvent(new f.dom.window.MouseEvent('dblclick',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-work-rename]').open,false);
  const dialog = f.root.querySelector('[data-work-rename]');
  dialog.querySelector('[data-work-name]').value='An unsaved external rename';
  dialog.querySelector('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(tab.textContent.includes('An unsaved external rename'),false);
  // Synthetic events on hidden legacy controls cannot change the external work.
  f.input('[data-cd-field=idea]','A silent rewrite');
  f.root.querySelector('[data-cd-action=story]').click();
  f.root.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'s',ctrlKey:true,bubbles:true}));
  await pause(720);
  assert.deepEqual(f.records()[0],project);
  assert.equal(f.calls.some(call=>call.method!=='GET'),false);
  assert.equal(f.calls.some(call=>call.url.startsWith('/api/director/status')),false);
  f.click('refresh');
  await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);
  assert.equal(panel.hidden,false);
  assert.equal(f.calls.some(call=>call.method!=='GET'),false);
});

test('switching from an external draft restores the existing local editor and its authored save path', async t => {
  const external = makeProject('external-one',{ai:null,execution:null,authoring:{mode:'external-mcp',genre:'film',state:'awaiting-ai',originalRequest:'A stored external request',requirements:[]}});
  const local = makeProject('local-one');
  const f = await fixture(t,{projects:[external,local]});
  f.click('open-work');
  await until(()=>f.root.querySelector('[data-work-picker]').open);
  f.root.querySelector('[data-cd-action=open-project][data-cd-project-id=local-one]').click();
  await until(()=>f.root.querySelector('[data-cd-action=save]') && !f.root.querySelector('[data-cd-action=save]').disabled);
  assert.equal(f.root.querySelector('[data-cd-external-authoring]').hidden,true);
  assert.equal(f.root.querySelector('.cd-stage-workspace').hidden,false);
  f.input('[data-cd-field=idea]','A deliberately edited local story.');
  f.click('save');
  await until(()=>f.calls.some(call=>call.url==='/api/director/projects/local-one/save'));
  assert.equal(f.records().find(item=>item.id==='local-one').idea,'A deliberately edited local story.');
  assert.equal(f.records().find(item=>item.id==='external-one').authoring.originalRequest,'A stored external request');
});

test('opening external authoring pauses and retires legacy players before hiding their view', async t => {
  const local=completedFilmProject([filmReceipt()]);
  const external=makeProject('external-one',{ai:null,execution:null,authoring:{mode:'external-mcp',genre:'film',state:'awaiting-ai',originalRequest:'A stored draft',requirements:[]}});
  const f=await fixture(t,{projects:[local,external]});
  f.root.querySelector('[data-cd-step=export]').click();
  const players=[...f.root.querySelectorAll('video,audio')];
  assert.ok(players.length);
  let stopped=0;
  for (const player of players) player.pause=()=>{ stopped++; };
  f.click('open-work');
  f.root.querySelector('[data-cd-action=open-project][data-cd-project-id=external-one]').click();
  await until(()=>f.root.querySelector('[data-cd-external-authoring]')?.hidden===false);
  assert.equal(stopped,players.length);
  assert.ok(players.every(player=>!player.isConnected));
  assert.equal(f.root.querySelectorAll('video,audio').length,0);
});
async function until(check,message='Director UI did not settle') { for(let count=0;count<180;count++) {if(check())return;await pause(10);}assert.fail(message); }

async function fixture(t,{projects=[makeProject()],offline=false,noAI=false,selectedRecipe=recipe,pollMs=100000,idleRefreshMs=30000,locale='en',workspace,override,projectResponse=value=>value,waitForLoad=true}={}) {
  const dom = new JSDOM('<div id="root"></div>',{url:'http://localhost:4173'}),originals={},calls=[],navigation=[];
  for(const key of ['document','window','AbortController','DOMException','FileReader','CustomEvent']) {originals[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  if(workspace!==undefined)dom.window.localStorage.setItem('awiw.director.workspace.v1',JSON.stringify(workspace));
  let records=structuredClone(projects),acknowledged=false;
  const fetcher=async (url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined,call={url,body,method:options.method||'GET'};calls.push(call);
    const custom=await override?.(url,options,{records,calls});if(custom)return custom;
    if(url.startsWith('/api/director/status'))return json({models:noAI?[]:[{id:'writer',name:'Local writer'}],ready:!noAI,textModelId:'writer',message:noAI?'Configure a local text model.':''});
    if(url==='/api/comfy/environments')return json({items:offline?[]:[{id:'env',name:'My Comfy'}]});
    if(url.endsWith('/video/catalog'))return offline?json({error:{message:'ComfyUI is offline. Start it in Launcher.'}},409):json({recipes:[selectedRecipe]});
    if(url==='/api/comfy/model-notices/minimax-h3') {if(body)acknowledged=true;return json({id:'minimax-h3',version:'test-v1',licenseUrl:'https://huggingface.co/MiniMaxAI/MiniMax-H3/blob/main/LICENSE',requestUrl:'https://platform.minimax.io/h3-license',acknowledged});}
    if(url==='/api/director/projects?includeDeleted=true')return json({items:records.map(projectSummary)});
    if(url==='/api/director/projects'){if(!body)return json({items:records.filter(item=>!item.deletedAt).map(projectSummary)});const project=makeProject('project-'+(records.length+1),{story:null,plan:null,saveKind:'auto',...body});records.unshift(project);return json(project,201);}
    const stateMatch=/^\/api\/director\/projects\/([^/]+)\/state$/.exec(url);
    if(stateMatch){const project=records.find(item=>item.id===decodeURIComponent(stateMatch[1]));assert.ok(project);return json(projectState(project));}
    if(url.includes('/production/catalog'))return json({images:{recipes:[]},music:{recipes:[]}});
    const filmMatch=/^\/api\/director\/projects\/([^/]+)\/films\/([^/]+)\/(save|delete|restore)$/.exec(url);
    if(filmMatch){const project=records.find(item=>item.id===filmMatch[1]),film=project.execution.exports.find(item=>item.id===filmMatch[2]);assert.equal(body.revision,project.revision);if(filmMatch[3]==='delete')film.deletedAt=new Date().toISOString();else {film.deletedAt=null;film.saveStatus='saved';film.assetId='video-asset';film.outputPath=(body.saveFolder||'C:\\Films')+'\\film.mp4';}project.revision++;return json(project);}
    const match=/^\/api\/director\/projects\/([^/]+)(?:\/(save|story|confirm-story|plan|review|revise|generate|stop|export|cancel-ai|select-take|delete|restore|production|production\/cancel))?$/.exec(url);
    if(match){const project=records.find(item=>item.id===decodeURIComponent(match[1]));assert.ok(project);const action=match[2];if(!action)return json(projectResponse(project));
      if(body.revision!==project.revision)return json({error:{message:'Project revision conflict'}},409);
      if(action==='save'){const manual=project.saveKind==='manual'||body.saveKind==='manual';Object.assign(project,structuredClone(body),{saveKind:manual?'manual':'auto',savedAt:new Date().toISOString()});project.revision++;}
      if(action==='delete'||action==='restore'){project.deletedAt=action==='delete'?new Date().toISOString():null;project.revision++;}
      if(action==='plan'){project.ai={status:'running',operation:'plan',id:'ai-one'};project.revision++;}
      if(action==='story'){project.story=makeStory({status:'draft',mode:body.mode});project.ai=null;project.revision++;}
      if(action==='confirm-story'){project.story.status='confirmed';project.revision++;}
      if(action==='review'){project.plan.review={status:'passed',issues:[],summary:'Shot continuity verified.',repairAttempts:1};project.revision++;}
      if(action==='production'){project.production={status:'running',executionEnvironmentId:body.executionEnvironmentId,tasks:[{entityId:'courier',role:'character',label:'Courier',prompt:'Charcoal jacket',status:'running'}]};project.revision++;}
      if(action==='production/cancel'){project.production.status='canceled';project.revision++;}
      if(action==='revise'){project.ai={status:'running',operation:'revise',id:'ai-two'};project.revision++;}
      if(action==='cancel-ai'){project.ai.status='canceled';project.revision++;}
      if(action==='generate'){project.execution={...project.execution,status:'running',run:{status:'running'},shots:project.plan.shots.map(item=>({id:item.id,status:body.shotIds&&!body.shotIds.includes(item.id)?'complete':'queued'}))};project.revision++;}
      if(action==='stop'){project.execution.status='canceled';project.execution.run.status='canceled';project.revision++;}
      if(action==='export'){project.execution.exports.push({id:'export-one',status:'complete',url:'/api/comfy/environments/env/video/project-exports/export-one/file'});project.revision++;}
      if(action==='select-take'){const output=project.execution.shots.find(item=>item.id===body.shotId),selected=output.takes.find(item=>item.promptId===body.promptId);output.selectedPromptId=body.promptId;output.url=selected.url;output.settings=selected.settings;for(const take of output.takes)take.selected=take.promptId===body.promptId;project.revision++;}
      return json(project);
    }
    if(url.endsWith('/video/sources'))return json({id:'image-one',name:'Garden.png',width:1024,height:768,url:'/api/comfy/environments/env/video/sources/image-one/file'});
    if(url.startsWith('/api/gallery/images?'))return json({items:[{id:'asset-image',mediaType:'image',availability:'available',file:'Garden.png',format:'png',thumbnailUrl:'/api/gallery/images/asset-image/thumbnail'}],total:1});
    throw new Error('Unexpected Director request '+url);
  };
  setLocale(locale);const root=dom.window.document.querySelector('#root');let client=createDirectorComposer({fetcher,pollMs,idleRefreshMs,navigate:(...args)=>navigation.push(args)});client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();setLocale('en');for(const key of Object.keys(originals)){if(originals[key])Object.defineProperty(globalThis,key,originals[key]);else delete globalThis[key];}});
  const click=(action)=>{const field=root.querySelector(`[data-cd-action="${action}"]`);assert.ok(field,action);assert.equal(field.disabled,false,action+' enabled');field.click();};
  const input=(selector,value)=>{const field=root.querySelector(selector);assert.ok(field,selector);field.focus();if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'||field.type==='checkbox'?'change':'input',{bubbles:true}));return field;};
  if (waitForLoad) {
    try { await until(()=>root.querySelector('[data-cd-action=refresh]')&&!root.querySelector('[data-cd-action=refresh]').disabled); }
    catch(error) { throw new Error(error.message + ': ' + root.querySelector('[data-cd-error]')?.textContent, {cause:error}); }
  }
  const remount=()=>{client.unmount();client=createDirectorComposer({fetcher,pollMs,idleRefreshMs,navigate:(...args)=>navigation.push(args)});client.mount(root);};
  return {dom,root,get client(){return client;},calls,navigation,click,input,remount,records:()=>records};
}

test('projected GET records preserve take rejection, preview, film actions and the exact next authored save', async t=>{
  const source=' \r\n원문 🌌\n', project=completedFilmProject([filmReceipt('film-one',{saveStatus:'saved',assetId:'asset-film',outputPath:'C:\\Films\\Film.mp4'})]);
  project.references=[];
  project.story.script=source; project.story.provenance={exactSource:source};
  project.plan.shots[0].timeline={sourceBinding:{exactSource:source}};
  const raw='SERVER-ONLY-RECEIPT '.repeat(1000), url='/api/comfy/environments/env/video/jobs/rejected/files/0';
  const take={promptId:'rejected',status:'complete',selected:true,selectable:false,stale:true,staleReason:'quality-review-required',url,settings:recipe.defaults,
    qualityReview:{required:true,status:'rejected',passed:false,visualQualityPassed:false,audioVerified:false,completeSourceVerified:false,scope:'sampled-video-pixels',issues:[{message:'The object did not move as directed.'}],rawReceipt:raw}};
  Object.assign(project.execution.shots[0],{selectedPromptId:take.promptId,takes:[take],url,stale:true,staleReason:take.staleReason});
  project.productionHistory=[{raw}];project.execution.takePlans={rejected:{raw}};
  const f=await fixture(t,{projects:[project],projectResponse:directorClientProject,pollMs:30});
  f.root.querySelector('[data-cd-step=takes]').click();
  assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),url);
  assert.match(f.root.querySelector('[data-cd-stale]').textContent,/The object did not move as directed/);
  assert.equal(f.root.querySelector('[data-cd-action=select-take]'),null);
  assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);
  f.root.querySelector('[data-cd-step=export]').click();
  assert.equal(f.root.querySelector('[data-cd-film-preview] video').getAttribute('src'),project.execution.exports[0].url);
  assert.equal(f.root.querySelector('[data-cd-film-info] a').getAttribute('href'),'#assets/videos?asset=asset-film');
  assert.match(f.root.querySelector('[data-cd-film-info]').textContent,/C:\\Films\\Film.mp4/);
  assert.equal(f.root.querySelector('[data-cd-action=delete-film]').disabled,false);
  f.click('delete-film');await until(()=>f.root.querySelector('[data-cd-action=restore-film]'));
  assert.equal(f.root.querySelector('[data-cd-film-preview] video'),null);
  f.click('restore-film');await until(()=>f.root.querySelector('[data-cd-film-preview] video'));
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);
  f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
  const payload=f.calls.findLast(call=>call.url.endsWith('/save')).body;
  for(const key of ['story','plan','references','comments','videoSettings'])assert.deepEqual(payload[key],project[key]);
  assert.equal(JSON.stringify(directorClientProject(project)).includes('SERVER-ONLY-RECEIPT'),false);
  assert.deepEqual(f.records()[0].productionHistory,project.productionHistory);
});

test('projected progress continues through visual checking and retains active run ownership and cancellation',async t=>{
  const run={id:'run-current',status:'running',phase:'checking-take',executionEnvironmentId:'env',currentSceneId:'two',currentPromptId:'job-current',sceneIds:['one','two'],startedAt:'2026-10-10T04:00:00Z'};
  const job={runId:run.id,promptId:run.currentPromptId,environmentId:'env',status:'complete',stage:{id:'complete'},startedAt:'2026-10-10T04:00:10Z',settings:recipe.defaults,files:[{filename:'Clip.mp4',mimeType:'video/mp4'}],qualityReview:{required:true,status:'checking',passed:false,audioVerified:false,completeSourceVerified:false,scope:'sampled-video-pixels',rawObservations:'SERVER-ONLY-RECEIPT'}};
  const execution={status:'running',run,shots:[{id:'one',status:'complete'},{id:'two',status:'running'}],exports:[],progress:{environmentId:'env',runId:run.id,sceneId:'two',promptId:job.promptId,sceneIndex:2,sceneTitle:'Shot two',stage:{id:'checking-take'},job,completed:1,total:2},videoProject:{environmentId:'env',run,scenes:[{id:'two',name:'Shot two',settings:recipe.defaults,selectedCandidateId:job.promptId,candidates:[job]}]}};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution})],projectResponse:directorClientProject,pollMs:30});
  const dock=f.root.querySelector('[data-composer-execution]');
  assert.equal(dock.dataset.state,'running');assert.match(dock.textContent,/Checking the rendered action and continuity/);
  assert.equal(dock.querySelector('progress').hasAttribute('value'),false);
  assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,false);
  f.records()[0].execution.run.phase='repairing-take';f.records()[0].execution.progress.stage={id:'repairing-take'};
  await until(()=>dock.textContent.includes('Repairing this take automatically'));
  assert.equal(dock.dataset.state,'running');assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  f.click('stop');await until(()=>f.calls.some(call=>call.url.endsWith('/stop')));
  assert.equal(f.calls.findLast(call=>call.url.endsWith('/stop')).body.revision,1);
});

test('new Director work exposes independent writing and spoken language choices in both UI locales',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const f=await fixture(t,{locale,projects:[]});f.click('new');
    await until(()=>!f.root.querySelector('[data-cd-field=spokenLanguage]').disabled);
    const writing=f.root.querySelector('[data-cd-field=language]'),spoken=f.root.querySelector('[data-cd-field=spokenLanguage]');
    assert.equal(writing.value,'English');assert.equal(spoken.value,'English');
    assert.deepEqual([...spoken.options].map(option=>option.value),['English','Korean']);
    assert.equal(writing.closest('label').querySelector('span').textContent,locale==='en'?'Writing language':'작성 언어');
    assert.equal(spoken.closest('label').querySelector('span').textContent,locale==='en'?'Dialogue & narration language':'대사·내레이션 언어');
    assert.equal(writing.parentElement.parentElement,spoken.parentElement.parentElement,'The two different language controls share a row.');
    const help=f.root.querySelector('#'+spoken.getAttribute('aria-describedby'));
    assert.match(help.textContent,locale==='en'?/when the story includes dialogue or narration/:/대사나 내레이션이 있을 때/);
    assert.match(help.textContent,locale==='en'?/support varies by video model/:/영상 모델마다 다릅니다/);
    const created=f.calls.find(call=>call.url==='/api/director/projects'&&call.method==='POST').body;
    assert.equal(created.language,'English');assert.equal(created.spokenLanguage,'English');
    f.input('[data-cd-field=language]','Korean');assert.equal(spoken.value,'English','Writing language does not silently select an audio language.');
    f.click('save');await until(()=>f.records()[0].language==='Korean'&&!f.root.querySelector('[data-cd-action=save]').disabled);
    assert.equal(f.records()[0].spokenLanguage,'English');
  });
});

test('spoken language autosaves and reloads while drafting the story without translating or deleting existing film work',async t=>{
  const story=makeStory({confirmedAt:'2026-10-09T00:01:00.000Z',fingerprint:'saved-story'});
  const project=makeProject('project-one',{language:'English',spokenLanguage:'English',script:'COURIER: It is still alive.',story,
    execution:{status:'complete',run:{status:'complete'},shots:[{id:'one',status:'complete',takes:[{promptId:'saved-take',status:'complete',url:'/api/comfy/environments/env/video/jobs/saved-take/files/0'}]}],exports:[filmReceipt()]},
    production:{status:'complete',tasks:[]}});
  project.plan.storyId=story.id;project.plan.storyFingerprint=story.fingerprint;
  project.plan.shots[0].dialogue=[{characterId:'courier',text:'It is still alive.',delivery:'Softly'}];
  const before=structuredClone(project),f=await fixture(t,{projects:[project],pollMs:30});
  f.root.querySelector('[data-cd-step=story]').click();f.input('[data-cd-field=spokenLanguage]','Korean');
  assert.equal(f.root.querySelector('[data-cd-field=language]').value,'English');
  assert.equal(f.root.querySelector('[data-cd-story-status]').textContent,'Story draft');
  await until(()=>f.records()[0].spokenLanguage==='Korean'&&!f.root.querySelector('[data-cd-action=save]').disabled);
  const saved=f.calls.filter(call=>call.url.endsWith('/save')).at(-1).body;
  assert.equal(saved.saveKind,'auto');assert.equal(saved.spokenLanguage,'Korean');assert.equal(saved.language,'English');
  const expectedStory={...before.story,status:'draft'};delete expectedStory.confirmedAt;
  assert.deepEqual(f.records()[0].story,expectedStory);assert.equal(saved.script,before.script);
  for(const key of ['plan','execution','production','comments'])assert.deepEqual(f.records()[0][key],before[key],key+' is retained');
  assert.equal(f.calls.some(call=>call.url.endsWith('/story')||call.url.endsWith('/plan')||call.url.endsWith('/generate')),false,'Changing language is a saved choice, not an automatic rewrite or media regeneration.');
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
  f.root.querySelector('[data-cd-step=story]').click();
  assert.equal(f.root.querySelector('[data-cd-field=spokenLanguage]').value,'Korean');assert.equal(f.root.querySelector('[data-cd-field=language]').value,'English');
  assert.equal(f.root.querySelector('[data-cd-story=script]').value,before.story.script);
  assert.equal(f.root.querySelector('[data-cd-story-status]').textContent,'Story draft');assert.deepEqual(f.records()[0].execution,before.execution);
});

test('opening work without an audio language shows English without writing or rewriting the saved story',async t=>{
  const project=makeProject('project-one',{language:'Korean'}),before=structuredClone(project);
  const f=await fixture(t,{projects:[project]});
  assert.equal(f.root.querySelector('[data-cd-field=language]').value,'Korean');
  assert.equal(f.root.querySelector('[data-cd-field=spokenLanguage]').value,'English');
  assert.deepEqual(f.records()[0],before);assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('a saved failed story attempt keeps its diagnostic and failed dock after refresh and a fresh page instance',async t=>{
  const message='The story still contains an unsupported hidden mechanism.',ai={id:'failed-story',operation:'story',status:'failed',error:message,createdAt:'2026-10-08T01:00:00.000Z',finishedAt:'2026-10-08T01:00:12.000Z'};
  const f=await fixture(t,{projects:[makeProject('project-one',{story:null,plan:null,ai})],pollMs:30});
  const assertFailure=()=>{assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);assert.equal(f.root.querySelector('[data-cd-error]').textContent,message);assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Failed');assert.equal(f.root.querySelector('[data-composer-detail]').textContent,message);assert.doesNotMatch(f.root.querySelector('[data-composer-title]').textContent,/Ready to create your story/);};
  assertFailure();assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,false);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);assertFailure();
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assertFailure();
  assert.deepEqual(f.records()[0].ai,ai);assert.equal(f.records()[0].story,null);assert.equal(f.records()[0].plan,null);assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('creative edits retire only the old AI failure through polling and reload, preserving saved story and plan',async t=>{
  const message='The plan could not establish a physical transition.',ai={id:'failed-plan',operation:'plan',status:'failed',error:{message},finishedAt:'2026-10-08T01:02:00.000Z'};
  const original=makeProject('project-one',{ai}),savedStory=structuredClone(original.story),savedPlan=structuredClone(original.plan);
  const f=await fixture(t,{projects:[original],pollMs:30});f.root.querySelector('[data-cd-step=story]').click();
  assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.equal(f.root.querySelector('[data-cd-error]').textContent,message);
  f.input('[data-cd-field=name]','A renamed film');f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,false,'renaming and saving do not dismiss a failed creative attempt');assert.deepEqual(f.records()[0].story,savedStory);assert.deepEqual(f.records()[0].plan,savedPlan);
  f.input('[data-cd-field=idea]','The courier brings a seed into the garden.');assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.notEqual(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');
  f.click('save');await until(()=>f.records()[0].idea==='The courier brings a seed into the garden.'&&!f.root.querySelector('[data-cd-action=save]').disabled);await pause(100);
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.deepEqual(f.records()[0].ai,ai,'the persisted failure receipt is never deleted');assert.deepEqual(f.records()[0].story,{...savedStory,status:'draft'});assert.deepEqual(f.records()[0].plan,savedPlan);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.notEqual(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.deepEqual(f.records()[0].plan,savedPlan);
  Object.assign(f.records()[0].ai,{id:'another-failed-plan',error:{message:'A new attempt could not preserve prop custody.'},finishedAt:'2026-10-08T01:03:00.000Z'});f.records()[0].revision++;
  await until(()=>!f.root.querySelector('[data-cd-error]').hidden);assert.equal(f.root.querySelector('[data-cd-error]').textContent,'A new attempt could not preserve prop custody.');assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');
});

test('a retried AI attempt hides its old failure, then shows a newly failed attempt without replacing earlier story or plan',async t=>{
  const ai={id:'old-story-attempt',operation:'story',status:'failed',error:{message:'Previous story attempt failed.'}},original=makeProject('project-one',{ai});
  let finishRequest;
  const f=await fixture(t,{projects:[original],pollMs:30,override:(url,options,{records})=>{
    if(!url.endsWith('/story'))return;
    return new Promise(resolve=>{finishRequest=()=>{records[0].ai={id:'retry-story-attempt',operation:'story',status:'running',createdAt:'2026-10-08T01:04:00.000Z'};records[0].revision++;resolve(json(records[0]));};});
  }});
  f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);f.click('story');await until(()=>finishRequest);
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.deepEqual(f.records()[0].story,original.story);assert.deepEqual(f.records()[0].plan,original.plan);finishRequest();
  await until(()=>!f.root.querySelector('[data-cd-action=cancel-ai]').hidden);assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'running');assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  Object.assign(f.records()[0].ai,{status:'failed',error:{message:'Retry failed to preserve the ending.'},finishedAt:'2026-10-08T01:04:15.000Z'});f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-composer-execution]').dataset.state==='failed');assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Retry failed to preserve the ending.');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Failed');assert.deepEqual(f.records()[0].story,original.story);assert.deepEqual(f.records()[0].plan,original.plan);
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Retry failed to preserve the ending.');assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');
});

test('a saved AI failure does not replace a successful film or completed takes dock',async t=>{
  const project=completedFilmProject([filmReceipt()]);project.ai={id:'failed-revision',operation:'revise',status:'failed',error:'A proposed revision failed.'};
  const f=await fixture(t,{projects:[project]});
  assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'complete');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Film assembled');assert.equal(f.root.querySelector('[data-cd-film-preview] video').getAttribute('src'),filmReceipt().url);
  f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.equal(f.root.querySelector('[data-composer-detail]').textContent,'A proposed revision failed.');
  f.root.querySelector('[data-cd-step=takes]').click();assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'complete');assert.notEqual(f.root.querySelector('[data-composer-title]').textContent,'Failed');
  f.root.querySelector('[data-cd-step=export]').click();assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Film assembled');assert.deepEqual(f.records()[0],project);
});

test('Director story creation works without ComfyUI and saves the brief before requesting local AI',async t=>{
  const f=await fixture(t,{offline:true,override:(url,options,{records})=>{if(url.endsWith('/story')){records[0].ai={status:'running',operation:'story',id:'ai-one'};records[0].revision++;return json(records[0]);}}});assert.match(f.root.textContent,/Story planning works independently/);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.input('[data-cd-field=idea]','A clockmaker hears a forgotten clock begin to tick.');assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,false);f.click('story');
  await until(()=>f.calls.some(call=>call.url.endsWith('/story')));
  const save=f.calls.findIndex(call=>call.url.endsWith('/save')),story=f.calls.findIndex(call=>call.url.endsWith('/story'));assert.ok(save<story);assert.equal(f.calls[save].body.idea,'A clockmaker hears a forgotten clock begin to tick.');assert.equal(f.calls[story].body.revision,2);
  await until(()=>!f.root.querySelector('[data-cd-action=cancel-ai]').hidden);assert.equal(f.root.querySelector('[data-cd-field=idea]').disabled,true);assert.match(f.root.textContent,/local AI is working/);
  f.click('cancel-ai');await until(()=>f.records()[0].ai.status==='canceled');
});

test('story creation and saving stay available with empty video settings before ComfyUI is installed',async t=>{
  const f=await fixture(t,{offline:true,projects:[makeProject('project-one',{videoSettings:{}})]});
  assert.equal(f.root.querySelector('[data-cd-setting=width]').value,'');f.input('[data-cd-field=idea]','A paper boat finds a quiet lantern.');f.click('story');
  await until(()=>f.calls.some(call=>call.url.endsWith('/story')));assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.idea,'A paper boat finds a quiet lantern.');assert.deepEqual(f.calls.find(call=>call.url.endsWith('/save')).body.videoSettings,{});
});

test('Director uses the current live ComfyUI for new work while old project sources and results keep their owner',async t=>{
  const rows=[{id:'env',name:'Stopped saved environment',defaultForNewWork:true,runtimeState:'offline'}, {id:'live',name:'Running ComfyUI',defaultForNewWork:false,runtimeState:'ready',currentForNewWork:true}];
  const original=makeProject();original.plan.shots[0].sourceId='old-source';
  const f=await fixture(t,{projects:[original],override:url=>url==='/api/comfy/environments'?json({items:rows}):undefined});
  assert.equal(f.root.querySelector('[data-cd-field=environmentId]').value,'live');
  assert.ok(f.calls.some(call=>call.url==='/api/comfy/environments/live/video/catalog'));
  assert.ok(f.calls.some(call=>call.url==='/api/director/status?environmentId=live'));
  assert.equal(f.root.querySelector('[data-cd-image] img').getAttribute('src'),'/api/comfy/environments/env/video/sources/old-source/file');
  f.input('[data-cd-shot=prompt]','Use my saved starting image and let the courier look up.');f.click('generate');
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.executionEnvironmentId,'live');
  assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.environmentId,'env');
  assert.equal(f.records()[0].environmentId,'env');
});

test('Director discovers a newly running engine through polling without losing focused direction',async t=>{
  let rows=[{id:'env',name:'Old',defaultForNewWork:true,runtimeState:'ready',currentForNewWork:true}];
  const f=await fixture(t,{pollMs:30,override:url=>url==='/api/comfy/environments'?json({items:rows}):undefined});
  const field=f.input('[data-cd-shot=description]','Keep my unsaved direction.');
  rows=[{id:'env',name:'Old',defaultForNewWork:true,runtimeState:'offline'}, {id:'live',name:'Newly started',defaultForNewWork:false,runtimeState:'ready',currentForNewWork:true}];
  await until(()=>f.root.querySelector('[data-cd-field=environmentId]').value==='live'&&!f.root.querySelector('[data-cd-action=generate]').disabled);
  assert.equal(f.root.querySelector('[data-cd-shot=description]'),field);assert.equal(field.value,'Keep my unsaved direction.');assert.equal(f.dom.window.document.activeElement,field);
  assert.equal(f.records()[0].environmentId,'env');
});

const failedAutomaticImageProject = () => {
  const project=makeProject('project-one',{materialState:{readyShotIds:[],readyEntityIds:[]},
    production:{status:'failed',action:'images',nextAction:'generate',environmentId:'env',executionEnvironmentId:'env',error:{message:'The first opening could not be prepared.'},
      tasks:[{kind:'opening',shotId:'one',label:'First opening',status:'failed',error:{message:'The first opening could not be prepared.'}},{kind:'opening',shotId:'two',label:'Second opening',status:'pending'}]}});
  project.story.fingerprint='confirmed-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint=project.story.fingerprint;
  return project;
};
const automaticImageCatalog = () => ({images:{recipes:[{id:'krea',name:'Krea2 Turbo',available:true,defaults:{width:1024,height:1024,steps:8},modelFields:{}}]},music:{recipes:[]}});

test('a new queued and running plan keeps AI progress above an earlier failed automatic preparation',async t=>{
  const project=failedAutomaticImageProject(),originalStory=structuredClone(project.story),originalPlan=structuredClone(project.plan),originalProduction=structuredClone(project.production);
  const f=await fixture(t,{projects:[project],pollMs:30,override:(url,options,{records})=>{
    if(url.endsWith('/plan')&&options.method==='POST'){
      records[0].ai={id:'new-plan-after-production-failure',status:'queued',operation:'plan',phase:'storyboard',completedStages:0,totalStages:13,createdAt:'2026-10-08T13:20:00.000Z'};
      records[0].revision++;return json(records[0]);
    }
  }});
  const dock=f.root.querySelector('[data-composer-execution]');
  assert.equal(dock.dataset.state,'failed');assert.match(dock.querySelector('[data-composer-detail]').textContent,/The first opening could not be prepared/);
  f.root.querySelector('[data-cd-step=plan]').click();f.click('plan');
  await until(()=>f.records()[0].ai?.status==='queued'&&!f.root.querySelector('[data-cd-action=cancel-ai]').hidden);
  const assertPlanning=(completed)=>{
    assert.equal(dock.dataset.state,'running');assert.equal(dock.querySelector('[data-composer-title]').textContent,'Planning…');
    assert.match(dock.querySelector('[data-composer-detail]').textContent,new RegExp(`${completed}/13`));
    assert.match(dock.querySelector('[data-composer-detail]').textContent,/local AI is working/i);
    assert.doesNotMatch(dock.textContent,/The first opening could not be prepared|Failed|First opening/);
    assert.equal(dock.querySelector('progress').hasAttribute('value'),false);
  };
  assertPlanning(0);
  Object.assign(f.records()[0].ai,{status:'running',completedStages:3});f.records()[0].revision++;
  await until(()=>dock.querySelector('[data-composer-detail]').textContent.includes('3/13'));
  assertPlanning(3);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);
  assert.deepEqual(f.records()[0].production,originalProduction,'the earlier failure remains saved as history');
  assert.deepEqual(f.records()[0].story,originalStory);assert.deepEqual(f.records()[0].plan,originalPlan);
});

test('a later failed or completed plan owns the dock while the older production failure stays recorded',async t=>{
  for (const status of ['failed','complete']) await t.test(status,async t=>{
    const project=failedAutomaticImageProject();
    project.production.finishedAt='2026-10-08T13:00:00.000Z';
    project.ai={id:'new-plan',status,operation:'plan',createdAt:'2026-10-08T13:20:00.000Z',finishedAt:'2026-10-08T13:21:00.000Z',error:status==='failed'?'Current planning failed.':''};
    const original=structuredClone(project);
    const f=await fixture(t,{projects:[project]});
    f.root.querySelector('[data-cd-step=plan]').click();
    const dock=f.root.querySelector('[data-composer-execution]');
    if(status==='failed'){
      assert.equal(dock.dataset.state,'failed');
      assert.match(dock.querySelector('[data-composer-detail]').textContent,/Current planning failed/);
    }
    assert.doesNotMatch(dock.textContent,/The first opening could not be prepared/);
    assert.deepEqual(f.records()[0].production,original.production);
    assert.deepEqual(f.records()[0].story,original.story);assert.deepEqual(f.records()[0].plan,original.plan);
  });
});

test('a later plan or material attempt supersedes an older execution error through polling without deleting its receipt',async t=>{
  const oldError='AI output $.verdicts.identity.evidence invalid text length',execution={status:'failed',error:{message:oldError},run:{id:'old-video-run',status:'failed',sceneIds:['one'],startedAt:'2026-10-09T01:00:00.000Z',finishedAt:'2026-10-09T01:01:00.000Z',error:oldError},shots:[],exports:[]};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution})],pollMs:30});
  const alert=()=>f.root.querySelector('[data-cd-error]'),dock=()=>f.root.querySelector('[data-composer-execution]');
  assert.equal(alert().hidden,false);assert.equal(alert().textContent,oldError);
  const original=structuredClone(f.records()[0].execution);
  f.records()[0].production={status:'failed',nextAction:'generate',startedAt:'2026-10-09T01:10:00.000Z',finishedAt:'2026-10-09T01:11:00.000Z',error:'Current material preparation failed.',tasks:[{kind:'opening',status:'failed',error:'Current material preparation failed.'}]};f.records()[0].revision++;
  await until(()=>alert().textContent==='Current material preparation failed.');
  assert.doesNotMatch(dock().textContent,/invalid text length/);
  f.records()[0].ai={id:'new-plan',status:'running',operation:'plan',phase:'directing-shot',createdAt:'2026-10-09T01:20:00.000Z',completedStages:5,totalStages:8};f.records()[0].revision++;
  await until(()=>dock().querySelector('[data-composer-title]').textContent==='Directing shot timing…');
  await pause(120);assert.equal(alert().hidden,true);assert.match(dock().textContent,/5\/8/);assert.doesNotMatch(dock().textContent,/invalid text length|material preparation failed/);
  Object.assign(f.records()[0].ai,{status:'failed',finishedAt:'2026-10-09T01:21:00.000Z',error:'Current timed plan failed.'});f.records()[0].revision++;
  await until(()=>alert().textContent==='Current timed plan failed.');assert.match(dock().textContent,/Current timed plan failed/);assert.doesNotMatch(dock().textContent,/invalid text length/);
  Object.assign(f.records()[0].ai,{status:'complete',error:''});f.records()[0].revision++;
  await until(()=>alert().hidden);assert.notEqual(dock().dataset.state,'failed');
  assert.deepEqual(f.records()[0].execution,original,'presentation does not erase the old video failure or takes');
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(alert().hidden,true);assert.notEqual(dock().dataset.state,'failed');assert.deepEqual(f.records()[0].execution,original);
});

test('active and completed material preparation do not resurrect a historical execution error',async t=>{
  const execution={status:'failed',error:'The old take failed.',run:{id:'old-run',status:'failed',startedAt:'2026-10-09T02:00:00.000Z',finishedAt:'2026-10-09T02:01:00.000Z',error:'The old take failed.'},shots:[],exports:[]};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution,production:{status:'running',startedAt:'2026-10-09T02:10:00.000Z',tasks:[{kind:'opening',shotId:'one',label:'Current opening',status:'pending'}]}})],pollMs:30});
  await pause(120);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.doesNotMatch(f.root.querySelector('[data-composer-execution]').textContent,/The old take failed/);
  Object.assign(f.records()[0].production,{status:'complete',finishedAt:'2026-10-09T02:11:00.000Z',tasks:[{kind:'opening',shotId:'one',label:'Current opening',status:'complete'}]});f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-composer-execution]').dataset.state!=='running');assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.notEqual(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.deepEqual(f.records()[0].execution,execution);
});

test('a genuinely newer execution failure remains visible after older plan and material outcomes',async t=>{
  const ai={id:'previous-plan',status:'failed',operation:'plan',createdAt:'2026-10-09T03:00:00.000Z',finishedAt:'2026-10-09T03:01:00.000Z',error:'Older plan error.'};
  const execution={status:'failed',error:{message:'Latest video metadata failed.'},run:{id:'latest-run',status:'failed',sceneIds:['one'],startedAt:'2026-10-09T03:20:00.000Z',finishedAt:'2026-10-09T03:21:00.000Z',error:'Latest video metadata failed.'},shots:[],exports:[]};
  const project=makeProject('project-one',{ai,execution,production:{status:'complete',startedAt:'2026-10-09T03:10:00.000Z',finishedAt:'2026-10-09T03:11:00.000Z',tasks:[]}}),f=await fixture(t,{projects:[project],pollMs:30});
  await pause(120);assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Latest video metadata failed.');
  assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Latest video metadata failed/);assert.doesNotMatch(f.root.querySelector('[data-composer-detail]').textContent,/Older plan error/);
  f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Latest video metadata failed.');assert.deepEqual(f.records()[0].execution,execution);
});

test('failed first-shot preparation can regenerate from Takes after the live runtime changes without revisiting Plan',async t=>{
  let rows=[{id:'env',name:'Previous engine',defaultForNewWork:true,runtimeState:'ready',currentForNewWork:true,executionBinding:{revision:1}}];
  const f=await fixture(t,{projects:[failedAutomaticImageProject()],pollMs:30,override:url=>{
    if(url==='/api/comfy/environments')return json({items:rows});
    if(url.includes('/production/catalog'))return json(automaticImageCatalog());
  }});
  f.root.querySelector('[data-cd-step=takes]').click();
  await until(()=>!f.root.querySelector('[data-cd-action=regenerate]').disabled);
  const catalogReads=f.calls.filter(call=>call.url.includes('/production/catalog')).length;
  rows=[{...rows[0],runtimeState:'offline',currentForNewWork:false},{id:'live',name:'Running engine',runtimeState:'ready',currentForNewWork:true,executionBinding:{revision:2}}];
  await until(()=>f.calls.filter(call=>call.url.includes('/production/catalog')).length>catalogReads&&f.root.querySelector('[data-cd-field=environmentId]').value==='live'&&!f.root.querySelector('[data-cd-action=regenerate]').disabled);
  assert.equal(f.root.querySelector('.cd-workspace').dataset.cdActiveStage,'takes');
  assert.ok(f.calls.some(call=>call.url.endsWith('/production/catalog?executionEnvironmentId=live')));
  assert.match(f.root.querySelector('[data-cd-generation-requirement]').textContent,/prepares the images each shot needs/i);
  assert.equal(f.records()[0].environmentId,'env');assert.equal(f.records()[0].plan.shots[0].sourceId,'');
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
  f.click('regenerate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const request=f.calls.find(call=>call.url.endsWith('/generate'));
  assert.equal(request.body.executionEnvironmentId,'live');assert.deepEqual(request.body.shotIds,['one']);
});

test('an offline material catalog error clears on a same-environment reconnect and retries directly in Takes',async t=>{
  let online=false;
  const f=await fixture(t,{projects:[failedAutomaticImageProject()],pollMs:30,override:url=>{
    if(url==='/api/comfy/environments')return json({items:[{id:'env',name:'My Comfy',defaultForNewWork:true,runtimeState:online?'ready':'offline',currentForNewWork:true,executionBinding:{revision:online?2:1}}]});
    if(url.endsWith('/video/catalog'))return online?json({recipes:[recipe]}):json({error:{message:'Video catalog is offline.'}},409);
    if(url.includes('/production/catalog'))return online?json(automaticImageCatalog()):json({error:{message:'Material catalog is offline.'}},409);
  }});
  await until(()=>f.root.querySelector('[data-cd-production-message]').textContent==='Material catalog is offline.');
  f.root.querySelector('[data-cd-step=takes]').click();assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,true);
  const failedReads=f.calls.filter(call=>call.url.includes('/production/catalog')).length;online=true;
  await until(()=>f.calls.filter(call=>call.url.includes('/production/catalog')).length>failedReads&&!f.root.querySelector('[data-cd-action=regenerate]').disabled);
  assert.equal(f.root.querySelector('.cd-workspace').dataset.cdActiveStage,'takes');
  assert.doesNotMatch(f.root.querySelector('[data-cd-production-message]').textContent,/catalog is offline/);
  assert.equal(f.root.querySelector('[data-cd-production-field=imageRecipeId]').value,'krea');
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
  f.click('regenerate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.executionEnvironmentId,'env');
});

test('a late offline catalog response cannot replace the ready catalog from a restarted binding of the same environment',async t=>{
  let revision=1,releasePrior,reads=0;
  const f=await fixture(t,{projects:[failedAutomaticImageProject()],pollMs:30,override:async url=>{
    if(url==='/api/comfy/environments')return json({items:[{id:'env',name:'My Comfy',defaultForNewWork:true,runtimeState:'ready',currentForNewWork:true,executionBinding:{revision}}]});
    if(url.includes('/production/catalog')){
      if(++reads===1)return new Promise(resolve=>{releasePrior=resolve;});
      return json(automaticImageCatalog());
    }
  }});
  t.after(()=>releasePrior?.(json({error:{message:'Previous binding is offline.'}},409)));
  await until(()=>releasePrior);f.root.querySelector('[data-cd-step=takes]').click();revision=2;
  await until(()=>reads===2&&!f.root.querySelector('[data-cd-action=regenerate]').disabled);
  releasePrior(json({error:{message:'Previous binding is offline.'}},409));await pause(90);
  assert.equal(reads,2);assert.equal(f.root.querySelector('.cd-workspace').dataset.cdActiveStage,'takes');
  assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,false);
  assert.equal(f.root.querySelector('[data-cd-production-field=imageRecipeId]').value,'krea');
  assert.doesNotMatch(f.root.querySelector('[data-cd-production-message]').textContent,/Previous binding is offline/);
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('a failed preparation dock keeps its terminal state while pending tasks use localized queue labels',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const project=makeProject('project-one',{production:{status:'failed',action:'images',nextAction:'generate',environmentId:'env',error:{message:'Image preparation failed before the soundtrack.'},
      tasks:[{role:'music',label:'Soundtrack',status:'pending'}]}});
    const f=await fixture(t,{locale,projects:[project]});
    assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');
    assert.match(f.root.querySelector('[data-composer-title]').textContent,locale==='en'?/Failed/:/실패/);
    assert.match(f.root.querySelector('[data-cd-production-music-status]').textContent,locale==='en'?/Waiting in queue/:/대기/);
    assert.doesNotMatch(f.root.querySelector('[data-cd-production-music-status]').textContent,/materialStage_pending/);
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
  });
});

test('Director keeps an admitted run on its recorded target while another engine becomes available',async t=>{
  let rows=[{id:'env',name:'Old owner',defaultForNewWork:true,runtimeState:'offline'}, {id:'admitted',name:'Admitted',runtimeState:'ready',currentForNewWork:true}];
  const project=makeProject('project-one',{execution:{status:'running',environmentId:'env',executionEnvironmentId:'admitted',run:{status:'running',executionEnvironmentId:'admitted'},shots:[],exports:[]}});
  const f=await fixture(t,{projects:[project],pollMs:30,override:url=>url==='/api/comfy/environments'?json({items:rows}):undefined});
  rows=[...rows.map(row=>({...row,runtimeState:'offline',currentForNewWork:false})),{id:'replacement',name:'Replacement',runtimeState:'ready',currentForNewWork:true}];
  await pause(100);assert.equal(f.root.querySelector('[data-cd-field=environmentId]').value,'admitted');
  f.click('stop');await until(()=>f.calls.some(call=>call.url.endsWith('/stop')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/stop')).body.executionEnvironmentId,undefined,'stop routes the admitted child run, never a new runtime');
  assert.equal(f.records()[0].environmentId,'env');
});

test('Director resolves an old environment encoder against the current catalog before planning',async t=>{
  const binding={adapterId:'comfy',environmentId:'live',revision:3};
  const f=await fixture(t,{projects:[makeProject('project-one',{modelId:'comfy:env:old-encoder'})],override:url=>{
    if(url==='/api/comfy/environments')return json({items:[{id:'env',defaultForNewWork:true,runtimeState:'offline'},{id:'live',runtimeState:'ready',currentForNewWork:true,executionBinding:binding}]});
    if(url.startsWith('/api/director/status'))return json({models:[{id:'comfy:live:writer',name:'Live encoder',available:true,provider:'comfy'}],ready:true,textModelId:'comfy:live:writer'});
  }});
  assert.equal(f.root.querySelector('[data-cd-field=modelId]').value,'comfy:live:writer');f.click('plan');await until(()=>f.calls.some(call=>call.url.endsWith('/plan')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.modelId,'comfy:live:writer');
  assert.equal(f.calls.find(call=>call.url.endsWith('/plan')).body.executionEnvironmentId,'live');assert.equal(f.records()[0].environmentId,'env');
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/plan')).body.executionBinding,binding);
});

test('Director native AI pins its own execution target rather than a previous video run target',async t=>{
  const project=makeProject('project-one',{ai:{status:'running',operation:'plan',executionEnvironmentId:'live'},execution:{status:'complete',executionEnvironmentId:'old-video',run:{status:'complete',executionEnvironmentId:'old-video'},shots:[],exports:[]}});
  const f=await fixture(t,{projects:[project],override:url=>url==='/api/comfy/environments'?json({items:[{id:'env',defaultForNewWork:true,runtimeState:'offline'},{id:'old-video',runtimeState:'offline'},{id:'live',runtimeState:'ready',currentForNewWork:true}]}):undefined});
  assert.equal(f.root.querySelector('[data-cd-field=environmentId]').value,'live');assert.ok(f.calls.some(call=>call.url==='/api/director/status?environmentId=live'));
});

test('Director assigns a first live storage owner to a planning-only project created without ComfyUI',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{environmentId:'',execution:null})]});
  assert.equal(f.root.querySelector('[data-cd-field=environmentId]').value,'env');f.click('generate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.environmentId,'env');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.executionEnvironmentId,'env');
});

test('local examples are labeled, scene-grouped, editable and saved independently of AI',async t=>{
  const f=await fixture(t,{projects:[],offline:true,noAI:true});f.click('new');await until(()=>!f.root.querySelector('[data-cd-action=example]').disabled);f.click('example');
  assert.match(f.root.querySelector('[data-cd-summary]').textContent,/Local example.*not AI generated/);assert.equal(f.root.querySelectorAll('.cd-shot-grid').length,1);assert.match(f.root.querySelector('[data-cd-board]').textContent,/Scene 1.*Scene 2/s);assert.equal(f.root.querySelectorAll('[data-cd-shot-id]').length,3);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);
  f.input('[data-cd-shot=prompt]','The courier pauses and looks up.');f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save')));assert.equal(f.records()[0].plan.shots[0].prompt,'The courier pauses and looks up.');assert.equal(f.calls.some(call=>call.url.endsWith('/plan')),false);
});

test('autosaves serialize and preserve a second focused edit while the first request is in flight',async t=>{
  let resolveSave,seen=0;
  const f=await fixture(t,{override:(url,options,{records})=>{
    if(!url.endsWith('/save'))return;
    if(++seen!==1)return;
    const body=JSON.parse(options.body);return new Promise(resolve=>{resolveSave=()=>{Object.assign(records[0],body);records[0].revision++;resolve(json(records[0]));};});
  }});
  const field=f.input('[data-cd-shot=prompt]','First edit');await until(()=>resolveSave);assert.equal(field.disabled,false);f.input('[data-cd-shot=prompt]','Second edit');resolveSave();
  await until(()=>seen===2&&f.records()[0].plan.shots[0].prompt==='Second edit');assert.equal(f.root.querySelector('[data-cd-shot=prompt]'),field);assert.equal(f.dom.window.document.activeElement,field);assert.equal(field.value,'Second edit');
  const saves=f.calls.filter(call=>call.url.endsWith('/save'));assert.equal(saves[0].body.revision,1);assert.equal(saves[1].body.revision,2);
});

test('polling updates clip status while preserving selected shot, focused text and preview playback element',async t=>{
  const f=await fixture(t,{pollMs:30});f.root.querySelector('[data-cd-shot-id=two]').click();const field=f.input('[data-cd-shot=description]','Hold this framing and let the courier breathe.');
  f.records()[0].execution.shots=[{id:'two',status:'complete',url:'/api/comfy/environments/env/video/jobs/two/files/0'}];f.records()[0].revision++;await until(()=>f.root.querySelector('[data-cd-preview] video'));
  const video=f.root.querySelector('[data-cd-preview] video');await pause(100);assert.equal(f.root.querySelector('[data-cd-preview] video'),video);assert.equal(f.root.querySelector('[data-cd-shot=description]'),field);assert.equal(field.value,'Hold this framing and let the courier breathe.');assert.equal(f.dom.window.document.activeElement,field);assert.equal(f.root.querySelector('[data-cd-shot-id=two]').getAttribute('aria-pressed'),'true');
});

test('idle polls read only project state while still checking the current Comfy runtime',async t=>{
  const f=await fixture(t,{pollMs:30}), full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length,
    probes=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one/state').length,
    runtimes=()=>f.calls.filter(call=>call.url==='/api/comfy/environments').length;
  const initialReads=full(),initialProbes=probes(),initialRuntimes=runtimes();let workspaceWrites=0;
  const storage=f.dom.window.Storage.prototype,original=storage.setItem;
  storage.setItem=function(...args){if(args[0]==='awiw.director.workspace.v1')workspaceWrites++;return original.apply(this,args);};
  t.after(()=>{storage.setItem=original;});
  await until(()=>probes()>=initialProbes+5&&runtimes()>initialRuntimes);
  assert.equal(full(),initialReads,'Unchanged idle work never reloads the detailed story, plan or take history.');
  assert.equal(workspaceWrites,0,'An unchanged poll does not accept and re-persist the open document.');
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('periodic idle full observations reconcile externally changed film availability without a Director revision change',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject([filmReceipt()])],pollMs:10,idleRefreshMs:30});
  const full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length,initialReads=full(),revision=f.records()[0].revision;
  assert.ok(f.root.querySelector('[data-cd-film-preview] video'));
  f.records()[0].execution.exports[0].fileAvailable=false;
  await until(()=>!f.root.querySelector('[data-cd-film-preview] video'));
  assert.equal(f.root.querySelector('[data-cd-film-status]').textContent,'File unavailable');
  assert.ok(full()>initialReads);assert.equal(f.records()[0].revision,revision);
  assert.equal(f.calls.some(call=>call.method==='POST'),false,'Reconciliation neither saves authored content nor starts generation.');
});

test('autosave and manual-save responses never defer the periodic full observation deadline',async t=>{
  const originalNow=Date.now;let clock=1000000;Date.now=()=>clock;t.after(()=>{Date.now=originalNow;});
  const f=await fixture(t,{pollMs:30,idleRefreshMs:1000}),full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length;
  const initialReads=full();clock+=600;
  f.input('[data-cd-shot=description]','A new authored detail.');
  await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
  assert.equal(full(),initialReads,'An unchanged autosave response is not itself a full media observation.');
  clock+=401;f.click('save');
  await until(()=>f.calls.filter(call=>call.url.endsWith('/save')).length===2&&!f.root.querySelector('[data-cd-action=save]').disabled);
  await until(()=>full()>initialReads,'Saving at the expired deadline must not postpone observing underlying completed media.');
});

test('returning to a visible Director view immediately reconciles unchanged-revision media and removes its listener on unmount',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject([filmReceipt()])],pollMs:100000,idleRefreshMs:100000});
  const document=f.dom.window.document,full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length,initialReads=full();
  Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  assert.equal(full(),initialReads);
  f.records()[0].execution.exports[0].fileAvailable=false;
  Object.defineProperty(document,'hidden',{configurable:true,value:false});document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  await until(()=>!f.root.querySelector('[data-cd-film-preview] video'));
  assert.equal(full(),initialReads+1);assert.equal(f.root.querySelector('[data-cd-film-status]').textContent,'File unavailable');
  f.client.unmount();const initialCalls=f.calls.length;document.dispatchEvent(new f.dom.window.Event('visibilitychange'));await pause(30);
  assert.equal(f.calls.length,initialCalls,'Unmounted views do not observe visibility events.');
});

test('an idle revision change reloads the project once and retains an unsaved focused edit',async t=>{
  // Poll observations and the independent edit debounce have separate owners.
  // A slow CI host must not turn a refresh-only assertion into an autosave race.
  t.mock.timers.enable({apis:['setTimeout','setInterval']});
  const f=await fixture(t,{pollMs:30,waitForLoad:false}), full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length;
  t.after(()=>t.mock.timers.reset());
  const settle=async check=>{for(let count=0;count<180;count++){await nextTurn();if(check())return;}assert.fail('Director controlled poll did not settle');};
  let elapsed=0;
  const advance=async milliseconds=>{elapsed+=milliseconds;t.mock.timers.tick(milliseconds);await nextTurn();};
  await settle(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
  const initialReads=full(),field=f.input('[data-cd-shot=description]','My unsaved framing stays in this draft.');
  Object.assign(f.records()[0],{name:'Updated on another page',revision:2});
  await advance(30);
  await settle(()=>f.root.querySelector('[role=tab][aria-selected=true]').textContent.includes('Updated on another page'));
  assert.equal(full(),initialReads+1);assert.equal(f.root.querySelector('[data-cd-shot=description]'),field);
  assert.equal(field.value,'My unsaved framing stays in this draft.');assert.equal(f.dom.window.document.activeElement,field);
  const initialProbes=f.calls.filter(call=>call.url.endsWith('/state')).length;
  for(let count=1;count<=2;count++){await advance(30);await settle(()=>f.calls.filter(call=>call.url.endsWith('/state')).length>=initialProbes+count);}
  assert.equal(full(),initialReads+1,'The newly accepted revision is not reloaded again while unchanged.');
  assert.equal(f.calls.some(call=>call.method==='POST'),false,'The refresh itself never saves or generates.');
  await advance(649-elapsed);
  assert.equal(f.calls.some(call=>call.method==='POST'),false,'The separate edit autosave has not reached its debounce deadline.');
  await advance(1);
  await settle(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
  const writes=f.calls.filter(call=>call.method==='POST');
  assert.equal(writes.length,1);assert.equal(writes[0].url,'/api/director/projects/project-one/save');
  assert.equal(writes[0].body.saveKind,'auto');assert.equal(writes[0].body.revision,2,'The normal autosave uses the observed remote revision.');
  assert.equal(writes[0].body.plan.shots[0].description,'My unsaved framing stays in this draft.');
  assert.equal(f.records()[0].revision,3);assert.equal(f.root.querySelector('[data-cd-shot=description]'),field);
  assert.equal(field.value,'My unsaved framing stays in this draft.');assert.equal(f.dom.window.document.activeElement,field);
});

test('remote active work and active progress continue full reads until the terminal transition',async t=>{
  const f=await fixture(t,{pollMs:30}), full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length;
  const initialReads=full();f.records()[0].ai={id:'remote-plan',status:'running',operation:'plan',phase:'directing-shot',completedStages:1,totalStages:4,createdAt:new Date().toISOString()};
  await until(()=>f.root.querySelector('[data-cd-action=plan]').disabled&&f.root.querySelector('[data-composer-detail]').textContent.includes('1/4'));
  assert.ok(full()>initialReads,'Remote active status loads full state even before the authored revision changes.');
  const activeReads=full();f.records()[0].ai.completedStages=3;
  await until(()=>f.root.querySelector('[data-composer-detail]').textContent.includes('3/4'));
  assert.ok(full()>activeReads,'Active execution observations are not gated by the project revision.');
  f.records()[0].ai.status='complete';f.records()[0].revision++;
  await until(()=>!f.root.querySelector('[data-cd-action=plan]').disabled);
  const terminalReads=full(),initialProbes=f.calls.filter(call=>call.url.endsWith('/state')).length;
  await until(()=>f.calls.filter(call=>call.url.endsWith('/state')).length>=initialProbes+3);
  assert.equal(full(),terminalReads,'A completed operation returns to cheap idle observation.');
});

test('a failed idle state read shows the connection error and recovery loads the full project',async t=>{
  let failed=false;
  const f=await fixture(t,{pollMs:30,override:url=>failed&&/^\/api\/director\/projects\/project-one(?:\/state)?$/.test(url)?json({error:{message:'Director connection interrupted'}},503):undefined});
  const full=()=>f.calls.filter(call=>call.url==='/api/director/projects/project-one').length;
  failed=true;await until(()=>!f.root.querySelector('[data-cd-error]').hidden&&f.root.querySelector('[data-cd-error]').textContent.includes('Director connection interrupted'));
  const failedReads=full();failed=false;
  await until(()=>f.root.querySelector('[data-cd-error]').hidden);
  assert.ok(full()>failedReads,'Reconnection refreshes detailed state even when its revision is unchanged.');
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('runtime connection recovery reloads catalogs even when the environment identity and binding are unchanged',async t=>{
  let disconnected=false;
  const f=await fixture(t,{pollMs:30,override:url=>disconnected&&url==='/api/comfy/environments'?json({error:{message:'Runtime list interrupted'}},503):undefined});
  const catalogs=()=>f.calls.filter(call=>call.url.endsWith('/video/catalog')).length;
  const initialCatalogs=catalogs();disconnected=true;
  await until(()=>f.root.querySelector('[data-cd-video-requirement]').textContent.includes('Runtime list interrupted'));
  disconnected=false;
  await until(()=>catalogs()>initialCatalogs&&!f.root.querySelector('[data-cd-action=generate]').disabled);
  assert.equal(f.root.querySelector('[data-cd-video-requirement]').textContent,'');
});

test('manual shot reorder preserves first-shot rules and direction notes are saved before AI revision',async t=>{
  const f=await fixture(t);f.root.querySelector('[data-cd-shot-id=two]').click();f.input('[data-cd-shot=connection]','continue');f.click('up');assert.equal(f.root.querySelector('[data-cd-shot=connection]').value,'cut');assert.equal(f.root.querySelector('[data-cd-shot=connection]').disabled,true);
  f.input('[data-cd-comment-scope]','shot');f.input('[data-cd-comment]','Make the discovery more suspenseful.');f.click('comment');assert.match(f.root.querySelector('[data-cd-notes]').textContent,/Shot two.*Pending/);
  f.click('revise');await until(()=>f.calls.some(call=>call.url.endsWith('/revise')));const saved=f.calls.filter(call=>call.url.endsWith('/save')).at(-1);assert.equal(saved.body.plan.shots[0].id,'two');assert.equal(saved.body.comments[0].shotId,'two');assert.equal(saved.body.comments[0].status,'pending');
  assert.ok(f.calls.findIndex(call=>call.url.endsWith('/save'))<f.calls.findIndex(call=>call.url.endsWith('/revise')));
});

test('the first selected shot is generated without submitting the remaining plan and its label follows only that shot takes',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const oldSecond={id:'two',status:'complete',url:'/api/comfy/environments/env/video/jobs/old-second/files/0',takes:[{promptId:'old-second',status:'complete',selected:true}]};
    const project=makeProject('project-one',{execution:{status:'partial',run:null,shots:[oldSecond],exports:[]}});
    const before=structuredClone({story:project.story,plan:project.plan});
    const f=await fixture(t,{locale,projects:[project],override:(url,options,{records})=>{
      if(!url.endsWith('/generate'))return;
      const body=JSON.parse(options.body),saved=records[0];
      assert.deepEqual(body.shotIds,['one'],'The first selected shot is the complete submitted scope.');
      saved.execution={...saved.execution,status:'complete',run:{status:'complete'},shots:[
        {id:'one',status:'complete',url:'/api/comfy/environments/env/video/jobs/first-take/files/0',takes:[{promptId:'first-take',status:'complete',selected:true}]},oldSecond]};
      saved.revision++;return json(saved);
    }});
    const selectedButton=()=>f.root.querySelector('.composer-execution-actions [data-cd-action=regenerate]');
    f.root.querySelector('[data-cd-step=takes]').click();
    assert.equal(selectedButton().hidden,false);assert.equal(selectedButton().disabled,false);
    assert.equal(selectedButton().textContent,locale==='en'?'Generate selected shot':'선택한 샷 생성');
    f.root.querySelector('[data-cd-shot-id=two]').click();
    assert.equal(selectedButton().textContent,locale==='en'?'Regenerate selected shot':'선택한 샷 재생성');
    f.root.querySelector('[data-cd-shot-id=one]').click();
    assert.equal(selectedButton().textContent,locale==='en'?'Generate selected shot':'선택한 샷 생성');
    f.click('regenerate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate'))&&!selectedButton().disabled);
    assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
    assert.equal(selectedButton().textContent,locale==='en'?'Regenerate selected shot':'선택한 샷 재생성');
    assert.deepEqual(f.records()[0].execution.shots.find(item=>item.id==='two'),oldSecond);
    assert.deepEqual({story:f.records()[0].story,plan:f.records()[0].plan},before,'Selected generation never edits authored story or shot directions.');
    f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
    f.root.querySelector('[data-cd-step=takes]').click();
    assert.equal(selectedButton().textContent,locale==='en'?'Regenerate selected shot':'선택한 샷 재생성');
    assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1,'Reloading does not generate another shot.');
  });
});

test('generation, selected regeneration and completed MP4 export use actual execution outputs',async t=>{
  const f=await fixture(t,{pollMs:30});f.click('generate');await until(()=>f.records()[0].execution.status==='running');assert.equal(f.root.querySelector('[data-cd-shot=prompt]').disabled,true);
  f.records()[0].execution={status:'complete',run:{status:'complete'},shots:f.records()[0].plan.shots.map(item=>({id:item.id,status:'complete',url:'/api/comfy/environments/env/video/jobs/'+item.id+'/files/0'})),exports:[]};f.records()[0].revision++;
  await until(()=>!f.root.querySelector('[data-cd-action=export]').disabled);assert.match(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),/^\/api\/comfy\//);f.click('export');await until(()=>f.root.querySelector('[data-cd-film-info] a'));
  assert.equal(f.root.querySelector('[data-cd-film-info] a').getAttribute('href'),'/api/comfy/environments/env/video/project-exports/export-one/file');assert.deepEqual(f.calls.find(call=>call.url.endsWith('/export')).body,{revision:3,saveFilm:true,format:'mp4'});
  f.root.querySelector('[data-cd-shot-id=two]').click();f.click('regenerate');await until(()=>f.calls.filter(call=>call.url.endsWith('/generate')).length===2);assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/generate')).at(-1).body.shotIds,['two']);
});

test('H3 generation waits for the existing installation notice receipt and cancellation submits no video',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{recipeId:'minimax-h3'})],selectedRecipe:h3});f.click('generate');await until(()=>f.root.querySelector('.cv-model-notice[open]'));assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.root.querySelector('[data-cvmn-cancel]').click();await until(()=>!f.root.querySelector('[data-cd-action=generate]').disabled);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.click('generate');await until(()=>f.root.querySelector('.cv-model-notice[open] [data-cvmn-confirm]')&&!f.root.querySelector('[data-cvmn-confirm]').disabled);f.root.querySelector('[data-cvmn-confirm]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const receipt=f.calls.findIndex(call=>call.url==='/api/comfy/model-notices/minimax-h3'&&call.method==='POST'),generation=f.calls.findIndex(call=>call.url.endsWith('/generate'));assert.ok(receipt>=0&&receipt<generation);
});

test('source picker uses local registered image identity and conflict recovery keeps unsaved edits visible',async t=>{
  let conflict=false;const f=await fixture(t,{override:url=>url.endsWith('/save')&&conflict?json({error:{code:'director_revision_conflict',message:'This Director project changed. Reload its latest version before saving.'}},409):undefined});
  f.click('library');await until(()=>f.root.querySelector('[data-ies-choose]'));assert.match(f.root.querySelector('.ies-dialog').textContent,/Choose a starting image.*opening frame.*Use starting image/);f.root.querySelector('[data-ies-choose]').click();await until(()=>f.records()[0].plan.shots[0].sourceId==='image-one');const imported=f.calls.find(call=>call.url.endsWith('/video/sources'));assert.deepEqual(imported.body,{assetId:'asset-image'});
  conflict=true;f.input('[data-cd-shot=prompt]','Keep my local direction.');f.click('save');await until(()=>f.root.querySelector('[data-cd-action=reload]'));assert.equal(f.root.querySelector('[data-cd-shot=prompt]').value,'Keep my local direction.');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.click('reload');await until(()=>!f.root.querySelector('[data-cd-action=generate]').disabled);assert.equal(f.root.querySelector('[data-cd-shot=prompt]').value,f.records()[0].plan.shots[0].prompt);
});

test('media URL boundary rejects external and malformed URLs',()=>{
  for(const url of ['https://evil/video.mp4','//evil/video.mp4','javascript:alert(1)','/api/comfy/\\evil','/api/comfy/../../private','/api/comfy/%2e%2e/private','/api/gallery/\nfile'])assert.equal(safeDirectorMediaUrl(url),'',url);
  assert.equal(safeDirectorMediaUrl('/api/comfy/environments/env/video/jobs/a/files/0'),'/api/comfy/environments/env/video/jobs/a/files/0');
});

test('finished film shows the actual export receipt, local path, download and its own elapsed time offline',async t=>{
  const receipt=filmReceipt(),f=await fixture(t,{projects:[completedFilmProject([receipt])],offline:true});
  const video=f.root.querySelector('[data-cd-film-preview] video');assert.equal(video.getAttribute('src'),receipt.url);assert.equal(video.controls,true);
  assert.match(f.root.querySelector('[data-cd-film-info]').textContent,/My film\.mp4.*60\.04 s.*512 × 768.*24 fps.*Audio on.*10\.7 MiB/s);
  assert.equal(f.root.querySelector('[data-cd-film-info] code').textContent,receipt.storagePath);
  assert.equal(f.root.querySelector('.cd-film-location > strong').textContent,'Assembly copy');assert.match(f.root.querySelector('.cd-film-location > p').textContent,/Save the film to your chosen folder to add it to video Assets/);assert.doesNotMatch(f.root.querySelector('.cd-film-location').textContent,/Saved on this PC|The saved film is available/);assert.equal(f.root.querySelector('[data-cd-film-info] a[href^="#assets/videos"]'),null);
  const download=f.root.querySelector('[data-cd-film-info] a');assert.equal(download.getAttribute('href'),receipt.url);assert.equal(download.getAttribute('download'),'My film.mp4');
  assert.equal(f.root.querySelector('[data-cd-film-status]').textContent,'Film assembled');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Film assembled');assert.equal(f.root.querySelector('[data-composer-elapsed]').textContent,'Elapsed 0:10');
  let copied;Object.defineProperty(f.dom.window.navigator,'clipboard',{value:{writeText:async value=>{copied=value;}}});f.click('copy-film-path');await until(()=>copied);assert.equal(copied,receipt.storagePath);assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('export polling displays assembly and then the finished film without restarting playback',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject()],pollMs:30,override:(url,options,{records})=>{
    if(!url.endsWith('/export'))return;
    records[0].execution.exports.push(filmReceipt('film-new',{status:'exporting',createdAt:new Date(Date.now()-5000).toISOString(),finishedAt:null}));records[0].revision++;return json(records[0]);
  }});
  f.click('export');await until(()=>f.records()[0].execution.exports.length&&f.root.querySelector('[data-cd-film-status]').textContent==='Assembling & saving…');
  assert.match(f.root.querySelector('[data-cd-film-message]').textContent,/Joining 6 clips/);assert.equal(f.root.querySelector('[data-cd-film-preview] video'),null);assert.equal(f.root.querySelector('[data-composer-progress] progress').hasAttribute('value'),false);
  Object.assign(f.records()[0].execution.exports[0],filmReceipt('film-new'));f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-film-preview] video'));const video=f.root.querySelector('[data-cd-film-preview] video');video.currentTime=17;
  await pause(120);assert.equal(f.root.querySelector('[data-cd-film-preview] video'),video);assert.equal(video.currentTime,17);assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Film assembled');assert.equal(f.root.querySelector('[data-composer-elapsed]').textContent,'Elapsed 0:10');
});

test('export history defaults to newest and preserves an explicit selection through polls and project switches',async t=>{
  const older=filmReceipt('older',{filename:'First film.mp4',duration:30}),latest=filmReceipt('latest'),other=makeProject('project-two',{...completedFilmProject([filmReceipt('older',{filename:'Other project.mp4'})]),id:'project-two',name:'project-two'});
  const f=await fixture(t,{projects:[completedFilmProject([older,latest]),other],pollMs:30,workspace:{openIds:['project-one','project-two'],activeId:'project-one'}});
  assert.equal(f.root.querySelector('[data-cd-film-preview] video').getAttribute('src'),latest.url);assert.equal(f.root.querySelectorAll('[data-cd-export-id]').length,2);
  f.root.querySelector('[data-cd-export-id=older]').click();const video=f.root.querySelector('[data-cd-film-preview] video');await pause(110);assert.equal(f.root.querySelector('[data-cd-film-preview] video'),video);assert.match(f.root.querySelector('[data-cd-film-info]').textContent,/First film\.mp4.*30 s/s);
  f.root.querySelector('[data-cd-action=open-project][data-cd-project-id=project-two]').click();await until(()=>f.root.querySelector('[data-cd-film-info]').textContent.includes('Other project.mp4'));assert.notEqual(f.root.querySelector('[data-cd-film-preview] video'),video);assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('failed or missing exports show a visible failure and keep previous completed exports accessible',async t=>{
  const latest=filmReceipt('broken',{status:'failed',error:{message:'Encoder failed to join the clips.'}}),f=await fixture(t,{projects:[completedFilmProject([filmReceipt('good'),latest])],pollMs:30});
  assert.match(f.root.querySelector('[data-cd-film-message]').textContent,/Encoder failed/);assert.equal(f.root.querySelector('[data-cd-film-preview] video'),null);assert.equal(f.root.querySelector('[data-cd-film-info] a'),null);assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Failed');
  f.root.querySelector('[data-cd-export-id=good]').click();assert.ok(f.root.querySelector('[data-cd-film-preview] video'));
  f.records()[0].execution.exports[0].fileAvailable=false;f.records()[0].revision++;await until(()=>!f.root.querySelector('[data-cd-film-preview] video'));assert.equal(f.root.querySelector('[data-cd-film-status]').textContent,'File unavailable');assert.equal(f.root.querySelector('[data-cd-film-info] a'),null);assert.equal(f.root.querySelector('[data-cd-action=copy-film-path]'),null);
  f.records()[0].execution.exports[0].fileAvailable=true;f.records()[0].execution.exports[0].url='https://external.invalid/private.mp4';f.records()[0].revision++;await pause(100);assert.equal(f.root.querySelector('[data-cd-film-preview] video'),null);assert.equal(f.root.querySelector('[data-cd-film-info] a'),null);
});

test('film playback errors stay local and retry preserves the saved export',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject([filmReceipt()])]});const video=f.root.querySelector('[data-cd-film-preview] video');video.dispatchEvent(new f.dom.window.Event('error'));
  assert.equal(f.root.querySelector('[data-cd-film-playback-error]').hidden,false);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.ok(f.root.querySelector('[data-cd-film-info] a'));
  f.click('retry-film-preview');assert.equal(f.root.querySelector('[data-cd-film-playback-error]').hidden,true);assert.notEqual(f.root.querySelector('[data-cd-film-preview] video'),video);assert.equal(f.records()[0].execution.exports.length,1);assert.equal(f.calls.some(call=>call.method==='POST'),false);
});

test('an exporting placeholder changes to a terminal failure and interrupted exports retain their recovery explanation',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject([filmReceipt('active',{status:'exporting',finishedAt:null})])],pollMs:30});
  assert.equal(f.root.querySelector('.cd-film-empty strong').textContent,'Assembling & saving…');
  Object.assign(f.records()[0].execution.exports[0],{status:'failed',error:{message:'Could not encode the film.'},finishedAt:'2026-10-07T10:29:41.700Z'});
  await until(()=>f.root.querySelector('.cd-film-empty strong').textContent==='Failed');assert.match(f.root.querySelector('[data-cd-film-message]').textContent,/Could not encode/);
  Object.assign(f.records()[0].execution.exports[0],{status:'interrupted',error:{message:'AWIW stopped before the export finished. Export the selected clips again.'}});f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-film-status]').textContent==='Interrupted');assert.match(f.root.querySelector('[data-cd-film-message]').textContent,/AWIW stopped before the export finished/);assert.equal(f.root.querySelector('.cd-film-empty strong').textContent,'Interrupted');assert.equal(f.root.querySelector('[data-composer-title]').textContent,'Interrupted');assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Export the selected clips again/);
});

test('an empty film result and Korean completed receipt use clear localized labels',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject()],locale:'ko',pollMs:30});assert.match(f.root.querySelector('.cd-film-result').textContent,/아직 저장된 영상이 없습니다.*하나의 영상으로 합쳐.*폴더에 저장.*에셋/s);assert.equal(f.root.querySelector('[data-cd-film-info] a'),null);
  f.records()[0].execution.exports.push(filmReceipt());f.records()[0].revision++;await until(()=>f.root.querySelector('[data-cd-film-preview] video'));assert.equal(f.root.querySelector('[data-cd-film-status]').textContent,'영상 조립 완료');assert.match(f.root.querySelector('[data-cd-film-info]').textContent,/60\.04초.*조립본 위치.*파일 경로 복사/s);assert.doesNotMatch(f.root.querySelector('.cd-film-result').textContent,/composerDirector\.|Film assembled|Saved on this PC/);
});

test('an experimental native writer requires explicit model selection before planning',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{modelId:''})],override:url=>url.startsWith('/api/director/status')?json({models:[{id:'writer',name:'Qwen3 native',available:true,verified:false}],ready:true,textModelId:'',requiresModelSelection:true,message:'Select a writing model explicitly.'}):undefined});
  assert.equal(f.root.querySelector('[data-cd-field=modelId]').value,'');assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);assert.match(f.root.textContent,/Select a writing model explicitly/);
  assert.equal(f.root.querySelector('[data-cd-action=ai-settings]').hidden,true,'available models are selected inline in Director');
  f.input('[data-cd-field=modelId]','writer');f.click('plan');await until(()=>f.calls.some(call=>call.url.endsWith('/plan')));assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.modelId,'writer');
});

test('comments added during AI work cannot overwrite the completed screenplay during polling',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{ai:{id:'ai-one',status:'running',operation:'plan'}})],pollMs:30});
  f.input('[data-cd-comment]','Keep the final reveal quiet.');f.click('comment');
  f.records()[0].plan={title:'New AI plan',synopsis:'A new outline',bible:'Updated continuity.',script:'The courier opens the rooftop door.',shots:[makeShot('new-shot')]};f.records()[0].ai.status='complete';f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-summary]').textContent.includes('New AI plan'));assert.match(f.root.querySelector('[data-cd-notes]').textContent,/Keep the final reveal quiet/);assert.equal(f.root.querySelectorAll('[data-cd-shot-id]').length,1);
  f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save')));assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.plan.title,'New AI plan');assert.equal(f.records()[0].comments[0].text,'Keep the final reveal quiet.');
});

test('removing the final shot saves a null plan and allows a fresh shot to be added',async t=>{
  const project=makeProject();project.plan.shots=[makeShot('one')];const f=await fixture(t,{projects:[project]});f.click('remove');f.click('save');await until(()=>f.records()[0].plan===null);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.click('add');assert.equal(f.root.querySelectorAll('[data-cd-shot-id]').length,1);f.input('[data-cd-shot=prompt]','A fresh shot');f.click('save');await until(()=>f.records()[0].plan?.shots?.[0]?.prompt==='A fresh shot');
});

test('actual model-grid duration and output-waiting state are rendered, and exports have no false stop control',async t=>{
  const project=makeProject('project-one',{execution:{status:'exporting',run:{status:'complete'},shots:[{id:'one',status:'complete',url:'/api/comfy/environments/env/video/jobs/one/files/0',actualDuration:5.1667},{id:'two',status:'awaiting-output'}],exports:[{id:'export-one',status:'exporting'}]}});const f=await fixture(t,{projects:[project]});
  assert.match(f.root.querySelector('[data-cd-output-length]').textContent,/5\.17 s generated/);assert.match(f.root.querySelector('[data-cd-board]').textContent,/Waiting for video file/);assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,true);assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);
});

test('a saved starting-image reference restores its local preview without importing it again',async t=>{
  const project=makeProject();project.plan.shots[0].sourceId='saved-image';const f=await fixture(t,{projects:[project]});
  assert.equal(f.root.querySelector('[data-cd-image] img').getAttribute('src'),'/api/comfy/environments/env/video/sources/saved-image/file');assert.equal(f.calls.some(call=>call.url.endsWith('/video/sources')&&call.method==='POST'),false);
});

test('empty saved settings visibly resolve the execution defaults without rewriting the draft',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{videoSettings:{}})]});
  for(const key of ['width','height','fps','steps','cfg','seed'])assert.equal(f.root.querySelector(`[data-cd-setting=${key}]`).value,String(recipe.defaults[key]));
  assert.equal(f.root.querySelector('[data-cd-model=primary]').value,models.primary);
  const drawer=f.root.querySelector('[data-cd-settings]').closest('details');assert.equal(drawer.open,false,'settings drawer starts closed');drawer.open=true;assert.equal(f.root.querySelector('[data-cd-setting=width]').value,'640');
  assert.match(f.root.querySelector('[data-cd-settings-summary]').textContent,/640 × 384.*24 fps.*20 steps.*Audio off.*Seed 0/);
  assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  assert.deepEqual(f.records()[0].videoSettings,{});assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
  assert.equal(f.root.querySelector('[data-cd-action=generate]').closest('footer').parentElement.className,'cd-workspace');
});

test('reapplying the same model defaults does not save a sparse default or invalidate finished work',async t=>{
  const selectedRecipe={...recipe,defaults:{...recipe.defaults,recipeId:recipe.id,output:{folder:'',embedWorkflow:true,format:'mp4'}}};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{videoSettings:{}})]});
  f.click('defaults');await pause(700);assert.deepEqual(f.records()[0].videoSettings,{});assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
});

test('setting merge preserves user overrides, audio off, zero seed and deliberately cleared model files',async t=>{
  const selectedRecipe={...recipe,defaults:{...recipe.defaults,generateAudio:true,output:{format:'mp4',embedWorkflow:true}}};
  const saved={width:768,seed:0,generateAudio:false,models:{primary:''},output:{folder:'custom'}};
  const effective=directorVideoSettings(selectedRecipe,saved);
  assert.equal(effective.width,768);assert.equal(effective.height,384);assert.equal(effective.generateAudio,false);assert.equal(effective.models.primary,'');assert.equal(effective.models.vae,models.vae);assert.deepEqual(effective.output,{format:'mp4',embedWorkflow:true,folder:'custom'});assert.deepEqual(saved.models,{primary:''});
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{videoSettings:saved})]});
  assert.equal(f.root.querySelector('[data-cd-setting=width]').value,'768');assert.equal(f.root.querySelector('[data-cd-setting=generateAudio]').checked,false);assert.equal(f.root.querySelector('[data-cd-model=primary]').value,'');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,true);
  f.input('[data-cd-model=primary]',models.primary);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
});

test('invalid or cleared numeric settings cannot silently generate from the previously saved value',async t=>{
  const f=await fixture(t),width=f.input('[data-cd-setting=width]','');
  assert.equal(width.validity.valueMissing,true);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,true);assert.equal(f.records()[0].videoSettings.width,640);
  f.input('[data-cd-setting=width]','641');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.input('[data-cd-setting=width]','768');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);assert.match(f.root.querySelector('[data-cd-settings-summary]').textContent,/768 × 384/);
  f.input('[data-cd-setting=random]',true);assert.equal(f.root.querySelector('[data-cd-setting=seed]').disabled,true);assert.match(f.root.querySelector('[data-cd-settings-summary]').textContent,/New seed for each shot/);
});

test('model-fixed fps and unsupported guidance remain visible without editable controls',async t=>{
  const selectedRecipe={...h3,limits:{...h3.limits,fps:{min:24,max:24}},defaults:{...h3.defaults,cfg:1}};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{}})]});
  assert.equal(f.root.querySelector('[data-cd-setting=fps]').readOnly,true);assert.equal(f.root.querySelector('[data-cd-setting=cfg]').disabled,true);assert.equal(f.root.querySelector('[data-cd-setting=cfg]').value,'1');
});

test('an unavailable audio backend lets users turn an audio-on default off to generate silent video',async t=>{
  const selectedRecipe={...recipe,defaults:{...recipe.defaults,generateAudio:true},audioSupport:{available:false}};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{videoSettings:{}})]});
  const audio=f.root.querySelector('[data-cd-setting=generateAudio]');assert.equal(audio.checked,true);assert.equal(audio.disabled,false);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.input('[data-cd-setting=generateAudio]',false);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);assert.equal(audio.disabled,true);assert.match(f.root.querySelector('[data-cd-settings-summary]').textContent,/Audio off/);
});

test('Director dock follows actual steps and phases, loses stale measurements on connection failure, and recovers',async t=>{
  let failed=false;
  const run={id:'run-one',status:'running',phase:'generating',executionEnvironmentId:'env',currentSceneId:'two',currentPromptId:'job-two',sceneIds:['one','two'],startedAt:'2026-10-07T01:00:00Z'};
  const job={runId:run.id,promptId:run.currentPromptId,environmentId:'env',status:'running',stage:{id:'sampling'},startedAt:'2026-10-07T01:00:10Z',settings:recipe.defaults,progress:{promptId:run.currentPromptId,node:{value:3,max:20}}};
  const execution={status:'running',run,shots:[{id:'one',status:'complete'},{id:'two',status:'running'}],exports:[],videoProject:{environmentId:'env',scenes:[{id:'two',name:'Shot two',settings:recipe.defaults,selectedCandidateId:job.promptId,candidates:[job]}]}};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution})],pollMs:30,override:url=>failed&&url==='/api/director/projects/project-one'?json({error:{message:'Progress service unavailable'}},503):undefined});
  const dock=f.root.querySelector('[data-composer-execution]'),gauge=dock.querySelector('progress');
  assert.equal(dock.dataset.state,'running');assert.equal(gauge.value,3);assert.equal(gauge.max,20);assert.equal(dock.querySelector('[data-composer-measurement]').textContent,'15%');assert.match(dock.textContent,/Shot 2\/2: Shot two.*Step 3\/20.*640 × 384/);assert.match(dock.textContent,/Elapsed/);
  assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,false);
  f.records()[0].execution.videoProject.scenes[0].candidates[0].stage={id:'decoding'};
  await until(()=>dock.querySelector('[data-composer-title]').textContent==='Decoding video');assert.equal(gauge.hasAttribute('value'),false);
  failed=true;await until(()=>dock.dataset.state==='disconnected');assert.equal(gauge.hasAttribute('value'),false);assert.match(dock.textContent,/Progress service unavailable/);
  failed=false;f.records()[0].execution.videoProject.scenes[0].candidates[0].stage={id:'sampling'};
  await until(()=>dock.dataset.state==='running'&&gauge.hasAttribute('value'));assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);assert.equal(gauge.value,3);
});

test('completed clip settings use its confirmed take while editable settings can differ',async t=>{
  const settings={...recipe.defaults,width:1024,steps:8,seed:123};
  const execution={status:'complete',run:{id:'old-run',status:'complete'},shots:[{id:'one',status:'complete',actualDuration:5.1667,url:'/api/comfy/environments/env/video/jobs/one/files/0'}],exports:[],videoProject:{scenes:[{id:'one',selectedCandidateId:'old-job',candidates:[{promptId:'old-job',settings}]}]}};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution})]});
  assert.match(f.root.querySelector('[data-cd-output-length]').textContent,/Applied settings: 1024 × 384.*8 steps.*Seed 123/);assert.match(f.root.querySelector('[data-cd-settings-summary]').textContent,/640 × 384.*20 steps.*Seed 0/);
});

test('an unverified plan keeps its saved clip visible and explains why export must wait',async t=>{
  const p=makeProject('project-one',{execution:{status:'complete',planComparisonAvailable:false,run:{status:'complete'},shots:['one','two'].map(id=>({id,status:'complete',url:'/api/comfy/environments/env/video/jobs/'+id+'/files/0'})),exports:[]}});
  const f=await fixture(t,{projects:[p],offline:true});assert.ok(f.root.querySelector('[data-cd-preview] video'));assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);assert.match(f.root.querySelector('[data-cd-export-help]').textContent,/Saved clips are available.*verify the current settings/);
});

test('inspiration imports as thumbnails with automatic analysis and one shared story direction',async t=>{
  const f=await fixture(t);f.click('reference-library');await until(()=>f.root.querySelector('[data-ies-choose]'));f.root.querySelector('[data-ies-choose]').click();
  await until(()=>f.records()[0].references?.length===1);const reference=f.records()[0].references[0];
  assert.equal(reference.sourceId,'image-one');assert.equal(reference.role,'auto');assert.equal(f.records()[0].plan.shots[0].sourceId,'');
  assert.ok(f.root.querySelector('[data-cd-references] img'));assert.equal(f.root.querySelector('[data-cd-ref-field]'),null);
  f.input('[data-cd-field=idea]','Use all images as one mystery in a rooftop garden.');f.click('save');await until(()=>f.records()[0].idea.includes('one mystery'));
  assert.equal(f.records()[0].references[0].description,'');assert.equal(f.root.querySelectorAll('[data-cd-field=idea]').length,1);
  f.root.querySelector('[data-cd-remove-reference]').click();f.click('save');await until(()=>f.records()[0].references.length===0);
});

test('Ref2VA exposes reference authoring but blocks generation until each shot has an explicit reference',async t=>{
  const selectedRecipe={...h3,id:'minimax-h3-ref2va',family:'h3',supportsReferenceImages:true,modes:['reference']};
  const references=[{id:'ref-one',sourceId:'image-one',label:'Courier',role:'character',description:'Same charcoal jacket.'}];
  const project=makeProject('project-one',{recipeId:selectedRecipe.id,videoSettings:{...selectedRecipe.defaults},references});
  const f=await fixture(t,{selectedRecipe,projects:[project]});assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-cd-generation-requirement]').textContent,/at least one assigned image/);
  f.input('[data-cd-shot-reference]',true);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
  f.root.querySelector('[data-cd-shot-id=two]').click();f.input('[data-cd-shot-reference]',true);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  assert.equal(f.root.querySelector('[data-cd-shot=connection] option[value=continue]').disabled,false);
});

test('sampling profiles apply their steps while preserving custom size and exposing missing acceleration setup',async t=>{
  const selectedRecipe={...h3,samplingProfiles:[{id:'base',name:'Base',steps:20,sampler:'res_multistep',scheduler:'simple',available:true},{id:'turbo',name:'Turbo 4',steps:4,sampler:'euler',scheduler:'simple',videoShift:12,audioShift:3,loraRequired:true,loraPattern:'^turbo\\.safetensors$',loraFileName:'turbo.safetensors',matchingLoras:[],available:false}],loraSupport:{available:true,clip:false}};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:selectedRecipe.id,videoSettings:{...h3.defaults,width:768}})]});
  f.input('[data-cd-setting=samplingProfileId]','turbo');assert.equal(f.root.querySelector('[data-cd-setting=steps]').value,'4');assert.equal(f.root.querySelector('[data-cd-setting=width]').value,'768');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-cd-profile-help]').textContent,/Install turbo\.safetensors/);assert.equal(f.root.querySelector('[data-cd-profile-repair]').hidden,true);
  f.click('save');await until(()=>f.records()[0].videoSettings.samplingProfileId==='turbo');assert.equal('videoShift' in f.records()[0].videoSettings,false);assert.equal('sampler' in f.records()[0].videoSettings,false);
  f.input('[data-cd-setting=steps]','8');assert.equal(f.root.querySelector('[data-cd-setting=samplingProfileId]').value,'');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
});

test('choosing an installed acceleration profile configures its LoRA and keeps style settings and video dimensions',async t=>{
  const selectedRecipe=acceleratedRecipe(),style={name:'styles/film.safetensors',strengthModel:.65,strengthClip:.3,phase:'both'};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{...h3.defaults,width:768,seed:42,generateAudio:false,loras:[style]}})]});
  f.input('[data-cd-setting=samplingProfileId]','turbo');
  assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  assert.match(f.root.querySelector('[data-cd-profile-help]').textContent,/Acceleration LoRA configured automatically/);
  assert.equal(f.root.querySelector('[data-cd-lora-weight="0"]').disabled,true);
  assert.equal(f.root.querySelector('[data-cd-remove-lora="0"]').disabled,true);
  assert.equal(f.root.querySelector('[data-cd-lora-weight="1"]').disabled,false);
  f.click('save');await until(()=>f.records()[0].videoSettings.samplingProfileId==='turbo');
  const settings=f.records()[0].videoSettings;
  assert.deepEqual(settings.loras,[{name:accelerationFile,strengthModel:1,strengthClip:0,phase:'both'},style]);
  assert.equal(settings.steps,4);assert.equal(settings.width,768);assert.equal(settings.seed,42);assert.equal(settings.generateAudio,false);
  assert.equal('sampler' in settings,false);assert.equal('videoShift' in settings,false);
  f.input('[data-cd-setting=steps]','8');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  f.click('save');await until(()=>f.records()[0].videoSettings.steps===8);assert.deepEqual(f.records()[0].videoSettings.loras,[style]);assert.equal(f.records()[0].videoSettings.samplingProfileId,'');
});

test('a saved acceleration LoRA with the picker text weight remains untouched on open and is repaired in one action',async t=>{
  const selectedRecipe=acceleratedRecipe(),style={name:'H3/turbo-folder/style.safetensors',strengthModel:.6,strengthClip:.25,phase:'both'};
  const invalid={name:accelerationFile,strengthModel:1,strengthClip:1,phase:'both'};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{...h3.defaults,steps:4,samplingProfileId:'turbo',loras:[style,invalid]}})]});
  assert.deepEqual(f.records()[0].videoSettings.loras,[style,invalid]);assert.equal(f.calls.some(call=>call.url.endsWith('/save')),false);
  assert.match(f.root.querySelector('[data-cd-profile-help]').textContent,/saved acceleration settings.*automatically/);
  assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-profile-repair]').hidden,false);
  f.click('apply-profile');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  f.click('save');await until(()=>f.records()[0].videoSettings.loras[0].strengthClip===0);
  assert.deepEqual(f.records()[0].videoSettings.loras,[{name:accelerationFile,strengthModel:1,strengthClip:0,phase:'both'},style]);
  f.input('[data-cd-setting=samplingProfileId]','base');f.click('save');await until(()=>f.records()[0].videoSettings.samplingProfileId==='base');assert.deepEqual(f.records()[0].videoSettings.loras,[style]);
});

test('repair replaces a previous engine acceleration path with the current installed file',async t=>{
  const old={name:accelerationFile.replace('H3\\','old\\'),strengthModel:1,strengthClip:0,phase:'both'},selectedRecipe=acceleratedRecipe();
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{...h3.defaults,steps:4,samplingProfileId:'turbo',loras:[old]}})]});
  assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-profile-repair]').hidden,false);
  f.click('apply-profile');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);f.click('save');await until(()=>f.records()[0].videoSettings.loras[0].name===accelerationFile);
});

test('adding a dedicated LoRA through the shared picker selects its profile and overrides only its text weight',async t=>{
  const selectedRecipe=acceleratedRecipe(),style={name:'styles/film.safetensors',strengthModel:.6,strengthClip:.25,phase:'both'};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{...h3.defaults,samplingProfileId:'base',loras:[style]}})],override:url=>url.endsWith('/video/catalog')?json({recipes:[selectedRecipe],options:{loras:[accelerationFile]}}):url.startsWith('/api/models?')?json({items:[],total:0}):undefined});
  f.click('add-lora');await until(()=>f.root.querySelector('[data-clp-tab=files]'));f.root.querySelector('[data-clp-tab=files]').click();f.root.querySelector('[data-clp-action=add-file]').click();
  await until(()=>f.root.querySelector('[data-cd-setting=samplingProfileId]').value==='turbo');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
  f.root.querySelector('[data-clp-action=close]').click();f.click('save');await until(()=>f.records()[0].videoSettings.samplingProfileId==='turbo');
  assert.deepEqual(f.records()[0].videoSettings.loras,[{name:accelerationFile,strengthModel:1,strengthClip:0,phase:'both'},style]);
});

test('automatic acceleration setup refuses a seventeenth LoRA without removing a style or changing the draft',async t=>{
  const selectedRecipe=acceleratedRecipe(),styles=Array.from({length:16},(_,index)=>({name:`style-${index}.safetensors`,strengthModel:.5,strengthClip:.2,phase:'both'}));
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:h3.id,videoSettings:{...h3.defaults,samplingProfileId:'base',loras:styles}})]});
  f.input('[data-cd-setting=samplingProfileId]','turbo');assert.equal(f.root.querySelector('[data-cd-setting=samplingProfileId]').value,'base');assert.equal(f.root.querySelector('[data-cd-setting=steps]').value,'20');assert.match(f.root.querySelector('[data-cd-error]').textContent,/at most 16 LoRAs/);assert.deepEqual(f.records()[0].videoSettings.loras,styles);
  f.root.querySelector('[data-cd-remove-lora="0"]').click();f.input('[data-cd-setting=samplingProfileId]','turbo');assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);f.click('save');await until(()=>f.records()[0].videoSettings.samplingProfileId==='turbo');assert.deepEqual(f.records()[0].videoSettings.loras.slice(1),styles.slice(1));
});

test('previewing a completed take does not choose it; explicit selection persists the reviewed candidate',async t=>{
  const takes=['take-a','take-b'].map((promptId,index)=>({promptId,status:'complete',url:`/api/comfy/environments/env/video/jobs/${promptId}/files/0`,settings:{...recipe.defaults,seed:index+1},selected:index===0}));
  const output={id:'one',status:'complete',selectedPromptId:'take-a',url:takes[0].url,takes};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[output],exports:[],run:{status:'complete'}}})]});
  f.root.querySelector('[data-cd-take-id=take-b]').click();assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),takes[1].url);assert.equal(f.records()[0].execution.shots[0].selectedPromptId,'take-a');assert.equal(f.calls.some(call=>call.url.endsWith('/select-take')),false);
  f.click('select-take');await until(()=>f.records()[0].execution.shots[0].selectedPromptId==='take-b');assert.deepEqual(f.calls.find(call=>call.url.endsWith('/select-take')).body,{revision:1,shotId:'one',promptId:'take-b'});assert.equal(f.root.querySelector('[data-cd-action=select-take]'),null);
});

test('stale takes retain playable output, explain regeneration and cannot silently be selected for export',async t=>{
  const take={promptId:'old-take',status:'complete',url:'/api/comfy/environments/env/video/jobs/old/files/0',settings:recipe.defaults,stale:true,staleReason:'The reference changed.'};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',stale:true,selectedPromptId:'selected-new',takes:[take]}],exports:[]}})]});
  f.root.querySelector('[data-cd-take-id=old-take]').click();assert.ok(f.root.querySelector('[data-cd-preview] video'));assert.match(f.root.querySelector('[data-cd-stale]').textContent,/Regenerate.*reference changed/);assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);assert.ok(f.root.querySelector('[data-cd-take-actions] [data-cd-action=regenerate]'));
});

test('a passed take requiring the updated review remains playable and blocked without claiming changed generation settings',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const take={promptId:'old-review',status:'complete',url:'/api/comfy/environments/env/video/jobs/old-review/files/0',settings:structuredClone(recipe.defaults),stale:true,staleReason:'quality-review-required',selectable:false,qualityReview:{required:true,status:'passed',passed:true,issues:[],boundaryInspection:{version:1,passed:true}}};
    const project=makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',stale:true,staleReason:'quality-review-required',takes:[take]},{id:'two',status:'complete',stale:true,staleReason:'plan-changed',url:'/api/comfy/environments/env/video/jobs/changed/files/0'}],exports:[],run:{status:'complete'}}});
    const before=structuredClone(project),f=await fixture(t,{locale,projects:[project]});
    f.root.querySelector('[data-cd-take-id=old-review]').click();
    const video=f.root.querySelector('[data-cd-preview] video'),help=f.root.querySelector('[data-cd-stale]');
    assert.equal(video.getAttribute('src'),take.url);assert.equal(video.controls,true);assert.equal(help.hidden,false);
    assert.match(help.textContent,locale==='en'?/needs its action and continuity check/:/행동과 장면 연결 검토를 통과한 뒤/);
    assert.doesNotMatch(help.textContent,/generation settings changed|Regenerate|설정이 변경|다시 생성|quality-review-required/);
    assert.equal(f.root.querySelector('[data-cd-shot-id=one] .cd-state').textContent,locale==='en'?'Checking required':'검토 필요');
    assert.equal(f.root.querySelector('[data-cd-shot-id=two] .cd-state').textContent,locale==='en'?'Needs regeneration':'재생성 필요');
    assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);
    f.root.querySelector('[data-cd-action=select-take]').click();f.root.querySelector('[data-cd-action=export]').click();
    assert.equal(f.calls.some(call=>/\/(select-take|export)$/.test(call.url)),false);assert.deepEqual(f.records()[0],before);
    f.root.querySelector('[data-cd-shot-id=two]').click();assert.match(f.root.querySelector('[data-cd-stale]').textContent,locale==='en'?/generation settings changed.*Regenerate/:/설정이 변경.*다시 생성/);
  });
});

test('rejected visually checked takes remain previewable but cannot be admitted by Use take',async t=>{
  const take={promptId:'rejected-take',status:'complete',url:'/api/comfy/environments/env/video/jobs/rejected/files/0',settings:recipe.defaults,selectable:false,qualityReview:{required:true,status:'rejected',passed:false,issues:[{message:'The handoff did not happen.'}]}};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[{id:'one',status:'failed',takes:[take]}],exports:[]}})]});
  f.root.querySelector('[data-cd-take-id=rejected-take]').click();assert.ok(f.root.querySelector('[data-cd-preview] video'));assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);assert.match(f.root.querySelector('[data-cd-takes]').textContent,/Needs repair/);assert.match(f.root.querySelector('[data-cd-stale]').textContent,/cannot be used.*handoff did not happen/);assert.equal(f.root.querySelector('[data-cd-stale]').hidden,false);
});

test('camera advisories stay visible without claiming a physical failure or admitting an unrelated failed take',async t=>{
  const warning={code:'camera',verdict:'failed',message:'The camera tracked instead of panning.'};
  const approved={promptId:'camera-advisory',status:'complete',url:'/api/comfy/environments/env/video/jobs/camera-advisory/files/0',settings:recipe.defaults,selectable:true,qualityReview:{required:true,status:'passed',passed:true,issues:[],warnings:[warning],checks:{camera:false}}};
  const failed={...structuredClone(approved),promptId:'physical-failure',selectable:false,qualityReview:{...approved.qualityReview,status:'rejected',passed:false,issues:[{message:'The letter disappeared.'}]}};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',takes:[approved,failed]}],exports:[]}})]});
  f.root.querySelector('[data-cd-take-id=camera-advisory]').click();
  assert.equal(f.root.querySelector('[data-cd-stale]').hidden,true);
  assert.equal(f.root.querySelector('[data-cd-take-advisory]').hidden,false);
  assert.match(f.root.querySelector('[data-cd-take-advisory]').textContent,/AI proposal.*tracked instead/);
  assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,false);
  f.root.querySelector('[data-cd-take-id=physical-failure]').click();
  assert.match(f.root.querySelector('[data-cd-stale]').textContent,/letter disappeared/);
  assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);
  assert.match(f.root.querySelector('[data-cd-take-advisory]').textContent,/tracked instead/);
});

test('rejected stale takes explain their quality failure without claiming settings changed, while approved stale takes retain that warning',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const rejected={promptId:'rejected-current',status:'complete',url:'/api/comfy/environments/env/video/jobs/rejected-current/files/0',settings:structuredClone(recipe.defaults),stale:true,staleReason:'plan-changed',selectable:false,qualityReview:{required:true,status:'rejected',passed:false,issues:[{message:'The camera did not follow the planned movement.'}]}};
    const approved={...structuredClone(rejected),promptId:'approved-old',url:'/api/comfy/environments/env/video/jobs/approved-old/files/0',qualityReview:{required:true,status:'passed',passed:true,issues:[]}};
    const project=makeProject('project-one',{execution:{shots:[{id:'one',status:'failed',stale:true,staleReason:'plan-changed',takes:[approved,rejected]}],exports:[]}}),before=structuredClone(project);
    const f=await fixture(t,{locale,projects:[project]});
    f.root.querySelector('[data-cd-take-id=rejected-current]').click();
    const help=f.root.querySelector('[data-cd-stale]');
    assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),rejected.url);
    assert.equal(help.hidden,false);assert.match(help.textContent,/The camera did not follow the planned movement\./);
    assert.match(help.textContent,locale==='en'?/cannot be used/:/사용할 수 없/);
    assert.doesNotMatch(help.textContent,/generation settings changed|설정이 변경/);
    assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);
    assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);
    assert.ok(f.root.querySelector('[data-cd-take-actions] [data-cd-action=regenerate]'));
    f.root.querySelector('[data-cd-take-id=approved-old]').click();
    assert.match(help.textContent,locale==='en'?/generation settings changed.*Regenerate/:/설정이 변경.*다시 생성/);
    assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);
    assert.deepEqual(f.records()[0],before);
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
  });
});

test('Original size assembly leaves dimensions and fps to the recorded clips when a selected older take differs from current settings',async t=>{
  const selected={promptId:'older-portrait',status:'complete',selected:true,url:'/api/comfy/environments/env/video/jobs/older-portrait/files/0',settings:{...recipe.defaults,width:512,height:768,fps:30}};
  const preview={promptId:'newer-landscape',status:'complete',url:'/api/comfy/environments/env/video/jobs/newer-landscape/files/0',settings:{...recipe.defaults,width:1024,height:512,fps:24}};
  const completed=makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',selectedPromptId:selected.promptId,url:selected.url,settings:recipe.defaults,takes:[selected,preview]},{id:'two',status:'complete',settings:selected.settings,url:'/api/comfy/environments/env/video/jobs/two/files/0'}],exports:[],run:{status:'complete'}}});
  const f=await fixture(t,{projects:[completed]});assert.equal(f.root.querySelector('[data-cd-delivery-field=mode]').value,'original');assert.match(f.root.querySelector('[data-cd-delivery-summary]').textContent,/512 × 768.*30 fps/);
  f.root.querySelector('[data-cd-take-id=newer-landscape]').click();assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),preview.url);assert.equal(f.records()[0].execution.shots[0].selectedPromptId,selected.promptId);assert.match(f.root.querySelector('[data-cd-delivery-summary]').textContent,/512 × 768.*30 fps/);
  f.click('export');await until(()=>f.calls.some(call=>call.url.endsWith('/export')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/export')).body,{revision:1,saveFilm:true,format:'mp4'});assert.equal(f.calls.some(call=>call.url.endsWith('/select-take')),false);
});

test('available SeedVR2 finalization keeps original fps and sends no conflicting size overrides',async t=>{
  const completed=makeProject('project-one',{execution:{shots:['one','two'].map(id=>({id,status:'complete',settings:recipe.defaults,url:`/api/comfy/environments/env/video/jobs/${id}/files/0`})),exports:[],run:{status:'complete'}}});
  const f=await fixture(t,{projects:[completed],override:url=>url.endsWith('/video/upscale/catalog')?json({ready:true,engines:[{id:'seedvr2',ready:true,models:['seed.safetensors'],vaes:['seed-vae.safetensors'],defaults:{model:'seed.safetensors',vae:'seed-vae.safetensors'},limits:{scales:[2],maxFps:60,maxSide:4096,maxPixels:16000000}}]}):undefined});
  await until(()=>!f.root.querySelector('[data-cd-delivery-field=mode] option[value=upscale]').disabled);f.input('[data-cd-delivery-field=mode]','upscale');assert.match(f.root.querySelector('[data-cd-delivery-summary]').textContent,/1280 × 768.*24 fps.*SeedVR2/);
  f.click('export');await until(()=>f.calls.some(call=>call.url.endsWith('/export')));assert.deepEqual(f.calls.find(call=>call.url.endsWith('/export')).body,{revision:1,saveFilm:true,format:'mp4',executionEnvironmentId:'env',upscale:{engine:'seedvr2',scale:2,model:'seed.safetensors',vae:'seed-vae.safetensors'}});
});

test('native node timings appear only for measured take phases and keep encoding attribution honest',async t=>{
  const timing={source:'native-events',complete:true,phaseDurationsMs:{conditioning:1400,sampling:12000,decode:850,output:0}};
  const take={promptId:'take-one',status:'complete',selected:true,url:'/api/comfy/environments/env/video/jobs/take-one/files/0',timings:timing,settings:recipe.defaults};
  const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',takes:[take],selectedPromptId:'take-one'}],exports:[]}})]});assert.match(f.root.querySelector('[data-cd-timing]').textContent,/Text & reference encoding.*1\.4 s.*Sampling.*12\.0 s.*Decode.*0\.8 s/);assert.doesNotMatch(f.root.querySelector('[data-cd-timing]').textContent,/0\.0 s/);
  f.root.querySelector('[data-cd-shot-id=two]').click();assert.equal(f.root.querySelector('[data-cd-timing]').textContent,'');
});

test('unavailable reference models remain inspectable and offer setup without enabling generation',async t=>{
  const selectedRecipe={...h3,id:'minimax-h3-ref2va',family:'h3',supportsReferenceImages:true,modes:['reference'],available:false};
  const f=await fixture(t,{selectedRecipe,projects:[makeProject('project-one',{recipeId:selectedRecipe.id})]});assert.equal(f.root.querySelector('[data-cd-field=recipeId]').disabled,false);assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-setup-actions]').hidden,false);f.click('model-hub');assert.deepEqual(f.navigation.at(-1),['comfy','model-hub']);assert.ok(f.root.querySelector('[data-cd-action=reference-library]'));
});

test('Korean Director labels and stale provenance explain the full workflow without raw status codes',async t=>{
  const project=makeProject('project-one',{references:[{id:'ref-one',sourceId:'image-one',label:'배달원',role:'character',description:'차콜 재킷'}],execution:{shots:[{id:'one',status:'complete',stale:true,staleReason:'continuation-changed',url:'/api/comfy/environments/env/video/jobs/one/files/0'}],exports:[]}});
  const f=await fixture(t,{locale:'ko',projects:[project]});assert.match(f.root.querySelector('.cd-workflow').textContent,/이야기.*계획과 검토.*테이크.*조립과 저장/);assert.equal(f.root.querySelector('[data-cd-ref-field]'),null);assert.equal(f.root.querySelector('[data-cd-references] img').alt,'배달원');assert.match(f.root.querySelector('[data-cd-field=idea]').getAttribute('placeholder'),/함께 참고/);assert.match(f.root.querySelector('[data-cd-stale]').textContent,/이전 샷에서 선택한 클립/);assert.doesNotMatch(f.root.textContent,/composerDirector\.|continuation-changed/);assert.equal(f.root.querySelectorAll('h1').length,1);
});

test('refresh rechecks an optional upscaler without silently changing the chosen finalization mode',async t=>{
  let available=true;const project=makeProject('project-one',{execution:{shots:['one','two'].map(id=>({id,status:'complete',settings:recipe.defaults,url:`/api/comfy/environments/env/video/jobs/${id}/files/0`})),exports:[],run:{status:'complete'}}});
  const f=await fixture(t,{projects:[project],override:url=>url.endsWith('/video/upscale/catalog')?json({ready:available,engines:[{id:'seedvr2',ready:available,models:available?['seed.safetensors']:[],vaes:available?['vae.safetensors']:[],defaults:{model:'seed.safetensors',vae:'vae.safetensors'}}]}):undefined});
  await until(()=>!f.root.querySelector('[data-cd-delivery-field=mode] option[value=upscale]').disabled);f.input('[data-cd-delivery-field=mode]','upscale');available=false;f.click('refresh');
  await until(()=>f.root.querySelector('[data-cd-delivery-field=mode] option[value=upscale]').disabled&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cd-delivery-field=mode]').value,'upscale');assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);assert.match(f.root.querySelector('[data-cd-delivery-help]').textContent,/requires an available SeedVR2/);
  f.input('[data-cd-delivery-field=mode]','original');assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,false);
});

test('opening an empty new project clears the previous shot inspector and review',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('[data-cd-shot=title]').value,'Shot one');f.click('new');
  await until(()=>f.records()[0].id==='project-2'&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-cd-shot=title]'),null);assert.equal(f.root.querySelector('[data-cd-shot=prompt]'),null);assert.match(f.root.querySelector('[data-cd-inspector]').textContent,/Select a shot/);assert.doesNotMatch(f.root.querySelector('[data-cd-inspector]').textContent,/courier|rooftop/);assert.equal(f.root.querySelector('[data-cd-preview] video'),null);
});

test('Ref2VA hides starting-image controls and its explicit example uses only independent cuts',async t=>{
  const selectedRecipe={...h3,id:'minimax-h3-ref2va',family:'h3',supportsReferenceImages:true,modes:['reference']},project=makeProject('project-one',{recipeId:selectedRecipe.id});project.plan.shots[1].connection='continue';
  const f=await fixture(t,{selectedRecipe,projects:[project],override:url=>url.endsWith('/video/catalog')?json({recipes:[selectedRecipe,recipe]}):undefined});
  assert.equal(f.records()[0].plan.shots[1].connection,'continue','existing user direction is preserved');assert.equal(f.root.querySelector('[data-cd-starting-image]').hidden,true);
  f.click('example');assert.equal(f.root.querySelectorAll('[data-cd-shot-id]').length,3);f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save')));
  assert.ok(f.records()[0].plan.shots.every(shot=>shot.connection==='cut'&&shot.referenceIds.length===0));assert.doesNotMatch(f.records()[0].plan.shots[2].prompt,/Continue from the previous/);
  f.click('reference-library');await until(()=>f.root.querySelector('[data-ies-choose]'));assert.match(f.root.querySelector('.ies-dialog').textContent,/Choose story inspiration.*prepare coherent film images.*Add reference/);assert.doesNotMatch(f.root.querySelector('.ies-dialog').textContent,/editor|Edit image/);f.root.querySelector('[data-ies-action=close]').click();
  f.input('[data-cd-field=recipeId]','ltx23');assert.equal(f.root.querySelector('[data-cd-starting-image]').hidden,false);
});

test('reference prompt aliases round trip immutable identities with duplicate and punctuation-rich labels',()=>{
  const references=[{id:'11111111-aaaa',label:'Boat [blue] + lamp'},{id:'22222222-bbbb',label:'Boat [blue] + lamp'}],prompt='<Reference 11111111-aaaa> turns toward <Reference 22222222-bbbb>. <Reference unknown> stays literal.';
  const shown=directorReferencePrompt(prompt,references);assert.equal(shown.text,'[Reference 1: Boat (blue) + lamp] turns toward [Reference 2: Boat (blue) + lamp]. <Reference unknown> stays literal.');assert.equal(directorStoredReferencePrompt(shown.text,shown.tokens),prompt);
  const korean=directorReferencePrompt(prompt,references,'참조');assert.match(korean.text,/\[참조 1:/);assert.equal(directorStoredReferencePrompt(korean.text,korean.tokens),prompt);
});

test('focused readable reference tokens preserve their original identity when the project reference order changes',async t=>{
  const first='328542a5-7b25-49f6-8c69-0643dd37c42e',second='98f0e075-cd90-449e-8ed8-d8037e9b81c9',project=makeProject();project.references=[{id:first,sourceId:'image-one',label:'Paper boat',role:'prop',description:''},{id:second,sourceId:'image-two',label:'Harbour',role:'location',description:''}];project.plan.shots[0].referenceIds=[first,second];project.plan.shots[0].prompt=`<Reference ${first}> drifts through <Reference ${second}>.`;
  const f=await fixture(t,{projects:[project],pollMs:30}),field=f.root.querySelector('[data-cd-shot=prompt]');assert.equal(field.value,'[Reference 1: Paper boat] drifts through [Reference 2: Harbour].');assert.doesNotMatch(field.value,/328542a5/);field.focus();
  f.records()[0].references.reverse();f.records()[0].references[1].label='Renamed boat';f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-reference] img').alt==='Harbour');assert.equal(f.root.querySelector('[data-cd-shot=prompt]'),field);assert.equal(field.value,'[Reference 1: Paper boat] drifts through [Reference 2: Harbour].');
  f.input('[data-cd-shot=prompt]',field.value+' It reaches the shore.');f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save')));assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.plan.shots[0].prompt,`<Reference ${first}> drifts through <Reference ${second}>. It reaches the shore.`);
  field.blur();f.root.querySelector('[data-cd-shot-id=two]').click();f.root.querySelector('[data-cd-shot-id=one]').click();assert.equal(f.root.querySelector('[data-cd-shot=prompt]').value,'[Reference 2: Renamed boat] drifts through [Reference 1: Harbour]. It reaches the shore.');
});

test('Korean engine choices and ready AI status use localized product labels without changing saved model identity',async t=>{
  const selectedRecipe={...h3,id:'minimax-h3-ref2va',family:'h3',supportsReferenceImages:true,modes:['reference'],samplingProfiles:[{id:'base',name:'Base · custom steps',available:true},{id:'lightx2v-ref2va-4step',name:'LightX2V Ref2VA · 4 steps',steps:4,available:true}]};
  const f=await fixture(t,{locale:'ko',selectedRecipe,projects:[makeProject('project-one',{recipeId:selectedRecipe.id})],override:url=>url.startsWith('/api/director/status')?json({models:[{id:'writer',name:'Local writer',available:true}],ready:true,textModelId:'writer',message:'Ready to plan a Director project.'}):undefined});
  assert.match(f.root.querySelector('[data-cd-ai-requirement]').textContent,/장면 계획을 만들 준비/);assert.match(f.root.querySelector('[data-cd-field=recipeId]').textContent,/참조 이미지로 영상/);assert.match(f.root.querySelector('[data-cd-setting=samplingProfileId]').textContent,/기본 · 단계 수 직접 설정.*4단계/);assert.equal(f.root.querySelector('[data-cd-field=recipeId]').value,selectedRecipe.id);assert.equal(f.records()[0].recipeId,selectedRecipe.id);
});

test('Korean AI model selection and unavailable writer statuses do not leak English status sentences',async t=>{
  let ready=true;const f=await fixture(t,{locale:'ko',projects:[makeProject('project-one',{modelId:''})],override:url=>url.startsWith('/api/director/status')?json({models:ready?[{id:'writer',name:'Local writer',available:true}]:[],ready,requiresModelSelection:ready,textModelId:'',message:ready?'Select an available text encoder explicitly to try story planning.':'Prepare a local AI writer in Prompt AI, or start an environment with a compatible text encoder.'}):undefined});
  assert.match(f.root.querySelector('[data-cd-ai-requirement]').textContent,/글쓰기 모델을 선택/);ready=false;f.click('refresh');await until(()=>f.root.querySelector('[data-cd-ai-requirement]').textContent.includes('호환되는 텍스트 인코더'));assert.doesNotMatch(f.root.querySelector('[data-cd-ai-requirement]').textContent,/Select|Prepare|Ready/);
});

test('a confirmed padded native clip distinguishes generated length from the visible timeline and retains its story ending',async t=>{
  const project=makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',actualDuration:5.1667,visibleDuration:5,requestedDuration:5,padded:true,url:'/api/comfy/environments/env/video/jobs/one/files/0'}],exports:[]}});project.plan.endingPrompt='The courier has watered the last plant and rests beside the rooftop door.';
  const f=await fixture(t,{projects:[project]});assert.match(f.root.querySelector('[data-cd-output-length]').textContent,/Generated 5\.17 s · timeline 5 s/);assert.match(f.root.querySelector('[data-cd-execution]').textContent,/Generated 5\.17 s · timeline 5 s/);assert.match(f.root.querySelector('[data-cd-ending]').textContent,/Story ending.*watered the last plant/);
  f.input('[data-cd-shot=description]','The courier steps into the warm garden.');f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save')));assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.plan.endingPrompt,project.plan.endingPrompt);
  f.root.querySelector('[data-cd-shot-id=two]').click();assert.doesNotMatch(f.root.querySelector('[data-cd-output-length]').textContent,/Generated 5\.17 s/);
});

test('shot timing AI phase keeps its localized label and shared stage counter',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const ai={id:'timing-one',status:'running',operation:'plan',phase:'scheduling-shot',role:'shot-time-editor',sceneIndex:2,sceneCount:6,completedStages:8,totalStages:19,createdAt:new Date().toISOString()};
    const f=await fixture(t,{locale,projects:[makeProject('project-one',{ai})],pollMs:30});
    const dock=f.root.querySelector('[data-composer-execution]');
    assert.equal(dock.dataset.state,'running');
    assert.equal(dock.querySelector('[data-composer-title]').textContent,locale==='en'?'Planning timing and scene state · shot 2/6':'시간 배치와 장면 상태 계획 중 · 샷 2/6');
    assert.match(dock.querySelector('[data-composer-detail]').textContent,/8\/19/);
    assert.equal(dock.querySelector('progress').hasAttribute('value'),false);
    Object.assign(f.records()[0].ai,{phase:'directing-shot',role:'shot-director',completedStages:9});f.records()[0].revision++;
    await until(()=>dock.querySelector('[data-composer-detail]').textContent.includes('9/19'));
    assert.equal(dock.querySelector('[data-composer-title]').textContent,locale==='en'?'Directing shot timing…':'샷 시간별 연출 구성 중…');
  });
});

test('whole-plan review, repair and recheck show their localized phase without changing the server stage counts',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const cases=[
      {phase:'reviewing-plan',completedStages:19,totalStages:23,en:'Reviewing the complete shot plan…',ko:'전체 샷 계획 검수 중…'},
      {phase:'repairing-plan',completedStages:19,totalStages:27,en:'Improving the shot plan…',ko:'샷 계획 개선 중…'},
      {phase:'rechecking-plan',completedStages:25,totalStages:27,en:'Rechecking the complete shot plan…',ko:'전체 샷 계획 재검수 중…'}
    ];
    const ai={id:'whole-plan-one',status:'running',operation:'plan',...cases[0],createdAt:new Date().toISOString()};
    const project=makeProject('project-one',{ai}),before=structuredClone({story:project.story,plan:project.plan});
    const f=await fixture(t,{locale,projects:[project],pollMs:30}),dock=f.root.querySelector('[data-composer-execution]');
    for(const item of cases){
      Object.assign(f.records()[0].ai,item);f.records()[0].revision++;
      await until(()=>dock.querySelector('[data-composer-title]').textContent===item[locale]);
      assert.equal(dock.dataset.state,'running');
      assert.ok(dock.querySelector('[data-composer-detail]').textContent.includes(`${item.completedStages}/${item.totalStages}`));
      assert.equal(dock.querySelector('progress').hasAttribute('value'),false,'AI review does not invent sampler measurements.');
      assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);
    }
    assert.deepEqual({story:f.records()[0].story,plan:f.records()[0].plan},before);
    assert.equal(f.calls.some(call=>call.method==='POST'),false,'Review phase display does not modify or submit work.');
  });
});

test('saved timed directions show simultaneous actors, camera, sound and dialogue without editing the project',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const actor={presence:'in-scene',position:'Beside the gate',facing:'Toward the path',travel:'still',pose:'Hands at sides'};
    const waiting={...actor,presence:'not-yet-entered',position:'Outside the gate'};
    const timeline={version:1,duration:6,opening:{actors:{courier:actor,guide:waiting},props:[{id:'latch',description:'Door latch'}]},segments:[
      {index:0,startSeconds:0,endSeconds:2.5,actors:{courier:{action:'Opens the gate.',endState:{...actor,pose:'One hand on the latch'}},guide:{action:'Waits outside.',endState:waiting}},propChanges:{latch:{location:'Gate',ownerId:'courier',exists:true,visibility:'visible'}},camera:{shotSize:'medium',angle:'eye-level',movement:'static',focusEntityId:'courier',framedActorIds:['courier'],endPicture:'scene',direction:'Hold on the courier and the gate.'},sound:{ambience:'Wind through leaves',effects:'Latch clicks',music:''},dialogueIndices:[0],dialogue:[{index:0,characterId:'courier',text:'Come in <carefully>.',delivery:'Quietly'}]},
      {index:1,startSeconds:2.5,endSeconds:6,actors:{courier:{action:'Holds the gate while the guide enters.',endState:actor},guide:{action:'Walks through the open gate.',endState:{...actor,position:'Inside the garden'}}},propChanges:{},camera:{shotSize:'wide',angle:'eye-level',movement:'static',focusEntityId:'guide',framedActorIds:[],endPicture:'black',direction:'Hold both people, then fade to black.'},sound:{ambience:'Wind through leaves',effects:'Footsteps, then a bell',music:'Gentle sustained chord'},dialogueIndices:[],dialogue:[]}
    ],sourceDigest:'saved-source-digest',timelineDigest:'saved-timeline-digest'};
    const story=makeStory({characters:[{id:'courier',name:'Courier',appearance:'Charcoal jacket'},{id:'guide',name:'Guide',appearance:'Blue coat'}]});
    const project=makeProject('project-one',{story,plan:{shots:[{...makeShot('one'),duration:6,timeline},makeShot('two')]}}),before=structuredClone(project);
    const f=await fixture(t,{locale,projects:[project],pollMs:30}),host=()=>f.root.querySelector('[data-cd-shot-timeline]');
    assert.equal(host().hidden,false);
    assert.equal(host().previousElementSibling,f.root.querySelector('[data-cd-shot=description]').closest('label'));
    assert.equal(host().querySelector('h4').textContent,locale==='en'?'Timed direction':'시간별 연출');
    const segments=host().querySelectorAll('.cd-timeline-segment');assert.equal(segments.length,2);
    assert.equal(host().querySelector('.cd-timeline-story-event'),null,'older timelines do not invent source event rows');
    assert.equal(segments[0].querySelector('.cd-timeline-time').textContent,locale==='en'?'0–2.5 s':'0–2.5초');
    assert.equal(segments[1].querySelector('.cd-timeline-time').textContent,locale==='en'?'2.5–6 s':'2.5–6초');
    assert.deepEqual([...segments[0].querySelectorAll('.cd-timeline-actor > strong')].map(node=>node.textContent),['Courier','Guide']);
    for(const exact of ['Opens the gate.','Waits outside.','Hold on the courier and the gate.','Wind through leaves','Latch clicks','Come in <carefully>.','Quietly','Door latch','Footsteps, then a bell','Gentle sustained chord'])assert.ok(host().textContent.includes(exact),exact);
    assert.equal(host().querySelector('carefully'),null,'saved text is escaped, not parsed as markup');
    assert.match(host().textContent,locale==='en'?/Not entered yet/:/등장 전/);
    assert.match(segments[1].textContent,locale==='en'?/No visible cast.*Black/s:/보이는 인물 없음.*검은 화면/s);
    assert.equal(host().querySelector('input,textarea,select,button'),null,'time direction is read-only');
    const details=segments[0].querySelector('details');details.open=true;
    f.records()[0].revision++;await pause(100);
    assert.equal(host().querySelector('details'),details);assert.equal(details.open,true,'unchanged polling preserves the opened state details');
    assert.deepEqual(f.records()[0].plan,before.plan);assert.deepEqual(f.records()[0].story,before.story);
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
    f.root.querySelector('[data-cd-shot-id=two]').click();assert.equal(host().hidden,true,'a shot without a saved timeline does not reuse the previous timing');
    f.root.querySelector('[data-cd-shot-id=one]').click();assert.equal(host().querySelectorAll('.cd-timeline-segment').length,2);
    f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
    assert.equal(host().querySelectorAll('.cd-timeline-segment').length,2);assert.deepEqual(f.records()[0].plan,before.plan);
  });
});

test('empty supplemental actor directions hide name-only rows while keeping exact source speech and physical states',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const actor={presence:'in-scene',position:'Beside the gate',facing:'Toward the visitor',travel:'still',pose:'Hands at sides'};
    const event={index:0,startOffset:0,endOffset:49,text:'The courier opens the gate and the visitor enters.'};
    const speech={index:0,characterId:'courier',text:'Come inside <carefully>.',delivery:'Quietly'};
    const timeline={version:1,duration:6,opening:{actors:{courier:actor,visitor:actor,observer:actor},props:[]},segments:[
      {index:0,startSeconds:0,endSeconds:6,sourceCues:[event],dialogue:[speech],sourceSequence:[{kind:'cue',index:0},{kind:'dialogue',index:0}],
        actors:{courier:{action:'',endState:{...actor,pose:'One hand on the latch'}},visitor:{action:'   ',endState:{...actor,position:'Inside the gate'}},observer:{action:'Listens beside the path.',endState:actor}},
        propChanges:{},camera:{direction:'Frame the open gate.'},sound:{ambience:'Wind through leaves'}}
    ]};
    const story=makeStory({characters:[{id:'courier',name:'Courier'},{id:'visitor',name:'Visitor'},{id:'observer',name:'Observer'}]});
    const project=makeProject('project-one',{story,plan:{shots:[{...makeShot('one'),duration:6,timeline}]}}),before=structuredClone(project.plan);
    const f=await fixture(t,{locale,projects:[project],pollMs:30}),host=()=>f.root.querySelector('[data-cd-shot-timeline]');
    const check=()=>{
      assert.deepEqual([...host().querySelectorAll('.cd-timeline-actor > strong')].map(node=>node.textContent),['Observer']);
      assert.equal(host().querySelector('.cd-timeline-actor > span').textContent,'Listens beside the path.');
      assert.equal(host().querySelector('.cd-timeline-story-event > span').textContent,event.text);
      assert.equal(host().querySelector('.cd-timeline-dialogue > span').firstChild.textContent,speech.text);
      assert.deepEqual([...host().querySelectorAll('.cd-timeline-result .cd-timeline-state > strong')].map(node=>node.textContent),['Courier','Visitor','Observer']);
      assert.match(host().querySelector('.cd-timeline-result').textContent,/One hand on the latch.*Inside the gate/s);
      assert.equal(host().querySelector('carefully'),null);
      assert.deepEqual(f.records()[0].plan,before);
    };
    check();const details=host().querySelector('details');details.open=true;f.records()[0].revision++;await pause(100);
    assert.equal(host().querySelector('details'),details);assert.equal(details.open,true);check();
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
    f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);check();
  });
});

test('timed source events display their full exact story text read-only with localized labels',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const exact=['The visitor pauses at the doorway.\nHe says nothing <yet> & keeps the letter folded.', 'The camera holds the room. '+ '한 걸음씩 천천히 바라본다. '.repeat(28)];
    const sourceCues=exact.map((text,index)=>({index,startOffset:index===0?0:exact[0].length+2,endOffset:(index===0?0:exact[0].length+2)+text.length,text}));
    const actor={presence:'in-scene',position:'Beside the gate',facing:'Toward the path',travel:'still',pose:'Hands at sides'};
    const timeline={version:1,duration:6,opening:{actors:{courier:actor},props:[]},segments:[
      {index:0,startSeconds:0,endSeconds:2.5,sourceCues,actors:{courier:{action:'Waits beside the gate.',endState:actor}},camera:{direction:'Hold a clear view.'},sound:{},dialogue:[]},
      {index:1,startSeconds:2.5,endSeconds:6,sourceCues:[],actors:{courier:{action:'Remains in place.',endState:actor}},camera:{},sound:{},dialogue:[]}
    ],sourceDigest:'exact-story-source',timelineDigest:'timed-story-source'};
    const project=makeProject('project-one',{plan:{shots:[{...makeShot('one'),duration:6,timeline}]}}),before=structuredClone(project.plan);
    const f=await fixture(t,{locale,projects:[project],pollMs:30}),host=()=>f.root.querySelector('[data-cd-shot-timeline]');
    const rows=host().querySelectorAll('.cd-timeline-story-event');assert.equal(rows.length,2);
    assert.deepEqual([...rows].map(row=>row.querySelector('strong').textContent),[locale==='en'?'Story event':'스토리 사건',locale==='en'?'Story event':'스토리 사건']);
    assert.deepEqual([...rows].map(row=>row.querySelector('span').textContent),exact,'source text is neither shortened nor rewritten');
    assert.equal(rows[0].querySelector('yet'),null,'source markup is escaped');
    const segments=host().querySelectorAll('.cd-timeline-segment');
    assert.equal(segments[0].querySelector('.cd-timeline-directions').firstElementChild,rows[0]);
    assert.equal(segments[1].querySelector('.cd-timeline-story-event'),null,'empty source cues do not add a label');
    assert.equal(host().querySelector('input,textarea,select,button'),null);
    f.records()[0].revision++;await pause(100);assert.deepEqual(f.records()[0].plan,before);
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
    f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
    assert.deepEqual([...host().querySelectorAll('.cd-timeline-story-event > span')].map(node=>node.textContent),exact);
    assert.deepEqual(f.records()[0].plan,before);
  });
});

test('timed source order interleaves exact speech and story events within a window without duplicating dialogue',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const firstLine={index:4,characterId:'visitor',text:'Wait at the door <please>.',delivery:'Softly'};
    const secondLine={index:9,characterId:'courier',text:'You can come in now.',delivery:'After the latch clicks'};
    const event={index:7,startOffset:48,endOffset:112,text:'The courier unlocks the gate.\nThe latch clicks & the door swings open.'};
    const silentEvent={index:11,startOffset:138,endOffset:176,text:'Both people pause beside the open gate.'};
    const actor={presence:'in-scene',position:'Beside the gate',facing:'Toward the visitor',travel:'still',pose:'One hand on the latch'};
    const timeline={version:1,duration:6,opening:{actors:{courier:actor},props:[]},segments:[
      {index:0,startSeconds:0,endSeconds:3,sourceCues:[event],dialogue:[firstLine,secondLine],sourceSequence:[{kind:'dialogue',index:4},{kind:'cue',index:7},{kind:'dialogue',index:9}],actors:{courier:{action:'Opens the gate.',endState:actor}},camera:{direction:'Hold the doorway.'},sound:{}},
      {index:1,startSeconds:3,endSeconds:6,sourceCues:[silentEvent],dialogue:[],sourceSequence:[{kind:'cue',index:11}],actors:{courier:{action:'Waits beside the open gate.',endState:actor}},camera:{},sound:{}}
    ],sourceDigest:'ordered-source',timelineDigest:'ordered-timeline'};
    const story=makeStory({characters:[{id:'courier',name:'Courier',appearance:'Charcoal jacket'},{id:'visitor',name:'Visitor',appearance:'Blue coat'}]});
    const project=makeProject('project-one',{story,plan:{shots:[{...makeShot('one'),duration:6,timeline}]}}),before=structuredClone(project.plan);
    const f=await fixture(t,{locale,projects:[project],pollMs:30}),host=()=>f.root.querySelector('[data-cd-shot-timeline]');
    const segments=host().querySelectorAll('.cd-timeline-segment');
    const sourceRows=[...segments[0].querySelectorAll('.cd-timeline-story-event,.cd-timeline-dialogue')];
    assert.deepEqual(sourceRows.map(row=>row.className),['cd-timeline-dialogue','cd-timeline-story-event','cd-timeline-dialogue']);
    assert.deepEqual(sourceRows.map(row=>row.querySelector('strong').textContent),locale==='en'?['Visitor · Speech','Story event','Courier · Speech']:['Visitor · 대사','스토리 사건','Courier · 대사']);
    assert.deepEqual(sourceRows.map(row=>row.querySelector('span').firstChild.textContent),[firstLine.text,event.text,secondLine.text],'shot-global indices preserve the original speech → action → speech order');
    assert.deepEqual(sourceRows.filter(row=>row.matches('.cd-timeline-dialogue')).map(row=>row.querySelector('small').textContent),[firstLine.delivery,secondLine.delivery]);
    assert.equal(segments[0].querySelectorAll('.cd-timeline-dialogue').length,2,'ordered speech is not repeated below camera and sound');
    assert.equal(segments[0].querySelector('.cd-timeline-directions').firstElementChild,sourceRows[0]);
    assert.equal(sourceRows[0].querySelector('please'),null,'exact speech is escaped');
    assert.equal(segments[1].querySelector('.cd-timeline-dialogue'),null,'a cue-only window does not invent speech');
    assert.equal(segments[1].querySelector('.cd-timeline-story-event > span').textContent,silentEvent.text);
    assert.equal(host().querySelector('input,textarea,select,button'),null);
    f.records()[0].revision++;await pause(100);assert.deepEqual(f.records()[0].plan,before);
    assert.equal(f.calls.some(call=>call.method==='POST'),false);
    f.remount();await until(()=>f.root.querySelector('[data-cd-action=refresh]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
    assert.deepEqual([...host().querySelectorAll('.cd-timeline-segment:first-child .cd-timeline-story-event,.cd-timeline-segment:first-child .cd-timeline-dialogue')].map(row=>row.querySelector('span').firstChild.textContent),[firstLine.text,event.text,secondLine.text]);
    assert.deepEqual(f.records()[0].plan,before);
  });
});

test('timed additional sound effects use a localized label without replacing source sounds or generic sound controls',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const source='The room fades to black as a distant clock chimes.';
    const timeline={version:1,duration:2,opening:{actors:{},props:[]},segments:[{index:0,startSeconds:0,endSeconds:2,sourceCues:[{index:0,startOffset:0,endOffset:source.length,text:source}],sourceSequence:[{kind:'cue',index:0}],actors:{},camera:{endPicture:'black'},sound:{effects:'none'},dialogue:[]}]};
    const project=makeProject('project-one',{plan:{shots:[{...makeShot('one'),duration:2,sound:{effects:'none'},timeline}]}}),before=structuredClone(project.plan);
    const f=await fixture(t,{locale,projects:[project]}),host=f.root.querySelector('[data-cd-shot-timeline]');
    const label=locale==='en'?'Additional sound effects':'추가 효과음';
    const effectRow=[...host.querySelectorAll('.cd-timeline-directions > p')].find(row=>row.querySelector('strong')?.textContent===label);
    assert.ok(effectRow);assert.equal(effectRow.querySelector('span').textContent,'none');
    assert.equal(host.querySelector('.cd-timeline-story-event > span').textContent,source,'original clock chime remains visible alongside no additional effects');
    assert.equal(f.root.querySelector('[data-cd-sound=effects]').closest('label').querySelector('span').textContent,locale==='en'?'Sound effects':'효과음','generic sound controls keep their existing label');
    assert.deepEqual(f.records()[0].plan,before);assert.equal(f.calls.some(call=>call.method==='POST'),false);
  });
});

test('workflow navigation follows the clicked section across polling while readiness stays independent and projects reset selection',async t=>{
  const completeShots=['one','two'].map(id=>({id,status:'complete',url:`/api/comfy/environments/env/video/jobs/${id}/files/0`})),second=makeProject('project-two',{execution:{status:'complete',shots:completeShots,exports:[]}});
  const f=await fixture(t,{projects:[makeProject(),second],pollMs:30}),current=()=>f.root.querySelector('[data-cd-step][aria-current=location]')?.dataset.cdStep;
  assert.equal(current(),'plan');f.root.querySelector('[data-cd-step=story]').click();assert.equal(current(),'story');
  f.records()[0].execution={status:'complete',shots:completeShots,exports:[]};f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-step-state=export]').textContent==='Ready');assert.equal(current(),'story');assert.equal(f.root.querySelector('[data-cd-step=story]').dataset.state,'current');
  f.root.querySelector('[data-cd-step=takes]').click();assert.equal(current(),'takes');assert.equal(f.root.querySelector('[data-cd-step-state=export]').textContent,'Ready');assert.equal(f.root.querySelector('[data-cd-step-state=takes]').textContent,'2 of 2 shots ready');
  f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);f.root.querySelector('[data-work-picker] [data-cd-action=open-project][data-cd-project-id=project-two]').click();await until(()=>f.root.querySelector('[data-cd-field=name]').value==='project-two'&&!f.root.querySelector('[data-cd-action=new]').disabled);assert.equal(current(),'export');
  f.root.querySelector('[data-cd-step=takes]').click();f.click('new');await until(()=>f.records()[0].id==='project-3'&&!f.root.querySelector('[data-cd-action=new]').disabled);assert.equal(current(),'story');assert.equal(f.root.querySelector('[data-cd-step-state=export]').textContent,'');
});

test('Director stages show one task at a time with persistent document controls and contextual dock actions',async t=>{
  const f=await fixture(t),page=stage=>f.root.querySelector(`[data-cd-stage-page=${stage}]`),action=name=>f.root.querySelector(`[data-cd-action=${name}]`);
  assert.ok(f.root.querySelector('[data-cd-workbar]').compareDocumentPosition(f.root.querySelector('.cd-studio-heading'))&f.dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
  assert.equal(f.root.querySelector('[role=tab][aria-selected=true]').textContent.trim(),'project-one');
  const expected={story:'plan',plan:'generate',takes:'regenerate',export:'export'};
  for(const [stage,primary]of Object.entries(expected)) {
    f.root.querySelector(`[data-cd-step=${stage}]`).click();
    for(const other of Object.keys(expected))assert.equal(page(other).hidden,other!==stage);
    for(const control of Object.values(expected))assert.equal(action(control).hidden,control!==primary);
  }
  assert.equal(page('story').contains(f.root.querySelector('.cd-inspector')),false);
  assert.equal(page('export').contains(f.root.querySelector('[data-cd-delivery]')),true);
  assert.equal(page('takes').contains(f.root.querySelector('[data-cd-board]')),false,'the single board follows the current view');
  f.root.querySelector('[data-cd-step=takes]').click();assert.equal(page('takes').contains(f.root.querySelector('[data-cd-board]')),true);
  assert.equal(f.root.querySelector('.cd-engine-details').open,false);assert.match(f.root.querySelector('.cd-engine-summary').textContent,/640 × 384.*24 fps/);
});

test('open tabs and active project survive remount independently of engine selection, and closing the last tab stays empty',async t=>{
  const f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],workspace:{openIds:['project-one','project-two'],activeId:'project-two'}});
  assert.equal(f.root.querySelector('[role=tab][aria-selected=true]').dataset.cdProjectId,'project-two');
  const active=f.root.querySelector('[role=tab][aria-selected=true]');active.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
  await until(()=>f.root.querySelector('[role=tab][aria-selected=true]').dataset.cdProjectId==='project-one'&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[role=tab][aria-selected=true]'));
  f.input('[data-cd-shot=prompt]','Preserve this new direction before closing.');
  f.root.querySelector('[data-cd-action=close-project][data-cd-project-id=project-one]').click();
  await until(()=>f.root.querySelector('[role=tab][aria-selected=true]')?.dataset.cdProjectId==='project-two'&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.records().find(item=>item.id==='project-one').plan.shots[0].prompt,'Preserve this new direction before closing.');
  f.root.querySelector('[data-cd-action=close-project][data-cd-project-id=project-two]').click();await until(()=>!f.root.querySelector('[role=tab]')&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-cd-start]').hidden,false);assert.equal(f.root.querySelector('.cd-execution-dock').hidden,true);assert.equal(f.records().length,2);
  assert.deepEqual(JSON.parse(f.dom.window.localStorage.getItem('awiw.director.workspace.v1')),{openIds:[],activeId:''});
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cd-start]').hidden,false);assert.equal(f.root.querySelector('[role=tab]'),null);
  f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);f.root.querySelector('[data-work-picker] [data-cd-action=open-project][data-cd-project-id=project-one]').click();await until(()=>f.root.querySelector('[role=tab][aria-selected=true]')&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-cd-shot=prompt]').value,'Preserve this new direction before closing.');
});

test('manual save keeps its badge while saved-work deletion hides the row and preserves takes without deleted-work management',async t=>{
  const project=makeProject();project.execution.shots=[{id:'one',status:'complete',url:'/api/comfy/environments/env/video/jobs/one/files/0'}];
  const deleted=makeProject('deleted-project',{deletedAt:'2026-10-01T00:00:00.000Z'}),f=await fixture(t,{projects:[project,deleted]});f.click('save');await until(()=>f.records()[0].saveKind==='manual'&&!f.root.querySelector('[data-cd-action=save]').disabled);
  assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.saveKind,'manual');f.input('[data-cd-field=style]','Warm documentary');await until(()=>f.calls.filter(call=>call.url.endsWith('/save')).length===2&&!f.root.querySelector('[data-cd-action=save]').disabled);assert.equal(f.records()[0].saveKind,'manual');
  f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);assert.match(f.root.querySelector('[data-work-list]').textContent,/Saved/);
  assert.equal(f.root.querySelector('[data-saved-work=deleted-project]'),null);assert.equal(f.root.querySelector('[data-cd-action=toggle-deleted],[data-cd-action=restore-project]'),null);assert.doesNotMatch(f.root.querySelector('[data-work-picker]').textContent,/Deleted works|Restore work/);
  f.input('[data-work-query]','no matching project');assert.equal(f.root.querySelector('[data-saved-work]'),null);f.input('[data-work-query]','');
  f.root.querySelector('[data-cd-action=delete-project]').click();await until(()=>f.records()[0].deletedAt&&!f.root.querySelector('[data-cd-action=new]').disabled);assert.equal(f.root.querySelector('[data-cd-start]').hidden,false);
  assert.equal(f.root.querySelector('[data-saved-work]'),null);assert.equal(f.root.querySelector('[data-cd-action=toggle-deleted],[data-cd-action=restore-project]'),null);assert.deepEqual(f.records()[0].execution.shots,project.execution.shots);assert.equal(f.records()[1].deletedAt,deleted.deletedAt);assert.equal(f.calls.some(call=>call.url.endsWith('/restore')),false);
  f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);assert.equal(f.root.querySelector('[data-saved-work]'),null);assert.equal(f.records().length,2);
});

test('a revision conflict refuses a tab switch and close while preserving unsaved work',async t=>{
  const f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],workspace:{openIds:['project-one','project-two'],activeId:'project-one'},override:url=>url.endsWith('/save')?json({error:{code:'director_revision_conflict',message:'Project revision conflict'}},409):undefined});
  f.input('[data-cd-shot=prompt]','Keep this unsaved shot');f.root.querySelector('[role=tab][data-cd-project-id=project-two]').click();await until(()=>f.root.querySelector('[data-cd-error]').textContent.includes('Reload'));
  assert.equal(f.root.querySelector('[role=tab][aria-selected=true]').dataset.cdProjectId,'project-one');assert.equal(f.root.querySelector('[data-cd-shot=prompt]').value,'Keep this unsaved shot');assert.equal(f.root.querySelector('[data-cd-action=close-project]').disabled,true);
});

test('a running project can be closed and reopened from saved work while deletion remains blocked',async t=>{
  const project=makeProject('project-one',{execution:{status:'running',run:{status:'running'},shots:[],exports:[]}}),f=await fixture(t,{projects:[project]});
  f.root.querySelector('[data-cd-action=close-project]').click();await until(()=>f.root.querySelector('[data-cd-start]').hidden===false&&!f.root.querySelector('[data-cd-action=new]').disabled);
  f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);
  const row=f.root.querySelector('[data-saved-work=project-one]');assert.equal(row.querySelector('[data-cd-action=open-project]').disabled,false);assert.equal(row.querySelector('[data-cd-action=delete-project]').disabled,true);
  row.querySelector('[data-cd-action=open-project]').click();await until(()=>f.root.querySelector('[role=tab]')&&!f.root.querySelector('[data-cd-action=new]').disabled);assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,false);assert.equal(f.records()[0].execution.status,'running');
});

test('remount cancels an old New continuation and unlocks saving without losing the pending brief',async t=>{
  let waiting=false,first=true;const f=await fixture(t,{override:(url,options)=>{
    if(!url.endsWith('/save')||!first)return;first=false;waiting=true;
    return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>reject(new f.dom.window.DOMException('Aborted','AbortError')),{once:true}));
  }});
  f.input('[data-cd-field=idea]','Keep my pending brief through navigation.');f.click('new');await until(()=>waiting);f.client.unmount();f.client.mount(f.root);
  await until(()=>!f.root.querySelector('[data-cd-action=new]').disabled&&!f.root.querySelector('[data-cd-action=save]').disabled);
  assert.equal(f.calls.filter(call=>call.url==='/api/director/projects'&&call.method==='POST').length,0,'old New must not create or select a project after remount');assert.equal(f.records()[0].idea,'Keep my pending brief through navigation.');assert.equal(f.root.querySelector('[data-cd-field=idea]').value,f.records()[0].idea);
});

test('Story accepts an empty brief and never inherits elapsed time from a finished video run',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{idea:'',script:'',story:null,execution:{status:'complete',run:{id:'finished-run',status:'complete',startedAt:'2026-10-07T03:00:00.000Z',finishedAt:'2026-10-07T03:07:12.000Z'},shots:[],exports:[]}})]});assert.equal(f.root.querySelector('[data-composer-elapsed]').hidden,false);assert.match(f.root.querySelector('[data-composer-elapsed]').textContent,/7:12/);f.root.querySelector('[data-cd-step=story]').click();
  assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,false);assert.match(f.root.querySelector('[data-composer-execution]').textContent,/original story/);assert.equal(f.root.querySelector('[data-composer-elapsed]').hidden,true);
  f.input('[data-cd-field=idea]','A boat discovers a lantern.');assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,false);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);
});

test('Plan dock explains a required starting image and missing prompt while generation is disabled',async t=>{
  const i2v={...recipe,modes:['image']},f=await fixture(t,{selectedRecipe:i2v});assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-composer-execution]').textContent,/needs a starting image/);
  const first=f.records()[0];first.plan.shots.forEach(item=>item.sourceId='source-one');f.click('refresh');await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);f.input('[data-cd-shot=prompt]','');assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-composer-execution]').textContent,/Every shot needs a generation prompt/);
});

test('temporary saved-list failure preserves the persisted session so a later refresh restores its tabs',async t=>{
  let failed=true;const workspace={openIds:['project-one','project-two'],activeId:'project-two'},f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],workspace,override:url=>url==='/api/director/projects?includeDeleted=true'&&failed?json({error:{message:'Temporary list error'}},503):undefined});
  assert.deepEqual(JSON.parse(f.dom.window.localStorage.getItem('awiw.director.workspace.v1')),workspace);assert.match(f.root.querySelector('[data-cd-error]').textContent,/Temporary/);failed=false;f.click('refresh');
  await until(()=>f.root.querySelector('[role=tab][aria-selected=true]')?.dataset.cdProjectId==='project-two'&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(f.root.querySelectorAll('[role=tab]').length,2);
});

test('failed startup project restore unlocks workspace actions and keeps saved tabs for a successful refresh',async t=>{
  let failed=true;const workspace={openIds:['project-one','project-two'],activeId:'project-two'};
  const f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],workspace,override:url=>url==='/api/director/projects/project-two'&&failed?json({error:{message:'Temporary project read error'}},503):undefined});
  assert.match(f.root.querySelector('[data-cd-error]').textContent,/Temporary project read error/);
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);
  assert.equal(f.root.querySelector('[data-cd-start]').hidden,false);
  for(const action of ['new','open-work','refresh'])assert.equal(f.root.querySelector(`[data-cd-action=${action}]`).disabled,false,action+' must recover after a failed restore');
  assert.deepEqual(JSON.parse(f.dom.window.localStorage.getItem('awiw.director.workspace.v1')),workspace);
  assert.equal(f.calls.filter(call=>call.method==='POST').length,0,'failed restore does not replace or save the existing work');
  failed=false;f.click('refresh');
  await until(()=>f.root.querySelector('[role=tab][aria-selected=true]')?.dataset.cdProjectId==='project-two'&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
  assert.equal(f.root.querySelectorAll('[role=tab]').length,2);
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  assert.equal(f.records().find(item=>item.id==='project-two').revision,1);
});

test('the existing six-second restored-project deadline reports its error and releases New Open and Refresh',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});let requested=false,aborted=false;
  const f=await fixture(t,{waitForLoad:false,workspace:{openIds:['project-one'],activeId:'project-one'},override:(url,options)=>{
    if(url!=='/api/director/projects/project-one')return;requested=true;
    return new Promise((resolve,reject)=>options.signal.addEventListener('abort',()=>{aborted=true;reject(options.signal.reason);},{once:true}));
  }});
  await until(()=>requested);
  assert.equal(f.root.querySelector('[data-cd-action=refresh]').disabled,true);
  t.mock.timers.tick(5999);await Promise.resolve();assert.equal(aborted,false,'the unchanged GET deadline is still six seconds');
  t.mock.timers.tick(1);
  await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);
  assert.equal(aborted,true);assert.match(f.root.querySelector('[data-cd-error]').textContent,/The service did not respond/);assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);
  for(const action of ['new','open-work','refresh'])assert.equal(f.root.querySelector(`[data-cd-action=${action}]`).disabled,false);
  assert.equal(f.calls.filter(call=>call.method==='POST').length,0);
});

test('an old rejected startup restore cannot release the loading owner of a remounted workspace',async t=>{
  const pending=[];const f=await fixture(t,{waitForLoad:false,workspace:{openIds:['project-one'],activeId:'project-one'},override:url=>{
    if(url==='/api/director/projects/project-one')return new Promise((resolve,reject)=>pending.push({resolve,reject}));
  }});
  await until(()=>pending.length===1);f.client.unmount();f.client.mount(f.root);await until(()=>pending.length===2);
  pending[0].reject(new f.dom.window.DOMException('The unmounted request was aborted.','AbortError'));await pause(20);
  for(const action of ['new','open-work','refresh'])assert.equal(f.root.querySelector(`[data-cd-action=${action}]`).disabled,true,'the current restore still owns loading');
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,true,'an unmounted request cannot replace the current page error');
  pending[1].resolve(json(f.records()[0]));
  await until(()=>f.root.querySelector('[role=tab][aria-selected=true]')?.dataset.cdProjectId==='project-one'&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
  for(const action of ['new','open-work','refresh'])assert.equal(f.root.querySelector(`[data-cd-action=${action}]`).disabled,false);
});

test('a conflicting delete of another saved project refreshes that list without locking the open document',async t=>{
  const f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],override:url=>url==='/api/director/projects/project-two/delete'?json({error:{code:'director_revision_conflict',message:'Project revision conflict'}},409):undefined});f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);
  f.root.querySelector('[data-cd-action=delete-project][data-cd-project-id=project-two]').click();await until(()=>f.root.querySelector('[data-cd-error]').textContent.includes('open project is still editable')&&!f.root.querySelector('[data-cd-action=new]').disabled);
  assert.equal(f.root.querySelector('[role=tab][aria-selected=true]').dataset.cdProjectId,'project-one');assert.equal(f.root.querySelector('[data-cd-field=idea]').disabled,false);assert.equal(f.root.querySelector('[data-cd-action=save]').disabled,false);assert.equal(f.root.querySelector('[data-cd-action=reload]'),null);
});

test('deleting the active document clears it even if opening the next tab temporarily fails',async t=>{
  const f=await fixture(t,{projects:[makeProject(),makeProject('project-two')],workspace:{openIds:['project-one','project-two'],activeId:'project-one'},override:url=>url==='/api/director/projects/project-two'?json({error:{message:'Temporary read error'}},503):undefined});f.click('open-work');await until(()=>f.root.querySelector('[data-work-picker]').open);f.root.querySelector('[data-cd-action=delete-project][data-cd-project-id=project-one]').click();await until(()=>f.records()[0].deletedAt&&f.root.querySelector('[data-cd-error]').textContent.includes('Temporary'));
  assert.equal(f.root.querySelector('[data-cd-start]').hidden,false);assert.equal(f.root.querySelector('[data-cd-action=save]'),null);assert.equal(f.root.querySelector('[data-cd-field=name]').value,'');assert.equal(f.root.querySelector('[role=tab]').dataset.cdProjectId,'project-two');assert.equal(f.root.querySelector('[role=tab][aria-selected=true]'),null);
});

test('Story modes use script, idea, references or no input and every mode enters a reviewable draft',async t=>{
  for (const [mode,changes] of [['random',{idea:'',script:''}],['references',{idea:'',script:'',references:[{id:'ref',sourceId:'image',label:'A boat',role:'prop',description:''}]}],['idea',{idea:'A boat finds a lantern.'}],['script',{script:'A boat follows a glowing fish.'}]]) {
    const f=await fixture(t,{projects:[makeProject('project-one',{story:null,plan:null,...changes})],override:url=>url.startsWith('/api/director/status')?json({ready:true,textModelId:'writer',analysisModelId:'vision',models:[{id:'writer',name:'Writer'},{id:'vision',name:'Image analyst',canAnalyze:true}]}):undefined});
    assert.equal(directorStoryMode({...f.records()[0],...changes}),mode);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,true);assert.equal(f.root.querySelector('[data-cd-field=analysisModelId]').value,'vision');
    f.input('[data-cd-field=analysisModelId]','vision');f.click('story');await until(()=>f.calls.some(call=>call.url.endsWith('/story'))&&!f.root.querySelector('[data-cd-action=confirm-story]').disabled);
    const request=f.calls.find(call=>call.url.endsWith('/story'));assert.equal(request.body.mode,mode);assert.equal(request.body.analysisModelId,'vision');assert.equal(f.root.querySelector('[data-cd-story=script]').value,makeStory().script);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,false);
    f.click('confirm-story');await until(()=>!f.root.querySelector('[data-cd-action=plan]').disabled);assert.equal(f.calls.find(call=>call.url.endsWith('/confirm-story')).body.storyId,'story-one');
    f.client.unmount();
  }
});

test('a fresh references-only project saves multiple images, preserves in-flight edits, and saves and replans fractional shots through the real Director service',async t=>{
  const { createDirectorService } = await import('../backend/director.mjs');
  const dataDir=await mkdtemp(path.join(os.tmpdir(),'awiw-director-ui-story-')),calls=[];
  const buffer=await sharp({create:{width:32,height:48,channels:3,background:'#ff2020'}}).png().toBuffer();
  const storyBeats=[
    {id:'discovery',title:'Discovery',description:'The courier opens the garden door.',cause:'A green shoot invites the courier.',result:'The garden is found.',weight:7},
    {id:'watering',title:'Watering',description:'The courier waters a dry plant.',cause:'The discovered plant is dry.',result:'The plant is watered.',weight:7},
    {id:'rest',title:'Rest',description:'The courier rests beside the garden.',cause:'The plant has been watered.',result:'The courier rests beside the garden.',weight:8}
  ];
  // Explicit lifecycle replies exercise the real service and UI, rather than
  // pretending mocked generation proves native visual or narrative quality.
  const runtime={async status(){return {ready:true,selectedModelIds:['writer'],runtime:{installed:true},models:[{id:'writer',name:'Writer',installed:true},{id:'vision',name:'Analyst',installed:true,vision:{installed:true}}]};},async generate(args){
    calls.push(args);const properties=args.schema.properties||{};
    if(properties.subjects)return {description:'A courier wearing a charcoal jacket.',subjects:['One courier in a charcoal jacket'],setting:'A rooftop garden',style:'Cinematic evening light',uncertainties:[]};
    const data=Object.assign({},...args.messages.filter(message=>message.role==='user').map(message=>JSON.parse(message.content)));
    if(properties.characters&&properties.script){const draft=makeStory(),referenceIds=data.authority.references.map(item=>item.id);return {title:draft.title,synopsis:draft.synopsis,bible:draft.bible,script:draft.script,endingPrompt:draft.endingPrompt,characters:draft.characters.map(({id,name,appearance})=>({id,name,appearance,referenceIds})),locations:draft.locations.map(({id,name,description})=>({id,name,description,referenceIds}))};}
    if(properties.scenes)return {scenes:[{title:'Finding and tending the garden',startState:'The courier stands at the garden entrance.',
      action:storyBeats.map(beat=>beat.description).join(' '),endState:storyBeats.at(-1).result,characterIds:['courier'],locationId:'rooftop'}]};
    if(properties.shots)return {shots:Object.fromEntries(data.allocation.map((slot,index)=>{
      const beat=storyBeats[index];return [slot.id,{title:beat.title,connection:index?'continue':'cut',characterIds:['courier'],locationId:'rooftop',
        startState:index?storyBeats[index-1].result:'The courier stands at the garden entrance.',action:beat.description,endState:beat.result,
        segments:[{start:0,end:slot.duration/2,visual:beat.description,camera:'A medium view follows this garden action.',sound:'Quiet wind.',dialogue:[]},
          {start:slot.duration/2,end:slot.duration,visual:beat.result,camera:'The view holds the reached situation.',sound:'Quiet wind continues.',dialogue:[]}]}];
    }))};
    throw new Error('Add an explicit source-scene UI lifecycle reply for this schema.');
  }};
  const service=await createDirectorService({dataDir,runtime,simpleExecution:{},pollMs:0,readSourceImage:async(environmentId,sourceId)=>{assert.equal(environmentId,'env');assert.ok(['image-one','image-two'].includes(sourceId));return {buffer,name:sourceId+'.png'};}});
  let f,delaySave=false,releaseSave;t.after(async()=>{releaseSave?.();f?.client.unmount();await service.close();await rm(dataDir,{recursive:true,force:true});});
  const initial=await service.create({name:'References only',idea:'',script:'',language:'English',targetSeconds:29,environmentId:'env',recipeId:'ltx23',videoSettings:recipe.defaults});
  f=await fixture(t,{projects:[initial],pollMs:30,override:async(url,options)=>{
    if(url.startsWith('/api/director/')){const parsed=new URL(url,'http://localhost'),result=await service.handle({method:options.method||'GET',path:parsed.pathname,query:parsed.searchParams,body:options.body?JSON.parse(options.body):{}});if(delaySave&&url.endsWith('/save')){delaySave=false;await new Promise(resolve=>{releaseSave=resolve;});}return json(result.data,result.status||200);}
    if(url.startsWith('/api/gallery/images?'))return json({items:['one','two'].map(id=>({id:'asset-'+id,mediaType:'image',availability:'available',file:id+'.png',format:'png',thumbnailUrl:'/api/gallery/images/asset-'+id+'/thumbnail'})),total:2});
    if(url.endsWith('/video/sources')){const body=JSON.parse(options.body),id=body.assetId==='asset-one'?'image-one':'image-two';return json({id,name:id+'.png',width:32,height:48,url:'/api/comfy/environments/env/video/sources/'+id+'/file'});}
  }});
  for(const id of ['one','two']){f.click('reference-library');await until(()=>f.root.querySelector('[data-ies-choose="asset-'+id+'"]'));f.root.querySelector('[data-ies-choose="asset-'+id+'"]').click();await until(()=>f.root.querySelectorAll('[data-cd-reference]').length===(id==='one'?1:2)&&!f.root.querySelector('[data-cd-action=story]').disabled);}
  assert.equal(f.root.querySelector('[data-cd-field=idea]').value,'');assert.equal(f.root.querySelector('[data-cd-field=script]').value,'');assert.match(f.root.querySelector('[data-cd-story-mode]').textContent,/reference images/i);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  f.click('story');await until(()=>!f.root.querySelector('[data-cd-action=confirm-story]').disabled);const saves=f.calls.filter(call=>call.url.endsWith('/save')),storyRequest=f.calls.find(call=>call.url.endsWith('/story'));assert.ok(saves.length>=2);for(const save of saves){assert.equal(Object.hasOwn(save.body,'story'),false);assert.equal(Object.hasOwn(save.body,'plan'),true);assert.equal(save.body.plan,null);}assert.equal(saves.at(-1).body.references.length,2);assert.equal(storyRequest.body.mode,'references');const analysisCalls=calls.filter(call=>call.schema.properties?.subjects);assert.equal(analysisCalls.length,2);assert.ok(analysisCalls.every(call=>call.modelId==='vision'));assert.equal(calls.filter(call=>call.schema.properties?.characters).length,1);
  const created=await service.read(initial.id);assert.equal(created.story.status,'draft');assert.equal(created.story.mode,'references');assert.equal(created.referenceAnalysis.length,2);assert.equal(created.references.length,2);assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,false);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  for(const key of ['causalProps','locationRoles','propStates','checks','verdict'])assert.equal(calls.filter(call=>call.schema.properties?.[key]).length,0,'Story creation must not run the retired semantic preproduction gates.');
  assert.equal(created.story.pipeline,'narrative-first-v1');assert.equal(created.story.worldPrepared,false);assert.equal(created.story.directionReview,undefined);assert.equal(created.analysisModelId,'vision');
  assert.ok(analysisCalls.every(call=>call.unloadAfter===true));
  assert.ok(calls.filter(call=>!call.schema.properties?.subjects).every(call=>call.modelId==='writer'&&call.unloadAfter===false));
  assert.equal(created.story.script,makeStory().script);assert.equal(created.story.beats.length,1,'Story keeps its whole-narrative storage bridge while Plan authors separate timed scenes.');
  delaySave=true;f.input('[data-cd-story=synopsis]','The supplied couriers find one rooftop garden together.');await until(()=>releaseSave);assert.equal(f.root.querySelector('[data-cd-story=synopsis]').disabled,false);const storyField=f.input('[data-cd-story=synopsis]','The courier uses both reference images to find the rooftop garden.');await pause(90);assert.equal(f.root.querySelector('[data-cd-story=synopsis]'),storyField);assert.equal(storyField.value,'The courier uses both reference images to find the rooftop garden.');releaseSave();await until(()=>f.calls.filter(call=>call.url.endsWith('/save')).length>=saves.length+2&&!f.root.querySelector('[data-cd-action=save]').disabled || !f.root.querySelector('[data-cd-error]').hidden);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true,f.root.querySelector('[data-cd-error]').textContent);const edited=await service.read(initial.id);assert.equal(edited.story.id,created.story.id);assert.equal(edited.story.synopsis,'The courier uses both reference images to find the rooftop garden.');assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).at(-1).body.story.id,created.story.id);
  f.click('confirm-story');await until(()=>!f.root.querySelector('[data-cd-action=plan]').disabled);assert.equal((await service.read(initial.id)).story.id,created.story.id);assert.equal((await service.read(initial.id)).story.status,'confirmed');f.click('plan');
  try{await until(()=>f.root.querySelectorAll('[data-cd-shot-id]').length===3&&!f.root.querySelector('[data-cd-action=plan]').disabled);}catch(error){assert.fail('Real-service plan failed: '+JSON.stringify((await service.read(initial.id)).ai));}
  const planned=await service.read(initial.id);assert.equal(planned.ai.status,'complete',planned.ai.error);assert.equal(planned.story.id,created.story.id);assert.equal(planned.story.status,'confirmed');assert.equal(planned.plan.storyId,created.story.id);assert.equal(planned.plan.review,undefined);assert.ok(simplePlanCurrent(planned.plan,planned));assert.ok(planned.plan.shots.length);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  assert.deepEqual(planned.plan.shots.map(shot=>shot.duration),[9.67,9.66,9.67]);
  assert.ok(f.root.querySelector('[data-cd-source-plan-ready]'));assert.doesNotMatch(f.root.querySelector('[data-cd-plan-review]').textContent,/Plan review passed/);
  assert.equal(planned.story.worldPrepared,false);assert.equal(planned.story.storyboard,undefined);assert.equal(planned.plan.progressReview,undefined);assert.equal(planned.analysisModelId,'vision');
  assert.equal(planned.planSemanticReview,undefined);
  assert.equal(calls.filter(call=>call.schema.properties?.scenes).length,1,'One complete event outline precedes timed shot writing.');
  assert.equal(calls.filter(call=>call.schema.properties?.shots).length,1,'One shot author realizes the one event as three timed shots.');
  for(const key of ['passed','entries','sequence','events','layoutSourceId','windows','dialogueWindows','continuity','camera'])
    assert.equal(calls.filter(call=>call.schema.properties?.[key]).length,0,'The source-scenes lifecycle does not invoke '+key+' stages.');
  assert.ok(planned.plan.simplePlan.authored.every(scene=>scene.segments.length===2));
  for(let index=1;index<planned.plan.shots.length;index++)assert.equal(planned.plan.shots[index].startState,planned.plan.shots[index-1].endState,'Actual authored endpoints, not recreated source poses, connect the scenes.');
  assert.ok(calls.filter(call=>!call.schema.properties?.subjects).every(call=>call.modelId==='writer'&&call.unloadAfter===false));
  const length=f.root.querySelector('[data-cd-shot=duration]');assert.equal(length.value,'9.67');assert.equal(length.checkValidity(),true,'App-allocated hundredths must pass native input validation.');
  const savedBefore=f.calls.filter(call=>call.url.endsWith('/save')).length;f.click('save');await until(()=>f.calls.filter(call=>call.url.endsWith('/save')).length>savedBefore&&!f.root.querySelector('[data-cd-action=save]').disabled);assert.deepEqual((await service.read(initial.id)).plan.shots.map(shot=>shot.duration),[9.67,9.66,9.67]);
  f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-cd-stage-page=plan]').hidden,true);f.click('plan');await until(()=>f.calls.filter(call=>call.url.endsWith('/plan')).length===2&&!f.root.querySelector('[data-cd-action=plan]').disabled);const replanned=await service.read(initial.id);assert.notEqual(replanned.ai.id,planned.ai.id);assert.equal(replanned.ai.status,'complete',replanned.ai.error);assert.equal(replanned.plan.review,undefined);assert.ok(simplePlanCurrent(replanned.plan,replanned));assert.deepEqual(replanned.plan.shots.map(shot=>shot.duration),[9.67,9.66,9.67]);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
  assert.equal(calls.filter(call=>call.schema.properties?.scenes).length,2,'Each explicit Plan click rebuilds its complete event outline.');
  assert.equal(calls.filter(call=>call.schema.properties?.shots).length,2,'Each explicit Plan click makes exactly one shot-author call for this one-event outline.');
});

test('legacy plans with fractional clip lengths can be saved and edited without weakening the duration bounds',async t=>{
  const project=makeProject('legacy',{story:null});project.plan.shots[0].duration=8.77;
  const f=await fixture(t,{projects:[project]});f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);assert.equal(f.calls.find(call=>call.url.endsWith('/save')).body.plan.shots[0].duration,8.77);
  const length=f.input('[data-cd-shot=duration]','3.99'),count=f.calls.filter(call=>call.url.endsWith('/save')).length;assert.equal(length.checkValidity(),false);f.click('save');await pause(30);assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).length,count,'Out-of-range timing must still block the save.');
  f.input('[data-cd-shot=duration]','6.02');f.click('save');await until(()=>f.calls.filter(call=>call.url.endsWith('/save')).length>count&&!f.root.querySelector('[data-cd-action=save]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/save')).at(-1).body.plan.shots[0].duration,6.02);assert.equal(f.records()[0].plan.shots[0].duration,6.02);
});

test('editing the story keeps cast and beats but requires confirmation before planning',async t=>{
  const f=await fixture(t);f.root.querySelector('[data-cd-step=story]').click();f.input('[data-cd-story=script]','The courier carries a seed home.');assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,false);f.click('confirm-story');await until(()=>f.calls.some(call=>call.url.endsWith('/confirm-story'))&&!f.root.querySelector('[data-cd-action=plan]').disabled);
  const saved=f.calls.find(call=>call.url.endsWith('/save')).body.story;assert.equal(saved.status,'draft');assert.equal(saved.script,'The courier carries a seed home.');assert.deepEqual(saved.characters,makeStory().characters);assert.deepEqual(saved.beats,makeStory().beats);
});

test('optional Plan findings stay inspectable without blocking valid generation',async t=>{
  const project=makeProject();project.plan.storyId='story-one';project.plan.review={status:'needs_changes',repairAttempts:0,summary:'A cause is missing.',issues:[{id:'causality',severity:'error',category:'causality',shotIds:['two'],message:'The door opens before the courier reaches it.',suggestion:'Move the approach before opening.'}]};
  project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='film-'+shot.id;
  const f=await fixture(t,{projects:[project]});assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);assert.match(f.root.querySelector('[data-cd-plan-review]').textContent,/door opens.*Move the approach/);assert.equal(f.root.querySelector('[data-cd-plan-review] details').open,false);f.root.querySelector('[data-cd-review-shot=two]').click();assert.equal(f.root.querySelector('[data-cd-shot=title]').value,'Shot two');
  f.click('generate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));assert.equal(f.calls.filter(call=>call.url.endsWith('/review')).length,0);f.click('stop');await until(()=>f.records()[0].execution.status==='canceled'&&!f.root.querySelector('[data-cd-action=review]').disabled);
  f.click('review');await until(()=>f.root.querySelector('[data-cd-plan-review]').textContent.includes('review passed')&&!f.root.querySelector('[data-cd-action=generate]').disabled);assert.equal(f.calls.filter(call=>call.url.endsWith('/review')).length,1);
});

test('deterministic plan readiness is distinct from optional AI review and describes just-in-time preparation in both locales',async t=>{
  for(const locale of ['en','ko'])await t.test(locale,async t=>{
    const project=makeProject();project.plan.review={status:'passed',scope:'preproduction-contract',semanticApproval:false,issues:[],summary:'Timing and required fields checked.',repairAttempts:0};
    const f=await fixture(t,{locale,projects:[project]});
    const review=f.root.querySelector('[data-cd-plan-review]');
    assert.equal(review.querySelector('strong').textContent,locale==='en'?'Plan ready':'플랜 준비 완료');
    assert.equal(review.querySelector('.cd-storybar small'),null,'structural validation has no fictional AI repair count');
    assert.doesNotMatch(review.textContent,/Plan review passed|계획 검토 통과/);
    assert.match(review.textContent,locale==='en'?/does not approve story continuity or generated image and video quality/:/이야기 연속성이나 생성 이미지·영상 품질을 승인한 결과는 아닙니다/);
    await until(()=>f.root.querySelector('[data-cd-production-message]').textContent.includes(locale==='en'?'optional':'미리'));
    const preparation=f.root.querySelector('[data-cd-production-message]').textContent;
    assert.match(preparation,locale==='en'?/each shot needs.*successful endpoint.*optional/:/필요한 이미지를 준비.*마지막 화면을 다음 샷.*미리/);
    assert.doesNotMatch(preparation,/then one opening frame per shot|각 샷의 시작 화면을 만듭니다/);
    assert.equal(f.calls.some(call=>call.url.endsWith('/review')||call.url.endsWith('/production')),false);
  });
});

test('a current film plan with prepared openings can submit without an AI review',async t=>{
  const project=makeProject();project.story.fingerprint='current-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='current-story';delete project.plan.review;
  project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='opening-'+shot.id;
  const f=await fixture(t,{projects:[project]});f.click('generate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/review')).length,0);assert.equal(f.root.querySelector('[data-cd-error]').hidden,true);
});

test('failed replanning with a stale or rejected required receipt blocks generation and rebuilds through the automatic whole-plan check',async t=>{
  for(const locale of ['en','ko'])for(const status of ['stale','needs_changes'])await t.test(locale+' '+status,async t=>{
    const project=makeProject();project.story.fingerprint='current-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='current-story';
    project.plan.review={status:'passed',scope:'preproduction-contract',semanticApproval:false,issues:[],summary:'Only structural fields are ready.'};
    project.planSemanticReview={version:1,scope:'whole-plan-preproduction',status};
    project.ai={id:'failed-replan',status:'failed',operation:'plan',error:'A later shot could not be prepared.'};
    project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='opening-'+shot.id;
    project.execution.shots=[{id:'one',status:'complete',takes:[{promptId:'saved-take',status:'complete',url:'/saved-take.mp4'}],url:'/saved-take.mp4'}];
    const savedTakes=structuredClone(project.execution.shots);
    const f=await fixture(t,{locale,projects:[project],override:(url,options,{records})=>{
      if(url.endsWith('/plan')){const current=records[0];current.planSemanticReview={...current.planSemanticReview,status:'passed'};current.ai={id:'fresh-plan',status:'complete',operation:'plan'};current.revision++;return json(current);}
    }});
    const review=f.root.querySelector('[data-cd-required-plan-review]');assert.ok(review);assert.equal(review.classList.contains('is-attention'),true);
    assert.equal(review.querySelector('strong').textContent,locale==='en'?(status==='stale'?'Plan review is out of date':'The shot plan needs correction'):(status==='stale'?'플랜 검수 기록이 최신 상태가 아닙니다':'샷 플랜을 수정해야 합니다'));
    assert.match(review.textContent,locale==='en'?/automatically check its complete story and shot directions/:/전체 이야기와 샷 지시를 자동으로 검수/);
    assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,true);
    assert.match(f.root.querySelector('[data-cd-generation-requirement]').textContent,locale==='en'?/Rebuild the shot plan/:/플랜을 다시 만들면/);
    assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/plan')),false,'failed planning never automatically starts AI or GPU work');
    // Even an externally enabled control must be rejected before a generate POST.
    const selected=f.root.querySelector('[data-cd-action=regenerate]');selected.disabled=false;selected.click();
    await until(()=>!f.root.querySelector('[data-cd-error]').hidden&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
    assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
    f.click('rebuild-plan');await until(()=>!f.root.querySelector('[data-cd-required-plan-review]')&&!f.root.querySelector('[data-cd-action=regenerate]').disabled);
    assert.equal(f.calls.filter(call=>call.url.endsWith('/plan')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/review')).length,0,'optional legacy review does not restore the required whole-plan receipt');
    assert.equal(f.calls.find(call=>call.url.endsWith('/plan')).body.executionEnvironmentId,'env');
    assert.deepEqual(f.records()[0].execution.shots,savedTakes);assert.equal(f.records()[0].planSemanticReview.status,'passed');
    assert.equal(f.root.querySelector('[data-cd-plan-review] strong').textContent,locale==='en'?'Plan ready':'플랜 준비 완료');
  });
});

test('source-scene plans prepare through the generation action without the legacy image or review prerequisites',async t=>{
  for (const locale of ['en','ko']) await t.test(locale,async t=>{
    const project=makeProject();project.story.fingerprint='source-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='source-story';
    project.plan.simplePlan={version:'source-scenes-v1',source:'authored-scenes',sourceDigest:'server-source-digest'};
    project.planSemanticReview={version:1,status:'stale'};
    project.plan.shots[0].action='The courier opens the door.\n\nCourier\n"A garden!"';
    project.plan.shots[1].connection='continue';
    const originalPlan=structuredClone(project.plan), selectedRecipe={...recipe,id:'minimax-h3-ref2va',family:'h3',supportsReferenceImages:true,modes:['reference']};
    project.recipeId=selectedRecipe.id;project.videoSettings={...selectedRecipe.defaults,recipeId:selectedRecipe.id};
    const f=await fixture(t,{locale,projects:[project],selectedRecipe});
    assert.equal(directorSimplePlan(project),true);assert.equal(directorStoryPlanReady(project),true);
    assert.equal(f.root.querySelector('.cd-production').hidden,true);
    assert.equal(f.root.querySelector('[data-cd-required-plan-review]'),null);
    assert.equal(f.root.querySelector('[data-cd-source-plan-ready]').textContent,locale==='en'?'Ready to generate':'영상 생성 준비됨');
    assert.equal(f.root.querySelector('[data-cd-action=review]').hidden,true);assert.equal(f.root.querySelector('[data-cd-action=revise]').hidden,true);
    assert.equal(f.root.querySelector('[data-cd-starting-image]').hidden,true);
    assert.equal(f.calls.some(call=>call.url.includes('/production/catalog')),false,'old image preparation is not required by this delivery path');
    assert.equal(f.root.querySelector('[data-cd-generation-requirement]').textContent,'');
    assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);
    f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
    assert.deepEqual(f.calls.findLast(call=>call.url.endsWith('/save')).body.plan,originalPlan,'saving preserves exact scenes and their server metadata');
    f.click('generate');await until(()=>f.root.querySelector('.cv-model-notice[open] [data-cvmn-confirm]')&&!f.root.querySelector('[data-cvmn-confirm]').disabled);
    f.root.querySelector('[data-cvmn-confirm]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
    assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
    assert.equal(f.calls.some(call=>call.url.endsWith('/production')||call.url.endsWith('/review')||call.url.endsWith('/revise')),false);
    assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,false,'the existing video progress and stop controls remain available');
  });
});

test('source-scene preparation exposes the real opening sampler and then preserves native video progress despite an empty legacy task list',async t=>{
  const project=makeProject();project.story.fingerprint='source-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='source-story';
  project.plan.simplePlan={version:'source-scenes-v1',source:'authored-scenes'};
  project.production={id:'simple-production',status:'running',phase:'generating-opening',nextAction:'generate',sequential:true,environmentId:'env',tasks:[]};
  project.execution={strategy:'source-scenes-v1',ownerId:project.id,status:'ready',environmentId:'env',executionEnvironmentId:'env',run:null,shots:[],exports:[],
    opening:{promptId:'opening-job',status:'running',createdAt:new Date(Date.now()-4000).toISOString(),stage:{id:'sampling'},progress:{promptId:'opening-job',node:{value:2,max:8,label:'First-frame sampler'}},settings:{server:'not-needed-for-presentation'},rawReceipt:'server-only'}};
  const f=await fixture(t,{projects:[project],pollMs:30,projectResponse:directorClientProject});
  const dock=f.root.querySelector('[data-composer-execution]'),gauge=dock.querySelector('progress');
  assert.equal(dock.dataset.state,'running');assert.equal(gauge.value,2);assert.equal(gauge.max,8);
  assert.equal(dock.querySelector('[data-composer-measurement]').textContent,'25%');assert.match(dock.textContent,/Shot opening image.*Sampling.*Step 2\/8.*First-frame sampler/);
  assert.doesNotMatch(dock.textContent,/0 of 0 materials/);assert.equal(f.root.querySelector('[data-cd-action=stop]').hidden,false);
  const current=f.records()[0],run={id:'video-run',status:'running',phase:'generating',executionEnvironmentId:'env',currentSceneId:'one',currentPromptId:'video-job',sceneIds:['one','two'],startedAt:new Date().toISOString()};
  const job={runId:run.id,promptId:'video-job',environmentId:'env',status:'running',stage:{id:'sampling'},settings:recipe.defaults,progress:{promptId:'video-job',node:{value:3,max:20,label:'Video sampler'}}};
  current.production.phase='generating';current.execution={...current.execution,status:'running',run,opening:{...current.execution.opening,status:'complete'},videoProject:{environmentId:'env',run,scenes:[{id:'one',selectedCandidateId:'video-job',candidates:[job]}]}};current.revision++;
  await until(()=>dock.querySelector('[data-composer-measurement]').textContent==='15%');
  assert.equal(gauge.value,3);assert.equal(gauge.max,20);assert.match(dock.textContent,/Shot 1\/2.*Step 3\/20.*Video sampler/);assert.doesNotMatch(dock.textContent,/0 of 0 materials|First-frame sampler/);
  current.execution.videoProject.scenes[0].candidates[0].stage={id:'decoding'};current.revision++;
  await until(()=>dock.querySelector('[data-composer-title]').textContent==='Decoding video');assert.equal(gauge.hasAttribute('value'),false);
});

test('the source-scene UI path requires its exact server marker and the current confirmed story',()=>{
  const project=makeProject();project.story.fingerprint='source-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='source-story';
  project.plan.simplePlan={version:'source-scenes-v1',source:'authored-scenes'};project.planSemanticReview={status:'stale'};
  assert.equal(directorStoryPlanReady(project),true);
  for(const change of [{version:'source-scenes-v2',source:'authored-scenes'},{version:'source-scenes-v1',source:'unknown'},null]) {
    const other=structuredClone(project);other.plan.simplePlan=change;
    assert.equal(directorSimplePlan(other),false);assert.equal(directorStoryPlanReady(other),false,'old review rules remain in effect');
  }
  const changed=structuredClone(project);changed.story.status='draft';assert.equal(directorStoryPlanReady(changed),false);
  changed.story.status='confirmed';changed.story.fingerprint='changed';assert.equal(directorStoryPlanReady(changed),false);
  changed.plan.storyId='another-story';assert.equal(directorSimplePlan(changed),false);
});

test('a current passed required receipt leaves selected-only generation enabled and preserves ordinary manual-plan generation',async t=>{
  for(const status of ['passed',null])await t.test(status||'manual',async t=>{
    const project=makeProject();project.story.fingerprint='current-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='current-story';
    if(status)project.planSemanticReview={version:1,scope:'whole-plan-preproduction',status};
    project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='opening-'+shot.id;
    const f=await fixture(t,{projects:[project]});assert.equal(f.root.querySelector('[data-cd-required-plan-review]'),null);
    assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,false);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,false);
    f.click('regenerate');await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
    assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.shotIds,['one']);
    assert.equal(f.calls.some(call=>call.url.endsWith('/plan')||call.url.endsWith('/review')),false);
  });
});

test('refreshing a failed replan invalidates visible generation controls without discarding the saved first take',async t=>{
  const project=makeProject();project.story.fingerprint='current-story';project.plan.storyId=project.story.id;project.plan.storyFingerprint='current-story';
  project.planSemanticReview={version:1,scope:'whole-plan-preproduction',status:'passed'};
  project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='opening-'+shot.id;
  project.execution.shots=[{id:'one',status:'complete',takes:[{promptId:'saved-take',status:'complete',url:'/saved-take.mp4'}],url:'/saved-take.mp4'}];
  const f=await fixture(t,{projects:[project]});assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,false);
  const current=f.records()[0];current.planSemanticReview.status='stale';current.ai={id:'failed-replan',operation:'plan',status:'failed',error:'Future shot preparation failed.'};current.revision++;
  f.click('refresh');await until(()=>f.root.querySelector('[data-cd-required-plan-review]')&&!f.root.querySelector('[data-cd-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').disabled,true);
  assert.equal(f.root.querySelector('[data-cd-action=rebuild-plan]').disabled,false);
  assert.deepEqual(f.records()[0].execution.shots,project.execution.shots);assert.equal(f.root.querySelector('[data-cd-action=regenerate]').textContent,'Regenerate selected shot');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/plan')),false);
});

test('shot image preparation exposes its actual engine and active opening progress outside collapsed materials',async t=>{
  const project=makeProject('project-one',{production:{status:'running',action:'images',environmentId:'env',tasks:[{kind:'character',label:'Courier',status:'complete'},{kind:'location',label:'Garden',status:'complete'},{kind:'opening',role:'prop',shotId:'one',label:'Gate opening',status:'running',promptId:'opening-one',stage:{id:'sampling'},progress:{promptId:'opening-one',node:{value:4,max:20,label:'Reference image sampler'}}}]}});
  const f=await fixture(t,{projects:[project],override:url=>url.includes('/production/catalog')?json({images:{recipes:[{id:'krea',name:'Krea2 Turbo',available:true,defaults:{steps:8},modelFields:{}}]},music:{recipes:[]},openingImages:{available:true,perShot:[{shotId:'one',conditioning:'reference'},{shotId:'two',conditioning:'text'}]}}):undefined});
  f.root.querySelector('[data-cd-step=plan]').click();await until(()=>!f.root.querySelector('[data-cd-production-engine-help]').hidden);
  assert.match(f.root.querySelector('[data-cd-production-engine-help]').textContent,/Krea2 Turbo.*Reference edit.*20 steps.*exact faces and details can vary/i);
  assert.equal(f.root.querySelector('.cd-material-details').open,false);assert.match(f.root.querySelector('[data-cd-production-overall]').textContent,/2 of 3 materials ready.*Gate opening.*Sampling.*20%.*Reference image sampler/);
});

test('prepared film images can be recreated explicitly without pretending the old receipt is missing',async t=>{
  const project=makeProject();project.plan.storyId=project.story.id;project.materialState={readyShotIds:['one','two'],readyEntityIds:['courier','rooftop']};for(const shot of project.plan.shots)shot.sourceId='opening-'+shot.id;
  const f=await fixture(t,{projects:[project],override:url=>url.includes('/production/catalog')?json({images:{recipes:[{id:'krea',name:'Krea2 Turbo',available:true,defaults:{width:1024,height:1024,steps:8},modelFields:{}}]},music:{recipes:[]}}):undefined});
  f.root.querySelector('[data-cd-step=plan]').click();await until(()=>f.root.querySelector('[data-cd-production-field=imageRecipeId]').value==='krea');
  assert.match(f.root.querySelector('[data-cd-production-message]').textContent,/All 2 shot images are ready/);assert.equal(f.root.querySelector('[data-cd-action=production-images]').textContent,'Recreate film images');
  f.click('production-images');await until(()=>f.calls.some(call=>call.url.endsWith('/production')));assert.equal(f.calls.find(call=>call.url.endsWith('/production')).body.regenerate,true);
});

test('completed image jobs with retired opening approvals show current material readiness instead of historical completion',async t=>{
  const project=makeProject('project-one',{materialState:{readyEntityIds:['courier','rooftop'],readyShotIds:[],missingShotIds:['one','two']},
    production:{status:'complete',action:'images',tasks:[{kind:'character',entityId:'courier',status:'complete'},
      {kind:'location',entityId:'rooftop',status:'complete'},...['one','two'].map(shotId=>({kind:'opening',shotId,status:'complete'}))]}});
  project.plan.storyId=project.story.id;for(const shot of project.plan.shots)shot.sourceId='saved-opening-'+shot.id;
  const f=await fixture(t,{projects:[project],override:url=>url.includes('/production/catalog')?json({images:{recipes:[{id:'krea',name:'Krea2 Turbo',available:true,defaults:{width:1024,height:1024,steps:8},modelFields:{}}]},music:{recipes:[]}}):undefined});
  f.root.querySelector('[data-cd-step=plan]').click();await until(()=>f.root.querySelector('[data-cd-production-overall]')?.textContent.includes('2 of 4 materials ready'));
  assert.doesNotMatch(f.root.querySelector('[data-cd-production-overall]').textContent,/4 of 4/);
  assert.equal(f.root.querySelector('[data-cd-action=production-images]').textContent,'Prepare shot images');
  assert.ok(f.records()[0].plan.shots.every(shot=>shot.sourceId.startsWith('saved-opening-')));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/production')).length,0);
});

test('shot narrative, cast, location, dialogue and sound save independently of the collapsed prompt',async t=>{
  const f=await fixture(t);assert.equal(f.root.querySelector('.cd-shot-advanced').open,false);f.input('[data-cd-shot=startState]','At the closed door.');f.input('[data-cd-shot=action]','Opens the door.');f.input('[data-cd-shot=endState]','Inside the garden.');f.input('[data-cd-shot=locationId]','rooftop');
  const cast=f.root.querySelector('[data-cd-character-ids]');cast.options[0].selected=true;cast.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));f.click('add-dialogue');f.input('[data-cd-dialogue=text]','It is still alive.');f.input('[data-cd-dialogue=delivery]','Softly');f.input('[data-cd-sound=ambience]','Wind and distant traffic');f.click('save');await until(()=>f.calls.some(call=>call.url.endsWith('/save'))&&!f.root.querySelector('[data-cd-action=save]').disabled);
  const saved=f.calls.find(call=>call.url.endsWith('/save')).body.plan.shots[0];assert.equal(saved.startState,'At the closed door.');assert.equal(saved.action,'Opens the door.');assert.equal(saved.endState,'Inside the garden.');assert.equal(saved.locationId,'rooftop');assert.deepEqual(saved.characterIds,['courier']);assert.deepEqual(saved.dialogue,[{characterId:'courier',text:'It is still alive.',delivery:'Softly'}]);assert.equal(saved.sound.ambience,'Wind and distant traffic');assert.equal(saved.prompt,makeShot('one').prompt);
  f.root.querySelector('[data-cd-remove-dialogue="0"]').click();assert.match(f.root.querySelector('[data-cd-dialogue-lines]').textContent,/No spoken dialogue/);
});

test('production uses verified image files and exact recipe defaults then sends cancellable work',async t=>{
  const imageRecipe={id:'checkpoint',name:'Image checkpoint',available:true,modelSelection:true,defaults:{width:768,height:1024,steps:25,cfg:6,seed:0,sampler:'euler',scheduler:'normal'},modelFields:{modelName:{label:'Checkpoint',choices:['portrait.safetensors'],selected:''}}};
  const f=await fixture(t,{override:url=>url.includes('/production/catalog')?json({images:{recipes:[imageRecipe]},music:{recipes:[]}}):undefined});f.root.querySelector('[data-cd-step=plan]').click();await until(()=>f.root.querySelector('[data-cd-production-model=modelName]'));assert.equal(f.root.querySelector('[data-cd-action=production-images]').disabled,true);
  f.input('[data-cd-production-model=modelName]','portrait.safetensors');f.click('production-images');await until(()=>f.calls.some(call=>call.url.endsWith('/production'))&&!f.root.querySelector('[data-cd-action=production-cancel]').disabled);
  const request=f.calls.find(call=>call.url.endsWith('/production'));assert.equal(request.body.action,'images');assert.equal(request.body.executionEnvironmentId,'env');assert.deepEqual(request.body.imageSettings,{recipeId:'checkpoint',width:768,height:1024,modelName:'portrait.safetensors',generation:{seed:0,steps:25,cfg:6,sampler:'euler',scheduler:'normal'}});assert.equal(f.root.querySelector('[data-cd-action=generate]').disabled,true);f.click('production-cancel');await until(()=>f.records()[0].production.status==='canceled');
});

test('optional soundtrack uses installed music recipe and preserves its defaults',async t=>{
  const music={id:'yue2',name:'YuE 2',ready:true,defaults:{checkpoint:'music.safetensors',steps:50,seed:0,planning:{cfg:4}}};const f=await fixture(t,{override:url=>url.includes('/production/catalog')?json({images:{recipes:[]},music:{recipes:[music]}}):undefined});f.root.querySelector('[data-cd-step=plan]').click();await until(()=>f.root.querySelector('[data-cd-production-field=musicRecipeId]').value==='yue2');f.input('[data-cd-production-field=musicStyle]','Warm piano and quiet strings');f.input('[data-cd-production-field=musicLyrics]','');f.click('production-music');await until(()=>f.calls.some(call=>call.url.endsWith('/production')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/production')).body.musicSettings,{...music.defaults,recipeId:'yue2',style:'Warm piano and quiet strings',lyrics:'',maxDuration:15});
});

test('each take shows measured clip length separately from its completed generation duration',async t=>{
  const takes=['a','b'].map((promptId,index)=>({promptId,status:'complete',selected:index===0,actualDuration:index?7.2:5.1,startedAt:'2026-10-07T03:00:00.000Z',finishedAt:index?'2026-10-07T03:00:40.000Z':'2026-10-07T03:02:00.000Z',url:`/api/comfy/environments/env/video/jobs/${promptId}/files/0`,settings:{...recipe.defaults,frames:120}}));const f=await fixture(t,{projects:[makeProject('project-one',{execution:{shots:[{id:'one',status:'complete',takes,selectedPromptId:'a',actualDuration:5.1}],exports:[]}})]});
  assert.match(f.root.querySelector('[data-cd-output-length]').textContent,/5\.1 s generated.*Generation 120\.0 s/);f.root.querySelector('[data-cd-take-id=b]').click();assert.match(f.root.querySelector('[data-cd-output-length]').textContent,/7\.2 s generated.*Generation 40\.0 s/);assert.equal(directorTakeElapsed({elapsedMs:12345,createdAt:'2026-10-07T03:00:00.000Z'}),null);
});

test('a finished rejected take is previewed without selecting it or counting it as ready',async t=>{
  const takes=['old','latest'].map(promptId=>({promptId,status:'complete',selected:false,actualDuration:10.13,url:`/api/comfy/environments/env/video/jobs/${promptId}/files/0`,qualityReview:{required:true,status:'rejected',passed:false,issues:[{message:'The action did not match this shot.'}]}}));
  takes.push({promptId:'missing-file',status:'complete',selected:false,qualityReview:{required:true,status:'failed',passed:false}});
  const project=makeProject('project-one',{execution:{shots:[{id:'one',status:'failed',takes}],exports:[]}}), f=await fixture(t,{projects:[project]});
  assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),takes[1].url);
  assert.equal(f.root.querySelector('[data-cd-take-id=latest]').getAttribute('aria-pressed'),'true');
  assert.match(f.root.querySelector('[data-cd-stale]').textContent,/The action did not match this shot/);
  assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);
  assert.match(f.root.querySelector('[data-cd-execution]').textContent,/0 of 2/);
  assert.equal(f.records()[0].execution.shots[0].selectedPromptId,undefined);
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
  f.root.querySelector('[data-cd-take-id=old]').click();
  assert.equal(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),takes[0].url);
  assert.equal(f.root.querySelector('[data-cd-action=select-take]').disabled,true);
});

test('Assemble and save selects a folder, retries only saving, opens Assets and restores deleted film history',async t=>{
  const film=filmReceipt('film-one',{saveStatus:'failed',saveError:'Folder is not writable.'});const f=await fixture(t,{projects:[completedFilmProject([film])],override:url=>url==='/api/directories/pick'?json({supported:true,path:'C:\\Films'}):undefined});assert.match(f.root.querySelector('[data-cd-film-message]').textContent,/assembled.*Folder is not writable/);f.click('choose-film-folder');await until(()=>f.root.querySelector('[data-cd-delivery-field=saveFolder]').value==='C:\\Films');
  f.click('save-film');await until(()=>f.root.querySelector('[data-cd-film-status]').textContent==='Film saved');assert.equal(f.calls.find(call=>call.url.endsWith('/films/film-one/save')).body.saveFolder,'C:\\Films');assert.equal(f.calls.some(call=>call.url.endsWith('/export')),false);assert.equal(f.root.querySelector('[data-cd-film-info] a[href^="#assets/videos"]').getAttribute('href'),'#assets/videos?asset=video-asset');assert.match(f.root.querySelector('[data-cd-film-info] code').textContent,/C:\\Films\\film.mp4/);
  f.click('delete-film');await until(()=>f.root.querySelector('[data-cd-film-status]').textContent==='Film deleted');assert.equal(f.root.querySelector('[data-cd-film-preview] video'),null);assert.equal(f.root.querySelectorAll('[data-cd-export-id]').length,1);f.click('restore-film');await until(()=>f.root.querySelector('[data-cd-film-status]').textContent==='Film saved');assert.ok(f.root.querySelector('[data-cd-film-preview] video'));
  f.input('[data-cd-delivery-field=saveFolder]','C:\\Films');f.click('export');await until(()=>f.calls.some(call=>call.url.endsWith('/export')));const request=f.calls.find(call=>call.url.endsWith('/export'));assert.equal(request.body.saveFilm,true);assert.equal(request.body.saveFolder,'C:\\Films');
});

test('rapid assemble clicks submit one job and retain visible progress while the server admits it',async t=>{
  let resolveExport;const f=await fixture(t,{projects:[completedFilmProject()],override:(url,options,{records})=>url.endsWith('/export')?new Promise(resolve=>{resolveExport=()=>{records[0].execution.exports.push(filmReceipt('pending',{status:'exporting',finishedAt:null}));records[0].revision++;resolve(json(records[0]));};}):undefined});
  const control=f.root.querySelector('[data-cd-action=export]');control.click();control.click();await until(()=>resolveExport);assert.equal(f.calls.filter(call=>call.url.endsWith('/export')).length,1);assert.equal(control.disabled,true);assert.match(f.root.querySelector('[data-composer-execution]').textContent,/Assembling & saving/);resolveExport();await until(()=>f.records()[0].execution.exports.length===1);assert.equal(f.root.querySelector('[data-cd-action=export]').disabled,true);
});

test('reference story creation requires a available image analyst and input edits immediately revoke story confirmation',async t=>{
  const f=await fixture(t,{projects:[makeProject('project-one',{references:[{id:'ref',sourceId:'image-one',role:'character',label:'Courier',description:''}]})],override:url=>url.startsWith('/api/director/status')?json({ready:true,textModelId:'writer',analysisReady:false,models:[{id:'writer',name:'Writer'}]}):undefined});f.root.querySelector('[data-cd-step=story]').click();assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,true);assert.match(f.root.querySelector('[data-cd-ai-requirement]').textContent,/Prepare an image analysis model/);f.input('[data-cd-field=idea]','The courier changes direction.');assert.equal(f.root.querySelector('[data-cd-action=plan]').disabled,false);assert.equal(f.root.querySelector('[data-cd-story-status]').textContent,'Story draft');
});

test('Story keeps creation inline when AI is ready and exposes setup only for a missing configuration',async t=>{
  let ready=true;const f=await fixture(t,{projects:[makeProject('project-one',{story:null,plan:null})],override:url=>url.startsWith('/api/director/status')?json({ready,textModelId:ready?'writer':'',models:ready?[{id:'writer',name:'Writer',available:true}]:[]}):undefined});
  const setup=f.root.querySelector('[data-cd-action=ai-settings]');assert.equal(setup.hidden,true);assert.equal(setup.parentElement.hidden,true);assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,false);assert.equal(f.navigation.length,0);
  ready=false;f.click('refresh');await until(()=>!setup.hidden&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(setup.parentElement.hidden,false);assert.match(f.root.querySelector('[data-cd-ai-requirement]').textContent,/Prepare a local AI writer/);assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,true);f.click('ai-settings');assert.deepEqual(f.navigation.at(-1),['composer','prompt']);
  ready=true;f.click('refresh');await until(()=>setup.hidden&&!f.root.querySelector('[data-cd-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-cd-action=story]').disabled,false);
});

test('original inspiration cannot mark canonical materials ready; generated artifacts can',async t=>{
  const project=makeProject('project-one',{references:[{id:'portrait',sourceId:'raw-portrait',role:'character',label:'Courier',description:'A charcoal coat'}]});project.story.characters[0].referenceIds=['portrait'];
  const imageRecipe={id:'portrait',name:'Portrait profile',available:true,defaults:{width:768,height:1024,steps:20,seed:0},modelFields:{modelName:{label:'Checkpoint',choices:['portrait.safetensors'],selected:'portrait.safetensors'}}};
  const f=await fixture(t,{projects:[project],override:url=>url.includes('/production/catalog')?json({images:{recipes:[imageRecipe]},music:{recipes:[]}}):undefined});f.root.querySelector('[data-cd-step=plan]').click();await until(()=>f.root.querySelector('[data-cd-production-field=imageRecipeId]').value==='portrait');
  const materials=f.root.querySelector('[data-cd-production-entities]');assert.equal(materials.querySelectorAll('img').length,0);assert.match(materials.textContent,/Image to prepare/);assert.equal(f.root.querySelector('[data-cd-action=production-images]').disabled,false);
  const stored=f.records()[0];stored.materials={artifacts:[{id:'film-courier',kind:'character',entityId:'courier',sourceId:'canonical-courier'}]};stored.materialState={readyEntityIds:['courier'],readyShotIds:[]};stored.revision++;f.click('refresh');await until(()=>materials.querySelector('img[src*="canonical-courier"]'));
  assert.equal(materials.querySelectorAll('img').length,1);assert.equal(materials.querySelector('img[src*="raw-portrait"]'),null);assert.equal(f.root.querySelector('[data-cd-action=production-images]').disabled,false,'Shot openings still need preparation.');
});

test('image material dock and cards show the current native sampler and clear stale percent on disconnection',async t=>{
  const task={entityId:'courier',role:'character',label:'Courier portrait',status:'running',promptId:'image-current',startedAt:new Date(Date.now()-4000).toISOString(),stage:{id:'sampling'},progress:{promptId:'image-current',node:{value:5,max:20,label:'Image sampler'}}};
  const project=makeProject('project-one',{production:{status:'running',environmentId:'env',tasks:[{entityId:'old',role:'character',label:'Old portrait',status:'complete',progress:{node:{value:100,max:100}}},task,{entityId:'rooftop',role:'location',label:'Garden',status:'pending'}]}});const f=await fixture(t,{projects:[project],pollMs:30});
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/Courier portrait.*Sampling/);assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'25%');assert.match(f.root.querySelector('[data-composer-detail]').textContent,/5\s*\/\s*20.*Image sampler.*1 of 3 materials ready/);assert.equal(f.root.querySelector('[data-composer-elapsed]').hidden,false);
  const material=()=>f.root.querySelector('[data-cd-material-id=courier] .cd-material-progress');assert.match(material().textContent,/Sampling.*25%.*5\s*\/\s*20.*Image sampler/);assert.equal(material().querySelector('progress').value,5);
  const record=f.records()[0];record.production.tasks[1].progress.status='disconnected';record.revision++;await until(()=>f.root.querySelector('[data-composer-execution]').dataset.state==='disconnected');assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'');assert.equal(f.root.querySelector('[data-composer-progress] progress').hasAttribute('value'),false);assert.match(material().textContent,/connection lost/i);assert.doesNotMatch(material().textContent,/25%|5\s*\/\s*20|Image sampler/);assert.equal(material().querySelector('progress').hasAttribute('value'),false);
  record.production.tasks[1].progress={promptId:'image-current',node:{value:5,max:20,label:'Text encoder'}};record.production.tasks[1].stage={id:'encoding'};record.revision++;await until(()=>f.root.querySelector('[data-composer-title]').textContent.includes('Encoding inputs'));assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'');assert.match(f.root.querySelector('[data-composer-detail]').textContent,/Text encoder/);
});

test('clip playback failure stays scoped to the current take, retries locally and clears after a successful load or a new clip',async t=>{
  const project=completedFilmProject(), output=project.execution.shots[0];
  output.selectedPromptId='take-a';output.takes=[{promptId:'take-a',selected:true,status:'complete',url:output.url,settings:recipe.defaults},{promptId:'take-b',status:'complete',url:'/api/comfy/environments/env/video/jobs/take-b/files/0',settings:recipe.defaults}];
  const f=await fixture(t,{projects:[project],pollMs:30}), notice=f.root.querySelector('[data-cd-preview-playback-error]'), globalError=f.root.querySelector('[data-cd-error]');
  const first=f.root.querySelector('[data-cd-preview] video');first.currentTime=2;first.dispatchEvent(new f.dom.window.Event('error'));
  assert.equal(notice.hidden,false);assert.match(notice.textContent,/clip preview could not be loaded/);assert.equal(globalError.hidden,true);assert.doesNotMatch(globalError.textContent,/no finished clip/);
  await pause(100);assert.equal(f.root.querySelector('[data-cd-preview] video'),first);assert.equal(first.currentTime,2);assert.equal(notice.hidden,false);
  f.click('retry-clip-preview');const retried=f.root.querySelector('[data-cd-preview] video');assert.notEqual(retried,first);assert.equal(retried.getAttribute('src'),first.getAttribute('src'));assert.equal(notice.hidden,true);
  retried.dispatchEvent(new f.dom.window.Event('error'));assert.equal(notice.hidden,false);retried.dispatchEvent(new f.dom.window.Event('loadeddata'));assert.equal(notice.hidden,true);assert.equal(f.root.querySelector('[data-cd-preview] video'),retried);
  retried.dispatchEvent(new f.dom.window.Event('error'));f.root.querySelector('[data-cd-take-id=take-b]').click();assert.equal(notice.hidden,true);assert.match(f.root.querySelector('[data-cd-preview] video').getAttribute('src'),/take-b/);
  retried.dispatchEvent(new f.dom.window.Event('error'));assert.equal(notice.hidden,true,'A late error from a replaced take cannot affect the active preview.');
  f.root.querySelector('[data-cd-shot-id=two]').click();const previous=f.root.querySelector('[data-cd-preview] video');previous.dispatchEvent(new f.dom.window.Event('error'));assert.equal(notice.hidden,false);
  f.records()[0].execution.shots[1].url='/api/comfy/environments/env/video/jobs/two-new/files/0';f.records()[0].revision++;
  await until(()=>f.root.querySelector('[data-cd-preview] video')?.getAttribute('src').includes('two-new'));
  assert.equal(notice.hidden,true);assert.equal(globalError.hidden,true);assert.equal(f.calls.some(call=>call.method==='POST'),false,'Preview retries never generate or save a take.');
});

test('successful clip playback never clears a real generation error',async t=>{
  const f=await fixture(t,{projects:[completedFilmProject()],override:url=>url.endsWith('/generate')?json({error:{message:'Native video preparation failed.'}},503):undefined});
  f.click('regenerate');await until(()=>f.root.querySelector('[data-cd-error]').textContent.includes('Native video preparation failed.'));
  const video=f.root.querySelector('[data-cd-preview] video'), notice=f.root.querySelector('[data-cd-preview-playback-error]');
  video.dispatchEvent(new f.dom.window.Event('error'));assert.equal(notice.hidden,false);assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Native video preparation failed.');
  video.dispatchEvent(new f.dom.window.Event('canplay'));assert.equal(notice.hidden,true);assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);assert.equal(f.root.querySelector('[data-cd-error]').textContent,'Native video preparation failed.');
});

test('soundtrack progress names YuE planning and music tokens and clears measurements during decoding',async t=>{
  const task={entityId:'',role:'music',label:'Soundtrack',status:'running',promptId:'music-current',startedAt:new Date(Date.now()-2000).toISOString(),stage:{id:'planning'},progress:{promptId:'music-current',node:{label:'Plan melody and chords'}}};const project=makeProject('project-one',{production:{status:'running',action:'music',environmentId:'env',tasks:[task]}});const f=await fixture(t,{projects:[project],pollMs:30});
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/Soundtrack.*Planning melody and chords/);assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'');assert.match(f.root.querySelector('[data-cd-production-music-status]').textContent,/Soundtrack.*Planning melody and chords/);
  const record=f.records()[0];record.production.tasks[0].stage={id:'music-tokens'};record.production.tasks[0].progress.node={value:8,max:32,label:'Generate music tokens'};record.revision++;await until(()=>f.root.querySelector('[data-composer-measurement]').textContent==='25%');assert.match(f.root.querySelector('[data-composer-title]').textContent,/Soundtrack.*Generating music tokens/);assert.match(f.root.querySelector('[data-cd-production-music-status]').textContent,/Generating music tokens.*25%.*8\s*\/\s*32/);
  record.production.tasks[0].stage={id:'decoding'};record.production.tasks[0].progress.node={value:8,max:32,label:'Decode audio in tiles'};record.revision++;await until(()=>f.root.querySelector('[data-composer-title]').textContent.includes('Decoding output'));assert.equal(f.root.querySelector('[data-composer-measurement]').textContent,'');assert.match(f.root.querySelector('[data-cd-production-music-status]').textContent,/Decoding output.*Decode audio in tiles/);assert.doesNotMatch(f.root.querySelector('[data-cd-production-music-status]').textContent,/25%|8\s*\/\s*32/);
});

test('automatic image preparation failure remains visible in Takes after polling and reopening work',async t=>{
  const message='The empty room could not pass visual inspection after 3 attempts.';
  const production={status:'running',action:'images',nextAction:'generate',environmentId:'env',startedAt:'2026-10-08T01:00:00.000Z',tasks:[{label:'Courier',status:'complete'},{label:'The room',status:'running'},{label:'Opening',status:'pending'}]};
  const f=await fixture(t,{projects:[makeProject('project-one',{production})],pollMs:30});
  f.root.querySelector('[data-cd-step=takes]').click();
  const record=f.records()[0];record.production.status='failed';record.production.error={message};record.production.tasks[1].status='failed';record.production.tasks[1].error={message};record.revision++;
  await until(()=>f.root.querySelector('[data-composer-execution]').dataset.state==='failed');
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);
  assert.match(f.root.querySelector('[data-cd-error]').textContent,/empty room.*3 attempts/);
  assert.match(f.root.querySelector('[data-composer-title]').textContent,/The room.*Failed/i);
  assert.doesNotMatch(f.root.querySelector('[data-composer-title]').textContent,/Ready to generate/);
  assert.match(f.root.querySelector('[data-composer-detail]').textContent,/empty room.*3 attempts/);
  f.click('refresh'); await until(()=>!f.root.querySelector('[data-cd-action=refresh]').disabled);
  f.root.querySelector('[data-cd-step=takes]').click();
  assert.equal(f.root.querySelector('[data-composer-execution]').dataset.state,'failed');
  assert.equal(f.root.querySelector('[data-cd-error]').hidden,false);
});
