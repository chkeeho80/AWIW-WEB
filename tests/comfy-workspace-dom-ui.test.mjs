import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createComfyWorkspace} from '../src/comfy-workspace.js';
import {setLocale} from '../src/i18n.js';

const settle=async()=>{for(let n=0;n<3;n++)await new Promise(resolve=>setImmediate(resolve));};
const environment={id:'one',url:'http://127.0.0.1:8188/'};
const nodeStatus=()=>({state:'update-available',canInstall:false,canUpdate:false,runtime:'running',loaded:true,installedVersion:'0.1.0',bundleVersion:'0.2.0',targetPath:'C:\\ComfyUI\\custom_nodes\\Anythingwhatiwant'});

function setup(t,{getNodeStatus=async()=>nodeStatus(),getValidation=async()=>({valid:true,nodeCount:1,errors:[],warnings:[]})}={}){
  // A real DOM detaches old children and aborts their listeners on navigation;
  // a static fake isConnected flag cannot exercise that lifecycle.
  const dom=new JSDOM('<main id="workspace-content"><div data-workspace-host></div></main>',{url:'http://127.0.0.1:4173/#comfy/workspace',pretendToBeVisual:true});
  const keys=['window','document','location','AbortController','CustomEvent','setInterval','clearInterval'];
  const saved=new Map(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.slice(0,5))Object.defineProperty(globalThis,key,{configurable:true,value:dom.window[key]});
  const intervals=new Map();let sequence=0;
  globalThis.setInterval=(callback,ms)=>{intervals.set(++sequence,{callback,ms});return sequence;};
  globalThis.clearInterval=id=>intervals.delete(id);
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
  dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
  setLocale('en');
  const requests=[];
  const workspace=createComfyWorkspace({esc:String,api:async(path,body)=>{
    requests.push({path,body});
    if(path.endsWith('/node-pack'))return getNodeStatus();
    if(path.endsWith('/validate-workflow'))return getValidation();
    if(path.endsWith('/check'))return{connection:'connected'};
    throw new Error(`Unexpected request: ${path}`);
  }});
  const container=()=>document.querySelector('#workspace-content');
  const mount=()=>{const host=container().querySelector('[data-workspace-host]');workspace.mount(host,{environment});return host;};
  t.after(()=>{workspace.unmount();setLocale('en');dom.window.close();for(const[key,value]of saved)value?Object.defineProperty(globalThis,key,value):delete globalThis[key];});
  return{workspace,requests,intervals,container,mount,dialog:()=>document.querySelector('.comfy-node-pack-dialog'),navigateAway(){workspace.unmount();container().innerHTML='<section>Assets</section>';container().innerHTML='<section>Prompts</section>';container().innerHTML='<div data-workspace-host></div>';}};
}

test('node management opens on a fresh DOM host after Assets and Prompts navigation',async t=>{
  const x=setup(t),first=x.mount();await settle();
  const frame=document.querySelector('iframe');assert.ok(frame);
  const firstButton=first.querySelector('[data-canvas="nodes"]');
  assert.match(firstButton.textContent,/update available/i);
  firstButton.click();await settle();assert.equal(x.dialog()?.open,true);
  x.navigateAway();assert.equal(first.isConnected,false);assert.equal(x.dialog(),null);
  const next=x.mount();await settle();
  assert.notEqual(next,first);assert.equal(document.querySelector('iframe'),frame);
  const nextButton=next.querySelector('[data-canvas="nodes"]');assert.match(nextButton.textContent,/update available/i);
  nextButton.querySelector('span').click();await settle();
  assert.equal(x.dialog()?.open,true);assert.ok(next.contains(x.dialog()));
  assert.equal(document.querySelectorAll('.comfy-node-pack-dialog').length,1);
  x.dialog().querySelector('[data-node-pack="close"]').click();assert.equal(x.dialog(),null);
  const count=x.requests.length;firstButton.click();await settle();
  assert.equal(x.dialog(),null);assert.equal(x.requests.length,count,'detached host cannot issue another request');
  nextButton.click();await settle();assert.equal(x.dialog()?.open,true);
  assert.ok(x.requests.every(request=>!request.path.endsWith('/install')&&!request.path.endsWith('/update')));
});

test('late node status from the old host cannot overwrite a remounted workspace',async t=>{
  let resolveOld,calls=0;
  const x=setup(t,{getNodeStatus:()=>++calls===1?new Promise(resolve=>{resolveOld=resolve;}):Promise.resolve(nodeStatus())});
  x.mount();await settle();x.navigateAway();const current=x.mount();await settle();
  resolveOld({state:'missing',canInstall:true,runtime:'stopped',loaded:false});await settle();
  const trigger=current.querySelector('[data-canvas="nodes"]');assert.match(trigger.textContent,/update available/i);
  trigger.click();await settle();assert.equal(x.dialog()?.open,true);
  assert.match(x.dialog().textContent,/0\.1\.0/);assert.equal(x.dialog().querySelector('[data-node-pack="install"]'),null);
  x.workspace.unmount();assert.equal(x.dialog(),null);assert.equal(x.intervals.size,0);
});

test('workspace keeps execution progress and its timer without a second resource monitor or sensor poller',async t=>{
  const x=setup(t),host=x.mount();await settle();
  const frame=document.querySelector('iframe'),timer=host.querySelector('[role="timer"]');
  assert.ok(timer);assert.equal(timer.querySelector('[data-execution-time]').textContent,'');
  assert.equal(timer.hidden,true);assert.equal(host.querySelector('[data-canvas-timer]').hidden,true);
  assert.equal(host.querySelectorAll('[role="progressbar"]').length,2);
  assert.equal(host.querySelector('.comfy-resource-monitor'),null);
  assert.ok(![...x.intervals.values()].some(({ms})=>ms===2000));
  for(const interval of [...x.intervals.values()])interval.callback();
  await settle();
  assert.equal(x.requests.filter(request=>request.path==='/system/resources').length,0);
  assert.ok(x.requests.filter(request=>request.path.endsWith('/check')).length>=2);
  assert.equal(host.querySelector('[role="timer"]'),timer);
  assert.equal(document.querySelector('iframe'),frame);
  x.navigateAway();const next=x.mount();await settle();
  assert.ok(next.querySelector('[role="timer"]'));
  assert.equal(next.querySelectorAll('[role="progressbar"]').length,2);
  assert.equal(document.querySelector('iframe'),frame);
  assert.equal(x.requests.filter(request=>request.path==='/system/resources').length,0);
});

test('workflow inspection opens from the toolbar without importing, saving, submitting or replacing the native canvas',async t=>{
  const x=setup(t),host=x.mount();await settle();const frame=document.querySelector('iframe');
  host.querySelector('[data-canvas="workflow-check"]').click();
  const dialog=host.querySelector('.comfy-workflow-check-dialog');assert.equal(dialog.open,true);
  const json=dialog.querySelector('textarea');json.value='{"1":{"class_type":"PreviewImage","inputs":{}}}';
  json.dispatchEvent(new window.Event('input'));dialog.querySelector('[data-workflow-check-run]').click();await settle();
  assert.match(dialog.querySelector('[data-workflow-check-result]').textContent,/No structural errors/);
  assert.equal(document.querySelector('iframe'),frame);
  assert.equal(x.requests.filter(request=>request.path.endsWith('/validate-workflow')).length,1);
  assert.ok(x.requests.every(request=>['/check','/node-pack','/validate-workflow'].some(suffix=>request.path.endsWith(suffix))));
  x.navigateAway();assert.equal(document.querySelector('.comfy-workflow-check-dialog'),null);x.mount();await settle();
  assert.equal(document.querySelector('iframe'),frame);
});
