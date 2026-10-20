import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {setImmediate as tick} from 'node:timers/promises';
import {createModels} from '../src/models.js';
import {setLocale} from '../src/i18n.js';

async function until(predicate){for(let n=0;n<150&&!predicate();n++)await tick();assert.ok(predicate(),'The Models interaction did not finish.');}
const classes=()=>({add(){},remove(){},toggle(){},contains:name=>name==='reduce-motion'});
const image=src=>({tagName:'IMG',src,currentSrc:src,naturalWidth:384,naturalHeight:512,classList:classes(),getBoundingClientRect:()=>({left:30,top:90,width:180,height:240})});

class Surface{
 isConnected=true;html='';listeners=new Map();classList=classes();
 set innerHTML(value){
  this.html=value;this.exampleControls=[];this.exampleStrip=null;
  this.scope={className:'scope-rail',scrollTop:0,scrollLeft:0};
  this.results={className:'asset-library-scroll',scrollTop:0,scrollLeft:0};
  if(value.includes('data-m-example-strip')){
   const root=this,count=[...value.matchAll(/class="model-example-thumbnail/g)].length;
   this.exampleStrip={scrollLeft:0,clientWidth:240,scrollWidth:count*66,scrolls:[],hasAttribute:name=>name==='data-m-example-strip',scrollBy(options){this.scrolls.push(options);this.scrollLeft=Math.max(0,Math.min(this.scrollWidth-this.clientWidth,this.scrollLeft+options.left));root.emit('scroll',this);}};
   this.exampleControls=[-1,1].map(direction=>({dataset:{value:String(direction)},disabled:false}));
  }
 }get innerHTML(){return this.html;}
 contains(){return true;}getBoundingClientRect(){return{left:0,top:0,width:1200,height:700};}
 querySelectorAll(selector){return selector==='[data-m-action="scroll-examples"]'?this.exampleControls:[this.scope,this.results].filter(node=>selector.split(',').includes('.'+node.className));}
 querySelector(selector){
  if(selector==='.scope-rail')return this.scope;
  if(selector==='.asset-library-scroll')return this.results;
  if(selector==='[data-m-example-strip]')return this.exampleStrip;
  if(selector==='[data-asset-detail]'){
   const match=this.html.match(/data-asset-id="([^"]+)"/);return match?{dataset:{assetId:match[1]},style:{setProperty(){}},getBoundingClientRect:()=>({top:0}),querySelector:()=>({focus(){}})}:null;
  }
  if(selector==='[data-asset-hero]')return{querySelector:()=>image('/api/models/hero/preview'),closest:()=>null};
  return null;
 }
 addEventListener(name,fn,options={}){const entries=this.listeners.get(name)||new Set();entries.add(fn);this.listeners.set(name,entries);options.signal?.addEventListener('abort',()=>entries.delete(fn),{once:true});}
 emit(name,target,extra={}){for(const fn of this.listeners.get(name)||[])fn({target,preventDefault(){},...extra});}
 click(dataset){const button={dataset,disabled:false,isConnected:true,hasAttribute:name=>name==='data-asset-close'&&Object.hasOwn(dataset,'assetClose'),closest:()=>button,querySelector:selector=>selector==='.asset-cover'?button:image('/api/models/'+(dataset.mSelect||'related')+'/preview'),focus(){}};this.emit('click',button);return button;}
}

async function setup(t,{holdSources=false,sourceOverride={},detailOverride={},itemOverride={},versionOverride={},relatedOverride={},onRelated,onHash,onRemove,onProvenance,getLibraryScope}={}){
 const keys=['fetch','document','window','navigator','setTimeout','clearTimeout'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 const calls=[],details=[],galleries=[],prompts=[],loras=[],copies=[],navigations=[],timers=new Map(),pending=new Map(),holds=new Set(),dialogs=[];let nextTimer=0;
 const source={id:'source',name:'Fixtures',path:'X:/Models',status:'ready',modelCount:70,...sourceOverride};if(holdSources)holds.add('/api/model-assets/sources');
 const items=Array.from({length:70},(_,index)=>({id:'model_'+index,name:'Local model '+index,file:'local-'+index+'.safetensors',displayName:'Local model '+index,group:'loras',kind:'LoRA',family:'IL',base:'Illustrious',sourceId:'source',path:'X:/Models/local-'+index+'.safetensors',folder:'IL',availability:'available',hasPreview:true,sizeBytes:12345,modifiedAt:'2026-09-22T00:00:00Z',format:'safetensors',metadataSummary:{version:'v1',creator:'Local creator'}}));
 const version={id:34,modelId:12,modelName:'Cached remote model',name:'v2',type:'Checkpoint',baseModel:'Illustrious',creator:'Provider creator',description:'Actual cached description',triggerWords:['remote trigger'],tags:['style'],files:[{id:56,name:'remote.safetensors',format:'SafeTensor',precision:'fp16',sizeKB:4}],images:[{type:'image',previewUrl:'/api/civitai/media/example-1'},{type:'image',previewUrl:'/api/civitai/media/example-2'},{type:'video',previewUrl:'/api/civitai/media/video'}]};
 for(const item of items)Object.assign(item,itemOverride);Object.assign(version,versionOverride);
 const full=id=>({...items.find(item=>item.id===id),metadata:{ss_network_dim:'16',caption:'Saved metadata text'},triggerWords:['local trigger'],hashStatus:'ready',hash:'a'.repeat(64),hashProfileVersion:2,hashes:[{algorithm:'SHA256',digest:'a'.repeat(64),status:'ready'}],civitai:{status:'matched',version,checkedAt:'2026-09-22T00:00:00Z',fileId:56},...detailOverride});
 const windowEvents=new EventTarget();
 const win={dispatchEvent:event=>windowEvents.dispatchEvent(event),addEventListener:(...args)=>windowEvents.addEventListener(...args),removeEventListener:(...args)=>windowEvents.removeEventListener(...args),scrollX:0,scrollY:0,scrolls:[],scrollTo(value){this.scrollX=value.left||0;this.scrollY=value.top||0;this.scrolls.push(value);}};
 Object.defineProperty(globalThis,'window',{configurable:true,value:win});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null,documentElement:{lang:'en'},body:{classList:classes(),append:dialog=>dialogs.push(dialog)},createElement:tag=>({tagName:tag.toUpperCase(),innerHTML:'',setAttribute(){},addEventListener(){},showModal(){},close(){},remove(){}})}});
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>copies.push(value)}}});
 globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost'),method=options.method||'GET',body=options.body?JSON.parse(options.body):undefined;calls.push({path:parsed.pathname,query:parsed.searchParams,method,body});
  if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
  if(holds.has(parsed.pathname))await new Promise(resolve=>pending.set(parsed.pathname,resolve));
  if(parsed.pathname.startsWith('/api/asset-provenance/'))return onProvenance?.({path:parsed.pathname,method,body})||Response.json({asset:{id:'model_0'},sources:[]});
  if(parsed.pathname==='/api/model-assets/sources')return Response.json({items:[source]});
  if(/^\/api\/model-sources\/source\/(pause|resume)$/.test(parsed.pathname)){source.progress.status=parsed.pathname.endsWith('/pause')?'paused':'running';return Response.json(source);}
  if(parsed.pathname==='/api/model-assets'){const offset=Number(parsed.searchParams.get('offset')),limit=Number(parsed.searchParams.get('limit'));return Response.json({items:items.slice(offset,offset+limit),total:items.length,facets:{groups:[{id:'loras',count:items.length}],statuses:[...new Set(items.map(item=>item.availability))].map(id=>({id,count:items.filter(item=>item.availability===id).length})),familyGroups:[{group:'loras',family:'IL',count:items.length}]}});}
  if(parsed.pathname==='/api/civitai/versions/34'){assert.equal(parsed.searchParams.get('cached'),'1');return Response.json({version});}
  const related=parsed.pathname.match(/^\/api\/models\/(model_\d+)\/related-images$/);
  if(related)return onRelated?.(related[1])||Response.json({items:[{id:'image_'+related[1],file:'linked.png',thumbnailUrl:'/api/gallery/images/linked/thumbnail',confidence:'candidate',basis:'filename'}],total:1,coverage:{indexedImages:17,metadataReadImages:5},...relatedOverride});
  const record=parsed.pathname.match(/^\/api\/models\/(model_\d+)\/record$/);
  if(record){assert.equal(method,'DELETE');assert.deepEqual(body,{});const response=await onRemove?.(record[1]);if(response instanceof Response&&!response.ok)return response;const index=items.findIndex(item=>item.id===record[1]);assert.notEqual(index,-1,'Only an existing fixture record can be removed');items.splice(index,1);source.modelCount=items.length;return response||Response.json({removed:true,id:record[1]});}
  const model=parsed.pathname.match(/^\/api\/model-assets\/(model_\d+)$/);if(model)return Response.json(full(model[1]));
  if(/^\/api\/models\/model_\d+\/hash$/.test(parsed.pathname)){onHash?.();return Response.json({status:'queued'});}
  if(parsed.pathname==='/api/civitai/sync')return Response.json({id:'job'});
  assert.fail('Unexpected Models request '+method+' '+url);
 };
 setLocale('en');const root=new Surface(),ui=createModels({onDetailChange:(value,options)=>details.push({value,options}),openGallery:(id,options)=>galleries.push({id,options}),openPrompt:value=>prompts.push(value),openLora:value=>loras.push(value),navigate:value=>navigations.push(value),getLibraryScope});root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();delete globalThis.window;setLocale('en');for(const[key,descriptor]of originals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 await until(()=>root.html.includes('Local model 59'));
 return{root,ui,calls,details,galleries,prompts,loras,copies,navigations,win,holds,pending,dialogs,source,items,timers,async release(path){const resolve=pending.get(path);assert.ok(resolve,'The held request should have started');pending.delete(path);holds.delete(path);resolve();await tick();},async timer(ms){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'Expected a scheduled '+ms+'ms refresh');timers.delete(entry[0]);await entry[1].fn();await tick();}};
}

test('Models scopes both files and folder counts while Components is shown, and restores all files when hidden',async t=>{
 let scope='models';const f=await setup(t,{getLibraryScope:()=>scope});
 assert.equal(f.calls.find(call=>call.path==='/api/model-assets').query.get('scope'),'models');
 assert.equal(f.calls.find(call=>call.path==='/api/model-assets/sources').query.get('scope'),'models');
 f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));
 scope='all';await f.ui.refreshLibraryScope();
 assert.equal(f.calls.filter(call=>call.path==='/api/model-assets').at(-1).query.get('scope'),'all');
 assert.equal(f.calls.filter(call=>call.path==='/api/model-assets/sources').at(-1).query.get('scope'),null);
 assert.equal(f.ui.hasDetail(),true,'Changing category visibility preserves an open model detail');
});

test('Models starts with large portraits and preserves a user-selected compact mode during updates',async t=>{
 const f=await setup(t,{sourceOverride:{watchEnabled:true}});await tick();assert.match(f.root.html,/asset-grid model-view-large/);
 f.root.click({mView:'small'});assert.match(f.root.html,/asset-grid model-view-small/);
 f.items[0].displayName='Updated title';await f.timer(3000);assert.match(f.root.html,/asset-grid model-view-small/);
 f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));assert.match(f.root.html,/asset-grid model-view-small/);
});

test('Models keeps category and results scrolling independent across redraw and Load more, resetting only results for a filter',async t=>{
 const f=await setup(t);f.root.scope.scrollTop=137;f.root.results.scrollTop=824;
 const previousPane=f.root.results;f.root.click({mView:'small'});
 assert.notEqual(f.root.results,previousPane,'The fixture redraw replaces panes, so restoration must be explicit');
 assert.equal(f.root.scope.scrollTop,137);assert.equal(f.root.results.scrollTop,824);
 f.root.click({mAction:'load-more'});await until(()=>f.root.html.includes('Local model 69'));
 assert.equal(f.root.scope.scrollTop,137);assert.equal(f.root.results.scrollTop,824);assert.match(f.root.html,/70 \/ 70 models loaded/);
 f.root.emit('change',{dataset:{mFilter:'status'},value:'available'});await until(()=>f.root.html.includes('60 \/ 70 models loaded'));
 assert.equal(f.root.scope.scrollTop,137,'Filtering must not move the category tree');assert.equal(f.root.results.scrollTop,0,'New results start at the top');
});

test('Models restores independent list panes after leaving the workspace without opening a detail',async t=>{
 const f=await setup(t);f.root.scope.scrollTop=91;f.root.results.scrollTop=643;
 f.ui.unmount();f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await tick();
 assert.equal(f.root.scope.scrollTop,91);assert.equal(f.root.results.scrollTop,643);
});

test('Models displays its cached list before folder checks finish and keeps saved previews during updates',async t=>{
 const f=await setup(t,{holdSources:true});assert.match(f.root.html,/Local model 59/);assert.doesNotMatch(f.root.html,/Checking model folders/);assert.ok(f.pending.has('/api/model-assets/sources'));await f.release('/api/model-assets/sources');
 f.source.progress={status:'running',phase:'preparing',discovered:70,indexed:70,total:70,metadata:{completed:35,total:70,failed:1},thumbnails:{completed:20,total:30,failed:0}};
 f.root.click({mAction:'refresh'});await until(()=>f.root.html.includes('36 / 70'));assert.match(f.root.html,/1 failed/);assert.match(f.root.html,/src="\/api\/models\/model_0\/preview"/);assert.match(f.root.html,/Local model 59/);assert.ok([...f.timers.values()].some(timer=>timer.ms===1000));
 f.root.click({mAction:'pause-source',value:'source'});await until(()=>f.root.html.includes('Library update paused'));assert.equal(f.source.progress.status,'paused');assert.match(f.root.html,/Local model 59/);
 f.root.click({mAction:'resume-source',value:'source'});await until(()=>f.root.html.includes('Updating your library'));assert.equal(f.source.progress.status,'running');assert.deepEqual(f.calls.filter(call=>call.method==='POST').map(call=>call.path),['/api/model-sources/source/pause','/api/model-sources/source/resume']);
});

test('Models polls idle watched folders and preserves saved results when folder checks fail',async t=>{
 const f=await setup(t,{sourceOverride:{watchEnabled:true}});await tick();assert.ok([...f.timers.values()].some(timer=>timer.ms===3000));
 f.source.status='error';f.source.error='Folder temporarily unavailable';await f.timer(3000);assert.match(f.root.html,/Local model 59/);assert.match(f.root.html,/Folder temporarily unavailable/);assert.ok([...f.timers.values()].some(timer=>timer.ms===3000));
});

test('Models uses cached previews for browsing and the original only in full preview, with a cached fallback',async t=>{
 const f=await setup(t);f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));assert.doesNotMatch(f.root.html,/original=1/);
 f.root.click({mAction:'open-preview'});assert.match(f.root.html,/data-m-original-preview="model_0"[^>]*original=1/);
 f.root.emit('error',{dataset:{mOriginalPreview:'model_0'}});assert.doesNotMatch(f.root.html,/original=1/);assert.match(f.root.html,/The original preview is unavailable. Showing the saved preview./);assert.match(f.root.html,/src="\/api\/models\/model_0\/preview"/);
});

test('remote model detail exposes its download file picker in the fixed header without leaving the detail',async t=>{
 const f=await setup(t,{versionOverride:{files:[{id:56,name:'remote.safetensors',sizeKB:2048,hashes:{SHA256:'a'.repeat(64)}},{id:57,name:'owned.safetensors',ownedIds:['model_0'],hashes:{SHA256:'b'.repeat(64)}}]}});
 await f.ui.openRemote(34);const header=f.root.html.slice(f.root.html.indexOf('<header class="asset-detail-header"'),f.root.html.indexOf('</header>',f.root.html.indexOf('<header class="asset-detail-header"')));
 assert.match(header,/data-m-action="download-model"/);assert.match(header,/Download model/);
 f.root.click({mAction:'download-model'});await until(()=>f.dialogs.at(-1)?.innerHTML.includes('In your library')&&!f.dialogs.at(-1)?.innerHTML.includes('role="status"'));
 assert.match(f.dialogs.at(-1).innerHTML,/remote\.safetensors/);assert.match(f.dialogs.at(-1).innerHTML,/data-c-action="owned" data-value="model_0"/);
 assert.match(f.root.html,/data-asset-id="civitai:34"/);assert.equal(f.navigations.length,0);assert.equal(f.calls.filter(call=>call.path.includes('/download')).length,0);
});

test('Gallery preparation completion refreshes related images only for an open local model',async t=>{
 const f=await setup(t);const count=()=>f.calls.filter(call=>call.path.endsWith('/related-images')).length;
 f.win.dispatchEvent(new Event('awiw:gallery-prepared'));await tick();assert.equal(count(),0);
 f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('image_model_0'));const baseline=count();f.win.dispatchEvent(new Event('awiw:gallery-prepared'));await tick();assert.equal(count(),baseline+1);assert.match(f.root.html,/image_model_0/);
 await f.ui.closeDetail();f.win.dispatchEvent(new Event('awiw:gallery-prepared'));await tick();assert.equal(count(),baseline+1);
});

test('Models opens a workspace detail immediately, retains tabs/actions and returns to its filtered loaded range and scroll',async t=>{
 const f=await setup(t);f.root.emit('change',{dataset:{mFilter:'status'},value:'available'});await tick();f.root.click({mAction:'load-more'});await until(()=>f.root.html.includes('Local model 69'));
 f.win.scrollY=480;f.root.scope.scrollTop=176;f.root.results.scrollTop=924;const origin=f.root.click({mSelect:'model_60'});
 assert.match(f.root.html,/data-asset-detail="model" data-asset-id="model_60"/);assert.match(f.root.html,/model-browser-view" hidden inert/);assert.match(f.root.html,/asset-browser" hidden inert/);assert.doesNotMatch(f.root.html,/model-detail-dialog|model-inline-detail/);
 await until(()=>f.root.html.includes('local trigger')&&f.root.html.includes('image_model_60'));assert.equal(f.details[0].value.id,'model_60');assert.equal(f.details[0].options.origin,origin);
 assert.match(f.root.html,/Metadata read for 5 of 17 indexed images/);assert.match(f.root.html,/Candidate/);assert.match(f.root.html,/Civitai examples/);
 f.root.click({mAction:'related-image',value:'image_model_60'});assert.equal(f.galleries[0].id,'image_model_60');assert.ok(f.galleries[0].options.origin);
 f.root.click({mAction:'triggers'});assert.equal(f.prompts[0].positive,'local trigger');assert.deepEqual(f.prompts[0].sourceReference,{type:'model',id:'model_60'});
 f.root.click({mAction:'detail-tab',value:'metadata'});assert.match(f.root.html,/Raw embedded metadata/);assert.match(f.root.html,/ss_network_dim/);
 f.root.emit('keydown',{dataset:{mAction:'detail-tab'}},{key:'End'});assert.match(f.root.html,/data-value="file" aria-selected="true"/);assert.match(f.root.html,/File hashes/);
 f.root.click({mAction:'copy-computed-hash',value:'0'});f.root.click({mAction:'file-actions'});await tick();assert.deepEqual(f.copies,['a'.repeat(64)]);assert.match(f.dialogs.at(-1).innerHTML,/Review change/);
 f.root.click({mAction:'hash',value:'model_60'});await until(()=>f.calls.some(call=>call.path.endsWith('/hash')));
 const before=f.calls.filter(call=>call.path==='/api/model-assets').length;await f.ui.closeDetail();assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail="model"/);assert.match(f.root.html,/70 \/ 70 models loaded/);assert.match(f.root.html,/value="available" selected/);assert.equal(f.calls.filter(call=>call.path==='/api/model-assets').length,before);assert.equal(f.win.scrollY,480);assert.equal(f.root.scope.scrollTop,176);assert.equal(f.root.results.scrollTop,924);assert.equal(f.details.at(-1).value,null);
});

test('cached-only Civitai model details use the same workspace and do not expose local file operations',async t=>{
 const f=await setup(t);await f.ui.openRemote(34,{history:false,navigate:false});const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));
 assert.match(detail,/data-asset-id="civitai:34"/);assert.match(detail,/Cached remote model/);assert.match(detail,/Provider creator/);assert.match(detail,/remote trigger/);assert.match(detail,/No local model file is linked/);assert.doesNotMatch(detail,/data-m-action="(?:hash|sync|file-actions)"|data-value="file"/);assert.equal(f.details.length,0);assert.equal(f.navigations.length,0);
 assert.equal(f.calls.filter(call=>call.path==='/api/civitai/versions/34').length,1);assert.ok(f.calls.every(call=>call.method==='GET'));
 f.root.click({mAction:'example-image',value:'1'});assert.match(f.root.html,/src="\/api\/civitai\/media\/example-2"[^>]*data-m-example-preview/);assert.match(f.root.html,/data-m-action="reset-preview"/);assert.equal(f.galleries.length,0,'A provider example is not a local Gallery asset');
 f.root.click({mAction:'detail-tab',value:'metadata'});assert.match(f.root.html,/Civitai version files/);assert.match(f.root.html,/remote.safetensors/);assert.match(f.root.html,/fp16/);assert.match(f.root.html,/4 KB/);
 f.root.emit('keydown',{dataset:{mAction:'detail-tab'}},{key:'End'});assert.doesNotMatch(f.root.html,/data-value="file" aria-selected="true"/);
 await f.ui.closeDetail({history:false});assert.equal(f.details.length,0);
});

test('related preparation keeps saved matches visible and quietly refreshes only relations until complete',async t=>{
 const index={total:100,completed:40,failed:1,pending:59},related={relationIndex:index};
 const f=await setup(t,{relatedOverride:related});await f.ui.open('model_0');
 assert.match(f.root.html,/Preparing related assets/);assert.match(f.root.html,/41 \/ 100/);assert.match(f.root.html,/One image could not be linked/);assert.match(f.root.html,/image_model_0/);assert.doesNotMatch(f.root.html,/Finding related images/);
 f.root.click({mAction:'example-image',value:'1'});const selectedPreview=/aria-pressed="true"[^>]*aria-label="View example 2"/;assert.match(f.root.html,selectedPreview);
 const baseline=f.calls.length;f.holds.add('/api/models/model_0/related-images');const refresh=f.timer(2000);await until(()=>f.pending.has('/api/models/model_0/related-images'));
 f.win.dispatchEvent(new Event('awiw:gallery-prepared'));f.win.dispatchEvent(new Event('awiw:gallery-prepared'));assert.equal(f.calls.length,baseline+1,'Readiness polling and completion events share the in-flight request');
 assert.match(f.root.html,/image_model_0/);assert.doesNotMatch(f.root.html,/Finding related images/);assert.match(f.root.html,selectedPreview);
 Object.assign(index,{completed:100,failed:0,pending:0});await f.release('/api/models/model_0/related-images');await refresh;
 assert.doesNotMatch(f.root.html,/Preparing related assets/);assert.match(f.root.html,/image_model_0/);assert.match(f.root.html,selectedPreview);assert.ok(![...f.timers.values()].some(timer=>timer.ms===2000));
 assert.deepEqual(f.calls.slice(baseline).map(call=>call.path),['/api/models/model_0/related-images']);
});

test('an empty partial relation index shows preparation rather than claiming no matches, and closes cleanly',async t=>{
 const f=await setup(t,{relatedOverride:{items:[],total:0,relationIndex:{total:41637,completed:0,pending:41637,failed:0}}});await f.ui.open('model_0');
 assert.match(f.root.html,/0 \/ 41,637/);assert.doesNotMatch(f.root.html,/No related local images|Finding related images/);
 const before=f.calls.length;await f.ui.closeDetail();assert.ok(![...f.timers.values()].some(timer=>timer.ms===2000));assert.equal(f.calls.length,before);
 await f.ui.open('model_1');assert.ok([...f.timers.values()].some(timer=>timer.ms===2000));f.ui.unmount();assert.ok(![...f.timers.values()].some(timer=>timer.ms===2000));
});

test('failed relation refresh retains cached results and stops automatic retry loops',async t=>{
 let fail=false;const f=await setup(t,{relatedOverride:{relationIndex:{total:10,completed:5,pending:5,failed:0}},onRelated:()=>fail?Response.json({error:{message:'Connection unavailable'}},{status:503}):null});await f.ui.open('model_0');fail=true;await f.timer(2000);
 assert.match(f.root.html,/Connection unavailable/);assert.match(f.root.html,/image_model_0/);assert.match(f.root.html,/retry-related/);assert.ok(![...f.timers.values()].some(timer=>timer.ms===2000));
 fail=false;f.root.click({mAction:'retry-related'});await tick();assert.doesNotMatch(f.root.html,/Connection unavailable/);assert.ok([...f.timers.values()].some(timer=>timer.ms===2000));
});

test('cached examples belong below the main cover, while the right panel contains only local Gallery images',async t=>{
 const f=await setup(t);await f.ui.open('model_0',{history:false,navigate:false});
 const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));
 const visual=detail.slice(detail.indexOf('data-asset-hero'),detail.indexOf('class="asset-detail-content"'));
 const related=detail.slice(detail.indexOf('<details class="asset-detail-related"'));
 assert.ok(visual.indexOf('model-detail-media')<visual.indexOf('model-example-section'));
 assert.match(visual,/data-m-example-strip tabindex="0" role="group"/);
 assert.match(visual,/aria-label="Previous examples"/);assert.match(visual,/aria-label="Next examples"/);
 assert.match(related,/asset-related-list model-related-grid/);assert.match(related,/linked.png/);
 const dom=new JSDOM(related);t.after(()=>dom.window.close());
 const thumbnail=dom.window.document.querySelector('.model-related-gallery-image [data-m-action="related-image"]');
 assert.equal(thumbnail.getAttribute('aria-label'),'linked.png');assert.match(thumbnail.title,/linked.png · Candidate/);
 assert.equal(thumbnail.textContent.trim(),'');assert.equal(thumbnail.querySelector('.asset-related-caption'),null);
 assert.equal(thumbnail.querySelector('img[data-related-preview]').getAttribute('src'),'/api/gallery/images/linked/thumbnail');
 assert.doesNotMatch(related,/Civitai examples|data-m-action="example-image"/);
 const baseline=f.calls.length;f.root.click({mAction:'example-image',value:'1'});
 assert.match(f.root.html,/src="\/api\/civitai\/media\/example-2"[^>]*data-m-example-preview/);
 assert.match(f.root.html,/model-example-thumbnail is-current" data-m-action="example-image" data-value="1" aria-pressed="true"/);
 f.root.click({mAction:'reset-preview'});const restored=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));assert.doesNotMatch(restored,/data-m-example-preview|aria-pressed="true"/);
 assert.equal(f.calls.length,baseline,'Selecting cached previews never fetches model metadata or related images again');
});

test('thumbnail-only related Gallery images escape their accessible filenames and reject outside preview URLs',async t=>{
 const name='bad"><img src=x onerror="alert(1)">.png';
 const f=await setup(t,{relatedOverride:{items:[{id:'image_safe',file:name,thumbnailUrl:'https://outside.example/unsafe.png',confidence:'candidate'}]}});
 await f.ui.open('model_0',{history:false,navigate:false});
 const dom=new JSDOM(f.root.html);t.after(()=>dom.window.close());
 const card=dom.window.document.querySelector('.model-related-gallery-image'),button=card.querySelector('[data-m-action="related-image"]');
 assert.equal(button.getAttribute('aria-label'),name);assert.ok(button.title.startsWith(name));
 assert.equal(card.querySelector('img:not(.icon)'),null);assert.equal(card.querySelector('[onerror]'),null);
 assert.equal(card.querySelector('.asset-related-placeholder').hidden,false);assert.equal(button.textContent.trim(),'');
 f.root.click({mAction:'related-image',value:'image_safe'});assert.equal(f.galleries.at(-1).id,'image_safe');
});

test('example-strip paging stays within the strip and survives selection and background refresh, then resets for another model',async t=>{
 const images=Array.from({length:30},(_,index)=>({type:'image',previewUrl:'/api/civitai/media/example-'+index}));
 const f=await setup(t,{versionOverride:{images}});await f.ui.open('model_0',{history:false,navigate:false});
 assert.equal((f.root.html.match(/class="model-example-thumbnail/g)||[]).length,30,'All cached examples remain reachable');
 assert.equal(f.root.exampleControls[0].disabled,true);assert.equal(f.root.exampleControls[1].disabled,false);
 f.win.scrollY=123;f.root.click({mAction:'scroll-examples',value:'1'});
 assert.deepEqual(f.root.exampleStrip.scrolls,[{left:174,behavior:'instant'}]);assert.equal(f.win.scrollY,123);
 f.root.exampleStrip.scrollLeft=700;f.root.emit('scroll',f.root.exampleStrip);f.root.click({mAction:'example-image',value:'12'});
 assert.equal(f.root.exampleStrip.scrollLeft,700,'Selecting a thumbnail preserves its visible strip range');
 f.win.dispatchEvent(new Event('awiw:gallery-prepared'));await tick();assert.equal(f.root.exampleStrip.scrollLeft,700,'A quiet relation update preserves the strip range');
 f.root.click({mAction:'reset-preview'});assert.equal(f.root.exampleStrip.scrollLeft,700);
 f.root.exampleStrip.scrollLeft=f.root.exampleStrip.scrollWidth-f.root.exampleStrip.clientWidth;f.root.emit('scroll',f.root.exampleStrip);assert.equal(f.root.exampleControls[1].disabled,true);
 f.root.click({mAction:'scroll-examples',value:'-1'});assert.equal(f.root.exampleControls[1].disabled,false);
 await f.ui.open('model_1',{history:false,navigate:false});assert.equal(f.root.exampleStrip.scrollLeft,0,'Another model starts with its own first examples');
});

test('Civitai preview has one examples heading and keeps the model-preview restore action',async t=>{
 const f=await setup(t,{itemOverride:{hasPreview:false,remotePreview:'/api/civitai/media/example-1'}});
 await f.ui.open('model_0',{history:false,navigate:false});
 const visual=()=>{const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));return detail.slice(detail.indexOf('data-asset-hero'),detail.indexOf('class="asset-detail-content"'));};
 assert.match(visual(),/<h3>Civitai examples <small>2<\/small><\/h3>/);
 assert.doesNotMatch(visual(),/class="model-hero-caption"|<span>Civitai example<\/span>/);
 const baseline=f.calls.length;f.root.click({mAction:'example-image',value:'1'});
 assert.match(visual(),/data-m-action="reset-preview"/);
 assert.doesNotMatch(visual(),/<span>Civitai example<\/span>/);
 f.root.click({mAction:'reset-preview'});
 assert.doesNotMatch(visual(),/data-m-action="reset-preview"/);
 assert.equal(f.calls.length,baseline,'Preview switching uses the cached examples');
});

test('Sources opens on demand and applying a primary source refreshes the current model without resetting its tab',async t=>{
 let writes=0;const fullHash='a'.repeat(64);const f=await setup(t,{onProvenance:({method,body})=>{if(method==='POST'){assert.deepEqual(body,{sourceId:'hf'});f.items[0].displayName='Official source title';writes++;}return Response.json({asset:{id:'model_0',primarySourceId:writes?'hf':null},sources:[{id:'hf',provider:'huggingface',sha256:fullHash,verified:true,primaryEligible:true,status:'available',metadata:{name:'Official source title'}}]});}});
 f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));assert.equal(f.calls.filter(call=>call.path.includes('/asset-provenance/')).length,0);
 f.root.click({mAction:'detail-tab',value:'sources'});await until(()=>f.root.html.includes('SHA-256 match'));assert.equal(f.calls.filter(call=>call.path.includes('/asset-provenance/')).length,1);
 const before=f.calls.filter(call=>call.path==='/api/model-assets/model_0').length;f.root.click({provenanceAction:'primary',sourceId:'hf'});await until(()=>f.calls.filter(call=>call.path==='/api/model-assets/model_0').length>before&&f.root.html.includes('Official source title'));
 assert.equal(writes,1);assert.match(f.root.html,/aria-labelledby="model-detail-tab-sources"/);assert.match(f.root.html,/class="model-provenance-card is-primary"/);
});

test('Overview attributes archive descriptions and example images to the shared listing without implying an upload-time snapshot',async t=>{
 const f=await setup(t,{itemOverride:{hasPreview:false,remotePreview:'/api/asset-provenance/media/example',remotePreviewSource:'civarchive'},detailOverride:{provenancePrimary:{provider:'civarchive',verified:true},metadataSummary:{description:'Shared listing description'},civitai:{status:'no-match'}}});
 await f.ui.open('model_0',{history:false,navigate:false});const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));
 assert.match(detail,/CivArchive · Shared model\/version listing; not a snapshot from this file’s upload date/);assert.match(detail,/Shared listing description/);assert.match(detail,/CivArchive · archived listing example/);assert.equal(f.calls.filter(call=>call.path.includes('/asset-provenance/')).length,0);
});

test('Overview does not label current Civitai descriptions as archived listing metadata',async t=>{
 const f=await setup(t,{detailOverride:{provenancePrimary:{provider:'civitai',verified:true},metadataSummary:{description:'Current source description'}}});await f.ui.open('model_0',{history:false,navigate:false});assert.match(f.root.html,/Current source description/);assert.doesNotMatch(f.root.html,/Shared model\/version listing/);
});

test('model identity shows purpose, role and the amount of internal structure evidence',async t=>{
 const structure={version:1,source:'metadata+tensor',architecture:'video-latent-upsampler',purposes:['video'],role:'upscale',configuration:{dims:3},evidence:Array.from({length:4},(_,index)=>({key:'layer.'+index+'.weight',shape:[128,128,3,3,3]}))};
 const f=await setup(t,{detailOverride:{modelStructure:structure,modelUsage:'upscale',purposeEvidence:[{source:'model-structure',architecture:structure.architecture}]}});
 await f.ui.open('model_0',{history:false,navigate:false});
 const dom=new JSDOM(f.root.html);t.after(()=>dom.window.close());
 const identity=[...dom.window.document.querySelectorAll('.model-info-section')].find(section=>section.querySelector('h3')?.textContent==='Model identity');
 const rows=Object.fromEntries([...identity.querySelectorAll('.model-compact-facts > div')].map(row=>[row.querySelector('dt').textContent,row.querySelector('dd').textContent]));
 assert.equal(rows.Purpose,'Video');assert.equal(rows['Model role'],'Upscale');
 assert.equal(rows['Structure evidence'],'video-latent-upsampler · configuration + 4 tensors');
});

test('internal structure labels remain plain text even when model evidence contains HTML',async t=>{
 const payload='bad"><img src=x onerror="alert(1)">';
 const structure={version:1,source:'tensor',architecture:payload,purposes:[payload],role:'image-processing',evidence:[{key:payload,shape:[320,4,3,3]}]};
 const f=await setup(t,{detailOverride:{modelStructure:structure,modelUsage:'image-processing'}});
 await f.ui.open('model_0',{history:false,navigate:false});
 const dom=new JSDOM(f.root.html);t.after(()=>dom.window.close());
 const identity=[...dom.window.document.querySelectorAll('.model-info-section')].find(section=>section.querySelector('h3')?.textContent==='Model identity');
 assert.ok(identity.textContent.includes(payload+' · 1 tensor'));assert.ok(identity.textContent.includes('Image processing'));
 assert.equal(identity.querySelector('img,script,[onerror]'),null);
});

test('an incomplete structure does not imply a verified purpose or role',async t=>{
 const f=await setup(t,{detailOverride:{modelStructure:{architecture:'lotus-task-unet',source:'tensor',role:'image-processing',purposes:['image'],evidence:[{key:'conv_in.weight'}]},modelUsage:'image-processing',purposeEvidence:[{source:'model-structure',architecture:'lotus-task-unet'}]}});
 await f.ui.open('model_0',{history:false,navigate:false});
 const dom=new JSDOM(f.root.html);t.after(()=>dom.window.close());
 const identity=[...dom.window.document.querySelectorAll('.model-info-section')].find(section=>section.querySelector('h3')?.textContent==='Model identity');
 assert.doesNotMatch(identity.textContent,/Structure evidence|Model role|lotus-task-unet|\[object Object\]/);
});

test('example-strip scrolling follows AWIW motion changes even when the operating system prefers reduced motion',async t=>{
 const f=await setup(t);await f.ui.open('model_0',{history:false,navigate:false});
 const previous=Object.getOwnPropertyDescriptor(globalThis,'matchMedia');
 Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:()=>({matches:true})});
 t.after(()=>{if(previous)Object.defineProperty(globalThis,'matchMedia',previous);else delete globalThis.matchMedia;});
 document.documentElement.dataset={motion:'full'};f.root.click({mAction:'scroll-examples',value:'1'});
 assert.equal(f.root.exampleStrip.scrolls.at(-1).behavior,'smooth');
 document.documentElement.dataset.motion='reduced';f.root.click({mAction:'scroll-examples',value:'-1'});
 assert.equal(f.root.exampleStrip.scrolls.at(-1).behavior,'instant');
});

test('empty cached example sets retain separate local and remote detail explanations',async t=>{
 const f=await setup(t,{versionOverride:{images:[]}});await f.ui.open('model_0',{history:false,navigate:false});
 assert.match(f.root.html,/No cached example previews are available/);assert.match(f.root.html,/linked.png/);assert.doesNotMatch(f.root.html,/data-m-example-strip/);
 await f.ui.openRemote(34,{history:false,navigate:false});assert.match(f.root.html,/No cached example previews are available/);assert.match(f.root.html,/No local model file is linked/);assert.doesNotMatch(f.root.html,/data-m-action="scroll-examples"/);
});

test('video covers use still posters and deferred sources, while detail and example videos expose controls outside a button',async t=>{
 const media={type:'video',posterUrl:'/api/civitai/media/cover-poster',previewUrl:'/api/civitai/media/cover-poster',videoUrl:'/api/civitai/media/cover-video',width:320,height:480};
 const example={...media,posterUrl:'/api/civitai/media/example-poster',previewUrl:'/api/civitai/media/example-poster',videoUrl:'/api/civitai/media/example-video'};
 const f=await setup(t,{itemOverride:{hasPreview:false,remotePreview:media.posterUrl,remoteMedia:media},versionOverride:{images:[media,example]}});
 assert.match(f.root.html,/<img[^>]*src="\/api\/civitai\/media\/cover-poster"/);
 assert.match(f.root.html,/<video[^>]*data-asset-video="hover"[^>]*data-video-src="\/api\/civitai\/media\/cover-video"[^>]*preload="none"[^>]*muted/);
 assert.doesNotMatch(f.root.html,/<video[^>]*\ssrc=|<video[^>]*\sautoplay/);
 f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));
 const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));
 assert.match(detail,/<video[^>]*data-asset-video="detail"[^>]*controls/);assert.match(detail,/data-video-play>[^<]*Play video|data-video-play>.*Play video/);
 const strip=detail.slice(detail.indexOf('class="model-example-section"'),detail.indexOf('class="asset-detail-content"'));assert.match(strip,/example-poster/);assert.doesNotMatch(strip,/<video|data-video-src/,'Filmstrip videos remain still posters until selected in the main hero');
 assert.doesNotMatch(detail,/class="model-hero-preview"|data-m-action="open-preview"/);
 f.root.click({mAction:'example-image',value:'1'});assert.match(f.root.html,/data-video-src="\/api\/civitai\/media\/example-video"/);assert.match(f.root.html,/data-m-action="reset-preview"/);
 f.root.click({mAction:'reset-preview'});assert.doesNotMatch(f.root.html,/data-video-src="\/api\/civitai\/media\/example-video"/);
 await f.ui.openRemote(34,{history:false,navigate:false});assert.match(f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"')),/data-video-src="\/api\/civitai\/media\/cover-video"/,'Cached-only detail preserves the first video cover order');
});

test('an existing local cover remains primary even when Civitai starts with a video',async t=>{
 const media={type:'video',posterUrl:'/api/civitai/media/poster',previewUrl:'/api/civitai/media/poster',videoUrl:'/api/civitai/media/clip'};
 const f=await setup(t,{itemOverride:{remotePreview:media.posterUrl,remoteMedia:media},versionOverride:{images:[media]}});
 assert.doesNotMatch(f.root.html,/<video/);f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));
 assert.match(f.root.html,/data-m-action="open-preview"/);assert.doesNotMatch(f.root.html,/<video/);
 f.root.click({mAction:'example-image',value:'0'});assert.match(f.root.html,/data-asset-video="detail"/);assert.match(f.root.html,/data-video-src="\/api\/civitai\/media\/clip"/);
});

test('late detail and related responses cannot replace another selected model or reopen a closed detail',async t=>{
 const f=await setup(t);for(const path of ['/api/model-assets/model_0','/api/models/model_0/related-images'])f.holds.add(path);
 const first=f.ui.open('model_0',{history:false,navigate:false});await until(()=>f.pending.size===2);
 await f.ui.open('model_1',{history:false,navigate:false});assert.match(f.root.html,/data-asset-id="model_1"/);
 await f.release('/api/model-assets/model_0');await f.release('/api/models/model_0/related-images');await first;assert.match(f.root.html,/data-asset-id="model_1"/);assert.match(f.root.html,/image_model_1/);assert.doesNotMatch(f.root.html,/image_model_0/);
 for(const path of ['/api/model-assets/model_2','/api/models/model_2/related-images'])f.holds.add(path);
 const pending=f.ui.open('model_2',{history:false,navigate:false});await until(()=>f.pending.size===2);await f.ui.closeDetail({history:false});await f.release('/api/model-assets/model_2');await f.release('/api/models/model_2/related-images');await pending;assert.equal(f.ui.hasDetail(),false);assert.doesNotMatch(f.root.html,/data-asset-detail="model"/);
});

test('unmount clears detail identity for route hydration while preserving list filters and pending external opens',async t=>{
 const f=await setup(t);f.root.emit('change',{dataset:{mFilter:'sort'},value:'name'});await tick();await f.ui.open('model_1',{history:false,navigate:false});f.ui.unmount();assert.equal(f.ui.hasDetail(),false);assert.match(f.ui.render(),/value="name" selected/);
 await f.ui.open('model_2',{history:false,navigate:false});assert.equal(f.ui.hasDetail(),true);f.root.innerHTML=f.ui.render();f.ui.mount(f.root);await until(()=>f.root.html.includes('local trigger'));assert.match(f.root.html,/data-asset-id="model_2"/);assert.equal(f.details.length,0);assert.equal(f.navigations.length,0);
});

test('restoring a detail through history retains its original filtered-list scroll position',async t=>{
 const f=await setup(t);f.root.emit('change',{dataset:{mFilter:'status'},value:'available'});await tick();f.root.click({mAction:'load-more'});await until(()=>f.root.html.includes('Local model 69'));
 f.win.scrollY=675;f.root.scope.scrollTop=119;f.root.results.scrollTop=1107;await f.ui.open('model_60',{history:false,navigate:false});f.ui.unmount();f.win.scrollY=0;
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);
 await f.ui.open('model_60',{history:false,navigate:false,restoring:true});await until(()=>f.root.html.includes('local trigger'));
 await f.ui.closeDetail({history:false});assert.equal(f.win.scrollY,675);assert.equal(f.root.scope.scrollTop,119);assert.equal(f.root.results.scrollTop,1107);assert.match(f.root.html,/70 \/ 70 models loaded/);assert.match(f.root.html,/value="available" selected/);
});

test('a cross-workspace return restores list scroll after route reset and delayed model reload',async t=>{
 const f=await setup(t);f.root.emit('change',{dataset:{mFilter:'sort'},value:'name'});await tick();f.root.click({mAction:'load-more'});await until(()=>f.root.html.includes('Local model 69'));
 f.win.scrollY=520;await f.ui.open('model_60',{history:false,navigate:false});f.ui.unmount();
 f.holds.add('/api/model-assets');f.root.innerHTML=f.ui.render();f.ui.mount(f.root);f.win.scrollTo({left:0,top:0});
 await until(()=>f.pending.has('/api/model-assets'));assert.equal(f.win.scrollY,520,'Mount restores after the app synchronously resets the page position');
 f.win.scrollY=150;await f.release('/api/model-assets');await until(()=>!f.root.html.includes('aria-busy="true"'));await tick();
 assert.equal(f.win.scrollY,520,'A delayed listing render restores the saved position again');assert.equal(f.ui.hasDetail(),false);assert.match(f.root.html,/70 \/ 70 models loaded/);assert.match(f.root.html,/value="name" selected/);
});

test('a user scroll during delayed reload takes precedence over a pending list restoration',async t=>{
 const f=await setup(t);f.win.scrollY=420;await f.ui.open('model_0',{history:false,navigate:false});f.ui.unmount();f.holds.add('/api/model-assets');
 f.root.innerHTML=f.ui.render();f.ui.mount(f.root);f.win.scrollTo({left:0,top:0});await until(()=>f.pending.has('/api/model-assets'));assert.equal(f.win.scrollY,420);
 f.win.dispatchEvent(new Event('wheel'));f.win.scrollY=260;await f.release('/api/model-assets');await until(()=>!f.root.html.includes('aria-busy="true"'));await tick();assert.equal(f.win.scrollY,260);
});

test('an incoming image supplies the remote model hero before cached metadata arrives',async t=>{
 const f=await setup(t),route='/api/civitai/versions/34';f.holds.add(route);
 const origin={assetMotionSnapshot:true,src:'/api/civitai/media/incoming-preview',rect:{left:40,top:80,width:180,height:270},fromDetail:true};
 const loading=f.ui.openRemote(34,{history:false,navigate:false,origin});await until(()=>f.pending.has(route));
 const detail=f.root.html.slice(f.root.html.indexOf('<section class="asset-detail"'));
 assert.match(detail,/data-m-transition-preview src="\/api\/civitai\/media\/incoming-preview" width="180" height="270"/);assert.doesNotMatch(detail,/data-m-action="open-preview"/,'The temporary image is not an actionable model preview');
 await f.release(route);await loading;assert.doesNotMatch(f.root.html,/data-m-transition-preview/);assert.match(f.root.html,/Cached remote model/);assert.match(f.root.html,/src="\/api\/civitai\/media\/example-1"/);
 f.holds.add(route);const noOrigin=f.ui.openRemote(34,{history:false,navigate:false});await until(()=>f.pending.has(route));assert.doesNotMatch(f.root.html,/data-m-transition-preview|incoming-preview/);await f.release(route);await noOrigin;
});

test('File details distinguish SHA-only readiness and quietly refresh the remaining hashes without reloading the library',async t=>{
 const detailOverride={hashProfileVersion:1,hashEnrichment:{status:'pending'}};
 const f=await setup(t,{detailOverride});await f.ui.open('model_0',{history:false,navigate:false});
 assert.doesNotMatch(f.root.html,/data-m-hash-enrichment/);assert.equal(f.timers.size,0);
 f.root.click({mAction:'detail-tab',value:'file'});
 assert.match(f.root.html,/SHA-256 is ready/);assert.match(f.root.html,/after scanning and synchronization finish/);assert.match(f.root.html,/Compute remaining hashes/);assert.doesNotMatch(f.root.html,/Recheck hashes|Computing…/);
 assert.equal((f.root.html.match(/class="model-hash-row"/g)||[]).length,1);
 const before=f.calls.length;detailOverride.hashEnrichment={status:'running'};await f.timer(3000);
 assert.deepEqual(f.calls.slice(before).map(call=>call.path),['/api/model-assets/model_0']);
 assert.match(f.root.html,/Additional hashes are being computed in the background/);assert.match(f.root.html,RegExp('a'.repeat(64)));assert.doesNotMatch(f.root.html,/asset-progress-banner/);
 detailOverride.hashProfileVersion=2;detailOverride.hashEnrichment={status:'complete'};detailOverride.hashes=[{algorithm:'SHA256',digest:'a'.repeat(64),status:'ready'},{algorithm:'MD5',digest:'b'.repeat(32),status:'ready'}];
 await f.timer(3000);assert.match(f.root.html,/MD5/);assert.match(f.root.html,/Recheck hashes/);assert.doesNotMatch(f.root.html,/data-m-hash-enrichment|Compute remaining hashes/);assert.equal(f.timers.size,0);
});

test('auxiliary hash polling stops when the File tab or its detail is closed',async t=>{
 const f=await setup(t,{detailOverride:{hashProfileVersion:1,hashEnrichment:{status:'pending'}}});await f.ui.open('model_0',{history:false,navigate:false});
 f.root.click({mAction:'detail-tab',value:'file'});assert.ok([...f.timers.values()].some(timer=>timer.ms===3000));
 f.root.emit('keydown',{dataset:{mAction:'detail-tab'}},{key:'Home'});assert.equal(f.timers.size,0);assert.doesNotMatch(f.root.html,/data-m-hash-enrichment/);
 f.root.emit('keydown',{dataset:{mAction:'detail-tab'}},{key:'End'});assert.ok([...f.timers.values()].some(timer=>timer.ms===3000));
 await f.ui.closeDetail({history:false});assert.equal(f.timers.size,0);assert.match(f.root.html,/Local model 59/);
});

test('a user can prioritize full hashes during quiet enrichment using the existing main hash action',async t=>{
 const detailOverride={hashProfileVersion:1,hashEnrichment:{status:'running'}};
 const f=await setup(t,{detailOverride,onHash:()=>{detailOverride.hashStatus='hashing';}});await f.ui.open('model_0',{history:false,navigate:false});
 f.root.click({mAction:'detail-tab',value:'file'});
 assert.match(f.root.html,/data-m-action="hash"[^>]*>Compute remaining hashes/);assert.doesNotMatch(f.root.html,/data-m-action="hash"[^>]*disabled/);
 f.root.click({mAction:'hash',value:'model_0'});f.root.click({mAction:'hash',value:'model_0'});await until(()=>f.root.html.includes('Computing…'));
 assert.equal(f.calls.filter(call=>call.path==='/api/models/model_0/hash').length,1);assert.match(f.root.html,/data-m-action="hash"[^>]*disabled/);assert.doesNotMatch(f.root.html,/data-m-hash-enrichment/);
 await until(()=>[...f.timers.values()].some(timer=>timer.ms===1000));
});

test('auxiliary errors remain a small local hint and keep the saved SHA and Civitai match usable',async t=>{
 const detailOverride={hashProfileVersion:1,hashEnrichment:{status:'error',error:'Could not calculate <auxiliary>'}};
 const f=await setup(t,{detailOverride});await f.ui.open('model_0',{history:false,navigate:false});f.root.click({mAction:'detail-tab',value:'file'});
 assert.match(f.root.html,/Additional hashes could not be completed/);assert.match(f.root.html,/Could not calculate &lt;auxiliary&gt;/);assert.match(f.root.html,/Compute remaining hashes/);assert.match(f.root.html,RegExp('a'.repeat(64)));assert.equal(f.timers.size,0);assert.doesNotMatch(f.root.html,/role="alert"|Sync failed/);
 f.root.click({mAction:'detail-tab',value:'overview'});assert.match(f.root.html,/Matched/);assert.doesNotMatch(f.root.html,/auxiliary|Sync failed/);
 setLocale('ko');f.root.click({mAction:'detail-tab',value:'file'});assert.match(f.root.html,/나머지 해시 계산을 완료하지 못했습니다/);assert.doesNotMatch(f.root.html,/models\.extraHashes/);
});

test('unavailable auxiliary hashes do not claim that a readable original file is missing',async t=>{
 const f=await setup(t,{detailOverride:{hashProfileVersion:1,hashEnrichment:{status:'unavailable'}}});await f.ui.open('model_0',{history:false,navigate:false});f.root.click({mAction:'detail-tab',value:'file'});
 assert.match(f.root.html,/Additional hashes are not ready yet/);assert.doesNotMatch(f.root.html,/original file cannot be read|File missing/);assert.match(f.root.html,/Compute remaining hashes/);assert.equal(f.timers.size,0);
});

test('confirmed missing model records can be removed from every detail tab, with an explicit cancelable confirmation',async t=>{
 const f=await setup(t,{itemOverride:{availability:'missing'}});await f.ui.open('model_0',{history:false,navigate:false});
 for(const tab of ['overview','metadata','file']){
  f.root.click({mAction:'detail-tab',value:tab});assert.match(f.root.html,/data-m-action="request-remove-record" data-value="model_0"/);
 }
 f.root.click({mAction:'confirm-remove-record',value:'model_0'});await tick();assert.ok(f.calls.every(call=>call.method!=='DELETE'),'A forged confirmation without opening the notice cannot remove a record');
 f.root.click({mAction:'request-remove-record',value:'model_0'});assert.match(f.root.html,/data-m-action="confirm-remove-record" data-value="model_0"/);assert.match(f.root.html,/data-m-action="cancel-remove-record"/);assert.match(f.root.html,/data-asset-id="model_0"/);assert.ok(f.calls.every(call=>call.method!=='DELETE'));
 f.root.click({mAction:'cancel-remove-record'});assert.doesNotMatch(f.root.html,/data-m-action="confirm-remove-record"/);assert.match(f.root.html,/data-m-action="request-remove-record"/);assert.equal(f.ui.hasDetail(),true);assert.ok(f.calls.every(call=>call.method!=='DELETE'));
 setLocale('ko');f.root.click({mAction:'detail-tab',value:'overview'});assert.doesNotMatch(f.root.html,/models\.(?:removeRecord|missingRecord)/);
});

test('removing one missing record refreshes list and folder counts while retaining browsing filters and replacing its route',async t=>{
 const f=await setup(t,{itemOverride:{availability:'missing'}});
 f.root.emit('change',{dataset:{mFilter:'sort'},value:'name'});f.root.emit('change',{dataset:{mFilter:'metadata'},value:'synced'});await tick();
 await f.ui.open('model_0',{history:false,navigate:false});f.root.click({mAction:'request-remove-record',value:'model_0'});
 const before=f.calls.length;f.root.click({mAction:'confirm-remove-record',value:'model_0'});
 await until(()=>!f.ui.hasDetail()&&f.root.html.includes('Local model 60'));
 const after=f.calls.slice(before),deletions=after.filter(call=>call.method==='DELETE');assert.deepEqual(deletions.map(({path,body})=>({path,body})),[{path:'/api/models/model_0/record',body:{}}]);
 assert.ok(after.some(call=>call.path==='/api/model-assets/sources'),'Folder counts are refreshed after removal');
 const listing=after.findLast(call=>call.path==='/api/model-assets');assert.ok(listing);assert.equal(listing.query.get('sort'),'name');assert.equal(listing.query.get('metadata'),'synced');
 assert.equal(f.source.modelCount,69);assert.doesNotMatch(f.root.html,/data-m-select="model_0"/);assert.match(f.root.html,/value="name" selected/);assert.match(f.root.html,/value="synced" selected/);assert.match(f.root.html,/60 \/ 69 models loaded/);
 assert.equal(f.details.at(-1).value,null);assert.equal(f.details.at(-1).options.replace,true,'The removed asset must not remain the current history entry');
});

test('a pending record removal disables duplicate confirmation until its single request finishes',async t=>{
 const f=await setup(t,{itemOverride:{availability:'missing'}}),path='/api/models/model_0/record';await f.ui.open('model_0',{history:false,navigate:false});f.holds.add(path);
 f.root.click({mAction:'request-remove-record',value:'model_0'});f.root.click({mAction:'confirm-remove-record',value:'model_0'});await until(()=>f.pending.has(path));
 assert.match(f.root.html,/data-m-action="confirm-remove-record"[^>]*disabled/);f.root.click({mAction:'confirm-remove-record',value:'model_0'});await tick();assert.equal(f.calls.filter(call=>call.path===path).length,1);
 await f.release(path);await until(()=>!f.ui.hasDetail());assert.equal(f.items.length,69);
});

test('a rejected record removal keeps its detail and escaped error available for retry or cancel',async t=>{
 let attempts=0;const f=await setup(t,{itemOverride:{availability:'missing'},onRemove:()=>++attempts===1?Response.json({error:{message:'The folder could not be checked <offline>.'}},{status:409}):undefined});await f.ui.open('model_0',{history:false,navigate:false});
 f.root.click({mAction:'request-remove-record',value:'model_0'});f.root.click({mAction:'confirm-remove-record',value:'model_0'});await until(()=>f.root.html.includes('The folder could not be checked &lt;offline&gt;.'));
 assert.equal(f.ui.hasDetail(),true);assert.equal(f.items.length,70);assert.match(f.root.html,/data-asset-id="model_0"/);assert.match(f.root.html,/data-m-action="cancel-remove-record"/);assert.match(f.root.html,/data-m-action="confirm-remove-record"/);assert.doesNotMatch(f.root.html,/data-m-action="confirm-remove-record"[^>]*disabled/);
 f.root.click({mAction:'confirm-remove-record',value:'model_0'});await until(()=>!f.ui.hasDetail());assert.equal(attempts,2);assert.equal(f.items.length,69);assert.doesNotMatch(f.root.html,/could not be checked/);
});

test('record removal is unavailable for readable, unverified, remote-only, and not-yet-confirmed missing details',async t=>{
 const detailOverride={availability:'available'},f=await setup(t,{detailOverride});await f.ui.open('model_0',{history:false,navigate:false});assert.doesNotMatch(f.root.html,/data-m-action="request-remove-record"/);
 detailOverride.availability='unverified';await f.ui.open('model_1',{history:false,navigate:false});assert.doesNotMatch(f.root.html,/data-m-action="request-remove-record"/);
 await f.ui.openRemote(34,{history:false,navigate:false});assert.doesNotMatch(f.root.html,/data-m-action="request-remove-record"/);
 detailOverride.availability='missing';f.items[2].availability='missing';const path='/api/model-assets/model_2';f.holds.add(path);const opening=f.ui.open('model_2',{history:false,navigate:false});await until(()=>f.pending.has(path));assert.doesNotMatch(f.root.html,/data-m-action="request-remove-record"/,'A cached list status alone does not permit record deletion');
 await f.release(path);await opening;assert.match(f.root.html,/data-m-action="request-remove-record" data-value="model_2"/);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('finishing an older deletion cannot close a different model opened while the deletion was pending',async t=>{
 const f=await setup(t,{itemOverride:{availability:'missing'}}),path='/api/models/model_0/record';await f.ui.open('model_0',{history:false,navigate:false});f.holds.add(path);
 f.root.click({mAction:'request-remove-record',value:'model_0'});f.root.click({mAction:'confirm-remove-record',value:'model_0'});await until(()=>f.pending.has(path));
 await f.ui.open('model_1',{history:false,navigate:false});assert.match(f.root.html,/data-asset-id="model_1"/);const before=f.calls.filter(call=>call.path==='/api/model-assets').length;
 await f.release(path);await until(()=>f.items.length===69&&f.calls.filter(call=>call.path==='/api/model-assets').length>before);await tick();await tick();
 assert.equal(f.ui.hasDetail(),true);assert.match(f.root.html,/data-asset-id="model_1"/);assert.match(f.root.html,/image_model_1/);assert.doesNotMatch(f.root.html,/data-m-action="confirm-remove-record"/);assert.ok(f.details.every(entry=>entry.value!==null),'Completion cannot clear the newer detail route');
});


test('only available local LoRAs expose Send to ComfyUI and hand off the selected asset without generating',async t=>{
 const f=await setup(t);f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));
 assert.match(f.root.html,/data-m-action="send-lora"/);f.root.click({mAction:'send-lora'});
 assert.equal(f.loras.length,1);assert.equal(f.loras[0].modelId,'model_0');
 assert.ok(!f.calls.some(call=>String(call.url||call.path).includes('/submit')));
});

test('missing files and non-LoRA models cannot be sent to LoRA Studio',async t=>{
 const f=await setup(t,{itemOverride:{availability:'missing'}});f.root.click({mSelect:'model_0'});await until(()=>f.root.html.includes('local trigger'));
 assert.doesNotMatch(f.root.html,/data-m-action="send-lora"/);f.root.click({mAction:'send-lora'});assert.equal(f.loras.length,0);
 f.items[1].availability='available';f.items[1].group='checkpoints';f.ui.open('model_1',{navigate:false});
 await until(()=>f.root.html.includes('local-1.safetensors'));assert.doesNotMatch(f.root.html,/data-m-action="send-lora"/);
});

test('component details retain a folder when their source is outside the Models scope',async t=>{
 const f=await setup(t,{detailOverride:{sourceId:'component-only-source',folder:'',path:'C:\\Supporting\\vae\\fixture.safetensors'}});
 await f.ui.open('model_0',{history:false,navigate:false});
 assert.match(f.root.html,/<dt>Folder<\/dt><dd>C:\\Supporting\\vae<\/dd>/);
 f.root.click({mAction:'detail-tab',value:'file'});
 assert.match(f.root.html,/<dt>Folder<\/dt><dd>C:\\Supporting\\vae<\/dd>/);
});
