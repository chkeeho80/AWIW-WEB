import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createAssetDelete} from '../src/asset-delete.js';
import {setLocale} from '../src/i18n.js';

async function setup(t,{failure=false,partial=false,multiple=false}={}){
  const dom=new JSDOM('<button id="opener">Delete</button>',{url:'http://localhost/'});
  const saved=Object.fromEntries(['document','fetch'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  Object.defineProperty(globalThis,'document',{configurable:true,value:dom.window.document});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],deleted=[],toasts=[];setLocale('en');
  globalThis.fetch=async(url,options)=>{const body=JSON.parse(options.body);calls.push({url,body});return{ok:true,json:async()=>url.endsWith('/review')?{review:{id:'review',nonce:'token',items:body.items.map(item=>({...item,name:item.assetId,files:[{path:'C:/test/a.png'}]})),warnings:[]}}:{operation:{status:failure?'failed':partial?'partial':'completed',error:failure?'file locked':partial?'second file locked':'',items:partial?[{assetId:'one',status:'completed'},{assetId:'two',status:'failed',error:'second file locked'}]:[]},assets:failure?[]:[{id:'one',kind:'image'}]}};};
  const component=createAssetDelete({onDeleted:asset=>deleted.push(asset),toast:v=>toasts.push(v)});document.getElementById('opener').focus();component.open(multiple?[{kind:'image',id:'one',file:'<test>.png',path:'C:/test/a.png'},{kind:'image',id:'two',file:'second.png',path:'C:/test/b.png'}]:{kind:'image',id:'one',file:'<test>.png',path:'C:/test/a.png'});
  t.after(()=>{component.close();dom.window.close();for(const [key,value]of Object.entries(saved))value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  const click=async action=>{document.querySelector(`[data-delete-action="${action}"]`).click();for(let i=0;i<8;i++)await tick();};
  return {component,calls,deleted,toasts,click,dom};
}
test('two distinct confirmations and checkbox choice precede destructive request',async t=>{
  const x=await setup(t);assert.equal(x.calls.length,0);assert.equal(document.querySelector('[data-delete-metadata]').checked,false);assert.equal(document.activeElement.dataset.deleteAction,'close');assert.match(document.querySelector('dialog').textContent,/<test>.png/);assert.equal(document.querySelector('test'),null);
  const checkbox=document.querySelector('[data-delete-metadata]');checkbox.checked=true;checkbox.dispatchEvent(new x.dom.window.Event('change',{bubbles:true}));
  await x.click('review');assert.equal(x.calls.length,1);assert.equal(x.calls[0].body.deleteMetadata,true);assert.ok(document.querySelector('[data-delete-action="recycle"]'));assert.equal(x.deleted.length,0);
  await x.click('recycle');assert.equal(x.calls.length,2);assert.deepEqual(x.calls[1].body,{reviewId:'review',nonce:'token',mode:'recycle'});assert.equal(x.deleted.length,1);assert.equal(document.querySelector('dialog'),null);assert.equal(document.activeElement.id,'opener');
});
for(const mode of ['recycle','permanent'])for(const cancelAt of ['initial','final'])test(`${mode}: cancel ${cancelAt} confirmation with metadata checked never submits deletion`,async t=>{
  const x=await setup(t,{mode}),checkbox=document.querySelector('[data-delete-metadata]');
  checkbox.checked=true;checkbox.dispatchEvent(new x.dom.window.Event('change',{bubbles:true}));
  assert.equal(x.calls.length,0);assert.match(document.querySelector('.asset-delete-pending').textContent,/Nothing has been deleted yet/);
  if(cancelAt==='final'){
    await x.click('review');assert.equal(x.calls.length,1);assert.equal(x.calls[0].body.deleteMetadata,true);
    assert.match(document.querySelector('.asset-delete-pending').textContent,/Cancel keeps files and records unchanged/);
    assert.match(document.querySelector('dd').textContent,/Delete saved metadata/);
  }
  await x.click('close');assert.equal(x.calls.length,cancelAt==='final'?1:0);assert.equal(x.deleted.length,0);assert.equal(x.toasts.length,0);assert.equal(document.querySelector('dialog'),null);
});

test('Escape on final confirmation cancels without applying a checked metadata deletion',async t=>{
  const x=await setup(t),checkbox=document.querySelector('[data-delete-metadata]');checkbox.checked=true;checkbox.dispatchEvent(new x.dom.window.Event('change',{bubbles:true}));await x.click('review');
  document.querySelector('dialog').dispatchEvent(new x.dom.window.Event('cancel',{cancelable:true}));
  assert.equal(document.querySelector('dialog'),null);assert.equal(x.calls.length,1);assert.equal(x.deleted.length,0);assert.equal(document.activeElement.id,'opener');
});
test('back allows revising metadata choice before a new review',async t=>{const x=await setup(t);await x.click('review');await x.click('back');assert.equal(document.querySelector('[data-delete-metadata]').checked,false);assert.equal(document.querySelector('[data-delete-action="recycle"]'),null);});
test('failed deletion stays visible without success or refresh callback',async t=>{const x=await setup(t,{failure:true});await x.click('review');await x.click('recycle');assert.match(document.querySelector('[role="alert"]').textContent,/file locked/);assert.equal(x.deleted.length,0);assert.equal(x.toasts.length,0);assert.equal(document.querySelector('[data-delete-action="recycle"]'),null);});
test('both deletion methods appear only in final confirmation; permanent deletion is explicit',async t=>{const x=await setup(t);assert.equal(document.querySelector('[data-delete-action="permanent"]'),null);await x.click('review');assert.equal(x.calls[0].body.mode,undefined);assert.ok(document.querySelector('[data-delete-action="recycle"]'));assert.ok(document.querySelector('[data-delete-action="permanent"]'));assert.match(document.querySelector('dialog').textContent,/cannot be undone/);await x.click('permanent');assert.equal(x.calls[1].body.mode,'permanent');});

test('batch confirmation lists targets, performs one review and preserves partial results',async t=>{const x=await setup(t,{multiple:true,partial:true});assert.equal(document.querySelectorAll('.asset-operation-targets li').length,2);await x.click('review');assert.deepEqual(x.calls[0].body.items,[{kind:'image',assetId:'one'},{kind:'image',assetId:'two'}]);assert.equal(x.deleted.length,0);await x.click('recycle');assert.deepEqual(x.deleted.map(item=>item.id),['one']);assert.match(document.querySelector('[role="alert"]').textContent,/second file locked/);assert.equal(document.querySelector('[data-delete-action="permanent"]'),null);assert.equal(x.toasts.length,0);});
