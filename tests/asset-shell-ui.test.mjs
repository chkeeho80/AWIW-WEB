import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createAssetActivity } from '../src/asset-activity.js';
import { createUtilities } from '../src/utilities.js';
import { setLocale } from '../src/i18n.js';
import { JSDOM } from 'jsdom';

async function until(predicate){for(let n=0;n<100&&!predicate();n++)await tick();assert.ok(predicate(),'The expected shell state did not arrive');}
const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return{promise,resolve};};
const progress=(status,stamp='one')=>({kind:'gallery',sourceId:'source',name:'Pictures',status,phase:status==='complete'?'complete':'preparing',startedAt:stamp,updatedAt:stamp,discovered:10,total:10,indexed:10,metadata:{completed:status==='complete'?10:5,total:10,failed:0},thumbnails:{completed:status==='complete'?10:3,total:10,failed:0}});
function globals(t){
 const keys=['fetch','window','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));let id=0;const timers=new Map(),events=[];
 globalThis.setTimeout=(fn,ms)=>{timers.set(++id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 Object.defineProperty(globalThis,'window',{configurable:true,value:{dispatchEvent:event=>events.push(event)}});setLocale('en');events.length=0;
 t.after(()=>{for(const[key,value]of saved)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];});
 return{timers,events,startTimer(ms){const found=[...timers].find(([,value])=>value.ms===ms);assert.ok(found,'A '+ms+'ms timer should exist');timers.delete(found[0]);return found[1].fn();}};
}
function utilitiesSetup(t, handler) {
 const g=globals(t),dom=new JSDOM('<!doctype html><html><body><main></main></body></html>',{url:'http://127.0.0.1/'}),root=dom.window.document.querySelector('main'),paths=[],navigations=[];
 globalThis.fetch=async (url,options={})=>{paths.push({url:String(url),options});return handler(String(url),options);};
 const esc=value=>String(value??'').replace(/[&<>"']/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
 const ui=createUtilities({escapeHtml:esc,navigate:(...args)=>navigations.push(args)});
 const mount=(category,leaf='all',params)=>{ui.unmount();root.innerHTML=ui.render(category,leaf,params);ui.mount(root,category,leaf,params);};
 t.after(()=>{ui.unmount();dom.window.close();});
 return{...g,ui,root,paths,navigations,mount};
}
const activityItem={id:'a'.repeat(32),domain:'assets',action:'scan',titleEn:'Gallery folder scan',titleKo:'갤러리 폴더 스캔',target:'Pictures',status:'running',createdAt:'2026-09-25T01:00:00Z',updatedAt:'2026-09-25T01:00:01Z',route:'#assets/gallery',controls:[]};

test('Utilities delegates Tasks and Activity to the shared activity API and preserves workspace navigation',async t=>{
 const f=utilitiesSetup(t,url=>{
  if(url.startsWith('/api/activity?'))return Response.json({items:[activityItem],total:1,counts:{active:1,attention:0,recent:0},nextCursor:null});
  if(url==='/api/activity/'+activityItem.id)return Response.json({...activityItem,detail:{facts:[],errors:[]}});
  assert.fail('Unexpected legacy or unrelated API '+url);
 });
 f.mount('tasks');await until(()=>f.root.textContent.includes('Pictures'));
 assert.equal(new URL(f.paths[0].url,'http://localhost').searchParams.get('view'),'tasks');
 f.root.querySelector('[data-ac-action="select"]').click();await until(()=>!f.root.textContent.includes('Loading details'));
 f.root.querySelector('[data-ac-action="open"]').click();assert.deepEqual(f.navigations,[['assets/images']]);
 f.root.querySelector('[data-ac-action="switch-view"]').click();assert.deepEqual(f.navigations.at(-1),['activity/all']);
 f.mount('activity');await until(()=>f.paths.some(({url})=>new URL(url,'http://localhost').searchParams.get('view')==='history'));
 assert.ok(f.root.querySelector('[data-ac-field="from"]'),'Activity history exposes date filters');
 assert.ok(f.paths.every(({url})=>url.startsWith('/api/activity')),'Utilities must not also poll obsolete per-domain Tasks APIs');
});

test('Utilities forwards feature history links and clears their scope on a generic Activity visit',async t=>{
 const f=utilitiesSetup(t,()=>Response.json({items:[],total:0,counts:{history:0},nextCursor:null}));
 f.mount('activity','all',new URLSearchParams('domain=comfy&scope=comfy-updates'));
 await until(()=>f.root.textContent.includes('No matching records'));
 let query=new URL(f.paths.at(-1).url,'http://localhost').searchParams;
 assert.equal(query.get('domain'),'comfy');assert.equal(query.get('scope'),'comfy-updates');
 assert.match(f.root.textContent,/Comfy update history/);
 f.mount('activity','all',new URLSearchParams());
 await until(()=>f.root.textContent.includes('No activity yet'));
 query=new URL(f.paths.at(-1).url,'http://localhost').searchParams;
 assert.equal(query.get('scope'),null);assert.equal(query.get('domain'),'');
 assert.doesNotMatch(f.root.textContent,/Comfy update history/);
});

test('Tasks keeps an admitted MCP task selected when its saved link resolves to the native execution identity',async t=>{
 const alias='b'.repeat(32),f=utilitiesSetup(t,url=>{
  if(url.startsWith('/api/activity?'))return Response.json({items:[activityItem],total:1,counts:{active:1},nextCursor:null,resolvedActivityId:activityItem.id});
  if(url==='/api/activity/'+activityItem.id)return Response.json({...activityItem,detail:{facts:[],errors:[]}});
  assert.fail('Unexpected activity identity read '+url);
 });
 f.mount('tasks','all',new URLSearchParams('id='+alias));
 await until(()=>f.root.querySelector('[data-ac-detail="'+activityItem.id+'"]')&&!f.root.textContent.includes('Loading details'));
 assert.ok(f.paths.some(({url})=>url==='/api/activity/'+activityItem.id));
 assert.equal(f.root.querySelector('[data-ac-action="select"]').getAttribute('aria-expanded'),'true');
});

test('leaving Tasks aborts its request and a late response cannot contaminate Settings or a later Activity visit',async t=>{
 const late=deferred();let first=true;
 const f=utilitiesSetup(t,url=>{
  if(url.startsWith('/api/activity?')){if(first){first=false;return late.promise;}return Response.json({items:[],total:0,counts:{},nextCursor:null});}
  if(url==='/api/settings/downloads')return Response.json({});
  if(url==='/api/model-sources')return Response.json({items:[]});
  assert.fail('Unexpected URL '+url);
 });
 f.mount('tasks');await until(()=>f.paths.length===1);const request=f.paths[0];assert.equal(request.options.signal.aborted,false);
 f.mount('settings','downloads');await until(()=>f.root.textContent.includes('Default destination'));assert.equal(request.options.signal.aborted,true);
 late.resolve(Response.json({error:{message:'Old Tasks request failed'}},{status:503}));await tick();await tick();
 assert.doesNotMatch(f.root.textContent,/Old Tasks request failed/);assert.match(f.root.textContent,/Default destination/);
 assert.equal([...f.timers.values()].filter(timer=>timer.ms===2500||timer.ms===10000).length,0,'Unmount must remove the activity polling loop');
 f.mount('activity');await until(()=>f.root.textContent.includes('No activity yet'));
 assert.doesNotMatch(f.root.textContent,/Old Tasks request failed/);
});

test('shell activity survives API failure and detects preparation completed between paused or idle polls',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},navigations=[];const ui=createAssetActivity({element,navigate:(...args)=>navigations.push(args)});t.after(()=>ui.dispose());
 reads[0].resolve(Response.json({items:[progress('paused','paused')]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true,'Paused work does not leave a permanent header notice');
 let pending=f.startTimer(5000);reads[1].resolve(Response.json({items:[progress('complete','finished')]}));await pending;
 assert.equal(element.hidden,true);assert.equal(f.events.filter(event=>event.type==='awiw:gallery-prepared').length,1,'A resumed task may finish before the next poll');
 pending=f.startTimer(5000);reads[2].resolve(Response.json({error:'offline'},{status:503}));await pending;assert.equal(element.textContent,'Library status unavailable');element.onclick();assert.deepEqual(navigations,[['tasks','all']]);
 pending=f.startTimer(5000);reads[3].resolve(Response.json({items:[progress('complete','second-finished')]}));await pending;
 assert.equal(element.hidden,true);assert.equal(f.events.filter(event=>event.type==='awiw:gallery-prepared').length,2,'A new scan can also finish between idle polls');
 const count=reads.length;ui.dispose();assert.equal(f.timers.size,0);assert.equal(reads.length,count);assert.equal(element.onclick,null);
});

test('initial or repeated complete checkpoints are quiet and a disposed shell ignores its late response',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 reads[0].resolve(Response.json({items:[progress('complete','same')]}));await until(()=>f.timers.size===1);assert.equal(f.events.length,0);
 let poll=f.startTimer(5000);reads[1].resolve(Response.json({items:[progress('complete','same')]}));await poll;assert.equal(f.events.length,0);
 poll=f.startTimer(5000);ui.dispose();reads[2].resolve(Response.json({items:[progress('complete','late')]}));await poll;assert.equal(f.events.length,0);assert.equal(f.timers.size,0);
});

test('shared work indicator can own the header while the source watcher still reports gallery preparation',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){},showIndicator:false});t.after(()=>ui.dispose());
 reads[0].resolve(Response.json({items:[progress('running')]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true);
 const pending=f.startTimer(1500);reads[1].resolve(Response.json({items:[progress('complete','done')]}));await pending;
 assert.equal(element.hidden,true);assert.equal(f.events.filter(event=>event.type==='awiw:gallery-prepared').length,1);
});

test('shell tracks relation preparation and announces its completion when other scan fields stay unchanged',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 const item=completed=>({...progress('complete','same'),relations:{total:10,completed,failed:0,pending:10-completed}});
 reads[0].resolve(Response.json({items:[item(0)]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,false);assert.match(element.textContent,/Updating 1 folder/);assert.equal(f.events.length,0);
 let poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[item(5)]}));await poll;assert.equal(f.events.length,0,'Partial preparation does not announce completion');
 poll=f.startTimer(1500);reads[2].resolve(Response.json({items:[item(10)]}));await poll;assert.equal(element.hidden,true);assert.equal(f.events.filter(event=>event.type==='awiw:gallery-prepared').length,1);
 poll=f.startTimer(5000);reads[3].resolve(Response.json({items:[item(10)]}));await poll;assert.equal(f.events.filter(event=>event.type==='awiw:gallery-prepared').length,1);
});

test('shell activity keeps remote-only Civitai work visible and polls waiting, queued, and running folders',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const attributes={},element={dataset:{},setAttribute:(key,value)=>attributes[key]=value,hidden:false},navigations=[];
 const ui=createAssetActivity({element,navigate:(...args)=>navigations.push(args)});t.after(()=>ui.dispose());
 const item=status=>({...progress('complete'),kind:'models',civitaiSync:{enabled:true,status}});
 reads[0].resolve(Response.json({items:[item('waiting')]}));await until(()=>element.textContent==='Civitai waiting · 1 folder');
 assert.equal(element.hidden,false);assert.equal(element.dataset.state,'running');assert.match(attributes['aria-label'],/Civitai sync in Tasks/);
 let poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[item('queued')]}));await poll;assert.equal(element.textContent,'Civitai queued · 1 folder');
 poll=f.startTimer(1500);reads[2].resolve(Response.json({items:[item('running')]}));await poll;assert.equal(element.textContent,'Civitai sync · 1 folder');
 element.onclick();assert.deepEqual(navigations,[['tasks','all']]);assert.equal(f.events.length,0,'Remote Models work cannot produce Gallery preparation events');
 poll=f.startTimer(1500);reads[3].resolve(Response.json({items:[item('complete')]}));await poll;assert.equal(element.hidden,true);assert.ok([...f.timers.values()].some(timer=>timer.ms===5000));
});

test('shell activity counts each folder once when local and remote preparation overlap',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 const model={...progress('running'),kind:'models',sourceId:'model-folder',civitaiSync:{enabled:true,status:'running'}};
 reads[0].resolve(Response.json({items:[model]}));await until(()=>element.textContent==='Updating 1 folder · Civitai');
 let poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[model,{...progress('running'),sourceId:'gallery-folder'}]}));await poll;
 assert.equal(element.textContent,'Updating 2 folders · Civitai');
 setLocale('ko');ui.refresh();assert.equal(element.textContent,'폴더 2개 갱신 중 · Civitai');setLocale('en');
});

test('shell activity stays quiet for persisted local and remote terminal histories on startup and repeated polls',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 const item=(sourceId,status,enabled=true)=>({...progress('complete'),sourceId,kind:'models',civitaiSync:{enabled,status,failed:1,previewFailed:1}});
 const items=[{...progress('paused'),sourceId:'local-paused'},{...progress('error'),sourceId:'local-error'},item('remote-paused','paused'),item('remote-error','error'),item('remote-complete','complete'),item('remote-disabled','running',false)];
 reads[0].resolve(Response.json({items}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true);assert.equal(element.textContent,'');assert.equal(element.title,'');assert.equal(element.dataset.state,'idle');
 for(let n=1;n<=3;n++){const poll=f.startTimer(5000);reads[n].resolve(Response.json({items}));await poll;assert.equal(element.hidden,true,'Polling old results must not reopen the header');}
 ui.dispose();
 const restartedElement={dataset:{},setAttribute(){},hidden:false},restarted=createAssetActivity({element:restartedElement,navigate(){}});t.after(()=>restarted.dispose());
 reads[4].resolve(Response.json({items}));await until(()=>f.timers.size===1);assert.equal(restartedElement.hidden,true,'Reloading the app must not resurrect old results');
});

test('ongoing sync remains a Tasks activity even after item failures and disappears when the run ends with an error',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const attributes={},element={dataset:{},setAttribute:(key,value)=>attributes[key]=value,hidden:false},actions=[];
 const ui=createAssetActivity({element,navigate:(...args)=>actions.push(args)});t.after(()=>ui.dispose());
 const source=status=>({...progress('complete'),kind:'models',civitaiSync:{enabled:true,status,total:10,completed:status==='running'?8:10,pending:status==='running'?2:0,failed:1,error:'Could not identify one exact match'}});
 reads[0].resolve(Response.json({items:[source('running')]}));await until(()=>element.textContent==='Civitai sync · 1 folder');
 assert.equal(element.hidden,false);assert.equal(element.dataset.state,'running');assert.match(attributes['aria-label'],/Civitai sync/);assert.match(element.title,/Civitai sync in Tasks/);assert.doesNotMatch(element.title,/Could not identify/);
 element.onclick();assert.deepEqual(actions,[['tasks','all']]);
 const poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[source('error')]}));await poll;
 assert.equal(element.hidden,true);assert.ok([...f.timers.values()].some(timer=>timer.ms===5000));
});

test('old model failures cannot change another folder activity label, color, or Tasks action',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const attributes={},element={dataset:{},setAttribute:(key,value)=>attributes[key]=value,hidden:false},actions=[];
 const ui=createAssetActivity({element,navigate:(...args)=>actions.push(args)});t.after(()=>ui.dispose());
 const model={...progress('error'),sourceId:'old-models',kind:'models',civitaiSync:{enabled:true,status:'error',failed:3,error:'Old Civitai failure'}};
 reads[0].resolve(Response.json({items:[model,{...progress('running'),sourceId:'new-gallery'}]}));await until(()=>element.textContent==='Updating 1 folder');
 assert.equal(element.hidden,false);assert.equal(element.dataset.state,'running');assert.match(attributes['aria-label'],/Updating 1 folder/);assert.doesNotMatch(element.title,/Old Civitai failure|failed files/);
 element.onclick();assert.deepEqual(actions,[['tasks','all']]);
 setLocale('ko');ui.refresh();assert.equal(element.textContent,'폴더 1개 갱신 중');assert.match(element.title,/Tasks/);setLocale('en');
 const poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[model,{...progress('complete'),sourceId:'new-gallery'}]}));await poll;assert.equal(element.hidden,true);
});

test('a stopped remote queue remains quiet even when unprocessed items remain',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 const model={...progress('complete'),kind:'models',civitaiSync:{enabled:true,status:'error',failed:0,pending:4,error:'Authentication required'}};
 reads[0].resolve(Response.json({items:[model]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true);
 const poll=f.startTimer(5000);reads[1].resolve(Response.json({items:[model]}));await poll;assert.equal(element.hidden,true);
});

test('waiting for an unavailable folder with no remaining sync work stays quiet',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const element={dataset:{},setAttribute(){},hidden:false},ui=createAssetActivity({element,navigate(){}});t.after(()=>ui.dispose());
 const model={...progress('complete'),kind:'models',civitaiSync:{enabled:true,status:'waiting',pending:0,error:'Folder unavailable'}};
 reads[0].resolve(Response.json({items:[model]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true);assert.equal(element.textContent,'');
 const poll=f.startTimer(5000);reads[1].resolve(Response.json({items:[model,{...progress('running'),sourceId:'active-gallery'}]}));await poll;
 assert.equal(element.textContent,'Updating 1 folder');assert.equal(element.dataset.state,'running');assert.doesNotMatch(element.title,/Folder unavailable|Next retry/);
});

test('current progress unavailability remains actionable in Tasks and recovering to old failures clears the header',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const attributes={},element={dataset:{},setAttribute:(key,value)=>attributes[key]=value,hidden:false},actions=[];
 const ui=createAssetActivity({element,navigate:(...args)=>actions.push(args)});t.after(()=>ui.dispose());
 const model={...progress('complete'),kind:'models',civitaiSync:{enabled:true,status:'error',failed:1}};
 reads[0].resolve(Response.json({items:[model]}));await until(()=>f.timers.size===1);assert.equal(element.hidden,true);
 let poll=f.startTimer(5000);reads[1].resolve(Response.json({error:'offline'},{status:503}));await poll;
 assert.equal(element.hidden,false);assert.equal(element.textContent,'Library status unavailable');assert.equal(element.dataset.state,'attention');assert.match(attributes['aria-label'],/Library status unavailable/);element.onclick();assert.deepEqual(actions,[['tasks','all']]);
 poll=f.startTimer(5000);reads[2].resolve(Response.json({items:[{...model,status:'error'}]}));await poll;
 assert.equal(element.hidden,true);
});

test('shell activity exposes a Civitai retry wait and the next attempt instead of showing normal work',async t=>{
 const f=globals(t),reads=[];globalThis.fetch=async()=>{const wait=deferred();reads.push(wait);return await wait.promise;};
 const attributes={},element={dataset:{},setAttribute:(key,value)=>attributes[key]=value,hidden:false},actions=[],ui=createAssetActivity({element,navigate:(...args)=>actions.push(args)});t.after(()=>ui.dispose());
 const error='Civitai could not be reached',retryAt='2026-09-22T12:36:00.404Z';
 const source=id=>({...progress('complete'),sourceId:id,kind:'models',civitaiSync:{enabled:true,status:'waiting',error,retryAt}});
 reads[0].resolve(Response.json({items:[source('one'),source('two')]}));await until(()=>element.textContent==='Civitai retry waiting · 2 folders');
 assert.equal(element.dataset.state,'attention');assert.equal(element.hidden,false);assert.match(element.title,/Next retry:/);assert.match(element.title,/Civitai could not be reached/);assert.equal(element.title.split(error).length-1,1);assert.match(attributes['aria-label'],/retry waiting/);
 element.onclick();assert.deepEqual(actions,[['tasks','all']]);
 let poll=f.startTimer(1500);reads[1].resolve(Response.json({items:[{...source('one'),civitaiSync:{enabled:true,status:'running'}},source('two')]}));await poll;
 assert.equal(element.textContent,'Civitai sync · 2 folders · retry waiting');assert.equal(element.dataset.state,'attention');
 poll=f.startTimer(1500);reads[2].resolve(Response.json({items:[{...source('one'),civitaiSync:{enabled:true,status:'running'}}]}));await poll;
 assert.equal(element.textContent,'Civitai sync · 1 folder');assert.equal(element.dataset.state,'running');assert.doesNotMatch(element.title,/could not be reached|Next retry/);
});
