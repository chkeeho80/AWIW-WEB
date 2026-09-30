import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyWorkspace } from '../src/comfy-workspace.js';
import { createMetadataWorkflowDraft } from '../src/comfy-metadata-workflow.js';
import { setLocale } from '../src/i18n.js';

const flush=async()=>{for(let index=0;index<5;index++)await new Promise(resolve=>setImmediate(resolve));};
const escape=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const environment={id:'local',name:'Local ComfyUI',url:'http://localhost:8188/'};
const draft=()=>createMetadataWorkflowDraft({id:'source-image',file:'Source image.png',width:1024,height:1024,
  metadata:{positive:'Saved local prompt',negative:'Original negative',parameters:[{label:'steps',value:24},{label:'cfg',value:6},{label:'seed',value:42},{label:'sampler',value:'euler'},{label:'scheduler',value:'normal'}],references:[{kind:'checkpoint',name:'Source checkpoint.safetensors'}]},
});

function browser(t,{connected=false,registered=environment}={}){
  const dom=new JSDOM('<!doctype html><main id="workspace-content"><div id="workspace"></div></main>',{url:'http://localhost:4173/#comfy/workspace',pretendToBeVisual:true});
  const keys=['window','document','location','AbortController','CustomEvent','localStorage'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  if(!dom.window.HTMLDialogElement.prototype.showModal)dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  if(!dom.window.HTMLDialogElement.prototype.close)dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  const calls=[],posts=[],frames=[],routes=[],host=dom.window.document.getElementById('workspace');
  const originalCreate=dom.window.document.createElement.bind(dom.window.document);
  dom.window.document.createElement=(tag,...args)=>{
    const element=originalCreate(tag,...args);
    if(tag.toLowerCase()==='iframe'){
      Object.defineProperty(element,'contentWindow',{value:{postMessage(message,origin){posts.push({frame:element,message:structuredClone(message),origin});}}});
      frames.push(element);
    }
    return element;
  };
  let nodeStatus={state:'missing',canInstall:true,runtime:'stopped',loaded:false};
  const workspace=createComfyWorkspace({esc:escape,navigate:(...route)=>routes.push(route),api:async(path,body)=>{
    calls.push({path,body});
    if(path.endsWith('/node-pack'))return nodeStatus;
    if(path==='/system/resources')return {sampledAt:'2026-09-25T00:00:00Z',cpu:{usagePercent:null},memory:null,gpus:[],gpuStatus:'unavailable'};
    if(path.endsWith('/check'))return {...environment,connection:connected?'connected':'offline'};
    assert.fail('Unexpected workspace request: '+path);
  }});
  setLocale('en');
  t.after(()=>{workspace.unmount();dom.window.close();setLocale('en');for(const[key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return {workspace,host,calls,posts,frames,routes,window:dom.window,mount(){workspace.mount(host,{environment:registered});},connect(){connected=true;},disconnect(){connected=false;},setNodeStatus(value){nodeStatus=value;},click(selector){const button=host.querySelector(selector);assert.ok(button,selector);button.click();},
    ready(frame){dom.window.dispatchEvent(new dom.window.MessageEvent('message',{source:frame.contentWindow,origin:new URL(frame.dataset.source).origin,data:{channel:'awiw-comfy-workflow',version:1,type:'ready',sessionId:'native-session'}}));},
  };
}

test('Gallery metadata survives the first workspace mount and stays reviewable while ComfyUI is offline',async t=>{
  const h=browser(t),value=draft();assert.equal(h.workspace.openMetadataWorkflow(value),true);
  h.workspace.unmount();h.mount();await flush();
  const review=h.host.querySelector('.comfy-template-dialog');assert.ok(review?.open,'The incoming draft must show a review even without a running frame');
  assert.match(review.textContent,/Source image\.png/);assert.equal(h.frames.length,0);assert.equal(h.posts.length,0);
  assert.match(review.textContent,/not running or cannot be reached/);
  assert.doesNotMatch(review.textContent,/Failed to fetch/);
  assert.ok(review.querySelector('[data-workflow-template="launcher"]'));
  h.click('[data-workflow-template="launcher"]');await flush();
  assert.deepEqual(h.routes,[['comfy','launcher']]);
  assert.equal(h.workspace.getMetadataWorkflowResume().name,'Source image.png');
  h.workspace.unmount();h.mount();await flush();
  assert.match(h.host.querySelector('.comfy-template-dialog').textContent,/Source image\.png/);
  assert.equal(h.calls.filter(call=>call.path.endsWith('/install')).length,0,'Opening recovery must not install files automatically');
  assert.equal(h.posts.filter(post=>post.message.type==='apply').length,0);
});

test('connection and frame changes only discover the metadata draft and returning after navigation cannot replay it',async t=>{
  const h=browser(t);h.workspace.openMetadataWorkflow(draft());h.mount();await flush();
  h.connect();h.click('[data-canvas="check"]');await flush();assert.equal(h.frames.length,1);
  const frame=h.frames[0];h.ready(frame);frame.dispatchEvent(new h.window.Event('load'));await flush();
  assert.ok(h.posts.some(post=>post.message.channel==='awiw-comfy-workflow'&&post.message.type==='discover'));
  assert.equal(h.posts.filter(post=>post.message.type==='apply').length,0,'A restored connection cannot create a graph without review');
  h.workspace.unmount();const requests=h.posts.filter(post=>post.message.channel==='awiw-comfy-workflow').length;
  h.mount();await flush();h.ready(frame);frame.dispatchEvent(new h.window.Event('load'));await flush();
  assert.equal(h.host.querySelector('.comfy-template-dialog'),null,'Leaving the mounted review clears the pending Gallery draft');
  assert.equal(h.posts.filter(post=>post.message.channel==='awiw-comfy-workflow').length,requests);
  assert.equal(h.posts.filter(post=>post.message.type==='apply').length,0);
});

test('a retained canvas cannot bypass a fresh offline check when metadata is opened',async t=>{
  const h=browser(t,{connected:true});h.mount();await flush();
  const frame=h.frames[0];assert.ok(frame);h.workspace.unmount();h.disconnect();
  h.workspace.openMetadataWorkflow(draft());h.mount();await flush();
  assert.equal(h.frames.length,1,'Keep the existing canvas and unsaved workflow');
  assert.match(h.host.querySelector('.comfy-template-dialog').textContent,/not running or cannot be reached/);
  assert.equal(h.posts.filter(post=>post.message.channel==='awiw-comfy-workflow').length,0,'No native request goes through the retained but offline frame');
  h.click('[data-workflow-template="launcher"]');h.workspace.unmount();
  h.connect();h.mount();await flush();h.ready(frame);await flush();
  assert.ok(h.posts.some(post=>post.message.channel==='awiw-comfy-workflow'&&post.message.type==='discover'));
  assert.equal(h.posts.filter(post=>post.message.type==='apply').length,0);
  assert.match(h.host.querySelector('.comfy-template-dialog').textContent,/Source image\.png/);
});
