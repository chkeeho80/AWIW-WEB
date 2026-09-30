import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createModelProvenance} from '../src/model-provenance.js';
import {setLocale} from '../src/i18n.js';

const hash='a'.repeat(64);
const snapshot=()=>({asset:{id:'one',sha256:hash,primarySourceId:'civitai',localInstances:[{id:'one',file:'a.safetensors',path:'C:/Models/a.safetensors'},{id:'copy',file:'a.safetensors',path:'D:/Models/a.safetensors'}]},sources:[
 {id:'civitai',provider:'civitai',url:'https://civitai.com/models/1',verified:true,sha256:hash,primaryEligible:true,status:'available',metadata:{name:'Model <one>',version:'v1'},lastChecked:'2026-09-27T12:00:00Z'},
 {id:'hf',provider:'huggingface',url:'https://huggingface.co/author/model',verified:true,sha256:hash,primaryEligible:true,official:true,officialBasis:'user-declared',status:'unavailable',error:'Temporarily unavailable',metadata:{name:'Author model'}},
 {id:'archive',provider:'civarchive',url:'https://civarchive.com/models/1',verified:false,primaryEligible:false,status:'linked',metadata:{name:'Archived model'}},
 ],archiveLookupUrl:'https://civarchive.com/sha256/'+hash});
async function setup(t,{readError=false}={}){
 const dom=new JSDOM('<main></main>',{url:'http://localhost/'}),saved=new Map(['document','AbortController'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));globalThis.document=dom.window.document;globalThis.AbortController=dom.window.AbortController;
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 const root=document.querySelector('main'),calls=[],opens=[],applied=[];let data=snapshot(),item={id:'one'},hold=null;
 const component=createModelProvenance({getItem:()=>item,onChange:()=>{root.innerHTML=component.render(item);},onApplied:id=>applied.push(id),openModel:id=>opens.push(id),request:async(path,method='GET',body)=>{calls.push({path,method,body});if(hold)await hold;if(readError&&method==='GET')throw new Error('offline');if(method==='GET')return data;if(path.endsWith('/primary'))data.asset.primarySourceId=body.sourceId;return{};}});
 const controller=new AbortController();component.mount(root,controller.signal);setLocale('en');await component.load(item);
 t.after(()=>{component.dispose();controller.abort();dom.window.close();setLocale('en');for(const[k,v]of saved)v?Object.defineProperty(globalThis,k,v):delete globalThis[k];});
 const settle=async()=>{for(let n=0;n<12;n++)await tick();};
 const click=async(action,id='')=>{root.querySelector('[data-provenance-action="'+action+'"]'+(id?'[data-source-id="'+id+'"]':'')).click();await settle();};
 return{root,component,calls,opens,applied,click,settle,dom,get data(){return data;},set data(value){data=value;},set item(value){item=value;},holdNext(){let release;hold=new Promise(resolve=>release=()=>{hold=null;resolve();});return release;}};
}

test('source tab reads cached data only, labels identity evidence separately from publisher designation',async t=>{
 const x=await setup(t);assert.deepEqual(x.calls.map(call=>call.method),['GET']);assert.match(x.root.textContent,/designated by you/);assert.match(x.root.textContent,/saved match and metadata are kept/);assert.match(x.root.textContent,/Identity not verified/);assert.equal(x.root.querySelector('one'),null);assert.match(x.root.textContent,/Model <one>/);
 assert.equal(x.root.querySelector('[data-provenance-action="primary"][data-source-id="archive"]'),null);assert.ok(x.root.querySelector('[data-provenance-action="primary"][data-source-id="hf"]'));
 assert.equal(x.root.querySelectorAll('.model-provenance-copies li').length,2);await x.click('open-copy','copy');assert.deepEqual(x.opens,['copy']);assert.equal(x.calls.length,1);
});

test('changing primary source uses the source identifier then re-reads the saved view',async t=>{
 const x=await setup(t);await x.click('primary','hf');assert.deepEqual(x.calls[1],{path:'/api/asset-provenance/models/one/primary',method:'POST',body:{sourceId:'hf'}});assert.equal(x.calls[2].method,'GET');assert.match(x.root.querySelector('.is-primary').textContent,/Hugging Face/);
 assert.deepEqual(x.applied,['one']);await x.click('automatic');assert.equal(x.calls[3].body.sourceId,null);assert.deepEqual(x.applied,['one','one']);
});

test('source linking requires an explicit submit, preserves errors, and flags official status as user supplied',async t=>{
 const x=await setup(t);await x.click('add');assert.equal(x.calls.length,1);const form=document.querySelector('dialog form');form.elements.url.value='https://huggingface.co/author/model';form.elements.official.checked=true;form.dispatchEvent(new x.dom.window.Event('submit',{bubbles:true,cancelable:true}));await x.settle();
 assert.deepEqual(x.calls[1],{path:'/api/asset-provenance/models/one/sources',method:'POST',body:{url:'https://huggingface.co/author/model',official:true}});assert.equal(document.querySelector('dialog'),null);
});

test('removing a source link is independently confirmed and does not target a model file',async t=>{
 const x=await setup(t);await x.click('remove','hf');assert.equal(x.calls.length,1);assert.match(x.root.querySelector('.model-provenance-confirm').textContent,/local model file stays in place/);await x.click('cancel-remove');assert.equal(x.calls.length,1);await x.click('remove','hf');await x.click('confirm-remove','hf');assert.equal(x.calls[1].method,'DELETE');assert.equal(x.calls[1].path,'/api/asset-provenance/models/one/sources/hf');
});

test('late source reads cannot paint another model or reopen a disposed panel',async t=>{
 const x=await setup(t),release=x.holdNext();const task=x.component.load({id:'one'},{force:true});x.item={id:'other'};x.root.innerHTML='other model';release();await task;assert.equal(x.root.textContent,'other model');x.component.dispose();assert.equal(x.component.render({id:'one'}).includes('Model &lt;one&gt;'),false);
});

test('unavailable cached endpoint stays a small recoverable section error and renders no unsafe source URL',async t=>{
 const x=await setup(t,{readError:true});assert.match(x.root.querySelector('[role="alert"]').textContent,/offline/);assert.ok(x.root.querySelector('[data-provenance-action="sync"]'));
});

test('missing or unsafe source addresses never become visit links',async t=>{
 const x=await setup(t);x.data.sources[0].url=null;x.data.sources[1].url='javascript:alert(1)';x.data.sources[2].url='http://civarchive.com/models/1';await x.component.load({id:'one'},{force:true});assert.equal(x.root.querySelectorAll('.model-provenance-actions a').length,0);assert.ok(x.root.querySelector('[data-provenance-action="sync"][data-source-id="civitai"]'));
});

test('automatic primary source is identified without a redundant reset action',async t=>{
 const x=await setup(t);x.data.asset.primarySelection='automatic';await x.component.load({id:'one'},{force:true});assert.match(x.root.querySelector('.is-primary').textContent,/Primary · Auto/);assert.equal(x.root.querySelector('[data-provenance-action="automatic"]'),null);
});

test('queued forced read does not restart after disposing the source panel',async t=>{
 const x=await setup(t),release=x.holdNext(),first=x.component.load({id:'one'},{force:true}),second=x.component.load({id:'one'},{force:true});assert.equal(x.calls.length,2);x.component.dispose();release();await Promise.all([first,second]);assert.equal(x.calls.length,2);assert.deepEqual(x.applied,[]);
});

test('archived identity and verified mirrors have distinct roles and archive checks can refresh metadata',async t=>{
 const x=await setup(t);x.data.sources[2]={...x.data.sources[2],verified:true,sha256:hash,primaryEligible:true,role:'archive',currentFileMismatch:true,originalUrl:'https://civitai.com/models/1?modelVersionId=2',archivedAt:'2026-06-05T12:00:00Z'};x.data.sources[1]={...x.data.sources[1],official:false,role:'mirror'};
 await x.component.load({id:'one'},{force:true});
 assert.match(x.root.textContent,/archived listing includes a file with your exact SHA-256/);assert.match(x.root.textContent,/shared model\/version page/);assert.match(x.root.textContent,/Verified file mirror/);assert.doesNotMatch(x.root.textContent,/This metadata describes your older file/);
 assert.match(x.root.textContent,/current Civitai download has a different SHA-256/);assert.equal(x.root.querySelector('a[href="https://civitai.com/models/1?modelVersionId=2"]').textContent,'Original Civitai page ↗');
 await x.click('sync','archive');assert.ok(x.calls.some(call=>call.method==='POST'&&call.body?.sourceId==='archive'));
});

test('different-hash related files are separated, compared, and never offer primary selection',async t=>{
 const x=await setup(t),other='b'.repeat(64);x.data.relatedReferences=[{provider:'civitai',url:'https://civitai.com/models/1?modelVersionId=2',name:'Same title',file:'same.safetensors',fileId:99,sha256:other,primaryEligible:false,metadataSynced:false}];await x.component.load({id:'one'},{force:true});
 const section=x.root.querySelector('.model-provenance-related');assert.match(section.textContent,/different files/);assert.match(section.textContent,/not applied to this asset/);assert.match(section.textContent,new RegExp(hash));assert.match(section.textContent,new RegExp(other));assert.equal(section.querySelector('[data-provenance-action="primary"]'),null);assert.equal(section.querySelector('img'),null);assert.equal(section.querySelectorAll('a').length,1);
});
