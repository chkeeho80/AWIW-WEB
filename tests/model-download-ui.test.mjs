import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createModelDownloadDialog} from '../src/model-download.js';
import {getLocale,setLocale} from '../src/i18n.js';

async function until(predicate){for(let i=0;i<150&&!predicate();i++)await tick();assert.ok(predicate(),'The model download dialog did not settle.');}
const deferred=()=>{let resolve;return{promise:new Promise(done=>resolve=done),resolve:value=>resolve(value)};};
class Dialog{
  innerHTML='';open=false;removed=false;scrollTop=0;listeners=new Map();attributes={};
  setAttribute(name,value){this.attributes[name]=value;}
  addEventListener(name,fn){this.listeners.set(name,fn);}
  showModal(){this.open=true;}close(){this.open=false;}remove(){this.removed=true;}
  contains(){return false;}querySelector(){return null;}querySelectorAll(){return[];}
  click(action,value='',disabled=false){this.onclick?.({target:{closest:()=>({disabled,dataset:{cAction:action,value:String(value)}})}});}
  change(id,value){this.onchange?.({target:{id,value,checked:value===true}});}
  escape(){let prevented=false;this.listeners.get('cancel')?.({preventDefault(){prevented=true;}});return prevented;}
}
async function fixture(t,{locale='en',files,notice=true}={}){
  const originalFetch=globalThis.fetch,documentDescriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),originalLocale=getLocale();
  const dialogs=[],calls=[],toasts=[],navigations=[],owned=[],focus={isConnected:true,count:0,focus(){this.count++;}};
  let fresh={id:34,modelId:12,modelName:'Remote model',name:'v2',baseModel:'Anima',files:files||[{id:56,name:'model.safetensors',format:'SafeTensor',precision:'fp16',sizeKB:2*1024*1024,hashes:{SHA256:'a'.repeat(64)}}]};
  let versionHandler=()=>fresh,planHandler=body=>({...body,filename:fresh.files[0].name,path:'Z:/Downloads/Diffusion/ANI/model.safetensors',group:'diffusion',family:'ANI',rule:'default'}),transferHandler=()=>({id:'download_1'}),settingsHandler=()=>({downloadDefaultPath:'Z:/Downloads',showDownloadLocationNotice:notice});
  Object.defineProperty(globalThis,'document',{configurable:true,value:{documentElement:{lang:'en'},activeElement:focus,createElement:()=>new Dialog(),body:{append:dialog=>dialogs.push(dialog)}}});
  globalThis.fetch=async(url,options={})=>{
    const route=new URL(url,'http://localhost').pathname,method=options.method||'GET',body=options.body?JSON.parse(options.body):null;calls.push({route,method,body,signal:options.signal});
    let result;
    if(route==='/api/model-sources')result={items:[{id:'target',path:'Y:/My models'}]};
    else if(route==='/api/civitai/versions/34'){assert.equal(new URL(url,'http://localhost').searchParams.get('cached'),'1');result=await versionHandler();}
    else if(route==='/api/civitai/settings')result=await settingsHandler(body);
    else if(route==='/api/civitai/download/plan')result=await planHandler(body);
    else if(route==='/api/civitai/download')result=await transferHandler(body);
    else assert.fail('Unexpected request '+route);
    if(method==='POST')assert.equal(options.headers['X-AWIW-Request'],'1');
    return result instanceof Response?result:Response.json(result);
  };
  setLocale(locale);
  const ui=createModelDownloadDialog({toast:message=>toasts.push(message),navigate:(...args)=>navigations.push(args),openOwned:id=>owned.push(id)});
  t.after(()=>{ui.close();globalThis.fetch=originalFetch;setLocale(originalLocale);if(documentDescriptor)Object.defineProperty(globalThis,'document',documentDescriptor);else delete globalThis.document;});
  const open=async()=>{ui.open(fresh);await until(()=>!dialogs.at(-1).innerHTML.includes('role="status"'));return dialogs.at(-1);};
  const dialog=await open();
  return{ui,dialog,dialogs,calls,toasts,navigations,owned,focus,open,version:()=>fresh,setVersion:value=>{fresh=value;},setVersionHandler:handler=>versionHandler=handler,setPlanHandler:handler=>planHandler=handler,setTransferHandler:handler=>transferHandler=handler,setSettingsHandler:handler=>settingsHandler=handler,plans:()=>calls.filter(call=>call.route.endsWith('/plan')),transfers:()=>calls.filter(call=>call.route==='/api/civitai/download'),async review(){dialog.click('download',56);await until(()=>dialog.innerHTML.includes('Review download')&&!/disabled/.test(dialog.innerHTML.match(/data-c-action="start-download"[^>]*>/)?.[0]||''));}};
}

test('remote detail presents version files and starts nothing until file selection and location confirmation',async t=>{
  const f=await fixture(t);assert.match(f.dialog.innerHTML,/Remote model/);assert.match(f.dialog.innerHTML,/v2 · Anima/);assert.match(f.dialog.innerHTML,/2 GB/);assert.equal(f.plans().length,0);assert.equal(f.transfers().length,0);
  f.dialog.change('c-destination','target');await f.review();assert.equal(f.transfers().length,0);
  assert.deepEqual(f.plans()[0].body,{versionId:34,fileId:56,sourceId:'target'});assert.doesNotMatch(f.dialog.innerHTML,/<dialog/,'Shared review is embedded in one modal, never a nested dialog');
  f.dialog.click('start-download');await until(()=>f.toasts.length===1);
  assert.deepEqual(f.transfers()[0].body,{versionId:34,fileId:56,sourceId:'target',expectedDestination:'Z:/Downloads/Diffusion/ANI/model.safetensors'});assert.ok(f.dialog.removed);assert.ok(f.focus.count>0);
});

test('owned files open the exact local asset and missing verification hashes cannot trigger downloads',async t=>{
  const f=await fixture(t,{files:[{id:56,name:'owned.safetensors',ownedIds:['model_owned'],hashes:{SHA256:'a'.repeat(64)}},{id:57,name:'unverified.safetensors',hashes:{}}]});
  assert.match(f.dialog.innerHTML,/In your library/);assert.match(f.dialog.innerHTML,/data-c-action="owned" data-value="model_owned"/);
  assert.match(f.dialog.innerHTML,/data-c-action="download" data-value="57" disabled/);
  f.dialog.click('download',56);f.dialog.click('download',57);await tick();assert.equal(f.plans().length,0);assert.equal(f.transfers().length,0);
  f.dialog.click('owned','model_owned');assert.deepEqual(f.owned,['model_owned']);assert.ok(f.dialog.removed);
});

test('fresh notice settings are honored and checked preference is saved only on the explicit download action',async t=>{
  const f=await fixture(t);await f.review();f.dialog.change('c-hide-download-notice',true);
  assert.equal(f.calls.filter(call=>call.route==='/api/civitai/settings'&&call.method==='POST').length,0);
  f.dialog.click('start-download');await until(()=>f.toasts.length===1);
  assert.deepEqual(f.calls.find(call=>call.route==='/api/civitai/settings'&&call.method==='POST').body,{showDownloadLocationNotice:false});
  f.setSettingsHandler(()=>({downloadDefaultPath:'Z:/Changed',showDownloadLocationNotice:false}));const next=await f.open();next.click('download',56);await until(()=>f.toasts.length===2);
  assert.ok(next.removed);assert.equal(f.plans().length,2);assert.equal(f.transfers().length,2);
});

test('cancel returns to file choices; folder settings and Escape exit without starting a transfer or saving preferences',async t=>{
  const f=await fixture(t);await f.review();f.dialog.change('c-hide-download-notice',true);f.dialog.click('close-download');assert.match(f.dialog.innerHTML,/Download this file/);assert.doesNotMatch(f.dialog.innerHTML,/Review download/);
  await f.review();f.dialog.click('download-settings');assert.deepEqual(f.navigations,[['settings','downloads']]);assert.ok(f.dialog.removed);
  const next=await f.open();assert.equal(next.escape(),true);assert.ok(next.removed);assert.equal(f.transfers().length,0);assert.equal(f.calls.filter(call=>call.method==='POST'&&call.route==='/api/civitai/settings').length,0);
});

test('duplicate clicks cannot plan or start duplicate transfers while requests are pending',async t=>{
  const f=await fixture(t),pending=deferred();f.setPlanHandler(()=>pending.promise);f.dialog.click('download',56);f.dialog.click('download',56);await until(()=>f.plans().length===1);
  assert.match(f.dialog.innerHTML,/data-c-action="download" data-value="56" disabled/);
  pending.resolve({versionId:34,fileId:56,path:'Z:/model.safetensors',filename:'model.safetensors',rule:'default'});await until(()=>f.dialog.innerHTML.includes('Review download'));
  const transfer=deferred();f.setTransferHandler(()=>transfer.promise);f.dialog.click('start-download');f.dialog.click('start-download');await until(()=>f.transfers().length===1);
  transfer.resolve({id:'download_1'});await until(()=>f.toasts.length===1);assert.equal(f.plans().length,1);assert.equal(f.transfers().length,1);
});

test('leaving a detail aborts its pending plan and ignores old responses after another dialog is opened',async t=>{
  const f=await fixture(t),pending=deferred();f.setPlanHandler(()=>pending.promise);f.dialog.click('download',56);await until(()=>f.plans().length===1);const signal=f.plans()[0].signal;f.ui.close();assert.ok(signal.aborted);
  const next=await f.open();pending.resolve({versionId:34,fileId:56,path:'Z:/stale.safetensors'});await tick();await tick();assert.match(next.innerHTML,/Download this file/);assert.doesNotMatch(next.innerHTML,/stale|Review download/);assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);
});

test('failed fresh ownership checks disable download actions until a successful retry',async t=>{
  const f=await fixture(t);f.setVersionHandler(()=>Response.json({error:{message:'Cached model unavailable'}},{status:503}));const next=await f.open();assert.match(next.innerHTML,/Cached model unavailable/);assert.match(next.innerHTML,/data-c-action="download" data-value="56" disabled/);
  next.click('download',56);await tick();assert.equal(f.plans().length,0);
  f.setVersionHandler(()=>f.version());next.click('retry-version');await until(()=>!next.innerHTML.includes('Cached model unavailable')&&!next.innerHTML.includes('role="status"'));assert.doesNotMatch(next.innerHTML,/data-c-action="download" data-value="56" disabled/);
});

test('destination conflict keeps the review and a refreshed plan is confirmed before retry',async t=>{
  const f=await fixture(t);await f.review();f.setTransferHandler(()=>Response.json({error:{message:'Destination changed'}},{status:409}));f.dialog.click('start-download');await until(()=>f.dialog.innerHTML.includes('Destination changed'));
  assert.ok(f.dialog.open);f.setPlanHandler(body=>({...body,path:'Z:/new/model.safetensors',filename:'model.safetensors',group:'diffusion',rule:'category'}));f.dialog.click('refresh-download');await until(()=>f.dialog.innerHTML.includes('Z:/new/model.safetensors'));
  assert.equal(f.transfers().length,1);f.setTransferHandler(()=>({id:'download_2'}));f.dialog.click('start-download');await until(()=>f.toasts.length===1);assert.equal(f.transfers()[1].body.expectedDestination,'Z:/new/model.safetensors');
});

test('file picker escapes provider names and localizes labels in Korean',async t=>{
  const f=await fixture(t,{locale:'ko',files:[{id:56,name:'model <script> & "name".safetensors',hashes:{SHA256:'a'.repeat(64)}}]});
  assert.match(f.dialog.innerHTML,/모델 다운로드/);assert.match(f.dialog.innerHTML,/이 파일 다운로드/);assert.match(f.dialog.innerHTML,/&lt;script&gt; &amp; &quot;name&quot;/);assert.doesNotMatch(f.dialog.innerHTML,/<script>/);
});

test('Close and Escape abort a stalled initial lookup or plan without accepting delayed responses',async t=>{
  const f=await fixture(t),lookup=deferred();f.setVersionHandler(()=>lookup.promise);f.ui.open(f.version());const loading=f.dialogs.at(-1);
  assert.doesNotMatch(loading.innerHTML,/data-c-action="close-picker"[^>]*disabled/);
  const lookupCall=f.calls.filter(call=>call.route==='/api/civitai/versions/34').at(-1);loading.click('close-picker');assert.ok(loading.removed);assert.ok(lookupCall.signal.aborted);
  lookup.resolve(f.version());await tick();await tick();assert.equal(f.transfers().length,0);
  f.setVersionHandler(()=>f.version());const next=await f.open(),pending=deferred();f.setPlanHandler(()=>pending.promise);next.click('download',56);await until(()=>f.plans().length===1);
  assert.doesNotMatch(next.innerHTML,/data-c-action="close-picker"[^>]*disabled/);assert.ok(next.escape());assert.ok(next.removed);assert.ok(f.plans()[0].signal.aborted);
  pending.resolve({versionId:34,fileId:56,path:'Z:/cancelled.safetensors'});await tick();await tick();assert.equal(f.transfers().length,0);assert.equal(f.toasts.length,0);
});

test('Cancel stays available while a location refresh is pending but is blocked after the actual transfer starts',async t=>{
  const f=await fixture(t);await f.review();const pending=deferred();f.setPlanHandler(()=>pending.promise);f.dialog.click('refresh-download');await until(()=>f.plans().length===2);
  assert.doesNotMatch(f.dialog.innerHTML,/data-c-action="close-download"[^>]*disabled/);f.dialog.click('close-download');assert.ok(f.dialog.removed);assert.ok(f.plans()[1].signal.aborted);
  pending.resolve({versionId:34,fileId:56,path:'Z:/cancelled.safetensors'});await tick();await tick();assert.equal(f.transfers().length,0);
  f.setPlanHandler(body=>({...body,path:'Z:/fresh.safetensors'}));const next=await f.open();next.click('download',56);await until(()=>next.innerHTML.includes('Review download'));
  const transfer=deferred();f.setTransferHandler(()=>transfer.promise);next.click('start-download');await until(()=>f.transfers().length===1);
  assert.match(next.innerHTML,/data-c-action="close-download"[^>]*disabled/);next.click('close-download');next.escape();assert.equal(next.removed,false);
  transfer.resolve({id:'download_1'});await until(()=>f.toasts.length===1);assert.ok(next.removed);
});

test('disabled DOM actions are ignored even when no request is busy',async t=>{
  const f=await fixture(t);f.dialog.click('download',56,true);f.dialog.click('close-picker','',true);await tick();assert.equal(f.plans().length,0);assert.equal(f.dialog.removed,false);
});
