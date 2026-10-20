import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImageEditor, imageEditorPoint, restoreImageEditorDraft } from '../src/image-editor.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const source=(id='source1')=>({id,url:`/api/comfy/environments/env/image/edit/sources/${id}/file`,width:80,height:40,name:id+'.png'});
const mask=id=>({id,url:`/api/comfy/environments/env/image/edit/masks/${id}/file`,width:80,height:40});
async function until(check){for(let i=0;i<120;i++){if(check())return;await pause(10);}assert.fail('Image editor did not settle');}
const nativeCatalog={selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}};
const resourceReading=(extra={})=>({canGenerate:true,status:'ready',issues:[],hardware:{ram:{totalBytes:64*1024**3,freeBytes:32*1024**3,fresh:true},gpu:{name:'Test GPU',totalBytes:12*1024**3,freeBytes:4*1024**3,fresh:true}},memoryMode:{id:'automatic',offloadEnabled:true},...extra});
async function fixture(t,{selection=true,editing=true,override,loadBitmap,pollMs=100000,releaseRefreshMs=1000,open=true,operation='remove',onStateChange}={}){
  const dom=new JSDOM('<div id="editor"></div>',{url:'http://localhost:4173'}),globals={};
  for(const key of ['document','window','AbortController','DOMException']){globals[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const canvas=installEditorCanvas(dom.window),calls=[],moves=[],states=[],jobs=new Map();let back=0,sequence=0;
  const fetcher=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body,signal:options.signal});
    if(override){const result=await override(url,options,{body,jobs});if(result)return result;}
    if(url.endsWith('/prompt-assist/status'))return json({available:true,execution:'cpu',manualAvailable:true});
    if(url.endsWith('/prompt-assist/prepare'))return json({preparedId:'prepared1',engine:body.engine,operation:body.operation,original:{replacementPrompt:body.replacementPrompt,scenePrompt:body.scenePrompt},prepared:{replacementPrompt:body.mode==='manual'?body.preparedReplacementPrompt:body.operation==='remove'?'':'A glossy turquoise teapot',scenePrompt:body.mode==='manual'?body.preparedScenePrompt:body.scenePrompt?'A wooden table in warm window lighting':''},method:body.mode==='manual'?'manual':'local-ai',preparedAt:new Date().toISOString()});
    if(url.endsWith('/resources'))return json(resourceReading({engine:body.engine}));
    if(url.endsWith('/memory/release'))return json({released:true});
    if(url.endsWith('/catalog'))return json({selection:{available:selection,reason:selection?'':'SAM is missing'},editing:{available:editing,reason:editing?'':'Qwen 2.1 is missing'}});
    if(url.endsWith('/sources'))return json(source(body.imageDataUrl?'reference'+(++sequence):body.assetId||body.sourceId||'source1'));
    if(url.endsWith('/segment')){const promptId='segment'+(++sequence);jobs.set(promptId,{promptId,status:'complete',mask:mask('mask'+sequence)});return json({promptId},202);}
    if(url.endsWith('/generate')){const promptId='edit'+(++sequence);jobs.set(promptId,{promptId,status:'complete',result:source('result'+sequence)});return json({promptId},202);}
    if(url.includes('/jobs/'))return json(jobs.get(url.split('/').at(-1)));
    if(url.endsWith('/cancel')){jobs.set(body.promptId,{promptId:body.promptId,status:'canceled'});return json({requested:true});}
    throw new Error('Unexpected request '+url);
  };
  const client=createImageEditor({fetcher,pollMs,releaseRefreshMs,loadBitmap:loadBitmap||canvas.loadBitmap,navigate:(...args)=>moves.push(args),onBack:()=>back++,onStateChange:state=>{states.push(state);onStateChange?.(state);}});
  const root=dom.window.document.querySelector('#editor');client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(globals))if(globals[key])Object.defineProperty(globalThis,key,globals[key]);else delete globalThis[key];});
  const click=(action,value)=>{const el=[...root.querySelectorAll(`[data-ie-action="${action}"]`)].find(node=>value===undefined||node.dataset.value===value);assert.ok(el,action);el.click();};
  const point=(x=90,y=60)=>{const el=root.querySelector('canvas');for(const type of ['pointerdown','pointerup']){const event=new dom.window.MouseEvent(type,{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});el.dispatchEvent(event);}};
  if(open){await client.open({environmentId:'env',request:{assetId:'source1'}});await until(()=>root.querySelector('[data-ie-preparation-state]').dataset.iePreparationState!=='loading');}
  // Most selection/recovery cases use Remove so they need no editing text.
  // Pass operation:null to exercise the product's actual Modify default.
  if(open&&operation)click('operation',operation);
  const input=(name,value)=>{const field=root.querySelector(`[data-ie-field="${name}"]`);assert.ok(field,name);field.value=value;field.dispatchEvent(new dom.window.Event('input',{bubbles:true}));};
  const upload=file=>{const field=root.querySelector('[data-ie-field="referenceFile"]');assert.ok(field);Object.defineProperty(field,'files',{configurable:true,value:[file]});field.dispatchEvent(new dom.window.Event('change',{bubbles:true}));};
  return {client,root,dom,calls,moves,states,jobs,click,point,canvas,input,upload,get back(){return back;}};
}

const flux3Catalog=({qwen=true,flux=true,aggregate=true,defaultSteps=16}={})=>({selection:{available:false},editing:{available:aggregate,preferredEngine:qwen?'native-inpaint':'flux3-reference-edit',
  referenceEdit:{available:qwen},nativeInpaint:{available:qwen},nativeGuidedGeneration:{available:qwen},
  flux3ReferenceEdit:{available:flux,reason:flux?'':'The FLUX.3 image model is missing.',recipeId:'flux3-reference-edit',modelBundleId:'flux3-image-klein',defaultSteps}}});

test('FLUX.3 edit drafts preserve their explicit engine, custom steps, source and selection without changing legacy defaults',()=>{
  const saved=restoreImageEditorDraft({environmentId:'env',source:source(),engine:'flux3-reference-edit',maskedEngine:'flux3-reference-edit',steps:18,hasMask:true,maskDataUrl:'data:image/png;base64,YQ=='});
  assert.equal(saved.engine,'flux3-reference-edit');assert.equal(saved.maskedEngine,'flux3-reference-edit');assert.equal(saved.steps,18);assert.equal(saved.source.id,'source1');assert.equal(saved.maskDataUrl,'data:image/png;base64,YQ==');
  assert.equal(restoreImageEditorDraft({}).engine,'reference-edit');assert.equal(restoreImageEditorDraft({engine:'unknown'}).engine,'reference-edit');
});

test('a FLUX.3-only installation can edit using its own capability and 16-step defaults without Qwen or Union',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({qwen:false,aggregate:false})):null});
  assert.equal(f.client.exportState().engine,'flux3-reference-edit');
  assert.equal(f.root.querySelectorAll('[data-ie-action=engine]').length,3);
  assert.equal(f.root.querySelector('[data-ie-action=engine][data-value=reference-edit]').disabled,true);
  assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'16');
  assert.equal(f.root.querySelector('[data-ie-generation-mode=guided]'),null);assert.equal(f.root.querySelector('[data-ie-action=generation-mode]'),null);assert.equal(f.root.querySelector('[data-ie-guidance]'),null);
  assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]'),null);assert.equal(f.root.querySelector('[data-ie-field=controlStrength]'),null);
  assert.match(f.root.querySelector('[data-ie-flux3-caption-help]').textContent,/do not need to write a complete scene caption/);
  assert.match(f.root.querySelector('[data-ie-field=replacementPrompt]').placeholder,/change the jacket/i);
  assert.match(f.root.querySelector('[data-ie-memory-guide]').textContent,/FLUX\.3 reference editing loads/);
  const caption='A full-body portrait in the same sunlit room. The subject wears a blue coat, with the original pose, face, framing and window light retained.';
  f.click('select-all');f.input('replacementPrompt',caption);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.engine,'flux3-reference-edit');assert.equal(body.steps,16);assert.equal(body.sourceId,'source1');assert.equal(body.replacementPrompt,caption);assert.equal(body.structureGuide,null);assert.equal(body.controlStrength,1);
  assert.ok(f.canvas.snapshots.get(body.maskDataUrl).pixels.every((value,index)=>index%4!==0||value===255));
  assert.deepEqual(f.calls.filter(call=>call.url.endsWith('/resources')).map(call=>call.body),[{engine:'flux3-reference-edit'}]);
  assert.equal(f.calls.some(call=>call.url.endsWith('/prompt-assist/prepare')||call.url.endsWith('/guide')),false);
  f.click('apply');assert.equal(f.client.exportState().source.id,'result1');assert.equal(f.client.exportState().accepted[0].id,'source1');assert.equal(f.client.exportState().engine,'flux3-reference-edit');
});

test('choosing FLUX.3 preserves authored text, painted selection and explicit sampling while excluding remembered Union controls',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog()):null});
  assert.equal(f.client.exportState().engine,'native-inpaint');
  f.input('replacementPrompt','A blue coat in the same room and light');f.point(35,40);f.input('steps','12');
  const saved=f.client.exportState();saved.guideEnabled=true;saved.controlStrength=.4;await f.client.restoreState(saved);
  f.click('engine','flux3-reference-edit');const next=f.client.exportState();
  assert.deepEqual(f.canvas.snapshots.get(next.maskDataUrl).pixels,f.canvas.snapshots.get(saved.maskDataUrl).pixels);assert.equal(next.replacementPrompt,saved.replacementPrompt);assert.equal(next.steps,12);assert.equal(next.guideEnabled,true);assert.equal(next.controlStrength,.4);
  assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]'),null);assert.equal(f.root.querySelector('[data-ie-action=generation-mode]'),null);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.engine,'flux3-reference-edit');assert.equal(body.steps,12);assert.equal(body.structureGuide,null);assert.equal(body.controlStrength,1);
  assert.equal(f.calls.some(call=>call.url.endsWith('/guide')),false);
});

test('a missing FLUX.3 selection remains explicit through refresh and links only to its own model bundle',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({flux:false})):null});
  f.point();f.input('replacementPrompt','The original room with a blue coat');f.click('engine','flux3-reference-edit');
  assert.equal(f.client.exportState().engine,'flux3-reference-edit');assert.match(f.root.querySelector('[data-ie-flux3-status]').textContent,/FLUX\.3 image model is missing/);
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);f.root.querySelector('[data-ie-flux3-status]').nextElementSibling.querySelector('[data-ie-action=hub]').click();
  assert.deepEqual(f.moves,[['comfy','model-hub?environmentId=env&bundle=flux3-image-klein&returnTo=composer%2Fimage']]);
  f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/catalog')).length===2);await pause(15);
  assert.equal(f.client.exportState().engine,'flux3-reference-edit');assert.equal(f.root.querySelector('[data-ie-action=engine][data-value=flux3-reference-edit]').getAttribute('aria-pressed'),'true');
  f.click('generate');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')||call.url.endsWith('/resources')),false);
});

test('restoring a FLUX.3 work keeps its source, mask and steps even when Qwen is the new-source preference',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog()):null});
  f.point(35,40);f.input('replacementPrompt','A complete scene with a blue coat');const saved=f.client.exportState();saved.engine='flux3-reference-edit';saved.maskedEngine='flux3-reference-edit';saved.steps=18;
  const sourceCalls=f.calls.filter(call=>call.url.endsWith('/sources')).length;await f.client.restoreState(saved);
  const restored=f.client.exportState();assert.equal(restored.engine,'flux3-reference-edit');assert.equal(restored.steps,18);assert.deepEqual(f.canvas.snapshots.get(restored.maskDataUrl).pixels,f.canvas.snapshots.get(saved.maskDataUrl).pixels);assert.equal(restored.source.id,saved.source.id);assert.equal(restored.replacementPrompt,saved.replacementPrompt);
  assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'18');assert.equal(f.calls.filter(call=>call.url.endsWith('/sources')).length,sourceCalls);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  await f.client.open({environmentId:'env',request:{assetId:'new-source'}});assert.equal(f.client.exportState().engine,'native-inpaint');
});

test('FLUX.3 follows the selected capability sampling default and keeps an explicit custom step count on refresh',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({qwen:false,defaultSteps:17})):null});
  assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'17');f.input('steps','19');
  f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/catalog')).length===2);await pause(15);assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'19');
  f.click('reset-steps');assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'17');
});

test('FLUX.3 removal accepts a short request without requiring a finished scene caption',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({qwen:false})):null});
  f.point();assert.ok(f.root.querySelector('[data-ie-field=replacementPrompt]'));assert.equal(f.root.querySelector('[data-ie-field=scenePrompt]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.input('replacementPrompt','Remove the selected cup while keeping the wooden tabletop and window light.');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.engine,'flux3-reference-edit');assert.equal(body.operation,'remove');assert.match(body.replacementPrompt,/Remove the selected cup/);assert.equal(body.scenePrompt,undefined);assert.equal(body.steps,16);
});

test('FLUX.3 short Korean Create edit prepares once and submits the original plus its preparation ID',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({qwen:false})):null});
  f.point();f.input('replacementPrompt','재킷을 파란색으로 바꿔줘');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const prepare=f.calls.find(call=>call.url.endsWith('/prompt-assist/prepare')).body;assert.equal(prepare.engine,'flux3-reference-edit');assert.equal(prepare.operation,'modify');assert.equal(prepare.sourceId,'source1');assert.ok(prepare.maskDataUrl);
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.engine,'flux3-reference-edit');assert.equal(body.preparedId,'prepared1');assert.equal(body.replacementPrompt,'재킷을 파란색으로 바꿔줘');
  assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);
});

test('restored FLUX.3 authoring ignores catalog memory advice for a different Qwen engine and checks its own resources',async t=>{
  const catalog={...flux3Catalog(),resourceAssessment:resourceReading({engine:'native-inpaint',canGenerate:false,status:'blocked',issues:[{code:'union_offload_disabled',severity:'error',message:'Qwen Union requires offload.'}]})};
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(catalog):null});
  f.point();f.input('replacementPrompt','The original room, with a blue coat in warm light');const saved=f.client.exportState();saved.engine='flux3-reference-edit';saved.maskedEngine='flux3-reference-edit';
  await f.client.restoreState(saved);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);assert.doesNotMatch(f.root.querySelector('[data-ie-memory-guide]').textContent,/Qwen Union requires offload/);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/resources')).body,{engine:'flux3-reference-edit'});
});

test('Korean FLUX.3 labels allow a short change request without a mandatory scene caption',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(flux3Catalog({qwen:false})):null});
  const {setLocale}=await import('../src/i18n.js'),previous=Object.getOwnPropertyDescriptor(globalThis,'CustomEvent');
  Object.defineProperty(globalThis,'CustomEvent',{configurable:true,value:f.dom.window.CustomEvent});
  try{
    setLocale('ko');f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/catalog')).length===2);await pause(15);
    assert.match(f.root.querySelector('[data-ie-action=engine][data-value=flux3-reference-edit]').textContent,/FLUX\.3 참조 편집/);
    assert.match(f.root.querySelector('[data-ie-flux3-caption-help]').textContent,/전체 장면/);assert.match(f.root.querySelector('[data-ie-flux3-caption-help]').textContent,/직접 쓸 필요는 없/);
    assert.doesNotMatch(f.root.textContent,/imageEditor\.flux3/);
  }finally{setLocale('en');if(previous)Object.defineProperty(globalThis,'CustomEvent',previous);else delete globalThis.CustomEvent;}
});

test('an idle edit draft adopts the latest installation binding while keeping its source and painted selection',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.input('replacementPrompt','A green coat');f.point(35,40);
  const before=f.client.exportState(),binding={environmentId:'env',executionIdentity:'replacement',registryId:'new-registry'};
  assert.equal(await f.client.setExecutionEnvironment({environmentId:'env',executionBinding:binding}),true);
  const current=f.client.exportState();assert.equal(current.source.id,before.source.id);assert.equal(current.maskDataUrl,before.maskDataUrl);assert.equal(current.replacementPrompt,before.replacementPrompt);assert.deepEqual(current.executionBinding,binding);
  assert.equal(f.calls.some(call=>call.url.endsWith('/transfer')),false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/generate')).body.executionBinding,binding);
});

test('an admitted edit retains its original target for monitoring and cancellation when another engine is selected',async t=>{
  let release,pending=true;
  const f=await fixture(t,{selection:false,override:async(url,options,{body})=>{
    if(url.endsWith('/generate'))return new Promise(resolve=>release=resolve);
    if(url.includes('/jobs/'))return json({promptId:'owned-edit',status:pending?'running':'canceled'});
    if(url.endsWith('/cancel'))pending=false;
    return null;
  }});
  const binding={environmentId:'env',executionIdentity:'original'};await f.client.setExecutionEnvironment({environmentId:'env',executionBinding:binding});
  f.point();f.click('generate');await until(()=>release);
  assert.equal(await f.client.setExecutionEnvironment({environmentId:'another',executionBinding:{environmentId:'another'}}),false);
  assert.equal(f.client.exportState().environmentId,'env');assert.deepEqual(f.client.exportState().executionBinding,binding);
  release(json({promptId:'owned-edit'},202));await until(()=>f.root.querySelector('[data-ie-action=cancel]')?.disabled===false);
  assert.equal(await f.client.setExecutionEnvironment({environmentId:'another'}),false);
  f.click('cancel');await until(()=>f.client.getSessionState().canChangeSource);
  assert.ok(f.calls.filter(call=>call.url.endsWith('/cancel')||call.url.includes('/jobs/')).every(call=>call.url.startsWith('/api/comfy/environments/env/')));
});

test('switching edit engines transfers cached source, reference, mask and guide without changing authoring or historical review URLs',async t=>{
  const targetSource=id=>({...source(id),url:`/api/comfy/environments/next/image/edit/sources/${id}/file`});
  const f=await fixture(t,{selection:false,operation:null,override:async(url,options,{body})=>{
    if(url.endsWith('/catalog'))return json(nativeCatalog);
    if(url.endsWith('/transfer'))return json({source:targetSource('copied-source'),reference:targetSource('copied-reference'),mask:{...mask('copied-mask'),url:'/api/comfy/environments/next/image/edit/masks/copied-mask/file'},guide:{id:'copied-guide',sourceId:'copied-source',mode:'canny',lowThreshold:.1,highThreshold:.2,width:80,height:40,url:'/api/comfy/environments/next/image/edit/guides/copied-guide/file'}});
    return null;
  }});
  f.input('replacementPrompt','Keep the silhouette and change the material');f.point(35,40);
  const saved=f.client.exportState();saved.reference=source('reference');saved.maskId='mask';saved.guideEnabled=true;saved.guide={id:'guide',sourceId:saved.source.id,mode:'canny',lowThreshold:.1,highThreshold:.2,width:80,height:40,url:'/api/comfy/environments/env/image/edit/guides/guide/file'};saved.candidate=source('historical-result');saved.accepted=[source('historical-source')];
  await f.client.restoreState(saved);const before=f.client.exportState();
  assert.equal(await f.client.setExecutionEnvironment({environmentId:'next',executionBinding:{environmentId:'next',executionIdentity:'current'}}),true);
  const current=f.client.exportState(),request=f.calls.find(call=>call.url.endsWith('/transfer'));
  assert.equal(request.url,'/api/comfy/environments/next/image/edit/transfer');assert.deepEqual(request.body,{sourceEnvironmentId:'env',sourceId:'source1',referenceSourceId:'reference',referenceEnvironmentId:'env',maskId:'mask',guideId:'guide'});
  assert.equal(current.source.id,'copied-source');assert.equal(current.reference.id,'copied-reference');assert.equal(current.maskId,'copied-mask');assert.equal(current.guide.sourceId,'copied-source');assert.equal(current.guide.id,'copied-guide');
  assert.equal(current.maskDataUrl,before.maskDataUrl);assert.deepEqual(current.points,before.points);assert.equal(current.replacementPrompt,before.replacementPrompt);assert.equal(current.engine,before.engine);
  assert.equal(current.candidate.url,before.candidate.url);assert.equal(current.accepted[0].url,before.accepted[0].url);
  const reloaded=restoreImageEditorDraft(current);assert.equal(reloaded.candidate.url,before.candidate.url);assert.equal(reloaded.accepted[0].environmentId,'env');assert.equal(reloaded.guide.id,'copied-guide');
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('an unavailable saved editing image leaves the original authoring and target intact when transfer fails',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/transfer')?json({error:{message:'The saved editing image is unavailable or changed.'}},409):null});
  f.input('replacementPrompt','Keep this jacket');f.point(35,40);const before=f.client.exportState();
  assert.equal(await f.client.setExecutionEnvironment({environmentId:'next'}),false);
  const current=f.client.exportState();assert.equal(current.environmentId,before.environmentId);assert.equal(current.source.id,before.source.id);assert.equal(current.replacementPrompt,before.replacementPrompt);assert.equal(current.maskDataUrl,before.maskDataUrl);
  assert.match(f.root.textContent,/saved editing image is unavailable/);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('session state starts clean, reports loading and returns detached snapshots',async t=>{
  let release;
  const f=await fixture(t,{open:false,override:async(url,options,{body})=>url.endsWith('/sources')?new Promise(resolve=>release=resolve):null});
  const clean={hasSource:false,sourceId:'',environmentId:'',dirty:false,canChangeSource:true,loading:false};
  assert.deepEqual(f.client.getSessionState(),clean);assert.deepEqual(f.states.at(-1),clean);
  const initial=f.states.at(-1),opening=f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  await until(()=>release);
  assert.deepEqual(f.client.getSessionState(),{...clean,environmentId:'env',canChangeSource:false,loading:true});
  assert.deepEqual(f.states.at(-1),f.client.getSessionState());
  release(json(source('new-source')));await opening;
  const loaded={hasSource:true,sourceId:'new-source',environmentId:'env',dirty:false,canChangeSource:true,loading:false};
  assert.deepEqual(f.client.getSessionState(),loaded);assert.deepEqual(initial,clean);
  const snapshot=f.client.getSessionState();snapshot.sourceId='changed';snapshot.dirty=true;
  assert.deepEqual(f.client.getSessionState(),loaded);
  f.input('replacementPrompt','Make the coat blue');assert.equal(f.client.getSessionState().dirty,true);assert.equal(f.states.at(-1).dirty,true);
  f.input('replacementPrompt','');assert.equal(f.client.getSessionState().dirty,false);assert.equal(f.states.at(-1).dirty,false);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('opening a new source clears its previous selection, instruction and operation',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(nativeCatalog):null});
  f.click('operation','add');f.input('replacementPrompt','Add a red hat');f.input('scenePrompt','A coat on a sunny street');f.point();
  assert.equal(f.client.getSessionState().dirty,true);
  await f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  assert.deepEqual(f.client.getSessionState(),{hasSource:true,sourceId:'new-source',environmentId:'env',dirty:false,canChangeSource:true,loading:false});
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'');assert.equal(f.root.querySelector('[data-ie-field=scenePrompt]').value,'');
  assert.equal(f.root.querySelector('[data-ie-action=operation][data-value=modify]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.input('replacementPrompt','Turn the coat green');f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.sourceId,'new-source');assert.equal(body.operation,'modify');assert.equal(body.replacementPrompt,'Turn the coat green');assert.equal(body.scenePrompt,undefined);
});

test('session state blocks source changes through pending and tracked jobs without changing when hidden',async t=>{
  let release,pending=true;
  const f=await fixture(t,{selection:false,override:async(url,options,{body})=>{
    if(url.endsWith('/generate'))return new Promise(resolve=>release=resolve);
    if(url.includes('/jobs/'))return json({promptId:'edit1',status:pending?'running':'canceled'});
    if(url.endsWith('/cancel'))pending=false;
    return null;
  }});
  f.point();f.click('generate');await until(()=>release);
  assert.equal(f.client.getSessionState().canChangeSource,false);assert.equal(f.states.at(-1).canChangeSource,false);
  const canvas=f.root.querySelector('[data-ie-canvas]'),blocked=f.client.getSessionState();f.root.hidden=true;f.root.hidden=false;
  assert.deepEqual(f.client.getSessionState(),blocked);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  release(json({promptId:'edit1'},202));await until(()=>f.root.querySelector('[data-ie-action=cancel]')?.disabled===false);
  assert.equal(f.client.getSessionState().canChangeSource,false);assert.equal(f.states.at(-1).canChangeSource,false);
  f.click('cancel');await until(()=>f.client.getSessionState().canChangeSource);
  assert.equal(f.states.at(-1).canChangeSource,true);assert.equal(f.client.getSessionState().dirty,true);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/sources')).length,1);
});

test('uncertain submission state remains blocked until explicit recovery',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>{if(url.endsWith('/generate'))throw new TypeError('Network lost');return null;}});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=resume]'));
  assert.equal(f.client.getSessionState().canChangeSource,false);assert.equal(f.states.at(-1).canChangeSource,false);
  f.root.hidden=true;f.root.hidden=false;assert.equal(f.client.getSessionState().canChangeSource,false);
  f.click('resume');assert.equal(f.client.getSessionState().canChangeSource,true);assert.equal(f.states.at(-1).canChangeSource,true);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
});

test('interrupted source loading releases its read lock and ignores its response after another source opens',async t=>{
  let release;
  const f=await fixture(t,{open:false,override:async(url,options,{body})=>url.endsWith('/sources')&&body.assetId==='interrupted'?new Promise(resolve=>release=resolve):null});
  const opening=f.client.open({environmentId:'env',request:{assetId:'interrupted'}});await until(()=>release);
  const oldRequest=f.calls.find(call=>call.body?.assetId==='interrupted');
  assert.equal(f.client.getSessionState().loading,true);assert.equal(f.client.getSessionState().canChangeSource,false);
  f.client.unmount();
  assert.equal(oldRequest.signal.aborted,true);assert.equal(f.client.getSessionState().loading,false);assert.equal(f.client.getSessionState().canChangeSource,true);
  f.client.mount(f.root);assert.equal(f.states.at(-1).canChangeSource,true);
  assert.equal(await f.client.open({environmentId:'env',request:{assetId:'replacement'}}),true);
  release(json(source('interrupted')));assert.equal(await opening,false);
  assert.equal(f.client.getSessionState().sourceId,'replacement');assert.equal(f.client.getSessionState().loading,false);assert.equal(f.client.getSessionState().canChangeSource,true);
  assert.match(f.root.querySelector('[data-ie-image]').src,/\/replacement\//);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('display coordinates map to integer original pixels and reject letterbox or invalid coordinates',()=>{
  const rect={left:10,top:20,width:200,height:100},image={width:400,height:200};
  assert.deepEqual(imageEditorPoint({clientX:110.4,clientY:70.4},rect,image),{x:200,y:100});
  assert.deepEqual(imageEditorPoint({clientX:210,clientY:120},rect,image),{x:399,y:199});
  assert.equal(imageEditorPoint({clientX:9,clientY:30},rect,image),null);
  assert.equal(imageEditorPoint({clientX:20,clientY:121},rect,image),null);
  assert.equal(imageEditorPoint({clientX:NaN,clientY:50},rect,image),null);
  assert.equal(imageEditorPoint({clientX:20,clientY:50},{...rect,width:0},image),null);
});

test('selection toolbar and persistent creation footer update independently while keeping the image and canvas stable',async t=>{
  const f=await fixture(t,{selection:false,operation:null});
  const toolbar=f.root.querySelector('[data-ie-selection-tools]'),controls=f.root.querySelector('[data-ie-controls]'),footer=f.root.querySelector('.ie-action-footer');
  const canvas=f.root.querySelector('[data-ie-canvas]'),image=f.root.querySelector('[data-ie-image]');
  assert.equal(footer.closest('.ie-settings'),null,'Execution remains outside the settings scroller.');
  assert.ok(footer.parentElement.classList.contains('ie-workspace'),'Execution spans the editor beneath its two panels.');
  assert.ok(toolbar.contains(f.root.querySelector('[data-ie-action=tool]')));assert.ok(footer.contains(f.root.querySelector('[data-ie-action=generate]')));
  assert.equal(controls.contains(f.root.querySelector('[data-ie-action=generate]')),false);assert.equal(controls.contains(f.root.querySelector('[data-ie-action=tool]')),false);
  f.point();const instruction=f.root.querySelector('[data-ie-field=replacementPrompt]');instruction.focus();f.input('replacementPrompt','Make the jacket blue');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);assert.equal(f.root.querySelector('[data-ie-blocker]').textContent,'');
  assert.equal(f.dom.window.document.activeElement,instruction);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-image]'),image);
  f.click('clear');assert.match(footer.querySelector('[data-ie-blocker]').textContent,/Select or paint/);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-image]'),image);
});

test('settings scroll and opened optional sections survive brush actions, English review and method switches',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(nativeCatalog):null});
  const controls=f.root.querySelector('[data-ie-controls]'),canvas=f.root.querySelector('[data-ie-canvas]');
  const detail=key=>f.root.querySelector(`[data-ie-disclosure="${key}"]`);
  for(const key of ['operation-help','reference','scene'])detail(key).open=true;
  detail('memory-details').open=false;controls.scrollTop=145;
  f.click('tool','paint');f.point();
  for(const key of ['operation-help','reference','scene'])assert.equal(detail(key).open,true,key);
  assert.equal(detail('memory-details').open,false);assert.equal(controls.scrollTop,145);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  f.input('replacementPrompt','주전자를 청록색으로 바꿔 주세요');f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));f.click('use-prepared');
  assert.equal(controls.scrollTop,145);assert.equal(detail('scene').open,true);assert.equal(detail('reference').open,true);
  f.click('engine','reference-edit');assert.equal(detail('scene'),null);f.click('engine','native-inpaint');
  assert.equal(detail('scene').open,true);assert.equal(controls.scrollTop,145);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  await f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  assert.equal(detail('scene').open,false);assert.equal(detail('reference').open,false,'a new image starts with optional details closed');
});

test('Korean typing reveals required instruction assistance without disturbing the input focus or canvas',async t=>{
  const f=await fixture(t,{selection:false,operation:null}),field=f.root.querySelector('[data-ie-field=replacementPrompt]'),canvas=f.root.querySelector('[data-ie-canvas]');
  const controls=f.root.querySelector('[data-ie-controls]');controls.scrollTop=92;
  assert.equal(f.root.querySelector('details[data-ie-disclosure="language-help"]').open,false);
  field.focus();f.input('replacementPrompt','Make the light blue');
  assert.equal(f.root.querySelector('details[data-ie-disclosure="language-help"]').open,false);
  f.input('replacementPrompt','빛을 파란색으로 바꿔줘');
  assert.equal(f.root.querySelector('details[data-ie-disclosure="language-help"]'),null);assert.ok(f.root.querySelector('section.ie-language-assist'));
  assert.equal(f.dom.window.document.activeElement,field);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]'),field);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(controls.scrollTop,92);
  assert.match(f.root.querySelector('.ie-action-footer [data-ie-blocker]').textContent,/Select or paint/);
  f.point();assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);assert.equal(f.root.querySelector('.ie-action-footer [data-ie-blocker]').textContent,'');
});

test('a memory blocker keeps its warning visible and reopens safety details even after the user had collapsed them',async t=>{
  const blocked=resourceReading({canGenerate:false,status:'blocked',issues:[{code:'ram_pressure_high',severity:'error',message:'RAM is low.'}]});
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/resources')?json(blocked):url.endsWith('/catalog')?json({...nativeCatalog,resourceAssessment:resourceReading()}):null});
  f.root.querySelector('[data-ie-disclosure="memory-details"]').open=false;f.click('check-resources');
  await until(()=>f.root.querySelector('[data-ie-memory-guide]').dataset.status==='blocked');
  const warning=f.root.querySelector('[data-ie-memory-issue=ram_pressure_high]');
  assert.equal(warning.closest('details'),null);assert.equal(f.root.querySelector('[data-ie-disclosure="memory-details"]').open,true);
  f.root.querySelector('[data-ie-disclosure="memory-details"]').open=false;f.click('tool','paint');
  assert.equal(f.root.querySelector('[data-ie-disclosure="memory-details"]').open,true);assert.equal(f.root.querySelector('.ie-action-footer [data-ie-action=generate]').disabled,true);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('a reference upload reveals the chosen image and respects later collapse across brush and method changes',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(nativeCatalog):null});
  f.root.querySelector('[data-ie-disclosure="reference"]').open=false;
  f.upload(new f.dom.window.File(['reference'],'vase.png',{type:'image/png'}));await until(()=>f.root.querySelector('.ie-reference img'));
  assert.equal(f.root.querySelector('[data-ie-disclosure="reference"]').open,true);
  f.root.querySelector('[data-ie-disclosure="reference"]').open=false;f.click('tool','paint');f.point();
  assert.equal(f.root.querySelector('[data-ie-disclosure="reference"]').open,false);assert.ok(f.root.querySelector('.ie-reference img'));
  f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-disclosure="reference"]').open,false);assert.ok(f.root.querySelector('.ie-reference img'));
});

test('progress and cancellation stay in the persistent footer while an owned generation is running',async t=>{
  let pending=true;
  const f=await fixture(t,{selection:false,override:async(url,options,{body})=>{
    if(url.endsWith('/cancel')){pending=false;return null;}
    if(url.includes('/jobs/')&&pending)return json({promptId:'edit1',status:'running',progress:{percent:25,node:{value:1,max:4}}});
    return null;
  }});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=cancel]'));
  const footer=f.root.querySelector('.ie-action-footer');
  assert.ok(footer.contains(f.root.querySelector('[data-ie-action=cancel]')));assert.equal(footer.querySelector('[data-composer-progress]:not([hidden]) progress').value,1);assert.equal(footer.querySelector('[data-composer-progress]:not([hidden]) progress').max,4);
  assert.equal(f.root.querySelector('[data-ie-action=tool]').disabled,true);assert.equal(footer.querySelector('[data-ie-action=generate]').disabled,true);
  f.click('cancel');await until(()=>f.root.textContent.includes('The job was canceled.'));
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/cancel')).body,{promptId:'edit1'});assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  assert.equal(f.root.querySelector('[data-ie-action=cancel]'),null);assert.match(footer.querySelector('[role=alert]').textContent,/canceled/);assert.equal(f.root.querySelector('[data-ie-action=tool][data-value=paint]').disabled,false);
});

test('a completed candidate replaces footer creation with review actions without adding them to the settings scroll',async t=>{
  const f=await fixture(t,{selection:false});f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const footer=f.root.querySelector('.ie-action-footer'),controls=f.root.querySelector('[data-ie-controls]');
  for(const action of ['compare','apply','retry','discard'])assert.ok(footer.contains(f.root.querySelector(`[data-ie-action="${action}"]`)),action);
  assert.equal(controls.querySelector('[data-ie-action=apply]'),null);assert.ok(footer.querySelector('a[download]'));
  assert.equal(footer.querySelector('[data-ie-action=generate]').parentElement.hidden,true);assert.equal(footer.querySelector('[data-ie-action=generate]').disabled,true);
  f.click('discard');assert.equal(footer.querySelector('[data-ie-action=generate]').parentElement.hidden,false);assert.equal(footer.querySelector('[data-ie-action=generate]').disabled,false);
});

test('Korean Create edit prepares once, preserves the authored request and continues without a confirmation click',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point();f.input('replacementPrompt','주전자를 청록색으로 바꿔 주세요');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'주전자를 청록색으로 바꿔 주세요');
  assert.equal(f.root.querySelector('[data-ie-prepared=replacementPrompt]').readOnly,false);
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.replacementPrompt,'주전자를 청록색으로 바꿔 주세요');assert.equal(body.preparedId,'prepared1');
  const prepares=f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare'));assert.equal(prepares.length,1);assert.equal(prepares[0].body.sourceId,'source1');assert.ok(prepares[0].body.maskDataUrl);assert.equal(prepares[0].body.engine,'reference-edit');
});

test('English instructions keep exact quoted Korean lettering without forcing translation while Korean commands still need it',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point();
  for(const literal of ['"안녕하세요"','“안녕하세요”','‘안녕하세요’',"'안녕하세요'"]){
    f.input('replacementPrompt',`Add a small sign reading ${literal}`);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  }
  const instruction='Add a small sign reading "안녕하세요"';f.input('replacementPrompt',instruction);f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.replacementPrompt,instruction);assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.preparedId,undefined);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,0);
  f.click('discard');f.input('replacementPrompt','"안녕하세요"라는 문구가 적힌 작은 표지판을 추가해 주세요');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);assert.equal(f.root.querySelector('[data-ie-blocker]').textContent,'');
  assert.equal(f.root.querySelector('[data-ie-field=manualReplacementPrompt]').maxLength,8000);
});

test('editing original text or changing the operation invalidates reviewed English without disturbing the selected area',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point();f.input('replacementPrompt','주전자를 청록색으로');
  const canvas=f.root.querySelector('[data-ie-canvas]');f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));f.click('use-prepared');
  const field=f.root.querySelector('[data-ie-field=replacementPrompt]');field.focus();f.input('replacementPrompt','주전자를 붉은색으로');
  assert.equal(f.root.querySelector('[data-ie-prepared-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  assert.equal(f.dom.window.document.activeElement,field);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));f.click('use-prepared');f.click('operation','add');
  assert.equal(f.root.querySelector('[data-ie-prepared-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'주전자를 붉은색으로');
});

test('Fun Union removal prepares the Korean empty-background description and a method switch invalidates it',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json(nativeCatalog):null});
  f.point();f.input('scenePrompt','햇빛이 드는 빈 나무 테이블');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared=scenePrompt]'));f.click('use-prepared');
  assert.equal(f.root.querySelector('[data-ie-field=scenePrompt]').value,'햇빛이 드는 빈 나무 테이블');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-prepared-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('engine','native-inpaint');f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared=scenePrompt]'));f.click('use-prepared');f.click('generate');
  await until(()=>f.root.querySelector('[data-ie-action=apply]'));const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.operation,'remove');assert.equal(body.replacementPrompt,'');assert.equal(body.scenePrompt,'햇빛이 드는 빈 나무 테이블');assert.equal(body.preparedId,'prepared1');
});

test('unavailable local AI permits reviewed manual English while keeping the Korean original',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/prompt-assist/status')?json({available:false,reason:'No installed local model.',manualAvailable:true}):null});
  f.point();f.input('replacementPrompt','주전자를 청록색으로');
  assert.equal(f.root.querySelector('[data-ie-action=prepare-english]').disabled,true);assert.match(f.root.querySelector('[data-ie-preparation-unavailable]').textContent,/No installed local model/);
  f.input('manualReplacementPrompt','A glossy turquoise ceramic teapot');f.click('prepare-manual');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));
  assert.equal(f.root.querySelector('[data-ie-prepared=replacementPrompt]').value,'A glossy turquoise ceramic teapot');
  f.click('use-prepared');f.input('manualReplacementPrompt','A matte turquoise teapot');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false,'Create edit can register the changed manual English without another AI call');
  f.click('prepare-manual');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));f.click('use-prepared');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.replacementPrompt,'주전자를 청록색으로');
  assert.ok(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).every(call=>call.body.mode==='manual'));
});

test('failed English preparation never falls back to submitting Korean or retries on its own',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/prompt-assist/prepare')?json({error:{message:'Local translation failed'}},503):null});
  f.point();f.input('replacementPrompt','주전자를 청록색으로');f.click('prepare-english');await until(()=>f.root.textContent.includes('Local translation failed'));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);assert.equal(f.root.querySelector('[data-ie-prepared-preview]'),null);
  await pause(25);assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('a late prepared-English response cannot enter a new source and preparation locks GPU submission',async t=>{
  let release;
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/prompt-assist/prepare')?new Promise(resolve=>release=resolve):null});
  f.point();f.input('replacementPrompt','주전자를 청록색으로');f.click('prepare-english');await until(()=>release);
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').disabled,true);
  const pending=f.calls.find(call=>call.url.endsWith('/prompt-assist/prepare'));await f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  release(json({preparedId:'late',prepared:{replacementPrompt:'A late result',scenePrompt:''}}));await pause(20);
  assert.equal(pending.signal.aborted,true);assert.equal(f.root.querySelector('[data-ie-prepared-preview]'),null);assert.match(f.root.querySelector('[data-ie-source-name]').textContent,/new-source/);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('current high VRAM is a visible caution and generation checks fresh resources without unloading cached models',async t=>{
  const assessment=resourceReading({status:'caution',issues:[{code:'vram_pressure',severity:'warning',message:'High cached GPU usage.'}]});
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({...nativeCatalog,resourceAssessment:assessment}):url.endsWith('/resources')?json(assessment):null});
  assert.equal(f.root.querySelector('[data-ie-memory-guide]').dataset.status,'caution');assert.match(f.root.textContent,/fixed minimum VRAM/);assert.match(f.root.textContent,/File size is not peak VRAM/);
  assert.match(f.root.querySelector('.ie-memory-readings').textContent,/4.0 GiB free \/ 12.0 GiB/);f.point();assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.ok(f.calls.findIndex(call=>call.url.endsWith('/resources'))<f.calls.findIndex(call=>call.url.endsWith('/generate')));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/memory/release')).length,0);
});

test('a fresh memory blocker stops before GPU submission and checking again can recover',async t=>{
  let blocked=true;
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/resources')?json(resourceReading(blocked?{canGenerate:false,status:'blocked',issues:[{code:'ram_pressure_high',severity:'error',message:'RAM is low.'}]}:{})):null});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-memory-guide]').dataset.status==='blocked');
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-ie-memory-issue=ram_pressure_high]').textContent,/critically low/);
  blocked=false;f.click('check-resources');await until(()=>!f.root.querySelector('[data-ie-action=generate]').disabled);f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,3);
});

test('a failed memory request keeps the original and never starts or retries generation',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/resources')?json({error:{message:'Memory sampler disconnected'}},503):null});
  f.point();f.click('generate');await until(()=>f.root.textContent.includes('Memory sampler disconnected'));
  await pause(20);assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);assert.match(f.root.querySelector('[data-ie-image]').src,/source1/);
});

test('memory checking locks duplicate creation and unknown readings remain explicitly unverified',async t=>{
  let release;
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/resources')?new Promise(resolve=>release=resolve):null});
  f.point();f.click('generate');await until(()=>release);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);f.click('generate');
  const assessment=resourceReading({status:'unknown',issues:[{code:'resource_data_unknown',severity:'warning',message:'No current reading.'}],hardware:{ram:{totalBytes:64*1024**3,freeBytes:32*1024**3,fresh:false},gpu:null}});
  release(json(assessment));await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,1);
  assert.match(f.root.querySelector('[data-ie-memory-status]').textContent,/could not be fully checked/);assert.match(f.root.querySelector('.ie-memory-readings').textContent,/out of date/);
});

test('manual model release uses the existing idle-checked endpoint and refreshes resources without creating an edit',async t=>{
  const f=await fixture(t,{selection:false});f.point();f.click('release-models');await until(()=>f.calls.some(call=>call.url.endsWith('/resources')));
  await until(()=>!f.root.querySelector('[data-ie-action=release-models]').disabled);
  assert.deepEqual(f.calls.find(call=>call.url.endsWith('/memory/release')).body,{});assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  assert.match(f.root.textContent,/next edit reloads/);assert.ok(f.calls.findIndex(call=>call.url.endsWith('/memory/release'))<f.calls.findIndex(call=>call.url.endsWith('/resources')));
});

test('model release waits for asynchronous unload before refreshing readings and keeps controls busy until then',async t=>{
  let unloaded=false,acknowledged=false;
  const high=resourceReading({status:'caution',issues:[{code:'vram_pressure',severity:'warning',message:'High usage'}]});
  const low=resourceReading({hardware:{...high.hardware,gpu:{...high.hardware.gpu,freeBytes:11*1024**3}}});
  const f=await fixture(t,{selection:false,releaseRefreshMs:70,override:async url=>{
    if(url.endsWith('/catalog'))return json({...nativeCatalog,resourceAssessment:high});
    if(url.endsWith('/memory/release')){acknowledged=true;setTimeout(()=>{unloaded=true;},30);return json({requested:true});}
    if(url.endsWith('/resources'))return json(unloaded?low:high);
    return null;
  }});
  assert.equal(f.root.querySelector('[data-ie-memory-guide]').dataset.status,'caution');
  f.click('release-models');await until(()=>acknowledged);await pause(10);
  assert.equal(f.root.querySelector('[data-ie-action=release-models]').disabled,true);assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,0);
  await until(()=>!f.root.querySelector('[data-ie-action=release-models]').disabled);
  assert.equal(f.root.querySelector('[data-ie-memory-guide]').dataset.status,'ready');assert.match(f.root.querySelector('.ie-memory-readings').textContent,/11.0 GiB free \/ 12.0 GiB/);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,1);assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
});

test('navigation cancels the delayed release refresh and does not request memory for an unmounted editor',async t=>{
  const f=await fixture(t,{selection:false,releaseRefreshMs:70});f.click('release-models');
  await until(()=>f.calls.some(call=>call.url.endsWith('/memory/release')));f.client.unmount();await pause(100);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/resources')).length,0);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/memory/release')).length,1);
});

test('Modify is the default and creation explains both missing area and missing instruction',async t=>{
  const f=await fixture(t,{selection:false,operation:null});
  assert.equal(f.root.querySelector('[data-ie-action=operation][data-value=modify]').getAttribute('aria-pressed'),'true');
  assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/Select or paint/);
  f.click('select-all');assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/Describe the change/);
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.input('replacementPrompt','Make the light blue while keeping the same composition');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.operation,'modify');assert.equal(body.replacementPrompt,'Make the light blue while keeping the same composition');
  assert.ok(f.canvas.snapshots.get(body.maskDataUrl).pixels.every(value=>value===255),'whole-image edit submits an opaque white original-size mask');
});

test('Modify, Add and Remove share manual text and keep selected points and masks',async t=>{
  const f=await fixture(t,{operation:null});f.point();await until(()=>f.root.querySelectorAll('.ie-point').length===1);
  const canvas=f.root.querySelector('[data-ie-canvas]');f.input('replacementPrompt','A blue porcelain vase');
  f.click('operation','add');assert.match(f.root.textContent,/new content should appear/);
  f.click('operation','remove');assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A blue porcelain vase');
  f.click('operation','modify');assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A blue porcelain vase');
  f.click('operation','add');assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelectorAll('.ie-point').length,1);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.operation,'add');assert.equal(body.maskId,'mask1');
});

test('Union Modify and Add explain the finished appearance in the main input while preserving manual text',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.input('replacementPrompt','My manually written edit');f.click('engine','native-inpaint');
  const label=()=>f.root.querySelector('[data-ie-field=replacementPrompt]').closest('label').textContent;
  assert.match(label(),/Describe the finished area/);assert.match(f.root.querySelector('[data-ie-field=replacementPrompt]').placeholder,/A blue fabric jacket/);
  assert.match(f.root.textContent,/how the selected area should look after editing/);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'My manually written edit');
  f.click('operation','add');assert.match(label(),/new content in this scene/);assert.match(f.root.textContent,/as it should appear in the image/);
  assert.match(f.root.querySelector('[data-ie-field=replacementPrompt]').placeholder,/lit by the nearby window/);
  f.click('engine','reference-edit');assert.match(label(),/What should appear here/);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'My manually written edit');
});

test('whole-image Union edits explain missing original context and need an explicit Reference choice',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.input('replacementPrompt','A scene in soft blue light');f.click('engine','native-inpaint');f.input('scenePrompt','The same window, wooden table and room');f.click('select-all');
  assert.ok(f.root.querySelector('[data-ie-whole-image-conflict]'));assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/hides all original scene content/);
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'native-inpaint');
  f.click('generate');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  f.click('operation','remove');assert.ok(f.root.querySelector('[data-ie-whole-image-conflict]'));assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.click('operation','modify');f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-whole-image-conflict]'),null);
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'A scene in soft blue light');assert.equal(f.root.querySelector('[data-ie-action=select-all]').getAttribute('aria-pressed'),'true');
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.engine,'reference-edit');assert.equal(body.scenePrompt,'The same window, wooden table and room');
  assert.ok(f.canvas.snapshots.get(body.maskDataUrl).pixels.every(value=>value===255));
});

test('undoing whole-image selection re-enables the chosen Union for the previous local area',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.point();f.input('replacementPrompt','A blue fabric jacket');f.click('engine','native-inpaint');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('select-all');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);f.click('undo-selection');
  await until(()=>!f.root.querySelector('[data-ie-action=generate]').disabled);assert.equal(f.root.querySelector('[data-ie-whole-image-conflict]'),null);assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'native-inpaint');
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.engine,'native-inpaint');assert.ok(f.canvas.snapshots.get(body.maskDataUrl).pixels.some((value,index)=>index%4===0&&value===0));
});

test('whole-image selection is undoable and locked while an owned edit is running',async t=>{
  let pending=true;
  const f=await fixture(t,{selection:false,override:async url=>url.includes('/jobs/')&&pending?json({promptId:'edit1',status:'running'}):null});
  f.point();f.click('select-all');assert.match(f.root.textContent,/All parts may change/);
  f.click('undo-selection');await until(()=>f.root.querySelector('[data-ie-action=select-all]').getAttribute('aria-pressed')==='false');
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=cancel]'));
  assert.equal(f.root.querySelector('[data-ie-action=select-all]').disabled,true);
  const pixels=f.canvas.snapshots.get(f.calls.find(call=>call.url.endsWith('/generate')).body.maskDataUrl).pixels;
  assert.ok(pixels.some((value,index)=>index%4===0&&value===0));assert.ok(pixels.some((value,index)=>index%4===0&&value===255));
  pending=false;f.click('cancel');await until(()=>f.root.textContent.includes('canceled'));
});

test('reference upload uses a separate source and blocks Union until the user explicitly chooses Reference edit',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.click('select-all');f.input('replacementPrompt','Add a vase inspired by the reference');f.click('engine','native-inpaint');
  f.upload(new f.dom.window.File(['reference-bytes'],'vase.png',{type:'image/png'}));
  await until(()=>f.root.querySelector('.ie-reference img'));
  assert.ok(f.root.querySelector('[data-ie-reference-conflict]'));assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'native-inpaint');
  const upload=f.calls.find(call=>call.url.endsWith('/sources')&&call.body.imageDataUrl);assert.match(upload.body.imageDataUrl,/^data:image\/png;base64,/);assert.equal(upload.body.name,'vase.png');
  f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-reference-conflict]'),null);f.click('generate');
  await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.sourceId,'source1');assert.equal(body.referenceSourceId,'reference1');assert.equal(body.engine,'reference-edit');
});

test('reference and scene text survive operation switches and removal omits the target reference',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.point();f.input('replacementPrompt','Change the table color');f.upload(new f.dom.window.File(['ref'],'ref.webp',{type:'image/webp'}));
  await until(()=>f.root.querySelector('.ie-reference img'));f.click('engine','native-inpaint');f.input('scenePrompt','An empty wooden tabletop in warm sunlight');
  f.click('operation','remove');assert.equal(f.root.querySelector('[data-ie-reference-conflict]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('operation','add');assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Change the table color');assert.ok(f.root.querySelector('.ie-reference img'));
  f.click('engine','reference-edit');f.click('engine','native-inpaint');assert.equal(f.root.querySelector('[data-ie-field=scenePrompt]').value,'An empty wooden tabletop in warm sunlight');
  f.click('operation','remove');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;assert.equal(body.operation,'remove');assert.equal(body.referenceSourceId,undefined);assert.equal(body.scenePrompt,'An empty wooden tabletop in warm sunlight');
});

test('removing a reference keeps the edit instruction and selected area',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point();f.input('replacementPrompt','Repair the jacket');
  f.upload(new f.dom.window.File(['ref'],'ref.jpg',{type:'image/jpeg'}));await until(()=>f.root.querySelector('.ie-reference img'));
  f.click('remove-reference');assert.equal(f.root.querySelector('.ie-reference img'),null);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Repair the jacket');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.referenceSourceId,undefined);
});

test('oversized or unsupported reference images give an actionable error without upload',async t=>{
  const f=await fixture(t,{selection:false,operation:null});
  f.upload(new f.dom.window.File(['svg'],'ref.svg',{type:'image/svg+xml'}));assert.match(f.root.textContent,/still PNG, JPEG, WebP or AVIF/);
  const tooLarge=new f.dom.window.File(['tiny'],'large.png',{type:'image/png'});Object.defineProperty(tooLarge,'size',{value:10*1024*1024+1});f.upload(tooLarge);
  assert.match(f.root.textContent,/10 MiB/);assert.equal(f.calls.filter(call=>call.body?.imageDataUrl).length,0);
});

test('upload locks editing and an old reference response cannot enter a newly opened source',async t=>{
  let release;
  const f=await fixture(t,{selection:false,operation:null,override:async(url,options,{body})=>url.endsWith('/sources')&&body.imageDataUrl?new Promise(resolve=>release=resolve):null});
  f.upload(new f.dom.window.File(['ref'],'ref.png',{type:'image/png'}));await until(()=>release);
  assert.equal(f.root.querySelector('[data-ie-action=operation][data-value=remove]').disabled,true);assert.equal(f.root.querySelector('[data-ie-action=select-all]').disabled,true);
  const call=f.calls.find(call=>call.body?.imageDataUrl);await f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  release(json(source('late-reference')));await pause(25);assert.equal(call.signal.aborted,true);assert.equal(f.root.querySelector('.ie-reference img'),null);
  assert.match(f.root.querySelector('[data-ie-source-name]').textContent,/new-source/);
});

test('malformed reference responses do not replace the source or mask',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async(url,options,{body})=>url.endsWith('/sources')&&body.imageDataUrl?json({...source('bad'),url:'https://outside.example/ref.png'}):null});
  f.point();f.input('replacementPrompt','Repair the jacket');f.upload(new f.dom.window.File(['ref'],'ref.png',{type:'image/png'}));await until(()=>f.root.textContent.includes('source image response is incomplete'));
  assert.equal(f.root.querySelector('.ie-reference img'),null);assert.match(f.root.querySelector('[data-ie-source-name]').textContent,/source1/);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
});

test('click selection uses cumulative include/exclude source pixels, stable canvas and undo',async t=>{
  const f=await fixture(t),canvas=f.root.querySelector('canvas');
  f.click('tool','exclude');f.point();assert.equal(f.calls.filter(c=>c.url.endsWith('/segment')).length,0);assert.match(f.root.textContent,/Select an object with Select/);
  f.click('tool','include');f.point();await until(()=>!f.root.querySelector('[data-ie-action=generate]').disabled);
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/segment')).body,{sourceId:'source1',points:[{x:40,y:20,label:1}]});
  f.click('tool','exclude');f.point(130,80);await until(()=>f.root.querySelectorAll('.ie-point').length===2);
  assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/segment')).at(-1).body.points,[{x:40,y:20,label:1},{x:60,y:30,label:0}]);
  assert.equal(f.root.querySelector('canvas'),canvas);
  f.click('undo-selection');await until(()=>f.root.querySelectorAll('.ie-point').length===1);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(c=>c.url.endsWith('/generate')).body.maskId,'mask1');
});

test('failed point attempts do not become committed selection points',async t=>{
  let failed=true;
  const f=await fixture(t,{override:async url=>url.endsWith('/segment')&&failed?json({error:{message:'Selection failed'}},409):null});
  f.point(30,40);await until(()=>f.root.textContent.includes('Selection failed'));assert.equal(f.root.querySelectorAll('.ie-point').length,0);
  failed=false;f.point(90,60);await until(()=>f.root.querySelectorAll('.ie-point').length===1);
  assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/segment')).at(-1).body.points,[{x:40,y:20,label:1}]);
});

test('brush is usable without SAM and submits opaque full-size PNG with black keep and white change',async t=>{
  const f=await fixture(t,{selection:false});assert.equal(f.root.querySelector('[data-value=include]').disabled,true);assert.equal(f.root.querySelector('[data-value=paint]').disabled,false);
  f.point();f.click('operation','modify');const field=f.root.querySelector('textarea');field.value='A blue porcelain vase';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(c=>c.url.endsWith('/generate')).body,snapshot=f.canvas.snapshots.get(body.maskDataUrl);
  assert.equal(body.sourceId,'source1');assert.equal(body.operation,'modify');assert.equal(body.replacementPrompt,'A blue porcelain vase');assert.equal(body.maskId,undefined);
  assert.equal(snapshot.width,80);assert.equal(snapshot.height,40);assert.ok(snapshot.pixels.every((v,i)=>i%4!==3||v===255));
  assert.ok(snapshot.pixels.some((v,i)=>i%4===0&&v===255));assert.ok(snapshot.pixels.some((v,i)=>i%4===0&&v===0));
});

test('overlapping brush strokes finish with uniform translucent selection instead of hiding the image',async t=>{
  const f=await fixture(t,{selection:false});f.point();f.point();f.point(92,62);
  const overlay=f.canvas.context(f.root.querySelector('[data-ie-canvas]')).getImageData().data;
  assert.ok(overlay.some((value,index)=>index%4===3&&value===117));
  assert.ok(overlay.every((value,index)=>index%4!==3||value<=117));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('tool','erase');f.point();f.point(92,62);
  const cleared=f.canvas.context(f.root.querySelector('[data-ie-canvas]')).getImageData().data;
  assert.ok(cleared.every((value,index)=>index%4!==3||value===0));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
});

test('missing edit engine explains setup while area drawing stays available',async t=>{
  const f=await fixture(t,{selection:false,editing:false});f.point();assert.match(f.root.textContent,/Qwen 2.1 is missing/);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.root.querySelector('[data-ie-action=hub][data-value=selection]').click();
  assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=sam3-selection&returnTo=composer%2Fimage']);
  f.root.querySelector('[data-ie-action=hub]:not([data-value])').click();
  assert.deepEqual(f.moves.at(-1),['comfy','model-hub?environmentId=env&bundle=qwen-image-2.1&returnTo=composer%2Fimage']);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
});

test('an available preferred Union is chosen for a new source and the selected method is submitted',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,engine:'reference-edit',preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  assert.equal(f.root.querySelector('[data-ie-action=engine][data-value=native-inpaint]').getAttribute('aria-pressed'),'true');
  assert.match(f.root.querySelector('[data-ie-engine]').textContent,/Mask-guided editing/);
  assert.equal(f.root.querySelector('[data-ie-native-status]'),null);
  f.point();assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.operation,'remove');
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'native-inpaint');
  assert.ok([...f.root.querySelectorAll('[data-ie-action=engine]')].every(button=>button.disabled),'result review locks editing method');
});

test('older catalogs without a preferred engine preserve the Reference default despite installed Union',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,engine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'reference-edit');f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'reference-edit');
});

test('an unavailable preferred Union starts Reference without trying the missing branch',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:false}}}):null});
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'reference-edit');f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'reference-edit');
});

test('manual Reference choice survives catalog refresh, retry and continuing with the accepted result',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.click('engine','reference-edit');f.click('refresh');await until(()=>f.calls.filter(call=>call.url.endsWith('/catalog')).length===2);await pause(10);
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'reference-edit');f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  f.click('retry');await until(()=>f.calls.filter(call=>call.url.endsWith('/generate')).length===2&&f.root.querySelector('[data-ie-action=apply]'));
  f.click('apply');assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'reference-edit');f.point();f.click('generate');await until(()=>f.calls.filter(call=>call.url.endsWith('/generate')).length===3&&f.root.querySelector('[data-ie-action=apply]'));
  assert.ok(f.calls.filter(call=>call.url.endsWith('/generate')).every(call=>call.body.engine==='reference-edit'));
});

test('a working reference editor needs no Union setup prompt or single-choice selector',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,engine:'reference-edit',nativeInpaint:{available:false,reasonCode:'missing_model',reason:'Official Union file is not installed.'}}}):null});
  assert.match(f.root.querySelector('[data-ie-engine]').textContent,/Reference-guided editing/);
  assert.equal(f.root.querySelector('[data-ie-native-status]'),null);
  assert.equal(f.root.querySelector('[data-ie-action=engine]'),null);
  f.point();assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'reference-edit');
});

test('switching method preserves selected points, source mask and replacement text',async t=>{
  const f=await fixture(t,{override:async url=>url.endsWith('/catalog')?json({selection:{available:true},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  const canvas=f.root.querySelector('[data-ie-canvas]');f.point();await until(()=>f.root.querySelectorAll('.ie-point').length===1);
  f.click('operation','modify');const field=f.root.querySelector('textarea');field.value='A blue porcelain vase';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('engine','native-inpaint');f.click('engine','reference-edit');
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);
  assert.equal(f.root.querySelectorAll('.ie-point').length,1);
  assert.equal(f.root.querySelector('textarea').value,'A blue porcelain vase');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(call=>call.url.endsWith('/generate')).body;
  assert.equal(body.maskId,'mask1');assert.equal(body.engine,'reference-edit');assert.equal(body.replacementPrompt,'A blue porcelain vase');
});

test('a selected Union becoming unavailable blocks submission without silently changing the method',async t=>{
  let available=true;
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,engine:'reference-edit',preferredEngine:available?'native-inpaint':'reference-edit',nativeInpaint:{available,reason:available?'':'Fun Union file is no longer available. Choose Reference edit or check availability.'}}}):null});
  f.point();f.click('engine','native-inpaint');available=false;f.click('refresh');
  await until(()=>f.root.querySelector('[data-ie-native-status]'));
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'native-inpaint');
  assert.equal(f.root.querySelector('[data-ie-action=engine][data-value=native-inpaint]').getAttribute('aria-pressed'),'true');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-ie-native-status]').textContent,/Choose Reference edit/);
  f.click('generate');assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).length,0);
  f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-native-status]'),null);
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'reference-edit');
});

test('the chosen engine survives retry and accepted edits while a new source applies the catalog preference',async t=>{
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/catalog')?json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}}):null});
  f.point();f.click('engine','native-inpaint');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  f.click('retry');await until(()=>f.calls.filter(call=>call.url.endsWith('/generate')).length===2&&f.root.querySelector('[data-ie-action=apply]'));
  f.click('apply');f.point();f.click('generate');await until(()=>f.calls.filter(call=>call.url.endsWith('/generate')).length===3&&f.root.querySelector('[data-ie-action=apply]'));
  assert.ok(f.calls.filter(call=>call.url.endsWith('/generate')).every(call=>call.body.engine==='native-inpaint'));
  f.click('discard');f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'reference-edit');
  await f.client.open({environmentId:'env',request:{assetId:'new-source'}});
  assert.equal(f.root.querySelector('[data-ie-engine]').dataset.ieEngine,'native-inpaint');
  f.click('operation','remove');
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/generate')).at(-1).body.engine,'native-inpaint');
});

test('running and uncertain submissions lock method switching',async t=>{
  let fail=false;
  const f=await fixture(t,{selection:false,override:async(url,options,{jobs})=>{
    if(url.endsWith('/catalog'))return json({selection:{available:false},editing:{available:true,preferredEngine:'native-inpaint',nativeInpaint:{available:true}}});
    if(url.endsWith('/generate')&&fail)throw new TypeError('Network lost');
    if(url.includes('/jobs/'))return json({...jobs.get(url.split('/').at(-1)),status:'running'});
    return null;
  }});
  f.point();f.click('engine','native-inpaint');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=cancel]'));
  assert.ok([...f.root.querySelectorAll('[data-ie-action=engine]')].every(button=>button.disabled));
  f.click('engine','reference-edit');assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.engine,'native-inpaint');
  await f.client.open({environmentId:'env',request:{assetId:'second-source'}});fail=true;
  f.click('operation','remove');
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=resume]'));
  assert.ok([...f.root.querySelectorAll('[data-ie-action=engine]')].every(button=>button.disabled));
});

test('candidate comparison, apply and undo keep immutable sources and saved result download',async t=>{
  const f=await fixture(t,{selection:false});f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.match(f.root.querySelector('[data-ie-image]').src,/result1/);assert.match(f.root.querySelector('a[download]').href,/result1/);
  f.click('compare');assert.match(f.root.querySelector('[data-ie-image]').src,/source1/);f.click('compare');assert.match(f.root.querySelector('[data-ie-image]').src,/result1/);
  f.click('apply');assert.equal(f.root.querySelector('[data-ie-action=apply]'),null);assert.match(f.root.querySelector('[data-ie-image]').src,/result1/);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).at(-1).body.sourceId,'result1');
  f.click('discard');f.click('undo-accepted');assert.match(f.root.querySelector('[data-ie-image]').src,/source1/);
  assert.equal(f.calls.filter(c=>/delete|remove/.test(c.url)).length,0);
});

test('result downloads use the owned original output with metadata and reject unsafe download URLs',async t=>{
  let downloadUrl='/api/comfy/environments/env/output?promptId=edit1&index=1';
  const f=await fixture(t,{selection:false,override:async url=>url.includes('/jobs/')?json({promptId:url.split('/').at(-1),status:'complete',result:{...source('result1'),downloadUrl}}):null});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.root.querySelector('a[download]').getAttribute('href'),downloadUrl);assert.match(f.root.querySelector('[data-ie-image]').src,/image\/edit\/sources\/result1\/file$/);
  downloadUrl='https://untrusted.example/download';f.click('retry');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.root.querySelector('a[download]').getAttribute('href'),source('result1').url);
});

test('stale source fetch and stale decoded mask never overwrite a later image',async t=>{
  let sourceRelease,maskRelease,oldSignal;
  const f=await fixture(t,{open:false,override:async(url,options,{body})=>{
    if(url.endsWith('/sources')&&body.assetId==='old'){oldSignal=options.signal;return new Promise(resolve=>sourceRelease=resolve);}return null;
  },loadBitmap:async()=>new Promise(resolve=>maskRelease=resolve)});
  const first=f.client.open({environmentId:'env',request:{assetId:'old'}});await until(()=>sourceRelease);
  await f.client.open({environmentId:'env',request:{assetId:'new'}});sourceRelease(json(source('old')));await first;
  assert.equal(oldSignal.aborted,true);assert.match(f.root.querySelector('[data-ie-image]').src,/\/new\//);
  f.point();await until(()=>maskRelease);await f.client.open({environmentId:'env',request:{assetId:'newer'}});maskRelease({});await pause(25);
  assert.match(f.root.querySelector('[data-ie-image]').src,/\/newer\//);assert.equal(f.root.querySelectorAll('.ie-point').length,0);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
});

test('polling errors lock selection until owned job recheck or cancel',async t=>{
  let failPoll=true;
  const f=await fixture(t,{selection:false,override:async(url,options,{jobs})=>{
    if(url.includes('/jobs/')&&failPoll)return json({error:{message:'Connection lost'}},503);return null;
  }});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=check-job]'));
  assert.equal(f.root.querySelector('[data-value=paint]').disabled,true);f.point();assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,1);
  failPoll=false;f.click('cancel');await until(()=>f.root.textContent.includes('The job was canceled'));
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/cancel')).body,{promptId:'edit1'});assert.equal(f.root.querySelector('[data-value=paint]').disabled,false);
});

test('uncertain submissions need explicit recovery and never retry automatically',async t=>{
  let fail=true;
  const f=await fixture(t,{selection:false,override:async url=>{if(url.endsWith('/generate')&&fail)throw new TypeError('Network lost');return null;}});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=resume]'));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.match(f.root.textContent,/may still be running/);f.click('workspace');assert.deepEqual(f.moves.at(-1),['comfy','workspace']);
  fail=false;f.click('resume');assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,1);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
});

test('navigation aborts polling but retains the job and mask; remount resumes without another submission',async t=>{
  let pending=true;
  const f=await fixture(t,{selection:false,override:async url=>url.includes('/jobs/')&&pending?json({promptId:'edit1',status:'running'}):null});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-composer-progress]:not([hidden]) progress'));await pause(10);f.client.unmount();
  assert.equal(f.calls.some(c=>c.url.endsWith('/cancel')),false);pending=false;f.client.mount(f.root);await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,1);f.click('discard');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
});

test('navigation during an unconfirmed submission retains uncertainty and ignores its late response',async t=>{
  let release;
  const f=await fixture(t,{selection:false,override:async url=>url.endsWith('/generate')?new Promise(resolve=>release=resolve):null});
  f.point();f.click('generate');await until(()=>release);const submitted=f.calls.find(c=>c.url.endsWith('/generate'));
  f.client.unmount();f.client.mount(f.root);release(json({promptId:'late-job'},202));await pause(25);
  assert.equal(submitted.signal.aborted,true);assert.ok(f.root.querySelector('[data-ie-action=resume]'));assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.equal(f.calls.some(c=>c.url.endsWith('/jobs/late-job')),false);assert.equal(f.calls.some(c=>c.url.endsWith('/cancel')),false);
});

test('completed jobs keep polling until output materialization is ready',async t=>{
  let complete=false;
  const f=await fixture(t,{selection:false,pollMs:10,override:async url=>url.includes('/jobs/')&&!complete?json({promptId:'edit1',status:'complete',outputsFinalized:false}):null});
  f.point();f.click('generate');await until(()=>f.calls.some(c=>c.url.includes('/jobs/')));assert.equal(f.root.querySelector('[data-ie-action=apply]'),null);assert.ok(f.root.querySelector('[data-composer-progress]:not([hidden]) progress'));
  complete=true;await until(()=>f.root.querySelector('[data-ie-action=apply]'));assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,1);
});

test('availability can be refreshed after setup and disconnected editing links to Launcher',async t=>{
  let connected=false;
  const f=await fixture(t,{override:async url=>url.endsWith('/catalog')?json({selection:{available:connected},editing:{available:connected},action:connected?undefined:'openLauncher'}):null});
  assert.equal(f.root.querySelectorAll('[data-ie-action=launcher]').length,1);assert.ok(f.root.querySelector('.ie-action-footer [data-ie-action=launcher]'));
  f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);assert.equal(f.root.querySelector('[data-value=include]').disabled,true);
  connected=true;f.click('refresh');await until(()=>!f.root.querySelector('[data-value=include]').disabled);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/sources')).length,1);
});

test('no registered environment gives a Launcher action without an invalid backend request',async t=>{
  const f=await fixture(t,{open:false});assert.equal(await f.client.open({environmentId:'',request:{assetId:'waiting-image'}}),false);
  assert.match(f.root.textContent,/Register and start ComfyUI/);f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);
  assert.equal(f.root.querySelector('[data-ie-action=refresh]').disabled,true);assert.equal(f.calls.length,0);
});

test('ImageEdit region divider resizes and collapses existing canvas/settings without changing selection or instructions',async t=>{
  const f=await fixture(t,{selection:false,operation:null});
  f.input('replacementPrompt','Make this coat blue');f.point();
  const layout=f.root.querySelector('.ie-layout'),settings=f.root.querySelector('.ie-settings'),canvas=f.root.querySelector('[data-ie-canvas]'),image=f.root.querySelector('[data-ie-image]'),instruction=f.root.querySelector('[data-ie-field=replacementPrompt]'),before=f.client.getSessionState();
  for(const [name,direction] of [['canvas','right'],['settings','left']]){const rail=f.root.querySelector(`[data-ie-region="${name}"] .composer-region-rail`);assert.ok(rail);assert.match(rail.querySelector('img').src,new RegExp(`chevron-${direction}\\.svg$`));assert.ok(rail.querySelector('span').textContent);}
  layout.getBoundingClientRect=()=>({width:1600,height:700});settings.getBoundingClientRect=()=>({width:parseFloat(layout.style.getPropertyValue('--ie-settings-width'))||400,height:700});
  const separator=f.root.querySelector('[data-ie-resize]');assert.equal(separator.getAttribute('role'),'separator');assert.equal(separator.getAttribute('aria-controls'),'ie-settings-content');
  instruction.focus();instruction.setSelectionRange(5,14);separator.dispatchEvent(new f.dom.window.KeyboardEvent('keydown',{key:'ArrowLeft',bubbles:true,cancelable:true}));assert.equal(layout.style.getPropertyValue('--ie-settings-width'),'416px');
  assert.equal(f.dom.window.document.activeElement,instruction);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]'),instruction);assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-image]'),image);assert.deepEqual(f.client.getSessionState(),before);
  f.root.querySelector('.composer-region-collapse[data-value=settings]').click();assert.equal(settings.dataset.collapsed,'true');assert.equal(instruction.closest('[data-ie-region-content]').hidden,true);assert.equal(separator.getAttribute('aria-disabled'),'true');
  assert.equal(layout.style.getPropertyValue('--ie-settings-track'),'var(--composer-collapsed-width,20px)');
  settings.querySelector('.ie-region-rail').click();assert.equal(f.dom.window.document.activeElement,instruction);assert.equal(instruction.selectionStart,5);assert.equal(instruction.selectionEnd,14);assert.equal(instruction.value,'Make this coat blue');
  f.root.querySelector('.composer-region-collapse[data-value=canvas]').click();assert.equal(f.root.querySelector('[data-ie-region=canvas]').dataset.collapsed,'true');assert.equal(canvas.isConnected,true);
  f.root.querySelector('[data-ie-region=canvas] .ie-region-rail').click();assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.deepEqual(f.client.getSessionState(),before);
  separator.dispatchEvent(new f.dom.window.MouseEvent('dblclick',{bubbles:true}));assert.equal(layout.style.getPropertyValue('--ie-settings-width'),'');assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('serialized edit work restores the exact source, painted mask, reference and reviewed instructions without importing or generating',async t=>{
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/catalog')?json(nativeCatalog):null});
  f.input('replacementPrompt','이 재킷을 초록색으로');f.input('scenePrompt','부드러운 방');
  f.click('tool','paint');f.point(35,40);f.input('brushSize','12');
  f.input('manualReplacementPrompt','A green jacket');f.input('manualScenePrompt','A softly lit room');
  f.upload(new f.dom.window.File(['reference'],'reference.png',{type:'image/png'}));await until(()=>f.root.querySelector('[data-ie-reference-conflict]'));
  f.click('prepare-manual');await until(()=>f.root.querySelector('[data-ie-action=use-prepared]'));f.click('use-prepared');
  const saved=JSON.parse(JSON.stringify(f.client.exportState())),pixels=f.canvas.snapshots.get(saved.maskDataUrl).pixels;
  assert.equal(saved.source.id,'source1');assert.equal(saved.reference.id,'reference1');assert.equal(saved.preparedAccepted,true);assert.equal(saved.engine,'native-inpaint');
  assert.ok(saved.maskDataUrl.startsWith('data:image/png;base64,'));assert.equal(saved.source.imageDataUrl,undefined);assert.equal(saved.history,undefined);
  const unchanged=f.client.exportState();assert.equal(unchanged.maskDataUrl,saved.maskDataUrl,'Typing and repeated captures reuse the same encoded mask');unchanged.source.id='mutated';assert.equal(f.client.exportState().source.id,'source1');
  await f.client.open({environmentId:'env',request:{assetId:'other-source'}});
  const callsBefore=f.calls.length;
  assert.equal(await f.client.restoreState(saved),true);
  assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'이 재킷을 초록색으로');assert.equal(f.root.querySelector('[data-ie-field=scenePrompt]').value,'부드러운 방');
  assert.equal(f.root.querySelector('[data-ie-field=brushSize]').value,'12');assert.equal(f.root.querySelector('[data-ie-prepared-preview]')!==null,true);
  const recovered=f.client.exportState();assert.equal(recovered.preparedAccepted,true);assert.deepEqual(recovered.prepared,saved.prepared);assert.equal(recovered.reference.id,'reference1');assert.deepEqual(f.canvas.snapshots.get(recovered.maskDataUrl).pixels,pixels);
  assert.equal(f.calls.slice(callsBefore).some(call=>call.url.endsWith('/sources')||call.url.endsWith('/generate')||call.url.endsWith('/segment')||call.url.endsWith('/prepare')),false);
});

test('edit work recovery retains offline authoring and one saved selection, while reconstructing only owned source URLs',async t=>{
  let offline=false;
  const f=await fixture(t,{selection:false,operation:null,override:async url=>offline&&url.endsWith('/catalog')?json({error:{message:'ComfyUI is offline'}},409):null});f.input('replacementPrompt','Keep this coat');f.point(35,40);
  const saved=f.client.exportState();saved.source.url='https://untrusted.invalid/image.png';saved.candidate={...source('review'),downloadUrl:'/api/comfy/environments/env/image/edit/jobs/existing/download'};saved.accepted=[source('older')];
  const safe=restoreImageEditorDraft({...saved,points:[{x:-1,y:0,label:1},{x:20,y:10,label:1}],unknown:'discard'});
  assert.equal(safe.source.url,source().url);assert.equal(safe.unknown,undefined);assert.deepEqual(safe.points,[{x:20,y:10,label:1}]);assert.equal(safe.accepted[0].id,'older');
  const snapshot=JSON.parse(JSON.stringify(safe));
  offline=true;
  await f.client.restoreState(snapshot);
  assert.ok(f.root.querySelector('[data-ie-action=apply]'));assert.equal(f.root.querySelector('a[download]').getAttribute('href'),saved.candidate.downloadUrl);assert.equal(f.client.exportState().maskDataUrl!==undefined,true);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'Keep this coat');assert.match(f.root.textContent,/ComfyUI is offline/);
  assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});

test('restoring an existing edit job only monitors its owned result and a late restored mask cannot enter another source',async t=>{
  let decode;
  const f=await fixture(t,{selection:false,operation:null,loadBitmap:url=>new Promise(resolve=>decode=()=>resolve({url}))});f.input('replacementPrompt','Saved instruction');f.point(35,40);
  const saved=f.client.exportState(),restoring=f.client.restoreState(saved);await until(()=>decode);
  await f.client.open({environmentId:'env',request:{assetId:'newer'}});decode();assert.equal(await restoring,false);
  assert.equal(f.client.exportState().source.id,'newer');assert.equal(f.client.exportState().maskDataUrl,'');assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'');
  saved.maskDataUrl='';saved.maskId='';saved.hasMask=false;saved.job={promptId:'already-submitted',status:'running'};saved.jobKind='edit';
  f.jobs.set('already-submitted',{promptId:'already-submitted',status:'complete',result:source('existing-result')});const before=f.calls.length;
  assert.equal(await f.client.restoreState(saved),true);await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.root.querySelector('[data-ie-image]').getAttribute('src'),source('existing-result').url);assert.equal(f.client.exportState().source.id,'source1');
  assert.ok(f.calls.slice(before).some(call=>call.url.endsWith('/jobs/already-submitted')));assert.equal(f.calls.slice(before).some(call=>call.url.endsWith('/generate')||call.url.endsWith('/segment')||call.url.endsWith('/sources')),false);
});
const cannyCatalog={...nativeCatalog,structureGuide:{available:true,mode:'canny',thresholdDefaults:{lowThreshold:.1,highThreshold:.2}}};
const guide=(body,id='guide1')=>({id,url:`/api/comfy/environments/env/image/edit/guides/${id}/file`,width:80,height:40,sourceId:body.sourceId,mode:'canny',lowThreshold:body.lowThreshold,highThreshold:body.highThreshold});
const toggle=(f,field)=>{const input=f.root.querySelector(`[data-ie-field="${field}"]`);assert.ok(input,field);input.click();};

async function guideFixture(t,options={}){
  return fixture(t,{selection:false,operation:null,...options,override:async(url,request,state)=>{
    const custom=await options.override?.(url,request,state);if(custom)return custom;
    if(url.endsWith('/catalog'))return json(cannyCatalog);
    if(url.endsWith('/guide')){state.jobs.set('outline1',{promptId:'outline1',purpose:'guide',status:'complete',guide:guide(state.body)});return json({promptId:'outline1'},202);}
    return null;
  }});
}

test('optional Canny uses actual capability, thresholds and owned extracted map; whole-image Union gains structural context',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat with soft folds');f.click('select-all');
  assert.ok(f.root.querySelector('[data-ie-whole-image-conflict]'));
  assert.equal(f.root.querySelector('[data-ie-field=controlStrength]').value,'1');
  toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/guide')).body,{sourceId:'source1',lowThreshold:.1,highThreshold:.2});
  assert.equal(f.root.querySelector('[data-ie-guide-preview]').getAttribute('src'),guide({sourceId:'source1',lowThreshold:.1,highThreshold:.2}).url);
  assert.equal(f.root.querySelector('[data-ie-whole-image-conflict]'),null);
  f.input('controlStrength','.65');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(c=>c.url.endsWith('/generate')).body;
  assert.deepEqual(body.structureGuide,{mode:'canny',guideId:'guide1',lowThreshold:.1,highThreshold:.2});
  assert.equal(body.controlStrength,.65);assert.equal(body.steps,40);assert.equal(body.maskExpansion,3);assert.equal(body.feather,1);assert.equal(body.contextPadding,null);assert.equal(body.seed,undefined);
  assert.equal(f.canvas.snapshots.get(body.maskDataUrl).pixels.every(value=>value===255),true);
  f.click('apply');assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);assert.equal(f.client.exportState().guide,null);
});

test('Remove leaves Canny disabled and unapplied while remembering its current map for Modify',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat');f.point();toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  const remembered=JSON.parse(JSON.stringify(f.client.exportState().guide));f.click('operation','remove');
  assert.match(f.root.querySelector('[data-ie-guide-remove-notice]').textContent,/preserve the object/);
  assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]').disabled,true);assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]').checked,true);
  assert.equal(f.root.querySelector('[data-ie-field=lowThreshold]').disabled,true);assert.equal(f.root.querySelector('[data-ie-field=highThreshold]').disabled,true);
  assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,true);assert.equal(f.root.querySelector('[data-ie-field=controlStrength]').disabled,false);
  assert.match(f.root.querySelector('.ie-guide-preview figcaption').textContent,/not applied to Remove/);assert.equal(f.root.querySelector('[data-ie-guide-status]'),null);
  f.click('extract-guide');toggle(f,'guideEnabled');f.input('lowThreshold','.8');
  assert.equal(f.calls.filter(c=>c.url.endsWith('/guide')).length,1);assert.equal(f.client.exportState().lowThreshold,.1);assert.deepEqual(f.client.exportState().guide,remembered);
  f.input('controlStrength','.8');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const removal=f.calls.find(c=>c.url.endsWith('/generate')).body;assert.equal(removal.operation,'remove');assert.equal(removal.structureGuide,null);assert.equal(removal.controlStrength,.8);
  assert.equal(f.client.exportState().guideEnabled,true);assert.deepEqual(f.client.exportState().guide,remembered);
  f.click('discard');f.click('operation','modify');assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]').disabled,false);assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,false);
  assert.equal(f.root.querySelector('[data-ie-guide-preview]').getAttribute('src'),remembered.url);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.calls.filter(c=>c.url.endsWith('/generate')).length===2);
  assert.deepEqual(f.calls.filter(c=>c.url.endsWith('/generate'))[1].body.structureGuide,{mode:'canny',guideId:remembered.id,lowThreshold:.1,highThreshold:.2});
});

test('Remove does not require a remembered enabled guide or valid unused Canny thresholds',async t=>{
  const f=await guideFixture(t);f.point();toggle(f,'guideEnabled');f.input('lowThreshold','.8');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);f.click('operation','remove');
  assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,true);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const removal=f.calls.find(c=>c.url.endsWith('/generate')).body;assert.equal(removal.structureGuide,null);assert.equal(f.calls.filter(c=>c.url.endsWith('/guide')).length,0);
  assert.equal(f.client.exportState().guideEnabled,true);
  f.click('discard');f.click('operation','modify');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-ie-guide-status]').textContent,/low smaller than high/);
});

test('whole-image Remove cannot use a remembered Canny map to bypass surrounding context',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat');f.click('select-all');toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);f.click('operation','remove');
  const conflict=f.root.querySelector('[data-ie-whole-image-conflict]');assert.ok(conflict);assert.match(conflict.textContent,/Select only the object to remove/);assert.equal(conflict.querySelector('[data-ie-action=engine]'),null);
  assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/surrounding scene/);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.click('generate');assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);f.click('clear');f.point();
  assert.equal(f.root.querySelector('[data-ie-whole-image-conflict]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
});

test('zero Union strength blocks native editing even without a Canny guide',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat');f.point();
  assert.equal(f.root.querySelector('[data-ie-field=controlStrength]').getAttribute('min'),'.05');f.input('controlStrength','0');
  assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/greater than 0/);
  f.click('operation','remove');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);f.click('generate');assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
  f.input('controlStrength','.01');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(c=>c.url.endsWith('/generate')).body.controlStrength,.01);
});

test('missing Canny is visibly unavailable and reference editing omits native-guide controls without fallback',async t=>{
  const f=await guideFixture(t,{override:async url=>url.endsWith('/catalog')?json({...cannyCatalog,structureGuide:{available:false,mode:'canny',reason:'Canny node is missing'}}):null});
  assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]').disabled,true);assert.match(f.root.querySelector('[data-ie-guide-unavailable]').textContent,/Canny node is missing/);
  f.input('replacementPrompt','A blue coat');f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.find(c=>c.url.endsWith('/generate')).body.structureGuide,null);
  f.click('discard');f.click('engine','reference-edit');assert.equal(f.root.querySelector('[data-ie-field=guideEnabled]'),null);assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'20');
});

test('threshold edits clear the previous preview immediately and invalid or stale values cannot submit a guide',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat');f.point();toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  f.input('lowThreshold','.25');assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,true);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  assert.match(f.root.querySelector('[data-ie-guide-status]').textContent,/low smaller than high/);
  f.input('highThreshold','.4');assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,false);assert.equal(f.client.exportState().guide,null);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/guide')).length,1);
});

test('late guide job response cannot cross a changed source or threshold pair',async t=>{
  let release;const f=await guideFixture(t,{override:async url=>url.includes('/jobs/outline1')?new Promise(resolve=>release=resolve):null});
  toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>release);
  assert.equal(f.client.getSessionState().canChangeSource,false);f.input('highThreshold','.5');
  release(json({promptId:'outline1',status:'complete',guide:guide({sourceId:'source1',lowThreshold:.1,highThreshold:.2})}));
  await until(()=>f.client.getSessionState().canChangeSource);assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);assert.match(f.root.querySelector('[data-ie-guide-status]').textContent,/changed/);
  f.click('extract-guide');await until(()=>f.calls.filter(c=>c.url.includes('/jobs/outline1')).length===2);
  const oldRelease=release;await f.client.open({environmentId:'env',request:{assetId:'newer'}});
  oldRelease(json({promptId:'outline1',status:'complete',guide:guide({sourceId:'source1',lowThreshold:.1,highThreshold:.5})}));await pause(30);
  assert.equal(f.client.exportState().source.id,'newer');assert.equal(f.client.exportState().guide,null);assert.equal(f.client.exportState().guideEnabled,false);assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);
});

test('guide jobs survive serialized draft restore and can be cancelled without submitting another extraction or edit',async t=>{
  let pending=true;const f=await guideFixture(t,{override:async(url,request,{body})=>{
    if(url.includes('/jobs/outline1'))return json({promptId:'outline1',status:pending?'running':'canceled'});
    if(url.endsWith('/cancel')){pending=false;return json({requested:true});}return null;
  }});
  toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-action=cancel-guide]'));
  const saved=JSON.parse(JSON.stringify(f.client.exportState()));assert.equal(saved.guideJob.promptId,'outline1');assert.equal(saved.guideJob.sourceId,'source1');
  await f.client.restoreState(saved);await until(()=>f.root.querySelector('[data-ie-action=cancel-guide]')?.disabled===false);
  f.click('cancel-guide');await until(()=>f.client.getSessionState().canChangeSource);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/guide')).length,1);assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);assert.equal(f.client.exportState().guideJob,null);
});

test('actual area preview uses server mask and context without replacing the raw painted selection; settings round trip',async t=>{
  const f=await guideFixture(t,{override:async(url,request,{body})=>url.endsWith('/region-preview')?json({sourceId:body.sourceId,mask:mask('preview1'),crop:{x:5,y:4,width:60,height:30},controls:{maskExpansion:body.maskExpansion,feather:body.feather,contextPadding:body.contextPadding}}):null});
  f.input('replacementPrompt','A blue coat');f.point();const original=f.client.exportState().maskDataUrl;
  f.input('maskExpansion','9');f.input('feather','2');toggle(f,'contextAutomatic');f.input('contextPadding','256');f.input('steps','12');toggle(f,'seedRandom');f.input('seed','4321');
  f.click('preview-region');await until(()=>f.root.querySelector('[data-ie-footprint]').hidden===false);
  const preview=f.calls.find(c=>c.url.endsWith('/region-preview')).body;assert.equal(preview.maskExpansion,9);assert.equal(preview.feather,2);assert.equal(preview.contextPadding,256);
  assert.equal(f.root.querySelector('[data-ie-context]').style.left,'6.25%');assert.equal(f.root.querySelector('[data-ie-context]').style.width,'75%');assert.equal(f.client.exportState().maskDataUrl,original);
  const saved=JSON.parse(JSON.stringify(f.client.exportState()));await f.client.restoreState(saved);
  assert.equal(f.root.querySelector('[data-ie-field=maskExpansion]').value,'9');assert.equal(f.root.querySelector('[data-ie-field=feather]').value,'2');assert.equal(f.root.querySelector('[data-ie-field=contextPadding]').value,'256');assert.equal(f.root.querySelector('[data-ie-field=steps]').value,'12');assert.equal(f.root.querySelector('[data-ie-field=seed]').value,'4321');
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));const body=f.calls.find(c=>c.url.endsWith('/generate')).body;
  assert.equal(body.maskExpansion,9);assert.equal(body.feather,2);assert.equal(body.contextPadding,256);assert.equal(body.steps,12);assert.equal(body.seed,4321);assert.deepEqual(f.canvas.snapshots.get(body.maskDataUrl).pixels,f.canvas.snapshots.get(original).pixels);
});

test('late editing-area preview is rejected after mask or settings change and never changes source or guide',async t=>{
  let release;const f=await guideFixture(t,{override:async url=>url.endsWith('/region-preview')?new Promise(resolve=>release=resolve):null});
  f.point();f.click('preview-region');await until(()=>release);f.input('maskExpansion','5');
  release(json({sourceId:'source1',mask:mask('old-preview'),crop:{x:0,y:0,width:80,height:40},controls:{maskExpansion:3,feather:1,contextPadding:null}}));await pause(30);
  assert.equal(f.root.querySelector('[data-ie-footprint]').hidden,true);assert.equal(f.root.querySelector('[data-ie-context]').hidden,true);assert.equal(f.client.exportState().source.id,'source1');assert.equal(f.client.exportState().guide,null);
  f.click('preview-region');await until(()=>f.calls.filter(c=>c.url.endsWith('/region-preview')).length===2);const last=release;f.point(30,35);
  last(json({sourceId:'source1',mask:mask('old-preview2'),crop:{x:0,y:0,width:80,height:40},controls:{maskExpansion:5,feather:1,contextPadding:null}}));await pause(30);assert.equal(f.root.querySelector('[data-ie-footprint]').hidden,true);
});

test('draft validation keeps only the current environment-owned guide and sanitizes invalid editing controls',()=>{
  const row=source(),g=guide({sourceId:row.id,lowThreshold:.1,highThreshold:.2});
  const restored=restoreImageEditorDraft({environmentId:'env',source:row,guide:g,guideEnabled:true,maskExpansion:99,feather:-1,contextPadding:20,steps:101,seed:-1,controlStrength:2});
  assert.equal(restored.guide.id,'guide1');assert.equal(restored.maskExpansion,3);assert.equal(restored.feather,1);assert.equal(restored.contextPadding,null);assert.equal(restored.steps,null);assert.equal(restored.seed,null);assert.equal(restored.controlStrength,1);assert.equal(restoreImageEditorDraft({...restored,feather:1.5}).feather,1);
  assert.equal(restoreImageEditorDraft({...restored,source:source('different')}).guide,null);
  assert.equal(restoreImageEditorDraft({...restored,highThreshold:.4}).guide,null);
  assert.equal(restoreImageEditorDraft({...restored,guide:{...g,url:'/api/comfy/environments/other/image/edit/guides/guide1/file'}}).guide,null);
  assert.equal(restoreImageEditorDraft({...restored,guide:{...g,url:row.url}}).guide,null);
});

test('malformed guide receipts and failed map display never enable generation or replace the original image',async t=>{
  let malformed=true;const f=await guideFixture(t,{override:async url=>url.includes('/jobs/outline1')&&malformed?json({promptId:'outline1',status:'complete',guide:guide({sourceId:'another',lowThreshold:.1,highThreshold:.2})}):null});
  f.input('replacementPrompt','A blue coat');f.point();toggle(f,'guideEnabled');f.click('extract-guide');await until(()=>!f.client.exportState().guideJob&&!f.client.getSessionState().loading&&f.root.querySelector('[data-ie-guide-status]')?.textContent.includes('did not match'));
  assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.equal(f.client.exportState().source.id,'source1');
  malformed=false;f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  f.root.querySelector('[data-ie-guide-preview]').dispatchEvent(new f.dom.window.Event('error'));
  assert.equal(f.root.querySelector('[data-ie-guide-preview]'),null);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-ie-guide-status]').textContent,/could not be displayed/);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
});

test('numeric controls reject fractional feather and Reference excludes remembered Union-only strength',async t=>{
  const f=await guideFixture(t);f.input('replacementPrompt','A blue coat');f.point();f.input('feather','1.5');
  assert.equal(f.root.querySelector('[data-ie-field=feather]').step,'1');assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);assert.match(f.root.querySelector('[data-ie-blocker]').textContent,/Check the editing area/);
  f.input('feather','2');f.input('controlStrength','.4');f.click('engine','reference-edit');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(c=>c.url.endsWith('/generate')).body;assert.equal(body.feather,2);assert.equal(body.controlStrength,1);assert.equal(body.structureGuide,null);assert.equal(body.steps,20);assert.equal(f.client.exportState().controlStrength,.4);
});

test('Canny inputs and extraction use live native threshold bounds rather than the generic zero-to-one range',async t=>{
  const limits={lowThreshold:{min:.01,max:.99,step:.01},highThreshold:{min:.01,max:.99,step:.01}};
  const f=await guideFixture(t,{override:async url=>url.endsWith('/catalog')?json({...cannyCatalog,structureGuide:{...cannyCatalog.structureGuide,thresholdLimits:limits}}):null});
  f.input('replacementPrompt','A blue coat');f.point();toggle(f,'guideEnabled');
  for(const key of ['lowThreshold','highThreshold']){const field=f.root.querySelector(`[data-ie-field=${key}]`);assert.equal(field.min,'0.01');assert.equal(field.max,'0.99');assert.equal(field.step,'0.01');}
  f.input('lowThreshold','0');assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,true);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  f.input('lowThreshold','.01');f.input('highThreshold','1');assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,true);assert.equal(f.calls.filter(c=>c.url.endsWith('/guide')).length,0);
  f.input('highThreshold','.99');assert.equal(f.root.querySelector('[data-ie-action=extract-guide]').disabled,false);f.click('extract-guide');await until(()=>f.root.querySelector('[data-ie-guide-preview]'));
  assert.deepEqual(f.calls.find(c=>c.url.endsWith('/guide')).body,{sourceId:'source1',lowThreshold:.01,highThreshold:.99});assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,false);
});


test('Image Edit panel headers collapse to visible rails while the canvas, mask and instructions remain intact',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.input('replacementPrompt','Keep the exact edit');f.point();
  const layout=f.root.querySelector('.ie-layout'),canvas=f.root.querySelector('[data-ie-canvas]'),instruction=f.root.querySelector('[data-ie-field=replacementPrompt]'),before=f.client.getSessionState(),gap=layout.querySelector('.panel-resize-gap');assert.equal(gap.querySelectorAll('button').length,0);assert.equal(gap.querySelector('[role=separator]').getAttribute('aria-controls'),'ie-settings-content');
  for(const name of ['canvas','settings']){const panel=layout.querySelector(`[data-ie-region="${name}"]`),header=panel.querySelector('.panel-header-toggle'),rail=panel.querySelector('.composer-region-rail');assert.ok(header.closest('.composer-panel-header'));header.focus();header.click();assert.equal(panel.dataset.collapsed,'true');assert.equal(document.activeElement,rail);rail.click();assert.equal(panel.dataset.collapsed,'false');assert.equal(document.activeElement,header);}
  assert.equal(f.root.querySelector('[data-ie-canvas]'),canvas);assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]'),instruction);assert.deepEqual(f.client.getSessionState(),before);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('image-aware preparation is one source-bound pass and editing the prepared instruction uses manual registration only',async t=>{
  let sequence=0;
  const f=await fixture(t,{selection:false,operation:null,override:async(url,options,{body})=>{
    if(url.endsWith('/prompt-assist/status'))return json({available:true,execution:'cpu',vision:{available:true}});
    if(url.endsWith('/prompt-assist/prepare'))return json({preparedId:'bound'+(++sequence),engine:body.engine,operation:body.operation,context:{sourceId:body.sourceId,sourceDigest:'a'.repeat(64),maskDigest:'b'.repeat(64)},original:{replacementPrompt:body.replacementPrompt,scenePrompt:body.scenePrompt},prepared:{replacementPrompt:body.mode==='manual'?body.preparedReplacementPrompt:'Make the teapot turquoise, preserving the handle and tabletop contact shadow.',scenePrompt:body.mode==='manual'?body.preparedScenePrompt:''},method:body.mode==='manual'?'manual':'local-ai-vision',preparedAt:new Date().toISOString()});
  }});
  f.point();f.input('replacementPrompt','주전자를 청록색으로');f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));
  assert.match(f.root.querySelector('[data-ie-prepared-preview]').textContent,/Prepared from the current image and selection/);
  f.input('preparedReplacementPrompt','Make the teapot turquoise. Keep its handle and the complete contact shadow.');
  const authored=f.client.exportState();assert.equal(authored.preparedEdited,true);assert.equal(authored.preparedAccepted,false);assert.equal(authored.prepared.context.sourceId,'source1');
  await f.client.restoreState(authored);assert.equal(f.client.exportState().preparedEdited,true);assert.equal(f.root.querySelector('[data-ie-prepared=replacementPrompt]').value,authored.prepared.prepared.replacementPrompt);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const prepares=f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare'));assert.deepEqual(prepares.map(call=>call.body.mode),['auto','manual']);
  assert.equal(prepares[1].body.preparedReplacementPrompt,authored.prepared.prepared.replacementPrompt);assert.equal(prepares[1].body.sourceId,'source1');assert.ok(prepares[1].body.maskDataUrl);
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.preparedId,'bound2');
});

test('changing painted selection or region controls invalidates prepared content and Create edit prepares the current region once',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point(35,40);f.input('replacementPrompt','주전자를 청록색으로');f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));
  f.point(120,55);assert.equal(f.client.exportState().prepared,null);
  f.click('prepare-english');await until(()=>f.root.querySelector('[data-ie-prepared-preview]'));f.input('feather','2');assert.equal(f.client.exportState().prepared,null);
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const prepares=f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare'));assert.equal(prepares.length,3);assert.equal(prepares.at(-1).body.feather,2);
  assert.deepEqual(f.canvas.snapshots.get(prepares.at(-1).body.maskDataUrl).pixels,f.canvas.snapshots.get(f.calls.find(call=>call.url.endsWith('/generate')).body.maskDataUrl).pixels);
});

test('empty removal uses an installed vision model once, with no mandatory caption or second confirmation',async t=>{
  const f=await fixture(t,{selection:false,override:async(url,options,{body})=>{
    if(url.endsWith('/prompt-assist/status'))return json({available:true,execution:'cpu',vision:{available:true}});
    if(url.endsWith('/prompt-assist/prepare'))return json({preparedId:'remove1',prepared:{replacementPrompt:'Remove the selected cup and reconstruct the visible tabletop.',scenePrompt:''},method:'local-ai-vision',preparedAt:new Date().toISOString()});
  }});
  f.point();assert.equal(f.root.querySelector('[data-ie-field=replacementPrompt]').value,'');f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const prepares=f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare'));assert.equal(prepares.length,1);assert.equal(prepares[0].body.operation,'remove');assert.equal(prepares[0].body.replacementPrompt,'');assert.equal(prepares[0].body.sourceId,'source1');
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.preparedId,'remove1');
});

test('automatic preparation failure never submits Korean or silently retries, and navigation aborts its stale source response',async t=>{
  let release;
  const f=await fixture(t,{selection:false,operation:null,override:async url=>url.endsWith('/prompt-assist/prepare')?new Promise(resolve=>release=resolve):null});
  f.point();f.input('replacementPrompt','주전자를 청록색으로');f.click('generate');await until(()=>release);
  f.click('generate');assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);assert.equal(f.root.querySelector('[data-ie-action=generate]').disabled,true);
  const pending=f.calls.find(call=>call.url.endsWith('/prompt-assist/prepare'));await f.client.open({environmentId:'env',request:{assetId:'new-source'}});release(json({preparedId:'late',prepared:{replacementPrompt:'Late instruction',scenePrompt:''}}));await pause(15);
  assert.equal(pending.signal.aborted,true);assert.equal(f.client.exportState().source.id,'new-source');assert.equal(f.client.exportState().prepared,null);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
  f.point();f.input('replacementPrompt','새 이미지를 청록색으로');f.click('generate');await until(()=>f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length===2);release(json({error:{message:'Vision unavailable'}},503));await until(()=>f.root.textContent.includes('Vision unavailable'));await pause(15);
  assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,2);assert.equal(f.calls.some(call=>call.url.endsWith('/generate')),false);
});


test('blank FLUX removal works with no local AI model and honestly labels its standard instruction',async t=>{
  const f=await fixture(t,{selection:false,override:async(url,options,{body})=>{
    if(url.endsWith('/catalog'))return json(flux3Catalog({qwen:false}));
    if(url.endsWith('/prompt-assist/status'))return json({available:false,code:'prompt_assist_unavailable',vision:{available:false},manualAvailable:true});
    if(url.endsWith('/prompt-assist/prepare'))return json({preparedId:'default-removal',engine:body.engine,operation:'remove',original:{replacementPrompt:'',scenePrompt:''},prepared:{replacementPrompt:'Remove the selected content and reconstruct the surrounding background, preserving the rest of the image.',scenePrompt:''},method:'passthrough',preparedAt:new Date().toISOString()});
  }});
  f.point();f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  assert.equal(f.calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);assert.equal(f.client.exportState().prepared.method,'passthrough');
  assert.match(f.root.querySelector('[data-ie-prepared-preview]').textContent,/No AI image analysis or translation was run/);
  assert.equal(f.calls.find(call=>call.url.endsWith('/generate')).body.preparedId,'default-removal');
});

test('expired reviewed manual English is preserved and registered again without automatic AI preparation',async t=>{
  const f=await fixture(t,{selection:false,operation:null});f.point();f.input('replacementPrompt','재킷을 초록색으로');f.input('manualReplacementPrompt','A green jacket, retaining the original seams and shadows.');
  f.click('prepare-manual');await until(()=>f.client.exportState().prepared);f.click('use-prepared');
  const saved=f.client.exportState();saved.prepared.preparedAt=new Date(Date.now()-31*60*1000).toISOString();await f.client.restoreState(saved);
  const before=f.calls.length;f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const calls=f.calls.slice(before).filter(call=>call.url.endsWith('/prompt-assist/prepare'));assert.equal(calls.length,1);assert.equal(calls[0].body.mode,'manual');assert.equal(calls[0].body.preparedReplacementPrompt,'A green jacket, retaining the original seams and shadows.');assert.equal(calls[0].body.sourceId,'source1');assert.ok(calls[0].body.maskDataUrl);
  assert.equal(f.client.exportState().prepared.method,'manual');assert.equal(f.client.exportState().replacementPrompt,'재킷을 초록색으로');
});

test('restored prepared English receives a fresh server ID through manual registration while preserving source, mask and wording',async t=>{
  let sequence=0;
  const f=await fixture(t,{selection:false,operation:null,override:async(url,options,{body})=>{
    if(url.endsWith('/prompt-assist/prepare'))return json({preparedId:'session-'+(++sequence),engine:body.engine,operation:body.operation,context:{sourceId:body.sourceId,sourceDigest:'a'.repeat(64),maskDigest:'b'.repeat(64)},original:{replacementPrompt:body.replacementPrompt,scenePrompt:body.scenePrompt},prepared:{replacementPrompt:body.mode==='manual'?body.preparedReplacementPrompt:'Make the teapot turquoise, preserving the visible handle and table shadow.',scenePrompt:body.mode==='manual'?body.preparedScenePrompt:''},method:body.mode==='manual'?'manual':'local-ai-vision',preparedAt:new Date().toISOString()});
  }});
  f.point(35,40);f.input('replacementPrompt','주전자를 청록색으로');f.click('prepare-english');await until(()=>f.client.exportState().prepared);f.click('use-prepared');const saved=f.client.exportState(),maskPixels=f.canvas.snapshots.get(saved.maskDataUrl).pixels;
  await f.client.restoreState(saved);assert.equal(f.client.exportState().prepared.preparedId,'session-1');const before=f.calls.length;
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const calls=f.calls.slice(before),register=calls.find(call=>call.url.endsWith('/prompt-assist/prepare'));assert.equal(register.body.mode,'manual');assert.equal(register.body.preparedReplacementPrompt,saved.prepared.prepared.replacementPrompt);assert.equal(register.body.sourceId,saved.source.id);assert.deepEqual(f.canvas.snapshots.get(register.body.maskDataUrl).pixels,maskPixels);
  assert.equal(calls.find(call=>call.url.endsWith('/generate')).body.preparedId,'session-2');assert.equal(f.client.exportState().prepared.method,'manual');assert.equal(calls.filter(call=>call.url.endsWith('/prompt-assist/prepare')).length,1);
});
