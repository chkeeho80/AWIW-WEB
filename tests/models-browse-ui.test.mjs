import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createModels} from '../src/models.js';
import {setLocale} from '../src/i18n.js';

async function until(predicate){for(let i=0;i<200&&!predicate();i++)await tick();assert.ok(predicate(),'Models browsing did not settle.');}
const classes=()=>({add(){},remove(){},toggle(){},contains:()=>false});
class Surface{
 isConnected=true;html='';listeners=new Map();classList=classes();
 set innerHTML(value){this.html=value;}get innerHTML(){return this.html;}
 querySelector(){return null;}querySelectorAll(){return[];}contains(){return true;}
 addEventListener(name,fn,{signal}={}){const listeners=this.listeners.get(name)||new Set();listeners.add(fn);this.listeners.set(name,listeners);signal?.addEventListener('abort',()=>listeners.delete(fn),{once:true});}
 emit(name,target,extra={}){for(const fn of this.listeners.get(name)||[])fn({target,preventDefault(){},...extra});}
 click(dataset){const button={dataset,disabled:false,hasAttribute:()=>false,closest:()=>button,focus(){}};this.emit('click',button);}
 ids(){return[...this.html.matchAll(/data-model-card="([^"]+)"/g)].map(match=>match[1]);}
}
async function setup(t,{locale='en',count=240,modelItems=null,includeFacetTotal=true}={}){
 const names=['fetch','document','window','setTimeout','clearTimeout'],originals=new Map(names.map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]));
 const root=new Surface(),timers=new Map(),calls=[],holds=[];let serial=0,fail=null,hold=null;
 let items=Array.from({length:modelItems?.length??count},(_,i)=>({id:'model_'+i,name:'Model '+i,file:'model-'+i+'.safetensors',group:'loras',kind:'LoRA',family:'IL',base:'Illustrious',sourceId:'source',availability:'available',hasPreview:true,synced:false,...modelItems?.[i]}));
 const source={id:'source',name:'Fixture',path:'X:/Models',status:'ready',modelCount:items.length,watchEnabled:true};
 globalThis.setTimeout=(fn,ms)=>{const id=++serial;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
 Object.defineProperty(globalThis,'window',{configurable:true,value:{dispatchEvent(){},addEventListener(){},removeEventListener(){},scrollX:0,scrollY:0,scrollTo(){}}});
 Object.defineProperty(globalThis,'document',{configurable:true,value:{activeElement:null,documentElement:{lang:locale},body:{classList:classes()}}});
 globalThis.fetch=async(url,options={})=>{
  const parsed=new URL(url,'http://localhost'),query=parsed.searchParams,call={path:parsed.pathname,query,signal:options.signal};calls.push(call);
  if(parsed.pathname==='/api/model-assets/sources')return Response.json({items:[source]});
  assert.equal(parsed.pathname,'/api/model-assets');assert.equal(options.method,'GET');
  let scoped=items.filter(item=>(!query.get('q')||item.name.includes(query.get('q')))&&(!query.get('sourceId')||query.get('sourceId')==='all'||item.sourceId===query.get('sourceId')));
  if(query.get('metadata')==='synced')scoped=scoped.filter(item=>item.synced);
  if(query.get('metadata')==='missing')scoped=scoped.filter(item=>!item.synced);
  // Navigation categories partition the library. All unclassified families
  // belong only to the single top-level Other category, regardless of file kind.
  const inGroup=(item,group)=>group==='other'?(item.family==='OTHER'||item.group==='other'):item.group===group&&item.family!=='OTHER';
  const familyGroups=[];
  for(const item of scoped){const facet=familyGroups.find(f=>f.group===item.group&&f.family===item.family);if(facet)facet.count++;else familyGroups.push({group:item.group,family:item.family,count:1});}
  let selected=scoped;
  if(query.get('group')&&query.get('group')!=='all')selected=selected.filter(item=>inGroup(item,query.get('group')));
  if(query.get('family')&&query.get('family')!=='all')selected=selected.filter(item=>item.family===query.get('family'));
  if(query.get('status')&&query.get('status')!=='all')selected=selected.filter(item=>item.availability===query.get('status'));
  const offset=Number(query.get('offset')),limit=Math.min(120,Number(query.get('limit')));
  const data={items:selected.slice(offset,offset+limit).map(item=>({...item})),total:selected.length,facets:{...(includeFacetTotal?{total:scoped.length}:{}),groups:['checkpoints','diffusion','loras','other'].map(id=>({id,count:scoped.filter(item=>inGroup(item,id)).length})),statuses:['available','missing'].map(id=>({id,count:scoped.filter(item=>item.availability===id).length})),familyGroups}};
  if(hold?.(call)){hold=null;await new Promise(resolve=>holds.push({resolve,call}));}
  if(fail?.(call)){fail=null;return Response.json({error:{message:'Temporary list failure'}},{status:503});}
  // Deliberately ignore abort here: generation checks must also reject a late
  // response from a transport which already completed before cancellation.
  return Response.json(data);
 };
 setLocale(locale);const ui=createModels({});root.innerHTML=ui.render();ui.mount(root);
 t.after(()=>{ui.unmount();delete globalThis.window;setLocale('en');for(const[name,descriptor]of originals)if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];});
 await until(()=>root.ids().length===Math.min(items.length,60));await tick();
 return{root,ui,calls,source,holds,get items(){return items;},set items(value){items=value;},get reads(){return calls.filter(call=>call.path==='/api/model-assets');},holdNext(predicate=()=>true){hold=predicate;},failNext(predicate=()=>true){fail=predicate;},async release(){assert.ok(holds.length);holds.shift().resolve();await tick();},async timer(ms=3000){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'A '+ms+'ms timer was expected');timers.delete(entry[0]);await entry[1].fn();await tick();}};
}

test('Models starts with collapsed category groups and preserves a user expansion during refresh',async t=>{
 const f=await setup(t);assert.equal(f.reads.length,1);assert.equal(f.reads[0].query.get('limit'),'60');
 assert.equal((f.root.html.match(/data-m-action="toggle-group"[^>]*aria-expanded="false"/g)||[]).length,4);assert.doesNotMatch(f.root.html,/model-base-children/);
 f.root.click({mAction:'toggle-group',value:'loras'});assert.match(f.root.html,/data-value="loras" aria-expanded="true"/);assert.match(f.root.html,/model-base-children/);
 await f.timer();assert.match(f.root.html,/data-value="loras" aria-expanded="true"/);assert.match(f.root.html,/data-value="checkpoints" aria-expanded="false"/);
 f.root.click({mAction:'toggle-group',value:'loras'});await f.timer();assert.doesNotMatch(f.root.html,/model-base-children/);
});

function categoryCount(root,group){
 const match=root.html.match(new RegExp('data-m-group="'+group+'"[^>]*><strong>[^<]*</strong><span>(\\d+)</span>'));
 assert.ok(match,'Expected the '+group+' category count');return Number(match[1]);
}

test('Models selection toggles cards without opening details and clears when the filter changes',async t=>{
 const f=await setup(t,{count:4});f.root.click({mAction:'selection-mode'});
 assert.equal((f.root.html.match(/data-m-select-item=/g)||[]).length,4);
 f.root.click({mSelect:'model_0'});f.root.click({mSelect:'model_2'});
 assert.match(f.root.html,/2 selected/);assert.equal((f.root.html.match(/class="asset-card model-library-card batch-selected"/g)||[]).length,2);assert.equal(f.ui.hasDetail(),false);
 assert.match(f.root.html,/data-m-action="batch-delete"[^>]*>Delete…/);assert.match(f.root.html,/data-m-action="batch-move"[^>]*>Move…/);
 f.root.click({mAction:'select-loaded'});assert.match(f.root.html,/4 selected/);
 f.root.click({mAction:'clear-selection'});assert.match(f.root.html,/0 selected/);
 f.root.click({mSelect:'model_0'});f.root.click({mSource:'source'});await until(()=>f.root.ids().length===4);assert.match(f.root.html,/0 selected/);
 assert.ok(f.calls.every(call=>!call.path.includes('/asset-')),'Selecting and filtering never performs a file operation');
});

test('Models provides a drop destination only for registered folders, with bulk mutations disabled for missing selections',async t=>{
 const f=await setup(t,{modelItems:[{availability:'available'},{availability:'missing'}]});f.root.click({mScope:'folders'});await until(()=>f.root.ids().length===2);
 assert.match(f.root.html,/data-asset-move-source="source"/);assert.doesNotMatch(f.root.html,/data-asset-move-source="all"/);
 f.root.click({mAction:'selection-mode'});f.root.click({mAction:'select-loaded'});assert.match(f.root.html,/data-m-action="batch-delete"[^>]*disabled/);assert.match(f.root.html,/data-m-action="batch-move"[^>]*disabled/);
 f.root.click({mSelect:'model_1'});assert.doesNotMatch(f.root.html,/data-m-action="batch-delete"[^>]*disabled/);
});
const classificationItems=()=>[
 {family:'OTHER'},
 {family:'OTHER',synced:true},
 {group:'diffusion',kind:'Diffusion',family:'OTHER'},
 {group:'checkpoints',kind:'Checkpoint',family:'OTHER'},
 {group:'other',kind:'Other',family:'XL'},
 {family:'IL'},
 {family:'IL',synced:true},
 {group:'diffusion',kind:'Diffusion',family:'KR2'},
 {group:'diffusion',kind:'Diffusion',family:'KR2',synced:true},
 {group:'checkpoints',kind:'Checkpoint',family:'XL'},
];

test('a single top-level Other partitions all models with no duplicate nested OTHER categories',async t=>{
 const f=await setup(t,{modelItems:classificationItems()});
 assert.equal(categoryCount(f.root,'all'),10);assert.equal(categoryCount(f.root,'other'),5);
 assert.equal(categoryCount(f.root,'loras'),2);assert.equal(categoryCount(f.root,'diffusion'),2);assert.equal(categoryCount(f.root,'checkpoints'),1);
 const allIds=f.root.ids(),expected={checkpoints:['model_9'],diffusion:['model_7','model_8'],loras:['model_5','model_6'],other:['model_0','model_1','model_2','model_3','model_4']};
 assert.equal(Object.keys(expected).reduce((sum,group)=>sum+categoryCount(f.root,group),0),categoryCount(f.root,'all'));
 for(const group of ['checkpoints','diffusion','loras'])f.root.click({mAction:'toggle-group',value:group});
 assert.equal((f.root.html.match(/data-m-group="other"/g)||[]).length,1);assert.doesNotMatch(f.root.html,/data-m-base="OTHER"/);
 const seen=new Set();
 for(const [group,ids]of Object.entries(expected)){
  f.root.click({mGroup:group});await until(()=>JSON.stringify(f.root.ids())===JSON.stringify(ids));
  assert.equal(f.reads.at(-1).query.get('group'),group);assert.equal(categoryCount(f.root,group),ids.length);
  for(const id of f.root.ids()){assert.ok(!seen.has(id),'A model must not occur in more than one category');seen.add(id);}
 }
 assert.deepEqual([...seen].sort(),allIds.sort(),'The four categories together contain every model exactly once');
 assert.equal(f.reads.at(-1).query.get('group'),'other');assert.equal(f.reads.at(-1).query.get('family'),'all');
 assert.deepEqual(f.root.ids(),['model_0','model_1','model_2','model_3','model_4']);
 assert.equal(categoryCount(f.root,'other'),f.root.ids().length);assert.equal(categoryCount(f.root,'all'),10);
 assert.match(f.root.html,/data-m-group="other" aria-pressed="true"/);
 f.root.click({mBase:'IL',mBaseGroup:'loras'});await until(()=>f.root.ids().length===2);
 assert.deepEqual(f.root.ids(),['model_5','model_6']);assert.equal(f.reads.at(-1).query.get('group'),'loras');assert.equal(f.reads.at(-1).query.get('family'),'IL');
 assert.match(f.root.html,/data-m-base="IL" data-m-base-group="loras"[^>]*aria-pressed="true"[^>]*><strong>IL<\/strong><span>2<\/span>/);
 f.root.click({mGroup:'all'});await until(()=>f.root.ids().length===10);assert.equal(categoryCount(f.root,'all'),10);
});

test('Other classification and Civitai metadata filtering remain independent and retain their scope on refresh',async t=>{
 const f=await setup(t,{modelItems:classificationItems()});
 f.root.click({mGroup:'other'});await until(()=>f.root.ids().length===5);
 f.root.emit('change',{dataset:{mFilter:'metadata'},value:'synced'});await until(()=>f.root.ids().length===1);
 assert.deepEqual(f.root.ids(),['model_1']);assert.equal(categoryCount(f.root,'other'),1);assert.equal(categoryCount(f.root,'all'),3);
 f.root.emit('change',{dataset:{mFilter:'metadata'},value:'missing'});await until(()=>f.root.ids().length===4);
 assert.deepEqual(f.root.ids(),['model_0','model_2','model_3','model_4']);assert.equal(categoryCount(f.root,'other'),4);assert.equal(categoryCount(f.root,'all'),7);
 await f.timer();assert.equal(f.reads.at(-1).query.get('group'),'other');assert.equal(f.reads.at(-1).query.get('metadata'),'missing');assert.equal(f.root.ids().length,4);
 f.root.click({mGroup:'loras'});await until(()=>f.root.ids().length===1);
 assert.deepEqual(f.root.ids(),['model_5'],'A known IL family stays in LoRAs even without Civitai metadata, while an unclassified model stays only in Other');
});

test('Other supports Load more and quiet refresh with distinct total counts from modern and legacy facets',async t=>{
 const modelItems=Array.from({length:140},(_,i)=>i<60?{family:'OTHER'}:i<65?{group:'diffusion',family:'OTHER'}:i<70?{group:'checkpoints',family:'OTHER'}:i===70?{group:'other',family:'XL'}:{family:'IL'});
 const f=await setup(t,{modelItems,includeFacetTotal:false});assert.equal(categoryCount(f.root,'all'),140);
 f.root.click({mGroup:'other'});await until(()=>f.root.html.includes('60 / 71 models loaded'));
 const baseline=f.reads.length;f.root.click({mAction:'load-more'});await until(()=>f.root.ids().length===71);
 assert.deepEqual(f.root.ids(),f.items.slice(0,71).map(item=>item.id));assert.ok(f.reads.slice(baseline).every(call=>call.query.get('group')==='other'));
 assert.equal(categoryCount(f.root,'other'),71);assert.equal(categoryCount(f.root,'all'),140);
 await f.timer();assert.equal(f.reads.at(-1).query.get('group'),'other');assert.equal(f.root.ids().length,71);assert.equal(categoryCount(f.root,'all'),140);
 f.items[0].family='IL';await f.timer();assert.deepEqual(f.root.ids(),f.items.slice(1,71).map(item=>item.id));assert.equal(categoryCount(f.root,'other'),70);assert.equal(categoryCount(f.root,'all'),140);
});

test('Load more extends a lazy-image list and polling retains the whole loaded range with bounded reads',async t=>{
 const f=await setup(t);assert.match(f.root.html,/60 \/ 240 models loaded/);assert.doesNotMatch(f.root.html,/data-m-action="(?:previous|next)"/);assert.equal((f.root.html.match(/loading="lazy"/g)||[]).length,60);
 f.root.click({mAction:'load-more'});await until(()=>f.root.ids().length===120);assert.deepEqual(f.root.ids(),f.items.slice(0,120).map(item=>item.id));assert.equal(f.reads.at(-1).query.get('limit'),'120');
 f.items[80].name='Updated model';await f.timer();assert.equal(f.root.ids().length,120);assert.match(f.root.html,/Updated model/);
 const baseline=f.reads.length;f.root.click({mAction:'load-more'});await until(()=>f.root.ids().length===180);
 assert.deepEqual(f.reads.slice(baseline).map(call=>[call.query.get('offset'),call.query.get('limit')]),[['0','120'],['120','60']]);
 assert.equal(new Set(f.root.ids()).size,180);assert.ok(f.reads.every(call=>Number(call.query.get('limit'))<=120));
});

test('polling and repeated Load more clicks join an in-flight extension without dropping loaded cards',async t=>{
 const f=await setup(t);f.holdNext();f.root.click({mAction:'load-more'});await until(()=>f.holds.length===1);
 assert.equal(f.root.ids().length,60);assert.match(f.root.html,/data-m-action="load-more"[^>]*disabled/);
 const reads=f.reads.length;f.root.click({mAction:'load-more'});const polling=f.timer();await tick();assert.equal(f.reads.length,reads);
 await f.release();await polling;assert.equal(f.root.ids().length,120);assert.equal(f.reads.length,reads);
});

test('metadata filtering resets the range, combines the existing scope and rejects a stale append',async t=>{
 const f=await setup(t);f.items.forEach((item,i)=>item.synced=i>=100);f.holdNext();f.root.click({mAction:'load-more'});await until(()=>f.holds.length===1);
 f.root.emit('change',{dataset:{mFilter:'metadata'},value:'synced'});await until(()=>f.root.ids()[0]==='model_100');
 assert.equal(f.root.ids().length,60);assert.equal(f.reads.at(-1).query.get('metadata'),'synced');assert.equal(f.reads.at(-1).query.get('limit'),'60');assert.equal(f.holds[0].call.signal.aborted,true);
 await f.release();assert.equal(f.root.ids()[0],'model_100');assert.equal(f.root.ids().length,60);
 f.root.click({mBase:'IL',mBaseGroup:'loras'});await tick();f.root.emit('change',{dataset:{mFilter:'status'},value:'available'});await tick();
 const last=f.reads.at(-1).query;assert.equal(last.get('metadata'),'synced');assert.equal(last.get('group'),'loras');assert.equal(last.get('family'),'IL');assert.equal(last.get('status'),'available');
});

test('a Load more click during a quiet refresh is honored once after that refresh settles',async t=>{
 const f=await setup(t);f.holdNext();const polling=f.timer();await until(()=>f.holds.length===1);
 const reads=f.reads.length;f.root.click({mAction:'load-more'});f.root.click({mAction:'load-more'});await tick();assert.equal(f.reads.length,reads);
 await f.release();await polling;await until(()=>f.root.ids().length===120);assert.equal(f.reads.length,reads+1);assert.equal(f.reads.at(-1).query.get('limit'),'120');
});

test('extending the missing-metadata view reconciles a shrinking prefix instead of skipping unsynced models',async t=>{
 const f=await setup(t);f.root.emit('change',{dataset:{mFilter:'metadata'},value:'missing'});await tick();assert.equal(f.root.ids().length,60);
 f.items.slice(0,30).forEach(item=>item.synced=true);f.root.click({mAction:'load-more'});await until(()=>f.root.ids().length===120);
 assert.deepEqual(f.root.ids(),f.items.slice(30,150).map(item=>item.id));assert.match(f.root.html,/120 \/ 210 models loaded/);
 f.items.slice(30,190).forEach(item=>item.synced=true);await f.timer();assert.deepEqual(f.root.ids(),f.items.slice(190).map(item=>item.id));assert.doesNotMatch(f.root.html,/data-m-action="load-more"/);
});

test('a failure in a later batch keeps all previous cards and retries the same extension',async t=>{
 const f=await setup(t);f.root.click({mAction:'load-more'});await until(()=>f.root.ids().length===120);
 f.failNext(call=>call.query.get('offset')==='120');f.root.click({mAction:'load-more'});await until(()=>f.root.html.includes('Temporary list failure'));
 assert.equal(f.root.ids().length,120);assert.match(f.root.html,/data-m-action="retry-list"/);f.root.click({mAction:'retry-list'});await until(()=>f.root.ids().length===180);
 assert.doesNotMatch(f.root.html,/Temporary list failure/);assert.deepEqual(f.root.ids(),f.items.slice(0,180).map(item=>item.id));
});

test('typing invalidates an old response before debounce and empty-state reset includes metadata',async t=>{
 const f=await setup(t);f.holdNext();f.root.click({mAction:'load-more'});await until(()=>f.holds.length===1);
 f.root.emit('input',{dataset:{mField:'query'},value:'Not present'});await f.release();assert.doesNotMatch(f.root.html,/120 \/ 240 models loaded/);
 await f.timer(300);assert.equal(f.root.ids().length,0);assert.match(f.root.html,/data-m-action="reset-filters"/);assert.equal(f.reads.at(-1).query.get('q'),'Not present');
 f.root.emit('change',{dataset:{mFilter:'metadata'},value:'synced'});await tick();f.root.click({mAction:'reset-filters'});await until(()=>f.root.ids().length===60);
 assert.equal(f.reads.at(-1).query.get('metadata'),'all');assert.equal(f.reads.at(-1).query.get('q'),'');assert.equal(f.reads.at(-1).query.get('limit'),'60');
});

test('English and Korean browse controls describe Civitai metadata and incremental loading',async t=>{
 const f=await setup(t,{locale:'ko'});assert.match(f.root.html,/Civitai 메타데이터/);assert.match(f.root.html,/메타데이터 있음/);assert.match(f.root.html,/메타데이터 없음/);assert.match(f.root.html,/더 불러오기/);assert.match(f.root.html,/240개 중 60개 불러옴/);
 setLocale('en');assert.match(f.ui.render(),/With metadata/);assert.match(f.ui.render(),/Without metadata/);assert.match(f.ui.render(),/Load more/);
});
