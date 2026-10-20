import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createComponents} from '../src/components.js';
import {setLocale} from '../src/i18n.js';

async function flush(){for(let i=0;i<10;i++)await tick();}
async function setup(t,{onRemove,total}={}){
  const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#assets/components',pretendToBeVisual:true});
  const keys=['window','document','localStorage','AbortController','CustomEvent','fetch','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of ['window','document','localStorage','AbortController','CustomEvent'])Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let nextTimer=0;const timers=new Map();globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
  const sources=[{id:'source',name:'Models',path:'D:/models',status:'ready'},{id:'backup',name:'Backup',path:'E:/models',status:'ready'}],records=new Map();
  for(const[id,availability,remoteOnly]of [['missing-a','missing'],['missing-b','missing'],['available','available'],['offline','unverified'],['remote','missing',true]])records.set(id,{id,sourceId:sources[0].id,name:id,file:id+'.pt',path:'D:/models/vae/'+id+'.pt',componentKind:'vae',availability,remoteOnly:!!remoteOnly,hashStatus:'idle',sizeBytes:1024});
  const calls=[],toasts=[];let listHandler=null;
  const listData=()=>({items:[...records.values()].map(item=>({...item})),sources,total:total??records.size,facets:{kinds:[{id:'vae',count:total??records.size}]},job:null});
  globalThis.fetch=async(url,options={})=>{
    const parsed=new URL(url,'http://localhost:4173'),call={path:parsed.pathname,query:parsed.searchParams,method:options.method||'GET',body:options.body?JSON.parse(options.body):undefined};calls.push(call);
    if(call.path==='/api/components')return listHandler?await listHandler({call,data:listData()}):Response.json(listData());
    const match=call.path.match(/^\/api\/models\/([^/]+)\/record$/);
    if(match){assert.equal(call.method,'DELETE');assert.equal(options.headers['X-AWIW-Request'],'1');assert.deepEqual(call.body,{});const id=decodeURIComponent(match[1]);if(onRemove){const result=await onRemove({id,records});if(result)return result;}records.delete(id);return Response.json({removed:true,id});}
    assert.fail('Unexpected Components request '+call.method+' '+url);
  };
  setLocale('en');const root=dom.window.document.querySelector('main'),ui=createComponents({toast:message=>toasts.push(message)});root.innerHTML=ui.render();ui.mount(root);await flush();
  t.after(()=>{ui.unmount();setLocale('en');dom.window.close();for(const[key,descriptor]of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
  const action=name=>root.querySelector('[data-c-action="'+name+'"]');
  const click=async(name,{scope=root,value}={})=>{const button=[...scope.querySelectorAll('[data-c-action="'+name+'"],[data-record-action="'+name+'"]')].find(button=>value===undefined||button.dataset.value===value);assert.ok(button,name);button.click();await flush();};
  const checkbox=id=>[...root.querySelectorAll('[data-c-select-item]')].find(input=>input.dataset.cSelectItem===id);
  const select=async(id,checked=true)=>{const input=checkbox(id);assert.ok(input,'selection checkbox for '+id);assert.equal(input.disabled,false);input.checked=checked;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));await flush();};
  const checked=()=>[...root.querySelectorAll('[data-c-select-item]:checked')].map(input=>input.dataset.cSelectItem).sort();
  const removed=()=>calls.filter(call=>call.method==='DELETE').map(call=>decodeURIComponent(call.path.match(/^\/api\/models\/([^/]+)\/record$/)[1]));
  const field=async(name,value)=>{const input=root.querySelector('[data-c-field="'+name+'"]');assert.ok(input,name);input.value=value;input.dispatchEvent(new dom.window.Event(name==='query'?'input':'change',{bubbles:true}));await flush();};
  const runTimer=async ms=>{const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'timer '+ms);timers.delete(entry[0]);entry[1].fn();await flush();};
  return{dom,root,ui,records,calls,toasts,action,click,checkbox,select,checked,removed,field,runTimer,setListHandler:handler=>{listHandler=handler;}};
}

test('Components batch selection is separate from inspector focus, and cancellation removes no records',async t=>{
  const f=await setup(t);assert.equal(f.root.querySelector('[data-c-select-item]'),null);
  await f.click('selection-mode');await f.select('missing-a');await f.select('missing-b');
  assert.equal(f.root.querySelector('.components-inspector-name h3').textContent,'missing-a.pt');
  assert.deepEqual(f.checked(),['missing-a','missing-b']);assert.equal(f.action('batch-remove-records').disabled,false);
  await f.click('batch-remove-records');const dialog=document.querySelector('dialog');assert.ok(dialog);assert.match(dialog.textContent,/No files are deleted/);assert.equal(dialog.querySelectorAll('.asset-operation-targets li').length,2);
  assert.deepEqual([...dialog.querySelectorAll('.asset-operation-targets strong')].map(element=>element.textContent),['missing-a.pt','missing-b.pt']);
  await f.click('close',{scope:document});assert.equal(document.querySelector('dialog'),null);assert.deepEqual(f.removed(),[]);assert.equal(f.records.size,5);assert.deepEqual(f.checked(),['missing-a','missing-b']);
  await f.click('selection-mode');assert.equal(f.root.querySelector('[data-c-select-item]'),null);
});

test('Components select-loaded cannot batch-remove available, unverified, or remote records',async t=>{
  const f=await setup(t);await f.click('selection-mode');await f.click('select-loaded');
  assert.deepEqual(f.checked(),['available','missing-a','missing-b','offline','remote']);assert.equal(f.action('batch-remove-records').disabled,true);
  await f.click('batch-remove-records');assert.equal(document.querySelector('dialog'),null);assert.deepEqual(f.removed(),[]);
  await f.click('clear-selection');assert.deepEqual(f.checked(),[]);assert.equal(f.action('batch-remove-records').disabled,true);
  await f.select('missing-a');assert.equal(f.action('batch-remove-records').disabled,false);
  for(const id of ['available','offline','remote']){await f.select(id);assert.equal(f.action('batch-remove-records').disabled,true,id);await f.select(id,false);assert.equal(f.action('batch-remove-records').disabled,false);}
  assert.deepEqual(f.removed(),[]);
});

test('Components checkbox, label, name, and row clicks each toggle batch selection once',async t=>{
  const f=await setup(t);await f.click('selection-mode');
  f.checkbox('missing-b').closest('label').click();await flush();assert.deepEqual(f.checked(),['missing-b']);
  f.checkbox('missing-b').click();await flush();assert.deepEqual(f.checked(),[]);
  await f.click('select',{value:'missing-b'});assert.deepEqual(f.checked(),['missing-b']);
  f.root.querySelector('[data-c-row="missing-b"] .components-type').click();await flush();assert.deepEqual(f.checked(),[]);
  assert.equal(f.root.querySelector('.components-inspector-name h3').textContent,'missing-a.pt');assert.deepEqual(f.removed(),[]);
});

test('Components batch confirmation removes only the selected missing records and refreshes visible counts',async t=>{
  const f=await setup(t);await f.click('selection-mode');await f.select('missing-a');await f.select('missing-b');await f.click('batch-remove-records');await f.click('confirm',{scope:document});
  assert.deepEqual(f.removed(),['missing-a','missing-b']);assert.equal(document.querySelector('dialog'),null);assert.deepEqual([...f.records.keys()],['available','offline','remote']);assert.equal(f.root.querySelectorAll('[data-c-row]').length,3);assert.match(f.root.querySelector('.components-pagination').textContent,/3 of 3/);assert.deepEqual(f.checked(),[]);assert.equal(f.action('batch-remove-records').disabled,true);assert.equal(f.toasts.length,1);
});

test('Components partial batch failure keeps failed records selected and retry does not submit successes again',async t=>{
  let attempts=0;const f=await setup(t,{onRemove:({id})=>id==='missing-b'&&++attempts===1?Response.json({error:{message:'The file returned; scan its folder.'}},{status:409}):undefined});
  await f.click('selection-mode');await f.select('missing-a');await f.select('missing-b');await f.click('batch-remove-records');await f.click('confirm',{scope:document});
  assert.deepEqual(f.removed(),['missing-a','missing-b']);assert.equal(f.records.has('missing-a'),false);assert.equal(f.records.has('missing-b'),true);assert.deepEqual(f.checked(),['missing-b']);
  assert.match(document.querySelector('dialog [role="alert"]').textContent,/file returned/);assert.deepEqual([...document.querySelectorAll('.asset-operation-targets strong')].map(element=>element.textContent),['missing-b.pt']);
  await f.click('confirm',{scope:document});assert.deepEqual(f.removed(),['missing-a','missing-b','missing-b']);assert.equal(document.querySelector('dialog'),null);assert.deepEqual(f.checked(),[]);assert.equal(f.records.size,3);
});

test('Components polling preserves checked items and does not move inspector focus',async t=>{
  const f=await setup(t);await f.click('select',{value:'available'});await f.click('selection-mode');await f.select('missing-b');
  await f.runTimer(15000);assert.deepEqual(f.checked(),['missing-b']);assert.equal(f.root.querySelector('.components-inspector-name h3').textContent,'available.pt');assert.equal(f.action('batch-remove-records').disabled,false);
});

test('Components query, filters, sort, and pagination clear checked targets',async t=>{
  const f=await setup(t,{total:70});await f.click('selection-mode');
  const cleared=()=>{assert.deepEqual(f.checked(),[]);assert.equal(f.action('batch-remove-records').disabled,true);};
  await f.select('missing-a');await f.field('query','missing');await f.runTimer(250);cleared();
  for(const[name,value]of [['sourceId','source'],['status','missing'],['sort','recent']]){await f.select('missing-a');await f.field(name,value);cleared();}
  await f.select('missing-a');await f.click('kind',{value:'vae'});cleared();
  await f.select('missing-a');await f.click('next');cleared();
  await f.select('missing-a');await f.click('previous');cleared();
  assert.deepEqual(f.removed(),[]);
});

test('Components ignores a stale list response after confirmed record removal',async t=>{
  const f=await setup(t);await f.click('selection-mode');await f.select('missing-a');await f.click('batch-remove-records');
  let release,held=false;f.setListHandler(({data})=>{if(!held){held=true;return new Promise(resolve=>{release=()=>resolve(Response.json(data));});}return Response.json(data);});
  const pending=f.ui.reload({quiet:true});await flush();assert.ok(release);
  await f.click('confirm',{scope:document});assert.deepEqual(f.removed(),['missing-a']);assert.equal(f.root.querySelector('[data-c-row="missing-a"]'),null);
  release();await pending;await flush();assert.equal(f.root.querySelector('[data-c-row="missing-a"]'),null);assert.deepEqual(f.checked(),[]);assert.equal(f.records.size,4);
});

test('Components unmount closes a batch confirmation without removing anything',async t=>{
  const f=await setup(t);await f.click('selection-mode');await f.select('missing-a');await f.select('missing-b');await f.click('batch-remove-records');f.ui.unmount();assert.equal(document.querySelector('dialog'),null);assert.deepEqual(f.removed(),[]);assert.equal(f.records.size,5);
});
