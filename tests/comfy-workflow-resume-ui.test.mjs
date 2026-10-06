import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfy } from '../src/comfy.js';
import { setLocale } from '../src/i18n.js';

const flush=async()=>{for(let i=0;i<5;i++)await new Promise(resolve=>setImmediate(resolve));};
const env={id:'one',name:'Local ComfyUI',url:'http://localhost:8188/',connection:'disconnected'};
function fixture(t,{locale='en',destination='launcher',leaf='launcher'}={}) {
  const dom=new JSDOM('<main id="comfy"></main>',{url:'http://localhost:4173/#comfy/launcher'});
  const keys=['window','document','location','AbortController','CustomEvent','localStorage','fetch'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)if(key!=='fetch')Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  let connected=false,pending={name:'Source <image>.jpg',environmentId:'one',destination},cleared=0,launcherMounts=0;
  const calls=[],routes=[],host=dom.window.document.querySelector('main');
  globalThis.fetch=async(url,options={})=>{
    calls.push({url,options});
    if(url==='/api/comfy/environments')return {ok:true,json:async()=>({items:[env,{...env,id:'two',name:'Second ComfyUI',url:'http://localhost:8189/'}]})};
    if(url==='/api/comfy/setup/managed')return {ok:true,json:async()=>({builtin:null})};
    if(url==='/api/comfy/environments/one/check')return {ok:true,json:async()=>({...env,connection:connected?'connected':'disconnected'})};
    assert.fail('Unexpected request: '+url);
  };
  const workspace={mount(){},unmount(){},getMetadataWorkflowResume:()=>pending,clearMetadataWorkflowResume(){pending=null;cleared++;}};
  const comfy=createComfy({navigate:(...route)=>routes.push(route),components:{workspace,launcher:{mount(slot,{renderEnvironment}){launcherMounts++;slot.innerHTML=renderEnvironment();},unmount(){}},modelHub:{mount(){},unmount(){}},manager:{mount(){},unmount(){}}}});
  setLocale(locale);comfy.mount(host,leaf);
  t.after(()=>{comfy.unmount();dom.window.close();setLocale('en');for(const[key,value]of Object.entries(saved)){if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];}});
  return {comfy,host,calls,routes,get cleared(){return cleared;},get launcherMounts(){return launcherMounts;},connect(){connected=true;},
    click(action){const element=host.querySelector(`[data-comfy="${action}"]`);assert.ok(element,action);element.click();},
    select(value){const select=host.querySelector('[data-comfy-env]');select.value=value;select.dispatchEvent(new dom.window.Event('change',{bubbles:true}));},
  };
}

test('Launcher retains source, enables continuation after connection check, and never launches or resumes automatically',async t=>{
  const f=fixture(t);await flush();
  const banner=()=>f.host.querySelector('.comfy-metadata-resume');
  assert.match(banner().textContent,/Source <image>\.jpg/);assert.equal(banner().querySelector('image'),null);
  assert.match(banner().textContent,/Start ComfyUI below/);
  assert.equal(f.host.querySelector('[data-comfy="resume-metadata"]').disabled,true);
  assert.equal(f.routes.length,0);assert.deepEqual(f.calls.map(call=>call.url),['/api/comfy/environments','/api/comfy/setup/managed']);
  assert.ok(f.calls.every(call=>call.options.method==='GET'));
  const mounts=f.launcherMounts;f.connect();f.click('check');await flush();
  assert.equal(f.launcherMounts,mounts,'Connection updates must not remount Launcher or replace its log pane');
  assert.match(banner().textContent,/ComfyUI is connected/);
  assert.equal(f.host.querySelector('[data-comfy="resume-metadata"]').disabled,false);
  assert.equal(f.routes.length,0);
  f.click('resume-metadata');assert.deepEqual(f.routes,[['comfy','workspace']]);
  assert.equal(f.calls.some(call=>call.url.includes('/runtime/start')),false);
});

test('dismissing pending workflow clears the banner without remounting Launcher',async t=>{
  const f=fixture(t);await flush();const mounts=f.launcherMounts;
  f.click('cancel-metadata');assert.equal(f.cleared,1);assert.equal(f.host.querySelector('.comfy-metadata-resume'),null);
  assert.equal(f.launcherMounts,mounts);assert.equal(f.routes.length,0);
});

test('selecting another installation does not carry a workflow intended for the original environment',async t=>{
  const f=fixture(t);await flush();f.select('two');await flush();
  assert.equal(f.cleared,1);assert.equal(f.host.querySelector('.comfy-metadata-resume'),null);
  f.select('one');assert.equal(f.host.querySelector('.comfy-metadata-resume'),null);
});

test('Korean Launcher explains how to continue the pending image workflow',async t=>{
  const f=fixture(t,{locale:'ko'});await flush();
  assert.match(f.host.querySelector('.comfy-metadata-resume').textContent,/워크플로 계속 만들기/);
  assert.match(f.host.querySelector('.comfy-metadata-resume').textContent,/아래에서 ComfyUI를 실행/);
});

for(const [destination,leaf]of [['models','model-hub'],['updates','updates']])test(`${leaf} returns to the preserved workflow even when ComfyUI is stopped`,async t=>{
  const f=fixture(t,{destination,leaf});await flush();assert.match(f.host.querySelector('.comfy-metadata-resume').textContent,/Your workflow selections are kept/);assert.equal(f.host.querySelector('[data-comfy="resume-metadata"]').disabled,false);assert.deepEqual(f.calls.map(call=>call.url),['/api/comfy/environments','/api/comfy/setup/managed']);assert.ok(f.calls.every(call=>call.options.method==='GET'));f.click('resume-metadata');assert.deepEqual(f.routes,[['comfy','workspace']]);assert.equal(f.calls.some(call=>call.url.includes('/runtime/start')),false);
});
