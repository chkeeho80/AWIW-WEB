import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerAiSetup } from '../src/composer-ai-setup.js';
import { createPromptAi } from '../src/prompt-ai.js';
import { setLocale } from '../src/i18n.js';

async function settle(){for(let n=0;n<10;n++)await tick();}
const models=[['alpha','Alpha','one',true],['beta','Beta','two',true],['gamma','Gamma','three',false]].map(([id,name,family,installed])=>({id,name,family,installed,bytes:1024*1024}));
async function fixture(t,{runtime={},preferences={modelIds:['alpha','beta']}}={}){
  const dom=new JSDOM('<main id="owner"><textarea id="lyrics">Keep every Korean lyric 한국어</textarea><button id="setup">Set up AI</button><dialog id="owner-dialog" open><input value="Owner state"></dialog></main>',{url:'http://127.0.0.1:4173/#composer/music',pretendToBeVisual:true});
  const previous={};
  for(const key of ['document','window','AbortController','DOMException','CustomEvent','Event']){previous[key]=Object.getOwnPropertyDescriptor(globalThis,key);Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});}
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){if(this.open){this.open=false;this.dispatchEvent(new dom.window.Event('close'));}};
  setLocale('en');
  const f={dom,calls:[],closed:0,toasts:[],runtime:{ready:true,status:'ready',supported:true,models:structuredClone(models),selectedModelIds:['alpha','beta'],runtime:{platform:'win32-x64',backend:'cuda',installed:true},...runtime},preferences:structuredClone(preferences)};
  const fetcher=async(url,options={})=>{
    const body=options.body===undefined?undefined:JSON.parse(options.body);f.calls.push({url,method:options.method,body,headers:options.headers});
    if(url==='/api/prompts/ai/status')return Response.json({runtime:f.runtime,preferences:f.preferences,activeRun:null,runs:[]});
    if(url==='/api/prompts/ai/preferences'){
      if(f.saveGate)await f.saveGate;
      f.preferences={modelIds:body.modelIds};f.runtime={...f.runtime,selectedModelIds:body.modelIds};return Response.json({runtime:f.runtime,preferences:f.preferences});
    }
    if(url==='/api/prompts/ai/runtime/prepare'){
      f.runtime={...f.runtime,status:'preparing',ready:false,preparation:{downloadedBytes:25,totalBytes:100}};
      return Response.json({runtime:f.runtime});
    }
    if(url==='/api/prompts/ai/runtime/cancel'){
      f.runtime={...f.runtime,status:'not-prepared',ready:false};return Response.json({runtime:f.runtime});
    }
    throw new Error('Unexpected setup request '+url);
  };
  f.setup=createComposerAiSetup({fetcher,toast:value=>f.toasts.push(value),onClose:()=>{f.closed++;}});
  f.open=async()=>{f.dom.window.document.querySelector('#setup').focus();const dialog=f.setup.open();await settle();return dialog;};
  f.click=async action=>{f.dom.window.document.querySelector(`[data-composer-ai-setup] [data-p-ai-action="${action}"]`).click();await settle();};
  f.change=async(index,value)=>{const select=f.dom.window.document.querySelector(`[data-composer-ai-setup] [data-p-ai-field="model-${index}"]`);select.value=value;select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await settle();};
  t.after(()=>{f.setup.close({notify:false});dom.window.close();for(const [key,value] of Object.entries(previous))if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];setLocale('en');});
  return f;
}

test('Common AI setup reuses only the existing settings dialog and observes without mutating Composer work',async t=>{
  const f=await fixture(t),document=f.dom.window.document,owner=document.querySelector('#owner'),lyrics=document.querySelector('#lyrics'),before=owner.innerHTML,hash=f.dom.window.location.hash;
  const dialog=await f.open();assert.equal(dialog.open,true);assert.equal(f.setup.isOpen(),true);
  assert.equal(document.querySelectorAll('[data-p-ai-dialog=settings]').length,1);assert.equal(document.querySelector('[data-p-ai-dialog=candidates]'),null);assert.equal(document.querySelector('[data-p-ai-idea]'),null);
  assert.match(dialog.textContent,/Alpha/);assert.match(dialog.textContent,/Beta/);assert.match(dialog.textContent,/win32-x64.*cuda/);
  assert.ok(f.calls.length>0&&f.calls.every(call=>call.method==='GET'));assert.equal(owner.innerHTML,before);assert.equal(document.querySelector('#lyrics'),lyrics);assert.equal(f.dom.window.location.hash,hash);
  await f.click('close-dialog');assert.equal(f.setup.isOpen(),false);assert.equal(document.querySelector('[data-composer-ai-setup]'),null);assert.equal(document.querySelector('#owner-dialog').open,true);assert.equal(document.activeElement.id,'setup');assert.equal(f.closed,1);assert.equal(owner.innerHTML,before);
});

test('Opening or changing model controls never downloads or saves until the existing Save action is clicked',async t=>{
  const f=await fixture(t);await f.open();await f.change(0,'gamma');
  assert.equal(f.calls.filter(call=>call.method==='POST').length,0);
  await f.click('save-settings');
  const writes=f.calls.filter(call=>call.method==='POST');assert.equal(writes.length,1);assert.equal(writes[0].url,'/api/prompts/ai/preferences');assert.deepEqual(writes[0].body,{modelIds:['gamma','beta']});assert.equal(writes[0].headers['X-AWIW-Request'],'1');
  await f.click('close-dialog');await f.open();
  assert.equal(f.dom.window.document.querySelector('[data-p-ai-field="model-0"]').value,'gamma');assert.equal(f.dom.window.document.querySelector('#lyrics').value,'Keep every Korean lyric 한국어');assert.equal(f.calls.some(call=>call.url.endsWith('/runtime/prepare')),false);
});

test('Model preparation and cancellation remain separate explicit user actions',async t=>{
  const f=await fixture(t,{runtime:{ready:false,status:'not-prepared'}});await f.open();
  assert.equal(f.calls.some(call=>call.method==='POST'),false);
  await f.click('prepare');assert.equal(f.calls.filter(call=>call.url.endsWith('/runtime/prepare')).length,1);
  assert.equal(f.dom.window.document.querySelector('[data-composer-ai-setup] progress').value,25);
  await f.click('cancel-prepare');assert.equal(f.calls.filter(call=>call.url.endsWith('/runtime/cancel')).length,1);
});

test('Closing or disposing a downloading dialog never cancels the background operation',async t=>{
  const f=await fixture(t,{runtime:{ready:false,status:'not-prepared'}});await f.open();await f.click('prepare');
  f.setup.close({notify:false,restoreFocus:false});await settle();
  assert.equal(f.runtime.status,'preparing');assert.equal(f.calls.some(call=>call.url.endsWith('/runtime/cancel')),false);assert.equal(f.closed,0);assert.equal(f.dom.window.document.querySelector('#owner-dialog').open,true);
  await f.open();assert.ok(f.dom.window.document.querySelector('[data-p-ai-action=cancel-prepare]'));assert.equal(f.calls.filter(call=>call.url.endsWith('/runtime/prepare')).length,1);
});

test('A settings reply after unmount cannot reopen the old dialog, replace authoring fields or toast success',async t=>{
  const f=await fixture(t);await f.open();await f.change(0,'gamma');
  let release;f.saveGate=new Promise(resolve=>{release=resolve;});
  f.dom.window.document.querySelector('[data-p-ai-action=save-settings]').click();await settle();f.setup.close({notify:false});
  f.dom.window.document.querySelector('#lyrics').value='Newer unsaved work';release();await settle();
  assert.equal(f.setup.isOpen(),false);assert.equal(f.dom.window.document.querySelector('[data-composer-ai-setup]'),null);assert.equal(f.dom.window.document.querySelector('#lyrics').value,'Newer unsaved work');assert.deepEqual(f.toasts,[]);
});

test('Escape and replacing another shared setup close only their own modal and notify once',async t=>{
  const f=await fixture(t);await f.open();
  f.dom.window.document.querySelector('[data-p-ai-dialog=settings]').dispatchEvent(new f.dom.window.Event('cancel',{cancelable:true}));await settle();assert.equal(f.closed,1);assert.equal(f.setup.isOpen(),false);
  await f.open();
  const other=createComposerAiSetup({fetcher:async()=>Response.json({runtime:f.runtime,preferences:f.preferences,activeRun:null,runs:[]}),onClose:()=>Promise.reject(new Error('An owner already unmounted.'))});
  other.open();await settle();assert.equal(f.setup.isOpen(),false);assert.equal(f.closed,2);assert.equal(f.dom.window.document.querySelectorAll('[data-composer-ai-setup]').length,1);assert.equal(f.dom.window.document.querySelector('#owner-dialog').open,true);other.close();await settle();
});

test('Settings-only rendering does not need a Prompt draft or include generation inputs',()=>{
  const ai=createPromptAi({getDraft:()=>assert.fail('Settings must not read a prompt draft.')});
  const html=ai.renderSettings();assert.match(html,/data-p-ai-dialog="settings"/);assert.doesNotMatch(html,/data-p-ai-field="(?:topic|feedback|requiredPhrases)"|data-p-ai-action="generate"|data-p-ai-dialog="candidates"/);
});
