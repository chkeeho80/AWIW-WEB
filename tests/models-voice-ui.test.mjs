import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createModels} from '../src/models.js';
import {setLocale} from '../src/i18n.js';

const flush=async()=>{for(let n=0;n<15;n++)await tick();};
const source={id:'models',name:'Models',path:'C:/models',modelCount:3,status:'idle',watchEnabled:false};
const managed={id:'managed-ai',name:'Local AI',path:'C:/runtime/models',modelCount:1,status:'ready',managed:true,readOnly:true,manageRoute:'#composer/prompt'};
const file={id:'model_1',name:'Alpha',file:'Alpha.safetensors',kind:'LoRA',group:'loras',family:'IL',availability:'available',sourceId:'models',folder:'',sizeBytes:500,entryType:'file',purposes:['image'],capabilities:{fileActions:true,selectable:true}};
function pack(modelId,name,purpose,modelReady=true,runtimeReady=true){return{id:'package:'+purpose+':'+modelId,name,displayName:name,kind:'Model package',group:'other',family:'OTHER',entryType:'package',purposes:[purpose],sourceId:purpose==='local-ai'?'managed-ai':'models',folder:'',path:'C:/models/'+modelId,sizeBytes:1200,availability:'available',capabilities:{fileActions:false,selectable:false},package:{modelId,bundleId:purpose==='voice'?modelId:'',modelReady,runtimeReady,manageRoute:purpose==='voice'?'#composer/voice':'#composer/prompt',files:[{relativePath:'llm.pt',role:'model',present:true,sizeBytes:1000},{relativePath:'tokenizer.json',role:'tokenizer',present:modelReady,sizeBytes:200}]}};}
const records=[file,pack('cosyvoice3-0.5b','CosyVoice3 0.5B','voice'),pack('qwen3-asr-0.6b','Qwen3-ASR 0.6B','voice',true,false),pack('qwen-local','Qwen local AI','local-ai'),{...file,id:'future_1',name:'Future motion model',group:'other',kind:'OTHER',family:'OTHER',purposes:['motion']}];
const purposes=[{id:'image',label:'Image'},{id:'voice',label:'Voice'},{id:'local-ai',label:'Local AI'},{id:'motion',label:'Motion capture',translations:{ko:'동작 캡처'}}];
function fixture(t,{delayFirst=false,getLibraryScope=()=> 'all'}={}){
 const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#assets/models',pretendToBeVisual:true});
 const names=['window','document','AbortController','AbortSignal','CustomEvent','localStorage','fetch','setTimeout','clearTimeout','requestAnimationFrame'];
 const originals=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 for(const name of ['window','document','AbortController','AbortSignal','CustomEvent','localStorage'])Object.defineProperty(globalThis,name,{configurable:true,writable:true,value:dom.window[name]});
 dom.window.scrollTo=()=>{};dom.window.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});
 dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
 const timers=new Map();let nextTimer=0;globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);globalThis.requestAnimationFrame=fn=>fn();
 const calls=[],changes=[];let listReads=0,releaseFirst,holdNext=false,releaseNext;const delayed=new Promise(resolve=>releaseFirst=resolve);
 globalThis.fetch=async(input,options={})=>{
  const url=new URL(input,'http://localhost:4173');calls.push({url,options});
  if(url.pathname==='/api/model-assets/sources')return Response.json({items:[source,managed]});
  if(url.pathname==='/api/model-assets'){
   if(delayFirst&&++listReads===1)await delayed;
   if(holdNext){holdNext=false;await new Promise(resolve=>releaseNext=resolve);}
   const query=url.searchParams,purpose=query.get('purpose'),group=query.get('group'),q=(query.get('q')||'').toLowerCase();
   const chosen=records.filter(item=>(!purpose||purpose==='all'||item.purposes.includes(purpose))&&(!q||item.name.toLowerCase().includes(q)));
   const visible=chosen.filter(item=>(!group||group==='all'||item.group===group)&&(!query.get('sourceId')||query.get('sourceId')==='all'||item.sourceId===query.get('sourceId')));
   return Response.json({items:visible,total:visible.length,facets:{total:chosen.length,libraryTotal:records.length,purposes:purposes.map(p=>({...p,count:records.filter(item=>item.purposes.includes(p.id)).length})),groups:[{id:'loras',count:chosen.filter(i=>i.group==='loras').length},{id:'other',count:chosen.filter(i=>i.group==='other').length}],statuses:[{id:'available',count:chosen.length}],familyGroups:[{group:'loras',family:'IL',count:1}],folders:[]}});
  }
  if(url.pathname.startsWith('/api/model-assets/')){
   const id=decodeURIComponent(url.pathname.slice('/api/model-assets/'.length));
   if(id==='voice_weight_1')return Response.json({item:{...records[1],id,requestedFileId:id}});
   const item=records.find(item=>item.id===id);assert.ok(item,'Known model '+id);return Response.json({item});
  }
  if(url.pathname.endsWith('/related-images'))return Response.json({items:[]});
  throw new Error('Unexpected '+url.pathname);
 };
 setLocale('en');const host=dom.window.document.querySelector('main'),ui=createModels({getLibraryScope,onDetailChange:(target,options)=>changes.push({target,options}),icon:name=>`<svg data-glyph="${name}"></svg>`});host.innerHTML=ui.render();ui.mount(host);
 t.after(()=>{ui.unmount();setLocale('en');dom.window.close();for(const[name,descriptor]of originals)descriptor?Object.defineProperty(globalThis,name,descriptor):delete globalThis[name];});
 return{host,ui,calls,changes,dom,releaseFirst,holdNextList(){holdNext=true;},releaseNextList(){releaseNext();},click(selector){const node=host.querySelector(selector);assert.ok(node,selector);node.click();},input(value){const node=host.querySelector('[data-m-field="query"]');node.value=value;node.dispatchEvent(new dom.window.Event('input',{bubbles:true}));},async timer(ms){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'Expected timer '+ms);timers.delete(entry[0]);await entry[1].fn();await flush();},forge(action,value=''){const button=document.createElement('button');button.dataset.mAction=action;button.dataset.value=value;host.append(button);button.click();button.remove();}};
}

test('All models uses one shared grid and data-driven purpose navigation including a future purpose',async t=>{
 const f=fixture(t);await flush();assert.equal(f.host.querySelectorAll('[data-model-card]').length,5);assert.equal(f.host.querySelectorAll('[data-model-package]').length,3);
 assert.equal(f.host.querySelector('[data-model-domain]'),null);assert.equal(f.host.querySelectorAll('.asset-browse-controls').length,1);
 assert.match(f.host.querySelector('[data-m-purpose="motion"]').textContent,/Motion capture/);
 assert.doesNotMatch(f.host.querySelector('.asset-grid').textContent,/llm\.pt|tokenizer\.json/);
 f.click('[data-m-purpose="motion"]');await flush();assert.equal(f.host.querySelectorAll('[data-model-card]').length,1);assert.match(f.host.querySelector('.asset-grid').textContent,/Future motion model/);
 setLocale('ko');f.click('[data-m-view="small"]');assert.match(f.host.querySelector('[data-m-purpose="motion"]').textContent,/동작 캡처/);
});

test('Purpose, file type, search, and view remain independent in the existing browser',async t=>{
 const f=fixture(t,{getLibraryScope:()=> 'models'});await flush();f.click('[data-m-purpose="voice"]');await flush();f.click('[data-m-view="list"]');
 const search=f.host.querySelector('[data-m-field="query"]');search.focus();f.input('Qwen');await f.timer(300);
 assert.equal(f.host.querySelector('[data-m-field="query"]').value,'Qwen');assert.ok(f.host.querySelector('.model-view-list'));assert.equal(f.host.querySelectorAll('[data-model-card]').length,1);
 f.click('[data-m-group="other"]');await flush();const read=f.calls.filter(call=>call.url.pathname==='/api/model-assets').at(-1).url.searchParams;assert.equal(read.get('purpose'),'voice');assert.equal(read.get('group'),'other');assert.equal(read.get('q'),'Qwen');assert.equal(read.get('scope'),'models');assert.equal(read.has('domain'),false);
});

test('A package uses shared detail with separate file and runtime readiness and read-only internals',async t=>{
 const f=fixture(t);await flush();const id=records[2].id;await f.ui.open(id);await flush();
 const detail=f.host.querySelector('[data-asset-detail]');assert.equal(detail.dataset.assetId,id);assert.match(detail.textContent,/Model files completeYes/);assert.match(detail.textContent,/Runtime installedNo/);assert.match(detail.textContent,/llm\.pt/);assert.match(detail.textContent,/Tokenizer/);
 assert.equal(detail.querySelector('[data-m-action]'),null);assert.ok(detail.querySelector('a[href="#composer/voice"]'));assert.ok([...detail.querySelectorAll('a')].some(a=>a.hash.includes('bundle=qwen3-asr-0.6b')));
 assert.equal(f.calls.some(call=>call.url.pathname.includes(encodeURIComponent(id))&&call.url.pathname.endsWith('/related-images')),false);
 for(const action of ['delete-asset','move-asset','file-actions','hash','sync','detail-tab','request-remove-record','confirm-remove-record'])f.forge(action,id);await flush();assert.equal(f.calls.some(call=>call.options.method&&call.options.method!=='GET'),false);
});

test('Select loaded excludes packages and package covers remain openable in selection mode',async t=>{
 const f=fixture(t);await flush();f.click('[data-m-action="selection-mode"]');assert.equal(f.host.querySelectorAll('[data-m-select-item]').length,2);
 f.click('[data-m-action="select-loaded"]');assert.match(f.host.querySelector('.model-selection-bar').textContent,/2 selected/);
 const pkg=f.host.querySelector('[data-model-package]');assert.equal(pkg.getAttribute('draggable'),'false');assert.equal(pkg.querySelector('input'),null);
 f.click('[data-m-select="package:voice:cosyvoice3-0.5b"]');await flush();assert.ok(f.ui.hasDetail());
});

test('Historical weight deep links keep their route ID while showing the containing package',async t=>{
 const f=fixture(t);await flush();await f.ui.open('voice_weight_1');await flush();const detail=f.host.querySelector('[data-asset-detail]');assert.equal(detail.dataset.assetId,'voice_weight_1');assert.match(detail.textContent,/CosyVoice3 0.5B/);assert.equal(detail.querySelector('[data-m-action]'),null);
 assert.deepEqual(f.changes.map(change=>change.target),[{type:'model',id:'voice_weight_1'}]);f.click('[data-asset-close]');await flush();assert.equal(f.ui.hasDetail(),false);assert.equal(f.changes.at(-1).target,null);
});

test('Managed runtime folders are visible but never expose scan, unregister, watch, or sync mutations',async t=>{
 const f=fixture(t);await flush();f.click('[data-m-action="manage"]');const rows=[...f.host.querySelectorAll('.model-source-card')],managedRow=rows.find(row=>row.textContent.includes('Local AI'));assert.ok(managedRow);assert.match(managedRow.textContent,/Managed models/);assert.equal(managedRow.querySelector('button,input'),null);assert.ok(managedRow.querySelector('a[href="#composer/prompt"]'));
 for(const action of ['scan-source','pause-source','request-remove','confirm-remove','pause-civitai-source'])f.forge(action,'managed-ai');await flush();assert.equal(f.calls.some(call=>call.options.method&&call.options.method!=='GET'),false);
});

test('A late response from the previous purpose cannot overwrite current filtered results',async t=>{
 const f=fixture(t);await flush();f.holdNextList();f.click('[data-m-purpose="image"]');await flush();const pending=f.calls.filter(call=>call.url.pathname==='/api/model-assets').at(-1);
 f.click('[data-m-purpose="voice"]');await flush();assert.equal(pending.options.signal.aborted,true);assert.equal(f.host.querySelectorAll('[data-model-package]').length,2);
 f.releaseNextList();await flush();assert.equal(f.host.querySelectorAll('[data-model-package]').length,2);assert.equal(f.host.querySelector('[data-model-card="model_1"]'),null);
});
