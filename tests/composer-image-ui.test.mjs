import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImageComposer, restoreImageDraft, imageJobPreview, imageJobBasePreview, imageComposerColumnLayout } from '../src/composer-image.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';
import { createFilerobotViewportFixture } from './fixtures/filerobot-viewport.mjs';
import { installFilerobotLayout } from './fixtures/filerobot-layout.mjs';
import { setLocale } from '../src/i18n.js';

function remixFixtureApi() {
  const records=new Map(),model={id:'remix-ai',name:'Fixture vision writer',provider:'managed',available:true,canAnalyze:true,canRemix:true};let serial=0;
  const source=id=>({id,name:id+'.png',width:640,height:480,url:'/api/comfy/environments/env/video/sources/'+id+'/file'});
  const fetchOverride=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;
    if(url.startsWith('/api/image/remix/status'))return Response.json({groups:[{id:'managed',models:[model]}],models:[model],analysisModelId:model.id,remixModelId:model.id,analysisReady:true,remixReady:true,runs:[...records.values()],activeRun:[...records.values()].find(row=>['queued','running'].includes(row.status))||null});
    if(url.startsWith('/api/gallery/images?'))return Response.json({items:[{id:'remix-reference',file:'Reference.png',mediaType:'image',format:'png',availability:'available'}],total:1});
    if(url.endsWith('/video/sources')){assert.ok(Object.keys(body).every(key=>['assetId','dataUrl','name'].includes(key)));return Response.json({source:source(body.assetId||'local-reference')});}
    if(['/api/image/remix/analyze','/api/image/remix/runs'].includes(url)){
      const kind=url.endsWith('/analyze')?'analysis':'remix',run={id:'ai-'+ ++serial,kind,status:'complete',input:body,source:source(body.sourceId),analysis:kind==='analysis'?{prompt:'A paper bird.',source:source(body.sourceId),model}:null,candidates:kind==='remix'?[1,2,3].map(number=>({id:'idea-'+number,title:'Remix '+number,summary:'A new paper bird setting',keep:body.keep,change:body.change,positivePrompt:'A paper bird in a moonlit forest '+number})):[]};records.set(run.id,run);return Response.json({run},{status:202});
    }
    if(url.startsWith('/api/image/remix/runs/'))return Response.json({run:records.get(url.split('/').at(-1))});
    return null;
  };
  return {fetchOverride,records};
}
async function imageRemixCandidates(f){
  const panel=f.root.querySelector('[data-im-panel]');panel.open=true;panel.dispatchEvent(new f.dom.window.Event('toggle'));
  await until(()=>f.root.querySelector('[data-im-model=analysis]').value==='remix-ai');
  f.root.querySelector('[data-ci-remix] [data-ies-action=assets]').click();await until(()=>f.root.querySelector('[data-ies-choose=remix-reference]'));f.root.querySelector('[data-ies-choose=remix-reference]').click();
  await until(()=>!f.root.querySelector('[data-im-action=analyze]').disabled);f.root.querySelector('[data-im-action=analyze]').click();await until(()=>!f.root.querySelector('[data-im-action=suggest]').disabled);
  f.root.querySelector('[data-im-action=suggest]').click();await until(()=>f.root.querySelectorAll('[data-im-action=apply]').length===3&&!f.root.querySelector('[data-im-action=apply]').disabled);
}

test('Image Create applies a remix only on request, preserves negative text and sends verified proof separately from generation settings',async t=>{
  const ai=remixFixtureApi(),f=await fixture(t,{fetchOverride:ai.fetchOverride});f.input('modelName','sdxl.safetensors');f.input('prompt','Original authoring');f.input('negativePrompt','Keep negative');await imageRemixCandidates(f);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Original authoring');assert.equal(f.calls.some(call=>call.url.endsWith('/image/generate')),false);
  f.root.querySelector('[data-im-action=apply][data-im-id=idea-2]').click();assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'A paper bird in a moonlit forest 2');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'Keep negative');
  const proof={runId:'ai-2',candidateId:'idea-2'};assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).remix.appliedProof,proof);
  f.input('prompt','Manually improved remix');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);assert.equal(f.root.querySelector('form').checkValidity(),true,JSON.stringify([...f.root.querySelector('form').elements].filter(field=>field.checkValidity&&!field.checkValidity()).map(field=>({field:field.outerHTML,message:field.validationMessage}))));f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));
  const body=f.calls.find(call=>call.url.endsWith('/image/generate')).body;assert.deepEqual(body.remix,proof);assert.equal(body.settings.prompt,'Manually improved remix');assert.equal(body.settings.negativePrompt,'Keep negative');assert.equal(body.settings.remix,undefined);
});
test('Image remix belongs to its authoring work and survives remount while new work starts without a source or proof',async t=>{
  const ai=remixFixtureApi(),f=await fixture(t,{fetchOverride:ai.fetchOverride});f.input('prompt','First work');await imageRemixCandidates(f);f.root.querySelector('[data-im-action=apply]').click();
  const first=JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId;f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-ci-field=prompt]').value==='A paper bird in a moonlit forest 1'&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelectorAll('[data-im-action=apply]').length,3);f.root.querySelector('[data-work-action=new]').click();await until(()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId!==first&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-im-source]').hidden,true);assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).remix.appliedProof,null);
  f.root.querySelector(`[data-work-action=activate][data-work-id="${first}"]`).click();await until(()=>f.root.querySelector('[data-ci-field=prompt]').value==='A paper bird in a moonlit forest 1'&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).remix.source.id,'remix-reference');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).remix.appliedProof,{runId:'ai-2',candidateId:'idea-1'});
});
test('an external saved prompt clears remix provenance and Undo without altering its imported negative text',async t=>{
  const ai=remixFixtureApi(),f=await fixture(t,{fetchOverride:ai.fetchOverride});f.input('modelName','sdxl.safetensors');await imageRemixCandidates(f);f.root.querySelector('[data-im-action=apply]').click();
  f.client.openPrompt({text:'An unrelated saved prompt',negativePrompt:'Saved negative'});assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'An unrelated saved prompt');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'Saved negative');
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));assert.equal(saved.remix.appliedProof,null);assert.equal(saved.remix.undo,null);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));assert.equal(f.calls.find(call=>call.url.endsWith('/image/generate')).body.remix,undefined);
});
test('an active remix AI task blocks Image generation and work changes while allowing targeted AI cancellation',async t=>{
  const ai=remixFixtureApi();let run;
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(url==='/api/image/remix/analyze'){run={id:'busy-analysis',kind:'analysis',status:'running',input:JSON.parse(options.body),analysis:null,candidates:[]};return Response.json({run},{status:202});}
    if(url==='/api/image/remix/runs/busy-analysis/cancel'){run.status='canceled';return Response.json({run});}
    if(url==='/api/image/remix/runs/busy-analysis')return Response.json({run});return ai.fetchOverride(url,options);
  }});
  f.input('prompt','Generate later');const panel=f.root.querySelector('[data-im-panel]');panel.open=true;panel.dispatchEvent(new f.dom.window.Event('toggle'));await until(()=>f.root.querySelector('[data-im-model=analysis]').value==='remix-ai');
  f.root.querySelector('[data-ci-remix] [data-ies-action=assets]').click();await until(()=>f.root.querySelector('[data-ies-choose=remix-reference]'));f.root.querySelector('[data-ies-choose=remix-reference]').click();await until(()=>!f.root.querySelector('[data-im-action=analyze]').disabled);
  f.root.querySelector('[data-im-action=analyze]').click();await until(()=>run);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);
  f.setEnvironments([{id:'env',defaultForNewWork:true,currentForNewWork:false,runtimeState:'offline'},{id:'running',defaultForNewWork:false,currentForNewWork:true,runtimeState:'ready'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId,'env');assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).remix.analysisRun.id,'busy-analysis');
  f.root.querySelector('form.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await pause(5);assert.equal(f.calls.some(call=>call.url.endsWith('/image/generate')),false);
  f.root.querySelector('[data-im-action=cancel]').click();await until(()=>!f.root.querySelector('button[type=submit]').disabled);assert.equal(f.root.querySelector('[data-work-action=new]').disabled,false);
});

async function until(check){for(let i=0;i<150;i++){if(check())return;await pause(10);}assert.fail('Image UI did not settle');}
const recipe={id:'sdxl-checkpoint',name:'SDXL',available:true,modelSelection:true,modelChoices:['sdxl.safetensors'],vaeChoices:[],supportsNegativePrompt:true,defaults:{width:1024,height:1024,steps:20,cfg:7,seed:0,sampler:'euler',scheduler:'normal'}};
async function fixture(t,{saved,workCache,workStore,empty=false,offline=false,fetchOverride,storageAvailable=true,folderPicker,catalogOptions={},openVideo,pollMs=100000,livePollMs=pollMs}={}){
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173',pretendToBeVisual:true}),original={};
  const canvas=installEditorCanvas(dom.window);
  installFilerobotLayout(dom.window);
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new dom.window.Event('close'));};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  original.FilerobotImageEditor=Object.getOwnPropertyDescriptor(globalThis,'FilerobotImageEditor');
  const basicVendors=[];
  const BasicVendor=createFilerobotViewportFixture({window:dom.window,dataUrl:'data:image/png;base64,Zml4dHVyZS1waXhlbHM=',designState:{adjustments:{rotation:0}},onConstruct:instance=>basicVendors.push(instance)});
  Object.defineProperty(globalThis,'FilerobotImageEditor',{configurable:true,value:class extends BasicVendor{
    constructor(element,config){super(element,config);delete element.getBoundingClientRect;}
  }});
  // Existing interaction cases start with a real saved model choice. Empty
  // workspace cases opt out and exercise the explicit start actions below.
  const singleton=saved??(empty||!storageAvailable?null:{environmentId:'env',draft:{modelName:'sdxl.safetensors'}});
  const store=new Map(singleton?[["awiw.composer.image.v1",JSON.stringify(singleton)]]:[]),calls=[],moves=[],workflows=[],toasts=[];let jobs=[],environments=[{id:'env',name:'Test Comfy',root:'C:/ComfyUI'}];
  if(workCache)store.set('awiw.composer.works.image.v1',JSON.stringify(workCache));
  const basicSources=new Map();
  const fetcher=async(url,options={})=>{
    calls.push({url,body:options.body?JSON.parse(options.body):undefined,signal:options.signal});
    if(fetchOverride){const result=await fetchOverride(url,options);if(result)return result;}
    const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
    if(url==='/api/image-postprocessing/luts')return json({items:[]});
    if(url.startsWith('/api/image-postprocessing/hdr-capabilities'))return json({available:false});
    if(url==='/api/image-postprocessing/sources'){
      const body=JSON.parse(options.body),name=body.name||(body.assetId||'local-file')+'.png',id='post_'+(body.assetId||name).replace(/[^\w-]/g,'_');
      const source={id,url:`/api/image-postprocessing/sources/${id}/file`,width:80,height:40,name,originalAssetId:body.assetId||''};basicSources.set(id,source);return json({source});
    }
    if(/^\/api\/image-postprocessing\/sources\/[\w-]+$/.test(url))return json({source:basicSources.get(url.split('/').at(-1))});
    if(url.endsWith('/environments'))return json({items:environments});
    if(url.endsWith('/catalog'))return offline?json({error:{message:'ComfyUI is not running.'}},409):json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:['paper.safetensors'],...catalogOptions}});
    if(url.endsWith('/jobs'))return json({items:jobs});
    if(url.endsWith('/generate')){const {settings}=JSON.parse(options.body),job={id:'record1',promptId:'job1',status:'queued',name:'SDXL',settings,graph:{nodes:[{id:1,type:'Sampler'}],links:[]},createdAt:new Date().toISOString(),files:[]};jobs=[job];return json({job,prompt_id:'job1',settings,graph:job.graph},202);}
    if(url.includes('/jobs/'))return json(jobs.find(j=>url.endsWith('/'+j.promptId)));
    if(url.endsWith('/cancel')){jobs[0].status='canceled';return json({requested:true});}
    if(url.endsWith('/runtime/start'))return json({runtime:{state:'starting'}},202);
    throw new Error('Unexpected UI request '+url);
  };
  const composerOptions={storage:storageAvailable?{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value),removeItem:key=>store.delete(key)}:null,workStore,fetcher,navigate:(...args)=>moves.push(args),openWorkflow:value=>workflows.push(value),openVideo,toast:value=>toasts.push(value),folderPicker,pollMs,livePollMs,loadEditorBitmap:canvas.loadBitmap};
  let client=createImageComposer(composerOptions);
  const root=dom.window.document.querySelector('#root');client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];});
  const input=(key,value)=>{const field=root.querySelector(`[data-ci-field="${key}"]`);assert.ok(field,key);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'||field.type==='checkbox'?'change':'input',{bubbles:true}));};
  const click=(action,value)=>{const el=[...root.querySelectorAll(`[data-ci-action="${action}"]`)].find(item=>value===undefined||item.dataset.value===String(value));assert.ok(el,action);el.click();};
  await until(()=>root.textContent.includes(offline?'ComfyUI is not running.':'SDXL'));
  if(!empty&&!root.querySelector('[data-ci-start]').hidden){await until(()=>!root.querySelector('[data-ci-action=start-create]').disabled);click('start-create');await until(()=>root.querySelector('[data-ci-start]').hidden&&!root.querySelector('[data-ci-action=refresh]').disabled);}
  await until(()=>!root.querySelector('[data-ci-action=refresh]').disabled);
  return {get client(){return client;},root,dom,store,calls,moves,workflows,toasts,input,click,canvas,basicVendors,reload(){client.unmount();client=createImageComposer(composerOptions);client.mount(root);return client;},setJobs:value=>{jobs=value;},setEnvironments:value=>{environments=value;},get jobs(){return jobs;}};
}

test('Image setup opens the selected native recipe bundle without replacing the image draft',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:'sdxl-checkpoint',modelName:'sdxl.safetensors',prompt:'Keep my authored image idea.'}},fetchOverride:async url=>url.endsWith('/catalog')?new Response(JSON.stringify({recipes:[{...recipe,available:false,reason:'SDXL model missing',reasonCode:'missing_models'}],options:{samplers:['euler'],schedulers:['normal'],loras:[]}})):undefined});
  f.click('hub');
  assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=sdxl&returnTo=composer%2Fimage']);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,'Keep my authored image idea.');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

// These fixtures check catalog/settings transport, not official sampling defaults;
// the shared native recipe's workflow tests own the actual FLUX3 node schedule.
const flux3Recipe=()=>({...recipe,id:'flux3-image-klein',name:'FLUX 3 Image Klein',modelSelection:false,supportsNegativePrompt:false,
  defaults:{...recipe.defaults,steps:16,cfg:1,scheduler:'simple'},modelFields:{
    modelName:{kind:'diffusion_model',type:'diffusion',choices:['flux3-image-klein-int8-convrot.safetensors'],selected:'flux3-image-klein-int8-convrot.safetensors'},
    clipName1:{kind:'text_encoder',type:'flux3',choices:['qwen3vl_4b_int8_convrot.safetensors'],selected:'qwen3vl_4b_int8_convrot.safetensors'},
    vaeName:{kind:'vae',type:'external',choices:['flux2-vae.safetensors'],selected:'flux2-vae.safetensors'},
  }});

test('the dedicated FLUX3 image recipe preserves the authored caption and carries its catalog settings through generation and result reuse',async t=>{
  const flux3=flux3Recipe(),caption='A medium-wide editorial photograph of a ceramic artist at a sunlit workbench. Her clay-covered hands shape a small bowl, with shelves of finished pottery behind her. Warm window light reveals the glaze textures and the quiet workshop.';
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:[]}}):null});
  f.input('prompt',caption);f.input('negativePrompt','Preserve the unrelated draft negative');f.input('recipeId',flux3.id);f.input('random',false);f.input('generation.seed',73);f.input('width',1280);f.input('height',768);f.input('output.subfolder','AWIW/FLUX3/Image');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,caption);assert.equal(f.root.querySelector('[data-ci-field="generation.steps"]').value,String(flux3.defaults.steps));assert.equal(f.root.querySelector('[data-ci-field="generation.cfg"]').value,String(flux3.defaults.cfg));
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));
  const submitted=f.calls.find(call=>call.url.endsWith('/image/generate')).body.settings;
  assert.equal(submitted.recipeId,flux3.id);assert.equal(submitted.prompt,caption);assert.equal(submitted.negativePrompt,'');
  for(const [key,field]of Object.entries(flux3.modelFields))assert.equal(submitted[key],field.selected);
  assert.deepEqual(submitted.generation,{seed:73,steps:flux3.defaults.steps,cfg:flux3.defaults.cfg,sampler:flux3.defaults.sampler,scheduler:flux3.defaults.scheduler});assert.equal(submitted.width,1280);assert.equal(submitted.height,768);assert.equal(submitted.output.subfolder,'AWIW/FLUX3/Image');
  f.jobs[0].status='complete';f.jobs[0].files=[{filename:'flux3.png',type:'output',url:'/api/comfy/environments/env/output?promptId=job1&index=0'}];f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=reuse]')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.input('recipeId',recipe.id);f.input('prompt','A later unrelated draft');f.click('reuse');
  assert.equal(f.root.querySelector('[data-ci-field=recipeId]').value,flux3.id);assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,caption);assert.equal(f.root.querySelector('[data-ci-field=random]').checked,false);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,restoreImageDraft(submitted));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/image/generate')).length,1);assert.equal(f.calls.some(call=>/\/image\/edit|\/image\/remix\/(analyze|ideas)/.test(call.url)),false);
});

test('missing FLUX3 image files open the exact Model Hub bundle while keeping the caption and draft intact',async t=>{
  const flux3={...flux3Recipe(),available:false,reasonCode:'missing_files',reason:'FLUX3 model components are missing.'},caption='My complete authored scene caption stays here.';
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:flux3.id,prompt:caption,generation:{seed:812}}},fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:[]}}):null});
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);f.click('hub');
  assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=flux3-image-klein&returnTo=composer%2Fimage']);
  const draft=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;assert.equal(draft.recipeId,flux3.id);assert.equal(draft.prompt,caption);assert.equal(draft.generation.seed,812);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.includes('/downloads')),false);
});

test('asset generation settings create a new Image work with the exact recipe and seed while retaining the existing draft',async t=>{
  const flux3=flux3Recipe(),settings=restoreImageDraft({recipeId:flux3.id,prompt:'The complete recorded caption, without a rewrite.',negativePrompt:'',width:1280,height:768,
    ...Object.fromEntries(Object.entries(flux3.modelFields).map(([key,field])=>[key,field.selected])),generation:{seed:73,steps:16,cfg:1,sampler:'euler',scheduler:'simple'},
    output:{format:'png',quality:91,pngCompression:3,embedWorkflow:true,subfolder:'AWIW/Flux3Klein/2026-10-17'},loras:[{name:'paper.safetensors',strengthModel:.6,strengthClip:.2}],refiner:{mode:'polish',strength:.3},upscale:{target:'2k',tileSize:512,tileOverlap:64}});
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:['paper.safetensors']}}):null});
  const works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  f.input('prompt','Keep my existing creation draft');f.input('negativePrompt','Keep my existing negative');const firstId=works().activeId,before=structuredClone(settings);
  const entry={assetId:'image_flux3',name:'Flux3 result.png',generation:{version:1,kind:'image',settings}};
  assert.equal(f.client.openSettings(entry),true);entry.generation.settings.prompt='Mutation after handoff';
  await until(()=>works().activeId!==firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(works().items.length,2);assert.equal(works().items.find(row=>row.id===firstId).snapshot.draft.prompt,'Keep my existing creation draft');
  assert.equal(works().items.find(row=>row.id===firstId).snapshot.draft.negativePrompt,'Keep my existing negative');
  assert.deepEqual(works().items.find(row=>row.id===works().activeId).snapshot.draft,before);assert.equal(f.root.querySelector('[data-ci-field=random]').checked,false);
  assert.equal(f.root.querySelector('[data-ci-create]').hidden,false);assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,true);assert.deepEqual(f.moves.at(-1),['composer','image']);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/sources')),false);
  f.reload();await until(()=>f.root.querySelector('[data-ci-field=prompt]')?.value===before.prompt&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,before);assert.equal(works().items.length,2);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/image/generate')).body.settings,before);
});

test('asset settings arriving from another route preserve a dirty Image edit and start a separate creation work',async t=>{
  const f=await fixture(t,{fetchOverride:entryApi}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  f.input('prompt','Keep the creation text too');f.client.openImage({sourceId:'my-edit-source'});
  await until(()=>f.root.querySelector('[data-ie-source-name]')?.textContent.includes('my-edit-source')&&!f.root.querySelector('[data-work-action=new]').disabled);
  const input=f.root.querySelector('[data-ie-field=replacementPrompt]');input.value='Keep my unfinished edit';input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  const oldId=works().activeId,before=structuredClone(works().items.find(row=>row.id===oldId).snapshot);f.client.unmount();
  const settings=restoreImageDraft({recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Caption from the asset',generation:{seed:123,steps:20,cfg:7,sampler:'euler',scheduler:'normal'}});
  assert.equal(f.client.openSettings({name:'Another image.png',generation:{version:1,kind:'image',settings}}),true);f.client.mount(f.root);
  await until(()=>works().activeId!==oldId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.deepEqual(works().items.find(row=>row.id===oldId).snapshot,before);assert.equal(works().items.length,2);assert.equal(f.root.querySelector('[data-ci-create]').hidden,false);
  f.root.querySelector(`[data-work-action=activate][data-work-id="${oldId}"]`).click();
  await until(()=>works().activeId===oldId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Keep my unfinished edit');assert.match(f.root.querySelector('[data-ie-source-name]').textContent,/my-edit-source/);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('asset settings with missing files retain their exact model paths and open the normal recipe Model Hub target',async t=>{
  const flux3={...flux3Recipe(),available:false,reasonCode:'missing_files',reason:'FLUX3 components are missing.'};
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:[]}}):null});
  const settings=restoreImageDraft({recipeId:flux3.id,prompt:'Retained asset caption',modelName:'old/flux3-model.safetensors',clipName1:'old/flux3-encoder.safetensors',vaeName:'verified/flux2-vae.safetensors',generation:{seed:456,steps:16,cfg:1,sampler:'euler',scheduler:'simple'}});
  f.client.openSettings({generation:{version:1,kind:'image',settings}});await until(()=>f.root.querySelector('[data-ci-field=recipeId]')?.value===flux3.id&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,settings);
  f.click('hub');assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=flux3-image-klein&returnTo=composer%2Fimage']);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/sources')||call.url.includes('/downloads')),false);
});

test('malformed or unsupported asset generation records cannot create work, overwrite a draft or navigate',async t=>{
  const f=await fixture(t),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;f.input('prompt','Keep the existing work');
  const before=structuredClone(works()),settings=restoreImageDraft({recipeId:recipe.id,prompt:'Recorded caption',modelName:'sdxl.safetensors'});
  for(const generation of [null,{version:2,kind:'image',settings},{version:1,kind:'video',settings},{version:1,kind:'image',settings:{}},
    {version:1,kind:'image',settings:{...settings,generation:{...settings.generation,cfg:NaN}}},{version:1,kind:'image',settings:{...settings,output:[]}},
    {version:1,kind:'image',settings:{...settings,modelName:' '}},{version:1,kind:'image',settings:{...settings,includeUpscale:true,upscale:undefined}},
    {version:1,kind:'image',settings:{...settings,includeUpscale:true,upscale:{target:'4k'}}},{version:1,kind:'image',settings:{...settings,includeRefiner:true,refiner:undefined}},
    {version:1,kind:'image',settings:{...settings,includeRefiner:true,refiner:{mode:'polish'}}},{version:1,kind:'image',settings:{...settings,output:undefined}}]){
    assert.equal(f.client.openSettings({generation}),false);
  }
  assert.deepEqual(works(),before);assert.deepEqual(f.moves,[]);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('asset reuse never fills an unrecorded required encoder or VAE from the current native recipe defaults',async t=>{
  const flux3=flux3Recipe(),f=await fixture(t,{fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:[]}}):null});
  for(const missing of ['clipName1','vaeName']){
    const settings=restoreImageDraft({recipeId:flux3.id,prompt:'The saved complete caption',...Object.fromEntries(Object.entries(flux3.modelFields).map(([key,field])=>[key,field.selected])),generation:{seed:73,steps:16,cfg:1,sampler:'euler',scheduler:'simple'},[missing]:''});
    const oldId=JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId;
    assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),true);
    await until(()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId!==oldId&&!f.root.querySelector('[data-work-action=new]').disabled);
    assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft[missing],'');
    f.click('model-settings');assert.equal(f.root.querySelector(`[data-ci-field="${missing}"]`).value,'');f.click('close-model-settings');
    f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.reload();await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
    assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft[missing],'');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
    f.click('hub');assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=flux3-image-klein&returnTo=composer%2Fimage']);
  }
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('a saved checkpoint recipe legitimately keeps empty external encoder and VAE slots during asset reuse',async t=>{
  const f=await fixture(t),settings=restoreImageDraft({recipeId:recipe.id,modelName:'sdxl.safetensors',clipName1:'',clipName2:'',vaeName:'',prompt:'Use the checkpoint internal components',generation:{seed:3,steps:20,cfg:7,sampler:'euler',scheduler:'normal'}});
  assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),true);
  await until(()=>f.root.querySelector('[data-ci-field=prompt]')?.value===settings.prompt&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,settings);assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/image/generate')).body.settings,settings);
});

test('asset reuse cannot substitute another installed model when the saved exact component is missing',async t=>{
  const flux3=flux3Recipe(),f=await fixture(t,{fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[recipe,flux3],options:{samplers:['euler'],schedulers:['normal','simple'],loras:[]}}):null});
  const settings=restoreImageDraft({recipeId:flux3.id,prompt:'The original caption',modelName:'missing/flux3-image-klein-int8-convrot.safetensors',clipName1:flux3.modelFields.clipName1.selected,vaeName:flux3.modelFields.vaeName.selected,generation:{seed:23,steps:16,cfg:1,sampler:'euler',scheduler:'simple'}});
  assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),true);
  await until(()=>f.root.querySelector('[data-ci-field=recipeId]')?.value===flux3.id&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.modelName,settings.modelName);
  f.click('hub');assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=flux3-image-klein&returnTo=composer%2Fimage']);
  f.click('model-settings');assert.equal(f.root.querySelector('[data-ci-field=modelName]').value,settings.modelName);assert.equal(f.root.querySelector('[data-ci-field=modelName] option:checked').disabled,true);
  f.input('modelName',flux3.modelFields.modelName.selected);f.click('close-model-settings');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(settings.modelName,'missing/flux3-image-klein-int8-convrot.safetensors');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('unknown saved image recipes stay visibly selected and cannot fall back to the first installed recipe',async t=>{
  const f=await fixture(t),settings=restoreImageDraft({recipeId:'future-image-recipe',prompt:'Keep this future recipe caption',modelName:'future-model.safetensors'});
  assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),true);
  await until(()=>f.root.querySelector('[data-ci-field=recipeId]')?.value===settings.recipeId&&!f.root.querySelector('[data-work-action=new]').disabled);
  const option=f.root.querySelector('[data-ci-field=recipeId] option:checked');assert.equal(option.disabled,true);assert.match(option.textContent,/future-image-recipe/);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,settings);
  f.click('hub');assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=future-image-recipe&returnTo=composer%2Fimage']);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('asset settings wait for current-work save recovery and then create one new work without replacing the recovered draft',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},loads=0,release;
  const gate=new Promise(resolve=>{release=resolve;}),workStore={load:async()=>{if(++loads===2)await gate;return structuredClone(remote);},save:async(kind,{revision,state})=>{if(revision!==remote.revision)throw Object.assign(new Error('Concurrent save'),{status:409});remote={revision:revision+1,state:structuredClone(state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,workStore}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;t.after(release);
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  f.input('prompt','The existing server work');f.root.querySelector('[data-ci-create] [data-work-action=save]').click();await until(()=>remote.revision===1);
  const oldId=works().activeId;f.input('prompt','Keep this later unfinished draft');remote.revision++;f.root.querySelector('[data-ci-create] [data-work-action=save]').click();await until(()=>loads===2);
  const settings=restoreImageDraft({recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'The incoming asset caption',generation:{seed:47,steps:20,cfg:7,sampler:'euler',scheduler:'normal'}});
  assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),true);await pause(10);assert.equal(works().activeId,oldId);
  release();await until(()=>works().activeId!==oldId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(works().items.length,2);assert.equal(works().items.find(row=>row.id===oldId).snapshot.draft.prompt,'Keep this later unfinished draft');
  assert.deepEqual(works().items.find(row=>row.id===works().activeId).snapshot.draft,settings);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('asset settings cannot switch away from a running Image generation or redirect its owner',async t=>{
  const f=await fixture(t),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  f.input('prompt','My active image');f.input('modelName','sdxl.safetensors');f.root.querySelector('button[type=submit]').click();await until(()=>f.jobs[0]?.status==='queued'&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const before=structuredClone(works()),settings=restoreImageDraft({recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'The other asset caption'});
  assert.equal(f.client.openSettings({generation:{version:1,kind:'image',settings}}),false);assert.deepEqual(works(),before);assert.deepEqual(f.moves,[]);
  assert.match(f.toasts.at(-1),/Finish or stop/);assert.equal(f.calls.filter(call=>call.url.endsWith('/image/generate')).length,1);
});

test('Image automatically uses the selected live engine while preserved outputs and new admissions keep distinct owners',async t=>{
  const binding=(id,identity=id)=>({adapterId:'comfy',environmentId:id,registryId:'comfy:'+id,identity});
  let rows=[{id:'env',name:'First',defaultForNewWork:true,currentForNewWork:true,runtimeState:'ready',executionBinding:binding('env')},{id:'current',name:'Current',defaultForNewWork:false,currentForNewWork:false,runtimeState:'offline',executionBinding:binding('current')}];
  const historical={promptId:'historical',status:'complete',name:'Earlier image',createdAt:'2026-10-05T00:00:00Z',graph:{nodes:[],links:[]},files:[{filename:'old.png',type:'output',url:'/api/comfy/environments/env/output?promptId=historical&index=0'}]};
  const f=await fixture(t,{pollMs:40,saved:{environmentId:'env',executionBinding:binding('env'),jobIds:['historical'],selectedId:'historical',draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Keep this exact authoring',negativePrompt:'Keep this negative',generation:{seed:123,steps:12}}},fetchOverride:async url=>{
    if(url.endsWith('/environments'))return Response.json({items:rows});
    if(url.endsWith('/image/jobs'))return Response.json({items:url.includes('/environments/env/')?[historical]:[]});
    if(url.endsWith('/image/jobs/historical'))return Response.json({job:historical});
    return null;
  }});
  await until(()=>f.root.querySelector('.ci-stage img'));
  const output=f.root.querySelector('.ci-stage img');rows=rows.map(row=>({...row,currentForNewWork:row.id==='current',runtimeState:row.id==='current'?'ready':'offline'}));
  await until(()=>JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId==='current');
  assert.equal(f.root.querySelector('.ci-stage img'),output);assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep this exact authoring');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'Keep this negative');
  f.click('workflow');assert.equal(f.workflows[0].environmentId,'env');
  rows=rows.map(row=>row.id==='current'?{...row,executionBinding:binding('current','reinstalled')}:row);
  f.root.querySelector('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>f.calls.some(call=>call.url.endsWith('/image/generate')));
  const call=f.calls.find(call=>call.url.endsWith('/image/generate'));assert.equal(call.url,'/api/comfy/environments/current/image/generate');assert.equal(call.body.executionBinding.identity,'reinstalled');assert.equal(call.body.settings.prompt,'Keep this exact authoring');assert.equal(call.body.settings.generation.steps,12);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).jobEnvironments.historical,'env');
  assert.equal(rows[0].defaultForNewWork,true);assert.equal(rows[1].defaultForNewWork,false);
});

test('Image retries live availability after an external start without manual refresh or losing typing focus',async t=>{
  let ready=false;const f=await fixture(t,{offline:true,pollMs:40,fetchOverride:async url=>url.endsWith('/image/catalog')?ready?Response.json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:[]}}):Response.json({error:{message:'ComfyUI is not running.'}},{status:409}):null});
  f.input('prompt','Continue typing this scene');ready=true;
  await until(()=>!f.root.querySelector('button[type=submit]').disabled);
  const field=f.root.querySelector('[data-ci-field=prompt]');field.focus();field.setSelectionRange(5,11);const checks=f.calls.filter(call=>call.url.endsWith('/environments')).length;
  await until(()=>f.calls.filter(call=>call.url.endsWith('/environments')).length>checks);await pause(60);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),field);assert.equal(document.activeElement,field);assert.equal(field.selectionStart,5);assert.equal(field.value,'Continue typing this scene');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('offline Image checks preserve the selected work tab, close icon, prompt node and focus without pulsing disabled tabs',async t=>{
  const f=await fixture(t,{offline:true,pollMs:40,fetchOverride:async url=>{if(!url.endsWith('/image/catalog'))return null;await pause(5);return Response.json({error:{message:'ComfyUI is not running.'}},{status:409});}});
  f.input('prompt','An unfinished scene that has not been manually saved');
  const tabs=f.root.querySelector('.composer-work-tabs'),tab=tabs.querySelector('[role=tab]'),close=tabs.querySelector('[data-work-action=close]'),icon=close.querySelector('img'),prompt=f.root.querySelector('[data-ci-field=prompt]');
  const changes=[];const observer=new f.dom.window.MutationObserver(records=>changes.push(...records));observer.observe(tabs,{subtree:true,childList:true,attributes:true,attributeFilter:['disabled'],attributeOldValue:true});t.after(()=>observer.disconnect());
  tab.focus();tabs.scrollLeft=33;let checks=f.calls.filter(call=>call.url.endsWith('/image/catalog')).length;
  await until(()=>f.calls.filter(call=>call.url.endsWith('/image/catalog')).length>=checks+3);await pause(15);
  assert.equal(f.root.querySelector('.composer-work-tabs [role=tab]'),tab);assert.equal(tab.getAttribute('aria-selected'),'true');assert.equal(document.activeElement,tab);assert.equal(tabs.scrollLeft,33);
  assert.equal(f.root.querySelector('.composer-work-tabs [data-work-action=close]'),close);assert.equal(close.querySelector('img'),icon);
  prompt.focus();prompt.setSelectionRange(3,18);prompt.scrollTop=27;checks=f.calls.filter(call=>call.url.endsWith('/image/catalog')).length;
  await until(()=>f.calls.filter(call=>call.url.endsWith('/image/catalog')).length>=checks+3);await pause(15);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),prompt);assert.equal(document.activeElement,prompt);assert.equal(prompt.selectionStart,3);assert.equal(prompt.selectionEnd,18);assert.equal(prompt.scrollTop,27);
  assert.equal(prompt.value,'An unfinished scene that has not been manually saved');assert.equal(changes.length,0,'Read-only availability retries neither replace tabs nor toggle their disabled attributes');
  const works=JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;assert.equal(works.activeId,tab.dataset.workId);assert.equal(works.items.find(item=>item.id===works.activeId).snapshot.draft.prompt,prompt.value);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('switching Image work during a background history read keeps late results out of the newly selected draft',async t=>{
  let hold=false,entered=false,release;const gate=new Promise(resolve=>{release=resolve;});
  t.after(()=>release());
  const late={promptId:'previous-work-result',status:'complete',createdAt:'2026-10-07T00:00:00Z',name:'Earlier work result',files:[]};
  const f=await fixture(t,{pollMs:40,saved:{environmentId:'env',draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'First unfinished draft'}},fetchOverride:async url=>{
    if(hold&&url.endsWith('/image/jobs')){entered=true;await gate;return Response.json({items:[late]});}
    if(url.endsWith('/image/jobs/'+late.promptId))return Response.json({job:late});return null;
  }});
  const first=f.root.querySelector('[role=tab][aria-selected=true]').dataset.workId;
  f.root.querySelector('[data-work-action=duplicate]').click();await until(()=>f.root.querySelectorAll('.composer-work-tab').length===2&&!f.root.querySelector('[data-work-action=duplicate]').disabled);
  const second=f.root.querySelector('[role=tab][aria-selected=true]').dataset.workId;f.input('prompt','Second unfinished draft');
  f.root.querySelector(`[data-work-action=activate][data-work-id="${first}"]`).click();await until(()=>f.root.querySelector('[data-ci-field=prompt]').value==='First unfinished draft'&&!f.root.querySelector('[data-work-action=duplicate]').disabled);
  hold=true;await until(()=>entered);
  const target=f.root.querySelector(`[data-work-action=activate][data-work-id="${second}"]`);assert.equal(target.disabled,false,'A background read permits switching idle authoring work');target.click();
  await until(()=>target.getAttribute('aria-selected')==='true');hold=false;release();
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled&&!f.root.querySelector('[data-work-action=duplicate]').disabled);await pause(60);
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1')),works=JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  assert.equal(works.activeId,second);assert.equal(saved.draft.prompt,'Second unfinished draft');assert.equal(saved.selectedId,'');assert.deepEqual(saved.jobIds,[]);assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Second unfinished draft');assert.equal(f.root.textContent.includes(late.name),false);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('a retained Image edit source does not reload its failed catalog on every offline check and recovers when its engine starts',async t=>{
  let ready=false;
  const source={id:'retained-source',environmentId:'env',width:80,height:40,name:'Retained.png',url:'/api/comfy/environments/env/image/edit/sources/retained-source/file'};
  const f=await fixture(t,{offline:true,pollMs:40,saved:{environmentId:'env',draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Keep this authoring'},editor:{environmentId:'env',source,replacementPrompt:'Keep this editing instruction'}},fetchOverride:async(url,options)=>{
    if(url.endsWith('/image/edit/catalog'))return ready?entryApi(url,options):Response.json({error:{message:'ComfyUI is not running.'}},{status:409});
    if(url.endsWith('/image/catalog'))return ready?Response.json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:[]}}):Response.json({error:{message:'ComfyUI is not running.'}},{status:409});
    return entryApi(url,options);
  }});
  await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  const editReads=()=>f.calls.filter(call=>call.url.endsWith('/image/edit/catalog')).length,reads=editReads(),tab=f.root.querySelector('[role=tab][aria-selected=true]'),canvas=f.root.querySelector('[data-ie-canvas]'),changes=[];
  const observer=new f.dom.window.MutationObserver(records=>changes.push(...records));observer.observe(f.root.querySelector('.composer-work-tabs'),{subtree:true,attributes:true,attributeFilter:['disabled']});t.after(()=>observer.disconnect());
  const checks=f.calls.filter(call=>call.url.endsWith('/image/catalog')).length;await until(()=>f.calls.filter(call=>call.url.endsWith('/image/catalog')).length>=checks+3);await pause(15);
  assert.equal(editReads(),reads);assert.equal(changes.length,0,'A failed hidden editor catalog does not pulse work locks');assert.equal(f.root.querySelector('[role=tab][aria-selected=true]'),tab);
  ready=true;await until(()=>!f.root.querySelector('button[type=submit]').disabled);await until(()=>editReads()===reads+1);
  const recoveredReads=editReads();await pause(110);assert.equal(editReads(),recoveredReads);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Keep this editing instruction');assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai.source.id,source.id);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/transfer')),false);
});

test('Image keeps active job cancellation on its original engine when the global generation target changes',async t=>{
  let rows=[{id:'env',defaultForNewWork:true},{id:'next',defaultForNewWork:false}],job={promptId:'active-owner',status:'running',createdAt:new Date().toISOString(),files:[]};
  const f=await fixture(t,{pollMs:40,saved:{environmentId:'env',jobIds:[job.promptId],selectedId:job.promptId,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Next authoring'}},fetchOverride:async url=>{
    if(url.endsWith('/environments'))return Response.json({items:rows});
    if(url.endsWith('/image/jobs'))return Response.json({items:url.includes('/environments/env/')?[job]:[]});
    if(url.endsWith('/image/jobs/active-owner'))return Response.json({job});
    if(url.endsWith('/cancel')){assert.equal(url,'/api/comfy/environments/env/cancel');job={...job,status:'canceled'};return Response.json({requested:true});}
    return null;
  }});
  rows=rows.map(row=>({...row,defaultForNewWork:row.id==='next'}));await pause(100);assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId,'env');f.click('stop');await until(()=>f.calls.some(call=>call.url.endsWith('/cancel')));
  await until(()=>JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId==='next');assert.equal(f.calls.some(call=>call.url==='/api/comfy/environments/next/cancel'),false);assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Next authoring');
});

test('a failed Image job-owner request keeps the cached running job and its work lock until reconciliation',async t=>{
  let fail=false,rows=[{id:'env',defaultForNewWork:true},{id:'next',defaultForNewWork:false}];const job={promptId:'running-owner',status:'running',createdAt:new Date().toISOString(),files:[]};
  const f=await fixture(t,{pollMs:40,saved:{environmentId:'env',jobIds:[job.promptId],selectedId:job.promptId,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Do not lose this running owner'}},fetchOverride:async url=>{
    if(url.endsWith('/environments'))return Response.json({items:rows});
    if(url.endsWith('/image/jobs')){if(fail==='http')throw new Error('Owner temporarily unreachable');if(fail==='reported')return Response.json({items:[],error:'Owner temporarily unreachable'});return Response.json({items:[job]});}
    if(url.endsWith('/image/jobs/running-owner'))return Response.json({job});return null;
  }});
  rows=rows.map(row=>({...row,defaultForNewWork:row.id==='next'}));
  for(const mode of ['reported','http']){fail=mode;const before=f.calls.filter(call=>call.url.endsWith('/image/jobs')).length;await until(()=>f.calls.filter(call=>call.url.endsWith('/image/jobs')).length>before);await until(()=>f.root.textContent.includes('Owner temporarily unreachable'));
    assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId,'env');assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(f.root.querySelector('[data-ci-action=stop]').hidden,false);assert.equal(f.root.querySelector('[data-ci-action=stop]').dataset.value,job.promptId);assert.equal(f.calls.some(call=>call.url.includes('/environments/next/image/catalog')),false);}
});

test('legacy Image drafts use Auto VAE and manual settings survive Auto toggles, remount and generation', async t => {
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Keep this scene',includeUpscale:true,upscale:{target:'2k'}}}});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const mode=value=>{const select=f.root.querySelector('[data-ci-upscale-mode]');select.value=value;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  assert.equal(f.root.querySelector('[data-ci-upscale-mode]').value,'auto');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]'),null);
  assert.deepEqual(restoreImageDraft({upscale:{target:'2k'}}).upscale,{target:'2k',tileSize:0,tileOverlap:128});
  mode('manual');f.input('upscale.tileSize',2048);f.input('upscale.tileOverlap',256);
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]').min,'64');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]').max,'4096');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileOverlap"]').max,'1024');
  mode('auto');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]'),null);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.upscale,{target:'2k',tileSize:0,tileOverlap:256});
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  mode('manual');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]').valueAsNumber,2048);
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileOverlap"]').valueAsNumber,256);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep this scene');
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.deepEqual(settings.upscale,{target:'2k',tileSize:2048,tileOverlap:256});
  assert.equal(Object.hasOwn(settings,'upscaleManualTileSize'),false);
});

test('Image VAE readiness follows the selected mode and reusing a result restores exact manual settings', async t => {
  const upscale={available:true,reason:'',vaeModes:{auto:{available:true,reason:''},manual:{available:false,reason:'Missing manual VAE nodes'}}};
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Review modes',includeUpscale:true}},fetchOverride:async url=>url.endsWith('/catalog')?new Response(JSON.stringify({recipes:[{...recipe,processing:{upscale}}],options:{samplers:['euler'],schedulers:['normal'],loras:[]}})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const mode=value=>{const select=f.root.querySelector('[data-ci-upscale-mode]');select.value=value;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));};
  assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  mode('manual');
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  assert.match(f.root.textContent,/Missing manual VAE nodes/);
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  mode('auto');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  const settings={recipeId:recipe.id,prompt:'Reuse this output',includeUpscale:true,upscale:{target:'4k',tileSize:512,tileOverlap:64}};
  f.setJobs([{promptId:'tiled-result',status:'complete',createdAt:new Date().toISOString(),settings,graph:{nodes:[],links:[]},files:[]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=reuse]')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.click('reuse');
  assert.equal(f.root.querySelector('[data-ci-upscale-mode]').value,'manual');
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileSize"]').valueAsNumber,512);
  assert.equal(f.root.querySelector('[data-ci-field="upscale.tileOverlap"]').valueAsNumber,64);
  mode('auto');mode('manual');
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.upscale,settings.upscale);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Image groups format with quality and keeps independent upscale and polish settings through toggles and exact submission',async t=>{
  const upscale={available:true,vaeModes:{auto:{available:true},manual:{available:true}}};
  const saved={environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Keep this portrait',width:768,height:1152,generation:{seed:105337,steps:24,cfg:6.5,sampler:'euler',scheduler:'normal'},output:{format:'png',pngCompression:6,quality:91,embedWorkflow:true,subfolder:'Portraits'},includeRefiner:true,refiner:{mode:'polish',strength:.4},includeUpscale:false,upscale:{target:'2k',tileSize:512,tileOverlap:64}}};
  const f=await fixture(t,{saved,fetchOverride:async url=>url.endsWith('/catalog')?new Response(JSON.stringify({recipes:[{...recipe,processing:{upscale,refiner:{available:true}}}],options:{samplers:['euler'],schedulers:['normal'],loras:[]}})):null});
  const output=f.root.querySelector('.ci-output'),format=output.querySelector('[data-ci-field="output.format"]'),toggle=f.root.querySelector('[data-ci-field=includeUpscale]');
  assert.equal(output.querySelector('[data-ci-details=output]'),null);assert.equal(format.closest('details'),null);assert.equal(output.querySelector('[data-ci-field="output.pngCompression"]').closest('.ci-save-main'),format.closest('.ci-save-main'));assert.equal(toggle.closest('details'),null);assert.equal(toggle.getAttribute('role'),'switch');assert.equal(toggle.checked,false);assert.equal(toggle.closest('.ci-output'),null);
  assert.equal(f.root.querySelector('[data-ci-upscale-model]').textContent,'SeedVR2');assert.equal(f.root.querySelector('[data-ci-upscale-target]').textContent,'2K');
  assert.equal(f.root.querySelector('[data-ci-field=includeRefiner]').closest('.ci-refiner-section').querySelector('h2').textContent,'Image polish (optional)');assert.equal(f.root.querySelector('[data-ci-field=includeRefiner]').closest('details'),null);assert.equal(f.root.querySelector('[data-ci-field="refiner.strength"]').closest('details'),null);
  assert.equal(f.root.querySelector('.ci-model .ci-tag'),null);assert.equal(f.root.querySelector('.ci-model-status').getAttribute('role'),'status');assert.ok(f.root.querySelector('[data-ci-action=refresh]').classList.contains('composer-control-bare'));
  f.input('includeUpscale',true);
  const currentOutput=()=>f.root.querySelector('.ci-settings-controls');
  assert.equal(currentOutput().querySelector('[data-ci-field="upscale.target"]').closest('details'),null);assert.equal(currentOutput().querySelector('[data-ci-upscale-mode]').closest('details').open,false);assert.equal(currentOutput().querySelector('[data-ci-upscale-mode]').value,'manual');
  f.input('upscale.target','4k');assert.equal(currentOutput().querySelector('[data-ci-upscale-target]').textContent,'4K');
  currentOutput().querySelector('[data-ci-details=upscale]').open=true;
  const activeFormat=currentOutput().querySelector('[data-ci-field="output.format"]');activeFormat.focus();f.input('output.format','webp');
  assert.equal(currentOutput().querySelector('[data-ci-details=upscale]').open,true);assert.equal(f.dom.window.document.activeElement,currentOutput().querySelector('[data-ci-field="output.format"]'));assert.equal(currentOutput().querySelector('[data-ci-field="output.quality"]').valueAsNumber,91);assert.equal(currentOutput().querySelector('[data-ci-field="output.quality"]').closest('.ci-save-main'),currentOutput().querySelector('[data-ci-field="output.format"]').closest('.ci-save-main'));assert.equal(currentOutput().querySelector('[data-ci-field="output.quality"]').closest('details'),null);
  f.input('output.quality',88);f.input('output.embedWorkflow',false);f.input('refiner.strength',.6);f.input('includeUpscale',false);
  f.input('includeRefiner',false);assert.equal(currentOutput().querySelector('[data-ci-field="refiner.strength"]'),null);f.input('includeRefiner',true);assert.equal(currentOutput().querySelector('[data-ci-field="refiner.strength"]').valueAsNumber,.6);
  assert.equal(currentOutput().querySelector('[data-ci-upscale-target]').textContent,'4K');assert.equal(currentOutput().querySelector('[data-ci-upscale-mode]'),null);
  f.input('includeUpscale',true);assert.equal(currentOutput().querySelector('[data-ci-upscale-mode]').value,'manual');assert.equal(currentOutput().querySelector('[data-ci-field="upscale.tileSize"]').valueAsNumber,512);assert.equal(currentOutput().querySelector('[data-ci-field="upscale.tileOverlap"]').valueAsNumber,64);
  f.input('output.format','jpeg');assert.equal(currentOutput().querySelector('[data-ci-field="output.quality"]').valueAsNumber,88);f.input('output.format','png');assert.equal(currentOutput().querySelector('[data-ci-field="output.pngCompression"]').valueAsNumber,6);
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.deepEqual(settings.generation,saved.draft.generation);assert.equal(settings.width,768);assert.equal(settings.height,1152);assert.deepEqual(settings.output,{format:'png',pngCompression:6,quality:88,embedWorkflow:false,subfolder:'Portraits'});assert.deepEqual(settings.upscale,{target:'4k',tileSize:512,tileOverlap:64});assert.equal(settings.includeUpscale,true);assert.equal(settings.includeRefiner,true);assert.deepEqual(settings.refiner,{mode:'polish',strength:.6});
});
test('Create video hands off the visible saved image using its original output index without generating or replacing the Image draft',async t=>{
  const videos=[],f=await fixture(t,{openVideo:value=>videos.push(value)});
  f.input('prompt','Preserve my next Image draft');
  f.setJobs([{promptId:'image-result',status:'complete',createdAt:new Date().toISOString(),files:[
    {filename:'temporary.png',type:'temp',url:'/api/comfy/environments/env/output?index=0'},
    {filename:'first.png',type:'output',url:'/api/comfy/environments/env/output?index=1'},
    {filename:'video.mp4',type:'output',url:'/api/comfy/environments/env/output?index=2'},
    {filename:'second.png',index:9,type:'output',url:'/api/comfy/environments/env/output?index=9'},
  ]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=create-video]'));
  f.click('create-video');assert.deepEqual(videos[0],{environmentId:'env',promptId:'image-result',fileIndex:1});
  f.click('file',1);f.click('create-video');assert.deepEqual(videos[1],{environmentId:'env',promptId:'image-result',fileIndex:9});
  assert.equal(f.root.querySelectorAll('[data-ci-action=file]').length,2,'The video output must not become an Image source choice');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Preserve my next Image draft');
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')||call.url.endsWith('/sources')).length,0);
});

test('Create video is absent when the Image job has only video or temporary outputs',async t=>{
  const videos=[],f=await fixture(t,{openVideo:value=>videos.push(value)});
  f.setJobs([{promptId:'non-image',status:'complete',createdAt:new Date().toISOString(),files:[
    {filename:'video.mp4',type:'output',url:'/api/comfy/environments/env/output?index=0'},
    {filename:'temporary.png',type:'temp',url:'/api/comfy/environments/env/output?index=1'},
  ]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=reuse]'));
  assert.equal(f.root.querySelector('[data-ci-action=create-video]'),null);assert.deepEqual(videos,[]);
});

test('Image generation preview is owned, visibly temporary and replaced by final output without attaching a download action',async t=>{
  const f=await fixture(t),job={promptId:'live-job',environmentId:'env',status:'running',name:'Live image',createdAt:new Date().toISOString(),files:[],preview:{environmentId:'env',promptId:'live-job',revision:'first',url:'/api/comfy/environments/env/preview?promptId=live-job&revision=first'}};
  f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-preview]'));
  assert.match(f.root.querySelector('[data-ci-preview]').textContent,/Generation preview|생성 중 미리보기/);
  assert.equal(f.root.querySelector('[data-ci-action=enlarge]'),null);
  assert.equal(f.root.querySelector('[data-ci-action=edit-image]'),null);
  assert.equal(f.root.querySelector('a[download]'),null);
  const image=f.root.querySelector('[data-ci-preview] img');
  job.preview={...job.preview,revision:'second',url:'/api/comfy/environments/env/preview?promptId=live-job&revision=second'};
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-preview] img').getAttribute('src').endsWith('revision=second'));
  assert.equal(f.root.querySelector('[data-ci-preview] img'),image,'Polling keeps the displayed frame connected while its new source loads');
  job.status='complete';job.files=[{filename:'final.png',type:'output',url:'/api/comfy/environments/env/output?promptId=live-job&index=0'}];
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=edit-image]'));
  assert.equal(f.root.querySelector('[data-ci-preview]'),null);assert.equal(f.root.querySelector('.ci-image-open img').getAttribute('src'),job.files[0].url);
  assert.equal(f.root.querySelector('a[download]').getAttribute('href'),job.files[0].url);
});

test('preview descriptors cannot display another environment, prompt, terminal job or arbitrary URL',()=>{
  const descriptor={environmentId:'env',promptId:'job',revision:'revision',url:'/api/comfy/environments/env/preview?promptId=job&revision=revision'},job={promptId:'job',status:'running',preview:descriptor};
  assert.equal(imageJobPreview(job,'env'),descriptor);
  for(const status of ['complete','failed','canceled','queued'])assert.equal(imageJobPreview({...job,status},'env'),null);
  assert.equal(imageJobPreview(job,'other'),null);
  for(const preview of [{...descriptor,promptId:'external'},{...descriptor,url:'https://external/preview'},{...descriptor,url:'/api/comfy/environments/env/output?index=0'}])assert.equal(imageJobPreview({...job,preview},'env'),null);
  assert.equal(imageJobPreview({...job,progress:{status:'disconnected'}},'env'),null);
});

test('base preview stays visible during upscale and completion hydration until a saved output replaces it',async t=>{
  const f=await fixture(t),descriptor=(revision,kind)=>({environmentId:'env',promptId:'base-job',revision,kind,url:`/api/comfy/environments/env/preview?promptId=base-job&revision=${revision}`});
  const job={promptId:'base-job',status:'running',name:'Live image',createdAt:new Date().toISOString(),files:[],stage:{id:'sampling'},preview:descriptor('sample','sampling'),settings:{width:1024,height:1536,upscale:{target:'2k'}}};
  const refresh=async check=>{await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('refresh');await until(check);};
  f.setJobs([job]);await refresh(()=>f.root.querySelector('[data-ci-preview-kind=sampling]'));
  const stage=f.root.querySelector('.ci-stage'),image=stage.querySelector('img');stage.style.setProperty('--ci-media-ratio','0.6667');
  job.stage={id:'upscaling'};job.basePreview=descriptor('base','base');job.preview=descriptor('upscale-sample','sampling');
  await refresh(()=>f.root.querySelector('[data-ci-preview-kind=base]'));
  assert.equal(f.root.querySelector('.ci-stage'),stage);assert.equal(stage.querySelector('img'),image);
  assert.equal(image.getAttribute('src'),job.basePreview.url);assert.equal(stage.style.getPropertyValue('--ci-media-ratio'),'0.6667');
  assert.match(stage.textContent,/Base image|기본 이미지/);assert.match(stage.textContent,/Upscaling · 2K|업스케일 중 · 2K/);
  assert.equal(f.root.querySelector('a[download]'),null);assert.equal(f.root.querySelector('[data-ci-action=edit-image]'),null);
  // A later upscale sampler frame must not replace the already decoded base image.
  job.preview=descriptor('upscale-sample-two','sampling');await refresh(()=>f.calls.at(-1)?.url.endsWith('/jobs/base-job'));
  assert.equal(stage.querySelector('img').getAttribute('src'),job.basePreview.url);
  // Native execution_success can precede history hydration and include only temp files.
  job.status='complete';job.files=[{filename:'base.png',type:'temp',url:'/api/comfy/environments/env/output?index=0'}];
  await refresh(()=>stage.textContent.includes('Finishing image')||stage.textContent.includes('이미지 마무리'));
  assert.equal(stage.querySelector('img'),image);assert.equal(f.root.querySelector('a[download]'),null);
  job.files.push({filename:'final.png',type:'output',url:'/api/comfy/environments/env/output?promptId=base-job&index=1'});
  await refresh(()=>f.root.querySelector('.ci-image-open img'));
  assert.equal(f.root.querySelector('[data-ci-preview]'),null);assert.equal(f.root.querySelector('a[download]').getAttribute('href'),job.files[1].url);
});

test('base preview respects ownership, explicit type, connection and final output boundaries',()=>{
  const descriptor={environmentId:'env',promptId:'base',revision:'base-revision',kind:'base',url:'/api/comfy/environments/env/preview?promptId=base&revision=base-revision'},job={promptId:'base',status:'running',basePreview:descriptor};
  assert.equal(imageJobBasePreview(job,'env'),descriptor);assert.equal(imageJobBasePreview({...job,status:'complete'},'env'),descriptor);
  for(const status of ['failed','canceled','queued'])assert.equal(imageJobBasePreview({...job,status},'env'),null);
  assert.equal(imageJobBasePreview({...job,progress:{status:'disconnected'}},'env'),null);assert.equal(imageJobBasePreview(job,'other'),null);
  for(const basePreview of [{...descriptor,kind:'sampling'},{...descriptor,promptId:'external'},{...descriptor,url:'https://external/base.png'}])assert.equal(imageJobBasePreview({...job,basePreview},'env'),null);
  assert.equal(imageJobBasePreview({...job,files:[{filename:'final.png',type:'output',url:'/api/comfy/environments/env/output?index=0'}]},'env'),null);
});

test('active generation uses a faster refresh cadence while idle Image polling remains throttled',async t=>{
  const f=await fixture(t,{pollMs:100000,livePollMs:35});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const idle=f.calls.filter(c=>c.url.endsWith('/image/jobs')).length;await pause(120);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/image/jobs')).length,idle);
  f.input('modelName','sdxl.safetensors');f.input('prompt','A ceramic teapot');f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.jobs.length);const count=f.calls.filter(c=>c.url.endsWith('/image/jobs')).length;
  await until(()=>f.calls.filter(c=>c.url.endsWith('/image/jobs')).length>=count+2);
});

test('failed and canceled Image generations immediately remove an existing live frame',async t=>{
  const f=await fixture(t),job={promptId:'failed-live',status:'running',createdAt:new Date().toISOString(),files:[],preview:{environmentId:'env',promptId:'failed-live',revision:'first',url:'/api/comfy/environments/env/preview?promptId=failed-live&revision=first'}};
  f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-preview]'));
  job.status='failed';job.error='Generation stopped';await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-preview]'));
  assert.ok(f.root.textContent.includes('Generation stopped'));
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);job.status='running';f.click('refresh');await until(()=>f.root.querySelector('[data-ci-preview]'));
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);job.status='canceled';f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-preview]'));
});

test('generated image editor uses the actual output index and preserves the generation draft and canvas across result refreshes',async t=>{
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(url.endsWith('/image/edit/catalog'))return new Response(JSON.stringify({selection:{available:false},editing:{available:false}}));
    if(url.endsWith('/image/edit/sources'))return new Response(JSON.stringify({id:'saved-image',url:'/api/comfy/environments/env/image/edit/sources/saved-image/file',width:80,height:40,name:'Saved image.png'}));
    return null;
  }});
  f.input('prompt','Do not replace this draft');
  f.setJobs([{promptId:'result',status:'complete',createdAt:new Date().toISOString(),files:[{filename:'temporary.png',type:'temp',url:'/api/comfy/environments/env/output?index=0'},{filename:'saved.png',type:'output',url:'/api/comfy/environments/env/output?index=1'}]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=edit-image]'));f.click('edit-image');
  await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('Saved image'));
  assert.equal(f.root.querySelector('[data-ci-create]').hidden,true);assert.equal(f.root.querySelector('[data-ci-editor]').hidden,false);
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/image/edit/sources')).body,{promptId:'result',fileIndex:1});
  const canvas=f.root.querySelector('[data-ie-canvas]');f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  f.root.querySelector('[data-ie-action=back]').click();assert.equal(f.root.querySelector('[data-ci-create]').hidden,false);assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Do not replace this draft');
  f.click('resume-edit');assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,1);
});

test('Gallery handoff opens one immutable source without changing the creation draft',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>{
    if(url==='/api/image-postprocessing/sources')return Response.json({source:{id:'gallery-copy',url:'/api/image-postprocessing/sources/gallery-copy/file',width:80,height:40,name:'Gallery source.png'}});
    if(url.endsWith('/image/edit/catalog'))return new Response(JSON.stringify({selection:{available:false},editing:{available:false}}));
    if(url.endsWith('/image/edit/sources'))return new Response(JSON.stringify({id:'gallery-copy',url:'/api/comfy/environments/env/image/edit/sources/gallery-copy/file',width:80,height:40,name:'Gallery source.png'}));
    return null;
  }});
  f.input('prompt','Keep creation text');assert.equal(f.client.openImage({assetId:'image_asset'}),true);
  await until(()=>f.root.querySelector('[data-ipp-source]').textContent.includes('Gallery source'));
  assert.deepEqual(f.moves.at(-1),['composer','image']);assert.deepEqual(f.calls.find(c=>c.url==='/api/image-postprocessing/sources').body,{assetId:'image_asset'});
  assert.equal(f.calls.filter(c=>c.url==='/api/image-postprocessing/sources').length,1);assert.equal(f.calls.some(c=>c.url.endsWith('/image/edit/sources')),false);
  f.root.querySelector('[data-ipp-action=back]').click();assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep creation text');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
});

const entryJson=(value,status=200)=>new Response(JSON.stringify(value),{status});
function entryApi(url,options={}){
  const body=options.body?JSON.parse(options.body):{};
  if(url.endsWith('/image/edit/catalog'))return entryJson({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}});
  if(url.endsWith('/image/edit/sources')){const id=body.assetId||body.sourceId||'local-file';return entryJson({id,url:`/api/comfy/environments/env/image/edit/sources/${id}/file`,width:80,height:40,name:body.name||id+'.png'});}
  if(url.endsWith('/prompt-assist/status'))return entryJson({available:true,manualAvailable:true});
  if(url.endsWith('/prompt-assist/prepare'))return entryJson({preparedId:'fixture-prepared',preparedAt:new Date().toISOString(),engine:body.engine,operation:body.operation,original:{replacementPrompt:body.replacementPrompt||'',scenePrompt:body.scenePrompt||''},prepared:{replacementPrompt:body.operation==='remove'?'':body.replacementPrompt||'',scenePrompt:body.scenePrompt||''},method:'default'});
  return null;
}
const mode=(f,value)=>f.root.querySelector(`[data-ci-mode=${value}]`).click();

test('fixed Create and Edit tabs expose source choices without generation or import and support keyboard navigation',async t=>{
  const f=await fixture(t);f.input('prompt','Keep my draft');mode(f,'edit');
  assert.equal(f.root.querySelector('[data-ci-create]').hidden,true);
  assert.equal(f.root.querySelector('[data-ci-edit-landing]').hidden,false);
  assert.equal(f.root.querySelector('[data-ies-action=file]').disabled,false);
  assert.equal(f.root.querySelector('[data-ies-action=assets]').disabled,false);
  assert.equal(f.calls.some(c=>c.url.endsWith('/sources')||c.url.endsWith('/generate')),false);
  const tab=f.root.querySelector('[data-ci-mode=edit]');tab.focus();tab.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true}));
  assert.equal(f.root.querySelector('[data-ci-mode=create]').getAttribute('aria-selected'),'true');
  assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-ci-mode=create]'));
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep my draft');
});

test('asset chooser opens basic editing before an explicit AI handoff and tab switches preserve selection and instructions',async t=>{
  const f=await fixture(t,{fetchOverride:async(url,options)=>url.startsWith('/api/gallery/images?')?entryJson({total:1,items:[{id:'asset1',file:'teapot.png',mediaType:'image',availability:'available',format:'png',width:80,height:40}]}):entryApi(url,options)});
  f.input('prompt','Creation draft');mode(f,'edit');f.root.querySelector('[data-ies-action=assets]').click();await until(()=>f.root.querySelector('[data-ies-choose]'));f.root.querySelector('[data-ies-choose]').click();
  await until(()=>f.root.querySelector('[data-ipp-source]').textContent.includes('asset1')&&!f.root.querySelector('[data-image-edit-kind=ai]').disabled);
  assert.deepEqual(f.calls.find(c=>c.url==='/api/image-postprocessing/sources').body,{assetId:'asset1'});
  f.root.querySelector('[data-image-edit-kind=ai]').click();await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('asset1'));
  assert.equal(f.root.querySelector('.ies-dialog'),null);
  const canvas=f.root.querySelector('[data-ie-canvas]');
  for(const type of ['pointerdown','pointerup']){const event=new f.dom.window.MouseEvent(type,{clientX:90,clientY:60,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});canvas.dispatchEvent(event);}
  const text=f.root.querySelector('[data-ie-field=replacementPrompt]');text.value='A blue teapot';text.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  mode(f,'create');assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Creation draft');mode(f,'edit');
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A blue teapot');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/image/edit/sources')).body,{imageDataUrl:'data:image/png;base64,Zml4dHVyZS1waXhlbHM=',name:'asset1.png'});
  assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,1);assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
});

test('local file import completes in the background if Create is selected and never generates automatically',async t=>{
  let reader;
  const f=await fixture(t,{fetchOverride:entryApi});mode(f,'edit');
  f.dom.window.FileReader=class{readAsDataURL(){reader=this;}abort(){this.onabort?.();}};
  const input=f.root.querySelector('[data-ies-file]');Object.defineProperty(input,'files',{value:[new f.dom.window.File(['image bytes'],'outside.png',{type:'image/png'})],configurable:true});input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.ok(reader);mode(f,'create');reader.result='data:image/png;base64,'+Buffer.from('image bytes').toString('base64');reader.onload();
  await until(()=>f.calls.some(c=>c.url==='/api/image-postprocessing/sources'));await until(()=>f.root.querySelector('[data-ipp-source]').textContent.includes('outside.png'));
  assert.equal(f.root.querySelector('[data-ci-mode=create]').getAttribute('aria-selected'),'true');
  assert.deepEqual(f.calls.find(c=>c.url==='/api/image-postprocessing/sources').body,{dataUrl:reader.result,name:'outside.png'});
  mode(f,'edit');assert.equal(f.root.querySelector('[data-ci-editor]').hidden,false);assert.equal(f.calls.some(c=>c.url.endsWith('/generate')),false);
});

test('a new asset entry invalidates a slower file read so its late result cannot replace the new source',async t=>{
  let reader;
  const f=await fixture(t,{fetchOverride:entryApi});mode(f,'edit');
  f.dom.window.FileReader=class{readAsDataURL(){reader=this;}abort(){}};
  const input=f.root.querySelector('[data-ies-file]');Object.defineProperty(input,'files',{value:[new f.dom.window.File(['slow'],'slow.png',{type:'image/png'})],configurable:true});input.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  assert.ok(reader);mode(f,'create');f.client.openImage({assetId:'newer'});await until(()=>f.root.querySelector('[data-ipp-source]').textContent.includes('newer'));
  reader.result='data:image/png;base64,'+Buffer.from('slow').toString('base64');reader.onload();await pause(10);
  assert.equal(f.root.querySelector('[data-ipp-source]').textContent.includes('newer'),true);
  assert.deepEqual(f.calls.filter(c=>c.url==='/api/image-postprocessing/sources').map(c=>c.body),[{assetId:'newer'}]);
});

test('source replacement stays locked while an edit job is pending or running across tab switches',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(url.endsWith('/image/edit/resources'))return entryJson({canGenerate:true,status:'ready',issues:[]});
    if(url.endsWith('/image/edit/generate'))return new Promise(resolve=>release=resolve);
    if(url.endsWith('/image/edit/jobs/edit1'))return entryJson({promptId:'edit1',status:'running'});
    return entryApi(url,options);
  }});
  f.client.openImage({sourceId:'active'});await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('active'));
  f.root.querySelector('[data-ie-action=operation][data-value=remove]').click();
  const canvas=f.root.querySelector('[data-ie-canvas]');
  for(const type of ['pointerdown','pointerup']){const event=new f.dom.window.MouseEvent(type,{clientX:90,clientY:60,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});canvas.dispatchEvent(event);}
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false,f.root.querySelector('[data-ie-blocker]').textContent);
  f.root.querySelector('[data-ie-action=generate]').click();await until(()=>release);
  assert.equal(f.root.querySelector('[data-ci-action=change-image]').disabled,true);assert.equal(f.client.openImage({assetId:'blocked'}),false);
  mode(f,'create');mode(f,'edit');assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  release(entryJson({promptId:'edit1'},202));await until(()=>f.root.querySelector('[data-ie-action=cancel]'));
  assert.equal(f.root.querySelector('[data-ci-action=change-image]').disabled,true);assert.equal(f.client.openImage({assetId:'still-blocked'}),false);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,1);assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/generate')).length,1);
});

test('changing a dirty edit requires confirmation and cancel keeps its canvas and instructions',async t=>{
  const f=await fixture(t,{fetchOverride:entryApi});f.client.openImage({sourceId:'first'});await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('first'));
  const canvas=f.root.querySelector('[data-ie-canvas]'),field=f.root.querySelector('[data-ie-field=replacementPrompt]');field.value='Keep this request';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.client.openImage({sourceId:'second',name:'Second image'});await until(()=>f.root.querySelector('[data-ci-source-confirm]').open);f.click('cancel-source');await pause(5);
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Keep this request');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,1);assert.equal(f.root.querySelector('[data-ci-editor]').hidden,false);
  f.client.openImage({sourceId:'second',name:'Second image'});await until(()=>f.root.querySelector('[data-ci-source-confirm]').open);f.click('confirm-source');await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('second'));
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'');assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,2);
});

test('an interrupted source import resumes after remount and ignores its stale response',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async(url,options)=>url.endsWith('/image/edit/sources')&&!release?new Promise(resolve=>release=resolve):entryApi(url,options)});
  f.client.openImage({sourceId:'pending'});await until(()=>release);const first=f.calls.find(c=>c.url.endsWith('/image/edit/sources'));
  f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('pending'));
  assert.equal(first.signal.aborted,true);assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,2);
  release(entryJson({id:'stale',url:'/api/comfy/environments/env/image/edit/sources/stale/file',width:80,height:40,name:'STALE.png'}));await pause(10);
  assert.equal(f.root.querySelector('[data-ie-source-name]').textContent.includes('STALE'),false);assert.equal(f.root.querySelector('[data-ci-action=change-image]').disabled,false);
});

test('an asset handoff uses basic editing without a registered environment and keeps AI generation unavailable',async t=>{
  const f=await fixture(t,{fetchOverride:entryApi});f.setEnvironments([]);f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId===''&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.client.openImage({assetId:'waiting'}),true);mode(f,'edit');await until(()=>f.root.querySelector('[data-ipp-source]').textContent.includes('waiting')&&!f.root.querySelector('[data-ci-action=change-image]').disabled);
  assert.equal(f.calls.some(c=>c.url.endsWith('/image/edit/sources')),false);assert.equal(f.root.querySelector('[data-ci-action=change-image]').disabled,false);
  f.root.querySelector('[data-image-edit-kind=ai]').click();await until(()=>!f.root.querySelector('[data-image-edit-kind-error]').hidden);assert.equal(f.root.querySelector('[data-image-basic]').hidden,false);
  f.setEnvironments([{id:'env',name:'Test Comfy',root:'C:/ComfyUI'}]);f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.root.querySelector('[data-image-edit-kind=ai]').click();await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('waiting'));
  assert.deepEqual(f.calls.find(c=>c.url==='/api/image-postprocessing/sources').body,{assetId:'waiting'});assert.equal(f.calls.some(c=>c.url.includes('/environments//')),false);
});

test('progress polling preserves the visible output, action buttons and pointer target',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>{
    if(url.endsWith('/image/edit/catalog'))return new Response(JSON.stringify({selection:{available:false},editing:{available:false}}));
    if(url.endsWith('/image/edit/sources'))return new Response(JSON.stringify({id:'image',url:'/api/comfy/environments/env/image/edit/sources/image/file',width:80,height:40,name:'Image.png'}));
    return null;
  }});
  const now=new Date().toISOString(),finished={promptId:'finished',status:'complete',createdAt:now,finishedAt:now,files:[{filename:'saved.png',type:'output',url:'/api/comfy/environments/env/output?index=0'}]},running={promptId:'active',status:'running',createdAt:now,progress:{node:{value:1,max:8}}};
  f.setJobs([finished,running]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=edit-image]'));
  const action=f.root.querySelector('[data-ci-action=edit-image]'),image=f.root.querySelector('.ci-stage img'),actions=action.parentElement;
  action.dispatchEvent(new f.dom.window.MouseEvent('pointerdown',{bubbles:true}));
  f.setJobs([finished,{...running,progress:{node:{value:6,max:8}}}]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-execution] progress')?.value===6);
  assert.equal(f.root.querySelector('[data-ci-action=edit-image]'),action);assert.equal(action.parentElement,actions);assert.equal(f.root.querySelector('.ci-stage img'),image);assert.equal(action.isConnected,true);
  action.click();await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('Image.png'));assert.equal(f.root.querySelector('[data-ci-editor]').hidden,false);
});

test('classic Image preserves drafts, submits exact settings, cancels only its job and reuses immutable results',async t=>{
  const f=await fixture(t);f.root.querySelector('button[type=submit]').click();assert.ok(!f.calls.some(c=>c.url.endsWith('/generate')),'empty prompt must still block the header action');f.input('modelName','sdxl.safetensors');f.input('prompt','A glass bird.');f.input('negativePrompt','letters');f.input('random',false);f.input('generation.seed',42);f.input('width',768);
  f.root.querySelector('button[type=submit]').click();
  await until(()=>f.jobs.length===1&&f.root.textContent.includes('Queued'));
  const submitted=f.calls.find(c=>c.url.endsWith('/generate')).body.settings;
  assert.equal(submitted.prompt,'A glass bird.');assert.equal(submitted.generation.seed,42);assert.equal(submitted.width,768);
  f.input('prompt','Next draft');f.click('stop');await until(()=>f.calls.some(c=>c.url.endsWith('/cancel')));assert.deepEqual(f.calls.find(c=>c.url.endsWith('/cancel')).body,{promptId:'job1'});
  await until(()=>f.root.textContent.includes('Canceled'));f.click('reuse');assert.equal(f.root.querySelector('[data-ci-field="prompt"]').value,'A glass bird.');assert.equal(f.root.querySelector('[data-ci-field="random"]').checked,false);
  f.click('workflow');assert.equal(f.workflows[0].environmentId,'env');assert.equal(f.workflows[0].format,'comfy-ui');
  f.input('prompt','Keep this draft');f.client.unmount();f.client.mount(f.root);await until(()=>f.root.querySelector('[data-ci-field="prompt"]').value==='Keep this draft');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,'Keep this draft');
});
test('offline Image keeps authoring available and offers one dock Launcher without starting or generating',async t=>{
  const f=await fixture(t,{offline:true}),pane=f.root.querySelector('[data-ci-create]'),dock=pane.querySelector('[data-ci-execution]');
  assert.equal(f.root.querySelector('.ci-toolbar'),null);assert.equal(f.root.querySelector('[data-ci-environment]'),null);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.equal(pane.querySelectorAll('[data-ci-action=launcher]').length,1);assert.ok(dock.querySelector('[data-ci-action=launcher]'));
  f.input('prompt','Keep authoring while offline');assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,'Keep authoring while offline');
  f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);assert.equal(f.calls.some(c=>c.url.endsWith('/runtime/start')||c.url.endsWith('/generate')),false);
});
test('offline availability retries keep one settled status visible until ComfyUI actually reconnects',async t=>{
  let ready=false,hold=false,release;
  const failure=()=>Response.json({error:{message:'ComfyUI is not running.'}},{status:409});
  const f=await fixture(t,{offline:true,pollMs:40,fetchOverride:async url=>{
    if(!url.endsWith('/image/catalog'))return null;
    if(hold)return new Promise(resolve=>{release=resolve;});
    return ready?Response.json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:[]}}):failure();
  }});
  const dock=f.root.querySelector('[data-ci-execution]'),copy=dock.querySelector('.composer-execution-copy'),launcher=dock.querySelector('[data-ci-action=launcher]');
  assert.equal(dock.dataset.state,'disconnected');assert.equal(dock.dataset.active,'false');
  assert.equal(copy.querySelector('[data-composer-detail]').textContent,'ComfyUI is not running.');
  assert.ok(copy.querySelector('[data-ci-form-error]'));assert.equal(dock.querySelector('.composer-execution-actions [data-ci-form-error]'),null);
  assert.equal(dock.querySelector('[data-ci-form-error]').textContent,'');
  const changes=[];const observer=new f.dom.window.MutationObserver(records=>changes.push(...records));
  for(const selector of ['[data-composer-title]','[data-composer-detail]','[data-ci-form-error]'])observer.observe(copy.querySelector(selector),{childList:true,characterData:true,subtree:true});
  t.after(()=>observer.disconnect());
  f.input('prompt','Keep writing while availability is checked');
  let field=f.root.querySelector('[data-ci-field=prompt]');field.focus();field.setSelectionRange(5,12);
  hold=true;await until(()=>release);
  assert.equal(dock.dataset.state,'disconnected');assert.equal(dock.querySelector('[data-composer-detail]').textContent,'ComfyUI is not running.');
  assert.equal(dock.querySelector('[data-ci-action=launcher]'),launcher);assert.equal(f.root.querySelector('button[type=submit]').disabled,true);
  const attempts=f.calls.filter(call=>call.url.endsWith('/image/catalog')).length;
  hold=false;release(failure());await until(()=>f.calls.filter(call=>call.url.endsWith('/image/catalog')).length>=attempts+2);await pause(10);
  assert.equal(changes.length,0,'Repeated stopped-engine checks must not clear and reinsert visible status text.');
  assert.equal(f.root.querySelector('[data-ci-execution]'),dock);assert.equal(dock.querySelector('[data-ci-action=launcher]'),launcher);
  observer.disconnect();ready=true;await until(()=>!f.root.querySelector('button[type=submit]').disabled);
  assert.equal(dock.dataset.state,'ready');assert.equal(dock.querySelector('[data-ci-action=launcher]'),null);
  field=f.root.querySelector('[data-ci-field=prompt]');assert.equal(field.value,'Keep writing while availability is checked');
  assert.equal(document.activeElement,field);assert.equal(field.selectionStart,5);assert.equal(field.selectionEnd,12);
  assert.equal(f.calls.some(call=>call.url.endsWith('/runtime/start')||call.url.endsWith('/generate')),false);
});
test('a background environment-list outage stays visible with the status and clears after the next successful check',async t=>{
  let outage=false;
  const f=await fixture(t,{pollMs:40,fetchOverride:async url=>outage&&url.endsWith('/environments')?Response.json({error:{message:'The local engine registry could not be reached.'}},{status:503}):null});
  const dock=f.root.querySelector('[data-ci-execution]');outage=true;
  await until(()=>dock.querySelector('[data-ci-form-error]').textContent.includes('registry could not be reached'));
  assert.equal(dock.dataset.state,'failed');assert.ok(dock.querySelector('.composer-execution-copy [data-ci-form-error]'));
  outage=false;await until(()=>dock.dataset.state==='ready');
  assert.equal(dock.querySelector('[data-ci-form-error]').textContent,'');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
test('unavailable catalog feedback remains visible beside a retained active generation and its cancel action',async t=>{
  const job={promptId:'retained-running',status:'running',name:'Retained generation',createdAt:new Date().toISOString(),files:[]};
  const f=await fixture(t,{offline:true,saved:{environmentId:'env',jobIds:[job.promptId],selectedId:job.promptId,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Next image'}},fetchOverride:async url=>{
    if(url.endsWith('/image/jobs'))return Response.json({items:[job]});
    if(url.endsWith('/image/jobs/'+job.promptId))return Response.json({job});
    return null;
  }});
  const dock=f.root.querySelector('[data-ci-execution]');
  assert.equal(dock.dataset.state,'running');assert.equal(dock.querySelector('.composer-execution-copy [data-ci-form-error]').textContent,'ComfyUI is not running.');
  assert.equal(dock.querySelector('[data-ci-action=stop]').hidden,false);assert.equal(dock.querySelector('[data-ci-action=stop]').dataset.value,job.promptId);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/cancel')),false);
});
test('Prompt handoff stores positive and negative without running and safely restores known fields',async t=>{
  const f=await fixture(t);f.client.openPrompt({text:'A new reference',negativePrompt:'blur'});const stored=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;assert.equal(stored.prompt,'A new reference');assert.equal(stored.negativePrompt,'blur');assert.deepEqual(f.moves.at(-1),['composer','image']);assert.ok(!f.calls.some(c=>c.url.endsWith('/generate')));
  const parsed=restoreImageDraft({extra:'discard',generation:{seed:0,unknown:99},output:{embedWorkflow:false},loras:[null,{name:'a',strengthModel:0}]});assert.equal(parsed.extra,undefined);assert.equal(parsed.generation.unknown,undefined);assert.equal(parsed.output.embedWorkflow,false);assert.equal(parsed.loras[0].strengthModel,0);
});
test('failed background job refresh is visible without submitting a generation',async t=>{
  let fail=false;
  const f=await fixture(t,{fetchOverride:async url=>fail&&url.endsWith('/jobs')?new Response(JSON.stringify({items:[],error:'ComfyUI connection lost'})):null});fail=true;f.click('refresh');await until(()=>f.root.textContent.includes('ComfyUI connection lost'));
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
});
test('execution progress uses the running job before a newer queued job',async t=>{
  const f=await fixture(t),now=new Date().toISOString(),waiting={promptId:'waiting',status:'queued',createdAt:now},working={promptId:'working',status:'running',createdAt:now,progress:{node:{value:3,max:8}}};
  f.setJobs([waiting,working]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===3);assert.equal(f.root.querySelector('[data-ci-action=stop]').dataset.value,'working');
  const dock=f.root.querySelector('[data-ci-execution]'),gauge=dock.querySelector('progress'),marker=dock.querySelector('[data-composer-marker]'),stop=dock.querySelector('[data-ci-action=stop]');
  assert.equal(f.root.querySelector('[data-ci-results] progress'),null,'Execution no longer consumes the result column.');
  stop.focus();working.progress.node.value=6;await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('refresh');await until(()=>gauge.value===6);
  assert.equal(dock.querySelector('progress'),gauge);assert.equal(dock.querySelector('[data-composer-marker]'),marker);assert.equal(dock.querySelector('[data-ci-action=stop]'),stop);assert.equal(f.dom.window.document.activeElement,stop);
});
test('observed image phases distinguish generation, upscale and saving without replacing the cancel control',async t=>{
  const f=await fixture(t,{saved:{draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',includeUpscale:true,upscale:{target:'2k'}}}});
  const job={promptId:'phase-job',status:'running',name:'SDXL',createdAt:new Date().toISOString(),settings:{includeUpscale:true,upscale:{target:'4k'}},stage:{id:'sampling'},progress:{node:{id:'5',value:8,max:8}},files:[]};
  const update=async(stage,node)=>{await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);const requests=f.calls.filter(call=>call.url.endsWith('/jobs')).length;job.stage={id:stage};job.progress={node};f.setJobs([job]);f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/jobs')).length>requests&&f.root.querySelector('[data-ci-execution] [data-composer-title]').textContent===(stage==='sampling'?'Generating image…':stage==='upscaling'?'Upscaling · 4K':'Saving image…')&&(Number.isFinite(node.value)?f.root.querySelector('[data-ci-execution] progress').value===node.value:!f.root.querySelector('[data-ci-execution] progress').hasAttribute('value')));};
  await update('sampling',{id:'5',value:8,max:8});
  const dock=f.root.querySelector('[data-ci-execution]'),gauge=dock.querySelector('progress'),stop=f.root.querySelector('[data-ci-action=stop]');stop.focus();
  assert.equal(dock.querySelector('[data-composer-detail]').textContent,'8 / 8 · SDXL');
  await update('upscaling',{id:'7'});
  assert.equal(dock.querySelector('[data-composer-detail]').textContent,'Base image ready');
  assert.equal(gauge.hasAttribute('value'),false,'Starting upscale does not retain the sampler’s completed percentage');
  assert.match(f.root.querySelector('.ci-result-header').textContent,/Upscaling · 4K/);
  await update('upscaling',{id:'7',value:2,max:20});
  assert.equal(dock.querySelector('[data-composer-detail]').textContent,'2 / 20 · Base image ready');
  assert.equal(gauge.value,2);assert.equal(gauge.max,20);assert.equal(gauge.getAttribute('aria-label'),'Upscaling · 4K');
  assert.equal(dock.querySelector('progress'),gauge);assert.equal(f.root.querySelector('[data-ci-action=stop]'),stop);assert.equal(f.dom.window.document.activeElement,stop);
  await update('saving',{id:'8'});
  assert.equal(gauge.hasAttribute('value'),false);
  assert.equal(dock.textContent.includes('Base image ready'),false);
});
test('phase labels use the job snapshot, remain localized and do not imply upscale from enabled options',async t=>{
  const f=await fixture(t,{saved:{draft:{includeUpscale:true,upscale:{target:'4k'}}}}),job={promptId:'unknown-stage',status:'running',name:'Plain job',createdAt:new Date().toISOString(),files:[]};
  const update=async(expected)=>{await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);const requests=f.calls.filter(call=>call.url.endsWith('/jobs')).length;f.setJobs([job]);f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/jobs')).length>requests&&f.root.querySelector('.ci-result-header')?.textContent.includes(expected));};
  await update('Generating');let dock=f.root.querySelector('[data-ci-execution]');assert.equal(dock.querySelector('[data-composer-title]').textContent,'Generating');assert.equal(dock.textContent.includes('Base image ready'),false);
  job.stage={id:'upscaling'};await update('Upscaling image…');assert.equal(dock.querySelector('[data-composer-title]').textContent,'Upscaling image…','Missing job target must not adopt current draft’s 4K option');
  t.after(()=>setLocale('en'));setLocale('ko');await update('이미지 업스케일 중…');
  assert.equal(dock.querySelector('[data-composer-title]').textContent,'이미지 업스케일 중…');assert.equal(dock.querySelector('[data-composer-detail]').textContent,'기본 이미지 생성 완료');
  job.progress={status:'disconnected',node:{id:'7'}};await update('생성 중');assert.equal(dock.querySelector('[data-composer-title]').textContent,'생성 중');assert.equal(dock.textContent.includes('기본 이미지 생성 완료'),false,'A stale phase after lost observation must not claim current upscale');
  job.status='canceled';delete job.progress;await update('중단됨');assert.equal(dock.textContent.includes('기본 이미지 생성 완료'),false);assert.match(f.root.querySelector('.ci-result-header').textContent,/중단됨/);
});
test('a removed environment preserves Image authoring and result provenance while the next generation uses the selected target',async t=>{
  const f=await fixture(t);f.input('prompt','Keep my next image draft');
  f.setJobs([{promptId:'old-result',environmentId:'env',status:'complete',name:'Old environment result',createdAt:new Date().toISOString(),graph:{nodes:[{id:1,type:'Sampler'}],links:[]},files:[{filename:'old.png',type:'output',url:'/api/comfy/environments/env/output?promptId=old-result&index=0'}]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=workflow]'));
  const result=f.root.querySelector('.ci-stage img');
  f.setEnvironments([{id:'replacement',name:'Replacement Comfy',root:'C:/Replacement',defaultForNewWork:true}]);f.setJobs([]);
  f.click('refresh');await until(()=>JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId==='replacement'&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.ci-stage img'),result);
  assert.ok(f.root.querySelector('[data-ci-action=workflow]'));
  assert.equal(f.root.querySelector('button[type=submit]').disabled,false);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep my next image draft');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).jobEnvironments['old-result'],'env');
  f.click('workflow');assert.equal(f.workflows[0].environmentId,'env');
  assert.equal(f.calls.some(call=>call.url.includes('/environments/replacement/image/catalog')),true);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('environment handling stays internal and searchable LoRA selection updates the draft without generating',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  f.dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  assert.equal(f.root.querySelector('[data-ci-environment]'),null);
  assert.equal(f.root.querySelector('.ci-environment'),null);assert.equal(f.root.querySelector('[data-ci-context]'),null);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId,'env');
  assert.ok(f.root.querySelector('.ci-model [data-ci-action=refresh]'));assert.equal(f.root.querySelector('[data-ci-action=launcher]'),null);
  f.click('add-lora');f.root.querySelector('[data-clp-tab=files]').click();
  f.root.querySelector('[data-clp-action=add-file]').click();
  await until(()=>f.root.querySelector('[data-ci-field="loras.0.weight"]'));
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras[0].name,'paper.safetensors');
  assert.equal(f.root.querySelector('[data-clp-action=add-file]').disabled,true);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});
test('a delayed job response cannot restore old results after the Image workspace remounts',async t=>{
  let hold=false,release,oldSignal;
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(hold&&url.endsWith('/jobs')){oldSignal=options.signal;return new Promise(resolve=>{release=resolve;});}
    return null;
  }});
  hold=true;f.click('refresh');await until(()=>release);
  f.client.unmount();hold=false;f.client.mount(f.root);
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(oldSignal.aborted,true);
  release(new Response(JSON.stringify({items:[{promptId:'stale-result',status:'running',createdAt:new Date().toISOString()}]})));
  await pause(30);
  assert.equal(f.root.querySelector('[data-value="stale-result"]'),null);
  assert.equal(f.root.querySelector('[data-ci-execution] [data-composer-progress]').hidden,true);assert.equal(f.root.querySelector('[data-ci-execution] progress').hasAttribute('value'),false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/jobs/stale-result')),false);
});
test('unavailable browser storage reports an unsaved draft and keeps edits in memory',async t=>{
  const f=await fixture(t,{storageAvailable:false});
  assert.match(f.root.querySelector('.ci-submit small').textContent,/could not save the draft/);
  f.input('prompt','Keep this page open');f.client.unmount();f.client.mount(f.root);
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep this page open');
  assert.match(f.root.querySelector('.ci-submit small').textContent,/could not save the draft/);
  assert.equal(f.store.size,0);
});

test('mid-session storage quota failure and recovery update only save status without losing focus or selection',async t=>{
  const f=await fixture(t);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.input('prompt','Previously saved draft');
  const textarea=f.root.querySelector('[data-ci-field=prompt]'),status=f.root.querySelector('.ci-submit small'),savedMessage=status.textContent;
  const set=f.store.set.bind(f.store);
  f.store.set=()=>{throw new f.dom.window.DOMException('Storage quota exceeded','QuotaExceededError');};
  textarea.value='New draft kept in memory';textarea.focus();textarea.setSelectionRange(4,9);
  textarea.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),textarea);
  assert.equal(f.dom.window.document.activeElement,textarea);assert.equal(textarea.selectionStart,4);assert.equal(textarea.selectionEnd,9);
  assert.match(status.textContent,/could not save the draft/);assert.equal(status.getAttribute('role'),'status');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,'Previously saved draft');
  f.store.set=set;
  textarea.value='Recovered draft';textarea.setSelectionRange(3,7);
  textarea.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),textarea);assert.equal(f.dom.window.document.activeElement,textarea);
  assert.equal(textarea.selectionStart,3);assert.equal(textarea.selectionEnd,7);assert.equal(status.textContent,savedMessage);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,'Recovered draft');
});

test('restored LoRA cards hydrate exact verified asset details without changing draft fields or the active selection',async t=>{
  let release,verifiedRequest;
  const name='styles\\paper.safetensors';
  const assets=['wrong-revision','wrong-environment','wrong-name','exact'].map(id=>({id,file:'paper.safetensors',fileRevision:'revision-'+id,availability:'available',displayName:id==='exact'?'Handmade paper & ink':'Wrong '+id,hasPreview:true,previewRevision:'preview-'+id,metadataSummary:{version:'v2',baseModel:'SDXL'}}));
  const mapping=asset=>({verified:true,environmentId:'env',modelId:asset.id,fileRevision:asset.fileRevision,lora:{name:'styles/paper.safetensors'}});
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Preserve this reference',negativePrompt:'letters',generation:{seed:42},loras:[{name,strengthModel:.65,strengthClip:.35}]}},fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/models?')){
      assert.equal(options.method,'GET');const params=new URL(url,'http://localhost').searchParams;
      assert.equal(params.get('q'),'paper.safetensors');assert.equal(params.get('group'),'loras');assert.equal(params.get('scope'),'models');assert.equal(params.get('status'),'available');
      return new Response(JSON.stringify({items:assets,total:assets.length}));
    }
    if(url.endsWith('/lora-transfer')){
      assert.equal(url,'/api/comfy/environments/env/lora-transfer');assert.equal(options.method,'POST');
      const body=JSON.parse(options.body),asset=assets.find(item=>item.id===body.modelId);
      assert.deepEqual(body,{modelId:asset.id,fileRevision:asset.fileRevision});
      if(asset.id==='exact'){verifiedRequest=options;return new Promise(resolve=>{release=resolve;});}
      const result=mapping(asset);
      if(asset.id==='wrong-revision')result.fileRevision='previous-file-revision';
      if(asset.id==='wrong-environment')result.environmentId='other-environment';
      if(asset.id==='wrong-name')result.lora.name='another-folder/paper.safetensors';
      return new Response(JSON.stringify(result));
    }
    return null;
  }});
  await until(()=>release&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.ci-lora-name strong').textContent,'paper.safetensors');
  assert.equal(f.root.querySelector('.ci-lora-thumb img'),null);
  f.input('loras.0.strengthModel',.7);f.input('loras.0.strengthClip',.25);f.input('prompt','Keep editing this reference while its asset resolves');
  const textarea=f.root.querySelector('[data-ci-field=prompt]'),modelWeight=f.root.querySelector('[data-ci-field="loras.0.strengthModel"]'),clipWeight=f.root.querySelector('[data-ci-field="loras.0.strengthClip"]');
  textarea.focus();textarea.setSelectionRange(5,12);
  const before=JSON.parse(f.store.get('awiw.composer.image.v1'));
  release(new Response(JSON.stringify(mapping(assets.at(-1)))));
  await until(()=>f.root.querySelector('.ci-lora-name strong').textContent==='Handmade paper & ink');
  assert.equal(verifiedRequest.signal.aborted,false);
  assert.equal(f.root.querySelector('.ci-lora-thumb img').getAttribute('src'),'/api/models/exact/preview?v=preview-exact');
  assert.equal(f.root.querySelector('.ci-lora-subtitle').textContent,'v2 · SDXL');
  assert.equal(f.root.querySelector('.ci-lora-name small').textContent,name);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),textarea);assert.equal(f.dom.window.document.activeElement,textarea);
  assert.equal(textarea.selectionStart,5);assert.equal(textarea.selectionEnd,12);assert.equal(textarea.value,before.draft.prompt);
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]'),modelWeight);assert.equal(modelWeight.valueAsNumber,.7);
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]'),clipWeight);assert.equal(clipWeight.valueAsNumber,.25);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')),before);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/lora-transfer')).length,4);
  assert.ok(f.calls.findIndex(call=>call.url.startsWith('/api/models?'))<f.calls.findIndex(call=>call.url.endsWith('/lora-transfer')));
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('late LoRA hydration from the previous environment cannot replace current verified details or authoring',async t=>{
  let release,oldSignal;
  const name='styles/paper.safetensors',environments=[{id:'env',name:'First Comfy',root:'C:/First'},{id:'replacement',name:'Second Comfy',root:'D:/Second'}];
  const assets=['old','new'].map(id=>({id,file:'paper.safetensors',fileRevision:'revision-'+id,availability:'available',displayName:id==='old'?'Old environment texture':'Current environment texture',hasPreview:true,previewRevision:'preview-'+id}));
  const mapping=(asset,environmentId)=>({verified:true,environmentId,modelId:asset.id,fileRevision:asset.fileRevision,lora:{name}});
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Keep the scene',loras:[{name,strengthModel:.6,strengthClip:.2}]}},fetchOverride:async(url,options)=>{
    if(url.endsWith('/environments'))return new Response(JSON.stringify({items:environments}));
    if(url.startsWith('/api/models?'))return new Response(JSON.stringify({items:assets,total:assets.length}));
    if(url.endsWith('/lora-transfer')){
      const body=JSON.parse(options.body),asset=assets.find(item=>item.id===body.modelId);
      assert.deepEqual(body,{modelId:asset.id,fileRevision:asset.fileRevision});
      if(url.includes('/environments/env/')){assert.equal(asset.id,'old');oldSignal=options.signal;return new Promise(resolve=>{release=resolve;});}
      assert.equal(url,'/api/comfy/environments/replacement/lora-transfer');
      if(asset.id==='old')return new Response(JSON.stringify({error:{message:'Not installed in this environment'}}),{status:409});
      return new Response(JSON.stringify(mapping(asset,'replacement')));
    }
    return null;
  }});
  await until(()=>release&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-environment]'),null);environments.shift();f.click('refresh');
  await until(()=>f.root.textContent.includes('Current environment texture')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(oldSignal.aborted,true);
  release(new Response(JSON.stringify(mapping(assets[0],'env'))));await pause(30);
  assert.match(f.root.textContent,/Current environment texture/);assert.doesNotMatch(f.root.textContent,/Old environment texture/);
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(saved.environmentId,'replacement');assert.equal(saved.draft.prompt,'Keep the scene');
  assert.deepEqual(saved.draft.loras,[{name,strengthModel:.6,strengthClip:.2}]);
  assert.equal(f.calls.some(call=>call.url.includes('/environments/replacement/lora-transfer')),true);
  assert.equal(f.calls.filter(call=>call.url.includes('/environments/env/lora-transfer')).length,1);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('adding a verified library LoRA immediately shows its title and thumbnail without a second metadata lookup',async t=>{
  let release;
  const asset={id:'picked-paper',file:'paper.safetensors',fileRevision:'revision-paper',availability:'available',displayName:'Handmade paper',hasPreview:true,previewRevision:'revision-preview',metadataSummary:{version:'Vivid',baseModel:'SDXL'}};
  const f=await fixture(t,{fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/models?'))return new Response(JSON.stringify({items:[asset],total:1}));
    if(url.endsWith('/lora-transfer')){assert.equal(url,'/api/comfy/environments/env/lora-transfer');return new Promise(resolve=>{release=resolve;});}
    return null;
  }});
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  f.dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  f.input('prompt','Do not append any trained words');f.click('add-lora');
  await until(()=>f.root.querySelector('[data-clp-action=add-asset]'));
  f.root.querySelector('[data-clp-action=add-asset]').click();await until(()=>release);
  assert.equal(f.root.querySelector('.ci-lora-identity'),null);
  release(new Response(JSON.stringify({verified:true,environmentId:'env',modelId:asset.id,fileRevision:asset.fileRevision,lora:{name:'styles/paper.safetensors',trainedWords:['paper trigger']}})));
  await until(()=>f.root.querySelector('.ci-lora-thumb img')&&f.root.querySelector('[data-clp-action=add-asset]')?.textContent==='Added');
  assert.equal(f.root.querySelector('.ci-lora-name strong').textContent,'Handmade paper');
  assert.equal(f.root.querySelector('.ci-lora-thumb img').getAttribute('src'),'/api/models/picked-paper/preview?v=revision-preview');
  assert.equal(f.root.querySelector('.ci-lora-subtitle').textContent,'Vivid · SDXL');
  assert.equal(f.root.querySelector('.composer-lora-picker').open,true);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Do not append any trained words');
  assert.match(f.root.querySelector('[data-ci-action=trigger]').textContent,/paper trigger/);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,[{name:'styles/paper.safetensors',strengthModel:1,strengthClip:1}]);
  assert.equal(f.calls.filter(call=>call.url.startsWith('/api/models?')).length,1);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/lora-transfer')).length,1);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('basic LoRA weight edits both model and text, accepts zero and negatives, and submits only canonical weights',async t=>{
  const name='paper.safetensors';
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Keep this subject',loras:[{name,strengthModel:1,strengthClip:1}]}},fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
  assert.equal(f.root.querySelectorAll('.ci-lora-weights input').length,1);
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]'),null);
  const stored=()=>JSON.parse(f.store.get('awiw.composer.image.v1'));
  f.input('loras.0.weight',0);assert.deepEqual(stored().draft.loras,[{name,strengthModel:0,strengthClip:0}]);
  f.input('loras.0.weight',-.65);assert.deepEqual(stored().draft.loras,[{name,strengthModel:-.65,strengthClip:-.65}]);
  const before=stored();f.input('loras.0.weight','');
  assert.deepEqual(stored().draft,before.draft);
  assert.ok(stored().draft.loras.every(row=>Number.isFinite(row.strengthModel)&&Number.isFinite(row.strengthClip)));
  f.input('loras.0.weight',-.5);
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.deepEqual(settings.loras,[{name,strengthModel:-.5,strengthClip:-.5}]);
  assert.equal(settings.prompt,'Keep this subject');assert.equal(Object.hasOwn(settings,'loraAdvanced'),false);
  assert.equal(Object.hasOwn(settings.loras[0],'weight'),false);
});

test('collapsing Advanced preserves unequal LoRA weights and allows generation from the mixed basic field',async t=>{
  const name='paper.safetensors';
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'A glass bird',loras:[{name,strengthModel:1,strengthClip:1}]}},fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.click('lora-advanced');assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelectorAll('.ci-lora-weights input').length,2);
  f.input('loras.0.strengthModel',0);f.input('loras.0.strengthClip',-.35);
  const before=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(before.loraAdvancedByName['env|paper.safetensors'],true);
  f.click('lora-advanced');
  const field=f.root.querySelector('[data-ci-field="loras.0.weight"]'),stored=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(field.valueAsNumber,0);assert.equal(field.placeholder,'');assert.equal(field.required,true);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
  assert.deepEqual(stored.draft,before.draft);assert.equal(stored.loraAdvancedByName['env|paper.safetensors'],false);
  assert.match(f.root.querySelector('.ci-lora-name .ci-lora-mixed').textContent,/0/);assert.match(f.root.querySelector('.ci-lora-name .ci-lora-mixed').textContent,/-0\.35/);assert.equal(f.root.querySelector('.ci-lora-weights .ci-lora-mixed'),null);
  assert.equal(f.root.querySelector('.ci-form').checkValidity(),true);
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.deepEqual(settings.loras,[{name,strengthModel:0,strengthClip:-.35}]);
  assert.equal(Object.hasOwn(settings.loras[0],'weight'),false);assert.equal(Object.hasOwn(settings,'loraAdvanced'),false);
});

test('explicit saved basic view restores unequal values without changing them until a finite combined weight is entered',async t=>{
  const name='paper.safetensors',loras=[{name,strengthModel:.8,strengthClip:.3}];
  const f=await fixture(t,{saved:{environmentId:'env',loraAdvanced:false,draft:{recipeId:recipe.id,prompt:'Preserve the scene',loras}},fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const assertMixed=()=>{
    assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
    const field=f.root.querySelector('[data-ci-field="loras.0.weight"]');assert.equal(field.valueAsNumber,.8);assert.equal(field.placeholder,'');assert.equal(field.required,true);
    assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,loras);
  };
  assertMixed();f.input('loras.0.weight','');assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,loras);assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]').required,true);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);assertMixed();
  f.input('loras.0.weight',.45);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,[{name,strengthModel:.45,strengthClip:.45}]);
  f.click('lora-advanced');assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,.45);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,.45);
  f.click('lora-advanced');assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]').valueAsNumber,.45);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Preserve the scene');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('legacy unequal LoRA drafts open Advanced and result reuse respects a later explicit basic-view preference',async t=>{
  const name='paper.safetensors';
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Original draft',loras:[{name,strengthModel:.8,strengthClip:.3}]}},fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,.8);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,.3);
  const resultSettings={recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'Reuse this exact result',generation:{seed:12},loras:[{name,strengthModel:0,strengthClip:-.4}]};
  f.setJobs([{promptId:'reusable-result',status:'complete',createdAt:new Date().toISOString(),settings:resultSettings,graph:{nodes:[],links:[]},files:[]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=reuse]')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.click('reuse');assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,0);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,-.4);
  f.click('lora-advanced');f.input('loras.0.weight',1);f.click('reuse');
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]').valueAsNumber,0);
  const stored=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.deepEqual(stored.draft.loras,resultSettings.loras);assert.equal(stored.draft.prompt,resultSettings.prompt);assert.equal(stored.loraAdvancedByName['env|paper.safetensors'],false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('reusing unequal LoRA result settings opens Advanced when the user has never chosen a view preference',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]'),null);
  const settings={recipeId:recipe.id,prompt:'Restore this scene',loras:[{name:'paper.safetensors',strengthModel:.7,strengthClip:.15}]};
  f.setJobs([{promptId:'unequal-result',status:'complete',createdAt:new Date().toISOString(),settings,graph:{nodes:[],links:[]},files:[]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=reuse]')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  f.click('reuse');
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,.7);
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,.15);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,settings.loras);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('restored LoRA trigger chips insert only chosen missing words and persist the exact submitted positive prompt',async t=>{
  const original='A PAPER texture collage',negative='Do not change this negative prompt',name='styles/paper.safetensors';
  const asset={id:'trigger-paper',file:'paper.safetensors',fileRevision:'trigger-revision',availability:'available',displayName:'Paper collage',metadataSummary:{version:'v3',triggerWords:['paper texture','ink, on paper','soft light']}};
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:original,negativePrompt:negative,loras:[{name,strengthModel:.65,strengthClip:.65}]}},fetchOverride:async(url,options)=>{
    if(url.startsWith('/api/models?'))return new Response(JSON.stringify({items:[asset],total:1}));
    if(url.endsWith('/lora-transfer')){
      assert.deepEqual(JSON.parse(options.body),{modelId:asset.id,fileRevision:asset.fileRevision});
      return new Response(JSON.stringify({verified:true,environmentId:'env',modelId:asset.id,fileRevision:asset.fileRevision,lora:{name,trainedWords:[]}}));
    }
    return null;
  }});
  await until(()=>f.root.querySelectorAll('[data-ci-action=trigger]').length===3);
  const chip=value=>f.root.querySelector(`[data-ci-action=trigger][data-value="${value}"]`);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,original);
  assert.equal(chip('0:0').disabled,true);assert.equal(chip('0:1').disabled,false);assert.equal(chip('0:2').disabled,false);
  f.click('trigger','0:2');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,original+', soft light');
  assert.equal(chip('0:2').disabled,true);
  f.click('triggers',0);
  const expected=original+', soft light, ink, on paper';
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,expected);
  assert.equal(f.root.querySelector('[data-ci-action=triggers]').disabled,true);
  f.click('triggers',0);f.click('trigger','0:2');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,expected);
  assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,negative);
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(saved.draft.prompt,expected);assert.deepEqual(saved.draft.loras,[{name,strengthModel:.65,strengthClip:.65}]);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.prompt,expected);assert.equal(settings.negativePrompt,negative);assert.deepEqual(settings.loras,saved.draft.loras);
});

test('prompt cleanup edits both prompts and undo restores exact originals until a manual edit invalidates it',async t=>{
  const f=await fixture(t);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  for(const [action,glyph] of [['refresh','refresh-cw'],['cleanup','remove-formatting'],['undo-cleanup','undo-2']])assert.equal(f.root.querySelector(`[data-ci-action="${action}"] img`).getAttribute('src'),`/public/icons/${glyph}.svg`);
  const positive='\ufeff  soft\u200b  light , , (portrait:1.2),,\n\n\n warm\t colors , ',negative=' bad  anatomy ,, . , blurry \n extra   fingers, ';
  f.input('prompt',positive);f.input('negativePrompt',negative);
  const promptField=f.root.querySelector('[data-ci-field=prompt]'),negativeField=f.root.querySelector('[data-ci-field=negativePrompt]');
  assert.equal(f.root.querySelector('[data-ci-action=undo-cleanup]').disabled,true);
  f.click('cleanup');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),promptField);assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]'),negativeField);
  assert.equal(promptField.value,'soft light, (portrait:1.2)\n\nwarm colors');assert.equal(negativeField.value,'bad anatomy, blurry\nextra fingers');
  assert.equal(f.root.querySelector('[data-ci-action=undo-cleanup]').disabled,false);
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.prompt,promptField.value);
  f.click('undo-cleanup');assert.equal(promptField.value,positive);assert.equal(negativeField.value,negative);
  const undone=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;
  assert.equal(undone.prompt,positive);assert.equal(undone.negativePrompt,negative);
  assert.equal(f.root.querySelector('[data-ci-action=undo-cleanup]').disabled,true);
  f.click('cleanup');f.input('negativePrompt','A deliberate manual edit');
  assert.equal(f.root.querySelector('[data-ci-action=undo-cleanup]').disabled,true);
  f.click('undo-cleanup');assert.equal(negativeField.value,'A deliberate manual edit');assert.equal(promptField.value,'soft light, (portrait:1.2)\n\nwarm colors');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('cleanup newline preferences restore and persist separately while generation receives only cleaned prompt text',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',cleanupNewlines:'comma',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors'}}});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-cleanup-newlines]').value,'comma');
  for(const [mode,positive,negative] of [['keep','red fox\nsoft light','blur\nletters'],['comma','red fox, soft light','blur, letters'],['space','red fox soft light','blur letters']]){
    f.input('prompt','  red  fox \n soft  light ');f.input('negativePrompt',' blur \n letters ');
    const select=f.root.querySelector('[data-ci-cleanup-newlines]');select.value=mode;select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
    f.click('cleanup');
    assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,positive);assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,negative);
    const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));assert.equal(saved.cleanupNewlines,mode);assert.equal(Object.hasOwn(saved.draft,'cleanupNewlines'),false);
  }
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-cleanup-newlines]').value,'space');
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(settings.prompt,'red fox soft light');assert.equal(settings.negativePrompt,'blur letters');
  assert.equal(Object.hasOwn(settings,'cleanupNewlines'),false);assert.equal(Object.hasOwn(settings,'cleanupUndo'),false);
});

test('output subfolder restores, updates the displayed destination and persists the exact setting submitted for generation',async t=>{
  const f=await fixture(t,{catalogOptions:{output:{root:'D:/Output',browseable:true,maxSubfolderLength:180}},saved:{environmentId:'env',random:false,draft:{recipeId:recipe.id,modelName:'sdxl.safetensors',prompt:'A saved portrait',output:{format:'webp',quality:91,embedWorkflow:false,subfolder:'Projects/Previous'}}}});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const folder=f.root.querySelector('[data-ci-field="output.subfolder"]');
  assert.equal(folder.value,'Projects/Previous');assert.equal(folder.maxLength,180);
  assert.equal(f.root.querySelector('[data-ci-output-path]').textContent,'D:/Output/Projects/Previous');
  f.input('output.subfolder','Projects/My Portraits');
  assert.equal(f.root.querySelector('[data-ci-field="output.subfolder"]'),folder);
  assert.equal(f.root.querySelector('[data-ci-output-path]').textContent,'D:/Output/Projects/My Portraits');
  const output=JSON.parse(f.store.get('awiw.composer.image.v1')).draft.output;
  assert.equal(output.subfolder,'Projects/My Portraits');assert.equal(output.format,'webp');assert.equal(output.quality,91);assert.equal(output.embedWorkflow,false);
  f.client.unmount();f.client.mount(f.root);await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field="output.subfolder"]').value,'Projects/My Portraits');
  f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.settings.output,output);
});

test('output folder browsing preserves canceled selections, supports the output root and nesting, and rejects outside paths',async t=>{
  const choices=[];let release;
  const picker={choose:options=>{choices.push(options);return new Promise(resolve=>{release=resolve;});},cancel:()=>{}};
  const f=await fixture(t,{folderPicker:picker,catalogOptions:{output:{root:'D:/Output',browseable:true,maxSubfolderLength:180}},saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Leave my scene intact',output:{subfolder:'Projects/Existing'}}}});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const original=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;
  f.click('browse-output');assert.equal(choices.length,1);assert.equal(choices[0].initialPath,'D:/Output');assert.equal(choices[0].signal.aborted,false);
  release(null);await pause(10);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,original);
  assert.equal(f.root.querySelector('[data-ci-field="output.subfolder"]').value,'Projects/Existing');
  f.click('browse-output');release('d:\\output\\');
  await until(()=>f.root.querySelector('[data-ci-field="output.subfolder"]').value==='.');
  assert.equal(f.root.querySelector('[data-ci-output-path]').textContent,'D:/Output');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.output.subfolder,'.');
  f.click('browse-output');release('D:\\Output\\Projects\\My Portraits');
  await until(()=>f.root.querySelector('[data-ci-field="output.subfolder"]').value==='Projects/My Portraits');
  assert.equal(f.root.querySelector('[data-ci-output-path]').textContent,'D:/Output/Projects/My Portraits');
  const nested=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;
  for(const outside of ['D:/Output-other/Portraits','E:/Output/Portraits','D:/Output/../Private']){
    const errors=f.toasts.length;f.click('browse-output');release(outside);
    await until(()=>f.toasts.length>errors);
    assert.match(f.toasts.at(-1),/inside the displayed ComfyUI output/);
    assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,nested);
    assert.equal(f.root.querySelector('[data-ci-field="output.subfolder"]').value,'Projects/My Portraits');
  }
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Leave my scene intact');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.click('reset-output');assert.equal(f.root.querySelector('[data-ci-field="output.subfolder"]').value,'');
  assert.equal(f.root.querySelector('[data-ci-form-error]').textContent,'');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.output.subfolder,'');
  assert.match(f.root.querySelector('[data-ci-output-path]').textContent,/D:\/Output\/AWIW\/sdxl-checkpoint\/YYYY-MM-DD/);
});

test('Image studio keeps 0, 1, 4 and 24 LoRAs with model ingredients while direction retains the same native form',async t=>{
  for(const count of [0,1,4,24])await t.test(`${count} LoRAs`,async sub=>{
    const loras=Array.from({length:count},(_,index)=>({name:`lora-${index}.safetensors`,strengthModel:1,strengthClip:1}));
    const f=await fixture(sub,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'A portrait with a clear subject',loras},loraOpened:true,collapsedColumns:{loras:true}},fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
    assert.equal(f.root.querySelectorAll('[data-ci-column]').length,2);assert.equal(f.root.querySelector('.ci-columns').querySelectorAll('.composer-region-divider').length,1);assert.equal(f.root.querySelectorAll('[data-ci-resize]').length,1);assert.equal(f.root.querySelector('[data-ci-column=loras]'),null);
    const ingredients=f.root.querySelector('.studio-ingredients'),direction=f.root.querySelector('.studio-authoring'),slot=f.root.querySelector('[data-ci-loras]'),form=f.root.querySelector('.ci-form');
    assert.equal(ingredients.querySelector('.ci-model').nextElementSibling,slot);assert.equal(slot.parentElement,ingredients);assert.equal(direction.querySelector('.ci-prompts').parentElement,direction);
    assert.equal(ingredients.closest('fieldset'),direction.closest('fieldset'));assert.equal(f.root.querySelector('[data-ci-field=prompt]').form,form);assert.equal(f.root.querySelector('[data-ci-field=width]').form,form);
    assert.equal(slot.querySelectorAll('.ci-lora').length,count);assert.match(slot.querySelector('.ci-count').textContent,new RegExp(String(count)));assert.equal(slot.querySelector('.ci-loras').classList.contains('is-empty'),count===0);
    for(const input of slot.querySelectorAll('input'))assert.equal(input.form,f.root.querySelector('.ci-form'));
    const add=slot.querySelector('[data-ci-action=add-lora]');assert.equal(add.getAttribute('aria-label'),'Add LoRA');assert.equal(add.querySelector('img').getAttribute('src'),'/public/icons/plus.svg');assert.equal(add.classList.contains('composer-icon-button'),true);
    assert.equal(slot.querySelector('.composer-region-rail'),null);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
    const fieldset=ingredients.closest('fieldset');fieldset.disabled=true;
    for(const control of form.querySelectorAll('input,select,textarea,button'))assert.equal(control.matches(':disabled'),true);
  });
});

test('inline LoRA add and last removal retain the same prompt, form and result without introducing another boundary',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  f.input('modelName','sdxl.safetensors');f.input('prompt','Keep this exact text');const prompt=f.root.querySelector('[data-ci-field=prompt]'),form=f.root.querySelector('.ci-form'),stage=f.root.querySelector('.ci-stage');
  f.click('add-lora');await until(()=>f.root.querySelector('[data-clp-tab=files]'));f.root.querySelector('[data-clp-tab=files]').click();await until(()=>f.root.querySelector('[data-clp-action=add-file]'));f.root.querySelector('[data-clp-action=add-file]').click();await until(()=>f.root.querySelector('[data-ci-field="loras.0.weight"]'));
  f.input('loras.0.weight','');assert.equal(form.checkValidity(),false);f.input('loras.0.weight',.6);assert.equal(form.checkValidity(),true);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),prompt);assert.equal(f.root.querySelector('.ci-form'),form);assert.equal(f.root.querySelector('.ci-stage'),stage);
  f.root.querySelector('[data-ci-action=remove-lora]').focus();f.click('remove-lora',0);assert.equal(f.root.querySelectorAll('.ci-lora').length,0);assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-ci-action=add-lora]'));
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),prompt);assert.equal(prompt.value,'Keep this exact text');assert.equal(f.root.querySelector('.ci-stage'),stage);assert.equal(f.root.querySelector('.ci-columns').querySelectorAll('.composer-region-divider').length,1);
});

test('collapsing Image authoring retains LoRA controls, prompt selection and decoded media while named rails restore focus',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'A softly lit portrait',loras:[{name:'paper.safetensors',strengthModel:.7,strengthClip:.7}]}},fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  f.setJobs([{promptId:'portrait-result',status:'complete',createdAt:new Date().toISOString(),settings:{width:1024,height:1536,prompt:'The original portrait'},files:[{filename:'portrait.png',type:'output',url:'/api/comfy/environments/env/output?promptId=portrait-result&index=0'}]}]);
  f.click('refresh');await until(()=>f.root.querySelector('.ci-image-open img')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const prompt=f.root.querySelector('[data-ci-field=prompt]'),weight=f.root.querySelector('[data-ci-field="loras.0.weight"]'),image=f.root.querySelector('.ci-image-open img'),column=name=>f.root.querySelector(`[data-ci-column="${name}"]`);
  prompt.focus();prompt.setSelectionRange(2,9);column('settings').querySelector('.ci-column-body').scrollTop=80;
  f.click('toggle-column','settings');assert.equal(column('settings').dataset.collapsed,'true');assert.equal(column('settings').querySelector('.ci-column-rail span').textContent,'Image settings');assert.equal(f.dom.window.document.activeElement,column('settings').querySelector('.ci-column-rail'));
  column('settings').querySelector('.ci-column-rail').click();assert.equal(f.dom.window.document.activeElement,prompt);assert.equal(prompt.selectionStart,2);assert.equal(prompt.selectionEnd,9);assert.equal(column('settings').querySelector('.ci-column-body').scrollTop,80);
  weight.focus();f.click('toggle-column','result');assert.equal(f.dom.window.document.activeElement,weight);assert.equal(column('result').querySelector('.ci-column-rail span').textContent,'Result');column('result').querySelector('.ci-column-rail').click();
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]'),weight);assert.equal(weight.valueAsNumber,.7);assert.equal(f.root.querySelector('.ci-image-open img'),image);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('saved Image result actions use labeled icon controls and natural image dimensions survive result polling',async t=>{
  const f=await fixture(t,{openVideo:()=>{}}),job={promptId:'natural-result',status:'complete',createdAt:new Date().toISOString(),settings:{width:1024,height:1024,prompt:'A tall portrait'},graph:{nodes:[],links:[]},files:[{filename:'natural.png',type:'output',url:'/api/comfy/environments/env/output?promptId=natural-result&index=0'}]};
  f.setJobs([job]);f.click('refresh');await until(()=>f.root.querySelector('.ci-image-open img')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const image=f.root.querySelector('.ci-image-open img'),toolbar=f.root.querySelector('.ci-result-actions');
  assert.equal(toolbar.getAttribute('role'),'toolbar');assert.ok(toolbar.getAttribute('aria-label'));
  assert.equal(toolbar.querySelectorAll('button,a').length,7);
  for(const action of toolbar.querySelectorAll('button,a')){assert.ok(action.classList.contains('composer-icon-button'));assert.ok(action.getAttribute('aria-label'));assert.equal(action.getAttribute('title'),action.getAttribute('aria-label'));assert.ok(action.querySelector('img[src^="/public/icons/"]'));assert.equal(action.textContent,'');}
  assert.equal(toolbar.querySelector('a[download]').querySelector('img').getAttribute('src'),'/public/icons/download.svg');
  for(const [action,glyph] of [['edit-image','brush'],['reuse','copy-check'],['gallery','folder-open']])assert.equal(toolbar.querySelector(`[data-ci-action="${action}"] img`).getAttribute('src'),`/public/icons/${glyph}.svg`);
  const columns=f.root.querySelector('.ci-columns'),squareWidth=parseFloat(columns.style.getPropertyValue('--ci-result-default'));
  Object.defineProperties(image,{naturalWidth:{value:1024},naturalHeight:{value:1536}});image.dispatchEvent(new f.dom.window.Event('load'));
  assert.equal(f.root.querySelector('.ci-stage').style.getPropertyValue('--ci-media-ratio'),String(2/3));
  const portraitWidth=parseFloat(columns.style.getPropertyValue('--ci-result-default'));assert.ok(portraitWidth<squareWidth,'Decoded portrait media narrows the whole result column');
  f.click('refresh');await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('.ci-image-open img'),image);assert.equal(f.root.querySelector('.ci-stage').style.getPropertyValue('--ci-media-ratio'),String(2/3));
  assert.equal(parseFloat(columns.style.getPropertyValue('--ci-result-default')),portraitWidth);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('the single Image boundary supports keyboard and pointer resizing without replacing authoring or media',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Keep this portrait',loras:[{name:'paper.safetensors',strengthModel:.8,strengthClip:.8}]}},fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  f.setJobs([{promptId:'resizable-result',status:'complete',createdAt:new Date().toISOString(),settings:{width:1024,height:1536},files:[{filename:'portrait.png',type:'output',url:'/api/comfy/environments/env/output?promptId=resizable-result&index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('.ci-image-open img')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const columns=f.root.querySelector('.ci-columns'),result=f.root.querySelector('[data-ci-column=result]');let available=1800;
  columns.getBoundingClientRect=()=>({width:available,height:800});Object.defineProperties(f.root,{clientWidth:{get:()=>available,configurable:true}});Object.defineProperty(f.dom.window,'innerWidth',{get:()=>available,configurable:true});
  const width=()=>parseFloat(columns.style.getPropertyValue('--ci-result-width'))||parseFloat(columns.style.getPropertyValue('--ci-result-default'));result.getBoundingClientRect=()=>({width:width(),height:800});f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  const handle=f.root.querySelector('[data-ci-resize=result]'),prompt=f.root.querySelector('[data-ci-field=prompt]'),weight=f.root.querySelector('[data-ci-field="loras.0.weight"]'),image=f.root.querySelector('.ci-image-open img'),draft=JSON.parse(f.store.get('awiw.composer.image.v1')).draft,before=width();
  weight.focus();handle.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));assert.equal(width(),Math.round(before)+16);assert.equal(f.dom.window.document.activeElement,weight);
  const pointer=(type,x)=>{const event=new f.dom.window.Event(type,{bubbles:true,cancelable:true});Object.defineProperties(event,{button:{value:0},pointerId:{value:2},clientX:{value:x}});handle.dispatchEvent(event);};
  const afterKey=width();pointer('pointerdown',800);pointer('pointermove',750);pointer('pointerup',750);assert.equal(width(),afterKey+50);const preferred=width();assert.equal(f.store.get('awiw.composer.image.regions.v1.--ci-result-width'),String(preferred));
  available=1000;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.ok(width()<=688);available=1800;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));assert.equal(width(),preferred);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),prompt);assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]'),weight);assert.equal(f.root.querySelector('.ci-image-open img'),image);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,draft);
  f.click('toggle-column','settings');assert.equal(handle.getAttribute('aria-disabled'),'true');assert.equal(columns.style.getPropertyValue('--ci-result-track'),'minmax(0,1fr)');f.root.querySelector('[data-ci-column=settings] .ci-column-rail').click();assert.equal(handle.getAttribute('aria-disabled'),'false');assert.equal(width(),preferred);
});

test('legacy LoRA rail preferences cannot hide inline controls or consume a phantom track after reload',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',loraOpened:false,collapsedColumns:{settings:false,loras:true,result:false},draft:{recipeId:recipe.id,prompt:'Retained legacy work',loras:[{name:'paper.safetensors',strengthModel:.4,strengthClip:.8}]}},fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  f.store.set('awiw.composer.image.regions.v1.--ci-loras-width','900');f.reload();await until(()=>f.root.querySelector('[data-ci-field="loras.0.strengthModel"]')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-column=loras]'),null);assert.equal(f.root.querySelectorAll('[data-ci-resize]').length,1);assert.equal(f.root.querySelector('.ci-columns').style.getPropertyValue('--ci-loras-width'),'');assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,.4);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,.8);
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));assert.deepEqual(saved.collapsedColumns,{settings:false,result:false});assert.equal(saved.loraOpened,undefined);
});

test('Image model settings expose installed bundle files, update the visible summary and persist exact selections through reload and generation',async t=>{
  const bundle={...recipe,id:'custom-family',name:'SDXL fixture diffusion',modelSelection:false,modelFields:{modelName:{kind:'diffusion_model',type:'diffusion',label:'Diffusion model',choices:['preset/model.safetensors','custom/my-model.safetensors'],selected:'preset/model.safetensors'},clipName1:{kind:'text_encoder',type:'flux',label:'Text encoder 1',choices:['preset/clip.safetensors','custom/clip.safetensors'],selected:'preset/clip.safetensors'},clipName2:{kind:'text_encoder',type:'flux',label:'Text encoder 2',choices:['preset/t5.safetensors','custom/t5.safetensors'],selected:'preset/t5.safetensors'},vaeName:{kind:'vae',type:'external',label:'VAE',choices:['preset/vae.safetensors','custom/vae.safetensors'],selected:'preset/vae.safetensors'}}};
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:{recipeId:bundle.id,prompt:'A custom bundle',loras:[{name:'paper.safetensors',strengthModel:.5,strengthClip:.6}]}},fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[bundle],options:{samplers:['euler'],schedulers:['normal'],loras:[]}}):url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);const dialog=f.root.querySelector('[data-ci-model-settings]');assert.equal(dialog.open,false);assert.match(f.root.querySelector('[data-ci-model-summary]').textContent,/model.safetensors/);f.click('model-settings');assert.equal(dialog.open,true);assert.match(dialog.textContent,/does not guarantee compatibility/);
  for(const [key,value] of Object.entries({modelName:'custom/my-model.safetensors',clipName1:'custom/clip.safetensors',clipName2:'custom/t5.safetensors',vaeName:'custom/vae.safetensors'})){const field=dialog.querySelector(`[data-ci-field="${key}"]`);assert.equal(field.form,f.root.querySelector('.ci-form'));f.input(key,value);}
  assert.match(f.root.querySelector('[data-ci-model-summary]').textContent,/my-model.safetensors/);f.click('close-model-settings');assert.equal(dialog.open,false);assert.equal(f.dom.window.document.activeElement,f.root.querySelector('[data-ci-action=model-settings]'));
  f.reload();await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-ci-field=clipName2]').value,'custom/t5.safetensors');f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));const sent=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;
  assert.equal(sent.modelName,'custom/my-model.safetensors');assert.equal(sent.clipName1,'custom/clip.safetensors');assert.equal(sent.clipName2,'custom/t5.safetensors');assert.equal(sent.vaeName,'custom/vae.safetensors');assert.equal(sent.prompt,'A custom bundle');assert.deepEqual(sent.loras,[{name:'paper.safetensors',strengthModel:.5,strengthClip:.6}]);
});

test('missing required checkpoint opens Image model settings for review without generating or silently choosing another file',async t=>{
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Choose the checkpoint'}}});await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-ci-field=modelName]').value,'');f.root.querySelector('button[type=submit]').click();assert.equal(f.root.querySelector('[data-ci-model-settings]').open,true);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);f.input('modelName','sdxl.safetensors');f.click('close-model-settings');assert.equal(f.root.querySelector('.ci-form').checkValidity(),true);
});

test('named Image work tabs migrate the legacy draft and recover independent create settings, edit sources and painted masks after reload',async t=>{
  const original={recipeId:recipe.id,prompt:'First portrait',negativePrompt:'blur',modelName:'sdxl.safetensors',width:768,height:1152,loras:[{name:'paper.safetensors',strengthModel:.7,strengthClip:.4}],includeRefiner:true,refiner:{mode:'polish',strength:.35},upscale:{target:'2k',tileSize:512,tileOverlap:64},output:{format:'webp',quality:88,embedWorkflow:false,subfolder:'Portraits'}};
  const f=await fixture(t,{saved:{environmentId:'env',random:false,draft:original},fetchOverride:entryApi});
  const works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  const workAction=async(name,id)=>{await until(()=>!f.root.querySelector(`[data-work-action="${name}"]${id?`[data-work-id="${id}"]`:''}`).disabled);f.root.querySelector(`[data-work-action="${name}"]${id?`[data-work-id="${id}"]`:''}`).click();};
  const editInput=value=>{const input=f.root.querySelector('[data-ie-field=replacementPrompt]');input.value=value;input.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));};
  const paint=x=>{const canvas=f.root.querySelector('[data-ie-canvas]');for(const type of ['pointerdown','pointerup']){const event=new f.dom.window.MouseEvent(type,{clientX:x,clientY:40,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});canvas.dispatchEvent(event);}};
  await until(()=>works()?.items.length===1&&!f.root.querySelector('[data-work-action=new]').disabled);
  const firstId=works().activeId;
  assert.equal(f.root.querySelectorAll('[data-composer-workbar]').length,1);assert.equal(f.root.querySelectorAll('.composer-work-mode').length,2);
  for(const [mode,label,glyph] of [['create','Create','image'],['edit','Edit','brush']]){const control=f.root.querySelector(`[data-ci-mode="${mode}"]`);assert.equal(control.textContent.trim(),label);assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/${glyph}.svg`);}
  for(const [action,glyph] of [['change-image','image'],['resume-edit','move-right']]){const control=f.root.querySelector(`[data-ci-action="${action}"]`);assert.equal(control.parentElement.className,'composer-workbar-tools');assert.ok(control.classList.contains('composer-control-bare'));assert.equal(control.querySelector('img').getAttribute('src'),`/public/icons/${glyph}.svg`);}
  assert.deepEqual(works().items[0].snapshot.draft,restoreImageDraft(original));
  await workAction('rename');const rename=f.root.querySelector('[data-work-rename]');rename.querySelector('input').value='Portrait study';rename.querySelector('form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));await until(()=>works().items[0].title==='Portrait study');
  f.client.openImage({sourceId:'first-source'});await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('first-source'));editInput('A blue jacket');paint(35);
  const firstSnapshot=JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai,firstMask=f.canvas.snapshots.get(firstSnapshot.maskDataUrl).pixels;
  await workAction('new');await until(()=>works().activeId!==firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  const secondId=works().activeId;assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'');mode(f,'edit');assert.equal(f.root.querySelector('[data-ci-edit-landing]').hidden,false);
  mode(f,'create');f.input('prompt','Second landscape');f.input('negativePrompt','fog');f.input('generation.steps',31);f.input('output.format','jpeg');f.input('output.quality',79);
  f.client.openImage({sourceId:'second-source'});await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('second-source'));editInput('A copper teapot');paint(145);
  const secondSnapshot=JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai,secondMask=f.canvas.snapshots.get(secondSnapshot.maskDataUrl).pixels;
  assert.notDeepEqual(secondMask,firstMask);
  await workAction('activate',firstId);await until(()=>works().activeId===firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'First portrait');assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A blue jacket');assert.ok(f.root.querySelector('[data-ie-image]').src.includes('first-source'));
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,restoreImageDraft(original));assert.deepEqual(f.canvas.snapshots.get(JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai.maskDataUrl).pixels,firstMask);
  const imports=f.calls.filter(call=>call.url.endsWith('/sources')).length;
  f.reload();await until(()=>!f.root.querySelector('[data-work-action=new]').disabled&&f.root.querySelector('[data-ie-field=replacementPrompt]')?.value==='A blue jacket');
  assert.equal(f.root.querySelector('.composer-work-tab.is-active').textContent,'Portrait study');assert.equal(f.root.querySelector('[data-ci-mode=edit]').getAttribute('aria-selected'),'true');assert.deepEqual(f.canvas.snapshots.get(JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai.maskDataUrl).pixels,firstMask);
  await workAction('activate',secondId);await until(()=>works().activeId===secondId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Second landscape');assert.equal(f.root.querySelector('[data-ci-field="generation.steps"]').valueAsNumber,31);assert.equal(f.root.querySelector('[data-ci-field="output.quality"]').valueAsNumber,79);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A copper teapot');assert.deepEqual(f.canvas.snapshots.get(JSON.parse(f.store.get('awiw.composer.image.v1')).editor.ai.maskDataUrl).pixels,secondMask);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/sources')).length,imports);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/segment')),false);
  assert.ok(f.root.querySelector('[data-ci-editor] [data-work-action=save]'));assert.equal(f.root.querySelector('[data-composer-workbar] [data-work-action=save]'),null);
});

test('Image work switching stays blocked during source loading and Save reports local persistence failure without discarding the draft',async t=>{
  let release;
  const f=await fixture(t,{fetchOverride:async(url,options)=>url.endsWith('/image/edit/sources')?new Promise(resolve=>release=resolve):entryApi(url,options)});
  await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  f.input('prompt','Keep this in memory');const before=JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId;
  f.client.openImage({sourceId:'loading-source'});await until(()=>release);
  assert.equal(f.root.querySelector('[data-work-action=new]').disabled,true);assert.equal(JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.activeId,before);
  release(entryJson({id:'loaded-source',url:'/api/comfy/environments/env/image/edit/sources/loaded-source/file',width:80,height:40,name:'Loaded.png'}));await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep this in memory');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  const originalSet=f.store.set.bind(f.store);f.store.set=()=>{throw new Error('Storage quota exceeded');};f.input('prompt','Draft survives save failure');
  f.root.querySelector('[data-ci-editor] [data-work-action=save]').click();await until(()=>f.toasts.includes('Storage quota exceeded'));
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Draft survives save failure');
  const warning=f.root.querySelector('[data-ci-editor] [data-work-save-status]');assert.equal(warning.hidden,false);assert.equal(warning.dataset.phase,'error');assert.equal(warning.textContent,'');
  warning.click();const recovery=f.root.querySelector('[data-work-recovery]');assert.equal(recovery.open,true);assert.match(recovery.querySelector('[data-work-save-message]').textContent,/Storage quota exceeded/);
  recovery.querySelector('[data-work-action=dismiss]').click();
  f.store.set=originalSet;f.root.querySelector('[data-ci-editor] [data-work-action=save]').click();await until(()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state.items.find(item=>item.id===before).snapshot.draft.prompt==='Draft survives save failure');
  await until(()=>f.root.querySelector('[data-ci-editor] [data-work-save-status]').hidden);assert.equal(f.root.querySelector('[data-ci-editor] [data-work-save-status]').textContent,'');
});

test('new and duplicate Image works keep previous outputs in their original work and reopening restores its selected immutable result',async t=>{
  const f=await fixture(t);f.input('prompt','Original authoring');
  const result=id=>({promptId:id,status:'complete',createdAt:new Date().toISOString(),settings:{recipeId:recipe.id,prompt:'Generation-time '+id},files:[{filename:id+'.png',type:'output',url:`/api/comfy/environments/env/output?promptId=${id}&index=0`}]});
  f.setJobs([result('latest'),result('chosen')]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=select-job][data-value=chosen]')&&!f.root.querySelector('[data-work-action=new]').disabled);f.click('select-job','chosen');
  await until(()=>f.root.querySelector('.ci-stage img')?.src.includes('promptId=chosen'));
  const state=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state,firstId=state().activeId;
  f.root.querySelector('[data-work-action=new]').click();await until(()=>state().activeId!==firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.deepEqual(state().items.find(item=>item.id===state().activeId).snapshot.jobIds,[]);assert.equal(f.root.querySelector('.ci-stage img'),null);assert.equal(f.root.querySelector('[data-ci-action=reuse]'),null);assert.equal(f.root.querySelectorAll('[data-ci-action=select-job]').length,0);
  f.click('refresh');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);assert.equal(f.root.querySelector('.ci-stage img'),null);
  f.root.querySelector(`[data-work-action=activate][data-work-id="${firstId}"]`).click();await until(()=>state().activeId===firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.ok(f.root.querySelector('.ci-stage img').src.includes('promptId=chosen'));assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Original authoring');
  f.root.querySelector('[data-work-action=duplicate]').click();await until(()=>state().activeId!==firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Original authoring');assert.equal(f.root.querySelector('.ci-stage img'),null);assert.deepEqual(state().items.find(item=>item.id===state().activeId).snapshot.jobIds,[]);
  assert.equal(f.jobs.length,2);assert.deepEqual(f.jobs.map(job=>job.settings.prompt),['Generation-time latest','Generation-time chosen']);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('a fresh Image workspace has compact Create and Edit choices and keeps empty state through reload',async t=>{
  const f=await fixture(t,{empty:true}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);
  assert.deepEqual(works(),{items:[],openIds:[],activeId:''});assert.equal(f.store.has('awiw.composer.image.v1'),false);
  assert.equal(f.root.querySelector('[data-composer-start=image]').closest('[hidden]'),null);
  assert.equal(f.root.querySelectorAll('.composer-start-choice').length,2);
  assert.equal(f.root.querySelector('[data-ci-create]').hidden,true);assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,true);assert.equal(f.root.querySelector('.composer-work-modes').hidden,true);
  assert.equal(f.root.querySelector('[data-work-action=rename]'),null);assert.equal(f.root.querySelector('[data-work-action=duplicate]'),null);
  assert.equal(f.root.querySelector('[data-ci-start] [data-work-action=save]'),null);
  f.input('prompt','A stale hidden field');f.input('includeUpscale',true);f.root.querySelector('.ci-form').dispatchEvent(new f.dom.window.Event('submit',{bubbles:true,cancelable:true}));
  assert.deepEqual(works(),{items:[],openIds:[],activeId:''});assert.equal(f.store.has('awiw.composer.image.v1'),false);
  f.reload();await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);assert.deepEqual(works(),{items:[],openIds:[],activeId:''});
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/jobs')||call.url.endsWith('/sources')),false);
});

test('Image Create and Edit starts each create one work and closing the last tab retains authoring for saved reopen',async t=>{
  const f=await fixture(t,{empty:true,fetchOverride:entryApi}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>works().openIds.length===1&&!f.root.querySelector('[data-work-action=new]').disabled);
  const firstId=works().activeId;f.input('prompt','Keep this closed authoring');f.input('negativePrompt','blur');
  f.root.querySelector('[data-work-action=close]').click();await until(()=>!f.root.querySelector('[data-ci-action=start-edit]').disabled);
  assert.equal(works().items.length,1);assert.equal(works().items[0].snapshot.draft.prompt,'Keep this closed authoring');assert.deepEqual(works().openIds,[]);
  f.click('start-edit');await until(()=>works().openIds.length===1&&!f.root.querySelector('[data-work-action=new]').disabled);
  const secondId=works().activeId;assert.notEqual(secondId,firstId);assert.equal(works().items.length,2);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'');assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,false);assert.equal(f.root.querySelector('[data-ci-edit-landing]').hidden,false);
  assert.equal(f.root.querySelector('[data-ies-action=assets]').disabled,false);assert.equal(f.root.querySelector('[data-ies-action=file]').disabled,false);
  f.client.openImage({sourceId:'closed-editor-source'});await until(()=>f.root.querySelector('[data-ie-source-name]')?.textContent.includes('closed-editor-source')&&!f.root.querySelector('[data-work-action=new]').disabled);
  f.root.querySelector('[data-work-action=close]').click();await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);
  const sourceCalls=f.calls.filter(call=>call.url.endsWith('/sources')).length;f.reload();await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);
  assert.deepEqual(works().openIds,[]);assert.equal(works().items.length,2);assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/sources')).length,sourceCalls);
  f.root.querySelector('[data-ci-start] [data-work-action=open]').click();f.root.querySelector(`[data-work-action=choose][data-work-id="${firstId}"]`).click();await until(()=>works().activeId===firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep this closed authoring');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'blur');assert.equal(works().items.length,2);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an empty Image prompt handoff creates authoring with positive and negative text without replacing closed saved work',async t=>{
  const f=await fixture(t,{empty:true}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  f.input('prompt','Retained old work');const oldId=works().activeId;f.root.querySelector('[data-work-action=close]').click();await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);
  assert.equal(f.client.openPrompt({text:'Incoming new work',negativePrompt:'fog, blur'}),true);
  await until(()=>works().openIds.length===1&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.notEqual(works().activeId,oldId);assert.equal(works().items.length,2);assert.equal(works().items.find(item=>item.id===oldId).snapshot.draft.prompt,'Retained old work');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Incoming new work');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'fog, blur');assert.equal(f.root.querySelector('[data-ci-create]').hidden,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/sources')),false);
});

test('an Image asset arriving after every work closes creates one edit work and imports exactly the selected source',async t=>{
  const f=await fixture(t,{empty:true,fetchOverride:entryApi}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-edit]').disabled);
  assert.equal(f.client.openImage({assetId:'new-image-asset'}),true);
  await until(()=>works().openIds.length===1&&f.root.querySelector('[data-ipp-source]')?.textContent.includes('new-image-asset')&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(works().items.length,1);assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,false);assert.equal(f.root.querySelector('[data-ci-start]').hidden,true);
  assert.deepEqual(f.calls.filter(call=>call.url==='/api/image-postprocessing/sources').map(call=>call.body),[{assetId:'new-image-asset'}]);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Open saved Image editing shows its canvas before restoring crop, color and LUT without waiting for connection polling',async t=>{
  const f=await fixture(t,{empty:true,fetchOverride:async(url,options)=>url==='/api/image-postprocessing/luts'?Response.json({items:[{id:'restore-look',name:'Saved look.cube'}]}):entryApi(url,options)});
  const works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-edit]').disabled);
  f.client.openImage({assetId:'saved-crop-original'});
  await until(()=>f.root.querySelector('[data-ipp-source]')?.textContent.includes('saved-crop-original')&&!f.root.querySelector('[data-work-action=new]').disabled);
  const firstId=works().activeId,crop={x:32,y:24,width:192,height:144,ratio:null};
  f.basicVendors.at(-1).modify({adjustments:{crop},finetunes:['brightness','contrast'],finetunesProps:{brightness:.12,contrast:.08}});
  const lut=f.root.querySelector('[data-ipp-lut]');lut.value='restore-look';lut.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  const strength=f.root.querySelector('[data-ipp-strength]');strength.value='60';strength.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.root.querySelector('[data-ci-editor] [data-work-action=save]').click();
  await until(()=>works().items.find(item=>item.id===firstId).saveKind==='manual');
  const before=structuredClone(works().items.find(item=>item.id===firstId).snapshot.editor.basic);
  f.root.querySelector('[data-work-action=new]').click();
  await until(()=>works().activeId!==firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,true);
  f.root.querySelector('[data-work-action=open]').click();
  f.root.querySelector(`[data-work-action=choose][data-work-id="${firstId}"]`).click();
  await until(()=>works().activeId===firstId&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,false);
  assert.equal(f.root.querySelector('[data-ci-editor]').hidden,false);
  assert.equal(f.root.querySelector('[data-ipp-action=save]').disabled,false);
  const restored=f.basicVendors.at(-1).state;
  assert.deepEqual(restored.adjustments.crop,crop);
  assert.deepEqual(restored.finetunesProps,before.designState.finetunesProps);
  assert.deepEqual(restored.finetunes,before.designState.finetunes);
  assert.equal(f.root.querySelector('[data-ipp-lut]').value,'restore-look');
  assert.equal(f.root.querySelector('[data-ipp-strength]').value,'60');
  assert.equal(works().items.find(item=>item.id===firstId).snapshot.editor.basic.source.id,before.source.id);
  assert.equal(f.calls.some(call=>call.url==='/api/image-postprocessing/save'),false,'Opening a saved work never bakes its edits into a new source.');
});

test('an Assets image handoff survives route mounting with an existing selected work and preserves its authoring',async t=>{
  const f=await fixture(t,{fetchOverride:entryApi});
  f.input('prompt','Keep the existing creation draft');
  f.client.unmount();
  assert.equal(f.client.openImage({assetId:'existing-work-gallery-image',name:'Selected image.png'}),true);
  f.client.mount(f.root);
  await until(()=>f.root.querySelector('[data-ipp-source]')?.textContent.includes('existing-work-gallery-image')&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,false);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep the existing creation draft');
  assert.deepEqual(f.calls.filter(call=>call.url==='/api/image-postprocessing/sources').map(call=>call.body),[{assetId:'existing-work-gallery-image'}]);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an Assets image handoff creates fresh editing after the last tab closes and the composer route unmounts',async t=>{
  const f=await fixture(t,{empty:true,fetchOverride:entryApi}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  const previousId=works().activeId;f.input('prompt','Keep the closed draft');
  f.root.querySelector('[data-work-action=close]').click();await until(()=>!f.root.querySelector('[data-ci-action=start-edit]').disabled);
  f.client.unmount();
  assert.equal(f.client.openImage({assetId:'selected-gallery-image',name:'Selected.png'}),true);
  assert.deepEqual(f.moves.at(-1),['composer','image']);
  f.client.mount(f.root);
  await until(()=>works().openIds.length===1&&f.root.querySelector('[data-ipp-source]')?.textContent.includes('selected-gallery-image')&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.notEqual(works().activeId,previousId);assert.equal(works().items.length,2);
  assert.equal(works().items.find(item=>item.id===previousId).snapshot.draft.prompt,'Keep the closed draft');
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'');assert.equal(f.root.querySelector('[data-ci-edit-pane]').hidden,false);
  assert.deepEqual(f.calls.filter(call=>call.url==='/api/image-postprocessing/sources').map(call=>call.body),[{assetId:'selected-gallery-image'}]);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('Image handoff queued while closed-work CAS recovery waits resumes after recovery with its complete prompt payload',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},loads=0,release;
  const gate=new Promise(resolve=>{release=resolve;}),workStore={load:async()=>{if(++loads===2)await gate;return structuredClone(remote);},save:async(kind,{revision,state})=>{if(revision!==remote.revision)throw Object.assign(new Error('Concurrent save'),{status:409});remote={revision:revision+1,state:structuredClone(state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,workStore}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;t.after(release);
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  f.input('prompt','Original closed work');f.root.querySelector('[data-ci-create] [data-work-action=save]').click();await until(()=>remote.revision===1);
  const oldId=works().activeId;f.root.querySelector('[data-work-action=close]').click();remote.revision++;await until(()=>loads===2);
  assert.equal(f.client.openPrompt({text:'New prompt during recovery',negativePrompt:'Both fields preserved'}),true);await pause(10);assert.deepEqual(works().openIds,[]);
  release();await until(()=>works().openIds.length===1&&!f.root.querySelector('[data-work-action=new]').disabled);
  assert.equal(works().items.length,2);assert.equal(works().items.find(item=>item.id===oldId).snapshot.draft.prompt,'Original closed work');assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'New prompt during recovery');assert.equal(f.root.querySelector('[data-ci-field=negativePrompt]').value,'Both fields preserved');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an empty Image workspace exposes failed close persistence and retry without a normal Save button',async t=>{
  let remote={revision:0,state:{items:[],openIds:[],activeId:''}},reject=false;
  const workStore={load:async()=>structuredClone(remote),save:async(kind,{revision,state})=>{if(reject)throw new Error('Work disk is unavailable');remote={revision:revision+1,state:structuredClone(state)};return structuredClone(remote);}};
  const f=await fixture(t,{empty:true,workStore}),works=()=>JSON.parse(f.store.get('awiw.composer.works.image.v1')).state;
  await until(()=>!f.root.querySelector('[data-ci-action=start-create]').disabled);f.click('start-create');await until(()=>!f.root.querySelector('[data-work-action=new]').disabled);
  f.input('prompt','Recover closed work');f.root.querySelector('[data-ci-create] [data-work-action=save]').click();await until(()=>remote.revision===1);reject=true;
  f.root.querySelector('[data-work-action=close]').click();await until(()=>f.root.querySelector('[data-ci-start] [data-work-save-status]')?.dataset.phase==='error');
  const status=f.root.querySelector('[data-ci-start] [data-work-save-status]');assert.equal(status.hidden,false);assert.equal(f.root.querySelector('[data-ci-start] [data-work-action=save]'),null);assert.deepEqual(works().openIds,[]);
  status.click();const dialog=f.root.querySelector('[data-work-recovery]');assert.equal(dialog.open,true);assert.match(dialog.querySelector('[data-work-save-message]').textContent,/Work disk is unavailable/);assert.equal(dialog.querySelector('[data-work-action=retry]').disabled,false);
  reject=false;dialog.querySelector('[data-work-action=retry]').click();await until(()=>f.root.querySelector('[data-ci-start] [data-work-save-status]').hidden);
  assert.equal(remote.state.items.length,1);assert.equal(remote.state.items[0].snapshot.draft.prompt,'Recover closed work');assert.deepEqual(remote.state.openIds,[]);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Image advanced LoRA controls expand only the selected row and retain separate weights, scroll position and row preference after reload',async t=>{
  const loras=[{name:'paper.safetensors',strengthModel:1,strengthClip:1},{name:'ink.safetensors',strengthModel:.4,strengthClip:.9}];
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:recipe.id,prompt:'Two LoRA styles',loras}},fetchOverride:async url=>url.startsWith('/api/models?')?Response.json({items:[],total:0}):null});await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const list=f.root.querySelector('.ci-lora-list');list.scrollTop=110;assert.equal(f.root.querySelectorAll('.ci-lora')[0].querySelectorAll('input').length,1);assert.equal(f.root.querySelectorAll('.ci-lora')[1].querySelectorAll('input').length,2);
  f.click('lora-advanced',0);assert.equal(f.root.querySelectorAll('.ci-lora')[0].querySelectorAll('input').length,2);assert.equal(f.root.querySelectorAll('.ci-lora')[1].querySelectorAll('input').length,2);assert.equal(f.root.querySelector('.ci-lora-list').scrollTop,110);f.input('loras.0.strengthModel',.25);f.input('loras.0.strengthClip',.75);f.click('lora-advanced',1);
  assert.equal(f.root.querySelectorAll('.ci-lora')[0].querySelectorAll('input').length,2);assert.equal(f.root.querySelectorAll('.ci-lora')[1].querySelectorAll('input').length,1);assert.equal(f.root.querySelector('[data-ci-field="loras.1.weight"]').valueAsNumber,.4);
  f.reload();await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthModel"]').valueAsNumber,.25);assert.equal(f.root.querySelector('[data-ci-field="loras.0.strengthClip"]').valueAsNumber,.75);assert.equal(f.root.querySelector('[data-ci-field="loras.1.weight"]').valueAsNumber,.4);
  assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,[{name:'paper.safetensors',strengthModel:.25,strengthClip:.75},{name:'ink.safetensors',strengthModel:.4,strengthClip:.9}]);
});

test('an incomplete Image preset requires an explicitly chosen complete native model bundle before generation',async t=>{
  const bundle={...recipe,id:'manual-family',name:'SDXL manual fixture',available:true,modelSelection:false,manualReady:true,setupRequired:true,modelFields:{modelName:{kind:'diffusion_model',type:'diffusion',choices:['custom-model.safetensors'],selected:''},clipName1:{kind:'text_encoder',type:'qwen_image',choices:['custom-encoder.safetensors'],selected:''},vaeName:{kind:'vae',type:'external',choices:['custom-vae.safetensors'],selected:''}}};
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:bundle.id,prompt:'Manual compatible bundle'}},fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[bundle],options:{samplers:['euler'],schedulers:['normal']}}):null});await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('button[type=submit]').disabled,true);assert.match(f.root.querySelector('.ci-model-status').textContent,/Choose model files/);f.click('model-settings');assert.match(f.root.querySelector('[data-ci-model-settings]').textContent,/complete compatible bundle/);assert.equal(f.root.querySelector('[data-ci-field=clipName2]'),null);
  f.input('modelName','custom-model.safetensors');f.input('clipName1','custom-encoder.safetensors');assert.equal(f.root.querySelector('button[type=submit]').disabled,true);f.input('vaeName','custom-vae.safetensors');assert.equal(f.root.querySelector('button[type=submit]').disabled,false);f.click('close-model-settings');f.root.querySelector('button[type=submit]').click();await until(()=>f.calls.some(call=>call.url.endsWith('/generate')));const settings=f.calls.find(call=>call.url.endsWith('/generate')).body.settings;assert.equal(settings.modelName,'custom-model.safetensors');assert.equal(settings.clipName1,'custom-encoder.safetensors');assert.equal(settings.vaeName,'custom-vae.safetensors');
});

test('Image model settings use localized slot labels and missing manual selections remain visible for explicit correction',async t=>{
  setLocale('ko');t.after(()=>setLocale('en'));
  const bundle={...recipe,id:'localized-family',name:'SDXL localized fixture',modelSelection:false,modelFields:{modelName:{kind:'diffusion_model',type:'diffusion',label:'English diffusion label',choices:['preset-model.safetensors'],selected:'preset-model.safetensors'},clipName1:{kind:'text_encoder',type:'qwen_image',label:'English encoder label',choices:['preset-encoder.safetensors'],selected:'preset-encoder.safetensors'},vaeName:{kind:'vae',type:'external',choices:['preset-vae.safetensors'],selected:'preset-vae.safetensors'}}};
  const f=await fixture(t,{saved:{environmentId:'env',draft:{recipeId:bundle.id,prompt:'Preserved model',modelName:'removed-custom.safetensors',clipName1:'preset-encoder.safetensors',vaeName:'preset-vae.safetensors'}},fetchOverride:async url=>url.endsWith('/catalog')?Response.json({recipes:[bundle],options:{samplers:['euler'],schedulers:['normal']}}):null});await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);f.click('model-settings');
  assert.equal(f.root.querySelector('[data-ci-field=modelName]').value,'removed-custom.safetensors');assert.equal(f.root.querySelector('[data-ci-field=modelName] option:checked').disabled,true);assert.match(f.root.querySelector('[data-ci-model-settings]').textContent,/확산 모델/);assert.match(f.root.querySelector('[data-ci-model-settings]').textContent,/텍스트 인코더 1/);assert.doesNotMatch(f.root.querySelector('[data-ci-model-settings]').textContent,/English encoder label/);assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.modelName,'removed-custom.safetensors');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Image renders Korean recipe and processing blockers while preserving typed prompts', async t => {
  let blocked=false;
  const f=await fixture(t,{fetchOverride:async url=>url.endsWith('/image/catalog')&&blocked?Response.json({recipes:[{...recipe,available:false,reason:'Update ComfyUI to provide the required ModelSamplingAuraFlow node.',reasonCode:'missing_nodes',reasonTextCode:'imageNativeNodes',reasonValues:{nodes:['ModelSamplingAuraFlow']},processing:{refiner:{available:false,reason:'Install or update the AWIW Image Refiner nodes.',reasonCode:'imageRefiner'},upscale:{available:false,reason:'Install the native ComfyUI SeedVR2 nodes, model and VAE to use Upscale Studio.',reasonCode:'imageUpscale'}}}],options:{samplers:['euler'],schedulers:['normal'],loras:[]}}):null});
  f.input('prompt','Keep exact input and LoRA trigger');blocked=true;setLocale('ko');t.after(()=>setLocale('en'));f.click('refresh');
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled&&f.root.textContent.includes('ModelSamplingAuraFlow'));
  assert.match(f.root.querySelector('.ci-error').textContent,/ModelSamplingAuraFlow.*업데이트/);
  assert.match(f.root.querySelector('.ci-refiner-section').textContent,/AWIW Image Refiner.*설치/);
  assert.match(f.root.querySelector('.ci-upscale-section').textContent,/SeedVR2.*설치/);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep exact input and LoRA trigger');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('Image panel header controls preserve work, result media and visible rail focus in native and Studio views',async t=>{
  const f=await fixture(t);f.input('prompt','Keep this authoring across panel controls');f.setJobs([{promptId:'header-result',status:'complete',createdAt:new Date().toISOString(),settings:{width:1024,height:1536,prompt:'A portrait'},files:[{filename:'header.png',type:'output',url:'/api/comfy/environments/env/output?promptId=header-result&index=0'}]}]);f.click('refresh');await until(()=>f.root.querySelector('.ci-image-open img')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  const columns=f.root.querySelector('.ci-columns'),result=f.root.querySelector('[data-ci-column=result]'),header=result.querySelector('.panel-header-toggle'),rail=result.querySelector('.composer-region-rail'),prompt=f.root.querySelector('[data-ci-field=prompt]'),image=f.root.querySelector('.ci-image-open img'),before=JSON.parse(f.store.get('awiw.composer.image.v1')).draft;
  assert.ok(header.closest('.composer-panel-header'));assert.equal(columns.querySelector('.composer-region-divider button'),null);assert.ok(columns.querySelector('.composer-region-divider').classList.contains('panel-resize-gap'));
  prompt.scrollTop=34;result.querySelector('.ci-column-body').scrollTop=70;header.focus();header.click();assert.equal(result.dataset.collapsed,'true');assert.equal(document.activeElement,rail);rail.click();assert.equal(document.activeElement,header);assert.equal(result.dataset.collapsed,'false');
  document.documentElement.dataset.ui='studio';f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));header.focus();header.click();assert.equal(result.dataset.collapsed,'true');assert.equal(columns.dataset.resultCollapsed,'true');assert.equal(document.activeElement,rail);assert.equal(f.root.querySelector('[data-ci-column=settings]').dataset.collapsed,'false');rail.click();assert.equal(result.dataset.collapsed,'false');assert.equal(document.activeElement,header);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]'),prompt);assert.equal(prompt.scrollTop,34);assert.equal(result.querySelector('.ci-column-body').scrollTop,70);assert.equal(f.root.querySelector('.ci-image-open img'),image);assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft,before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});
