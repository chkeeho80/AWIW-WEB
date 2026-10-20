import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createModels} from '../src/models.js';
import {setLocale} from '../src/i18n.js';

async function flush(){for(let i=0;i<8;i++)await tick();}
async function until(predicate){for(let i=0;i<100&&!predicate();i++)await tick();assert.ok(predicate(),'The Models missing-record interaction did not finish.');}
async function setup(t,{onRemove}={}){
 const dom=new JSDOM('<html data-motion="reduced"><body><main id="workspace"></main></body></html>',{url:'http://localhost:4173/#assets/models'});
 const keys=['window','document','navigator','sessionStorage','localStorage','AbortController','AbortSignal','CustomEvent','FormData','Image','fetch','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys.filter(key=>!['fetch','setTimeout','clearTimeout'].includes(key)))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
 dom.window.scrollTo=()=>{};dom.window.HTMLMediaElement.prototype.pause=function(){};dom.window.HTMLMediaElement.prototype.load=function(){};
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 let timerId=0;const timers=new Map();globalThis.setTimeout=(callback,ms)=>{const id=++timerId;timers.set(id,{callback,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 const calls=[],toasts=[],changes=[],records=new Map();
 for(const [id,availability,remoteOnly]of [['one','missing',false],['two','missing',false],['available','available',false],['unverified','unverified',false],['remote','missing',true]])records.set(id,{id,file:id+'.safetensors',displayName:id,path:'X:/fixtures/'+id+'.safetensors',group:'loras',family:'IL',kind:'LoRA',sourceId:'source',availability,remoteOnly,hasPreview:false,sizeBytes:1024,modifiedAt:'2026-10-18T00:00:00Z',metadataSummary:{}});
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost:4173'),method=options.method||'GET',call={path:parsed.pathname,method,body:options.body===undefined?undefined:JSON.parse(options.body)};calls.push(call);
  if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
  if(call.path==='/api/model-assets/sources')return Response.json({items:[{id:'source',name:'Fixtures',path:'X:/fixtures',modelCount:records.size,status:'ready',watchEnabled:false}]});
  if(call.path==='/api/model-assets')return Response.json({items:structuredClone([...records.values()]),total:records.size,facets:{groups:[{id:'loras',count:records.size}],statuses:[],familyGroups:[],folders:[]}});
  if(method==='GET'&&/^\/api\/model-assets\/[^/]+$/.test(call.path))call.path=call.path.replace('/api/model-assets/','/api/models/');
  const match=call.path.match(/^\/api\/models\/([^/]+)(\/(record|related-images))?$/);
  if(match){const id=decodeURIComponent(match[1]);if(match[3]==='record'){assert.equal(method,'DELETE');if(onRemove){const response=await onRemove({id,records,calls});if(response)return response;}records.delete(id);return Response.json({removed:true,id});}if(match[3]==='related-images')return Response.json({items:[],total:0,coverage:{indexedImages:0,metadataReadImages:0}});assert.equal(method,'GET');return records.has(id)?Response.json({...structuredClone(records.get(id)),metadata:{},triggerWords:[]}):Response.json({error:{message:'Not indexed'}},{status:404});}
  assert.fail('Unexpected Models request '+method+' '+url);
 };
 setLocale('en');const root=document.getElementById('workspace'),ui=createModels({toast:message=>toasts.push(message),onDetailChange:(...args)=>changes.push(args)});
 t.after(()=>{ui.unmount();dom.window.close();setLocale('en');for(const[key,descriptor]of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
 root.innerHTML=ui.render();ui.mount(root);await until(()=>root.querySelector('[data-model-card="one"]'));await flush();
 const click=async(selector,scope=root)=>{const node=scope.querySelector(selector);assert.ok(node,'Expected control '+selector);node.click();await flush();return node;};
 const select=async id=>click('[data-m-select-item="'+id+'"]');
 const forgedBatch=async()=>{const button=document.createElement('button');button.dataset.mAction='batch-remove-records';root.append(button);button.click();await flush();button.remove();};
 return{dom,root,ui,calls,toasts,changes,records,click,select,forgedBatch};
}

test('Models all-missing selection opens an exact record-only confirmation and cancellation changes nothing',async t=>{
 const f=await setup(t);await f.click('[data-m-action="selection-mode"]');await f.select('one');await f.select('two');
 assert.ok(f.root.querySelector('[data-m-action="batch-remove-records"]'));assert.equal(f.root.querySelector('[data-m-action="batch-delete"]').disabled,true);
 await f.click('[data-m-action="batch-remove-records"]');assert.equal(document.querySelectorAll('.asset-operation-targets li').length,2);assert.match(document.querySelector('dialog.asset-delete-dialog').textContent,/one\.safetensors/);assert.match(document.querySelector('dialog.asset-delete-dialog').textContent,/No files are deleted/);
 await f.click('[data-record-action="close"]',document);assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);assert.equal(f.records.size,5);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('mixed, unverified and remote selections cannot invoke Models missing-record cleanup',async t=>{
 const f=await setup(t);await f.click('[data-m-action="selection-mode"]');await f.select('one');
 for(const id of ['available','unverified','remote']){await f.select(id);assert.equal(f.root.querySelector('[data-m-action="batch-remove-records"]'),null);await f.forgedBatch();assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);await f.select(id);}
 await f.click('[data-m-action="clear-selection"]');await f.forgedBatch();assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('Models batch cleanup keeps failed entries selected, refreshes counts and never retries successful ids',async t=>{
 let blocked=true;const f=await setup(t,{onRemove:({id})=>id==='two'&&blocked?Response.json({error:{message:'The model file exists again'}},{status:409}):undefined});
 await f.click('[data-m-action="selection-mode"]');await f.select('one');await f.select('two');await f.click('[data-m-action="batch-remove-records"]');await f.click('[data-record-action="confirm"]',document);
 assert.equal(f.records.has('one'),false);assert.equal(f.records.has('two'),true);assert.equal(f.root.querySelector('[data-model-card="one"]'),null);assert.equal(f.root.querySelector('[data-m-select-item="two"]').checked,true);assert.match(document.querySelector('[role="alert"]').textContent,/The model file exists again/);assert.equal(document.querySelectorAll('.asset-operation-targets li').length,1);assert.match(f.root.querySelector('.model-selection-bar').textContent,/1 selected/);
 blocked=false;await f.click('[data-record-action="confirm"]',document);await until(()=>!document.querySelector('dialog.asset-delete-dialog'));
 assert.deepEqual(f.calls.filter(call=>call.method!=='GET'),[{path:'/api/models/one/record',method:'DELETE',body:{}},{path:'/api/models/two/record',method:'DELETE',body:{}},{path:'/api/models/two/record',method:'DELETE',body:{}}]);assert.equal(f.records.size,3);assert.equal(f.root.querySelector('[data-model-card="two"]'),null);assert.match(f.root.querySelector('.model-selection-bar').textContent,/0 selected/);assert.equal(f.toasts.length,1);
});

test('Models batch cleanup closes a removed selected detail and leaves other records intact',async t=>{
 const f=await setup(t);await f.click('[data-m-action="selection-mode"]');await f.select('one');await f.ui.open('one',{navigate:false});await until(()=>f.root.querySelector('[data-m-action="request-remove-record"]'));
 await f.forgedBatch();await f.click('[data-record-action="confirm"]',document);await until(()=>!f.ui.hasDetail()&&!document.querySelector('dialog.asset-delete-dialog'));
 assert.equal(f.records.has('one'),false);assert.equal(f.records.size,4);assert.ok(f.changes.some(change=>change[0]===null));assert.equal(f.root.querySelector('[data-model-card="one"]'),null);
});

test('Models unmount closes an unconfirmed batch and does not remove its selected records',async t=>{
 const f=await setup(t);await f.click('[data-m-action="selection-mode"]');await f.select('one');await f.click('[data-m-action="batch-remove-records"]');f.ui.unmount();assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);assert.ok(f.calls.every(call=>call.method==='GET'));assert.equal(f.records.size,5);
});
