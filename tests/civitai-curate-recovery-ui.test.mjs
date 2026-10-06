import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {createCivitaiCurate} from '../src/civitai-curate.js';
import {getLocale,setLocale} from '../src/i18n.js';

const rules={creators:[],resources:[],baseModels:[],includeTerms:[],excludeTerms:[],sort:'Newest',period:'Week'};
const feeds=[{id:'feed-a',name:'Saved feed A',revision:1,rules,favorite:true},{id:'feed-b',name:'Saved feed B',revision:1,rules}];
const collection={id:21,name:'Image collection',type:'Image',creator:'fixture'};
const page=name=>({items:[{id:1,username:name,resources:[],prompt:'Fixture prompt'}],nextCursor:null,streamCount:1,scannedCount:1});
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return{promise,resolve};};
async function settle(){for(let n=0;n<12;n++)await tick();}
class Host{
  isConnected=true;innerHTML='';listeners=new Map();
  addEventListener(type,listener,{signal}={}){const list=this.listeners.get(type)||new Set();list.add(listener);this.listeners.set(type,list);signal?.addEventListener('abort',()=>list.delete(listener),{once:true});}
  fire(type,target){for(const listener of this.listeners.get(type)||[])listener({target,preventDefault(){}});}
  click(action,value=''){const target={dataset:{curate:action,value},closest(){return this;}};this.fire('click',target);}
  input(key,value){this.fire('input',{dataset:{curateField:key},value});}
  submit(name,fields){const form={dataset:{curateForm:name},fields,closest(){return this;}};this.fire('submit',form);}
  querySelector(selector){if(selector==='dialog'&&this.innerHTML.includes('<dialog'))return{showModal(){},close(){},addEventListener(){}};return null;}
}
async function fixture(t,handler=()=>undefined){
  const original={fetch:globalThis.fetch,document:globalThis.document,FormData:globalThis.FormData,confirm:globalThis.confirm},locale=getLocale();
  const storageDescriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage'),mediaDescriptor=Object.getOwnPropertyDescriptor(globalThis,'matchMedia'),storage=new Map(),calls=[],notifications=[];
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>storage.set(key,String(value))}});
  Object.defineProperty(globalThis,'matchMedia',{configurable:true,value:()=>({matches:true})});
  globalThis.document={hidden:false,activeElement:null,documentElement:{}};
  globalThis.FormData=class{constructor(form){this.fields=form.fields;}*[Symbol.iterator](){yield* Object.entries(this.fields);}};
  globalThis.confirm=()=>true;
  globalThis.fetch=async(url,options={})=>{
    const call={path:String(url).replace('/api/civitai/curate',''),method:options.method||'GET',body:options.body?JSON.parse(options.body):undefined,signal:options.signal};calls.push(call);
    let data=await handler(call);
    if(data===undefined){
      if(call.path==='/catalog')data={baseModels:[],sorts:['Newest'],periods:['Week']};
      else if(call.path==='/feeds'&&call.method==='GET')data={items:feeds,selectedId:'feed-b'};
      else if(call.path==='/collections')data={items:[collection]};
      else if(call.path.endsWith('/cache'))data={result:null};
      else if(call.path==='/selection')data={selectedId:call.body.id};
      else if(call.path==='/query')data=page(call.body.feedId||'Draft images');
      else throw new Error('Unexpected fixture request '+call.method+' '+call.path);
    }
    return data instanceof Response?data:Response.json(data);
  };
  setLocale('en');const ui=createCivitaiCurate({toast:(message,options)=>notifications.push({message,...options})}),host=new Host();
  t.after(()=>{ui.unmount();Object.assign(globalThis,original);if(storageDescriptor)Object.defineProperty(globalThis,'localStorage',storageDescriptor);else delete globalThis.localStorage;if(mediaDescriptor)Object.defineProperty(globalThis,'matchMedia',mediaDescriptor);else delete globalThis.matchMedia;setLocale(locale);});
  ui.setContentRatings({configured:true,mask:1,revision:1});ui.mount(host);await settle();
  return{ui,host,calls,storage,notifications};
}

test('Curate explicit save waits for persistence and confirms the completed feed save',async t=>{
 const pending=deferred(),f=await fixture(t,call=>call.path==='/feeds'&&call.method==='POST'?pending.promise:undefined);
 f.host.click('editor');f.host.input('name','Kept feed draft');f.host.click('save');await settle();assert.deepEqual(f.notifications,[]);
 const saved=f.calls.find(call=>call.path==='/feeds'&&call.method==='POST').body;
 pending.resolve({...saved,revision:2});await settle();assert.deepEqual(f.notifications,[{message:'Feed saved.',kind:'success'}]);
});

test('Curate explicit save failure retains the draft and inline error with one typed error',async t=>{
 const f=await fixture(t,call=>{if(call.path==='/feeds'&&call.method==='POST')throw new Error('Feed storage unavailable');});
 f.host.click('editor');f.host.input('name','Unsent feed draft');f.host.click('save');await settle();
 assert.deepEqual(f.notifications,[{message:'Feed storage unavailable',kind:'error'}]);assert.match(f.host.innerHTML,/Feed storage unavailable/);
 assert.match(f.host.innerHTML,/value="Unsent feed draft"/);assert.match(f.host.innerHTML,/Changes are not saved/);
});

test('a late Curate save stays silent after unmount and does not start follow-up requests',async t=>{
 const pending=deferred(),f=await fixture(t,call=>call.path==='/feeds'&&call.method==='POST'?pending.promise:undefined);
 f.host.click('editor');f.host.input('name','Old feed draft');f.host.click('save');await settle();
 const saved=f.calls.find(call=>call.path==='/feeds'&&call.method==='POST').body,count=f.calls.length;
 f.ui.unmount();pending.resolve({...saved,revision:2});await settle();assert.deepEqual(f.notifications,[]);assert.equal(f.calls.length,count);
});

test('Retry library reloads initial context and restores the saved selection instead of browsing empty rules',async t=>{
  let reads=0;const pending=deferred();
  const f=await fixture(t,call=>{if(call.path==='/feeds'&&call.method==='GET'){if(++reads===1)return Response.json({error:{message:'Feed library unavailable'}},{status:503});return pending.promise;}});
  assert.match(f.host.innerHTML,/Feed library unavailable/);assert.match(f.host.innerHTML,/data-curate="retry-library"/);assert.equal(f.calls.filter(call=>call.path==='/query').length,0);
  f.host.click('retry-library');f.host.click('retry-library');await settle();
  assert.equal(reads,2,'Repeated retry clicks share the pending library read.');assert.match(f.host.innerHTML,/data-curate="retry-library"[^>]*disabled/);
  pending.resolve({items:feeds,selectedId:'feed-b'});await settle();
  assert.equal(f.calls.filter(call=>call.path==='/catalog').length,2);assert.equal(f.calls.filter(call=>call.path==='/collections').length,2);
  assert.match(f.host.innerHTML,/data-value="feed-b" aria-current="true"/);assert.match(f.host.innerHTML,/curate-star favorite/);assert.doesNotMatch(f.host.innerHTML,/Feed library unavailable|data-curate="retry-library"/);
  assert.deepEqual(f.calls.filter(call=>call.path==='/query').map(call=>call.body),[{feedId:'feed-b',limit:24,background:true}]);
});

test('a successful image refresh does not erase a library read failure or its recovery action',async t=>{
  let reads=0;const f=await fixture(t,call=>{if(call.path==='/feeds'&&call.method==='GET'&&++reads===1)return Response.json({error:{message:'Feed library unavailable'}},{status:503});});
  f.host.click('load');await settle();assert.match(f.host.innerHTML,/Draft images/);assert.match(f.host.innerHTML,/Feed library unavailable/);assert.match(f.host.innerHTML,/data-curate="retry-library"/);assert.equal(reads,1);
  f.host.click('retry-library');await settle();assert.equal(reads,2);assert.match(f.host.innerHTML,/data-value="feed-b" aria-current="true"/);assert.doesNotMatch(f.host.innerHTML,/Feed library unavailable/);
});

test('library recovery restores a registered collection selected before the failed visit',async t=>{
  let reads=0;const f=await fixture(t,call=>{
    if(call.path==='/feeds'&&call.method==='GET'&&++reads===1)throw new Error('Feed library unavailable');
    if(call.path==='/collections/21/query')return page('Restored collection image');
  });
  f.storage.set('awiw.curate.collection-selection','21');f.host.click('retry-library');await settle();
  assert.match(f.host.innerHTML,/data-curate="select-collection" data-value="21" aria-current="true"/);assert.match(f.host.innerHTML,/Restored collection image/);assert.doesNotMatch(f.host.innerHTML,/Feed library unavailable/);
  assert.equal(f.calls.filter(call=>call.path==='/query').length,0);assert.equal(f.calls.filter(call=>call.path==='/collections/21/query').length,1);
});

test('library recovery preserves edits made before and during the retry without saving them',async t=>{
  let reads=0;const pending=deferred();
  const f=await fixture(t,call=>{if(call.path==='/feeds'&&call.method==='GET'){if(++reads===1)throw new Error('Feed library unavailable');return pending.promise;}});
  f.host.click('show-filters');f.host.input('name','Unfinished feed');f.host.input('includeTerms','draft term');f.host.click('retry-library');await settle();
  f.host.input('name','Still editing');f.host.input('excludeTerms','exclude term');pending.resolve({items:feeds,selectedId:'feed-b'});await settle();
  assert.match(f.host.innerHTML,/value="Still editing"/);assert.match(f.host.innerHTML,/draft term/);assert.match(f.host.innerHTML,/exclude term/);assert.match(f.host.innerHTML,/Changes are not saved/);
  assert.doesNotMatch(f.host.innerHTML,/data-value="feed-b" aria-current="true"/);
  const query=f.calls.find(call=>call.path==='/query');assert.deepEqual(query.body.rules.includeTerms,['draft term']);assert.deepEqual(query.body.rules.excludeTerms,['exclude term']);assert.equal(query.body.feedId,undefined);
  assert.equal(f.calls.filter(call=>call.path==='/feeds'&&call.method==='POST').length,0);assert.equal(f.calls.filter(call=>call.path==='/selection').length,0);
});

test('a content-rating change rejects a late library retry and keeps the new library and dirty draft',async t=>{
  let reads=0;const pending=deferred();
  const f=await fixture(t,call=>{if(call.path==='/feeds'&&call.method==='GET'){if(++reads===1)throw new Error('Initial failure');if(reads===2)return pending.promise;return{items:feeds,selectedId:'feed-b'};}});
  f.host.click('show-filters');f.host.input('name','Private draft');f.host.input('includeTerms','kept term');f.host.click('retry-library');await settle();
  const old=f.calls.filter(call=>call.path==='/feeds')[1];await f.ui.setContentRatings({configured:true,mask:3,revision:2});await settle();
  assert.equal(old.signal.aborted,true);assert.equal(reads,3);
  pending.resolve({items:[{...feeds[0],name:'Obsolete feed'}],selectedId:'feed-a'});await settle();
  assert.doesNotMatch(f.host.innerHTML,/Obsolete feed|Initial failure|data-curate="retry-library"/);assert.match(f.host.innerHTML,/Saved feed B/);assert.match(f.host.innerHTML,/value="Private draft"/);assert.match(f.host.innerHTML,/kept term/);
  assert.equal(f.calls.filter(call=>call.path==='/query').length,1);assert.deepEqual(f.calls.find(call=>call.path==='/query').body.rules.includeTerms,['kept term']);
});

test('unregistering and re-registering a collection fetches new images instead of restoring its old snapshot',async t=>{
  let registered=true,queries=0;
  const f=await fixture(t,call=>{
    if(call.path==='/collections')return{items:registered?[collection]:[]};
    if(call.path==='/collections/21/query')return page(++queries===1?'Old collection image':'Fresh collection image');
    if(call.path==='/collections/21'&&call.method==='DELETE'){registered=false;return{};}
    if(call.path==='/collections/register'){registered=true;return collection;}
  });
  f.host.click('select-collection','21');await settle();assert.match(f.host.innerHTML,/Old collection image/);
  f.host.click('remove-collection');await settle();assert.doesNotMatch(f.host.innerHTML,/Old collection image|data-curate="select-collection" data-value="21"/);
  f.host.click('add-collection');f.host.submit('collection-register',{identity:'21'});await settle();
  assert.equal(queries,2);assert.match(f.host.innerHTML,/Fresh collection image/);assert.doesNotMatch(f.host.innerHTML,/Old collection image|curate-collection-dialog/);
  f.host.click('select-feed','feed-b');await settle();f.host.click('select-collection','21');await settle();assert.equal(queries,2,'The new completed snapshot remains reusable.');assert.match(f.host.innerHTML,/Fresh collection image/);
});

test('a rejected collection removal leaves its saved entry and current images available',async t=>{
  let deletes=0,queries=0;
  const f=await fixture(t,call=>{
    if(call.path==='/collections/21/query'){queries++;return page('Kept collection image');}
    if(call.path==='/collections/21'&&call.method==='DELETE'){deletes++;return Response.json({error:{message:'Could not remove registration'}},{status:503});}
  });
  f.host.click('select-collection','21');await settle();f.host.click('remove-collection');await settle();
  assert.equal(deletes,1);assert.match(f.host.innerHTML,/Could not remove registration/);assert.match(f.host.innerHTML,/Kept collection image/);assert.match(f.host.innerHTML,/data-curate="select-collection" data-value="21"/);
  f.host.click('select-feed','feed-b');await settle();f.host.click('select-collection','21');await settle();assert.equal(queries,1);assert.match(f.host.innerHTML,/Kept collection image/);
});
