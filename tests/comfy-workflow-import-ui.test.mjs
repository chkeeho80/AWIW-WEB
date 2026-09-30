import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyWorkflowImport } from '../src/comfy-workflow-import.js';
import { createNodeBridge } from '../src/comfy-node-bridge.js';
import { setLocale } from '../src/i18n.js';

const channel='awiw-comfy-workflow-import';
const flush=async()=>{await new Promise(resolve=>setImmediate(resolve));await new Promise(resolve=>setImmediate(resolve));};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const workflow=()=>({last_node_id:8,last_link_id:1,version:0.4,nodes:[
  {id:7,type:'CLIPTextEncode',pos:[123.25,-67.5],size:[320,240],widgets_values:['  밤하늘 🌌\r\ncafé\n  '],flags:{collapsed:false},properties:{'Node name for S&R':'CLIPTextEncode'}},
  {id:8,type:'SaveImage',pos:[750,80],size:[400,510],widgets_values:['예제/출력'],inputs:[{name:'images',type:'IMAGE',link:1}]},
],links:[[1,7,0,8,0,'IMAGE']],groups:[{title:'한글 그룹',bounding:[90,-100,1140,700],color:'#125e63'}],extra:{ds:{scale:0.8,offset:[70,100]},note:'Keep original layout'},config:{}});
const uiValue=()=>({name:'별이 빛나는 밤.png',format:'comfy-ui',workflow:workflow()});
const apiValue=()=>({name:'API 이미지',format:'comfy-api',prompt:{'7':{class_type:'CLIPTextEncode',inputs:{text:'  밤하늘 🌌\r\ncafé\n  ',clip:['2',0]},_meta:{title:'원본 프롬프트'}},'8':{class_type:'SaveImage',inputs:{images:['7',0],filename_prefix:'이미지/출력'}}}});
const context=(patch={})=>({sessionId:'session-one',formats:['comfy-ui','comfy-api'],...patch});
const receipt=(post,patch={})=>({sessionId:post.message.sessionId,status:'opened',format:post.message.format,workflowName:'별이 빛나는 밤',nodeCount:2,...patch});

function browser(t,{timeoutMs=5000}={}){
  const dom=new JSDOM('<!doctype html><div id="handoff"></div>',{url:'http://localhost:4173/#comfy/workspace'});
  const saved=Object.fromEntries(['window','document','location','localStorage','AbortController','CustomEvent'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of Object.keys(saved))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  setLocale('en');
  const posts=[],toasts=[],downloads=[],blobs=[];let nodesOpened=0;
  const createURL=URL.createObjectURL,revokeURL=URL.revokeObjectURL;
  URL.createObjectURL=blob=>{blobs.push(blob);return 'blob:workflow-export-test';};URL.revokeObjectURL=()=>{};
  dom.window.HTMLAnchorElement.prototype.click=function(){downloads.push({href:this.href,download:this.download});};
  const bridge=createNodeBridge({channel,eventTarget:dom.window,timeoutMs});
  const controller=createComfyWorkflowImport({esc,bridge,toast:message=>toasts.push(message),onNodes:()=>nodesOpened++});
  const h={window:dom.window,host:dom.window.document.getElementById('handoff'),posts,toasts,downloads,blobs,bridge,controller,
    frame(url='http://localhost:8188/'){
      const frame=dom.window.document.createElement('div');frame.dataset.source=url;
      frame.contentWindow={postMessage(message,origin){posts.push({frame,message:structuredClone(message),origin});}};return frame;
    },
    emit(frame,data,patch={}){dom.window.dispatchEvent(new dom.window.MessageEvent('message',{source:frame.contentWindow,origin:new URL(frame.dataset.source).origin,data,...patch}));},
    reply(post,data,patch={},eventPatch={}){h.emit(post.frame,{channel,version:1,type:'result',requestId:post.message.requestId,ok:true,data,...patch},eventPatch);},
    fail(post,code,message='Native failure'){h.reply(post,null,{ok:false,error:{code,message}});},
    ready(frame,sessionId='session-one'){h.emit(frame,{channel,version:1,type:'ready',sessionId});},
    latest(type){return posts.filter(post=>post.message.type===type).at(-1);},
    all(type){return posts.filter(post=>post.message.type===type);},
    click(action){const button=h.host.querySelector(`[data-workflow-import="${action}"]`);assert.ok(button,`Expected ${action} button`);button.click();},
    nodesOpened:()=>nodesOpened,
  };
  t.after(()=>{controller.unmount();bridge.disconnect();setLocale('en');dom.window.close();URL.createObjectURL=createURL;URL.revokeObjectURL=revokeURL;for(const [key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return h;
}

function start(t,{value=uiValue(),...options}={}){
  const h=browser(t,options),frame=h.frame();assert.equal(h.controller.open(value),true);h.controller.mount(h.host);h.controller.setFrame(frame);return {...h,frame};
}
async function opening(t,options){const h=start(t,options);h.reply(h.latest('discover'),context());await flush();assert.equal(h.all('apply').length,1);return h;}

test('gallery payload survives first route mount and opens a cloned UI graph preserving Unicode and layout',async t=>{
  const h=browser(t),frame=h.frame(),value=uiValue(),original=structuredClone(value);
  assert.equal(h.controller.open(value),true);value.workflow.nodes[0].widgets_values[0]='Caller changed';value.workflow.nodes[0].pos[0]=999;
  h.controller.mount(h.host);h.controller.setFrame(frame);
  assert.equal(h.all('apply').length,0);assert.equal(h.latest('discover').origin,'http://localhost:8188');
  h.reply(h.latest('discover'),context());await flush();const post=h.latest('apply');
  assert.deepEqual(post.message.workflow,original.workflow);assert.equal(post.message.format,'comfy-ui');assert.equal(post.message.name,original.name);assert.equal(post.message.sessionId,'session-one');
  assert.equal(h.host.querySelector('dialog'),null);assert.match(h.host.textContent,/Opening.*new tab/);
  h.reply(post,receipt(post));await flush();assert.equal(h.host.textContent,'');assert.equal(h.toasts.length,1);assert.match(h.toasts[0],/Opened.*new tab/);
});

test('API prompt payload uses its original class inputs and exact Unicode without reconstructing a UI graph',async t=>{
  const value=apiValue(),h=await opening(t,{value}),post=h.latest('apply');
  assert.equal(post.message.format,'comfy-api');assert.deepEqual(post.message.workflow,value.prompt);assert.equal(post.message.workflow.nodes,undefined);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);assert.equal(h.host.textContent,'');
});

test('no apply happens until discovery responds from the trusted frame, origin, request and protocol',async t=>{
  const h=start(t),post=h.latest('discover');
  h.reply(post,context(),{},{origin:'http://localhost:9999'});h.reply(post,context(),{},{source:h.window});
  for(const patch of [{channel:'other'},{version:2},{requestId:'not-outstanding'},{type:'ready'}])h.reply(post,context(),patch);
  await flush();assert.equal(h.all('apply').length,0);h.reply(post,context());await flush();assert.equal(h.all('apply').length,1);
});

for(const patch of [{sessionId:''},{sessionId:4},{formats:undefined},{formats:'comfy-ui'}])test(`malformed discovery ${JSON.stringify(patch)} never opens a tab`,async t=>{
  const h=start(t);h.reply(h.latest('discover'),context(patch));await flush();
  assert.equal(h.all('apply').length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/did not respond/);
  for(const action of ['retry','nodes','export','dismiss'])assert.ok(h.host.querySelector(`[data-workflow-import="${action}"]`));
});

test('unsupported format exposes safe exact JSON export and node management before explicit retry',async t=>{
  const value=uiValue(),h=start(t,{value});h.reply(h.latest('discover'),context({formats:['comfy-api']}));await flush();
  assert.equal(h.all('apply').length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/format directly/);
  h.click('export');assert.equal(h.downloads.length,1);assert.equal(h.downloads[0].download,'AWIW-workflow.json');assert.deepEqual(JSON.parse(await h.blobs[0].text()),value.workflow);
  h.click('nodes');assert.equal(h.nodesOpened(),1);assert.equal(h.all('apply').length,0);
  h.click('retry');assert.equal(h.all('discover').length,2);h.reply(h.latest('discover'),context());await flush();assert.equal(h.all('apply').length,1);
});

test('discovery timeout offers recovery without pretending a tab was opened',async t=>{
  const h=start(t,{timeoutMs:15});await pause(30);await flush();
  assert.equal(h.all('apply').length,0);assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/did not respond/);
  assert.equal(h.host.querySelector('[data-workflow-import="retry"]').textContent,'Try again');
});

test('late receiver readiness replaces a discovery sent before the native listener existed',async t=>{
  const h=start(t),lost=h.latest('discover');
  // iframe load can precede Comfy's asynchronous extension initialization.
  // The first post has no listener and therefore can never receive a reply.
  h.ready(h.frame,'late-initialization');await flush();
  const current=h.latest('discover');
  assert.notEqual(current,lost,'A newly ready native receiver must receive a fresh read-only discovery');
  h.reply(lost,context());await flush();assert.equal(h.all('apply').length,0);
  h.reply(current,context({sessionId:'late-initialization'}));await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.latest('apply').message.sessionId,'late-initialization');
});

test('ready and iframe load races cannot cause duplicate opens',async t=>{
  const h=start(t),first=h.latest('discover');h.ready(h.frame);assert.equal(h.all('discover').length,2);
  h.frame.dispatchEvent(new h.window.Event('load'));const next=h.latest('discover');assert.notEqual(next,first);
  h.reply(first,context());await flush();assert.equal(h.all('apply').length,0);
  h.reply(next,context());await flush();const apply=h.latest('apply');assert.equal(h.all('apply').length,1);
  h.ready(h.frame,'new-ready');h.reply(next,context());await flush();assert.equal(h.all('apply').length,1);
  h.reply(apply,receipt(apply));await flush();h.frame.dispatchEvent(new h.window.Event('load'));h.ready(h.frame,'third-ready');await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.toasts.length,1);
});

test('late ready notifications during an apply never rediscover or repeat the mutation',async t=>{
  const h=await opening(t),apply=h.latest('apply'),discoveries=h.all('discover').length;
  h.ready(h.frame,'later-ready');h.ready(h.frame,'yet-another-ready');await flush();
  assert.equal(h.all('discover').length,discoveries);assert.equal(h.all('apply').length,1);
  assert.equal(h.latest('apply'),apply);assert.match(h.host.textContent,/Opening.*new tab/);
  h.reply(apply,receipt(apply));await flush();assert.equal(h.toasts.length,1);assert.equal(h.host.textContent,'');
});

test('a second open is blocked while an apply is in flight and dismiss cannot cancel its uncertain outcome',async t=>{
  const h=await opening(t),post=h.latest('apply');assert.equal(h.controller.open({name:'Second',workflow:workflow()}),false);
  assert.match(h.toasts[0],/already opening/);assert.equal(h.host.querySelector('[data-workflow-import="dismiss"]').disabled,true);
  h.click('dismiss');assert.equal(h.all('apply').length,1);h.reply(post,receipt(post));await flush();assert.equal(h.host.textContent,'');assert.equal(h.toasts.length,2);
});

test('reload during an uncertain apply never replays it without the explicit open-another-tab action',async t=>{
  const h=await opening(t),apply=h.latest('apply'),discoveries=h.all('discover').length;
  h.frame.dispatchEvent(new h.window.Event('load'));h.ready(h.frame,'session-two');h.reply(apply,receipt(apply));await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.all('discover').length,discoveries);assert.equal(h.toasts.length,0);
  assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);assert.equal(h.host.querySelector('[data-workflow-import="retry"]').textContent,'Open another tab');
  h.click('retry');h.reply(h.latest('discover'),context({sessionId:'session-two'}));await flush();assert.equal(h.all('apply').length,2);assert.equal(h.latest('apply').message.sessionId,'session-two');
});

test('apply timeout stays uncertain across ready events and late successful receipts',async t=>{
  const h=await opening(t,{timeoutMs:15}),post=h.latest('apply');await pause(30);await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);h.ready(h.frame,'again');h.reply(post,receipt(post));await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.all('discover').length,1);assert.equal(h.toasts.length,0);
});

test('navigation clears a pending apply and returning to the workspace cannot replay it',async t=>{
  const h=await opening(t),post=h.latest('apply');h.controller.unmount();h.reply(post,receipt(post));await flush();
  assert.equal(h.controller.render(),'');assert.equal(h.toasts.length,0);h.controller.mount(h.host);h.controller.setFrame(h.frame);h.ready(h.frame);await flush();
  assert.equal(h.host.textContent,'');assert.equal(h.all('apply').length,1);assert.equal(h.all('discover').length,1);
});

test('dismiss during discovery ignores late results and later receiver readiness',async t=>{
  const h=start(t),post=h.latest('discover');h.click('dismiss');h.reply(post,context());h.ready(h.frame);await flush();
  assert.equal(h.host.textContent,'');assert.equal(h.all('apply').length,0);assert.equal(h.toasts.length,0);
});

test('replacing a payload during discovery cannot accidentally open the older image workflow',async t=>{
  const h=start(t),old=h.latest('discover'),second=uiValue();second.name='두 번째';second.workflow.nodes[0].widgets_values[0]='Second payload';
  h.controller.open(second);const latest=h.latest('discover');h.reply(old,context());await flush();assert.equal(h.all('apply').length,0);
  h.reply(latest,context());await flush();assert.equal(h.latest('apply').message.name,'두 번째');assert.deepEqual(h.latest('apply').message.workflow,second.workflow);
});

for(const [label,patch]of Object.entries({session:{sessionId:'other'},status:{status:'queued'},format:{format:'comfy-api'},missingName:{workflowName:''},wrongNameType:{workflowName:3},fractionalCount:{nodeCount:1.5},zeroCount:{nodeCount:0},wrongCount:{nodeCount:1}}))test(`malformed ${label} receipt cannot report success or automatically replay`,async t=>{
  const h=await opening(t),post=h.latest('apply');h.reply(post,receipt(post,patch));await flush();
  assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
  h.ready(h.frame,'new-session');await flush();assert.equal(h.all('apply').length,1);
});

test('payload names and receiver error text remain inert while prompt content stays out of UI',async t=>{
  const h=browser(t),value=uiValue();value.name='<img src=x onerror=alert(1)>';value.workflow.nodes[0].widgets_values[0]='PRIVATE PROMPT CONTENT';
  h.controller.open(value);h.controller.mount(h.host);assert.match(h.host.textContent,/<img src=x/);assert.equal(h.host.querySelector('img,script'),null);assert.doesNotMatch(h.host.innerHTML,/PRIVATE PROMPT CONTENT/);
  const frame=h.frame();h.controller.setFrame(frame);h.fail(h.latest('discover'),'failed','<script>receiver()</script>');await flush();
  assert.equal(h.host.querySelector('script'),null);assert.match(h.host.textContent,/<script>receiver/);assert.doesNotMatch(h.host.innerHTML,/PRIVATE PROMPT CONTENT/);
});

test('invalid, cyclic and oversized input is rejected before contacting ComfyUI',t=>{
  const h=browser(t),frame=h.frame();h.controller.mount(h.host);h.controller.setFrame(frame);
  const cycle={};cycle.self=cycle;
  const values=[null,[],{},cycle,{workflow:{nodes:[]}},{workflow:{nodes:[{id:1}]}},{format:'other',workflow:workflow()},{prompt:{'1':{class_type:'MissingInputs'}}},{workflow:{nodes:Array.from({length:2001},()=>({type:'SomeNode'}))}},{workflow:{nodes:[{type:'SomeNode',widgets_values:['界'.repeat(1_200_000)]}]}}];
  for(const value of values)assert.equal(h.controller.open(value),false);
  assert.equal(h.posts.length,0);assert.equal(h.toasts.length,values.length);
});

test('startup loading retries only discovery, then opens once when the native frontend is ready',async t=>{
  const h=start(t);h.fail(h.latest('discover'),'workflow-loading');await flush();assert.equal(h.all('apply').length,0);
  await pause(270);await flush();assert.equal(h.all('discover').length,2);h.reply(h.latest('discover'),context());await flush();assert.equal(h.all('apply').length,1);
  h.fail(h.latest('apply'),'workflow-loading','Changed during opening');await flush();await pause(270);h.ready(h.frame,'new-session');await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.all('discover').length,2);assert.match(h.host.querySelector('[role="alert"]').textContent,/Changed during opening/);
});

test('unmount clears a scheduled startup retry and later readiness cannot restart it',async t=>{
  const h=start(t);h.fail(h.latest('discover'),'workflow-busy');await flush();h.controller.unmount();await pause(270);h.ready(h.frame);await flush();
  assert.equal(h.all('discover').length,1);assert.equal(h.all('apply').length,0);assert.equal(h.controller.render(),'');
});

test('Korean connection, opening, confirmation and recovery messages remain localized',async t=>{
  const h=browser(t),frame=h.frame();setLocale('ko');h.controller.open(uiValue());h.controller.mount(h.host);
  assert.match(h.host.textContent,/ComfyUI에 연결하는 중/);h.controller.setFrame(frame);assert.match(h.host.textContent,/새 워크플로 탭을 준비/);
  h.reply(h.latest('discover'),context());await flush();assert.match(h.host.textContent,/새 탭에서 여는 중/);
  h.reply(h.latest('apply'),receipt(h.latest('apply')));await flush();assert.match(h.toasts[0],/새 탭에서 열었습니다/);
  h.controller.open(uiValue());h.fail(h.latest('discover'),'bridge-unavailable');await flush();assert.match(h.host.textContent,/전용 노드 업데이트/);
  assert.equal(h.host.querySelector('[data-workflow-import="export"]').textContent,'워크플로 JSON 다운로드');
});

test('missing installation and offline messages retain the unopened payload until a frame is available',async t=>{
  const h=browser(t),value=uiValue();h.controller.open(value);h.controller.mount(h.host);
  h.controller.setAvailability('noEnvironment');assert.match(h.host.textContent,/Register a ComfyUI installation in Launcher/);assert.equal(h.posts.length,0);
  h.controller.setAvailability('offline');assert.match(h.host.textContent,/Start ComfyUI in Launcher/);assert.equal(h.posts.length,0);
  const frame=h.frame();h.controller.setFrame(frame);assert.match(h.host.textContent,/Preparing a new workflow tab/);
  h.reply(h.latest('discover'),context());await flush();assert.deepEqual(h.latest('apply').message.workflow,value.workflow);
  h.controller.setAvailability('offline');assert.match(h.host.textContent,/Opening.*new tab/);assert.equal(h.all('apply').length,1);
});

test('Korean installation and offline guidance is actionable without sending to a missing frame',t=>{
  const h=browser(t);setLocale('ko');h.controller.open(uiValue());h.controller.mount(h.host);
  h.controller.setAvailability('noEnvironment');assert.match(h.host.textContent,/런처에서 ComfyUI 설치 폴더를 등록/);
  h.controller.setAvailability('offline');assert.match(h.host.textContent,/런처에서 ComfyUI를 실행/);assert.equal(h.posts.length,0);
  h.click('dismiss');assert.equal(h.host.textContent,'');
});
