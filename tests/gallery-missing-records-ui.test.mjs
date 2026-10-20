import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createGallery} from '../src/gallery.js';
import {setLocale} from '../src/i18n.js';

async function flush(){for(let i=0;i<8;i++)await tick();}
async function until(predicate){for(let i=0;i<100&&!predicate();i++)await tick();assert.ok(predicate(),'The missing-record interaction did not finish.');}
async function setup(t,{mediaType='',onRemove}={}){
 const dom=new JSDOM('<html data-motion="reduced"><body><main id="workspace"></main></body></html>',{url:'http://localhost:4173/#assets/videos'});
 const keys=['window','document','navigator','sessionStorage','localStorage','AbortController','CustomEvent','FormData','Image','fetch','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys.filter(key=>!['fetch','setTimeout','clearTimeout'].includes(key)))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
 dom.window.scrollTo=()=>{};dom.window.HTMLMediaElement.prototype.pause=function(){};dom.window.HTMLMediaElement.prototype.load=function(){};
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
 let timerId=0;const timers=new Map();globalThis.setTimeout=(callback,ms)=>{const id=++timerId;timers.set(id,{callback,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 const calls=[],toasts=[],changes=[],records=new Map();
 for(const [id,type,availability]of [['image','image','missing'],['video','video','missing'],['audio','audio','missing'],['available','image','available'],['unverified','image','unverified']]){
  const format=type==='video'?'mp4':type==='audio'?'flac':'png',metadata={status:'available',positive:'Saved prompt',negative:'',parameters:[],references:[]};
  records.set(id,{id,file:id+'.'+format,path:'X:/fixtures/'+id+'.'+format,mediaType:type,format,sourceId:'source',sourceName:'Fixtures',availability,favorite:false,size:1024,width:512,height:512,modified:'2026-10-18T00:00:00Z',summary:{metadataStatus:'available'},metadata,originalMetadata:metadata,annotation:{notes:''},relations:[],collections:[],...(type==='audio'?{audio:{title:'Missing music',duration:10}}:{})});
 }
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost:4173'),method=options.method||'GET',call={path:parsed.pathname,method,body:options.body===undefined?undefined:JSON.parse(options.body)};calls.push(call);
  if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
  if(call.path==='/api/gallery/sources')return Response.json({items:[{id:'source',name:'Fixtures',path:'X:/fixtures',count:records.size,status:'ready',watchEnabled:false}]});
  if(call.path==='/api/gallery/collections')return Response.json({items:[]});
  if(call.path==='/api/gallery/images'){const type=parsed.searchParams.get('mediaType'),items=[...records.values()].filter(item=>!['image','video','audio'].includes(type)||item.mediaType===type);return Response.json({items:structuredClone(items),total:items.length,folders:[],favorites:0,searchIndex:{pending:0,presencePending:0}});}
  const match=call.path.match(/^\/api\/gallery\/images\/([^/]+)(\/record)?$/);
  if(match){const id=decodeURIComponent(match[1]);if(match[2]){assert.equal(method,'DELETE');if(onRemove){const response=await onRemove({id,records,calls});if(response)return response;}records.delete(id);return Response.json({removed:true,id});}assert.equal(method,'GET');return records.has(id)?Response.json(structuredClone(records.get(id))):Response.json({error:{message:'Not indexed'}},{status:404});}
  assert.fail('Unexpected Gallery request '+method+' '+url);
 };
 setLocale('en');const root=document.getElementById('workspace'),ui=createGallery({mediaType,toast:message=>toasts.push(message),onDetailChange:(...args)=>changes.push(args)});
 t.after(()=>{ui.unmount();dom.window.close();setLocale('en');for(const[key,descriptor]of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
 root.innerHTML=ui.render();ui.mount(root);await until(()=>root.querySelector('[data-g-card]'));await flush();
 const click=async(selector,scope=root)=>{const node=scope.querySelector(selector);assert.ok(node,'Expected control '+selector);node.click();await flush();return node;};
 const open=async id=>{await ui.open(id,{navigate:false});await until(()=>root.querySelector('[data-asset-detail]')?.dataset.assetId===id&&!root.querySelector('.asset-detail-loading'));};
 return{dom,root,ui,calls,toasts,changes,records,click,open};
}

for(const type of ['image','video','audio'])test(type+' missing detail offers record cleanup without physical file deletion',async t=>{
 const f=await setup(t,{mediaType:type});await f.open(type);assert.ok(f.root.querySelector('[data-g-action="remove-record"]'));assert.equal(f.root.querySelector('[data-g-action="delete-asset"]'),null);
 await f.click('[data-g-action="remove-record"]');assert.ok(document.querySelector('dialog.asset-delete-dialog'));assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
 await f.click('[data-record-action="close"]',document);assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);assert.equal(f.records.has(type),true);
});

test('available and unverified assets never expose missing-record removal',async t=>{
 const f=await setup(t);for(const id of ['available','unverified']){await f.open(id);assert.equal(f.root.querySelector('[data-g-action="remove-record"]'),null);}
 assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('confirmed detail cleanup closes the removed detail, refreshes the list and keeps other asset records',async t=>{
 const f=await setup(t,{mediaType:'video'});await f.open('video');await f.click('[data-g-action="remove-record"]');await f.click('[data-record-action="confirm"]',document);
 await until(()=>!document.querySelector('dialog.asset-delete-dialog')&&!f.root.querySelector('[data-asset-detail]')&&!f.root.querySelector('[data-g-card="video"]'));
 assert.equal(f.records.has('video'),false);assert.equal(f.records.size,4);assert.equal(f.ui.hasDetail(),false);assert.deepEqual(f.calls.filter(call=>call.method!=='GET'),[{path:'/api/gallery/images/video/record',method:'DELETE',body:{}}]);assert.equal(f.toasts.length,1);assert.ok(f.changes.some(change=>change[0]===null));
});

test('all-missing selection supports partial cleanup, keeps failed selection and does not retry successful ids',async t=>{
 let blocked=true;const f=await setup(t,{onRemove:({id})=>id==='video'&&blocked?Response.json({error:{message:'The file exists again'}},{status:409}):undefined});
 await f.click('[data-g-action="selection-mode"]');
 await f.click('[data-g-select-image="image"]');await f.click('[data-g-select-image="available"]');assert.equal(f.root.querySelector('[data-g-action="batch-remove-records"]'),null);
 await f.click('[data-g-select-image="available"]');await f.click('[data-g-select-image="video"]');assert.ok(f.root.querySelector('[data-g-action="batch-remove-records"]'));
 await f.click('[data-g-action="batch-remove-records"]');await f.click('[data-record-action="confirm"]',document);
 assert.equal(f.records.has('image'),false);assert.equal(f.records.has('video'),true);assert.equal(f.root.querySelector('[data-g-card="image"]'),null);assert.equal(f.root.querySelector('[data-g-select-image="video"]').checked,true);assert.match(document.querySelector('[role="alert"]').textContent,/The file exists again/);assert.equal(document.querySelectorAll('.asset-operation-targets li').length,1);
 blocked=false;await f.click('[data-record-action="confirm"]',document);await until(()=>!document.querySelector('dialog.asset-delete-dialog'));
 assert.deepEqual(f.calls.filter(call=>call.method==='DELETE').map(call=>call.path),['/api/gallery/images/image/record','/api/gallery/images/video/record','/api/gallery/images/video/record']);assert.equal(f.root.querySelector('[data-g-card="video"]'),null);assert.equal(f.records.has('available'),true);
});

test('unmount closes pending record confirmation without sending a cleanup request',async t=>{
 const f=await setup(t);await f.open('video');await f.click('[data-g-action="remove-record"]');f.ui.unmount();assert.equal(document.querySelector('dialog.asset-delete-dialog'),null);assert.ok(f.calls.every(call=>call.method==='GET'));assert.equal(f.records.size,5);
});
