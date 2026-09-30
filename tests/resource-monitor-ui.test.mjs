import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {createResourceMonitor} from '../src/resource-monitor.js';
import {setLocale} from '../src/i18n.js';

const GiB=1024**3;
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const reading=(patch={})=>({sampledAt:'2026-09-27T11:00:00Z',cpu:{usagePercent:20},memory:{usedBytes:16*GiB,totalBytes:32*GiB},gpus:[{id:'gpu-a',name:'Local GPU',usagePercent:100,memoryUsedBytes:6*GiB,memoryTotalBytes:12*GiB,temperatureC:62}],gpuStatus:'available',intervalMs:2000,...patch});
const response=data=>({ok:true,json:async()=>data});
function fixture(t,{fetchImpl=async()=>response(reading()),storageBlocked=false,collapsed=false,narrow=false}={}){
  setLocale('en');
  const dom=new JSDOM('<!doctype html><html><body><aside class="sidebar"><div id="resources"></div></aside></body></html>',{url:'http://127.0.0.1:4173/',pretendToBeVisual:true});
  const {window:win}=dom,{document:doc}=win,element=doc.getElementById('resources');
  let hidden=false;
  Object.defineProperty(doc,'hidden',{get:()=>hidden,configurable:true});
  win.matchMedia=()=>({matches:true});
  if(narrow)doc.documentElement.classList.add('sidebar-collapsed');
  if(collapsed)win.localStorage.setItem('awiw.resources-collapsed','true');
  if(storageBlocked)Object.defineProperty(win,'localStorage',{get(){throw new Error('Storage blocked');}});
  t.mock.timers.enable({apis:['setTimeout']});
  let monitor=createResourceMonitor({element,fetchImpl,intervalMs:2000,timeoutMs:8000});
  t.after(()=>{monitor.dispose();dom.window.close();setLocale('en');});
  return {win,doc,element,get monitor(){return monitor;},find:selector=>element.querySelector(selector),value:name=>element.querySelector(`[data-resource-value="${name}"]`).textContent,
    visibility(value){hidden=value;doc.dispatchEvent(new win.Event('visibilitychange'));},
    remount(){monitor.dispose();monitor=createResourceMonitor({element,fetchImpl,intervalMs:2000,timeoutMs:8000});return monitor;},
    advance:ms=>t.mock.timers.tick(ms),
  };
}

test('one shell resource monitor shares refresh requests and schedules only after the current sample finishes',async t=>{
  const calls=[];let finish;
  const f=fixture(t,{fetchImpl:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
  assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/comfy/system/resources');assert.equal(calls[0].options.cache,'no-store');
  await Promise.all([f.monitor.refresh(),f.monitor.refresh()]);f.advance(4000);assert.equal(calls.length,1);
  finish(response(reading()));await tick();assert.equal(f.element.dataset.state,'live');
  f.advance(1999);assert.equal(calls.length,1);f.advance(1);assert.equal(calls.length,2);
  await f.monitor.refresh();assert.equal(calls.length,2);
  finish(response(reading({cpu:{usagePercent:45}})));await tick();assert.equal(f.value('cpu'),'45%');
  f.advance(2000);assert.equal(calls.length,3);
});

test('hidden pages stop polling, mark their last reading stale, and refresh immediately on return',async t=>{
  let calls=0;
  const f=fixture(t,{fetchImpl:async()=>{calls++;return response(reading());}});await tick();assert.equal(calls,1);
  f.visibility(true);assert.equal(f.element.dataset.state,'stale');assert.match(f.find('[data-resource-status]').textContent,/Last reading/);
  f.advance(60000);await f.monitor.refresh();assert.equal(calls,1);
  f.visibility(false);await tick();assert.equal(calls,2);assert.equal(f.element.dataset.state,'live');
  f.advance(2000);await tick();assert.equal(calls,3);
});

test('disposing aborts in-flight sampling, removes the tooltip, and ignores late replies and events',async t=>{
  let finish,calls=0,signal;
  const f=fixture(t,{fetchImpl:(_url,options)=>{calls++;signal=options.signal;return new Promise(resolve=>{finish=resolve;});}});
  const before=f.element.textContent;f.monitor.dispose();assert.equal(signal.aborted,true);assert.equal(f.doc.querySelector('[role="tooltip"]'),null);
  finish(response(reading()));await tick();assert.equal(f.element.textContent,before);
  f.visibility(true);f.visibility(false);f.advance(60000);await f.monitor.refresh();assert.equal(calls,1);
});

test('failed samples keep previous readings clearly stale and recover without resetting collapse',async t=>{
  let fail=false;
  const f=fixture(t,{collapsed:true,fetchImpl:async()=>{if(fail)throw new Error('Offline');return response(reading());}});await tick();
  fail=true;await f.monitor.refresh();assert.equal(f.element.dataset.state,'stale');assert.equal(f.element.dataset.pressure,'unknown');assert.equal(f.value('ram'),'16.0 / 32.0 GiB');assert.equal(f.element.dataset.collapsed,'true');
  fail=false;f.advance(2000);await tick();assert.equal(f.element.dataset.state,'live');assert.equal(f.element.dataset.collapsed,'true');
});

test('a stalled request times out and the monitor retries instead of remaining stuck loading',async t=>{
  let calls=0,signal;
  const f=fixture(t,{fetchImpl:(_url,options)=>{
    calls++;signal=options.signal;
    if(calls>1)return Promise.resolve(response(reading()));
    return new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(new Error('Aborted')),{once:true}));
  }});
  f.advance(7999);assert.equal(signal.aborted,false);assert.equal(calls,1);
  f.advance(1);await tick();assert.equal(signal.aborted,true);assert.equal(f.element.dataset.state,'unavailable');
  f.advance(2000);await tick();assert.equal(calls,2);assert.equal(f.element.dataset.state,'live');
});

test('unavailable or malformed samples show unknown values instead of zero usage',async t=>{
  let data=null;
  const f=fixture(t,{fetchImpl:async()=>response(data)});await tick();
  assert.equal(f.element.dataset.state,'unavailable');assert.equal(f.value('cpu'),'—');assert.equal(f.value('gpu'),'—');assert.equal(f.value('vram'),'—');
  data=reading({cpu:{usagePercent:null},memory:{usedBytes:null,totalBytes:null},gpus:[],gpuStatus:'unavailable'});await f.monitor.refresh();
  assert.equal(f.value('cpu'),'—');assert.equal(f.value('gpu'),'—');assert.equal(f.value('ram'),'— / — GiB');assert.equal(f.value('temperature'),'—');assert.match(f.find('.resource-monitor-summary').textContent,/VRAM — · RAM —/);
  assert.equal(f.find('[data-resource-picker]').hidden,true);assert.equal(f.find('[data-resource-gpu-name]').textContent,'GPU readings unavailable');
  assert.doesNotMatch(f.find('.resource-monitor-summary').textContent,/0%/);
});

test('full GPU workload is normal; warnings track RAM and VRAM capacity at 85 and 95 percent',async t=>{
  let data=reading();const f=fixture(t,{fetchImpl:async()=>response(data)});await tick();
  assert.equal(f.value('gpu'),'100%');assert.equal(f.element.dataset.pressure,'normal');assert.equal(f.find('[data-resource-status]').textContent,'Live');
  data=reading({memory:{usedBytes:85*GiB,totalBytes:100*GiB}});await f.monitor.refresh();
  assert.equal(f.element.dataset.pressure,'elevated');assert.equal(f.find('[data-resource-memory="ram"]').dataset.pressure,'elevated');assert.match(f.find('[data-resource-status]').textContent,/Memory usage is elevated/);
  data=reading({gpus:[{...reading().gpus[0],memoryUsedBytes:95*GiB,memoryTotalBytes:100*GiB}]});await f.monitor.refresh();
  assert.equal(f.element.dataset.pressure,'high');assert.match(f.find('.resource-monitor-summary').textContent,/VRAM 95% · RAM 50%/);assert.equal(f.find('[data-resource-memory="vram"] .resource-monitor-track span').style.width,'95%');assert.match(f.find('[data-resource-status]').textContent,/Memory nearly full/);
  f.find('button').click();assert.equal(f.find('#resource-monitor-details').hidden,true);assert.match(f.find('button').getAttribute('aria-label'),/VRAM 95% · RAM 50%/);
});

test('collapse preference survives recreation and remains usable when storage is blocked',async t=>{
  const f=fixture(t);await tick();
  f.find('button').click();assert.equal(f.win.localStorage.getItem('awiw.resources-collapsed'),'true');assert.equal(f.find('button').getAttribute('aria-expanded'),'false');
  f.remount();await tick();assert.equal(f.element.dataset.collapsed,'true');assert.equal(f.find('#resource-monitor-details').hidden,true);
  f.find('button').click();assert.equal(f.win.localStorage.getItem('awiw.resources-collapsed'),'false');assert.equal(f.find('button').getAttribute('aria-expanded'),'true');
});

test('blocked storage does not prevent monitoring or collapse controls',async t=>{
  const f=fixture(t,{storageBlocked:true});await tick();assert.equal(f.element.dataset.state,'live');
  assert.doesNotThrow(()=>f.find('button').click());assert.equal(f.element.dataset.collapsed,'true');
  assert.doesNotThrow(()=>f.find('button').click());assert.equal(f.element.dataset.collapsed,'false');
});

test('multiple GPU names are safe text and the chosen device persists through missing readings and remounts',async t=>{
  const a=reading().gpus[0],b={...a,id:'gpu-b',name:'<img src=x onerror="bad()">',usagePercent:33,memoryUsedBytes:3*GiB};
  let data=reading({gpus:[a,b]});const f=fixture(t,{fetchImpl:async()=>response(data)});await tick();
  assert.equal(f.find('[data-resource-picker]').hidden,false);assert.equal(f.element.querySelector('img'),null);assert.equal(f.find('select').options[1].textContent,b.name);
  f.find('select').value=b.id;f.find('select').dispatchEvent(new f.win.Event('change'));assert.equal(f.value('gpu'),'33%');assert.equal(f.win.localStorage.getItem('awiw.resources-gpu'),b.id);
  data=reading({gpus:[a]});await f.monitor.refresh();assert.equal(f.value('gpu'),'100%');
  data=reading({gpus:[a,b]});await f.monitor.refresh();assert.equal(f.find('select').value,b.id);assert.equal(f.value('gpu'),'33%');
  f.remount();await tick();assert.equal(f.find('select').value,b.id);assert.equal(f.value('gpu'),'33%');
});

test('a collapsed sidebar exposes resource detail on keyboard focus and Escape dismisses it accurately',async t=>{
  const f=fixture(t,{narrow:true});await tick();const button=f.find('button'),tooltip=f.doc.querySelector('[role="tooltip"]');
  assert.equal(tooltip.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
  button.focus();assert.equal(tooltip.hidden,false);assert.equal(button.getAttribute('aria-describedby'),tooltip.id);assert.match(tooltip.textContent,/VRAM 6.0 \/ 12.0 GiB/);
  assert.equal(button.getAttribute('aria-expanded'),'true');
  f.doc.dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(tooltip.hidden,true);assert.equal(button.hasAttribute('aria-describedby'),false);assert.equal(button.getAttribute('aria-expanded'),'false');
  button.click();assert.equal(tooltip.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');
  f.doc.body.click();assert.equal(tooltip.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
});

test('touch focus and click keep the first tapped tooltip open; second tap or outside click dismisses it',async t=>{
  const f=fixture(t,{narrow:true});await tick();const button=f.find('button'),tooltip=f.doc.querySelector('[role="tooltip"]');
  const touchEvent=name=>{const event=new f.win.Event(name);Object.defineProperty(event,'pointerType',{value:'touch'});return event;};
  button.dispatchEvent(touchEvent('pointerenter'));assert.equal(tooltip.hidden,true);
  button.focus();button.click();button.dispatchEvent(touchEvent('pointerleave'));
  assert.equal(tooltip.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');assert.equal(button.getAttribute('aria-describedby'),tooltip.id);
  button.dispatchEvent(touchEvent('pointerenter'));button.click();button.dispatchEvent(touchEvent('pointerleave'));
  assert.equal(tooltip.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
  button.dispatchEvent(touchEvent('pointerenter'));button.click();button.dispatchEvent(touchEvent('pointerleave'));assert.equal(tooltip.hidden,false);
  f.doc.body.click();assert.equal(tooltip.hidden,true);assert.equal(button.hasAttribute('aria-describedby'),false);
});

test('unchanged polling samples do not repeat live-region announcements while real status changes do',async t=>{
  let fail=false;
  const f=fixture(t,{fetchImpl:async()=>{if(fail)throw new Error('Offline');return response(reading());}});await tick();
  const status=f.find('[data-resource-status]'),mutations=[];
  const observer=new f.win.MutationObserver(records=>mutations.push(...records));observer.observe(status,{childList:true,characterData:true,subtree:true});t.after(()=>observer.disconnect());
  await f.monitor.refresh();await f.monitor.refresh();await tick();
  assert.equal(status.textContent,'Live');assert.equal(mutations.length,0,'identical live text is not replaced');
  fail=true;await f.monitor.refresh();await tick();assert.equal(status.textContent,'Last reading');assert.ok(mutations.length>0,'live to stale is announced');
  mutations.length=0;await f.monitor.refresh();await tick();assert.equal(mutations.length,0,'repeated stale results are not announced again');
  fail=false;await f.monitor.refresh();await tick();assert.equal(status.textContent,'Live');assert.ok(mutations.length>0,'recovery is announced');
});

test('language changes update visible titles and accessible descriptions without starting another sampler',async t=>{
  let calls=0;const f=fixture(t,{fetchImpl:async()=>{calls++;return response(reading());}});await tick();
  setLocale('ko');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));
  assert.equal(f.find('.resource-monitor-title').textContent,'내 PC');assert.equal(f.element.getAttribute('aria-label'),'PC 리소스');assert.match(f.find('button').getAttribute('aria-label'),/리소스 모니터 접기/);assert.equal(f.find('[data-resource-status]').textContent,'실시간');assert.equal(calls,1);
  setLocale('en');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));assert.equal(f.find('.resource-monitor-title').textContent,'This PC');assert.equal(calls,1);
});
