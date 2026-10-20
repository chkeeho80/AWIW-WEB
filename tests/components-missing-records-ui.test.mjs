import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createComponents} from '../src/components.js';
import {setLocale} from '../src/i18n.js';

async function flush(){for(let i=0;i<8;i++)await tick();}
async function setup(t,{onRemove}={}){
  const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#assets/components',pretendToBeVisual:true});
  const keys=['window','document','localStorage','AbortController','CustomEvent','fetch','setTimeout','clearTimeout'],saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of ['window','document','localStorage','AbortController','CustomEvent'])Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  let nextTimer=0;const timers=new Map();globalThis.setTimeout=(fn,ms)=>{const id=++nextTimer;timers.set(id,{fn,ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
  const source={id:'source',name:'Models',path:'D:/models',status:'ready'},records=new Map();
  for(const[id,availability]of [['missing-component','missing'],['available-component','available'],['offline-component','unverified']])records.set(id,{id,sourceId:source.id,name:id,file:id+'.pt',path:'D:/models/vae/'+id+'.pt',componentKind:'vae',availability,hashStatus:'idle',sizeBytes:1024});
  const calls=[],toasts=[];
  globalThis.fetch=async(url,options={})=>{
    const parsed=new URL(url,'http://localhost:4173'),call={path:parsed.pathname,method:options.method||'GET',body:options.body?JSON.parse(options.body):undefined};calls.push(call);
    if(call.path==='/api/components')return Response.json({items:[...records.values()],sources:[source],total:records.size,facets:{kinds:[{id:'vae',count:records.size}]},job:null});
    const match=call.path.match(/^\/api\/models\/([^/]+)\/record$/);
    if(match){assert.equal(call.method,'DELETE');assert.equal(options.headers['X-AWIW-Request'],'1');assert.deepEqual(call.body,{});const id=decodeURIComponent(match[1]);if(onRemove){const result=await onRemove({id,records});if(result)return result;}records.delete(id);return Response.json({removed:true,id});}
    assert.fail('Unexpected Components request '+call.method+' '+url);
  };
  setLocale('en');const root=dom.window.document.querySelector('main'),ui=createComponents({toast:message=>toasts.push(message)});root.innerHTML=ui.render();ui.mount(root);await flush();
  t.after(()=>{ui.unmount();setLocale('en');dom.window.close();for(const[key,descriptor]of saved)descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
  const click=async(action,{scope=root,value}={})=>{const button=[...scope.querySelectorAll('[data-c-action="'+action+'"],[data-record-action="'+action+'"]')].find(button=>value===undefined||button.dataset.value===value);assert.ok(button,action);button.click();await flush();};
  return{dom,root,ui,calls,toasts,records,click};
}

test('Components exposes record-only cleanup for a missing item and cancellation does not mutate records',async t=>{
  const f=await setup(t);assert.ok(f.root.querySelector('[data-c-action="remove-record"]'));assert.ok(f.root.querySelector('[data-c-action="open"]'));assert.equal(f.root.querySelector('[data-c-action="files"]').disabled,true);
  await f.click('remove-record');assert.match(document.querySelector('dialog').textContent,/No files are deleted/);assert.equal(f.calls.filter(call=>call.method!=='GET').length,0);
  await f.click('close',{scope:document});assert.equal(document.querySelector('dialog'),null);assert.equal(f.records.size,3);assert.ok(f.calls.every(call=>call.method==='GET'));
});

test('Components uses shared protected model record removal, refreshes counts and removes only the confirmed selection',async t=>{
  const f=await setup(t);await f.click('remove-record');await f.click('confirm',{scope:document});
  assert.equal(document.querySelector('dialog'),null);assert.equal(f.records.has('missing-component'),false);assert.equal(f.records.size,2);assert.equal(f.root.querySelector('[data-c-row="missing-component"]'),null);assert.equal(f.root.querySelectorAll('[data-c-row]').length,2);assert.match(f.root.querySelector('.components-pagination').textContent,/2 of 2/);
  assert.deepEqual(f.calls.filter(call=>call.method!=='GET'),[{path:'/api/models/missing-component/record',method:'DELETE',body:{}}]);assert.equal(f.toasts.length,1);assert.equal(f.root.querySelector('[data-c-action="select"][aria-pressed="true"]').dataset.value,'available-component');
});

test('Components retains the selected record and shows a server refusal, while available and offline items never offer cleanup',async t=>{
  const f=await setup(t,{onRemove:()=>Response.json({error:{message:'The model file exists again. Scan its folder.'}},{status:409})});
  await f.click('remove-record');await f.click('confirm',{scope:document});assert.match(document.querySelector('dialog [role="alert"]').textContent,/exists again/);assert.equal(f.records.size,3);assert.equal(f.root.querySelector('[data-c-action="select"][aria-pressed="true"]').dataset.value,'missing-component');
  await f.click('close',{scope:document});
  for(const id of ['available-component','offline-component']){await f.click('select',{value:id});assert.equal(f.root.querySelector('[data-c-action="remove-record"]'),null);}
  assert.equal(f.calls.filter(call=>call.method==='DELETE').length,1);
});

test('Components unmount closes record confirmation without issuing a removal request',async t=>{
  const f=await setup(t);await f.click('remove-record');f.ui.unmount();assert.equal(document.querySelector('dialog'),null);assert.equal(f.records.size,3);assert.ok(f.calls.every(call=>call.method==='GET'));
});
