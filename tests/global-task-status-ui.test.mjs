import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {JSDOM} from 'jsdom';
import {createGlobalTaskStatus} from '../src/global-task-status.js';

const job=(changes={})=>({id:'a'.repeat(32),titleEn:'Image generation',titleKo:'이미지 생성',target:'FLUX.3',status:'running',phase:'loading',progress:null,...changes});
const snapshot=(items=[],changes={})=>({items,total:items.length,availability:{status:'ready',failedSources:[]},...changes});
async function until(check){for(let n=0;n<50&&!check();n++)await tick();assert.ok(check(),'Expected state did not arrive');}
function setup(t){
  const dom=new JSDOM('<!doctype html><header><button hidden type="button"></button></header>',{url:'http://localhost/'}),doc=dom.window.document,element=doc.querySelector('button');
  let hidden=false,sequence=0,language='en';const timers=new Map(),requests=[],navigations=[];
  Object.defineProperty(doc,'visibilityState',{get:()=>hidden?'hidden':'visible'});
  dom.window.setTimeout=(fn,ms)=>{timers.set(++sequence,{fn,ms});return sequence;};dom.window.clearTimeout=id=>timers.delete(id);
  const fetchImpl=(url,options)=>new Promise((resolve,reject)=>requests.push({url,options,resolve,reject}));
  const ui=createGlobalTaskStatus({element,navigate:(...args)=>navigations.push(args),fetchImpl,locale:()=>language});
  t.after(()=>{ui.dispose();dom.window.close();});
  return{dom,doc,element,ui,timers,requests,navigations,
    async respond(data,index=requests.length-1){requests[index].resolve(Response.json(data));await until(()=>![...timers.values()].some(timer=>timer.ms===8000));},
    async poll(ms){const entry=[...timers].find(([,timer])=>timer.ms===ms);assert.ok(entry,'Expected timer '+ms);timers.delete(entry[0]);entry[1].fn();await tick();},
    hide(value){hidden=value;doc.dispatchEvent(new dom.window.Event('visibilitychange'));},
    focus(){dom.window.dispatchEvent(new dom.window.Event('focus'));},
    language(value){language=value;ui.refresh();},
  };
}

test('shared shell status starts idle, shows live work and real node steps, and hides on terminal snapshot without replacing controls',async t=>{
  const f=setup(t);assert.equal(f.element.hidden,true);assert.equal(f.requests[0].url,'/api/activity/work?limit=8');
  await f.respond(snapshot());await f.poll(3000);await f.respond(snapshot([job()]));
  const title=f.element.querySelector('[data-work-title]'),track=f.element.querySelector('[role="progressbar"]');
  assert.equal(f.element.hidden,false);assert.match(title.textContent,/Image generation.*FLUX.3/);assert.equal(track.dataset.mode,'indeterminate');assert.equal(track.hasAttribute('aria-valuenow'),false);
  await f.poll(1500);await f.respond(snapshot([job({phase:'sampling',progress:{completed:2,total:8,unit:'steps',scope:'node',label:'KSampler'}})]));
  assert.equal(f.element.querySelector('[data-work-title]'),title);assert.equal(f.element.querySelector('[role="progressbar"]'),track);assert.equal(track.dataset.mode,'determinate');assert.equal(track.getAttribute('aria-valuenow'),'25');assert.match(track.getAttribute('aria-label'),/Current node/);assert.match(f.element.textContent,/2\/8 steps/);
  const announcement=f.doc.querySelector('[role="status"]').textContent;
  f.element.focus();f.element.click();assert.deepEqual(f.navigations,[['tasks','all?id='+'a'.repeat(32)]]);
  await f.poll(1500);await f.respond(snapshot([job({phase:'sampling',progress:{completed:3,total:8,unit:'steps',scope:'node'}})]));
  assert.equal(f.doc.activeElement,f.element);assert.equal(f.doc.querySelector('[role="status"]').textContent,announcement,'Step ticks do not repeatedly announce');
  await f.poll(1500);await f.respond(snapshot());assert.equal(f.element.hidden,true);assert.match(f.doc.querySelector('[role="status"]').textContent,/finished/);
});

test('snapshot count stays exact across capped rows and never invents a combined progress percentage',async t=>{
  const f=setup(t);await f.respond(snapshot([job({status:'queued'}),job({id:'b'.repeat(32),target:'LTX',progress:{completed:10,total:20,unit:'frames'}})],{total:12}));
  assert.equal(f.element.dataset.state,'running');assert.match(f.element.textContent,/LTX/);assert.match(f.element.textContent,/\+11/);assert.match(f.element.textContent,/50%/);assert.match(f.element.title,/12 active tasks/);
  await f.poll(1500);await f.respond(snapshot([job({status:'queued',progress:{completed:0,total:8,unit:'steps'}})]));
  assert.equal(f.element.dataset.state,'queued');assert.match(f.element.textContent,/Queued/);assert.doesNotMatch(f.element.textContent,/%|steps/);assert.equal(f.element.querySelector('[role="progressbar"]').dataset.mode,'waiting');
});

test('failed and partial refreshes retain observed active work as stale, recover, and do not claim new work on initial failure',async t=>{
  const f=setup(t);f.requests[0].reject(new Error('offline'));await until(()=>[...f.timers.values()].some(timer=>timer.ms===6000));assert.equal(f.element.hidden,true);
  await f.poll(6000);await f.respond(snapshot([job()]));await f.poll(1500);
  f.requests.at(-1).resolve(Response.json({error:'offline'},{status:503}));await until(()=>[...f.timers.values()].some(timer=>timer.ms===3000));
  assert.equal(f.element.hidden,false);assert.equal(f.element.dataset.state,'stale');assert.match(f.element.textContent,/Status update delayed/);
  await f.poll(3000);await f.respond(snapshot([],{availability:{status:'partial',failedSources:['comfy']}}));
  assert.equal(f.element.hidden,false);assert.match(f.element.textContent,/FLUX.3/);
  await f.poll(6000);await f.respond(snapshot());assert.equal(f.element.hidden,true);
});

test('visibility and focus coalesce refreshes, hidden tabs suspend polling, and locale changes only repaint',async t=>{
  const f=setup(t);f.focus();f.focus();assert.equal(f.requests.length,1,'Only one request at a time');
  await f.respond(snapshot([job()]));f.hide(true);assert.equal(f.timers.size,0);
  f.focus();assert.equal(f.requests.length,1);f.hide(false);assert.equal(f.requests.length,2);
  f.focus();assert.equal(f.requests.length,2);await f.respond(snapshot([job()]));
  f.language('ko');assert.match(f.element.textContent,/이미지 생성/);assert.match(f.element.textContent,/모델 로딩 중/);assert.equal(f.requests.length,2);
  f.hide(true);f.hide(false);assert.equal(f.requests.length,3);f.hide(true);await f.respond(snapshot([job()]));assert.equal(f.timers.size,0,'Finishing a hidden request does not restart polling');
});

test('dispose aborts outstanding reads and ignores late work without rescheduling',async t=>{
  const f=setup(t);const signal=f.requests[0].options.signal;
  f.ui.dispose();assert.equal(signal.aborted,true);assert.equal(f.timers.size,0);
  f.requests[0].resolve(Response.json(snapshot([job()])));await tick();await tick();
  assert.equal(f.element.hidden,true);assert.equal(f.timers.size,0);assert.equal(f.doc.querySelector('[role="status"]'),null);
});

test('a request ignoring abort still times out and cannot block future reads or overwrite their results',async t=>{
  const f=setup(t);await f.respond(snapshot([job()]));await f.poll(1500);
  const hung=f.requests.at(-1);await f.poll(8000);assert.equal(hung.options.signal.aborted,true);assert.equal(f.element.dataset.state,'stale');
  await f.poll(3000);await f.respond(snapshot([job({phase:'saving'})]));assert.match(f.element.textContent,/Saving/);
  hung.resolve(Response.json(snapshot()));await tick();await tick();assert.equal(f.element.hidden,false);assert.match(f.element.textContent,/Saving/);
});
