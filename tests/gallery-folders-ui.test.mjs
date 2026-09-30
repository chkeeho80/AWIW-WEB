import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createGallery} from '../src/gallery.js';
import {setLocale} from '../src/i18n.js';

async function until(predicate){for(let n=0;n<100&&!predicate();n++)await tick();assert.ok(predicate(),'The folder action did not finish.');}
class Surface{
 html='';listeners=new Map();dialogs=[];
 set innerHTML(value){this.html=value;this.dialogs=[...value.matchAll(/data-g-dialog="([^"]+)"/g)].map(([,gDialog])=>({dataset:{gDialog},open:false,showModal(){this.open=true;},close(){this.open=false;},addEventListener(){}}));}
 get innerHTML(){return this.html;}
 querySelector(){return null;}
 querySelectorAll(selector){return selector==='[data-g-dialog]'?this.dialogs:selector==='dialog[open]'?this.dialogs.filter(d=>d.open):[];}
 contains(){return false;}
 addEventListener(name,fn,options){const handlers=this.listeners.get(name)||new Set();handlers.add(fn);this.listeners.set(name,handlers);options?.signal?.addEventListener('abort',()=>handlers.delete(fn),{once:true});}
 emit(name,target){return Promise.all([...this.listeners.get(name)||[]].map(fn=>fn({target,preventDefault(){}})));}
 click(action,value=''){const button={dataset:{gAction:action,value},closest:()=>null};return this.emit('click',{closest:selector=>selector==='[data-g-action]'?button:null});}
 select(path,checked=true){return this.emit('change',{dataset:{gSourceSelect:path},checked,hasAttribute:()=>false});}
 watch(id,checked){return this.emit('change',{dataset:{gWatch:id},checked,hasAttribute:()=>false});}
 input(value){return this.emit('input',{dataset:{},value,hasAttribute:name=>name==='data-g-path',closest:()=>null});}
 enterPath(){for(const fn of this.listeners.get('keydown')||[])fn({key:'Enter',target:{hasAttribute:name=>name==='data-g-path'},preventDefault(){}});}
 submit(){return this.emit('submit',{hasAttribute:name=>name==='data-g-source-form'});}
}
async function setup(t,{initialSources,onSourceAction}={}){
 const keys=['fetch','document','window','setTimeout','clearTimeout'],originals=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null,documentElement:{lang:'en'}}});
 Object.defineProperty(globalThis,'window',{configurable:true,value:{dispatchEvent(){}}});
 const calls=[],sources=initialSources||[{id:'existing',name:'Existing images',path:'C:/Existing',count:0,status:'idle'}],timers=new Map();let nextTimer=0,batch=async body=>({items:body.paths.map(path=>({path,status:'registered',scanStarted:true})),registered:body.paths.length,failed:0});
 globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost'),method=options.method||'GET',body=options.body?JSON.parse(options.body):null;calls.push({path:parsed.pathname,query:parsed.searchParams,method,body});
  if(method!=='GET')assert.equal(options.headers['X-AWIW-Request'],'1');
  if(parsed.pathname==='/api/gallery/sources/batch')return Response.json(await batch(body));
  if(parsed.pathname==='/api/gallery/sources')return Response.json({items:sources});
  const sourceAction=parsed.pathname.match(/^\/api\/gallery\/sources\/([^/]+)(?:\/(scan|pause|resume|watch))?$/);
  if(sourceAction){
   const id=decodeURIComponent(sourceAction[1]),action=sourceAction[2]||'remove',source=sources.find(item=>item.id===id);assert.ok(source,'The action must address an existing source');
   assert.equal(method,action==='remove'?'DELETE':'POST');assert.deepEqual(body,action==='watch'?{enabled:body.enabled}:{});
   const result=await onSourceAction?.({id,action,source,body});if(result instanceof Response&&!result.ok)return result;
   if(action==='remove')sources.splice(sources.indexOf(source),1);
   else if(action==='watch'){assert.equal(typeof body.enabled,'boolean');source.watchEnabled=body.enabled;source.watching=body.enabled;}
   else source.progress={...source.progress,status:action==='pause'?'paused':'running',phase:'preparing'};
   return result||Response.json(action==='remove'?{removed:true,id}:source);
  }
  if(parsed.pathname==='/api/gallery/collections')return Response.json({items:[]});
  if(parsed.pathname==='/api/gallery/images')return Response.json({items:[],total:0,folders:[],favorites:0});
  if(parsed.pathname==='/api/directories'){
   const path=parsed.searchParams.get('path')||'';
   return Response.json(path?{path,parent:path.includes('/Pictures')?path.split('/Pictures')[0]+'/':'',items:[{name:'Pictures',path:path.replace(/\/$/,'')+'/Pictures'}]}:{roots:[{name:'C:',path:'C:/'},{name:'D:',path:'D:/'}]});
  }
  assert.fail('Unexpected request '+method+' '+url);
 };
 setLocale('en');const ui=createGallery(),root=new Surface();root.innerHTML=ui.render();ui.mount(root);await tick();root.click('manage');
 t.after(()=>{ui.unmount();setLocale('en');for(const [key,descriptor]of originals)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];});
 return{root,ui,calls,sources,timers,setBatch:value=>batch=value,html:()=>ui.render(),posts:()=>calls.filter(call=>call.method==='POST'),async timer(ms){const entry=[...timers].find(([,item])=>item.ms===ms);assert.ok(entry,'Expected a scheduled '+ms+'ms folder refresh');timers.delete(entry[0]);await entry[1].fn();await tick();}};
}

function sourceRow(html,id){const start=html.indexOf('data-g-source-card="'+id+'"');assert.notEqual(start,-1,'Expected the source row '+id);const next=html.indexOf('data-g-source-card="',start+1);return html.slice(start,next<0?html.indexOf('</dialog>',start):next);}

test('Gallery folder selection survives directory, drive and browser navigation until one batch registration',async t=>{
 const f=await setup(t);f.root.click('browse');await until(()=>f.html().includes('Select D:/'));
 f.root.click('directory','C:/');await until(()=>f.html().includes('Open Pictures'));await f.root.select('C:/Pictures');
 f.root.click('directory','D:/');await until(()=>f.html().includes('Select D:/Pictures'));await f.root.select('D:/Pictures');
 assert.match(f.html(),/Selected folders \(2\)/);assert.equal(f.posts().length,0,'Selecting never registers or scans early');
 f.root.click('hide-browser');assert.doesNotMatch(f.html(),/class="gallery-directory"/);f.root.click('browse');await until(()=>f.html().includes('Select D:/Pictures'));
 assert.match(f.html(),/data-g-source-select="D:\/Pictures"[^>]*checked/);
 f.root.click('close-manage');f.root.click('manage');assert.match(f.html(),/Selected folders \(2\)/);
 f.root.click('browse');await until(()=>f.html().includes('Select D:/Pictures'));f.root.click('directory','C:/');await until(()=>f.html().includes('Select C:/Pictures'));
 assert.match(f.html(),/data-g-source-select="C:\/Pictures"[^>]*checked/);
 await f.root.submit();assert.deepEqual(f.posts().map(({path,body})=>({path,body})),[{path:'/api/gallery/sources/batch',body:{paths:['C:/Pictures','D:/Pictures']}}]);
 assert.match(f.html(),/Selected folders \(0\)/);assert.match(f.html(),/2 registered · 0 need attention/);assert.match(f.html(),/Existing images/);
});

test('Gallery retains distinct POSIX paths whose names include literal backslashes',async t=>{
 const f=await setup(t);await f.root.select('/images/folder\\name');await f.root.select('/images/folder/name');await f.root.submit();
 assert.deepEqual(f.posts()[0].body,{paths:['/images/folder\\name','/images/folder/name']});
});

test('Gallery partial registration retains only failed paths and retries without repeating successful scans',async t=>{
 const f=await setup(t);await f.root.select('/images/one');await f.root.select('/images/missing');
 f.setBatch(async body=>({items:body.paths.map(path=>path.endsWith('missing')?{path,status:'error',error:'Folder is unavailable'}:{path,status:'registered',scanStarted:true}),registered:1,failed:1}));
 await f.root.submit();assert.match(f.html(),/Selected folders \(1\)/);assert.match(f.html(),/1 registered · 1 need attention/);assert.match(f.html(),/Folder is unavailable/);
 assert.match(f.html(),/data-g-action="unselect-source" data-value="\/images\/missing"/);assert.doesNotMatch(f.html(),/data-g-action="unselect-source" data-value="\/images\/one"/);
 f.root.click('unselect-source','/images/missing');await f.root.input('/images/corrected');f.root.click('add-source-selection');
 f.setBatch(async body=>({items:body.paths.map(path=>({path,status:'registered',scanStarted:true})),registered:1,failed:0}));await f.root.submit();
 assert.deepEqual(f.posts().at(-1).body,{paths:['/images/corrected']});assert.match(f.html(),/Selected folders \(0\)/);
});

test('Gallery blocks duplicate submissions and basket mutations while registering',async t=>{
 const f=await setup(t);await f.root.select('/first');let release;f.setBatch(()=>new Promise(resolve=>release=resolve));const registering=f.root.submit();await until(()=>Boolean(release));
 assert.match(f.html(),/aria-busy="true"/);assert.match(f.html(),/data-g-source-submit disabled/);assert.match(f.html(),/data-g-action="unselect-source" data-value="\/first" disabled/);
 await f.root.submit();await f.root.select('/second');await f.root.input('/third');f.root.click('clear-source-selection');f.root.click('unselect-source','/first');f.root.click('add-source-selection');
 assert.equal(f.posts().length,1);assert.match(f.html(),/Selected folders \(1\)/);assert.doesNotMatch(f.html(),/\/second|\/third/);
 release({items:[{path:'/first',status:'registered',scanStarted:true}],registered:1,failed:0});await registering;assert.match(f.html(),/aria-busy="false"/);
});

test('Gallery adds typed paths explicitly, deduplicates Windows paths and retains paths after a request error',async t=>{
 const f=await setup(t);await f.root.select('D:\\Photos\\');await f.root.input('d:/photos');f.root.click('add-source-selection');await f.root.submit();assert.deepEqual(f.posts()[0].body,{paths:['d:/photos']});
 await f.root.input('/typed single path');f.root.enterPath();assert.equal(f.posts().length,1,'Enter adds the path for review without registering it');f.setBatch(async()=>{throw new Error('Connection interrupted');});await f.root.submit();
 assert.match(f.html(),/Connection interrupted/);assert.match(f.html(),/Selected folders \(1\)/);assert.match(f.html(),/data-g-action="unselect-source" data-value="\/typed single path"/);
 f.setBatch(async body=>({items:body.paths.map(path=>({path,status:'registered',scanStarted:true})),registered:1,failed:0}));await f.root.submit();assert.deepEqual(f.posts().at(-1).body,{paths:['/typed single path']});
});

test('Gallery distinguishes registered folders with scan start failures from failed registrations',async t=>{
 const f=await setup(t);await f.root.select('/registered');f.setBatch(async()=>({items:[{path:'/registered',status:'registered',scanStarted:false,error:'Scan worker unavailable'}],registered:1,failed:0}));await f.root.submit();
 assert.match(f.html(),/Selected folders \(0\)/);assert.match(f.html(),/1 registered · 1 need attention/);assert.match(f.html(),/data-source-result="warning"/);assert.match(f.html(),/scan could not start/);assert.match(f.html(),/Scan worker unavailable/);assert.doesNotMatch(f.html(),/Registered · scan started/);
 setLocale('ko');assert.match(f.html(),/등록됨 · 스캔을 시작하지 못했습니다/);assert.doesNotMatch(f.html(),/gallery\./);
});

test('Gallery limits registration to 100 folders and escapes folder labels and server messages',async t=>{
 const f=await setup(t);for(let n=0;n<100;n++)await f.root.select('/folder/'+n);await f.root.select('/overflow');assert.match(f.html(),/Selected folders \(100\)/);assert.match(f.html(),/Select up to 100 folders/);
 await f.root.input('/overflow');f.root.click('add-source-selection');assert.match(f.html(),/Selected folders \(100\)/);assert.equal(f.posts().length,0);f.root.click('clear-source-selection');await f.root.input('/<script>');f.root.click('add-source-selection');
 f.setBatch(async body=>({items:[{path:body.paths[0],status:'error',error:'<img onerror="bad">'}],registered:0,failed:1}));await f.root.submit();
 assert.match(f.html(),/&lt;script&gt;/);assert.match(f.html(),/&lt;img onerror=&quot;bad&quot;&gt;/);assert.doesNotMatch(f.html(),/<script>|<img onerror=/);
});

test('a typed browse parent is not silently included when only a child folder is selected',async t=>{
 const f=await setup(t);await f.root.input('C:/Parent');await f.root.submit();assert.equal(f.posts().length,0,'Typing a location never grants registration');
 assert.match(f.html(),/Selected folders \(0\)/);assert.match(f.html(),/Register &amp; scan \(0\)/);
 f.root.click('browse');await until(()=>f.html().includes('Select C:/Parent/Pictures'));await f.root.select('C:/Parent/Pictures');
 assert.match(f.html(),/Selected folders \(1\)/);assert.match(f.html(),/Register &amp; scan \(1\)/);await f.root.submit();
 assert.deepEqual(f.posts()[0].body,{paths:['C:/Parent/Pictures']});assert.match(f.html(),/data-g-path value="C:\/Parent"/,'The unselected browse location stays only an input draft');
});

test('Gallery uses the shared folder manager layout with path-sorted, individually identified compact rows',async t=>{
 const f=await setup(t,{initialSources:[
  {id:'z-photos',name:'Photos',path:'Z:/Photos',count:12,status:'idle'},
  {id:'a-photos',name:'Photos',path:'A:/Photos',count:4,status:'idle'},
  {id:'a-backup',name:'Backup',path:'A:/Backup',count:7,status:'idle'},
 ]});
 const html=f.html(),manager=html.slice(html.indexOf('data-g-dialog="manage"'));
 assert.match(html,/<dialog[^>]*class="[^"]*folder-manager/);assert.match(manager,/class="[^"]*folder-manager-layout/);
 assert.ok(manager.indexOf('class="folder-manager-registry"')<manager.indexOf('class="folder-manager-add"'),'Registered sources precede the separate add-folders pane');
 assert.ok(manager.indexOf('data-g-source-card="a-backup"')<manager.indexOf('data-g-source-card="a-photos"'));
 assert.ok(manager.indexOf('data-g-source-card="a-photos"')<manager.indexOf('data-g-source-card="z-photos"'));
 for(const source of f.sources){const row=sourceRow(manager,source.id);assert.ok(row.includes(source.path));assert.match(row,/data-g-action="toggle-source-details"[^>]*aria-expanded="false"/);assert.match(row,new RegExp('<[^>]+data-g-source-details="'+source.id+'"[^>]*hidden'));}
});

test('Gallery folder expansion and the registration draft survive polling, registration and directory browsing',async t=>{
 const f=await setup(t,{initialSources:[{id:'existing',name:'Existing images',path:'C:/Existing',count:4,status:'idle',watchEnabled:true,watching:true}]});
 f.root.click('toggle-source-details','existing');assert.match(sourceRow(f.html(),'existing'),/aria-expanded="true"/);
 await f.root.input('D:/New photos');f.root.click('add-source-selection');await f.root.input('D:/Draft only');
 f.sources[0].count=8;await f.timer(3000);
 assert.match(sourceRow(f.html(),'existing'),/aria-expanded="true"/);assert.match(f.html(),/data-g-path value="D:\/Draft only"/);assert.match(f.html(),/Selected folders \(1\)/);
 f.root.click('browse');await until(()=>f.html().includes('data-g-dialog="directory"'));
 assert.match(f.html(),/data-g-dialog="manage"/,'The manager remains behind its directory browser');
 f.root.click('hide-browser');assert.doesNotMatch(f.html(),/data-g-dialog="directory"/);assert.match(sourceRow(f.html(),'existing'),/aria-expanded="true"/);
 await f.root.submit();assert.match(sourceRow(f.html(),'existing'),/aria-expanded="true"/);assert.match(f.html(),/data-g-path value="D:\/Draft only"/);assert.deepEqual(f.posts()[0].body,{paths:['D:/New photos']},'A draft typed during polling is not silently registered');
 f.root.click('close-manage');assert.doesNotMatch(f.html(),/data-g-dialog="manage"/);f.root.click('manage');assert.match(sourceRow(f.html(),'existing'),/aria-expanded="true"/);
 f.root.click('toggle-source-details','existing');assert.match(sourceRow(f.html(),'existing'),/aria-expanded="false"/);
});

test('Gallery unregister asks inline, cancels without deletion, then unregisters only the explicitly confirmed source',async t=>{
 const f=await setup(t,{initialSources:[
  {id:'first',name:'Photos',path:'C:/Photos',count:4,status:'idle'},
  {id:'second',name:'Photos',path:'D:/Photos',count:8,status:'idle'},
 ]});
 f.root.click('remove','first');assert.equal(f.calls.filter(call=>call.method==='DELETE').length,0);
 assert.match(sourceRow(f.html(),'first'),/data-g-action="confirm-remove" data-value="first"/);
 assert.doesNotMatch(sourceRow(f.html(),'second'),/data-g-action="confirm-remove"/);
 f.root.click('cancel-remove','first');assert.doesNotMatch(f.html(),/data-g-action="confirm-remove"/);
 f.root.click('confirm-remove','first');await tick();assert.equal(f.calls.filter(call=>call.method==='DELETE').length,0,'An old confirmation action cannot unregister after cancellation');
 f.root.click('remove','second');f.root.click('confirm-remove','first');await tick();assert.equal(f.calls.filter(call=>call.method==='DELETE').length,0,'Confirmation must belong to the displayed source');
 f.root.click('confirm-remove','second');await until(()=>!f.html().includes('data-g-source-card="second"'));
 assert.deepEqual(f.calls.filter(call=>call.method==='DELETE').map(({path,body})=>({path,body})),[{path:'/api/gallery/sources/second',body:{}}]);
 assert.match(f.html(),/data-g-source-card="first"/);assert.match(f.html(),/data-g-dialog="manage"/);
});

test('Gallery folder pause, resume and watch controls address only their selected source',async t=>{
 const f=await setup(t,{initialSources:[
  {id:'scanning',name:'Scanning images',path:'C:/Scan',count:12,status:'scanning',progress:{status:'running',phase:'preparing',discovered:24,indexed:12,total:24}},
  {id:'other',name:'Other images',path:'D:/Other',count:2,status:'idle',watchEnabled:true,watching:true},
 ]});
 f.root.click('toggle-source-details','scanning');f.root.click('pause-scan','scanning');await until(()=>sourceRow(f.html(),'scanning').includes('data-g-action="resume-scan"'));
 f.root.click('resume-scan','scanning');await until(()=>sourceRow(f.html(),'scanning').includes('data-g-action="pause-scan"'));
 await f.root.watch('other',false);assert.equal(f.sources[1].watchEnabled,false);assert.equal(f.sources[0].watchEnabled,undefined);
 assert.deepEqual(f.posts().map(({path,body})=>({path,body})),[
  {path:'/api/gallery/sources/scanning/pause',body:{}},
  {path:'/api/gallery/sources/scanning/resume',body:{}},
  {path:'/api/gallery/sources/other/watch',body:{enabled:false}},
 ]);
 assert.match(sourceRow(f.html(),'scanning'),/aria-expanded="true"/);
});

test('Gallery prevents repeated and competing folder actions while unregistering without blocking another folder',async t=>{
 let release;const f=await setup(t,{initialSources:[
  {id:'pending',name:'Pending removal',path:'C:/Pending',count:4,status:'idle'},
  {id:'other',name:'Other folder',path:'D:/Other',count:8,status:'idle'},
 ],onSourceAction:({id,action})=>id==='pending'&&action==='remove'?new Promise(resolve=>release=resolve):undefined});
 f.root.click('remove','pending');f.root.click('confirm-remove','pending');await until(()=>Boolean(release));
 f.root.click('confirm-remove','pending');f.root.click('scan','pending');await f.root.watch('pending',true);f.root.click('cancel-remove','pending');
 await tick();assert.equal(f.calls.filter(call=>call.method!=='GET').length,1,'One pending source action excludes repeated removal, scan and watch changes');
 assert.match(sourceRow(f.html(),'pending'),/data-g-action="confirm-remove"[^>]*disabled/);
 f.root.click('scan','other');await until(()=>f.calls.some(call=>call.path==='/api/gallery/sources/other/scan'));
 release();await until(()=>!f.html().includes('data-g-source-card="pending"'));assert.match(f.html(),/data-g-source-card="other"/);
});

test('Gallery shows a folder action error above both manager panes and keeps it available for retry',async t=>{
 let fail=true;const f=await setup(t,{initialSources:[{id:'existing',name:'Existing images',path:'C:/Existing',count:4,status:'idle',watchEnabled:true}],onSourceAction:()=>fail?Response.json({error:{message:'Folder <unavailable>'}},{status:409}):undefined});
 await f.root.input('D:/Typed draft');f.root.click('remove','existing');f.root.click('confirm-remove','existing');await until(()=>f.html().includes('Folder &lt;unavailable&gt;'));
 let html=f.html(),manager=html.slice(html.indexOf('data-g-dialog="manage"'));
 assert.ok(manager.indexOf('data-g-source-errors')<manager.indexOf('folder-manager-layout'));
 assert.ok(manager.indexOf('Folder &lt;unavailable&gt;')<manager.indexOf('folder-manager-layout'),'Failure must be visible above the registry and add panes');
 assert.match(manager,/data-g-path value="D:\/Typed draft"/);assert.match(manager,/data-g-action="confirm-remove" data-value="existing"/);
 await f.timer(3000);assert.match(f.html(),/Folder &lt;unavailable&gt;/,'An unrelated successful background poll must not erase an action failure');
 fail=false;f.root.click('confirm-remove','existing');await until(()=>!f.html().includes('data-g-source-card="existing"'));
 assert.doesNotMatch(f.html(),/Folder &lt;unavailable&gt;/);assert.match(f.html(),/data-g-dialog="manage"/);
});

test('Gallery manager actions and removal confirmation render in Korean without untranslated keys',async t=>{
 const f=await setup(t);setLocale('ko');f.root.click('toggle-source-details','existing');f.root.click('remove','existing');
 const html=f.html();assert.match(html,/data-g-dialog="manage"/);assert.match(html,/[가-힣]/);assert.doesNotMatch(html,/gallery\.[A-Za-z]/);
 assert.match(html,/data-g-action="confirm-remove"/);assert.match(html,/data-g-action="cancel-remove"/);
});
