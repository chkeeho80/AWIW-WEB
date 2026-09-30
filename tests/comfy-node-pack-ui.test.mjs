import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyNodePack } from '../src/comfy-node-pack.js';
import { setLocale } from '../src/i18n.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const flush=async()=>{await tick();await tick();};
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const status=(patch={})=>({state:'missing',targetPath:'C:\\ComfyUI\\custom_nodes\\Anythingwhatiwant',bundleVersion:'1.0.0',bundleId:'awiw-nodes-v1',canInstall:true,runtime:'stopped',loaded:false,...patch});

function browser(t,{environment={id:'env-one',name:'ComfyUI'},apiOverride,loadGuide}={}){
  const dom=new JSDOM('<!doctype html><button id="opener">AWIW nodes</button><div id="host"></div>',{url:'http://localhost:4173/#comfy/workspace'});
  const keys=['window','document','localStorage','AbortController','CustomEvent'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys)Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  setLocale('en');
  const calls=[],updates=[],toasts=[],launchers=[],reloads=[],guides=[];
  const api=apiOverride||((path,body)=>new Promise((resolve,reject)=>calls.push({path,body,resolve,reject})));
  const controller=createComfyNodePack({api,esc,onStatus:value=>updates.push(value),toast:value=>toasts.push(value),onLauncher:value=>launchers.push(value),onReload:()=>reloads.push(true),loadGuide:loadGuide||(async()=>({createComfyNodeGuide:()=>({open:()=>guides.push('open'),close:()=>guides.push('close')})}))});
  const h={controller,calls,updates,toasts,launchers,reloads,guides,window:dom.window,host:dom.window.document.getElementById('host'),
    button:action=>h.host.querySelector(`[data-node-pack="${action}"]`),
    click(action){const button=h.button(action);assert.ok(button,`Expected ${action}`);button.click();},
    reply(data,index=calls.length-1){calls[index].resolve(data);},
    reject(message,index=calls.length-1){calls[index].reject(new Error(message));},
  };
  controller.mount(h.host,{environment});
  t.after(()=>{controller.unmount();setLocale('en');dom.window.close();for(const[key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return h;
}
async function opened(t,data=status()){
  const h=browser(t);h.window.document.getElementById('opener').focus();h.controller.open();await flush();
  assert.equal(h.calls.length,1);h.reply(data);await flush();return h;
}

test('missing nodes offer explicit installation in the selected stopped ComfyUI',async t=>{
  const h=await opened(t);
  assert.equal(h.calls[0].path,'/environments/env-one/node-pack');assert.equal(h.calls[0].body,undefined);
  assert.match(h.host.textContent,/not installed/);assert.match(h.host.textContent,/custom_nodes/);
  assert.match(h.host.textContent,/1\.0\.0/);assert.equal(h.button('install').disabled,false);
  assert.equal(h.calls.length,1);assert.equal(h.toasts.length,0);
  h.click('close');assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.window.document.activeElement.id,'opener');
});

for(const runtime of ['running','unknown'])test(`${runtime} ComfyUI cannot install and points to Launcher`,async t=>{
  const h=await opened(t,status({runtime,canInstall:false}));
  assert.equal(h.button('install').disabled,true);h.click('install');await flush();assert.equal(h.calls.length,1);
  assert.match(h.host.textContent,runtime==='running'?/Stop this ComfyUI/:/running state could not be confirmed/);
  h.click('launcher');assert.equal(h.launchers[0].id,'env-one');assert.equal(h.host.querySelector('dialog'),null);
});

test('inconsistent installation eligibility never enables installation while running',async t=>{
  const h=await opened(t,status({runtime:'running',canInstall:true}));assert.equal(h.button('install').disabled,true);
  h.click('install');await flush();assert.equal(h.calls.length,1);
});

test('installation posts once, remains open, and guides the user to load the nodes',async t=>{
  const h=await opened(t);h.click('install');h.click('install');await flush();
  assert.equal(h.calls.length,2);assert.equal(h.calls[1].path,'/environments/env-one/node-pack/install');assert.deepEqual(h.calls[1].body,{});
  assert.equal(h.button('install').disabled,true);assert.equal(h.button('close').disabled,true);assert.equal(h.controller.status.installing,true);
  h.reply(status({state:'installed',canInstall:false}));await flush();
  assert.ok(h.host.querySelector('dialog[open]'));assert.equal(h.button('install'),null);assert.equal(h.toasts.length,1);
  assert.match(h.host.textContent,/Start ComfyUI in Launcher/);assert.equal(h.controller.status.loaded,false);
  assert.equal(h.launchers.length,0);assert.equal(h.reloads.length,0);assert.equal(h.calls.length,2);
});

test('existing user node folder is never offered replacement',async t=>{
  const h=await opened(t,status({state:'existing',canInstall:false,runtime:'running',loaded:false}));
  assert.equal(h.button('install'),null);assert.match(h.host.textContent,/will not be overwritten/);
  assert.equal(h.calls.length,1);
});

for(const state of ['installed','existing','update-available'])test(`${state} and loaded nodes allow workflows after a fresh check`,async t=>{
  const h=browser(t);await flush();h.reply(status({state,canInstall:false,runtime:'running',loaded:true}));await flush();
  const ready=h.controller.ensureReady();await flush();assert.equal(h.calls.length,2);
  h.reply(status({state,canInstall:false,runtime:'running',loaded:true}));assert.equal(await ready,true);
  assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.calls.every(call=>call.body===undefined),true);
});

test('unloaded node files open guidance instead of allowing workflow creation',async t=>{
  const h=browser(t);const ready=h.controller.ensureReady();await flush();
  h.reply(status({state:'installed',canInstall:false,runtime:'running',loaded:false}));assert.equal(await ready,false);
  assert.ok(h.host.querySelector('dialog[open]'));assert.match(h.host.textContent,/Restart ComfyUI/);
  assert.equal(h.button('install'),null);
});

for(const state of ['installed','existing'])test(`${state} with unknown loading status does not claim a restart is required`,async t=>{
  const h=await opened(t,status({state,canInstall:false,runtime:'running',loaded:null}));
  assert.match(h.host.textContent,/could not be confirmed/);assert.doesNotMatch(h.host.textContent,/Restart ComfyUI/);
  assert.equal(h.button('install'),null);assert.ok(h.button('launcher'));
});

test('an existing node folder in stopped ComfyUI explains start instead of restart',async t=>{
  const h=await opened(t,status({state:'existing',canInstall:false,runtime:'stopped',loaded:false}));
  assert.match(h.host.textContent,/Start ComfyUI in Launcher/);assert.doesNotMatch(h.host.textContent,/Restart ComfyUI/);assert.equal(h.button('install'),null);
});

test('a stopped runtime cannot be ready even when a stale response claims nodes are loaded',async t=>{
  const h=browser(t);const ready=h.controller.ensureReady();await flush();
  h.reply(status({state:'installed',canInstall:false,runtime:'stopped',loaded:true}));assert.equal(await ready,false);
  assert.match(h.host.textContent,/Start ComfyUI in Launcher/);assert.equal(h.button('reload'),null);
});

test('missing workflow dependency opens the installation action without starting it',async t=>{
  const h=browser(t);const ready=h.controller.ensureReady();await flush();h.reply(status());assert.equal(await ready,false);
  assert.equal(h.button('install').disabled,false);assert.equal(h.calls.length,1);
});

test('ready dialog permits a deliberate canvas reload',async t=>{
  const h=await opened(t,status({state:'installed',canInstall:false,runtime:'running',loaded:true}));
  h.click('reload');assert.equal(h.reloads.length,1);assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.calls.length,1);
});

test('network failures discard stale install eligibility and retain actual escaped error detail',async t=>{
  const h=await opened(t);h.click('refresh');await flush();h.reject('<script>network failed</script>');await flush();
  assert.equal(h.controller.status.state,'unknown');assert.equal(h.button('install'),null);
  assert.match(h.host.querySelector('[role="alert"]').textContent,/Could not check AWIW nodes/);
  assert.match(h.host.textContent,/<script>network failed<\/script>/);assert.equal(h.host.querySelector('script'),null);
});

test('failed install requires checking status again and cannot blindly retry',async t=>{
  const h=await opened(t);h.click('install');await flush();h.reject('ComfyUI started during installation');await flush();
  assert.equal(h.button('install'),null);assert.equal(h.controller.status.state,'unknown');assert.equal(h.toasts.length,0);
  assert.match(h.host.textContent,/ComfyUI started during installation/);
  h.click('refresh');await flush();h.reply(status({runtime:'running',canInstall:false}));await flush();
  assert.equal(h.button('install').disabled,true);
});

test('switching environments ignores late install completion and never reopens the old dialog',async t=>{
  const h=await opened(t);h.click('install');await flush();
  h.controller.setEnvironment({id:'env-two',name:'Other Comfy'});await flush();assert.equal(h.calls[2].path,'/environments/env-two/node-pack');
  h.reply(status({state:'installed',canInstall:false}),1);await flush();assert.equal(h.toasts.length,0);assert.equal(h.host.querySelector('dialog'),null);
  h.reply(status({targetPath:'D:\\Comfy\\custom_nodes\\Anythingwhatiwant'}),2);await flush();
  assert.equal(h.controller.status.targetPath,'D:\\Comfy\\custom_nodes\\Anythingwhatiwant');assert.equal(h.controller.status.state,'missing');
});

test('a stale readiness check never opens a dialog for the next environment',async t=>{
  const h=browser(t);const ready=h.controller.ensureReady();await flush();h.controller.setEnvironment({id:'env-two'});await flush();
  h.reply(status(),0);assert.equal(await ready,false);assert.equal(h.host.querySelector('dialog'),null);
  h.reply(status({state:'existing',canInstall:false,runtime:'running',loaded:true}),1);await flush();assert.equal(h.controller.status.state,'existing');
});

test('closing during a check and unmounting never reopens the dialog on completion',async t=>{
  const h=browser(t);h.controller.open();await flush();h.click('close');h.reply(status());await flush();assert.equal(h.host.querySelector('dialog'),null);
  h.controller.open();await flush();h.controller.unmount();h.reply(status({state:'installed',canInstall:false}));await flush();
  assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.toasts.length,0);
});

test('an unavailable bundle explains why and does not offer installation',async t=>{
  const h=await opened(t,status({state:'unavailable',canInstall:false,reason:'Bundled files are missing.'}));
  assert.equal(h.button('install'),null);assert.match(h.host.textContent,/Bundled files are missing/);
});

for(const patch of [{state:'ready'},{runtime:'maybe'},{canInstall:'true'},{loaded:'true'},{targetPath:{bad:true}}])test(`malformed status ${JSON.stringify(patch)} cannot permit installation`,async t=>{
  const h=await opened(t,status(patch));assert.equal(h.controller.status.state,'unknown');assert.equal(h.button('install'),null);assert.ok(h.host.querySelector('[role="alert"]'));
});

test('no registered environment performs no requests and explains registration',async t=>{
  const h=browser(t,{environment:null});h.controller.open();await flush();assert.equal(h.calls.length,0);
  assert.match(h.host.textContent,/Register and select/);assert.equal(h.button('refresh').disabled,true);assert.equal(await h.controller.ensureReady(),false);
});

test('synchronously throwing API can be checked again after failure',async t=>{
  let calls=0;const h=browser(t,{apiOverride:()=>{calls++;throw new Error('Offline');}});h.controller.open();await flush();
  assert.equal(h.controller.status.checking,false);assert.equal(calls,1);await h.controller.refresh();assert.equal(calls,2);
});

const updateStatus=(patch={})=>status({state:'update-available',canInstall:false,canUpdate:true,installedVersion:'1.0.0',bundleVersion:'1.1.0',...patch});
const updateReview=(patch={})=>({reviewId:'review-123',expiresAt:'2099-01-01T00:00:00Z',fromVersion:'1.0.0',toVersion:'1.1.0',targetPath:'C:\\ComfyUI\\custom_nodes\\Anythingwhatiwant',backupRoot:'C:\\ComfyUI\\.awiw-node-backups',changedFiles:['nodes/model.py','web/studio.js'],addedFiles:['nodes/new.py'],removedFiles:['old.py'],preservedFiles:['user/prompts.json'],...patch});

test('update review displays versions, file counts, paths and backup without applying anything',async t=>{
 const h=await opened(t,updateStatus());assert.equal(h.button('install'),null);assert.ok(h.button('preview'));assert.equal(h.button('update'),null);h.click('preview');await flush();assert.equal(h.calls[1].path,'/environments/env-one/node-pack/update/preview');assert.deepEqual(h.calls[1].body,{});h.reply(updateReview());await flush();
 assert.match(h.host.textContent,/1\.0\.0 → 1\.1\.0/);assert.match(h.host.textContent,/\.awiw-node-backups/);assert.match(h.host.textContent,/Changed files2/);assert.match(h.host.textContent,/Preserved user files1/);assert.equal(h.button('update').disabled,false);assert.equal(h.calls.length,2);
 h.click('close');await flush();assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.calls.length,2);
});

for(const runtime of ['running','unknown'])test(`update is disabled while ${runtime}, even if stale eligibility claims true`,async t=>{
 const h=await opened(t,updateStatus({runtime,loaded:runtime==='running'}));assert.equal(h.button('preview').disabled,true);h.click('preview');await flush();assert.equal(h.calls.length,1);assert.ok(h.button('launcher'));assert.match(h.host.textContent,runtime==='running'?/Stop ComfyUI in Launcher/:/running state could not be confirmed/);
});

test('a modified existing folder never offers update despite forged update eligibility',async t=>{
 const h=await opened(t,status({state:'existing',canInstall:false,canUpdate:true,reason:'Modified files were found.'}));assert.equal(h.button('preview'),null);assert.equal(h.button('update'),null);assert.match(h.host.textContent,/Modified files/);
});

test('only the final update action sends the reviewed token once and reports the saved backup',async t=>{
 const h=await opened(t,updateStatus());h.click('preview');await flush();h.reply(updateReview());await flush();h.click('update');h.click('update');await flush();assert.equal(h.calls.length,3);assert.equal(h.calls[2].path,'/environments/env-one/node-pack/update');assert.deepEqual(h.calls[2].body,{reviewId:'review-123'});assert.equal(h.controller.status.updating,true);assert.equal(h.button('close').disabled,true);
 h.host.querySelector('dialog').dispatchEvent(new h.window.Event('cancel',{cancelable:true}));assert.ok(h.host.querySelector('dialog'));h.reply(status({state:'installed',canInstall:false,canUpdate:false,bundleVersion:'1.1.0',updatedNow:true,restartRequired:true,backupPath:'C:\\ComfyUI\\.awiw-node-backups\\2026-09-27'}));await flush();assert.equal(h.toasts.length,1);assert.match(h.host.textContent,/2026-09-27/);assert.match(h.host.textContent,/Start ComfyUI in Launcher/);assert.equal(h.button('update'),null);assert.equal(h.reloads.length,0);
});

test('back abandons a review; expiry and malformed review never enable apply',async t=>{
 const h=await opened(t,updateStatus());h.click('preview');await flush();h.reply(updateReview());await flush();h.click('back');assert.equal(h.button('update'),null);assert.equal(h.calls.length,2);h.click('preview');await flush();h.reply(updateReview({expiresAt:'2000-01-01T00:00:00Z'}));await flush();assert.equal(h.button('update'),null);assert.equal(h.controller.status.state,'unknown');assert.match(h.host.textContent,/invalid or expired/);
});

test('runtime or file changes during final update clear its token and require a fresh status check',async t=>{
 const h=await opened(t,updateStatus());h.click('preview');await flush();h.reply(updateReview());await flush();h.click('update');await flush();h.reject('ComfyUI started or files changed.');await flush();assert.equal(h.button('update'),null);assert.equal(h.button('preview'),null);assert.equal(h.toasts.length,0);assert.match(h.host.textContent,/ComfyUI started or files changed/);h.click('refresh');await flush();h.reply(updateStatus());await flush();assert.ok(h.button('preview'));assert.equal(h.button('update'),null);
});

test('closing during preview cannot retain a hidden review or apply on reopen',async t=>{
 const h=await opened(t,updateStatus());h.click('preview');await flush();h.click('close');h.reply(updateReview());await flush();assert.equal(h.host.querySelector('dialog'),null);h.controller.open({check:false});assert.ok(h.button('preview'));assert.equal(h.button('update'),null);
});

test('switching environments ignores a late update response and backup notification',async t=>{
 const h=await opened(t,updateStatus());h.click('preview');await flush();h.reply(updateReview());await flush();h.click('update');await flush();h.controller.setEnvironment({id:'other'});await flush();h.reply(status({state:'installed',canInstall:false,updatedNow:true}),2);await flush();assert.equal(h.toasts.length,0);assert.equal(h.host.querySelector('dialog'),null);h.reply(status(),3);await flush();assert.equal(h.controller.status.state,'missing');
});

test('guide opens only on request, has localized entry text and closes on unmount',async t=>{
 const h=await opened(t);assert.equal(h.guides.length,0);assert.match(h.button('guide').textContent,/What are AWIW nodes/);h.click('guide');await flush();assert.deepEqual(h.guides,['open']);assert.equal(h.calls.length,1);h.controller.unmount();assert.deepEqual(h.guides,['open','close']);
});

test('a delayed guide import cannot open after its source dialog closes',async t=>{
 let finish,opens=0;const h=browser(t,{loadGuide:()=>new Promise(resolve=>finish=resolve)});h.controller.open();await flush();h.reply(updateStatus());await flush();h.click('guide');h.click('close');finish({createComfyNodeGuide:()=>({open:()=>opens++,close(){}})});await flush();assert.equal(opens,0);assert.equal(h.host.querySelector('dialog'),null);
});

test('Korean update review shows clear update and backup actions',async t=>{
 const h=await opened(t,updateStatus());setLocale('ko');h.controller.open({check:false});h.click('preview');await flush();h.reply(updateReview());await flush();assert.match(h.host.textContent,/노드 업데이트 검토/);assert.match(h.host.textContent,/백업 위치/);assert.match(h.button('update').textContent,/백업 후 업데이트/);assert.match(h.button('guide').textContent,/AWIW 노드 알아보기/);
});
