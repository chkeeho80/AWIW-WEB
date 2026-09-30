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

