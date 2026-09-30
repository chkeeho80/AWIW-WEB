import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createImageEditor, imageEditorPoint } from '../src/image-editor.js';
import { installEditorCanvas } from './fixtures/image-editor-canvas.mjs';

const json=(value,status=200)=>new Response(JSON.stringify(value),{status});
const source=(id='source1')=>({id,url:`/api/comfy/environments/env/image/edit/sources/${id}/file`,width:80,height:40,name:id+'.png'});
const mask=id=>({id,url:`/api/comfy/environments/env/image/edit/masks/${id}/file`,width:80,height:40});
async function until(check){for(let i=0;i<120;i++){if(check())return;await pause(10);}assert.fail('Image editor did not settle');}
async function fixture(t,{selection=true,editing=true,override,loadBitmap,pollMs=100000,open=true}={}){
  const dom=new JSDOM('<div id="editor"></div>',{url:'http://localhost:4173'}),globals={};
  for(const key of ['document','window','AbortController','DOMException']){globals[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  const canvas=installEditorCanvas(dom.window),calls=[],moves=[],jobs=new Map();let back=0,sequence=0;
  const fetcher=async(url,options={})=>{
    const body=options.body?JSON.parse(options.body):undefined;calls.push({url,body,signal:options.signal});
    if(override){const result=await override(url,options,{body,jobs});if(result)return result;}
    if(url.endsWith('/catalog'))return json({selection:{available:selection,reason:selection?'':'SAM is missing'},editing:{available:editing,reason:editing?'':'Qwen 2.1 is missing'}});
    if(url.endsWith('/sources'))return json(source(body.assetId||body.sourceId||'source1'));
    if(url.endsWith('/segment')){const promptId='segment'+(++sequence);jobs.set(promptId,{promptId,status:'complete',mask:mask('mask'+sequence)});return json({promptId},202);}
    if(url.endsWith('/generate')){const promptId='edit'+(++sequence);jobs.set(promptId,{promptId,status:'complete',result:source('result'+sequence)});return json({promptId},202);}
    if(url.includes('/jobs/'))return json(jobs.get(url.split('/').at(-1)));
    if(url.endsWith('/cancel')){jobs.set(body.promptId,{promptId:body.promptId,status:'canceled'});return json({requested:true});}
    throw new Error('Unexpected request '+url);
  };
  const client=createImageEditor({fetcher,pollMs,loadBitmap:loadBitmap||canvas.loadBitmap,navigate:(...args)=>moves.push(args),onBack:()=>back++});
  const root=dom.window.document.querySelector('#editor');client.mount(root);
  t.after(()=>{client.unmount();dom.window.close();for(const key of Object.keys(globals))if(globals[key])Object.defineProperty(globalThis,key,globals[key]);else delete globalThis[key];});
  const click=(action,value)=>{const el=[...root.querySelectorAll(`[data-ie-action="${action}"]`)].find(node=>value===undefined||node.dataset.value===value);assert.ok(el,action);el.click();};
  const point=(x=90,y=60)=>{const el=root.querySelector('canvas');for(const type of ['pointerdown','pointerup']){const event=new dom.window.MouseEvent(type,{clientX:x,clientY:y,button:0,bubbles:true,cancelable:true});Object.defineProperty(event,'pointerId',{value:1});el.dispatchEvent(event);}};
  if(open)await client.open({environmentId:'env',request:{assetId:'source1'}});
  return {client,root,dom,calls,moves,jobs,click,point,canvas,get back(){return back;}};
}

test('display coordinates map to integer original pixels and reject letterbox or invalid coordinates',()=>{
  const rect={left:10,top:20,width:200,height:100},image={width:400,height:200};
  assert.deepEqual(imageEditorPoint({clientX:110.4,clientY:70.4},rect,image),{x:200,y:100});
  assert.deepEqual(imageEditorPoint({clientX:210,clientY:120},rect,image),{x:399,y:199});
  assert.equal(imageEditorPoint({clientX:9,clientY:30},rect,image),null);
  assert.equal(imageEditorPoint({clientX:20,clientY:121},rect,image),null);
  assert.equal(imageEditorPoint({clientX:NaN,clientY:50},rect,image),null);
  assert.equal(imageEditorPoint({clientX:20,clientY:50},{...rect,width:0},image),null);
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
  f.point();f.click('operation','replace');const field=f.root.querySelector('textarea');field.value='A blue porcelain vase';field.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
  f.click('generate');await until(()=>f.root.querySelector('[data-ie-action=apply]'));
  const body=f.calls.find(c=>c.url.endsWith('/generate')).body,snapshot=f.canvas.snapshots.get(body.maskDataUrl);
  assert.equal(body.sourceId,'source1');assert.equal(body.operation,'replace');assert.equal(body.replacementPrompt,'A blue porcelain vase');assert.equal(body.maskId,undefined);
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
  f.click('hub');assert.deepEqual(f.moves.at(-1),['comfy','model-hub']);assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,0);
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
  f.point();f.click('generate');await until(()=>f.root.querySelector('progress'));await pause(10);f.client.unmount();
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
  f.point();f.click('generate');await until(()=>f.calls.some(c=>c.url.includes('/jobs/')));assert.equal(f.root.querySelector('[data-ie-action=apply]'),null);assert.ok(f.root.querySelector('progress'));
  complete=true;await until(()=>f.root.querySelector('[data-ie-action=apply]'));assert.equal(f.calls.filter(c=>c.url.endsWith('/generate')).length,1);
});

test('availability can be refreshed after setup and disconnected editing links to Launcher',async t=>{
  let connected=false;
  const f=await fixture(t,{override:async url=>url.endsWith('/catalog')?json({selection:{available:connected},editing:{available:connected},action:connected?undefined:'openLauncher'}):null});
  f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);assert.equal(f.root.querySelector('[data-value=include]').disabled,true);
  connected=true;f.click('refresh');await until(()=>!f.root.querySelector('[data-value=include]').disabled);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/sources')).length,1);
});

test('no registered environment gives a Launcher action without an invalid backend request',async t=>{
  const f=await fixture(t,{open:false});assert.equal(await f.client.open({environmentId:'',request:{assetId:'waiting-image'}}),false);
  assert.match(f.root.textContent,/Register and start ComfyUI/);f.click('launcher');assert.deepEqual(f.moves.at(-1),['comfy','launcher']);
  assert.equal(f.root.querySelector('[data-ie-action=refresh]').disabled,true);assert.equal(f.calls.length,0);
});
