import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyExecution } from '../src/comfy-execution.js';
import { setLocale } from '../src/i18n.js';

const channel='awiw-comfy-execution';
const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const initialNow=1790294400000;
const sample=(patch={})=>({status:'running',promptId:'test-prompt',startedAt:initialNow-5000,endedAt:null,completed:2,total:8,percent:25,node:{id:'5',label:'Sampler Studio',value:3,max:12,percent:25},queueRemaining:0,...patch});

function browser(t,{timer=false}={}){
  const dom=new JSDOM('<!doctype html><div id="resources"></div><span id="timer"></span><div id="execution"></div>',{url:'http://localhost:4173/#comfy/workspace'});
  const keys=['window','document','localStorage','AbortController','CustomEvent','setInterval','clearInterval'];
  const saved=Object.fromEntries(keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const key of keys.filter(key=>!key.endsWith('Interval')))Object.defineProperty(globalThis,key,{configurable:true,writable:true,value:dom.window[key]});
  const oldNow=Date.now;let now=initialNow,sequence=0;const intervals=new Map();
  Date.now=()=>now;
  globalThis.setInterval=(callback,ms)=>{const id=++sequence;intervals.set(id,{callback,ms,next:now+ms});return id;};
  globalThis.clearInterval=id=>intervals.delete(id);
  setLocale('en');
  const posts=[],host=dom.window.document.getElementById('execution');
  const timerHost=dom.window.document.getElementById('timer');
  const controller=createComfyExecution({esc,eventTarget:dom.window});controller.mount(host,timer?{timerHost}:undefined);
  const h={dom,host,timerHost,controller,posts,intervals,
    frame(url='http://localhost:8188/'){
      const frame=dom.window.document.createElement('div');frame.dataset.source=url;
      frame.contentWindow={postMessage(message,origin){posts.push({frame,message:structuredClone(message),origin});}};return frame;
    },
    emit(frame,data,patch={}){dom.window.dispatchEvent(new dom.window.MessageEvent('message',{source:frame.contentWindow,origin:new URL(frame.dataset.source).origin,data,...patch}));},
    ready(frame){h.emit(frame,{channel,version:1,type:'ready'});},
    latest(type='subscribe'){return posts.filter(post=>post.message.type===type).at(-1);},
    snapshot(frame,data=sample(),patch={}){h.emit(frame,{channel,version:1,type:'snapshot',subscriptionId:h.latest().message.subscriptionId,snapshot:data,...patch});},
    get(name){return host.querySelector(`[data-execution-${name}]`);},
    advance(ms){
      const end=now+ms;
      while(true){
        const next=[...intervals.entries()].filter(([,timer])=>timer.next<=end).sort((a,b)=>a[1].next-b[1].next)[0];
        if(!next)break;
        now=next[1].next;next[1].next+=next[1].ms;next[1].callback();
      }
      now=end;
    },
    now:()=>now,
  };
  t.after(()=>{controller.unmount();setLocale('en');dom.window.close();Date.now=oldNow;for(const[key,descriptor]of Object.entries(saved)){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}});
  return h;
}
function connected(t,options){const h=browser(t,options),frame=h.frame();h.controller.setFrame(frame);return {...h,makeFrame:h.frame,frame};}

test('monitor is hidden until execution and contains only two accessible rails',t=>{
  const h=browser(t),root=h.get('root');
  assert.equal(root.dataset.state,'waiting');assert.equal(root.hidden,true);
  assert.match(root.title,/Waiting for execution monitor/);assert.match(root.title,/Elapsed time: —/);
  assert.equal(root.children.length,2);assert.equal(root.querySelectorAll(':scope > .comfy-execution-track').length,2);
  assert.equal(root.textContent.trim(),'');assert.equal(root.querySelector('time,strong,[data-execution-state],.comfy-execution-row'),null);
  for(const [name,label] of [['workflow','Workflow'],['node','Current node']]){
    const bar=h.get(name+'-bar');assert.equal(bar.getAttribute('role'),'progressbar');assert.equal(bar.getAttribute('aria-label'),label);
    assert.equal(bar.hasAttribute('aria-valuenow'),false);assert.equal(bar.getAttribute('aria-valuetext'),'Progress unavailable');
  }
  assert.equal(h.intervals.size,0);assert.equal(h.posts.length,0);
});

test('subscribes only to the exact local frame origin and does not resubscribe for repeated setFrame calls',t=>{
  const h=connected(t),post=h.latest();assert.equal(post.origin,'http://localhost:8188');
  assert.equal(post.message.channel,channel);assert.equal(post.message.version,1);assert.equal(typeof post.message.subscriptionId,'string');
  assert.ok(post.message.subscriptionId.length>10);h.controller.setFrame(h.frame);h.controller.setFrame(h.frame);
  assert.equal(h.posts.length,1);assert.equal(h.intervals.size,1);
  h.advance(5000);assert.equal(h.posts.length,2);assert.equal(h.latest().message.subscriptionId,post.message.subscriptionId);
});

test('untrusted source, origin, token, channel and protocol cannot reveal the monitor',t=>{
  const h=connected(t),data={channel,version:1,type:'snapshot',subscriptionId:h.latest().message.subscriptionId,snapshot:sample()};
  h.emit(h.frame,data,{source:h.makeFrame().contentWindow});
  h.emit(h.frame,data,{origin:'https://example.com'});
  for(const patch of [{subscriptionId:'old-token'},{channel:'awiw-comfy-prompt'},{version:2},{type:'result'}])h.emit(h.frame,{...data,...patch});
  assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);assert.equal(h.intervals.size,1);
});

test('unknown and non-local frame addresses do not subscribe',t=>{
  const h=browser(t);
  for(const url of ['https://example.com/','http://example.com/','javascript:alert(1)','http://user:pass@localhost:8188/'])h.controller.setFrame(h.frame(url));
  assert.equal(h.posts.length,0);assert.equal(h.intervals.size,0);assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);
});

test('running updates both rails in place and exposes details only through hover and accessibility',t=>{
  const h=connected(t),root=h.get('root'),bar=h.get('workflow-bar'),fill=h.get('workflow-fill');
  h.snapshot(h.frame);assert.equal(root.hidden,false);assert.equal(root.dataset.state,'running');
  assert.match(root.title,/Running/);assert.match(root.title,/2 \/ 8 nodes/);assert.match(root.title,/Sampler Studio/);assert.match(root.title,/3 \/ 12/);
  assert.equal(bar.getAttribute('aria-valuenow'),'25');assert.equal(fill.style.width,'25%');assert.equal(h.get('node-fill').style.width,'25%');
  assert.match(h.get('node-bar').title,/Sampler Studio/);assert.match(root.title,/Elapsed time: 00:05/);
  assert.deepEqual([...h.intervals.values()].map(timer=>timer.ms).sort((a,b)=>a-b),[1000,5000]);
  h.advance(2250);assert.match(root.title,/Elapsed time: 00:07/);
  h.snapshot(h.frame,sample({completed:3,percent:37.5,node:{id:'5',label:'Sampler Studio',value:6,max:12,percent:50}}));
  assert.equal(h.get('root'),root);assert.equal(h.get('workflow-bar'),bar);assert.equal(h.get('workflow-fill'),fill);
  assert.equal(fill.style.width,'37.5%');assert.equal(h.get('node-fill').style.width,'50%');
  assert.equal(bar.getAttribute('aria-valuetext'),'38 percent');assert.equal(h.get('node-bar').getAttribute('aria-valuetext'),'50 percent');
  assert.equal(root.textContent.trim(),'');
});

test('unknown running percentages remain visible and indeterminate rather than inferring completion',t=>{
  const h=connected(t);h.snapshot(h.frame,sample({completed:8,total:8,percent:null,node:{id:'5',label:'Sampler',value:12,max:12,percent:null}}));
  assert.equal(h.get('root').hidden,false);
  for(const name of ['workflow','node']){
    const bar=h.get(name+'-bar');assert.equal(bar.hasAttribute('aria-valuenow'),false);assert.equal(bar.dataset.indeterminate,'true');
    assert.equal(bar.getAttribute('aria-valuetext'),'Progress unavailable');
  }
  assert.match(h.get('root').title,/12 \/ 12/);
});

for(const [status,label] of [['success','Completed'],['error','Failed'],['interrupted','Interrupted']])test(`${status} hides both rails immediately and freezes hover time without inventing 100`,t=>{
  const h=connected(t);h.snapshot(h.frame);
  h.snapshot(h.frame,sample({status,endedAt:initialNow-1000,percent:62.5}));
  const root=h.get('root');assert.equal(root.hidden,true);assert.equal(root.dataset.state,status);
  assert.ok(root.title.includes(label));assert.match(root.title,/Elapsed time: 00:04/);
  assert.equal(h.get('workflow-fill').style.width,'62.5%');assert.equal(h.get('workflow-bar').getAttribute('aria-valuetext'),'63 percent');
  assert.deepEqual([...h.intervals.values()].map(timer=>timer.ms),[5000]);const title=root.title;h.advance(2000);assert.equal(root.title,title);
});

test('terminal snapshots stay hidden even when they report full or unknown progress',t=>{
  const h=connected(t);h.snapshot(h.frame,sample({status:'success',completed:8,percent:100,endedAt:initialNow,node:null}));
  assert.equal(h.get('root').hidden,true);assert.equal(h.get('workflow-fill').style.width,'100%');
  h.snapshot(h.frame,sample({status:'success',completed:8,percent:null,endedAt:initialNow,node:null}));
  assert.equal(h.get('root').hidden,true);assert.equal(h.get('workflow-bar').dataset.indeterminate,'true');
});

test('rounding cannot label unfinished progress as 100 percent',t=>{
  const h=connected(t);h.snapshot(h.frame,sample({percent:99.99,node:{id:'5',label:'Sampler',value:999,max:1000,percent:99.9}}));
  assert.equal(h.get('workflow-bar').getAttribute('aria-valuetext'),'99 percent');assert.equal(h.get('node-bar').getAttribute('aria-valuetext'),'99 percent');
  assert.equal(h.get('workflow-fill').style.width,'99.99%');assert.doesNotMatch(h.get('root').title,/100%/);
});

test('idle hides the rails and a new running prompt reveals fresh progress and timing',t=>{
  const h=connected(t);h.snapshot(h.frame);
  h.snapshot(h.frame,sample({status:'idle',promptId:null,startedAt:null,endedAt:null,completed:0,total:null,percent:null,node:null}));
  assert.equal(h.get('root').hidden,true);assert.match(h.get('root').title,/Elapsed time: —/);
  h.snapshot(h.frame,sample({promptId:'next-run',startedAt:initialNow,completed:0,percent:0,node:null}));
  assert.equal(h.get('root').hidden,false);assert.match(h.get('root').title,/Elapsed time: 00:00/);assert.match(h.get('root').title,/Waiting for node progress/);
  assert.doesNotMatch(h.get('root').title,/Sampler Studio|3 \/ 12/);assert.equal(h.get('workflow-fill').style.width,'0%');
});

test('heartbeat timeout hides the rails and fresh running state reveals them again',t=>{
  const h=connected(t);h.snapshot(h.frame);h.advance(15000);
  const root=h.get('root');assert.equal(root.dataset.state,'disconnected');assert.equal(root.hidden,true);assert.match(root.title,/Monitor disconnected/);
  const title=root.title;assert.equal(h.intervals.size,1);h.advance(5000);assert.equal(root.title,title);
  assert.equal(h.get('workflow-fill').style.width,'25%');assert.doesNotMatch(root.title,/Completed/);
  h.snapshot(h.frame,sample({completed:4,percent:50}));assert.equal(root.dataset.state,'running');assert.equal(root.hidden,false);assert.equal(h.intervals.size,2);
});

test('no bridge response times out while staying hidden without declaring idle or success',t=>{
  const h=connected(t);h.advance(15000);assert.equal(h.get('root').dataset.state,'disconnected');assert.equal(h.get('root').hidden,true);
  assert.match(h.get('root').title,/Elapsed time: —/);assert.equal(h.get('workflow-bar').hasAttribute('aria-valuenow'),false);
});

test('repeated disconnected snapshots neither reveal the rails nor advance stopped elapsed time',t=>{
  const h=connected(t);h.snapshot(h.frame);h.advance(1000);
  h.snapshot(h.frame,sample({status:'disconnected'}));const title=h.get('root').title;
  for(let i=0;i<3;i++){h.advance(5000);h.snapshot(h.frame,sample({status:'disconnected'}));assert.equal(h.get('root').title,title);assert.equal(h.get('root').hidden,true);}
  assert.equal(h.intervals.size,1);
});

test('authenticated ready resends the current subscription without hiding a running snapshot',t=>{
  const h=connected(t),id=h.latest().message.subscriptionId;h.snapshot(h.frame);
  h.emit(h.frame,{channel,version:1,type:'ready'},{origin:'http://localhost:9999'});assert.equal(h.posts.length,1);
  h.ready(h.frame);assert.equal(h.posts.length,2);assert.equal(h.latest().message.subscriptionId,id);assert.equal(h.get('root').dataset.state,'running');assert.equal(h.get('root').hidden,false);
});

test('frame reload rotates its token, hides the rails and rejects old-document progress',t=>{
  const h=connected(t),oldId=h.latest().message.subscriptionId;h.snapshot(h.frame);
  h.frame.dispatchEvent(new h.dom.window.Event('load'));const next=h.latest();
  assert.notEqual(next.message.subscriptionId,oldId);assert.equal(h.latest('unsubscribe').message.subscriptionId,oldId);
  assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);assert.equal(h.intervals.size,1);
  h.snapshot(h.frame,sample({status:'success',percent:100}),{subscriptionId:oldId});assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);
  h.snapshot(h.frame,sample({completed:1,percent:12.5}));assert.equal(h.get('workflow-fill').style.width,'12.5%');assert.equal(h.get('root').hidden,false);
});

test('switching frame hides the rails, removes old load handlers and ignores old-source messages',t=>{
  const h=connected(t),old=h.frame,oldId=h.latest().message.subscriptionId,next=h.makeFrame('http://localhost:8288/');h.snapshot(old);
  h.controller.setFrame(next);const token=h.latest().message.subscriptionId;assert.notEqual(token,oldId);assert.equal(h.get('root').hidden,true);
  const posts=h.posts.length;old.dispatchEvent(new h.dom.window.Event('load'));assert.equal(h.posts.length,posts);
  h.emit(old,{channel,version:1,type:'snapshot',subscriptionId:token,snapshot:sample()});assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);
  h.snapshot(next);assert.equal(h.get('root').dataset.state,'running');assert.equal(h.get('root').hidden,false);
});

test('disconnect and unmount hide the rails, unsubscribe and stop every clock and listener',t=>{
  const h=connected(t);h.snapshot(h.frame);h.controller.setFrame(null);
  assert.equal(h.latest('unsubscribe').frame,h.frame);assert.equal(h.intervals.size,0);assert.equal(h.get('root').dataset.state,'waiting');assert.equal(h.get('root').hidden,true);
  h.controller.setFrame(h.frame);h.snapshot(h.frame);h.controller.unmount();
  assert.equal(h.intervals.size,0);assert.equal(h.host.innerHTML,'');const posts=h.posts.length;
  h.ready(h.frame);h.frame.dispatchEvent(new h.dom.window.Event('load'));h.advance(20000);assert.equal(h.posts.length,posts);
});

for(const patch of [{percent:101},{percent:-1},{completed:-1},{total:'8'},{queueRemaining:-1},{startedAt:'today'},{node:{id:'5',label:'Bad',value:1,max:2,percent:Infinity}}])test(`malformed snapshot ${JSON.stringify(patch)} cannot alter trusted progress`,t=>{
  const h=connected(t);h.snapshot(h.frame);const title=h.get('root').title;h.snapshot(h.frame,sample(patch));
  assert.equal(h.get('workflow-fill').style.width,'25%');assert.equal(h.get('root').title,title);assert.equal(h.get('root').hidden,false);
});

test('node labels stay inert and prompt IDs or private payload fields never enter DOM attributes',t=>{
  const h=connected(t);h.snapshot(h.frame,sample({promptId:'private-prompt-id',prompt:'SECRET PROMPT',path:'C:/private/output.png',node:{id:'<id>',label:'<img src=x onerror=alert(1)>',value:1,max:2,percent:50}}));
  assert.equal(h.host.querySelector('img,script'),null);assert.ok(h.get('root').title.includes('<img src=x onerror=alert(1)>'));assert.equal(h.get('root').textContent.trim(),'');
  assert.doesNotMatch(h.host.innerHTML,/private-prompt-id|SECRET PROMPT|private\/output/);
});

test('Korean hover details and accessible rail labels remain localized without visible text',t=>{
  const h=browser(t);setLocale('ko');h.controller.mount(h.host);const frame=h.frame();h.controller.setFrame(frame);
  h.snapshot(frame);assert.match(h.get('root').title,/실행 중/);assert.match(h.get('root').title,/2 \/ 8 노드/);assert.match(h.get('root').title,/경과 시간: 00:05/);
  assert.equal(h.get('workflow-bar').getAttribute('aria-label'),'워크플로');assert.equal(h.get('node-bar').getAttribute('aria-label'),'현재 노드');
  assert.equal(h.get('node-bar').getAttribute('aria-valuetext'),'25 퍼센트');assert.equal(h.get('root').textContent.trim(),'');
  h.snapshot(frame,sample({status:'interrupted',endedAt:initialNow}));assert.match(h.get('root').title,/중단됨/);assert.equal(h.get('root').hidden,true);
});

test('optional toolbar timer stays hidden before a known execution start without taking toolbar space',t=>{
  const h=browser(t,{timer:true}),timer=h.timerHost.querySelector('[role="timer"]');
  assert.equal(timer.querySelector('[data-execution-time]').textContent,'');
  assert.equal(timer.hidden,true);assert.equal(h.timerHost.hidden,true);
  assert.equal(timer.getAttribute('aria-live'),'off');assert.equal(timer.getAttribute('aria-label'),null);
  assert.equal(timer.querySelector('svg').getAttribute('aria-hidden'),'true');
  assert.equal(h.get('root').textContent.trim(),'');assert.equal(h.get('root').hidden,true);
  assert.equal(h.intervals.size,0);
  h.controller.mount(h.host);
  assert.equal(h.timerHost.innerHTML,'');assert.equal(h.get('root').textContent.trim(),'');
});

test('queued idle state keeps timer hidden and a restored execution snapshot supplies its genuine elapsed time',t=>{
  const h=connected(t,{timer:true}),timer=h.timerHost.querySelector('[role="timer"]'),value=timer.querySelector('[data-execution-time]');
  h.snapshot(h.frame,sample({status:'idle',promptId:null,startedAt:null,completed:0,total:null,percent:null,node:null,queueRemaining:2}));
  h.advance(5000);assert.equal(timer.hidden,true);assert.equal(h.timerHost.hidden,true);assert.equal(value.textContent,'');
  h.snapshot(h.frame,sample({status:'success',startedAt:initialNow-65000,endedAt:initialNow}));
  assert.equal(timer.hidden,false);assert.equal(h.timerHost.hidden,false);assert.equal(value.textContent,'01:05');
  h.advance(5000);assert.equal(value.textContent,'01:05');
  h.frame.dispatchEvent(new h.dom.window.Event('load'));
  assert.equal(timer.hidden,true);assert.equal(h.timerHost.hidden,true);
  h.snapshot(h.frame,sample({startedAt:h.now()-9000}));
  assert.equal(timer.hidden,false);assert.equal(value.textContent,'00:09');
});

test('toolbar timer updates every second in place, formats hours and resets for a new prompt',t=>{
  const h=connected(t,{timer:true}),timer=h.timerHost.querySelector('[role="timer"]'),value=timer.querySelector('[data-execution-time]');
  h.snapshot(h.frame);assert.equal(value.textContent,'00:05');assert.equal(timer.dataset.state,'running');assert.equal(timer.hidden,false);assert.equal(h.timerHost.hidden,false);
  h.advance(999);assert.equal(value.textContent,'00:05');h.advance(1);assert.equal(value.textContent,'00:06');
  assert.equal(h.timerHost.querySelector('[role="timer"]'),timer);
  h.snapshot(h.frame,sample({startedAt:h.now()-3723000}));assert.equal(value.textContent,'01:02:03');
  h.snapshot(h.frame,sample({promptId:'next',startedAt:h.now(),completed:0,percent:0,node:null}));
  assert.equal(value.textContent,'00:00');assert.match(timer.getAttribute('aria-label'),/Elapsed time: 00:00 · Running/);
});

for(const status of ['success','interrupted','error'])test(`toolbar retains the last elapsed value after ${status} while both rails disappear`,t=>{
  const h=connected(t,{timer:true}),timer=h.timerHost.querySelector('[role="timer"]'),value=timer.querySelector('[data-execution-time]');
  h.snapshot(h.frame);h.advance(2250);h.snapshot(h.frame,sample({status,endedAt:h.now()}));
  assert.equal(value.textContent,'00:07');assert.equal(timer.dataset.state,status);assert.equal(h.get('root').hidden,true);
  h.advance(5000);assert.equal(value.textContent,'00:07');assert.equal(timer.hidden,false);
  assert.deepEqual([...h.intervals.values()].map(interval=>interval.ms),[5000]);
});

test('toolbar timer freezes on connection loss and resumes only when fresh running state arrives',t=>{
  const h=connected(t,{timer:true}),timer=h.timerHost.querySelector('[role="timer"]'),value=timer.querySelector('[data-execution-time]');
  h.snapshot(h.frame);h.advance(15000);assert.equal(value.textContent,'00:20');assert.equal(timer.dataset.state,'disconnected');
  h.advance(5000);assert.equal(value.textContent,'00:20');
  h.snapshot(h.frame,sample({status:'disconnected'}));assert.equal(value.textContent,'00:20');
  h.snapshot(h.frame);assert.equal(value.textContent,'00:25');assert.equal(timer.dataset.state,'running');
});

test('timer unmount and host replacement remove old content, timers and subscriptions',t=>{
  const h=connected(t,{timer:true});h.snapshot(h.frame);
  const replacement=h.dom.window.document.createElement('span');h.timerHost.after(replacement);
  h.controller.mount(h.host,{timerHost:replacement});
  assert.equal(h.timerHost.innerHTML,'');assert.equal(h.intervals.size,0);assert.equal(replacement.querySelector('[data-execution-time]').textContent,'');assert.equal(replacement.hidden,true);
  h.controller.setFrame(h.frame);h.snapshot(h.frame);h.controller.unmount();
  assert.equal(replacement.innerHTML,'');assert.equal(h.host.innerHTML,'');assert.equal(h.intervals.size,0);
  const posts=h.posts.length;h.advance(20000);h.ready(h.frame);assert.equal(h.posts.length,posts);
});

test('toolbar timer has Korean accessible labels and retains localized terminal status',t=>{
  const h=browser(t,{timer:true});setLocale('ko');h.controller.mount(h.host,{timerHost:h.timerHost});
  const frame=h.frame();h.controller.setFrame(frame);h.snapshot(frame);
  const timer=h.timerHost.querySelector('[role="timer"]');assert.equal(timer.getAttribute('aria-label'),'경과 시간: 00:05 · 실행 중');
  h.snapshot(frame,sample({status:'interrupted',endedAt:initialNow}));
  assert.equal(timer.getAttribute('aria-label'),'경과 시간: 00:05 · 중단됨');
});
