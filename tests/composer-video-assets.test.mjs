import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createVideoAssetPicker } from '../src/composer-video-assets.js';
import { setLocale } from '../src/i18n.js';

const video=(id,extra={})=>({id,file:id+'.mp4',mediaType:'video',format:'mp4',availability:'available',width:512,height:320,duration:3.4,thumbnailUrl:`/api/gallery/images/${id}/thumbnail?v=abc`,...extra});
const json=value=>new Response(JSON.stringify(value));
async function until(check){for(let n=0;n<100;n++){if(check())return;await pause(10);}assert.fail('Picker did not settle');}
function setup(t,options={}){
 const dom=new JSDOM('<button id="open">Open</button>',{url:'http://localhost:4173'});
 const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');Object.defineProperty(globalThis,'document',{configurable:true,value:dom.window.document});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const calls=[],selected=[];
 const picker=createVideoAssetPicker({fetcher:async(url,init)=>{calls.push({url,init});return options.fetcher?options.fetcher(url,init):json({items:[video('one'),video('missing',{availability:'missing'})],total:2});},onSelect:options.onSelect||((item)=>selected.push(item))});
 const opener=document.querySelector('#open');opener.focus();picker.open();
 t.after(()=>{picker.destroy();dom.window.close();setLocale('en');if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;});
 return{dom,picker,calls,selected,opener,root:()=>document.querySelector('dialog'),click:selector=>document.querySelector(selector).click()};
}
test('picker loads videos only and sends a registered identity to the bin; missing files cannot be added',async t=>{
 const f=setup(t);await until(()=>f.root().querySelector('[data-va-add=one]'));
 assert.equal(new URL(f.calls[0].url,'http://local').searchParams.get('mediaType'),'video');
 assert.equal(f.root().querySelector('[data-va-add=missing]').disabled,true);
 f.click('[data-va-add=one]');await until(()=>f.root().textContent.includes('Added one.mp4'));
 assert.equal(f.selected[0].id,'one');assert.equal(f.root().querySelector('[data-va-add=one]').disabled,true);
 assert.ok(f.calls.every(call=>!call.init.method));f.click('[data-va-action=close]');assert.equal(f.root(),null);assert.equal(document.activeElement,f.opener);
});
test('failed imports remain retryable and malicious remote thumbnails are not rendered',async t=>{
 let attempts=0;const f=setup(t,{fetcher:async()=>json({items:[video('bad',{thumbnailUrl:'https://outside/private.png',file:'<script>x</script>.mp4'})],total:1}),onSelect:async()=>{attempts++;throw new Error('Original changed. Rescan the folder.');}});
 await until(()=>f.root().querySelector('[data-va-add=bad]'));assert.equal(f.root().querySelector('img'),null);assert.equal(f.root().querySelector('script'),null);
 f.click('[data-va-add=bad]');await until(()=>f.root().textContent.includes('Original changed'));
 assert.equal(f.root().querySelector('[data-va-add=bad]').disabled,false);assert.equal(attempts,1);
});
test('search cancels old responses, paginates on the server and closing prevents late results',async t=>{
 let initialResolve,lateResolve;
 const f=setup(t,{fetcher:async(url)=>{const q=new URL(url,'http://local').searchParams;if(!q.get('q'))return new Promise(resolve=>initialResolve=resolve);if(q.get('q')==='later')return new Promise(resolve=>lateResolve=resolve);return json({items:[video('found')],total:30});}});
 const search=f.root().querySelector('[data-va-search]');search.value='boat';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
 await until(()=>f.root().querySelector('[data-va-add=found]'));assert.equal(f.calls[0].init.signal.aborted,true);
 initialResolve(json({items:[video('stale')],total:1}));await pause(20);assert.equal(f.root().querySelector('[data-va-add=stale]'),null);
 f.click('[data-va-action=next]');await until(()=>new URL(f.calls.at(-1).url,'http://local').searchParams.get('offset')==='24');
 search.value='later';search.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));await until(()=>lateResolve);f.picker.close();lateResolve(json({items:[video('late')],total:1}));await pause(20);assert.equal(f.root(),null);
});
test('picker empty state and controls are localized and an unavailable import is not marked added',async t=>{
 setLocale('ko');const f=setup(t,{onSelect:async()=>false});await until(()=>f.root().querySelector('[data-va-add=one]'));
 assert.match(f.root().textContent,/자산에서 영상 추가/);f.click('[data-va-add=one]');await pause(20);assert.equal(f.root().querySelector('[data-va-add=one]').textContent,'클립에 추가');
});
