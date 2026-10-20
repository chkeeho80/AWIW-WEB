import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {createCivitaiUpdates} from '../src/civitai-updates.js';
import {isNewUpdate,updateTopics,UPDATE_NEW_WINDOW} from '../src/civitai-update-labels.js';

const deferred=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
const settle=async()=>{for(let n=0;n<8;n++)await new Promise(resolve=>setImmediate(resolve));};
class Part {
  markup='';writes=0;scroll={scrollTop:0};hidden=false;
  set innerHTML(value){this.markup=value;this.writes++;this.scroll={scrollTop:0};}
  get innerHTML(){return this.markup;}
  querySelector(selector){return selector.startsWith('[data-cu-scroll=')?this.scroll:null;}
}
class Surface {
  isConnected=true;listeners=new Map();parts=new Map();layout={className:''};
  constructor(){for(const name of ['heading','status','filters','list','reader'])this.parts.set(name,new Part());}
  get html(){return [...this.parts.values()].map(p=>p.innerHTML).join('');}
  querySelector(selector){if(selector==='.cu-layout')return this.layout;return this.parts.get(selector.match(/data-cu-part="([^"]+)"/)?.[1])||null;}
  addEventListener(type,fn,{signal}={}){const set=this.listeners.get(type)||new Set();set.add(fn);this.listeners.set(type,set);signal?.addEventListener('abort',()=>set.delete(fn),{once:true});}
  emit(type,target,extra={}){for(const fn of this.listeners.get(type)||[])fn({target,preventDefault(){},...extra});}
  click(action,value=''){this.emit('click',{closest:()=>({dataset:{cuAction:action,value}})});}
  input(value){this.emit('input',{value,matches:s=>s==='.cu-filters input'});}
}
const timestamp='2026-09-01T10:00:00.000Z';
const item=(id,source='announcement')=>({id,source,title:'Article '+id,author:'JustMaier',publishedAt:timestamp,updatedAt:timestamp,type:'article',tags:['news'],bodyCached:true,bodyUpdatedAt:timestamp,bodyFetchedAt:timestamp,bodyStale:false,pagePath:'/articles/'+id});
const catalogData=(items=[item(1),item(2,'justmaier')],source={})=>({items,sources:[{id:'articles',status:'ready',stale:false,count:items.length,archived:items.length,...source}],counts:{announcement:1,justmaier:1,changelog:0},facets:{types:['article'],tags:['news']},observedAt:timestamp});
function manualScheduler() {
  let sequence=0;const tasks=new Map();
  const options={now:()=>Date.parse('2026-10-01T00:00:00Z'),scheduleTask:(fn,ms)=>{const id=++sequence;tasks.set(id,{fn,ms});return id;},cancelTask:id=>tasks.delete(id)};
  return {options,tasks,fire(ms){const entry=[...tasks].find(([,task])=>task.ms===ms);assert.ok(entry,'A task scheduled after '+ms+' ms');tasks.delete(entry[0]);entry[1].fn();}};
}
async function fixture(t,{handler,uiOptions={}}={}) {
  const previous={fetch:globalThis.fetch,document:globalThis.document},calls=[],classes=new Set(),items=[item(1),item(2,'justmaier')];let failDetail=false;
  globalThis.document={body:{classList:{add:name=>classes.add(name),remove:name=>classes.delete(name)}}};
  const catalog=url=>({items:items.filter(i=>(!url.searchParams.get('source')||url.searchParams.get('source')==='all'||i.source===url.searchParams.get('source'))&&(!url.searchParams.get('q')||i.title.includes(url.searchParams.get('q')))),sources:[{id:'articles',status:'ready',stale:false,count:2,archived:2}],counts:{announcement:1,justmaier:1,changelog:0},facets:{types:['article'],tags:['news']},observedAt:timestamp});
  globalThis.fetch=async(raw,options={})=>{const url=new URL(raw,'http://fixture'),route=url.pathname.replace('/api/civitai/updates','');calls.push({route,query:url.searchParams,options});
    const override=await handler?.(route,url,options);if(override)return override;
    if(!route||route==='/refresh')return Response.json(catalog(url));
    if(failDetail)return Response.json({error:{message:'Injected offline error'}},{status:503});
    const selected=items.find(i=>'/'+i.source+'/'+i.id===route.replace('/refresh',''));assert.ok(selected,'Known article route '+route);
    return Response.json({item:{...selected,body:'Saved body '+selected.id,bodyHtml:'<p>Saved body '+selected.id+'</p>'},cached:true,warning:''});
  };
  const root=new Surface(),ui=createCivitaiUpdates(uiOptions);ui.mount(root);await settle();
  t.after(()=>{ui.unmount();Object.assign(globalThis,previous);});
  return{root,ui,calls,classes,items,setFailDetail:value=>failDetail=value};
}

test('timeline uses the whole workspace until selection, then supports focus reading and back',async t=>{
  const f=await fixture(t);assert.equal(f.root.parts.get('reader').hidden,true);assert.match(f.root.html,/cu-date-heading/);assert.doesNotMatch(f.root.parts.get('filters').innerHTML,/name="type"/);assert.ok(f.classes.has('civitai-updates-page'));
  f.root.click('select','announcement:1');await settle();assert.equal(f.root.parts.get('reader').hidden,false);assert.match(f.root.html,/Saved body 1/);
  f.root.click('focus');assert.match(f.root.layout.className,/reading-focus/);f.root.click('close-detail');assert.equal(f.root.parts.get('reader').hidden,true);assert.doesNotMatch(f.root.layout.className,/reading-focus/);
  f.ui.unmount();assert.equal(f.classes.has('civitai-updates-page'),false);
});

test('CivitaiOfficial source filters, reads and refreshes its saved articles without changing JustMaier',async t=>{
  const f=await fixture(t);f.items.push({...item(31,'civitaiofficial'),author:'CivitaiOfficial'});
  assert.match(f.root.parts.get('filters').innerHTML,/data-value="civitaiofficial"/);
  f.root.click('source','civitaiofficial');await settle();assert.match(f.root.parts.get('list').innerHTML,/CivitaiOfficial/);assert.doesNotMatch(f.root.parts.get('list').innerHTML,/Article 1/);
  f.root.click('select','civitaiofficial:31');await settle();assert.match(f.root.parts.get('reader').innerHTML,/Saved body 31/);assert.equal(f.calls.at(-1).route,'/civitaiofficial/31');
  f.root.click('refresh-detail');await settle();assert.ok(f.calls.some(call=>call.route==='/civitaiofficial/31/refresh'&&call.options.method==='POST'));
  f.root.click('source','justmaier');await settle();assert.match(f.root.parts.get('list').innerHTML,/Article 2/);assert.doesNotMatch(f.root.parts.get('list').innerHTML,/Article 31/);
});

test('reselecting a saved unchanged article displays its body immediately without a network request',async t=>{
  const f=await fixture(t);f.root.click('select','announcement:1');await settle();f.root.click('close-detail');const before=f.calls.length;
  f.root.click('select','announcement:1');assert.match(f.root.parts.get('reader').innerHTML,/Saved body 1/);assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/Loading article/);await settle();assert.equal(f.calls.length,before);
});

test('feed refresh does not recreate unchanged article DOM or reset the reader scroll position',async t=>{
  const f=await fixture(t);f.root.click('select','announcement:1');await settle();const reader=f.root.parts.get('reader');reader.scroll.scrollTop=410;const writes=reader.writes;
  f.root.click('refresh');await settle();assert.equal(reader.writes,writes);assert.equal(reader.scroll.scrollTop,410);
  f.root.click('sources');assert.equal(reader.writes,writes);assert.equal(reader.scroll.scrollTop,410);assert.match(f.root.parts.get('status').innerHTML,/cu-feeds/);
});

test('live search is debounced and source changes close a detail which is no longer in the results',async t=>{
  const f=await fixture(t);f.root.click('select','announcement:1');await settle();f.root.input('Article');f.root.input('Article 2');await delay(300);await settle();
  assert.equal(f.calls.filter(c=>c.query.get('q')==='Article 2').length,1);assert.equal(f.calls.filter(c=>c.query.get('q')==='Article').length,0);assert.equal(f.root.parts.get('reader').hidden,true);
  f.root.click('clear');await settle();f.root.click('select','announcement:1');await settle();f.root.click('source','justmaier');await settle();assert.equal(f.root.parts.get('reader').hidden,true);assert.doesNotMatch(f.root.parts.get('list').innerHTML,/Article 1/);
});

test('refresh errors keep the existing body visible and do not lose the reader position',async t=>{
  const f=await fixture(t);f.root.click('select','announcement:1');await settle();f.root.parts.get('reader').scroll.scrollTop=170;f.setFailDetail(true);f.root.click('refresh-detail');
  assert.match(f.root.parts.get('reader').innerHTML,/Saved body 1/);await settle();assert.match(f.root.parts.get('reader').innerHTML,/Injected offline error/);assert.match(f.root.parts.get('reader').innerHTML,/Saved body 1/);assert.equal(f.root.parts.get('reader').scroll.scrollTop,170);
});

test('late detail replies do not replace the selected article or reopen a closed reader',async t=>{
  const pending=deferred();const f=await fixture(t,{handler:route=>route==='/announcement/1'?pending.promise:null});
  f.root.click('select','announcement:1');f.root.click('select','justmaier:2');await settle();assert.match(f.root.parts.get('reader').innerHTML,/Saved body 2/);
  pending.resolve(Response.json({item:{...item(1),body:'Late first body',bodyHtml:'<p>Late first body</p>'},cached:true,warning:''}));await settle();assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/Late first body/);
  f.root.click('close-detail');assert.equal(f.root.parts.get('reader').hidden,true);
});

test('rating changes remove displayed article media immediately and reject late older detail replies',async t=>{
  let hidden=false,hold=false;
  const pending=deferred(),makeDetail=()=>({item:{...item(1),previewUrl:hidden?null:'/fixture/cover.jpg',body:'Readable text',bodyHtml:hidden?'<p>Readable text</p>':'<p>Readable text</p><img src="/fixture/body.jpg">'},cached:true,warning:''});
  const f=await fixture(t,{handler:route=>route.startsWith('/announcement/1')?(hold?(hold=false,pending.promise):Response.json(makeDetail())):null});
  f.root.click('select','announcement:1');await settle();assert.match(f.root.parts.get('reader').innerHTML,/<img/);
  hold=true;f.root.click('refresh-detail');hidden=true;
  f.ui.setContentRatings({configured:true,mask:1,revision:2});assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/<img/);assert.match(f.root.parts.get('reader').innerHTML,/Readable text/);
  await settle();pending.resolve(Response.json({item:{...item(1),bodyHtml:'<img src="/fixture/late.jpg">'},cached:true,warning:''}));await settle();assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/<img|late.jpg/);
});

test('NEW uses publication time only and expires exactly at seven days',()=>{
  const published=Date.parse(timestamp);
  for(const [now,expected] of [[published-1,false],[published,true],[published+UPDATE_NEW_WINDOW-1,true],[published+UPDATE_NEW_WINDOW,false]])assert.equal(isNewUpdate(timestamp,now),expected);
  assert.equal(isNewUpdate('invalid',published),false);
  assert.deepEqual(updateTopics({source:'announcement',author:'JustMaier',type:'article',tags:['announcement','Civitai','Announcements','contest','Contest','news']}),['contest','news']);
  assert.deepEqual(updateTopics({source:'changelog',type:'Feature',tags:['Announcement','Changelog','feature','Training']}),['Feature','Training']);
});

test('NEW expires on an open page without a fetch or a reset of reader scroll',async t=>{
  let time=Date.parse(timestamp)+UPDATE_NEW_WINDOW-100,scheduled;
  const f=await fixture(t,{uiOptions:{now:()=>time,scheduleTask:(fn,ms)=>{scheduled={fn,ms};return 1;},cancelTask:()=>{}}});
  f.root.click('select','announcement:1');await settle();
  assert.match(f.root.parts.get('list').innerHTML,/class="cu-new"/);assert.equal(scheduled.ms,100);
  f.root.parts.get('reader').scroll.scrollTop=230;const calls=f.calls.length;
  time+=100;scheduled.fn();
  assert.doesNotMatch(f.root.parts.get('list').innerHTML,/class="cu-new"/);
  assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/class="cu-new"/);
  assert.equal(f.root.parts.get('reader').scroll.scrollTop,230);assert.equal(f.calls.length,calls);
});

test('typing invalidates a pending older catalog before debounce and preserves the selected reader',async t=>{
  const scheduler=manualScheduler(),pending=deferred();let hold=false;
  const f=await fixture(t,{uiOptions:scheduler.options,handler:route=>!route&&hold?(hold=false,pending.promise):null});
  f.root.click('select','announcement:1');await settle();hold=true;f.root.click('retry-catalog');await settle();
  const request=f.calls.at(-1);f.root.input('Article 2');assert.equal(request.options.signal.aborted,true);
  pending.resolve(Response.json(catalogData([])));await settle();
  assert.equal(f.root.parts.get('reader').hidden,false);assert.match(f.root.parts.get('reader').innerHTML,/Saved body 1/);
  assert.match(f.root.parts.get('list').innerHTML,/Article 1/);
  scheduler.fire(250);await settle();assert.equal(f.root.parts.get('reader').hidden,true);assert.doesNotMatch(f.root.parts.get('list').innerHTML,/Article 1/);
});

test('selecting another article and closing the reader abort the previous body requests',async t=>{
  const first=deferred(),second=deferred();
  const f=await fixture(t,{handler:route=>route==='/announcement/1'?first.promise:route==='/justmaier/2'?second.promise:null});
  f.root.click('select','announcement:1');await settle();const firstCall=f.calls.at(-1);
  f.root.click('select','justmaier:2');await settle();const secondCall=f.calls.at(-1);
  assert.equal(firstCall.options.signal.aborted,true);assert.equal(secondCall.options.signal.aborted,false);
  f.root.click('close-detail');assert.equal(secondCall.options.signal.aborted,true);
  first.resolve(Response.json({item:{...item(1),body:'Late first'}}));second.resolve(Response.json({item:{...item(2,'justmaier'),body:'Late second'}}));await settle();
  assert.equal(f.root.parts.get('reader').hidden,true);assert.doesNotMatch(f.root.parts.get('reader').innerHTML,/Late/);
});

test('failed saved catalog reads expose local retry without requesting a remote feed refresh',async t=>{
  let fail=true;
  const f=await fixture(t,{handler:route=>!route&&fail?Response.json({error:{message:'Saved catalog temporarily unavailable'}},{status:503}):null});
  assert.match(f.root.parts.get('status').innerHTML,/Saved catalog temporarily unavailable/);assert.match(f.root.parts.get('status').innerHTML,/data-cu-action="retry-catalog"/);
  fail=false;f.root.click('retry-catalog');await settle();
  assert.doesNotMatch(f.root.parts.get('status').innerHTML,/Saved catalog temporarily unavailable/);assert.match(f.root.parts.get('list').innerHTML,/Article 1/);
  assert.equal(f.calls.some(call=>call.route==='/refresh'),false);assert.equal(f.calls.length,2);
});

test('one failed background catalog poll retries and resumes completion updates',async t=>{
  const scheduler=manualScheduler();let reads=0;
  const f=await fixture(t,{uiOptions:scheduler.options,handler:route=>{
    if(route)return null;reads++;
    return reads===2?Response.json({error:{message:'Temporary polling failure'}},{status:503}):Response.json(catalogData(undefined,{archivePending:reads<3?1:0}));
  }});
  scheduler.fire(1800);await settle();assert.match(f.root.parts.get('status').innerHTML,/Temporary polling failure/);
  scheduler.fire(3600);await settle();assert.doesNotMatch(f.root.parts.get('status').innerHTML,/Temporary polling failure/);
  assert.equal(f.calls.length,3);assert.equal(scheduler.tasks.size,0);
});

test('repeated background failures stop after three delayed retries and keep manual retry available',async t=>{
  const scheduler=manualScheduler();let reads=0;
  const f=await fixture(t,{uiOptions:scheduler.options,handler:route=>!route?(++reads===1?Response.json(catalogData(undefined,{archivePending:1})):Response.json({error:{message:'Polling offline'}},{status:503})):null});
  for(const wait of [1800,3600,7200,14400]){scheduler.fire(wait);await settle();}
  assert.equal(reads,5);assert.equal(scheduler.tasks.size,0);assert.match(f.root.parts.get('list').innerHTML,/Article 1/);
  assert.match(f.root.parts.get('status').innerHTML,/data-cu-action="retry-catalog"/);
  f.root.click('retry-catalog');await settle();assert.equal(reads,6);assert.equal([...scheduler.tasks.values()][0].ms,3600);
  f.ui.unmount();assert.equal(scheduler.tasks.size,0);
});

test('old changelog refresh followups cannot initiate a detail request after remount',async t=>{
  const pending=deferred();let hold=false;
  const changelog=item(3,'changelog');
  const f=await fixture(t,{handler:route=>!route?Response.json(catalogData([changelog])):route==='/changelog/3'?Response.json({item:{...changelog,body:'Saved changelog'},cached:true}):route==='/refresh'&&hold?(hold=false,pending.promise):null});
  f.root.click('select','changelog:3');await settle();hold=true;f.root.click('refresh-detail');await settle();
  f.ui.unmount();const root=new Surface();f.ui.mount(root);await settle();const requests=f.calls.length;
  pending.resolve(Response.json(catalogData([changelog])));await settle();
  assert.equal(f.calls.length,requests);assert.match(root.parts.get('reader').innerHTML,/Saved changelog/);
});

test('old rating reload followups cannot initiate a detail request after remount',async t=>{
  const pending=deferred();let hold=false;
  const f=await fixture(t,{handler:route=>!route&&hold?(hold=false,pending.promise):null});
  f.root.click('select','announcement:1');await settle();hold=true;f.ui.setContentRatings({configured:true,mask:1,revision:2});await settle();
  f.ui.unmount();const root=new Surface();f.ui.mount(root);await settle();const requests=f.calls.length;
  pending.resolve(Response.json(catalogData()));await settle();
  assert.equal(f.calls.length,requests);assert.match(root.parts.get('reader').innerHTML,/Saved body 1/);
});

test('catalog revalidation keeps an already running article refresh alive',async t=>{
  const pending=deferred();let hold=false;
  const f=await fixture(t,{handler:route=>route==='/announcement/1/refresh'&&hold?(hold=false,pending.promise):null});
  f.root.click('select','announcement:1');await settle();hold=true;f.root.click('refresh-detail');await settle();const refreshing=f.calls.at(-1);
  f.items[0].updatedAt='2026-09-02T10:00:00.000Z';f.root.click('refresh');await settle();
  assert.equal(refreshing.options.signal.aborted,false);assert.equal(f.calls.filter(call=>call.route==='/announcement/1').length,1);
  pending.resolve(Response.json({item:{...f.items[0],body:'Updated refreshed body'},cached:false,warning:''}));await settle();
  assert.match(f.root.parts.get('reader').innerHTML,/Updated refreshed body/);
});

test('a delayed refreshed body updates the current catalog summary so reselect stays local',async t=>{
  const pending=deferred();let hold=false;
  const f=await fixture(t,{handler:route=>route==='/announcement/1/refresh'&&hold?(hold=false,pending.promise):null});
  f.root.click('select','announcement:1');await settle();hold=true;f.root.click('refresh-detail');await settle();
  // The saved catalog is reloaded while the body request still owns the reader.
  // Its new item object must receive the completed body's version metadata.
  f.root.click('refresh');await settle();
  const updatedAt='2026-09-02T10:00:00.000Z';
  pending.resolve(Response.json({item:{...f.items[0],bodyFetchedAt:updatedAt,body:'Fresh saved body'},cached:false,warning:''}));await settle();
  assert.match(f.root.parts.get('reader').innerHTML,/Fresh saved body/);
  f.root.click('close-detail');const requests=f.calls.length;
  f.root.click('select','announcement:1');assert.match(f.root.parts.get('reader').innerHTML,/Fresh saved body/);await settle();
  assert.equal(f.calls.length,requests,'Reselecting the updated saved body does not issue another GET.');
});

