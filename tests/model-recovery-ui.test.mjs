import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createModelFileActions } from '../src/model-actions.js';
import { setLocale } from '../src/i18n.js';

async function until(check) { for (let n=0;n<100&&!check();n++) await tick(); assert.ok(check()); }
function setup(t,handler) {
  const dom=new JSDOM('<!doctype html><body></body>',{url:'http://localhost/#assets/models'});
  const saved=new Map(['document','window','CustomEvent','fetch'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  Object.assign(globalThis,{document:dom.window.document,window:dom.window,CustomEvent:dom.window.CustomEvent,fetch:async(url,options={})=>Response.json(await handler(url,options))});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  setLocale('en');
  const ui=createModelFileActions({escapeHtml:value=>String(value??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('"','&quot;')});
  t.after(()=>{ui.close();dom.window.close();for(const[key,value]of saved)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
  return {ui,doc:dom.window.document};
}

test('Recovery lists only recoverable or unfinished files, and links other history to Activity',async t=>{
  const {ui,doc}=setup(t,()=>({items:[
    {id:'old',action:'rename',status:'committed',files:[{from:'C:\\Models\\old.safetensors',to:'C:\\Models\\new.safetensors'}]},
    {id:'saved',action:'quarantine',status:'committed',canRestore:true,files:[{from:'C:\\Models\\recover.safetensors',to:'C:\\Recovery\\recover.safetensors'}]},
    {id:'unfinished',action:'move',status:'recovery_required',canRestore:false,error:'Manual recovery needed',files:[{from:'C:\\Models\\unfinished.safetensors'}]},
  ]}));
  await ui.recovery();
  assert.equal(doc.querySelector('h2').textContent,'Model recovery');
  assert.equal(doc.querySelectorAll('.model-source-card').length,2);
  assert.doesNotMatch(doc.body.textContent,/old\.safetensors/);
  assert.match(doc.body.textContent,/recover\.safetensors/);
  assert.match(doc.body.textContent,/Manual recovery needed/);
  assert.equal(doc.querySelectorAll('[data-action="restore"]').length,1);
  assert.equal(doc.querySelector('[data-file-activity]').getAttribute('href'),'#activity/all?domain=assets&scope=model-files');
});

test('restoring still requires review and explicit apply, then shows only this result',async t=>{
  const calls=[];
  const {ui,doc}=setup(t,(url,options)=>{
    calls.push({url,body:options.body?JSON.parse(options.body):null});
    if(url.endsWith('/operations'))return {items:[{id:'recoverable',action:'quarantine',status:'committed',canRestore:true,files:[{from:'C:\\Models\\recover.safetensors'}]}]};
    if(url.endsWith('/restore/review'))return {review:{id:'review',nonce:'nonce',action:'restore',files:[{role:'model',from:'C:\\Recovery\\recover.safetensors',to:'C:\\Models\\recover.safetensors'}]}};
    if(url.endsWith('/apply'))return {operation:{id:'restored',action:'restore',status:'committed'}};
    throw Error(url);
  });
  await ui.recovery();
  doc.querySelector('[data-action="restore"]').click();
  await until(()=>doc.querySelector('[data-action="apply"]')&&!doc.querySelector('[data-action="apply"]').disabled);
  assert.deepEqual(calls.at(-1).body,{operationId:'recoverable'});
  assert.equal(calls.filter(c=>c.url.endsWith('/apply')).length,0);
  assert.match(doc.body.textContent,/Review every file/);
  doc.querySelector('[data-action="apply"]').click();
  await until(()=>doc.body.textContent.includes('File change completed.'));
  assert.deepEqual(calls.at(-1).body,{reviewId:'review',nonce:'nonce'});
  assert.equal(calls.filter(c=>c.url.endsWith('/operations')).length,1,'apply must not reload all historical file changes');
  assert.equal(doc.querySelectorAll('.model-source-card').length,0);
  assert.ok(doc.querySelector('[data-file-activity]'));
});
