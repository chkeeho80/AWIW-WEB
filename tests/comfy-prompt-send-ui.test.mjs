import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyPromptSend } from '../src/comfy-prompt-send.js';
import { createNodeBridge } from '../src/comfy-node-bridge.js';
import { setLocale } from '../src/i18n.js';

const tick=()=>new Promise(resolve=>setImmediate(resolve));
const flush=async()=>{await tick();await tick();};
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const prompt={name:'Final scene',text:'  밤하늘의 고양이 🌌\r\nsoft light, café\n  '};
const target=(targetId='text-one',patch={})=>({targetId,nodeId:7,title:'Multiline Text',scope:'Root',editable:true,hasText:false,textPreview:'',textRevision:'text-revision-one',...patch});
const encoder=(targetId='encoder-one',patch={})=>target(targetId,{kind:'encoder',nodeId:9,title:'Prompt Encoder',sourceOverrideNeeded:false,...patch});
const context=(targets=[target()],patch={})=>({sessionId:'session-one',workflowToken:'workflow-one',workflowName:'My workflow',targets,...patch});
const receipt=(post,patch={})=>({sessionId:post.message.sessionId,workflowToken:post.message.workflowToken,targetId:post.message.create?'created-text':post.message.targetId,created:post.message.create===true,mode:post.message.mode,status:'applied',...patch});

function browser(t,{timeoutMs=5000}={}){
  const dom=new JSDOM('<!doctype html><div id="handoff"></div>',{url:'http://localhost:4173/#comfy/workspace'});
  const saved=Object.fromEntries(['window','document','location','localStorage','AbortController','CustomEvent'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of Object.keys(saved))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  dom.window.HTMLDialogElement.prototype.showModal=function(){this.setAttribute('open','');};
  dom.window.HTMLDialogElement.prototype.close=function(){this.removeAttribute('open');};
  setLocale('en');
  const posts=[],toasts=[];
  const bridge=createNodeBridge({channel:'awiw-comfy-prompt',eventTarget:dom.window,timeoutMs});
  const controller=createComfyPromptSend({esc,bridge,toast:message=>toasts.push(message)});
  const h={window:dom.window,host:dom.window.document.getElementById('handoff'),posts,toasts,bridge,controller,
    frame(url='http://localhost:8188/'){
      const frame=dom.window.document.createElement('div');frame.dataset.source=url;
      frame.contentWindow={postMessage(message,origin){posts.push({frame,message:structuredClone(message),origin});}};
      return frame;
    },
    emit(frame,data,patch={}){dom.window.dispatchEvent(new dom.window.MessageEvent('message',{source:frame.contentWindow,origin:new URL(frame.dataset.source).origin,data,...patch}));},
    reply(post,data,patch={}){h.emit(post.frame,{channel:'awiw-comfy-prompt',version:1,type:'result',requestId:post.message.requestId,ok:true,data,...patch});},
    fail(post,code,message='Native failure'){h.reply(post,null,{ok:false,error:{code,message}});},
    ready(frame,sessionId='session-one'){h.emit(frame,{channel:'awiw-comfy-prompt',version:1,type:'ready',sessionId});},
    latest(type){return posts.filter(post=>post.message.type===type).at(-1);},
    all(type){return posts.filter(post=>post.message.type===type);},
    click(action){const button=h.host.querySelector(`[data-prompt-send="${action}"]`);assert.ok(button,`Expected ${action} button`);button.click();},
    select(value){const input=h.host.querySelector('[data-prompt-target]');input.value=value;input.dispatchEvent(new dom.window.Event('change',{bubbles:true}));},
  };
  t.after(()=>{controller.unmount();bridge.disconnect();setLocale('en');dom.window.close();for(const [key,descriptor] of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return h;
}

async function opened(t,{targets=[target()],value=prompt,contextPatch={}}={}){
  const h=browser(t),frame=h.frame();
  assert.equal(h.controller.open(value),true);
  h.controller.mount(h.host);h.controller.setFrame(frame);
  const canvas=context(targets,contextPatch);h.reply(h.latest('discover'),canvas);await flush();
  return {...h,frame,canvas};
}

test('a prompt opened before route mount survives and creates a text node automatically when none exist',async t=>{
  const h=await opened(t,{targets:[]});const post=h.latest('apply');
  assert.ok(post);assert.equal(h.all('apply').length,1);
  assert.equal(post.message.create,true);assert.equal(post.message.targetId,undefined);
  assert.equal(post.message.mode,'replace');assert.equal(post.message.text,prompt.text);
  assert.equal(h.host.querySelector('dialog'),null);
  h.reply(post,receipt(post));await flush();
  assert.equal(h.host.textContent,'');assert.match(h.toasts[0],/Prompt inserted.*Undo/);
});

test('one editable empty text node receives exact Unicode and line endings without a chooser',async t=>{
  const h=await opened(t);const post=h.latest('apply');
  assert.equal(post.message.targetId,'text-one');assert.equal(post.message.create,undefined);
  assert.equal(post.message.textRevision,'text-revision-one');assert.equal(post.message.text,prompt.text);
  assert.equal(post.message.workflowToken,'workflow-one');assert.equal(post.message.sessionId,'session-one');
  assert.equal(h.host.querySelector('dialog'),null);h.reply(post,receipt(post));await flush();
  assert.equal(h.toasts.length,1);
});

test('a workflow containing Multiline Text and Prompt Encoder offers both destinations without choosing for the user',async t=>{
  const h=await opened(t,{targets:[target('text-one',{kind:'text'}),encoder()]});
  assert.equal(h.all('apply').length,0);
  assert.equal(h.host.querySelector('[data-prompt-target]').value,'');
  assert.match(h.host.querySelector('option[value="text-one"]').textContent,/^Multiline Text · #7/);
  assert.match(h.host.querySelector('option[value="encoder-one"]').textContent,/^Prompt Encoder · Positive prompt · #9/);
  h.select('encoder-one');
  assert.match(h.host.querySelector('[data-prompt-source-help]').textContent,/positive prompt.*negative prompt.*unchanged/);
  assert.equal(h.all('apply').length,0);
  h.click('replace');await flush();const post=h.latest('apply');
  assert.equal(post.message.targetId,'encoder-one');assert.equal(post.message.create,undefined);
  assert.equal(post.message.textRevision,'text-revision-one');assert.equal(post.message.text,prompt.text);
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('choosing Multiline Text from a mixed workflow does not display encoder input changes',async t=>{
  const h=await opened(t,{targets:[target('text-one',{kind:'text'}),encoder('encoder-one',{sourceOverrideNeeded:true})]});
  h.select('text-one');assert.equal(h.host.querySelector('[data-prompt-source-help]'),null);
  h.click('replace');await flush();assert.equal(h.latest('apply').message.targetId,'text-one');
});

test('one empty encoder already using its own prompt can receive text directly',async t=>{
  const h=await opened(t,{targets:[encoder()]});
  const post=h.latest('apply');assert.ok(post);assert.equal(post.message.targetId,'encoder-one');
  assert.equal(h.host.querySelector('dialog'),null);h.reply(post,receipt(post));await flush();
  assert.equal(h.toasts.length,1);
});

test('even one empty encoder requires a choice before changing its wireless prompt input mode',async t=>{
  const h=await opened(t,{targets:[encoder('encoder-one',{sourceOverrideNeeded:true})]});
  assert.equal(h.all('apply').length,0);assert.ok(h.host.querySelector('dialog[open]'));
  assert.equal(h.host.querySelector('[data-prompt-target]').value,'encoder-one');
  assert.match(h.host.querySelector('[data-prompt-source-help]').textContent,/switches this encoder from wireless prompt input/);
  assert.match(h.host.textContent,/Multiline Text node and negative prompt stay unchanged/);
  assert.match(h.host.textContent,/Undo restores the previous input mode/);
  h.click('replace');await flush();const post=h.latest('apply');
  assert.equal(post.message.targetId,'encoder-one');assert.equal(post.message.mode,'replace');
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('a wired positive input remains disabled and its reason differs from a text input',async t=>{
  const h=await opened(t,{targets:[encoder('wired-encoder',{editable:false})]});
  const option=h.host.querySelector('option[value="wired-encoder"]');
  assert.equal(option.disabled,true);assert.match(option.textContent,/Connected positive prompt input/);
  h.select('wired-encoder');await h.controller.apply('replace');
  assert.equal(h.all('apply').length,0);
  h.select('new');h.click('replace');await flush();assert.equal(h.latest('apply').message.create,true);
});

for(const mode of ['replace','append'])test(`existing encoder text supports an explicit ${mode} without selecting the text node`,async t=>{
  const h=await opened(t,{targets:[target('text-one',{kind:'text'}),encoder('encoder-one',{hasText:true,textPreview:'Existing encoder positive',sourceOverrideNeeded:true})]});
  h.select('encoder-one');assert.match(h.host.textContent,/Existing encoder positive/);
  h.click(mode);await flush();const post=h.latest('apply');
  assert.equal(post.message.targetId,'encoder-one');assert.equal(post.message.mode,mode);
  assert.equal(post.message.text,prompt.text);h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

for(const patch of [{sourceOverrideNeeded:undefined},{sourceOverrideNeeded:'false'},{kind:'unknown'},{targetId:7}])test(`invalid extended target descriptors are rejected: ${JSON.stringify(patch)}`,async t=>{
  const h=await opened(t,{targets:[encoder('encoder-one',patch)]});
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('dialog'),null);
  assert.match(h.host.querySelector('[role="alert"]').textContent,/did not respond/);
});

test('the Korean chooser names the encoder positive prompt and explains its input mode change',async t=>{
  const h=browser(t),frame=h.frame();setLocale('ko');
  h.controller.open(prompt);h.controller.mount(h.host);h.controller.setFrame(frame);
  h.reply(h.latest('discover'),context([target('text-one',{kind:'text'}),encoder('encoder-one',{sourceOverrideNeeded:true})]));await flush();
  assert.match(h.host.querySelector('option[value="encoder-one"]').textContent,/Prompt Encoder · 긍정 프롬프트/);
  h.select('encoder-one');assert.match(h.host.querySelector('[data-prompt-source-help]').textContent,/무선 입력 대신 자체 긍정 프롬프트/);
  assert.equal(h.all('apply').length,0);
});

for(const mode of ['replace','append'])test(`existing text requires the explicit ${mode} choice`,async t=>{
  const h=await opened(t,{targets:[target('text-one',{hasText:true,textPreview:'Existing text'})]});
  assert.equal(h.all('apply').length,0);assert.ok(h.host.querySelector('dialog[open]'));
  assert.match(h.host.textContent,/Existing text/);assert.match(h.host.textContent,/Replace text/);assert.match(h.host.textContent,/Append below/);
  h.click(mode);await flush();const post=h.latest('apply');
  assert.equal(post.message.mode,mode);assert.equal(post.message.text,prompt.text);assert.equal(post.message.textRevision,'text-revision-one');
  h.reply(post,receipt(post));await flush();assert.equal(h.toasts.length,1);
});

test('multiple nodes require target selection and linked text inputs are disabled',async t=>{
  const h=await opened(t,{targets:[target('linked',{editable:false,hasText:true,textPreview:'Connected value'}),target('second',{nodeId:8,scope:'Subgraph / Prompt'})]});
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('[data-prompt-target]').value,'');
  assert.equal(h.host.querySelector('option[value="linked"]').disabled,true);
  assert.equal(h.host.querySelector('[data-prompt-send="replace"]').disabled,true);
  assert.match(h.host.textContent,/Connected text input/);assert.match(h.host.textContent,/Subgraph \/ Prompt/);
  h.select('linked');await h.controller.apply('replace');assert.equal(h.all('apply').length,0);
  h.select('second');assert.equal(h.all('apply').length,0);
  h.click('replace');await flush();assert.equal(h.latest('apply').message.targetId,'second');
});

test('a single linked node never triggers automatic insertion and permits explicit creation instead',async t=>{
  const h=await opened(t,{targets:[target('linked',{editable:false})]});
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('[data-prompt-target]').value,'');
  h.select('new');assert.equal(h.all('apply').length,0);h.click('replace');await flush();
  assert.equal(h.latest('apply').message.create,true);assert.equal(h.latest('apply').message.targetId,undefined);
});

test('ready and load races before discovery cannot produce duplicate writes',async t=>{
  const h=browser(t),frame=h.frame();h.controller.open(prompt);h.controller.mount(h.host);h.controller.setFrame(frame);
  const first=h.latest('discover');h.ready(frame);const second=h.latest('discover');
  frame.dispatchEvent(new h.window.Event('load'));const third=h.latest('discover');h.ready(frame);const fourth=h.latest('discover');
  for(const post of [first,second,third])h.reply(post,context([]));await flush();assert.equal(h.all('apply').length,0);
  h.reply(fourth,context([]));await flush();assert.equal(h.all('apply').length,1);
  h.ready(frame);h.ready(frame);h.reply(fourth,context([]));await flush();assert.equal(h.all('apply').length,1);
  const post=h.latest('apply');h.reply(post,receipt(post));await flush();
  frame.dispatchEvent(new h.window.Event('load'));h.ready(frame,'session-two');await flush();assert.equal(h.all('apply').length,1);assert.equal(h.toasts.length,1);
});

test('a confirmed unchanged receipt shows no-change feedback and does not resend on ready',async t=>{
  const h=await opened(t);const post=h.latest('apply');h.reply(post,receipt(post,{status:'unchanged'}));await flush();
  assert.equal(h.toasts.length,1);assert.match(h.toasts[0],/already contains the same prompt/);
  h.ready(h.frame,'session-two');h.reply(post,receipt(post));await flush();assert.equal(h.all('apply').length,1);assert.equal(h.toasts.length,1);
});

for(const [label,patch] of Object.entries({session:{sessionId:'other'},workflow:{workflowToken:'other'},target:{targetId:'other'},mode:{mode:'append'},creation:{created:true},status:{status:'queued'}})){
  test(`an incorrect ${label} receipt cannot report success`,async t=>{
    const h=await opened(t),post=h.latest('apply');h.reply(post,receipt(post,patch));await flush();
    assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
    h.ready(h.frame,'session-two');await flush();assert.equal(h.all('apply').length,1);
  });
}

for(const [label,patch] of Object.entries({missingCreation:{created:false},missingTarget:{targetId:''},nonStringTarget:{targetId:{id:'wrong'}}})){
  test(`a new node receipt with ${label} is rejected`,async t=>{
    const h=await opened(t,{targets:[]}),post=h.latest('apply');h.reply(post,receipt(post,patch));await flush();
    assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
  });
}

test('stale text requires manual rediscovery followed by an explicit insertion even if the node is now empty',async t=>{
  const h=await opened(t);h.fail(h.latest('apply'),'stale-text');await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent,/workflow or text changed/);
  h.ready(h.frame,'session-two');await flush();assert.equal(h.all('apply').length,1);
  const before=h.all('discover').length;h.click('refresh');await flush();assert.equal(h.all('discover').length,before+1);
  h.reply(h.latest('discover'),context([target('text-one',{textRevision:'revised-text'})]));await flush();
  assert.equal(h.all('apply').length,1);assert.ok(h.host.querySelector('dialog[open]'));
  h.click('replace');await flush();assert.equal(h.all('apply').length,2);assert.equal(h.latest('apply').message.textRevision,'revised-text');
});

test('reloading during apply leaves an uncertain result and never replays the write automatically',async t=>{
  const h=await opened(t),post=h.latest('apply'),count=h.all('discover').length;
  h.frame.dispatchEvent(new h.window.Event('load'));h.ready(h.frame,'new-session');h.reply(post,receipt(post));await flush();
  assert.equal(h.toasts.length,0);assert.match(h.host.querySelector('[role="alert"]').textContent,/could not be confirmed/);
  assert.equal(h.all('discover').length,count);assert.equal(h.all('apply').length,1);
  h.click('refresh');h.reply(h.latest('discover'),context([],{sessionId:'new-session',workflowToken:'new-workflow'}));await flush();
  assert.equal(h.all('apply').length,1);assert.ok(h.host.querySelector('dialog[open]'));
});

test('cancel during discovery ignores the late reply and receiver readiness',async t=>{
  const h=browser(t),frame=h.frame();h.controller.open(prompt);h.controller.mount(h.host);h.controller.setFrame(frame);
  const post=h.latest('discover');h.click('cancel');h.reply(post,context([]));h.ready(frame);await flush();
  assert.equal(h.all('apply').length,0);assert.equal(h.toasts.length,0);assert.equal(h.host.textContent,'');
});

test('canceling the chooser leaves all existing node text untouched',async t=>{
  const h=await opened(t,{targets:[target('one',{hasText:true,textPreview:'keep me'})]});h.click('cancel');await flush();
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('dialog'),null);assert.equal(h.host.textContent,'');
});

test('unmount during apply ignores a late successful receipt and remount does not replay it',async t=>{
  const h=await opened(t),post=h.latest('apply');h.controller.unmount();h.reply(post,receipt(post));await flush();
  assert.equal(h.toasts.length,0);h.controller.mount(h.host);h.controller.setFrame(h.frame);h.ready(h.frame);await flush();
  assert.equal(h.all('apply').length,1);assert.equal(h.host.textContent,'');
});

test('opening a new prompt cancels the old in-flight discovery instead of inserting stale text',async t=>{
  const h=browser(t),frame=h.frame();h.controller.mount(h.host);h.controller.setFrame(frame);h.controller.open(prompt);
  const old=h.latest('discover');h.controller.open({name:'Next',text:'새 프롬프트'});const current=h.latest('discover');
  h.reply(old,context([]));await flush();assert.equal(h.all('apply').length,0);
  h.reply(current,context([]));await flush();assert.equal(h.all('apply').length,1);assert.equal(h.latest('apply').message.text,'새 프롬프트');
});

test('node and prompt labels render as text, including existing text preview',async t=>{
  const h=await opened(t,{value:{text:'safe prompt',name:'<img src=x onerror=alert(1)>'},targets:[target('one',{hasText:true,title:'<script>bad()</script>',textPreview:'<img src=y onerror=alert(2)>'})],contextPatch:{workflowName:'<iframe src=x>'}});
  assert.equal(h.host.querySelector('img,script,iframe'),null);assert.match(h.host.textContent,/<img src=x/);assert.match(h.host.textContent,/<script>bad/);assert.match(h.host.textContent,/<img src=y/);
});

test('blank and oversized text are rejected before contacting ComfyUI',t=>{
  const h=browser(t);h.controller.mount(h.host);h.controller.setFrame(h.frame());
  for(const text of ['', ' \r\n ', 'x'.repeat(262145),null])assert.equal(h.controller.open({text}),false);
  assert.equal(h.posts.length,0);assert.equal(h.toasts.length,4);
});

test('missing hasText is rejected instead of treating unknown existing text as empty',async t=>{
  const incomplete=target();delete incomplete.hasText;
  const h=await opened(t,{targets:[incomplete]});
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('dialog'),null);
  assert.match(h.host.querySelector('[role="alert"]').textContent,/did not respond/);
});

test('a pending prompt explains that it is waiting for ComfyUI before the iframe is available',t=>{
  const h=browser(t);h.controller.open(prompt);h.controller.mount(h.host);
  assert.equal(h.posts.length,0);assert.match(h.host.querySelector('[role="status"]').textContent,/Waiting for ComfyUI/i);
  h.click('cancel');assert.equal(h.host.textContent,'');
});

for(const code of ['workflow-loading','no-workflow'])test(`initial ${code} retries discovery, then inserts exactly once after workflow restoration`,async t=>{
  const h=browser(t),frame=h.frame();h.controller.open(prompt);h.controller.mount(h.host);h.controller.setFrame(frame);
  h.fail(h.latest('discover'),code);await flush();
  assert.equal(h.all('apply').length,0);assert.equal(h.host.querySelector('[role="alert"]'),null);
  await new Promise(resolve=>setTimeout(resolve,270));await flush();
  assert.equal(h.all('discover').length,2);h.reply(h.latest('discover'),context([]));await flush();
  assert.equal(h.all('apply').length,1);const post=h.latest('apply');h.reply(post,receipt(post));await flush();
  h.ready(frame);await flush();assert.equal(h.all('apply').length,1);assert.equal(h.toasts.length,1);
});

for(const action of ['cancel','unmount'])test(`${action} stops a scheduled startup retry and ignores later readiness`,async t=>{
  const h=browser(t),frame=h.frame();h.controller.open(prompt);h.controller.mount(h.host);h.controller.setFrame(frame);
  h.fail(h.latest('discover'),'workflow-loading');await flush();
  if(action==='cancel')h.click('cancel');else h.controller.unmount();
  await new Promise(resolve=>setTimeout(resolve,270));h.ready(frame);await flush();
  assert.equal(h.all('discover').length,1);assert.equal(h.all('apply').length,0);assert.equal(h.toasts.length,0);
});

test('a transient workflow error from apply is never automatically retried',async t=>{
  const h=await opened(t);h.fail(h.latest('apply'),'workflow-loading','Workflow changed while applying');await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent,/Workflow changed while applying/);
  await new Promise(resolve=>setTimeout(resolve,270));h.ready(h.frame,'new-session');await flush();
  assert.equal(h.all('discover').length,1);assert.equal(h.all('apply').length,1);assert.equal(h.toasts.length,0);
});
