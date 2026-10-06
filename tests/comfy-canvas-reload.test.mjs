import test from 'node:test';
import assert from 'node:assert/strict';
import {createComfyCanvasReload} from '../src/comfy-canvas-reload.js';

class Events {
  listeners=new Map();
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);}
  removeEventListener(type,fn){this.listeners.get(type)?.delete(fn);}
  fire(type,event={}){for(const fn of [...this.listeners.get(type)||[]])fn(event);}
}
function fixture(t){
  const old={setTimeout:globalThis.setTimeout,clearTimeout:globalThis.clearTimeout};
  const timers=new Map();let clock=0,id=0;
  globalThis.setTimeout=(fn,ms)=>{timers.set(++id,{fn,at:clock+ms});return id;};globalThis.clearTimeout=id=>timers.delete(id);
  const scope=new Events(),changes=[],posts=[];
  const controller=createComfyCanvasReload({eventTarget:scope,onChange:(frame,state,previous)=>changes.push({frame,state,previous}),now:()=>clock});
  // Each WindowProxy has its own identity, including after a document reload.
  function frame(port=8188){const result=Object.assign(new Events(),{dataset:{source:`http://127.0.0.1:${port}/`},src:`http://127.0.0.1:${port}/`});result.contentWindow={postMessage(message,origin){posts.push({message,origin,frame:result});}};return result;}
  const current=frame();controller.track(current);controller.activate(current);
  const message=(data,{target=current,source=target.contentWindow,origin=new URL(target.dataset.source).origin}={})=>scope.fire('message',{source,origin,data:{channel:'awiw-comfy-workflow-import',version:1,...data}});
  let announced=null;
  const ready=(sessionId,options)=>{if(!options?.target||options.target===current)announced=sessionId;message({type:'ready',sessionId},options);};
  const reply=(sessionId,{request=posts.at(-1)?.message,...options}={})=>message({type:'result',requestId:request?.requestId,ok:true,data:{sessionId,formats:['comfy-ui']}},options);
  const failure=(code,options={})=>message({type:'result',requestId:posts.at(-1)?.message.requestId,ok:false,error:{code}},options);
  const advance=ms=>{const end=clock+ms;for(let count=0;count<1000;count++){const next=[...timers].filter(([,value])=>value.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!next)break;clock=next[1].at;timers.delete(next[0]);next[1].fn();}clock=end;};
  t.after(()=>{controller.suspend();Object.assign(globalThis,old);});
  return {controller,current,frame,scope,posts,changes,timers,ready,reply,failure,message,advance,
    begin:(suffix='one',baseline=announced)=>{controller.begin(current,`${current.dataset.source}?awiw_reload=${suffix}`);if(baseline)reply(baseline);},state:()=>controller.state(current)};
}

test('a canceled navigation stays unconfirmed instead of accepting the old live document',t=>{
  const f=fixture(t);f.ready('old');f.begin();
  f.ready('old');assert.equal(f.posts.length,1);assert.equal(f.state().phase,'loading');
  f.current.fire('load');f.reply('old');assert.equal(f.state().phase,'loading');
  f.advance(30000);assert.equal(f.state().phase,'loading');f.reply('old');assert.equal(f.state().phase,'unconfirmed');
  assert.equal(f.changes.filter(change=>change.state===null).length,0);
  assert.equal(f.timers.size,0);
});

test('a new session must finish restoring its workflow before the reload succeeds, even before load',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.ready('new');
  assert.equal(f.state().phase,'loading');f.failure('no-workflow');
  f.advance(750);assert.equal(f.posts.length,3);f.reply('new');
  assert.equal(f.state(),null);assert.equal(f.timers.size,0);
  f.current.fire('load');f.ready('new');assert.equal(f.changes.filter(change=>change.state===null).length,1);
  assert.ok(f.posts.every(post=>post.message.type==='discover'&&post.message.channel==='awiw-comfy-workflow-import'));
});

test('the bounded preflight obtains a baseline when the initial ready broadcast was missed',t=>{
  const f=fixture(t);f.begin();assert.equal(f.current.src,f.current.dataset.source);
  assert.equal(f.posts.length,1);f.reply('old');assert.match(f.current.src,/awiw_reload=one/);
  f.current.fire('load');f.reply('old');assert.equal(f.state().phase,'loading');
  f.ready('new');f.reply('new');assert.equal(f.state(),null);
});

test('a frame that navigated while hidden uses a fresh baseline and cannot report a canceled reload as success',t=>{
  const f=fixture(t);f.ready('A');f.controller.suspend();
  f.ready('B'); // The hidden document's broadcast is not observed by the controller.
  f.controller.activate(f.current);f.begin('one',null);
  assert.equal(f.current.src,f.current.dataset.source,'even a previously known document is probed before navigation');
  f.reply('B');assert.match(f.current.src,/awiw_reload=one/);
  f.advance(30000);f.reply('B');assert.equal(f.state().phase,'unconfirmed');
  assert.equal(f.changes.some(change=>change.state===null),false);
});

test('an unanswered fresh preflight cannot use a cached session to declare a later reply a new document',t=>{
  const f=fixture(t);f.ready('A');f.begin('one',null);f.advance(1500);
  assert.match(f.current.src,/awiw_reload=one/);f.advance(28500);f.reply('B');
  assert.equal(f.state().phase,'unconfirmed');assert.equal(f.changes.some(change=>change.state===null),false);
});

test('plain Comfy without AWIW retains load-based reload after a bounded unavailable preflight',t=>{
  const f=fixture(t);f.begin();f.advance(1499);assert.equal(f.current.src,f.current.dataset.source);
  f.advance(1);assert.match(f.current.src,/awiw_reload=one/);assert.equal(f.state().phase,'loading');
  f.current.fire('load');assert.equal(f.state(),null);assert.equal(f.timers.size,0);
});

test('only matching source, origin, channel, protocol and outstanding request can prove readiness',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.current.fire('load');
  const request=f.posts.at(-1).message;
  f.reply('new',{source:{}});f.reply('new',{origin:'http://127.0.0.1:8189'});
  f.message({type:'result',requestId:'wrong',ok:true,data:{sessionId:'new'}});
  f.message({channel:'other',type:'result',requestId:request.requestId,ok:true,data:{sessionId:'new'}});
  f.message({version:2,type:'result',requestId:request.requestId,ok:true,data:{sessionId:'new'}});
  assert.equal(f.state().phase,'loading');f.reply('new');assert.equal(f.state(),null);
});

test('late new document readiness recovers an unconfirmed reload without requiring another navigation',t=>{
  const f=fixture(t);f.ready('old');f.begin();const target=f.current.src;
  f.advance(30000);f.reply('old');assert.equal(f.state().phase,'unconfirmed');
  f.ready('new');f.reply('new');assert.equal(f.state(),null);assert.equal(f.current.src,target);
});

test('a late result from an expired attempt cannot complete a retry, and load alone is not success',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.current.fire('load');const oldRequest=f.posts.at(-1).message;
  f.advance(30000);f.reply('old');f.begin('two');
  f.reply('previous-new',{request:oldRequest});assert.equal(f.state().phase,'loading');
  f.current.fire('load');assert.equal(f.state().phase,'loading');
  f.reply('old');assert.equal(f.state().phase,'loading');
  f.ready('new');f.reply('new');assert.equal(f.state(),null);
});

test('suspending cancels timers and requests, preserves the frame, and verifies its document on return',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.current.fire('load');const oldRequest=f.posts.at(-1).message;
  f.controller.suspend();assert.equal(f.timers.size,0);assert.equal(f.scope.listeners.get('message').size,0);
  f.reply('stale',{request:oldRequest});assert.equal(f.state().phase,'loading');
  f.current.fire('load');f.advance(2000);f.controller.activate(f.current);
  assert.equal(f.posts.length,3);f.reply('new');assert.equal(f.state(),null);
});

test('a hidden reload never changes another active frame and its deadline is respected on return',t=>{
  const f=fixture(t);f.ready('old');f.begin();const other=f.frame(8189);f.controller.activate(other);
  f.ready('other',{target:other});f.current.fire('load');f.advance(40000);
  assert.equal(f.controller.state(other),null);assert.equal(f.state().phase,'loading');
  f.controller.activate(f.current);assert.equal(f.state().phase,'loading');
  f.reply('new');assert.equal(f.state(),null);
});

test('a server that never replies at the deadline is not presented as an available existing canvas',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.advance(30000);
  assert.equal(f.posts.length,2);assert.equal(f.state().phase,'loading');
  f.advance(1500);assert.equal(f.state().phase,'failed');assert.equal(f.timers.size,0);
  assert.equal(f.changes.some(change=>change.state?.phase==='unconfirmed'),false);
  f.ready('new');f.reply('new');assert.equal(f.state(),null,'late genuine readiness still recovers');
});

test('a late fresh document can finish restoring its workflow after the reload was already marked failed',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.advance(31500);assert.equal(f.state().phase,'failed');
  f.ready('new');f.failure('no-workflow');assert.equal(f.state().phase,'failed');
  const count=f.posts.length;f.advance(749);assert.equal(f.posts.length,count);
  f.advance(1);assert.equal(f.posts.length,count+1);f.reply('new');assert.equal(f.state(),null);
  assert.equal(f.timers.size,0);
});

test('late startup retries are bounded and duplicate or old ready signals cannot extend their window',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.advance(31500);assert.equal(f.state().phase,'failed');
  const before=f.posts.length;f.ready('old');f.advance(1000);assert.equal(f.posts.length,before);
  f.ready('new');f.failure('workflow-loading');
  for(let step=0;step<10;step++){f.advance(750);f.ready('new');f.failure('no-workflow');}
  f.advance(500);assert.equal(f.timers.size,0);assert.equal(f.state().phase,'failed');
  f.ready('new');f.failure('no-workflow');assert.equal(f.timers.size,0,'a repeated notification can check once, but cannot restart polling');
});

test('forget removes listeners, timers, and matching pending requests without touching any workflow',t=>{
  const f=fixture(t);f.ready('old');f.begin();f.ready('new');const request=f.posts.at(-1).message;
  f.controller.forget(f.current);assert.equal(f.timers.size,0);assert.equal(f.current.listeners.get('load').size,0);
  f.reply('new',{request});f.current.fire('load');assert.equal(f.state(),null);
  assert.equal(f.changes.filter(change=>change.state===null).length,0);
  assert.ok(f.posts.every(post=>post.message.type==='discover'));
});
