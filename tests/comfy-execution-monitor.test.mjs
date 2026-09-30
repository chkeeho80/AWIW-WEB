import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { installExecutionMonitor } from '../resources/awiw-comfy-nodes/web/ExecutionProgress/execution_monitor.js';

const CHANNEL = 'awiw-comfy-execution';
const graph = {'1': {class_type:'Model Studio',inputs:{}}, '2':{class_type:'Sampler Studio',inputs:{model:['1',0]}}, '3':{class_type:'Save Image',inputs:{image:['2',0]}}};
const tick = () => new Promise(resolve => setImmediate(resolve));
function fixture(t, fetcher=async()=>({queue_running:[]})) {
  const dom = new JSDOM('<html><head></head><body></body></html>');
  const sent=[],parent={postMessage:(data,origin)=>sent.push({data,origin})};
  const scope=Object.assign(new EventTarget(),{parent,document:dom.window.document,location:{ancestorOrigins:['http://127.0.0.1:4173']}});
  const calls=[],api=Object.assign(new EventTarget(),{clientId:'ours',fetchApi:async path=>{calls.push(path);return{ok:true,json:()=>fetcher(path)};}});
  const monitor=installExecutionMonitor({api,scope});
  t.after(()=>{monitor.dispose();dom.window.close();});
  function subscribe(overrides={},eventOverrides={}) {
    const event=new Event('message');Object.assign(event,{source:parent,origin:'http://127.0.0.1:4173',
      data:{channel:CHANNEL,version:1,type:'subscribe',subscriptionId:'one',...overrides},...eventOverrides});scope.dispatchEvent(event);
  }
  function emit(type,detail){api.dispatchEvent(new CustomEvent(type,{detail}));}
  return{dom,scope,api,monitor,sent,calls,subscribe,emit,last:()=>sent.at(-1)?.data.snapshot};
}

test('only matching loopback parent can subscribe; payload never contains prompt inputs',async t=>{
  const secretGraph={...graph,'1':{...graph['1'],inputs:{privatePrompt:'PRIVATE TEXT',path:'C:/private'}}};
  const f=fixture(t,async()=>({queue_running:[[1,'job',secretGraph,{client_id:'ours'},['3']]]}));
  f.subscribe({}, {origin:'https://evil.test'});f.subscribe({}, {source:{}});f.subscribe({version:2});
  assert.equal(f.calls.length,0);assert.equal(f.dom.window.document.documentElement.classList.contains('awiw-execution-hosted'),false);
  f.subscribe();await tick();assert.equal(f.last().promptId,'job');assert.equal(f.last().startedAt,null);
  assert.equal(f.last().total,3);assert.equal(f.last().status,'running');
  assert.equal(f.dom.window.document.documentElement.classList.contains('awiw-execution-hosted'),true);
  assert.doesNotMatch(JSON.stringify(f.sent),/PRIVATE TEXT|C:\/private|privatePrompt/);
  assert.ok(f.sent.every(item=>item.origin==='http://127.0.0.1:4173'));
});

test('heartbeat refreshes snapshot without polling queue; unsubscribe restores native HUD',async t=>{
  const f=fixture(t);f.subscribe();await tick();f.subscribe();f.subscribe();assert.deepEqual(f.calls,['/queue']);
  f.subscribe({type:'unsubscribe',subscriptionId:'wrong'});assert.equal(f.dom.window.document.documentElement.classList.contains('awiw-execution-hosted'),true);
  f.subscribe({type:'unsubscribe'});assert.equal(f.dom.window.document.documentElement.classList.contains('awiw-execution-hosted'),false);
  const count=f.sent.length;f.emit('execution_start',{prompt_id:'job'});assert.equal(f.sent.length,count);
});

test('actual queue graph arrives after execution_start; node complete does not finish workflow',async t=>{
  const f=fixture(t,async()=>({queue_running:[[0,'job',graph,{client_id:'ours'},['3']]]}));
  f.subscribe();await tick();f.emit('execution_start',{prompt_id:'job'});await tick();
  f.emit('execution_cached',{prompt_id:'job',nodes:['1']});
  f.emit('executing','2');f.emit('progress',{prompt_id:'job',node:'2',value:10,max:10});
  assert.equal(f.last().status,'running');assert.equal(f.last().node.percent,100);assert.ok(f.last().percent<100);
  f.emit('executing',null);assert.equal(f.last().status,'running');
  f.emit('execution_success',{prompt_id:'job'});assert.equal(f.last().status,'success');assert.equal(f.last().percent,100);
});

test('reconnect reconciles authoritative history, not empty-queue success',async t=>{
  let complete=false;
  const f=fixture(t,async path=>path==='/queue'?{queue_running:complete?[]:[[0,'job',graph,{client_id:'ours'},['3']]]}:
    {job:{prompt:[0,'job',graph,{},['3']],status:{messages:[['execution_interrupted',{prompt_id:'job'}]]}}});
  f.subscribe();await tick();f.emit('execution_start',{prompt_id:'job'});await tick();
  f.emit('executing','2');f.emit('progress',{prompt_id:'job',node:'2',value:2,max:10});
  f.emit('reconnecting');assert.equal(f.last().status,'disconnected');
  complete=true;f.emit('reconnected');await tick();assert.equal(f.last().status,'interrupted');assert.ok(f.last().percent<100);
});

test('initial recovery ignores jobs submitted by another client',async t=>{
  const f=fixture(t,async()=>({queue_running:[[0,'theirs',graph,{client_id:'different'},['3']]]}));
  f.subscribe();await tick();assert.equal(f.last().promptId,null);assert.equal(f.last().status,'idle');
});

test('broadcast progress from unowned API jobs cannot adopt an unrelated execution',async t=>{
  const f=fixture(t,async()=>({queue_running:[[0,'unowned',graph,{},['3']]]}));
  f.subscribe();await tick();
  f.emit('progress_state',{prompt_id:'unowned',nodes:{'2':{state:'running',value:4,max:10}}});
  for(let n=0;n<20;n++){f.emit('progress',{prompt_id:'unowned',node:'2',value:4,max:10});await tick();}
  assert.equal(f.last().promptId,null);assert.equal(f.last().status,'idle');
  assert.equal(f.calls.length,1,'foreign progress does not cause queue polling on every sampler step');
});

test('reconnect adopts the next running job of this client after missing a batch transition',async t=>{
  let id='first';
  const f=fixture(t,async()=>({queue_running:[[0,id,graph,{client_id:'ours'},['3']]]}));
  f.subscribe();await tick();f.emit('execution_start',{prompt_id:id});await tick();
  f.emit('reconnecting');id='second';f.emit('reconnected');await tick();
  assert.equal(f.last().promptId,'second');assert.equal(f.last().status,'running');assert.equal(f.last().startedAt,null);
});

test('old queue responses cannot replace newer execution',async t=>{
  const resolvers=[];const f=fixture(t,()=>new Promise(resolve=>resolvers.push(resolve)));
  f.subscribe();f.emit('execution_start',{prompt_id:'old'});f.emit('execution_start',{prompt_id:'new'});
  await tick();resolvers[2]({queue_running:[[0,'new',graph,{},['3']]]});await tick();
  resolvers[1]({queue_running:[[0,'old',graph,{},['3']]]});resolvers[0]({queue_running:[]});await tick();
  assert.equal(f.last().promptId,'new');assert.equal(f.last().total,3);
});

test('standalone and non-loopback frames do not install parent relay',()=>{
  const api=new EventTarget(),scope={addEventListener(){throw Error('must not subscribe');}};scope.parent=scope;
  assert.equal(installExecutionMonitor({api,scope}),null);
  assert.equal(installExecutionMonitor({api,scope:{...scope,parent:{},location:{ancestorOrigins:['https://remote.test']}}}),null);
});
