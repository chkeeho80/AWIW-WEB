import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImageEditorWorkspace } from '../src/image-editor-workspace.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';
import { createFilerobotViewportFixture } from './fixtures/filerobot-viewport.mjs';
import { installFilerobotLayout } from './fixtures/filerobot-layout.mjs';

const BASE='data:image/png;base64,YmFzZQ==',LOOK='data:image/png;base64,bG9vaw==';
const json=value=>new Response(JSON.stringify(value));
const basicSource=id=>({id,url:`/api/image-postprocessing/sources/${id}/file`,name:id+'.png',width:640,height:480,originalAssetId:'asset-'+id});
const aiSource=(id='original-ai',environmentId='env')=>({id,environmentId,url:`/api/comfy/environments/${environmentId}/image/edit/sources/${id}/file`,name:id+'.png',width:640,height:480});
async function until(check){for(let i=0;i<100;i++){if(check())return;await pause(10);}assert.fail('Image editor workspace did not settle.');}
function fixture(t,{override}={}){
  const dom=new JSDOM('<div id="editor"></div>',{url:'http://localhost:4173'}),previous={},calls=[],vendors=[];
  for(const key of ['document','window','AbortController','DOMException','FileReader']){previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const canvas=installEditorCanvas(dom.window);
  installFilerobotLayout(dom.window);
  const BaseVendor=createFilerobotViewportFixture({window:dom.window,dataUrl:BASE,designState:{adjustments:{crop:{x:10,y:20,width:320,height:240}},finetunes:['brightness'],finetunesProps:{brightness:.1}},onConstruct:instance=>vendors.push(instance)});
  const Vendor=class extends BaseVendor{constructor(element,config){super(element,config);delete element.getBoundingClientRect;}};
  const fetcher=async(url,init={})=>{
    const body=init.body?JSON.parse(init.body):undefined;calls.push({url,body,init});
    if(override){const response=await override(url,init,body);if(response)return response;}
    if(url==='/api/image-postprocessing/luts')return json({items:[{id:'look',name:'look.cube'}]});
    if(url==='/api/image-postprocessing/sources')return json({source:basicSource(body.assetId||'from-ai')});
    if(/^\/api\/image-postprocessing\/sources\/[\w-]+$/.test(url))return json({source:basicSource(url.split('/').at(-1))});
    if(url==='/api/image-postprocessing/preview')return json({dataUrl:LOOK,width:320,height:240});
    if(url.endsWith('/catalog'))return json({selection:{available:false},editing:{available:true,referenceEdit:{available:true},nativeInpaint:{available:true},flux3ReferenceEdit:{available:true},preferredEngine:'native-inpaint'}});
    if(url.endsWith('/prompt-assist/status'))return json({available:true,manualAvailable:true});
    if(url.endsWith('/image/edit/sources')){const environmentId=url.split('/')[4];return json({source:{...aiSource('imported-ai',environmentId),...(body.imageDataUrl===LOOK?{width:320,height:240}:{})}});}
    if(url.endsWith('/image/edit/transfer')){const environmentId=url.split('/')[4];return json({source:aiSource(body.sourceId,environmentId)});}
    if(url.endsWith('/file'))return{ok:true,blob:async()=>new dom.window.Blob(['pixels'],{type:'image/png'})};
    throw Error('Unexpected request '+url);
  };
  const editor=createImageEditorWorkspace({fetcher,loadEditor:async()=>Vendor,loadBitmap:canvas.loadBitmap,pollMs:100000}),root=dom.window.document.querySelector('#editor');editor.mount(root);
  t.after(()=>{editor.unmount();dom.window.close();for(const[key,value]of Object.entries(previous)){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
  const click=mode=>root.querySelector(`[data-image-edit-kind="${mode}"]`).click();
  return{dom,root,editor,calls,vendors,canvas,click};
}

test('legacy AI image work restores original source, selection and authored settings without a basic-editor migration',async t=>{
  const f=fixture(t),mask=f.dom.window.document.createElement('canvas');mask.width=640;mask.height=480;mask.getContext('2d').fillRect(0,0,640,480);const maskDataUrl=mask.toDataURL();
  const legacy={environmentId:'env',source:aiSource(),engine:'flux3-reference-edit',steps:18,operation:'modify',replacementPrompt:'A blue jacket in the same room',scenePrompt:'Keep the original light',maskDataUrl,hasMask:true,maskId:'original-mask',accepted:[aiSource('earlier')],points:[{x:20,y:30,label:1}]};
  assert.equal(await f.editor.restoreState(legacy),true);const restored=f.editor.exportState();
  assert.equal(restored.mode,'ai');assert.equal(restored.ai.source.id,legacy.source.id);assert.equal(restored.ai.source.width,640);assert.equal(restored.ai.source.height,480);assert.equal(restored.ai.engine,'flux3-reference-edit');assert.equal(restored.ai.steps,18);assert.equal(restored.ai.replacementPrompt,legacy.replacementPrompt);assert.equal(restored.ai.scenePrompt,legacy.scenePrompt);assert.equal(restored.ai.maskId,'original-mask');assert.equal(restored.ai.accepted[0].id,'earlier');assert.deepEqual(restored.ai.points,legacy.points);
  assert.deepEqual(f.canvas.snapshots.get(restored.ai.maskDataUrl).pixels,f.canvas.snapshots.get(maskDataUrl).pixels);
  assert.equal(f.calls.some(row=>row.url.endsWith('/image/edit/sources')||row.url==='/api/image-postprocessing/sources'),false);assert.equal(restored.basic.source,null);assert.equal(f.root.querySelector('[data-image-ai]').hidden,false);
});

test('basic-to-AI transfers cropped/color/LUT pixels and unchanged return trips preserve AI instructions and basic edit state',async t=>{
  const f=fixture(t);assert.equal(await f.editor.open({environmentId:'env',request:{assetId:'original'}}),true);await until(()=>f.root.querySelector('[data-ipp-lut] option[value="look"]'));
  const lut=f.root.querySelector('[data-ipp-lut]');lut.value='look';lut.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));f.vendors[0].modify({finetunesProps:{brightness:.2}});
  const before=f.editor.exportState().basic;f.click('ai');await until(()=>f.editor.exportState().mode==='ai'&&f.editor.getSessionState().canChangeSource);
  const imported=f.calls.find(row=>row.url.endsWith('/image/edit/sources'));assert.equal(imported.body.imageDataUrl,LOOK);assert.equal(f.calls.find(row=>row.url==='/api/image-postprocessing/preview').body.dataUrl,BASE);
  assert.equal(f.editor.exportState().ai.source.width,320);assert.equal(f.editor.exportState().ai.source.height,240);assert.equal(f.root.querySelector('[data-ie-canvas]').width,320);assert.equal(f.root.querySelector('[data-ie-canvas]').height,240);
  const field=f.root.querySelector('[data-ie-field="replacementPrompt"]');field.value='Keep this authored AI instruction';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('basic');await until(()=>f.editor.exportState().mode==='basic');assert.deepEqual(f.editor.exportState().basic.designState,before.designState);assert.equal(f.editor.exportState().basic.lutId,'look');
  f.click('ai');await until(()=>f.editor.exportState().mode==='ai');assert.equal(f.editor.exportState().ai.replacementPrompt,'Keep this authored AI instruction');assert.equal(f.calls.filter(row=>row.url.endsWith('/image/edit/sources')).length,1,'Unchanged mode changes never replace the AI source or its selection');
});

test('a pending mode handoff disables both tabs and cannot replace a newer restored work',async t=>{
  let complete;
  const f=fixture(t,{override:async url=>url.endsWith('/image/edit/sources')?new Promise(resolve=>complete=resolve):null});
  await f.editor.open({environmentId:'env',request:{assetId:'original'}});f.click('ai');await until(()=>complete);
  assert.ok([...f.root.querySelectorAll('[data-image-edit-kind]')].every(button=>button.disabled));assert.equal(f.editor.getSessionState().canChangeSource,false);
  await f.editor.restoreState({workspaceVersion:1,mode:'basic',environment:{environmentId:'env'},basic:{source:basicSource('new-work')},ai:null});
  complete(json({source:aiSource('late-old-work')}));await pause(30);
  assert.equal(f.editor.exportState().mode,'basic');assert.equal(f.editor.exportState().basic.source.id,'new-work');assert.equal(f.editor.exportState().ai.source,null);assert.equal(f.editor.getSessionState().canChangeSource,true);assert.ok([...f.root.querySelectorAll('[data-image-edit-kind]')].every(button=>!button.disabled));
});

test('changing execution environment in basic mode rebinds reused AI source before returning to AI',async t=>{
  const f=fixture(t);await f.editor.open({environmentId:'env',request:{assetId:'original'}});f.click('ai');await until(()=>f.editor.exportState().mode==='ai');f.click('basic');await until(()=>f.editor.exportState().mode==='basic');
  await f.editor.setExecutionEnvironment({environmentId:'other-env'});f.click('ai');await until(()=>f.editor.exportState().mode==='ai');
  assert.equal(f.editor.exportState().ai.environmentId,'other-env');assert.equal(f.editor.exportState().ai.source.environmentId,'other-env');assert.equal(f.calls.filter(row=>row.url.endsWith('/image/edit/sources')).length,1);assert.ok(f.calls.some(row=>row.url==='/api/comfy/environments/other-env/image/edit/transfer'));
});

test('a saved AI work keeps its hidden basic draft and initializes it with the same settings only when Basic becomes visible',async t=>{
  const f=fixture(t);await f.editor.open({environmentId:'env',request:{assetId:'original'}});
  await until(()=>f.root.querySelector('[data-ipp-lut] option[value="look"]'));
  f.vendors.at(-1).modify({adjustments:{crop:{x:32,y:24,width:192,height:144,ratio:null}},finetunesProps:{brightness:.2}});
  const lut=f.root.querySelector('[data-ipp-lut]');lut.value='look';lut.dispatchEvent(new f.dom.window.Event('change',{bubbles:true}));
  const strength=f.root.querySelector('[data-ipp-strength]');strength.value='60';strength.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('ai');await until(()=>f.editor.exportState().mode==='ai'&&f.editor.getSessionState().canChangeSource);
  const saved=f.editor.exportState(),count=f.vendors.length;
  assert.equal(await f.editor.restoreState(saved),true);
  assert.equal(f.root.querySelector('[data-image-basic]').hidden,true);
  assert.equal(f.vendors.length,count,'Restoring AI does not construct a zero-size hidden basic canvas.');
  assert.deepEqual(f.editor.exportState().basic,saved.basic);
  f.click('basic');
  await until(()=>f.vendors.length===count+1&&!f.root.querySelector('[data-ipp-action=save]').disabled);
  const reopened=f.editor.exportState();
  assert.equal(reopened.mode,'basic');assert.equal(reopened.basic.source.id,saved.basic.source.id);
  assert.deepEqual(reopened.basic.designState.adjustments.crop,saved.basic.designState.adjustments.crop);
  assert.deepEqual(reopened.basic.designState.finetunesProps,saved.basic.designState.finetunesProps);
  assert.equal(reopened.basic.lutId,'look');assert.equal(reopened.basic.lutStrength,.6);
});
