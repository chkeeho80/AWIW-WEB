import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createComfy} from '../src/comfy.js';
import {describeHubBundle} from '../backend/comfy-model-hub-status.mjs';

const flush=async()=>{for(let i=0;i<8;i++)await new Promise(resolve=>setImmediate(resolve));};
const bundle={id:'anima',name:'Anima',components:[{id:'model',label:'Diffusion model',role:'diffusion_models',required:true,defaultVariantId:'bf16',variants:[{id:'bf16',filename:'anima-base-v1.0.safetensors',status:'present',sizeBytes:123,installedPaths:['D:\\models\\diffusion_models\\anima-base-v1.0.safetensors'],matches:[{path:'D:\\models\\diffusion_models\\anima-base-v1.0.safetensors',match:'filename',configured:true}],destinations:[{id:'d',path:'D:\\models\\diffusion_models'}]}]}]};

for(const registered of [true,false])test(`Model Hub shell honors the execution environment handoff (${registered?'registered':'removed'}) without selecting another installation`,async t=>{
 const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#comfy/model-hub?environmentId=running&bundle=ace-step-1.5&returnTo=composer%2Fmusic',pretendToBeVisual:true});
 const keys=['window','document','location','AbortController','CustomEvent','localStorage','fetch'],saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
 for(const key of keys)if(key!=='fetch')Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
 const mounts=[],calls=[];globalThis.fetch=async url=>{calls.push(url);if(url==='/api/comfy/environments')return Response.json({items:[{id:'default',name:'Default installation',defaultForNewWork:true},...(registered?[{id:'running',name:'Running installation'}]:[])]});return Response.json({error:{message:'Not used in this fixture'}},{status:404});};
 const stub={mount(){},unmount(){}},hub={mount(host,options){mounts.push(options);},unmount(){}},ui=createComfy({components:{workspace:stub,launcher:stub,manager:stub,terminal:stub,modelHub:hub}});
 t.after(()=>{ui.unmount();dom.window.close();for(const[key,descriptor]of Object.entries(saved))descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
 const host=document.querySelector('main');ui.mount(host,'model-hub');await flush();
 if(registered){assert.equal(mounts.length,1);assert.equal(mounts[0].environmentId,'running');assert.deepEqual(mounts[0].target,{environmentId:'running',bundleId:'ace-step-1.5',returnTo:'composer/music'});}
 else{assert.equal(mounts.length,0);assert.match(host.textContent,/no longer registered/);assert.equal(host.querySelector('[data-hub-return]').getAttribute('href'),'#composer/music');}
 assert.ok(calls.every(url=>url==='/api/comfy/environments'||url==='/api/comfy/setup/managed'));
});

test('real Comfy shell sends Hub Check existing files through its POST wrapper and displays response',async t=>{
  const dom=new JSDOM('<main></main>',{url:'http://localhost:4173/#comfy/model-hub',pretendToBeVisual:true});
  const keys=['window','document','location','AbortController','CustomEvent','localStorage','fetch'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)if(key!=='fetch')Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  const calls=[];
  globalThis.fetch=async(url,options={})=>{
    calls.push({url,options});
    if(url==='/api/comfy/environments')return{ok:true,json:async()=>({items:[{id:'one',name:'MyComfyUI',url:'http://localhost:8188/',connection:'disconnected'}]})};
    if(url==='/api/comfy/model-hub?environmentId=one')return{ok:true,json:async()=>({bundles:[describeHubBundle(structuredClone(bundle))],inventory:{folders:[]},jobs:[]})};
    if(url==='/api/comfy/model-hub/inventory/check'){
      const checked=structuredClone(bundle);checked.components[0].variants[0].status='verified';checked.components[0].variants[0].matches[0].match='sha256';
      return{ok:true,json:async()=>({bundle:describeHubBundle(checked),inventory:{folders:[]}})};
    }
    if(url==='/api/comfy/model-hub/jobs')return{ok:true,json:async()=>({jobs:[]})};
    assert.fail('Unexpected fetch '+url);
  };
  const stub={mount(){},unmount(){}};
  const ui=createComfy({components:{workspace:stub,launcher:stub,manager:stub,terminal:stub}});
  t.after(()=>{ui.unmount();dom.window.close();for(const[key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  const host=document.querySelector('main');ui.mount(host,'model-hub');await flush();
  const button=host.querySelector('[data-model-hub="check-existing"]');assert.ok(button);assert.equal(button.disabled,false);button.click();await flush();
  const request=calls.find(call=>call.url==='/api/comfy/model-hub/inventory/check');assert.ok(request,'Check must reach the real Comfy POST wrapper');assert.equal(request.options.method,'POST');assert.equal(request.options.headers['X-AWIW-Request'],'1');assert.equal(request.options.signal.aborted,false);assert.deepEqual(JSON.parse(request.options.body),{environmentId:'one',bundleId:'anima',files:[{componentId:'model',variantId:'bf16'}]});
  assert.match(host.textContent,/Same SHA256 · available to ComfyUI/);assert.match(host.textContent,/File check complete/);
});
