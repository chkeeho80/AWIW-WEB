import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {JSDOM} from 'jsdom';
import {createResourceMonitor} from '../src/resource-monitor.js';
import {setLocale} from '../src/i18n.js';

const GiB=1024**3;
const resourceCss=readFileSync(new URL('../src/resource-monitor.css',import.meta.url),'utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const reading=(patch={})=>({sampledAt:'2026-09-27T11:00:00Z',cpu:{usagePercent:20},memory:{usedBytes:16*GiB,totalBytes:32*GiB},gpus:[{id:'gpu-a',name:'Local GPU',usagePercent:100,memoryUsedBytes:6*GiB,memoryTotalBytes:12*GiB,temperatureC:62}],gpuStatus:'available',intervalMs:2000,...patch});
const response=data=>({ok:true,json:async()=>data});
function fixture(t,{fetchImpl=async()=>response(reading()),storageBlocked=false,collapsed=false,narrow=false,styled=false}={}){
  setLocale('en');
  const dom=new JSDOM('<!doctype html><html><body><aside class="sidebar"><div id="resources"></div></aside></body></html>',{url:'http://127.0.0.1:4173/',pretendToBeVisual:true});
  const {window:win}=dom,{document:doc}=win,element=doc.getElementById('resources');
  if(styled){const style=doc.createElement('style');style.textContent=resourceCss;doc.head.append(style);}
  let hidden=false;
  Object.defineProperty(doc,'hidden',{get:()=>hidden,configurable:true});
  win.matchMedia=()=>({matches:true});
  if(narrow)doc.documentElement.classList.add('sidebar-collapsed');
  if(collapsed)win.localStorage.setItem('awiw.resources-collapsed','true');
  if(storageBlocked)Object.defineProperty(win,'localStorage',{get(){throw new Error('Storage blocked');}});
  t.mock.timers.enable({apis:['setTimeout']});
  let monitor=createResourceMonitor({element,fetchImpl,intervalMs:2000,timeoutMs:8000});
  t.after(()=>{monitor.dispose();dom.window.close();setLocale('en');});
  const find=selector=>element.querySelector(selector)||doc.querySelector('.resource-monitor-popover')?.querySelector(selector);
  return {win,doc,element,get monitor(){return monitor;},find,value:name=>find(`[data-resource-value="${name}"]`).textContent,
    visibility(value){hidden=value;doc.dispatchEvent(new win.Event('visibilitychange'));},
    remount(){monitor.dispose();monitor=createResourceMonitor({element,fetchImpl,intervalMs:2000,timeoutMs:8000});return monitor;},
    advance:ms=>t.mock.timers.tick(ms),
  };
}

test('one shell resource monitor shares refresh requests and schedules only after the current sample finishes',async t=>{
  const calls=[];let finish;
  const f=fixture(t,{fetchImpl:(url,options)=>{calls.push({url,options});return new Promise(resolve=>{finish=resolve;});}});
  assert.equal(calls.length,1);assert.equal(calls[0].url,'/api/comfy/system/resources');assert.equal(calls[0].options.cache,'no-store');
  const status=f.find('[data-resource-status]');
  assert.equal(status.classList.contains('sr-only'),true,'loading does not add a separate visible footer');
  assert.equal(status.getAttribute('role'),'status');assert.equal(status.hasAttribute('aria-hidden'),false);
  await Promise.all([f.monitor.refresh(),f.monitor.refresh()]);f.advance(4000);assert.equal(calls.length,1);
  finish(response(reading()));await tick();assert.equal(f.element.dataset.state,'live');
  assert.equal(status.textContent,'Live');assert.equal(status.classList.contains('sr-only'),true);
  assert.equal(f.find('.resource-monitor-title').textContent,'This PC');assert.match(f.find('button').getAttribute('aria-label'),/Live/);assert.match(f.find('button').title,/Live/);
  f.advance(1999);assert.equal(calls.length,1);f.advance(1);assert.equal(calls.length,2);
  await f.monitor.refresh();assert.equal(calls.length,2);
  finish(response(reading({cpu:{usagePercent:45}})));await tick();assert.equal(f.value('cpu'),'45%');
  f.advance(2000);assert.equal(calls.length,3);
});

test('hidden pages stop polling, mark their last reading stale, and refresh immediately on return',async t=>{
  let calls=0;
  const f=fixture(t,{fetchImpl:async()=>{calls++;return response(reading());}});await tick();assert.equal(calls,1);
  f.visibility(true);assert.equal(f.element.dataset.state,'stale');assert.match(f.find('[data-resource-status]').textContent,/Last reading/);
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false,'stale readings stay visible');
  assert.match(f.find('button').getAttribute('aria-label'),/Last reading/);
  f.advance(60000);await f.monitor.refresh();assert.equal(calls,1);
  f.visibility(false);await tick();assert.equal(calls,2);assert.equal(f.element.dataset.state,'live');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);
  f.advance(2000);await tick();assert.equal(calls,3);
});

test('disposing aborts in-flight sampling, removes the popover, and ignores late replies and events',async t=>{
  let finish,calls=0,signal;
  const f=fixture(t,{fetchImpl:(_url,options)=>{calls++;signal=options.signal;return new Promise(resolve=>{finish=resolve;});}});
  const before=f.element.textContent;f.monitor.dispose();assert.equal(signal.aborted,true);assert.equal(f.doc.querySelector('.resource-monitor-popover'),null);
  finish(response(reading()));await tick();assert.equal(f.element.textContent,before);
  f.visibility(true);f.visibility(false);f.advance(60000);await f.monitor.refresh();assert.equal(calls,1);
});

test('failed samples keep previous readings clearly stale and recover without resetting collapse',async t=>{
  let fail=false;
  const f=fixture(t,{collapsed:true,fetchImpl:async()=>{if(fail)throw new Error('Offline');return response(reading());}});await tick();
  fail=true;await f.monitor.refresh();assert.equal(f.element.dataset.state,'stale');assert.equal(f.element.dataset.pressure,'unknown');assert.equal(f.value('ram'),'16.0 / 32.0 GiB');assert.equal(f.element.dataset.collapsed,'true');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false);assert.equal(f.find('[data-resource-status]').textContent,'Last reading');
  assert.match(f.find('button').getAttribute('aria-label'),/Last reading/);
  fail=false;f.advance(2000);await tick();assert.equal(f.element.dataset.state,'live');assert.equal(f.element.dataset.collapsed,'true');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);assert.match(f.find('button').getAttribute('aria-label'),/Live/);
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
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false);assert.match(f.find('[data-resource-status]').textContent,/unavailable/i);
  f.advance(2000);await tick();assert.equal(calls,2);assert.equal(f.element.dataset.state,'live');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);
});

test('unavailable or malformed samples show unknown values instead of zero usage',async t=>{
  let data=null;
  const f=fixture(t,{fetchImpl:async()=>response(data)});await tick();
  assert.equal(f.element.dataset.state,'unavailable');assert.equal(f.value('cpu'),'—');assert.equal(f.value('gpu'),'—');assert.equal(f.value('vram'),'—');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false);assert.match(f.find('button').getAttribute('aria-label'),/unavailable/i);
  data=reading({cpu:{usagePercent:null},memory:{usedBytes:null,totalBytes:null},gpus:[],gpuStatus:'unavailable'});await f.monitor.refresh();
  assert.equal(f.value('cpu'),'—');assert.equal(f.value('gpu'),'—');assert.equal(f.value('ram'),'— / — GiB');assert.equal(f.value('temperature'),'—');assert.match(f.find('.resource-monitor-summary').textContent,/VRAM — · RAM —/);
  assert.equal(f.find('[data-resource-picker]').hidden,true);assert.equal(f.find('[data-resource-gpu-name]').textContent,'GPU readings unavailable');
  assert.doesNotMatch(f.find('.resource-monitor-summary').textContent,/0%/);
});

test('full GPU utilization stays separate from RAM and VRAM capacity warnings at 85 and 95 percent',async t=>{
  let data=reading();const f=fixture(t,{fetchImpl:async()=>response(data)});await tick();
  assert.equal(f.value('gpu'),'100%');assert.equal(f.element.dataset.pressure,'normal');assert.equal(f.find('[data-resource-status]').textContent,'Live');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true,'a busy GPU alone does not show a warning');
  assert.equal(f.find('[data-resource-load="gpu"]').dataset.load,'high','full utilization still highlights the GPU reading');
  data=reading({memory:{usedBytes:85*GiB,totalBytes:100*GiB}});await f.monitor.refresh();
  assert.equal(f.element.dataset.pressure,'elevated');assert.equal(f.find('[data-resource-memory="ram"]').dataset.pressure,'elevated');assert.match(f.find('[data-resource-status]').textContent,/Memory usage is elevated/);
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false);assert.equal(f.find('[data-resource-status]').textContent,'Memory usage is elevated');
  assert.match(f.find('button').title,/Live\n.*Memory usage is elevated/s);
  data=reading({gpus:[{...reading().gpus[0],memoryUsedBytes:95*GiB,memoryTotalBytes:100*GiB}]});await f.monitor.refresh();
  assert.equal(f.element.dataset.pressure,'high');assert.match(f.find('.resource-monitor-summary').textContent,/VRAM 95% · RAM 50%/);assert.equal(f.find('[data-resource-memory="vram"] .resource-monitor-track span').style.width,'95%');assert.match(f.find('[data-resource-status]').textContent,/Memory nearly full/);
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),false);assert.equal(f.find('[data-resource-status]').textContent,'Memory nearly full');
  assert.equal(f.element.dataset.state,'live','memory pressure is not a lost resource connection');
  assert.equal(f.find('[data-resource-status]').getAttribute('role'),'status');assert.equal(f.find('[data-resource-status]').hasAttribute('aria-hidden'),false);
  f.find('button').click();assert.equal(f.find('#resource-monitor-details').hidden,true);assert.match(f.find('button').getAttribute('aria-label'),/VRAM 95% · RAM 50%/);
  data=reading();await f.monitor.refresh();
  assert.equal(f.element.dataset.pressure,'normal');assert.equal(f.find('[data-resource-status]').textContent,'Live');assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);
});

test('CPU and GPU values each change color at 85 and 95 percent, then clear their colors for invalid or stale readings',async t=>{
  let data=reading({cpu:{usagePercent:6},gpus:[{...reading().gpus[0],usagePercent:99}]}),fail=false;
  const f=fixture(t,{styled:true,fetchImpl:async()=>{if(fail)throw new Error('Offline');return response(data);}});await tick();
  const row=name=>f.find(`[data-resource-load="${name}"]`),color=name=>f.win.getComputedStyle(row(name).querySelector('dd')).color;
  assert.equal(row('cpu').dataset.load,'normal');assert.equal(color('cpu'),'var(--ink)');
  assert.equal(row('gpu').dataset.load,'high');assert.equal(color('gpu'),'var(--danger,#b73d3d)');
  assert.equal(f.win.getComputedStyle(row('gpu').querySelector('dt')).color,'var(--danger,#b73d3d)');
  assert.match(row('gpu').title,/GPU utilization: 99% · Near full utilization/);
  assert.equal(f.element.dataset.pressure,'normal','processor load does not fabricate a memory warning');
  for(const [cpu,gpu,cpuLoad,gpuLoad] of [[85,94,'elevated','elevated'],[95,84,'high','normal'],[100,100,'high','high']]){
    data=reading({cpu:{usagePercent:cpu},gpus:[{...reading().gpus[0],usagePercent:gpu}]});await f.monitor.refresh();
    assert.equal(row('cpu').dataset.load,cpuLoad);assert.equal(row('gpu').dataset.load,gpuLoad);
    const expected=load=>load==='high'?'var(--danger,#b73d3d)':load==='elevated'?'var(--warning,#956413)':'var(--ink)';
    assert.equal(color('cpu'),expected(cpuLoad));assert.equal(color('gpu'),expected(gpuLoad));
    assert.equal(f.find('[data-resource-status]').textContent,'Live');assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);
  }
  fail=true;await f.monitor.refresh();
  assert.equal(f.value('cpu'),'100%');assert.equal(f.value('gpu'),'100%');
  assert.equal(row('cpu').dataset.load,'unknown');assert.equal(row('gpu').dataset.load,'unknown');assert.equal(color('cpu'),'var(--ink)');assert.equal(color('gpu'),'var(--ink)');
  assert.doesNotMatch(row('cpu').title,/Near full utilization/);
  fail=false;data=reading({cpu:{usagePercent:101},gpus:[{...reading().gpus[0],usagePercent:null}]});await f.monitor.refresh();
  assert.equal(f.value('cpu'),'—');assert.equal(f.value('gpu'),'—');assert.equal(row('cpu').dataset.load,'unknown');assert.equal(row('gpu').dataset.load,'unknown');
  assert.equal(color('cpu'),'var(--ink)');assert.equal(color('gpu'),'var(--ink)');
});

test('collapsed-sidebar hover retains live CPU and GPU load colors and restores the same rows on close',async t=>{
  let data=reading({cpu:{usagePercent:85},gpus:[{...reading().gpus[0],usagePercent:99}]});
  const f=fixture(t,{narrow:true,styled:true,fetchImpl:async()=>response(data)});await tick();
  const button=f.find('button'),cpu=f.find('[data-resource-load="cpu"]'),gpu=f.find('[data-resource-load="gpu"]'),popover=f.doc.querySelector('.resource-monitor-popover');
  button.dispatchEvent(new f.win.Event('pointerenter'));
  assert.equal(popover.contains(cpu),true);assert.equal(popover.contains(gpu),true);
  assert.equal(f.win.getComputedStyle(cpu.querySelector('dd')).color,'var(--warning,#956413)');assert.equal(f.win.getComputedStyle(gpu.querySelector('dd')).color,'var(--danger,#b73d3d)');
  data=reading({cpu:{usagePercent:99},gpus:[{...reading().gpus[0],usagePercent:85}]});await f.monitor.refresh();
  assert.equal(cpu.dataset.load,'high');assert.equal(gpu.dataset.load,'elevated');
  assert.equal(f.win.getComputedStyle(cpu.querySelector('dd')).color,'var(--danger,#b73d3d)');assert.equal(f.win.getComputedStyle(gpu.querySelector('dd')).color,'var(--warning,#956413)');
  f.doc.body.click();assert.equal(f.element.contains(cpu),true);assert.equal(f.element.contains(gpu),true);
  assert.equal(f.win.getComputedStyle(cpu.querySelector('dd')).color,'var(--danger,#b73d3d)');assert.equal(f.win.getComputedStyle(gpu.querySelector('dd')).color,'var(--warning,#956413)');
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
  assert.equal(f.find('[data-resource-load="gpu"]').dataset.load,'normal');
  data=reading({gpus:[a]});await f.monitor.refresh();assert.equal(f.value('gpu'),'100%');
  assert.equal(f.find('[data-resource-load="gpu"]').dataset.load,'high');
  data=reading({gpus:[a,b]});await f.monitor.refresh();assert.equal(f.find('select').value,b.id);assert.equal(f.value('gpu'),'33%');
  assert.equal(f.find('[data-resource-load="gpu"]').dataset.load,'normal');
  f.remount();await tick();assert.equal(f.find('select').value,b.id);assert.equal(f.value('gpu'),'33%');
});

test('collapsed-sidebar hover moves the original resource card into an accessible popover and restores it on close',async t=>{
  const f=fixture(t,{narrow:true,collapsed:true});await tick();
  const button=f.find('button'),details=f.find('#resource-monitor-details'),select=f.find('select'),status=f.find('[data-resource-status]'),popover=f.doc.querySelector('.resource-monitor-popover');
  assert.ok(popover);assert.equal(popover.id,'resource-monitor-popover');assert.equal(popover.getAttribute('role'),'dialog');assert.equal(popover.getAttribute('aria-label'),'PC resources');assert.equal(popover.hidden,true);
  assert.equal(f.doc.querySelector('[role="tooltip"]'),null);assert.equal(button.getAttribute('aria-controls'),popover.id);assert.equal(button.getAttribute('aria-expanded'),'false');
  button.dispatchEvent(new f.win.Event('pointerenter'));
  assert.equal(popover.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');assert.equal(popover.querySelector('#resource-monitor-details'),details);assert.equal(details.hidden,false);
  assert.equal(popover.querySelector('select'),select);assert.equal(popover.querySelector('[data-resource-status]'),status);assert.equal(f.element.querySelector('#resource-monitor-details'),null);
  assert.equal(popover.querySelector('[data-resource-popover-title]').textContent,'This PC');assert.equal(f.value('vram'),'6.0 / 12.0 GiB');assert.equal(f.value('ram'),'16.0 / 32.0 GiB');
  assert.equal(f.element.dataset.collapsed,'true');assert.equal(f.win.localStorage.getItem('awiw.resources-collapsed'),'true','preview leaves the expanded-card preference unchanged');
  f.doc.dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
  assert.equal(popover.hidden,true);assert.equal(f.element.querySelector('#resource-monitor-details'),details);assert.equal(details.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
  assert.equal(f.doc.querySelectorAll('#resource-monitor-details').length,1);assert.equal(f.element.dataset.collapsed,'true');assert.equal(f.win.localStorage.getItem('awiw.resources-collapsed'),'true');
});

test('hover transfer reaches the resource card and closes only after the final 150 ms leave delay',async t=>{
  const f=fixture(t,{narrow:true});await tick();const button=f.find('button'),popover=f.doc.querySelector('.resource-monitor-popover'),details=f.find('#resource-monitor-details');
  button.dispatchEvent(new f.win.Event('pointerenter'));assert.equal(popover.hidden,false);
  button.dispatchEvent(new f.win.MouseEvent('pointerleave',{relatedTarget:popover}));assert.equal(popover.hidden,false);
  f.advance(75);popover.dispatchEvent(new f.win.Event('pointerenter'));f.advance(500);assert.equal(popover.hidden,false,'entering the card cancels the icon leave timer');
  popover.dispatchEvent(new f.win.MouseEvent('pointerleave',{relatedTarget:f.doc.body}));f.advance(149);assert.equal(popover.hidden,false);f.advance(1);
  assert.equal(popover.hidden,true);assert.equal(f.element.querySelector('#resource-monitor-details'),details);assert.equal(details.hidden,false,'closing a preview restores the original uncollapsed preference');
});

test('keyboard focus can enter the GPU picker without dismissing the resource card, then Escape or outside click closes it',async t=>{
  const a=reading().gpus[0],b={...a,id:'gpu-b',name:'Second GPU',usagePercent:33};
  const f=fixture(t,{narrow:true,fetchImpl:async()=>response(reading({gpus:[a,b]}))});await tick();
  const button=f.find('button'),details=f.find('#resource-monitor-details'),select=f.find('select'),popover=f.doc.querySelector('.resource-monitor-popover');
  button.focus();assert.equal(popover.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');select.focus();f.advance(500);
  assert.equal(f.doc.activeElement,select);assert.equal(popover.hidden,false,'focus moving into the card retains it');assert.equal(popover.contains(select),true);
  button.dispatchEvent(new f.win.Event('pointerenter'));assert.equal(f.doc.activeElement,select,'reopening an already visible preview does not detach the focused picker');assert.equal(popover.querySelector('#resource-monitor-details'),details);
  select.click();assert.equal(popover.hidden,false,'an interactive card descendant is not an outside click');
  select.value=b.id;select.dispatchEvent(new f.win.Event('change'));assert.equal(f.value('gpu'),'33%');assert.equal(f.win.localStorage.getItem('awiw.resources-gpu'),b.id);
  popover.dispatchEvent(new f.win.MouseEvent('pointerleave',{relatedTarget:f.doc.body}));f.advance(500);assert.equal(popover.hidden,false,'the focused picker keeps the card open after pointer leave');
  select.dispatchEvent(new f.win.KeyboardEvent('keydown',{key:'Escape',bubbles:true}));assert.equal(popover.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');assert.equal(f.element.querySelector('#resource-monitor-details'),details);
  button.click();assert.equal(popover.hidden,false);f.doc.body.click();assert.equal(popover.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
});

test('touch focus and click pin the first tapped resource card; second tap or outside click dismisses it',async t=>{
  const f=fixture(t,{narrow:true});await tick();const button=f.find('button'),popover=f.doc.querySelector('.resource-monitor-popover');
  const touchEvent=name=>{const event=new f.win.Event(name);Object.defineProperty(event,'pointerType',{value:'touch'});return event;};
  button.dispatchEvent(touchEvent('pointerenter'));assert.equal(popover.hidden,true);
  button.focus();button.click();button.blur();button.dispatchEvent(touchEvent('pointerleave'));
  f.advance(500);assert.equal(popover.hidden,false);assert.equal(button.getAttribute('aria-expanded'),'true');assert.equal(button.getAttribute('aria-controls'),popover.id);
  button.dispatchEvent(touchEvent('pointerenter'));button.click();button.dispatchEvent(touchEvent('pointerleave'));
  f.advance(500);assert.equal(popover.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
  button.dispatchEvent(touchEvent('pointerenter'));button.click();button.dispatchEvent(touchEvent('pointerleave'));f.advance(500);assert.equal(popover.hidden,false);
  f.doc.body.click();assert.equal(popover.hidden,true);assert.equal(button.getAttribute('aria-expanded'),'false');
});

test('the portaled resource card updates live rows, pressure and stale state through the existing single poller',async t=>{
  const a=reading().gpus[0],b={...a,id:'gpu-b',name:'Second GPU',usagePercent:33,memoryUsedBytes:3*GiB};
  let calls=0,fail=false,data=reading({gpus:[a,b]});
  const f=fixture(t,{narrow:true,fetchImpl:async()=>{calls++;if(fail)throw new Error('Offline');return response(data);}});await tick();
  const button=f.find('button'),details=f.find('#resource-monitor-details'),status=f.find('[data-resource-status]'),popover=f.doc.querySelector('.resource-monitor-popover');
  button.dispatchEvent(new f.win.Event('pointerenter'));assert.equal(calls,1,'opening the existing card starts no second sampler');
  const select=f.find('select');select.focus();
  data=reading({cpu:{usagePercent:45},memory:{usedBytes:95*GiB,totalBytes:100*GiB},gpus:[a,b]});f.advance(2000);await tick();
  assert.equal(calls,2);assert.equal(popover.querySelector('#resource-monitor-details'),details);assert.equal(f.value('cpu'),'45%');assert.equal(f.value('ram'),'95.0 / 100.0 GiB');
  assert.equal(f.doc.activeElement,select,'a live sample preserves focus in the existing GPU picker');
  assert.equal(f.element.dataset.pressure,'high');assert.equal(popover.dataset.pressure,'high');assert.equal(popover.dataset.state,'live');assert.equal(status.textContent,'Memory nearly full');assert.equal(status.classList.contains('sr-only'),false);
  fail=true;f.advance(2000);await tick();assert.equal(calls,3);assert.equal(popover.dataset.state,'stale');assert.equal(popover.dataset.pressure,'unknown');assert.equal(f.value('cpu'),'45%');assert.equal(status.textContent,'Last reading');
  fail=false;data=reading({gpus:[a,b]});f.advance(2000);await tick();assert.equal(calls,4);assert.equal(popover.dataset.state,'live');assert.equal(popover.dataset.pressure,'normal');assert.equal(status.textContent,'Live');
  f.doc.body.click();assert.equal(f.element.querySelector('#resource-monitor-details'),details);f.advance(2000);await tick();assert.equal(calls,5,'closing the preview retains the original poll schedule');
});

test('resizing repositions the resource card while sidebar expansion, mobile viewport and disposal restore it',async t=>{
  const f=fixture(t,{narrow:true,collapsed:true});await tick();const button=f.find('button'),details=f.find('#resource-monitor-details'),popover=f.doc.querySelector('.resource-monitor-popover');
  const open=()=>{button.dispatchEvent(new f.win.Event('pointerenter'));assert.equal(popover.hidden,false);assert.equal(popover.contains(details),true);};
  Object.defineProperties(f.win,{innerWidth:{value:800,configurable:true},innerHeight:{value:400,configurable:true}});
  Object.defineProperties(popover,{offsetWidth:{value:240},offsetHeight:{value:280}});
  button.getBoundingClientRect=()=>({left:760,right:790,top:350,height:40});f.element.closest('.sidebar').getBoundingClientRect=()=>({right:790});
  open();f.win.dispatchEvent(new f.win.Event('resize'));assert.equal(popover.hidden,false);assert.equal(popover.contains(details),true);
  assert.equal(popover.style.left,'552px');assert.equal(popover.style.top,'112px','the visible card stays inside viewport edges');
  f.win.matchMedia=()=>({matches:false});f.win.dispatchEvent(new f.win.Event('resize'));assert.equal(popover.hidden,true);assert.equal(f.element.querySelector('#resource-monitor-details'),details);
  f.win.matchMedia=()=>({matches:true});
  open();f.doc.documentElement.classList.remove('sidebar-collapsed');await tick();assert.equal(popover.hidden,true);assert.equal(f.element.querySelector('#resource-monitor-details'),details);assert.equal(button.getAttribute('aria-controls'),details.id);assert.equal(button.getAttribute('aria-expanded'),'false');
  f.doc.documentElement.classList.add('sidebar-collapsed');await tick();open();f.win.dispatchEvent(new f.win.Event('scroll'));assert.equal(popover.hidden,true);assert.equal(f.element.querySelector('#resource-monitor-details'),details);
  open();popover.dispatchEvent(new f.win.MouseEvent('pointerleave',{relatedTarget:f.doc.body}));f.monitor.dispose();assert.equal(f.doc.querySelector('.resource-monitor-popover'),null);assert.equal(f.element.querySelector('#resource-monitor-details'),details);assert.equal(details.hidden,true);
  f.advance(1000);assert.equal(f.doc.querySelector('.resource-monitor-popover'),null);assert.equal(f.element.querySelector('#resource-monitor-details'),details);assert.equal(f.win.localStorage.getItem('awiw.resources-collapsed'),'true');
});

test('an open resource card follows language changes without replacing its live controls or starting another poller',async t=>{
  let calls=0;const f=fixture(t,{narrow:true,fetchImpl:async()=>{calls++;return response(reading());}});await tick();
  const button=f.find('button'),details=f.find('#resource-monitor-details'),select=f.find('select'),popover=f.doc.querySelector('.resource-monitor-popover');
  button.dispatchEvent(new f.win.Event('pointerenter'));setLocale('ko');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));
  assert.equal(popover.hidden,false);assert.equal(popover.getAttribute('aria-label'),'PC 리소스');assert.equal(popover.querySelector('[data-resource-popover-title]').textContent,'내 PC');
  assert.equal(popover.querySelector('#resource-monitor-details'),details);assert.equal(popover.querySelector('select'),select);assert.equal(f.find('[data-resource-status]').textContent,'실시간');assert.equal(calls,1);
  setLocale('en');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));assert.equal(popover.getAttribute('aria-label'),'PC resources');assert.equal(popover.querySelector('[data-resource-popover-title]').textContent,'This PC');assert.equal(calls,1);
});

test('unchanged polling samples do not repeat live-region announcements while real status changes do',async t=>{
  let fail=false;
  const f=fixture(t,{fetchImpl:async()=>{if(fail)throw new Error('Offline');return response(reading());}});await tick();
  const status=f.find('[data-resource-status]'),mutations=[];
  const observer=new f.win.MutationObserver(records=>mutations.push(...records));observer.observe(status,{childList:true,characterData:true,subtree:true});t.after(()=>observer.disconnect());
  await f.monitor.refresh();await f.monitor.refresh();await tick();
  assert.equal(status.textContent,'Live');assert.equal(mutations.length,0,'identical live text is not replaced');
  assert.equal(status.classList.contains('sr-only'),true);assert.equal(status.getAttribute('role'),'status');assert.equal(status.hasAttribute('aria-hidden'),false);
  fail=true;await f.monitor.refresh();await tick();assert.equal(status.textContent,'Last reading');assert.ok(mutations.length>0,'live to stale is announced');
  assert.equal(status.classList.contains('sr-only'),false);assert.ok(status.title,'the last sample time remains inspectable');
  mutations.length=0;await f.monitor.refresh();await tick();assert.equal(mutations.length,0,'repeated stale results are not announced again');
  fail=false;await f.monitor.refresh();await tick();assert.equal(status.textContent,'Live');assert.ok(mutations.length>0,'recovery is announced');
  assert.equal(status.classList.contains('sr-only'),true);
});

test('language changes update visible titles and accessible descriptions without starting another sampler',async t=>{
  let calls=0;const f=fixture(t,{fetchImpl:async()=>{calls++;return response(reading());}});await tick();
  setLocale('ko');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));
  assert.equal(f.find('.resource-monitor-title').textContent,'내 PC');assert.equal(f.element.getAttribute('aria-label'),'PC 리소스');assert.match(f.find('button').getAttribute('aria-label'),/리소스 모니터 접기/);assert.equal(f.find('[data-resource-status]').textContent,'실시간');assert.equal(calls,1);
  assert.equal(f.find('[data-resource-load="gpu"]').title,'GPU 사용률: 100% · 최대 사용률에 가까움');
  assert.equal(f.find('[data-resource-status]').classList.contains('sr-only'),true);assert.match(f.find('button').title,/실시간/);
  setLocale('en');f.win.dispatchEvent(new f.win.Event('awiw:languagechange'));assert.equal(f.find('.resource-monitor-title').textContent,'This PC');assert.equal(calls,1);
});
