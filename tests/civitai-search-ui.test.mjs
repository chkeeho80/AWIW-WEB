import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createCivitai} from '../src/civitai.js';
import {getLocale,setLocale} from '../src/i18n.js';

const decode=value=>String(value??'').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
async function until(predicate){for(let n=0;n<200&&!predicate();n++)await tick();assert.ok(predicate(),'The search interaction did not finish.');}
function assertOnlyTrustedDetailIcons(html){
 const sides=[];
 const withoutIcons=html.replace(/(<button\b(?=[^>]*\bclass="[^"]*\bpanel-header-toggle\b)[^>]*>)<img class="icon" src="\/public\/icons\/chevron-(left|right)\.svg" alt="">(<\/button>)/g,(match,start,side,end)=>{sides.push(side);return start+end;});
 assert.deepEqual(sides,['left','right']);
 assert.doesNotMatch(withoutIcons,/<img/,'Filtered samples must not render remote or untrusted images.');
}
class Surface{
 isConnected=true;html='';nodes=new Map();
 set innerHTML(value){
  this.html=value;this.nodes=new Map();
  for(const match of value.matchAll(/<input\b([^>]*\bid="([^"]+)"[^>]*)>/g))this.nodes.set('#'+match[2],{id:match[2],value:decode(match[1].match(/\bvalue="([^"]*)"/)?.[1]||'')});
  for(const match of value.matchAll(/<select\b[^>]*\bid="([^"]+)"[^>]*>([\s\S]*?)<\/select>/g)){
   const options=[...match[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(option=>({value:decode(option[1].match(/\bvalue="([^"]*)"/)?.[1]??option[2]),selected:/\bselected\b/.test(option[1])}));
   this.nodes.set('#'+match[1],{id:match[1],value:(options.find(option=>option.selected)||options[0])?.value||'',options});
  }
  for(const match of value.matchAll(/data-c-scroll="([^"]+)"/g))this.nodes.set(`[data-c-scroll="${match[1]}"]`,{scrollTop:0});
 }
 get innerHTML(){return this.html;}
 querySelector(selector){return this.nodes.get(selector)||null;}
 input(id,value){const node=this.querySelector('#'+id);assert.ok(node,'Expected input '+id);node.value=value;this.oninput?.({target:node});}
 change(id,value){const node=this.querySelector('#'+id);assert.ok(node,'Expected selection '+id);node.value=String(value);this.onchange?.({target:node});}
 submit(){this.onsubmit?.({target:{id:'c-search-form'},preventDefault(){}});}
 click(action,value=''){this.onclick?.({target:{closest:()=>({disabled:false,dataset:{cAction:action,value:String(value)}})}});}
 scroll(key){return this.querySelector(`[data-c-scroll="${key}"]`);}
}
function version(id,modelId=1,extra={}){return{id,modelId,modelName:'Model '+modelId,name:'Version '+id,type:'LORA',baseModel:'SDXL',creator:'creator',description:'Description '+id,triggerWords:[],images:[],files:[{id:id*10,name:'file-'+id+'.safetensors',hashes:{SHA256:'a'.repeat(64)},ownedIds:[]}],...extra};}
function model(id,versions=[version(id*100,id)]){return{id,name:'Model '+id,versions};}
async function fixture(t,{handler=()=>({items:[model(1)],nextCursor:null}),extraHandler,sourcesHandler=()=>({items:[]}),settingsHandler=()=>({showDownloadLocationNotice:true})}={}){
 const originals={fetch:globalThis.fetch,locale:getLocale()},calls=[],owned=[],navigations=[],notifications=[];let searchHandler=handler;
 globalThis.fetch=async(url,options={})=>{const parsed=new URL(String(url),'http://local'),call={path:parsed.pathname,query:Object.fromEntries(parsed.searchParams),signal:options.signal};calls.push(call);let result;
  if(call.path==='/api/model-sources')result=await sourcesHandler(call);else if(call.path==='/api/civitai/settings')result=await settingsHandler(call);else if(call.path==='/api/civitai/search')result=await searchHandler(call.query,call);else if(extraHandler)result=await extraHandler(call,options);else assert.fail('Unexpected request '+call.path);
  return Response.json(result);
 };
 setLocale('en');const ui=createCivitai({openModel:id=>owned.push(id),navigate:(...args)=>navigations.push(args),toast:(message,options)=>notifications.push({message,...options})}),root=new Surface();ui.setContentRatings({configured:true,levels:['PG'],mask:1,revision:1});root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();globalThis.fetch=originals.fetch;setLocale(originals.locale);});
 await until(()=>root.html.includes('Explore Civitai')&&calls.length===2&&!root.html.includes('role="status"'));
 const f={ui,root,calls,owned,navigations,notifications,setHandler:handler=>{searchHandler=handler;},searches:()=>calls.filter(call=>call.path==='/api/civitai/search'),async search(query='cloud'){root.input('c-query',query);root.submit();await until(()=>f.searches().length>0&&!root.html.includes('role="status"'));}};
 return f;
}

test('catalog search leaves model selection to the user instead of opening the first result',async t=>{
 const f=await fixture(t);await f.search('cloud');assert.match(f.root.html,/data-c-action="version"/);assert.doesNotMatch(f.root.html,/Back to results/);assert.doesNotMatch(f.root.html,/file-100\.safetensors/);
 f.root.click('version',100);assert.match(f.root.html,/Back to results/);assert.match(f.root.html,/file-100\.safetensors/);assert.equal(f.searches().length,1,'Opening a cached result does not issue another catalog search.');
});

test('hash copy waits for clipboard completion and an unavailable clipboard reports failure without changing the selected model',async t=>{
 const original=Object.getOwnPropertyDescriptor(globalThis,'navigator'),pending=deferred();let copied;
 Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:value=>{copied=value;return pending.promise;}}}});
 t.after(()=>original?Object.defineProperty(globalThis,'navigator',original):delete globalThis.navigator);
 const f=await fixture(t);await f.search('cloud');f.root.click('version',100);const count=f.calls.length;
 f.root.click('copy-hash',1000);await tick();assert.equal(copied,'a'.repeat(64));assert.deepEqual(f.notifications,[]);
 pending.resolve();await until(()=>f.notifications.length===1);assert.deepEqual(f.notifications,[{message:'Copied',kind:'success'}]);
 globalThis.navigator.clipboard=undefined;f.notifications.length=0;f.root.click('copy-hash',1000);await until(()=>f.notifications.length===1&&!f.root.html.includes('role="status"'));
 assert.equal(f.notifications[0].kind,'error');assert.match(f.notifications[0].message,/Select it and copy it manually/);
 assert.match(f.root.html,/Back to results/);assert.match(f.root.html,/file-100\.safetensors/);assert.equal(f.calls.length,count);
});

test('Load more uses submitted filters and deduplicates overlapping pages despite unsent edits',async t=>{
 const f=await fixture(t,{handler:query=>query.cursor?{items:[model(1),model(2)],nextCursor:null}:{items:[model(1)],nextCursor:'next-page'}});
 f.root.input('c-creator','original-creator');f.root.change('c-type','LORA');f.root.change('c-sort','Most Downloaded');await f.search('submitted query');
 f.root.input('c-query','unsubmitted query');f.root.input('c-creator','unsent-creator');f.root.change('c-type','Checkpoint');f.root.change('c-sort','Newest');f.root.click('more');
 await until(()=>f.searches().length===2&&!f.root.html.includes('role="status"'));
 assert.deepEqual(f.searches()[1].query,{q:'submitted query',type:'LORA',username:'original-creator',sort:'Most Downloaded',cursor:'next-page'});
 assert.equal((f.root.html.match(/data-c-action="version"/g)||[]).length,2);assert.match(f.root.html,/2 models loaded/);assert.equal(f.root.querySelector('#c-query').value,'unsubmitted query');
});

test('a failed replacement search keeps successful results and their cursor associated with the original query',async t=>{
 const f=await fixture(t,{handler:query=>query.cursor?{items:[model(2)],nextCursor:null}:{items:[model(1)],nextCursor:'original-page'}});
 f.root.input('c-creator','original-creator');f.root.change('c-type','LORA');await f.search('original query');
 f.setHandler(()=>{throw new Error('Search temporarily unavailable');});
 f.root.input('c-creator','new-creator');f.root.change('c-type','Checkpoint');await f.search('replacement query');
 assert.match(f.root.html,/Search temporarily unavailable/);assert.match(f.root.html,/Results for “original query”/);assert.match(f.root.html,/Model 1/);
 assert.equal(f.root.querySelector('#c-query').value,'replacement query');assert.equal(f.root.querySelector('#c-creator').value,'new-creator');
 f.setHandler(()=>({items:[model(2)],nextCursor:null}));f.root.click('more');
 await until(()=>f.searches().length===3&&!f.root.html.includes('role="status"'));
 assert.deepEqual(f.searches()[2].query,{q:'original query',type:'LORA',username:'original-creator',sort:'Newest',cursor:'original-page'});
 assert.match(f.root.html,/Model 1/);assert.match(f.root.html,/Model 2/);assert.match(f.root.html,/Results for “original query”/);
 assert.equal(f.root.querySelector('#c-query').value,'replacement query');
 f.setHandler(()=>({items:[model(3)],nextCursor:'replacement-page'}));f.root.submit();
 await until(()=>f.searches().length===4&&!f.root.html.includes('role="status"'));
 assert.deepEqual(f.searches()[3].query,{q:'replacement query',type:'Checkpoint',username:'new-creator',sort:'Newest'});
 assert.match(f.root.html,/Results for “replacement query”/);assert.match(f.root.html,/Model 3/);assert.doesNotMatch(f.root.html,/Model 1|Model 2/);
});

test('a failed Load more can retry the same page without replacing existing results or using unsent filters',async t=>{
 const f=await fixture(t,{handler:()=>({items:[model(1)],nextCursor:'retry-page'})});await f.search('kept query');
 f.root.input('c-query','unsent query');f.setHandler(()=>{throw new Error('Page temporarily unavailable');});f.root.click('more');
 await until(()=>f.searches().length===2&&!f.root.html.includes('role="status"'));
 assert.match(f.root.html,/Page temporarily unavailable/);assert.match(f.root.html,/Model 1/);assert.match(f.root.html,/data-c-action="more"/);
 f.setHandler(()=>({items:[model(1),model(2)],nextCursor:null}));f.root.click('more');
 await until(()=>f.searches().length===3&&!f.root.html.includes('role="status"'));
 assert.deepEqual(f.searches()[2].query,f.searches()[1].query);assert.equal(f.searches()[2].query.q,'kept query');assert.equal(f.searches()[2].query.cursor,'retry-page');
 assert.match(f.root.html,/2 models loaded/);assert.doesNotMatch(f.root.html,/Page temporarily unavailable|data-c-action="more"/);assert.equal(f.root.querySelector('#c-query').value,'unsent query');
});

test('failed download context stays visible through search and can reload folders without leaving the detail',async t=>{
 let reads=0;
 const f=await fixture(t,{handler:()=>({versions:[version(101)]}),sourcesHandler:()=>{if(++reads===1)throw new Error('Folder list unavailable');return{items:[{id:'personal',path:'D:/Personal Models'}]};}});
 assert.match(f.root.html,/Folder list unavailable/);assert.match(f.root.html,/data-c-action="retry-context"/);
 await f.search('version:101');
 assert.match(f.root.html,/Back to results/);assert.match(f.root.html,/Folder list unavailable/);assert.match(f.root.html,/<select id="c-destination" disabled/);
 assert.match(f.root.html,/data-c-action="download"[^>]*disabled/);
 const before=f.calls.length;f.root.change('c-destination','stale-source');f.root.click('download',1010);await tick();assert.equal(f.calls.length,before,'Unavailable download options must not silently use an old destination.');
 f.root.scroll('info').scrollTop=147;f.root.scroll('files').scrollTop=91;f.root.click('retry-context');await until(()=>reads===2&&!f.root.html.includes('role="status"'));
 assert.doesNotMatch(f.root.html,/Folder list unavailable|data-c-action="retry-context"/);assert.match(f.root.html,/D:\/Personal Models/);assert.doesNotMatch(f.root.html,/<select id="c-destination" disabled/);
 assert.doesNotMatch(f.root.html,/data-c-action="download"[^>]*disabled/);assert.equal(f.searches().length,1);assert.match(f.root.html,/file-101\.safetensors/);
 assert.equal(f.root.scroll('info').scrollTop,147);assert.equal(f.root.scroll('files').scrollTop,91);
 f.root.click('back');assert.equal(f.root.querySelector('#c-query').value,'version:101');
});

test('retrying download context retains the selected folder until fresh settings succeed and invalidates a removed folder',async t=>{
 let reads=0,settingsReads=0;
 const f=await fixture(t,{handler:()=>({versions:[version(101)]}),sourcesHandler:()=>({items:++reads===1?[{id:'personal',path:'D:/Personal Models'}]:[{id:'replacement',path:'E:/Models'}]}),settingsHandler:()=>{if(++settingsReads===2)throw new Error('Settings temporarily unavailable');return{showDownloadLocationNotice:true};}});
 await f.search('version:101');f.root.change('c-destination','personal');f.ui.unmount();f.ui.mount(f.root);
 await until(()=>f.root.html.includes('Settings temporarily unavailable')&&!f.root.html.includes('role="status"'));
 assert.equal(f.root.querySelector('#c-destination').value,'personal');assert.match(f.root.html,/<select id="c-destination" disabled/);assert.match(f.root.html,/data-c-action="retry-context"/);
 f.root.click('retry-context');await until(()=>settingsReads===3&&!f.root.html.includes('role="status"'));
 assert.equal(f.root.querySelector('#c-destination').value,'');assert.match(f.root.html,/E:\/Models/);assert.doesNotMatch(f.root.html,/D:\/Personal Models|Settings temporarily unavailable/);assert.equal(f.searches().length,1);
});

test('a late context retry cannot replace folders after leaving and returning to Search',async t=>{
 let reads=0;const pending=deferred();
 const f=await fixture(t,{sourcesHandler:()=>{reads++;if(reads===1)throw new Error('Folder list unavailable');if(reads===2)return pending.promise;return{items:[{id:'current',path:'E:/Current Models'}]};}});
 f.root.input('c-query','kept draft');f.root.click('retry-context');await until(()=>reads===2);
 const old=f.calls.filter(call=>call.path==='/api/model-sources')[1];f.ui.unmount();assert.equal(old.signal.aborted,true);
 const next=new Surface();next.innerHTML=f.ui.render();f.ui.mount(next);await until(()=>reads===3&&!next.html.includes('role="status"'));
 pending.resolve({items:[{id:'old',path:'D:/Old Models'}]});await tick();await tick();
 assert.equal(next.querySelector('#c-query').value,'kept draft');assert.doesNotMatch(next.html,/Folder list unavailable|data-c-action="retry-context"/);
 f.setHandler(()=>({versions:[version(101)]}));next.submit();await until(()=>next.html.includes('Back to results')&&!next.html.includes('role="status"'));
 assert.match(next.html,/E:\/Current Models/);assert.doesNotMatch(next.html,/D:\/Old Models/);
});

test('exact model lookup keeps all version choices through repeated version switches and Back',async t=>{
 const versions=[version(101,1),version(102,1),version(103,1)],f=await fixture(t,{handler:()=>({versions})});await f.search('model:1');
 assert.match(f.root.html,/Back to results/);
 for(const id of [102,103,101]){f.root.change('c-version',id);assert.deepEqual(f.root.querySelector('#c-version').options.map(option=>option.value),['101','102','103']);assert.match(f.root.html,new RegExp('file-'+id+'\\.safetensors'));}
 f.root.click('back');assert.doesNotMatch(f.root.html,/Back to results/);f.root.click('version',101);assert.deepEqual(f.root.querySelector('#c-version').options.map(option=>option.value),['101','102','103']);assert.equal(f.searches().length,1);
});

test('a late search response cannot overwrite results or reopen detail after unmount and remount',async t=>{
 const pending=deferred(),f=await fixture(t,{handler:()=>pending.promise});f.root.input('c-query','old query');f.root.submit();await until(()=>f.searches().length===1);const first=f.searches()[0];
 f.ui.unmount();assert.equal(first.signal.aborted,true);const next=new Surface();next.innerHTML=f.ui.render();f.ui.mount(next);await until(()=>f.calls.filter(call=>call.path==='/api/civitai/settings').length===2);await tick();
 f.setHandler(()=>({items:[model(2)]}));next.input('c-query','current query');next.submit();await until(()=>f.searches().length===2&&!next.html.includes('role="status"'));
 pending.resolve({versions:[version(999,9)]});await tick();await tick();assert.match(next.html,/Model 2/);assert.doesNotMatch(next.html,/Model 9|Version 999|Back to results/);assert.match(next.html,/current query/);
});

test('every owned copy has an independent action and unrelated local IDs are ignored',async t=>{
 const ownedIds=['model_copy_a','model_copy_b'],v=version(101,1,{files:[{id:1010,name:'owned.safetensors',hashes:{SHA256:'a'.repeat(64)},ownedIds,ownedCopies:[{id:ownedIds[0],path:'X:/Models/owned.safetensors'},{id:ownedIds[1],path:'Y:/Comfy/models/owned.safetensors'}]}]}),f=await fixture(t,{handler:()=>({versions:[v]})});await f.search('version:101');
 assert.equal((f.root.html.match(/data-c-action="owned"/g)||[]).length,2);assert.match(f.root.html,/2 copies/);
 f.root.click('owned',ownedIds[1]);f.root.click('owned',ownedIds[0]);f.root.click('owned','unrelated-model');assert.deepEqual(f.owned,[ownedIds[1],ownedIds[0]]);assert.equal(f.searches().length,1);
});

test('Back restores result scroll while each newly opened version starts its own detail at the top',async t=>{
 const f=await fixture(t,{handler:()=>({items:[model(1,[version(101,1),version(102,1)]),model(2)]})});await f.search();f.root.scroll('results').scrollTop=731;
 f.root.click('version',101);assert.equal(f.root.scroll('info').scrollTop,0);f.root.scroll('info').scrollTop=290;f.root.scroll('files').scrollTop=160;
 f.root.change('c-version',102);assert.equal(f.root.scroll('info').scrollTop,0);assert.equal(f.root.scroll('files').scrollTop,0);f.root.scroll('info').scrollTop=80;
 f.root.click('back');assert.equal(f.root.scroll('results').scrollTop,731);f.root.click('version',200);assert.equal(f.root.scroll('info').scrollTop,0);assert.equal(f.root.scroll('files').scrollTop,0);f.root.click('back');assert.equal(f.root.scroll('results').scrollTop,731);
});

test('Search distinguishes the model creator from each selected sample author and keeps exact image links',async t=>{
 const v=version(101,1,{creator:'model_artist',images:[{id:801,username:'image_artist',previewUrl:'/api/civitai/media/first',type:'image'},{id:802,previewUrl:'/api/civitai/media/second',type:'image'}]});
 const f=await fixture(t,{handler:()=>({versions:[v]})});await f.search('version:101');
 const media=()=>f.root.html.match(/<aside class="c-search-media">([\s\S]*?)<\/aside>/)?.[1]||'';
 const info=()=>f.root.html.match(/<section class="c-search-info"[^>]*>([\s\S]*?)<section class="c-search-files"/)?.[1]||'';
 assert.match(media(),/Sample image creator/);assert.match(media(),/data-creator-username="image_artist"/);assert.match(media(),/https:\/\/civitai\.com\/images\/801/);
 assert.doesNotMatch(media(),/model_artist/);assert.match(info(),/Model creator/);assert.match(info(),/data-creator-username="model_artist"/);
 const requests=f.calls.length;f.root.click('media',1);
 assert.match(media(),/https:\/\/civitai\.com\/images\/802/);assert.doesNotMatch(media(),/data-c-action="creator-feed"|model_artist|image_artist/);
 assert.match(info(),/data-creator-username="model_artist"/);assert.equal(f.calls.length,requests,'Changing samples must not perform an author lookup.');
});

test('Search exposes creator actions only when the model or selected sample actually supplies a username',async t=>{
 const v=version(101,1,{creator:'',images:[{id:803,username:'sample_only',previewUrl:'/api/civitai/media/third',type:'image'}]});
 const f=await fixture(t,{handler:()=>({versions:[v]})});await f.search('version:101');
 assert.equal((f.root.html.match(/data-c-action="creator-feed"/g)||[]).length,1);
 assert.match(f.root.html,/data-creator-username="sample_only"/);
 assert.doesNotMatch(f.root.html,/data-creator-username="creator"/);
 assert.match(f.root.html,/https:\/\/civitai\.com\/images\/803/);
});

test('Search opens the shared picker for the clicked username, preserves it through sample changes, and closes it on unmount',async t=>{
 const originalDocument=globalThis.document,dialogs=[];
 class Dialog{
  innerHTML='';listeners=new Map();isConnected=false;open=false;
  setAttribute(){} addEventListener(name,listener){this.listeners.set(name,listener);} querySelector(){return null;}
  showModal(){this.open=true;} close(){this.open=false;} remove(){this.isConnected=false;}
 }
 globalThis.document={documentElement:{},activeElement:null,body:{classList:{add(){},remove(){}},append(dialog){dialogs.push(dialog);dialog.isConnected=true;}},createElement:tag=>{assert.equal(tag,'dialog');return new Dialog();}};
 t.after(()=>{globalThis.document=originalDocument;});
 const pending=deferred(),v=version(101,1,{creator:'model_artist',images:[{id:801,username:'sample_artist',previewUrl:'/api/civitai/media/first',type:'image'},{id:802,previewUrl:'/api/civitai/media/second',type:'image'}]});
 const f=await fixture(t,{handler:()=>({versions:[v]}),extraHandler:call=>{assert.equal(call.path,'/api/civitai/curate/feeds');return pending.promise;}});await f.search('version:101');
 const trigger={disabled:false,isConnected:true,dataset:{cAction:'creator-feed',creatorUsername:'sample_artist'},focus(){}};
 f.root.onclick({target:{closest:()=>trigger}});
 await until(()=>f.calls.some(call=>call.path==='/api/civitai/curate/feeds'));
 assert.equal(dialogs.length,1);assert.equal(dialogs[0].open,true);assert.match(dialogs[0].innerHTML,/@sample_artist/);assert.doesNotMatch(dialogs[0].innerHTML,/@model_artist/);
 f.root.click('media',1);assert.equal(dialogs[0].open,true);assert.equal(dialogs.length,1);
 f.ui.unmount();assert.equal(dialogs[0].open,false);assert.equal(dialogs[0].isConnected,false);
 assert.equal(f.calls.find(call=>call.path==='/api/civitai/curate/feeds').signal.aborted,true);
 pending.resolve({items:[]});await tick();assert.equal(dialogs[0].open,false);
});


test('Search does not browse or render remote media until content ratings are configured', async t=>{
 const originals={fetch:globalThis.fetch,locale:getLocale()},calls=[];let opened=0;
 globalThis.fetch=async(url)=>{calls.push(String(url));if(url==='/api/model-sources')return Response.json({items:[]});if(url==='/api/civitai/settings')return Response.json({});throw new Error('Unexpected remote request '+url);};
 setLocale('en');const ui=createCivitai({openContentRatings:()=>opened++}),root=new Surface();root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();globalThis.fetch=originals.fetch;setLocale(originals.locale);});await tick();await tick();
 assert.match(root.html,/Choose content ratings to browse Civitai/);assert.doesNotMatch(root.html,/<img|c-search-form/);
 root.click('content-ratings');assert.equal(opened,1);root.submit();await tick();assert.equal(calls.length,2);
});

test('Search ratings changes invalidate old detail and cursors while preserving submitted and unsubmitted query text', async t=>{
 let calls=0;const pending=deferred();
 const f=await fixture(t,{handler:()=>++calls===1?{items:[model(1)],nextCursor:'old-cursor'}:pending.promise});
 await f.search('submitted subject');f.root.input('c-query','unsent subject');f.root.click('version',100);assert.match(f.root.html,/Model 1/);
 const update=f.ui.setContentRatings({configured:true,levels:['PG','PG13'],mask:3,revision:2});
 assert.doesNotMatch(f.root.html,/Model 1|Back to results|old-cursor|data-c-action="more"/);
 assert.equal(f.root.querySelector('#c-query').value,'unsent subject');
 await until(()=>f.searches().length===2);assert.equal(f.searches()[1].query.q,'submitted subject');
 pending.resolve({items:[model(2)]});await update;assert.match(f.root.html,/Model 2/);
 assert.equal(f.root.querySelector('#c-query').value,'unsent subject');
 const count=f.searches().length;await f.ui.setContentRatings({configured:true,levels:['PG','PG13'],mask:3,revision:2});assert.equal(f.searches().length,count);
 await f.ui.setContentRatings({configured:false,mask:0,revision:3});assert.match(f.root.html,/Choose content ratings/);assert.doesNotMatch(f.root.html,/Model 2|<img/);
});

test('Search rejects pre-change responses and refreshes the most recently submitted query', async t=>{
 const pending=deferred(),f=await fixture(t,{handler:()=>pending.promise});
 f.root.input('c-query','newly submitted');f.root.submit();await until(()=>f.searches().length===1);const old=f.searches()[0];
 f.root.input('c-query','private unsent draft');
 f.setHandler(()=>({items:[model(2)]}));await f.ui.setContentRatings({configured:true,mask:3,revision:2});
 assert.equal(old.signal.aborted,true);assert.equal(f.searches()[1].query.q,'newly submitted');
 pending.resolve({versions:[version(999,9)]});await tick();await tick();
 assert.match(f.root.html,/Model 2/);assert.doesNotMatch(f.root.html,/Model 9|Back to results/);
 assert.equal(f.root.querySelector('#c-query').value,'private unsent draft');assert.ok(f.searches().every(call=>call.query.q!=='private unsent draft'));
});

test('Search version refresh always applies the Civitai content scope', async t=>{
 const f=await fixture(t,{handler:()=>({versions:[version(101,1)]}),extraHandler:call=>{
  assert.equal(call.path,'/api/civitai/versions/101');assert.equal(call.query.scope,'civitai');assert.equal(call.query.cached,'1');return version(101,1);
 }});
 await f.search('version:101');f.root.click('presence');await until(()=>f.calls.some(call=>call.path==='/api/civitai/versions/101'));
});


test('Search explains filtered and unrated covers using server status without inventing ratings', async t=>{
 const f=await fixture(t,{handler:()=>({items:[model(1,[version(101,1,{previewStatus:'filtered'})]),model(2,[version(201,2,{previewStatus:'unrated'})])]})});
 await f.search('rating fixtures');assert.match(f.root.html,/Hidden by content ratings/);assert.match(f.root.html,/Content rating unavailable/);
 f.root.click('version',101);assert.match(f.root.html,/Hidden by content ratings/);assertOnlyTrustedDetailIcons(f.root.html);
 f.root.click('back');f.root.click('version',201);assert.match(f.root.html,/Content rating unavailable/);
});


test('an early content-rating response rehydrates aborted model folders and download settings before searching', async t=>{
 const originalFetch=globalThis.fetch,locale=getLocale(),calls=[],oldSources=deferred(),oldSettings=deferred(),newSources=deferred(),newSettings=deferred();let sourceReads=0,settingsReads=0;
 globalThis.fetch=async(url,options={})=>{
  const path=String(url).split('?')[0],call={path,signal:options.signal};calls.push(call);
  if(path==='/api/model-sources')return Response.json(await (++sourceReads===1?oldSources.promise:newSources.promise));
  if(path==='/api/civitai/settings')return Response.json(await (++settingsReads===1?oldSettings.promise:newSettings.promise));
  if(path==='/api/civitai/search')return Response.json({versions:[version(101,1)]});
  assert.fail('Unexpected request '+path);
 };
 setLocale('en');const ui=createCivitai(),root=new Surface();ui.openSearch('version:101');root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();globalThis.fetch=originalFetch;setLocale(locale);});
 assert.equal(calls.length,2);assert.match(root.html,/Choose content ratings/);
 const update=ui.setContentRatings({configured:true,levels:['PG'],mask:1,revision:1});
 await until(()=>sourceReads===2&&settingsReads===2);
 assert.equal(calls[0].signal.aborted,true);assert.equal(calls[1].signal.aborted,true);
 root.submit();await tick();assert.equal(calls.filter(call=>call.path==='/api/civitai/search').length,0,'Search waits for the replacement local context.');
 newSources.resolve({items:[{id:'fresh-folder',path:'Y:/Fresh models'}]});await tick();assert.equal(calls.filter(call=>call.path==='/api/civitai/search').length,0);
 newSettings.resolve({downloadDefaultPath:'Y:/Fresh downloads',showDownloadLocationNotice:true});await update;
 assert.equal(calls.filter(call=>call.path==='/api/civitai/search').length,1);
 assert.ok(root.querySelector('#c-destination').options.some(option=>option.value==='fresh-folder'));assert.match(root.html,/Y:\/Fresh models/);
 oldSources.resolve({items:[{id:'stale-folder',path:'X:/Stale models'}]});oldSettings.resolve({downloadDefaultPath:'X:/Stale downloads'});await tick();await tick();
 assert.ok(root.querySelector('#c-destination').options.some(option=>option.value==='fresh-folder'));assert.doesNotMatch(root.html,/stale-folder|Stale models/);
});
