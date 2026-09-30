import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImageComposer, restoreImageDraft } from '../src/composer-image.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';

async function until(check){for(let i=0;i<150;i++){if(check())return;await pause(10);}assert.fail('Image UI did not settle');}
const recipe={id:'sdxl-checkpoint',name:'SDXL',available:true,modelSelection:true,modelChoices:['sdxl.safetensors'],vaeChoices:[],supportsNegativePrompt:true,defaults:{width:1024,height:1024,steps:20,cfg:7,seed:0,sampler:'euler',scheduler:'normal'}};
async function fixture(t,{saved,offline=false,fetchOverride,storageAvailable=true,folderPicker,catalogOptions={},openVideo}={}){
  const dom=new JSDOM('<div id="root"></div>',{url:'http://localhost:4173'}),original={};
  installEditorCanvas(dom.window);
  for(const key of ['document','window','AbortController','DOMException']){original[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const store=new Map(saved?[["awiw.composer.image.v1",JSON.stringify(saved)]]:[]),calls=[],moves=[],workflows=[],toasts=[];let jobs=[],environments=[{id:'env',name:'Test Comfy',root:'C:/ComfyUI'}];
  const fetcher=async(url,options={})=>{
    calls.push({url,body:options.body?JSON.parse(options.body):undefined,signal:options.signal});
    if(fetchOverride){const result=await fetchOverride(url,options);if(result)return result;}
    const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
    if(url.endsWith('/environments'))return json({items:environments});
    if(url.endsWith('/catalog'))return offline?json({error:{message:'ComfyUI is not running.'}},409):json({recipes:[recipe],options:{samplers:['euler'],schedulers:['normal'],loras:['paper.safetensors'],...catalogOptions}});
    if(url.endsWith('/jobs'))return json({items:jobs});
    if(url.endsWith('/generate')){const {settings}=JSON.parse(options.body),job={id:'record1',promptId:'job1',status:'queued',name:'SDXL',settings,graph:{nodes:[{id:1,type:'Sampler'}],links:[]},createdAt:new Date().toISOString(),files:[]};jobs=[job];return json({job,prompt_id:'job1',settings,graph:job.graph},202);}
    if(url.includes('/jobs/'))return json(jobs.find(j=>url.endsWith('/'+j.promptId)));
    if(url.endsWith('/cancel')){jobs[0].status='canceled';return json({requested:true});}
    if(url.endsWith('/runtime/start'))return json({runtime:{state:'starting'}},202);
    throw new Error('Unexpected UI request '+url);
  };
  const client=createImageComposer({storage:storageAvailable?{getItem:key=>store.get(key),setItem:(key,value)=>store.set(key,value)}:null,fetcher,navigate:(...args)=>moves.push(args),openWorkflow:value=>workflows.push(value),openVideo,toast:value=>toasts.push(value),folderPicker,pollMs:100000});
  const root=dom.window.document.querySelector('#root');client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(original))if(original[key])Object.defineProperty(globalThis,key,original[key]);else delete globalThis[key];});
  const input=(key,value)=>{const field=root.querySelector(`[data-ci-field="${key}"]`);assert.ok(field,key);if(field.type==='checkbox')field.checked=value;else field.value=value;field.dispatchEvent(new dom.window.Event(field.tagName==='SELECT'||field.type==='checkbox'?'change':'input',{bubbles:true}));};
  const click=(action,value)=>{const el=[...root.querySelectorAll(`[data-ci-action="${action}"]`)].find(item=>value===undefined||item.dataset.value===String(value));assert.ok(el,action);el.click();};
  await until(()=>root.textContent.includes(offline?'ComfyUI is not running.':'SDXL'));
  return {client,root,dom,store,calls,moves,workflows,toasts,input,click,setJobs:value=>{jobs=value;},setEnvironments:value=>{environments=value;},get jobs(){return jobs;}};
}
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
    if(url.endsWith('/image/edit/catalog'))return new Response(JSON.stringify({selection:{available:false},editing:{available:false}}));
    if(url.endsWith('/image/edit/sources'))return new Response(JSON.stringify({id:'gallery-copy',url:'/api/comfy/environments/env/image/edit/sources/gallery-copy/file',width:80,height:40,name:'Gallery source.png'}));
    return null;
  }});
  f.input('prompt','Keep creation text');assert.equal(f.client.openImage({assetId:'image_asset'}),true);
  await until(()=>f.root.querySelector('[data-ie-source-name]').textContent.includes('Gallery source'));
  assert.deepEqual(f.moves.at(-1),['composer','image']);assert.deepEqual(f.calls.find(c=>c.url.endsWith('/image/edit/sources')).body,{assetId:'image_asset'});
  assert.equal(f.calls.filter(c=>c.url.endsWith('/image/edit/sources')).length,1);
  f.root.querySelector('[data-ie-action=back]').click();assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep creation text');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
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
  f.setJobs([finished,{...running,progress:{node:{value:6,max:8}}}]);f.click('refresh');await until(()=>f.root.querySelector('[data-ci-results] progress')?.value===6);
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
test('offline Image explains setup, starts the saved preset and never submits a workflow',async t=>{
  const f=await fixture(t,{offline:true});assert.equal(f.root.querySelector('button[type=submit]').disabled,true);f.click('start');await until(()=>f.calls.some(c=>c.url.endsWith('/runtime/start')));assert.deepEqual(f.calls.find(c=>c.url.endsWith('/runtime/start')).body,{});assert.ok(!f.calls.some(c=>c.url.endsWith('/generate')));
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
  const f=await fixture(t),now=new Date().toISOString();f.setJobs([{promptId:'waiting',status:'queued',createdAt:now},{promptId:'working',status:'running',createdAt:now,progress:{node:{value:3,max:8}}}]);f.click('refresh');await until(()=>f.root.querySelector('progress')?.value===3);assert.equal(f.root.querySelector('[data-ci-action=stop]').dataset.value,'working');
});
test('falling back from a deleted environment clears its result while preserving the Image draft',async t=>{
  const f=await fixture(t);
  f.input('prompt','Keep my next image draft');
  f.setJobs([{promptId:'old-result',environmentId:'env',status:'complete',name:'Old environment result',createdAt:new Date().toISOString(),graph:{nodes:[{id:1,type:'Sampler'}],links:[]},files:[{filename:'old.png',type:'output',url:'/api/comfy/environments/env/output?promptId=old-result&index=0'}]}]);
  f.click('refresh');await until(()=>f.root.querySelector('[data-ci-action=workflow]'));
  f.setEnvironments([{id:'replacement',name:'Replacement Comfy',root:'C:/Replacement'}]);f.setJobs([]);
  f.click('refresh');await until(()=>f.root.querySelector('.ci-environment')?.textContent.includes('Replacement Comfy')&&!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-action=workflow]'),null);
  assert.equal(f.root.querySelector('.ci-stage img'),null);
  assert.equal(f.root.querySelector('.ci-run'),null);
  assert.equal(f.root.querySelector('[data-ci-field=prompt]').value,'Keep my next image draft');
  assert.equal(JSON.parse(f.store.get('awiw.composer.image.v1')).environmentId,'replacement');
  assert.ok(f.calls.some(call=>call.url.includes('/environments/replacement/image/jobs')));
});

test('single environment is a compact status and searchable LoRA selection updates the draft without generating',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  f.dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  f.dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  assert.equal(f.root.querySelector('[data-ci-environment]'),null);
  assert.ok(f.root.querySelector('.ci-environment').textContent.includes('Test Comfy'));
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
  assert.equal(f.root.querySelector('progress'),null);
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

test('late LoRA hydration from the previous environment cannot overwrite the current environment card',async t=>{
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
  await until(()=>release&&f.root.querySelector('[data-ci-environment]'));
  const select=f.root.querySelector('[data-ci-environment]');select.value='replacement';select.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  await until(()=>f.root.querySelector('.ci-lora-name strong')?.textContent==='Current environment texture');
  assert.equal(oldSignal.aborted,true);
  const identity=f.root.querySelector('.ci-lora-identity'),preview=identity.querySelector('img');
  release(new Response(JSON.stringify(mapping(assets[0],'env'))));await pause(30);
  assert.equal(f.root.querySelector('.ci-lora-identity'),identity);
  assert.equal(identity.querySelector('strong').textContent,'Current environment texture');
  assert.equal(identity.querySelector('img'),preview);assert.equal(preview.getAttribute('src'),'/api/models/new/preview?v=preview-new');
  assert.doesNotMatch(f.root.textContent,/Old environment texture/);
  const saved=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(saved.environmentId,'replacement');assert.equal(saved.draft.prompt,'Keep the scene');
  assert.deepEqual(saved.draft.loras,[{name,strengthModel:.6,strengthClip:.2}]);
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
  assert.equal(before.loraAdvanced,true);
  f.click('lora-advanced');
  const field=f.root.querySelector('[data-ci-field="loras.0.weight"]'),stored=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.equal(field.value,'');assert.equal(field.placeholder,'Mixed');assert.equal(field.required,false);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
  assert.deepEqual(stored.draft,before.draft);assert.equal(stored.loraAdvanced,false);
  assert.match(f.root.querySelector('.ci-lora-weights').textContent,/0/);assert.match(f.root.querySelector('.ci-lora-weights').textContent,/-0\.35/);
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
    const field=f.root.querySelector('[data-ci-field="loras.0.weight"]');assert.equal(field.value,'');assert.equal(field.placeholder,'Mixed');assert.equal(field.required,false);
    assert.deepEqual(JSON.parse(f.store.get('awiw.composer.image.v1')).draft.loras,loras);
  };
  assertMixed();f.input('loras.0.weight','');assertMixed();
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
  assert.equal(f.root.querySelector('[data-ci-field="loras.0.weight"]').placeholder,'Mixed');
  const stored=JSON.parse(f.store.get('awiw.composer.image.v1'));
  assert.deepEqual(stored.draft.loras,resultSettings.loras);assert.equal(stored.draft.prompt,resultSettings.prompt);assert.equal(stored.loraAdvanced,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('reusing unequal LoRA result settings opens Advanced when the user has never chosen a view preference',async t=>{
  const f=await fixture(t,{fetchOverride:async url=>url.startsWith('/api/models?')?new Response(JSON.stringify({items:[],total:0})):null});
  await until(()=>!f.root.querySelector('[data-ci-action=refresh]').disabled);
  assert.equal(f.root.querySelector('[data-ci-action=lora-advanced]').getAttribute('aria-pressed'),'false');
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
