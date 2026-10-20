import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createAssetRecordRemoval} from '../src/asset-record-remove.js';
import {setLocale} from '../src/i18n.js';

const deferred=()=>{let resolve;const promise=new Promise(yes=>{resolve=yes;});return{promise,resolve};};
async function flush(){for(let i=0;i<8;i++)await tick();}
async function setup(t,{request}={}){
 const dom=new JSDOM('<button id="opener">Remove missing record</button>',{url:'http://localhost/'}),descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');
 Object.defineProperty(globalThis,'document',{configurable:true,value:dom.window.document});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 setLocale('en');const calls=[],applied=[],toasts=[];
 const component=createAssetRecordRemoval({request:async(...args)=>{calls.push(args);return request?request(...args):{removed:true,id:decodeURIComponent(args[0].split('/').at(-2))};},onApplied:items=>applied.push(items.map(item=>item.id)),toast:message=>toasts.push(message)});
 const open=items=>{document.getElementById('opener').focus();component.open(items);};
 const click=async action=>{const button=document.querySelector('[data-record-action="'+action+'"]');assert.ok(button);button.click();await flush();};
 t.after(()=>{component.close();dom.window.close();setLocale('en');descriptor?Object.defineProperty(globalThis,'document',descriptor):delete globalThis.document;});
 return{component,calls,applied,toasts,open,click,dom};
}
const missing=id=>({id,file:id==='one'?'<missing>.mp4':id+'.mp4',path:'C:/fixtures/'+id+'.mp4',availability:'missing'});

test('missing-record confirmation names exact targets, escapes filenames and cancellation submits nothing',async t=>{
 const f=await setup(t);f.open([missing('one'),missing('two')]);
 assert.equal(f.calls.length,0);assert.equal(document.querySelectorAll('.asset-operation-targets li').length,2);assert.match(document.querySelector('dialog').textContent,/<missing>\.mp4/);assert.equal(document.querySelector('missing'),null);
 assert.match(document.querySelector('dialog').textContent,/No files are deleted/);assert.match(document.querySelector('dialog').textContent,/cannot be undone/);
 assert.equal(document.activeElement.dataset.recordAction,'close');await f.click('close');assert.equal(document.querySelector('dialog'),null);assert.deepEqual(f.applied,[]);assert.equal(f.calls.length,0);assert.equal(document.activeElement.id,'opener');
 f.open(missing('one'));document.querySelector('dialog').dispatchEvent(new f.dom.window.Event('cancel',{cancelable:true}));assert.equal(document.querySelector('dialog'),null);assert.equal(f.calls.length,0);
});

test('partial record removal retains failures and never resubmits successes',async t=>{
 let failed=true;const f=await setup(t,{request:async route=>{const id=route.split('/').at(-2);if(id==='two'&&failed)throw new Error('The file exists again');return{removed:true,id};}});
 f.open([missing('one'),missing('two')]);await f.click('confirm');
 assert.deepEqual(f.calls.map(call=>[call[0],call[1],call[2]]),[['/api/gallery/images/one/record','DELETE',{}],['/api/gallery/images/two/record','DELETE',{}]]);
 assert.deepEqual(f.applied,[['one']]);assert.match(document.querySelector('[role="alert"]').textContent,/The file exists again/);assert.equal(document.querySelectorAll('.asset-operation-targets li').length,1);assert.equal(f.toasts.length,0);
 failed=false;await f.click('confirm');assert.deepEqual(f.calls.map(call=>call[0]),['/api/gallery/images/one/record','/api/gallery/images/two/record','/api/gallery/images/two/record']);assert.deepEqual(f.applied,[['one'],['two']]);assert.equal(document.querySelector('dialog'),null);assert.equal(f.toasts.length,1);
});

test('invalid availability or unconfirmed identity never reports successful record removal',async t=>{
 const f=await setup(t,{request:async()=>({removed:true,id:'different'})});
 for(const availability of ['available','unverified','offline']){f.open([{...missing('one'),availability}]);assert.equal(document.querySelector('dialog'),null);}
 assert.equal(f.calls.length,0);f.open(missing('one'));await f.click('confirm');assert.match(document.querySelector('[role="alert"]').textContent,/did not confirm/);assert.deepEqual(f.applied,[]);assert.equal(f.toasts.length,0);
});

test('duplicate confirmations are blocked and closing an in-flight batch stops later requests and callbacks',async t=>{
 const pending=deferred(),f=await setup(t,{request:()=>pending.promise});f.open([missing('one'),missing('two')]);
 document.querySelector('[data-record-action="confirm"]').click();document.querySelector('[data-record-action="confirm"]').click();await flush();assert.equal(f.calls.length,1);
 document.querySelector('dialog').dispatchEvent(new f.dom.window.Event('cancel',{cancelable:true}));assert.ok(document.querySelector('dialog'),'Escape cannot abandon a running request');
 f.component.close();pending.resolve({removed:true,id:'one'});await flush();assert.equal(f.calls.length,1);assert.deepEqual(f.applied,[]);assert.equal(f.toasts.length,0);assert.equal(document.querySelector('dialog'),null);
});
