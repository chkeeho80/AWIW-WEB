import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {bindComposerSplitters,readPanelGeometry} from '../src/composer-regions.js';

test('panel geometry reads shared and scoped CSS tokens with compact defaults',()=>{
  const dom=new JSDOM('<main></main>'),host=dom.window.document.querySelector('main'),root=dom.window.document.documentElement;
  assert.deepEqual(readPanelGeometry(host),{dividerWidth:12,collapsedWidth:20});
  root.style.setProperty('--panel-divider-width','18px');root.style.setProperty('--panel-collapsed-width','26px');
  assert.deepEqual(readPanelGeometry(host),{dividerWidth:18,collapsedWidth:26});
  host.style.setProperty('--composer-divider-width','16px');host.style.setProperty('--composer-collapsed-width','24px');
  assert.deepEqual(readPanelGeometry(host),{dividerWidth:16,collapsedWidth:24});
  assert.deepEqual(readPanelGeometry(null),{dividerWidth:12,collapsedWidth:20});dom.window.close();
});

function setup(options = {}) {
  const dom = new JSDOM('<main><section id="panel"><textarea>Keep this draft</textarea><video></video></section><div id="divider" aria-label="Resize panel" aria-controls="panel"></div></main>', {url:'http://localhost',pretendToBeVisual:true});
  const {window} = dom, host = window.document.querySelector('main'), panel = host.querySelector('#panel'), handle = host.querySelector('#divider');
  if (options.viewport) window.innerWidth = options.viewport;
  if (options.hidden) panel.hidden = true;
  let width = options.hostWidth ?? 1200, collapsed = false;
  host.getBoundingClientRect = () => ({width});
  panel.getBoundingClientRect = () => ({width:collapsed ? 0 : parseFloat(host.style.getPropertyValue('--panel-width')) || (options.panelWidth ?? 420)});
  const splitter = {selector:'#divider',panel:'#panel',variable:'--panel-width',min:300,maxRatio:.7,isCollapsed:()=>collapsed,...options.splitter};
  if (options.duplicate) host.insertAdjacentHTML('beforeend','<div id="second-divider"></div>');
  const binder = bindComposerSplitters(host,{key:'test.regions',...options,splitters:[splitter,...(options.duplicate ? [{...splitter,selector:'#second-divider'}] : [])]});
  const pointer = (type,x,id=1) => {
    const event = new window.MouseEvent(type,{clientX:x,button:0,bubbles:true});
    Object.defineProperty(event,'pointerId',{value:id});
    handle.dispatchEvent(event);
  };
  const press = (key,shiftKey=false) => handle.dispatchEvent(new window.KeyboardEvent('keydown',{key,shiftKey,bubbles:true,cancelable:true}));
  return {dom,window,host,panel,handle,binder,pointer,press,width:value=>{width=value;},collapse:value=>{collapsed=value;},close:()=>{binder.dispose();window.close();}};
}

test('right-side boundary drag and keyboard resizing keep the source and video nodes',()=>{
  const f=setup({splitter:{direction:-1}}), input=f.panel.querySelector('textarea'),video=f.panel.querySelector('video');
  input.focus();input.setSelectionRange(3,8);
  f.pointer('pointerdown',600);f.pointer('pointermove',500);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'520px');
  assert.equal(f.window.localStorage.getItem('test.regions.--panel-width'),null);
  f.pointer('pointerup',500);
  assert.equal(f.window.localStorage.getItem('test.regions.--panel-width'),'520');
  f.press('ArrowLeft',true);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'568px');
  assert.equal(f.panel.querySelector('textarea'),input);assert.equal(input.value,'Keep this draft');assert.equal(input.selectionStart,3);
  assert.equal(f.panel.querySelector('video'),video);f.close();
});

test('fractional viewport clamps to integer bounds and double click restores default sizing',()=>{
  const f=setup();f.width(1001.5);f.binder.refresh();f.press('End');
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'701px');
  f.binder.refresh();assert.equal(f.handle.getAttribute('aria-valuemax'),'701');
  f.handle.dispatchEvent(new f.window.MouseEvent('dblclick',{bubbles:true}));
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'');
  assert.equal(f.window.localStorage.getItem('test.regions.--panel-width'),null);f.close();
});

test('unavailable storage does not prevent resizing or disposing a live drag',()=>{
  const f=setup({storage:{getItem(){throw Error('denied');},setItem(){throw Error('denied');},removeItem(){throw Error('denied');}}});
  f.pointer('pointerdown',500);f.pointer('pointermove',570);f.binder.dispose();
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'490px');
  assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),false);
  f.press('ArrowRight');f.pointer('pointermove',650);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'490px');f.window.close();
});

test('compact viewport ends dragging and a collapsed panel cannot acquire a resize width',()=>{
  const f=setup();f.pointer('pointerdown',500);f.pointer('pointermove',530);
  f.window.innerWidth=700;f.window.dispatchEvent(new f.window.Event('resize'));
  f.pointer('pointermove',600);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'450px');
  assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),false);
  assert.equal(f.handle.tabIndex,-1);
  f.window.innerWidth=1200;f.collapse(true);f.binder.refresh();f.press('End');
  assert.equal(f.handle.getAttribute('aria-valuenow'),'0');
  assert.equal(f.handle.getAttribute('aria-valuemin'),'0');
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'450px');f.close();
});

test('an unrelated pointer cannot move or finish the current boundary drag',()=>{
  const f=setup();f.pointer('pointerdown',500,3);f.pointer('pointermove',700,4);f.pointer('pointerup',700,4);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'');
  f.pointer('pointermove',550,3);assert.equal(f.host.style.getPropertyValue('--panel-width'),'470px');
  f.pointer('pointercancel',550,3);assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),false);f.close();
});

test('a zero dynamic maximum does not fall back to the viewport limit',()=>{
  const f=setup({splitter:{max:()=>0}});
  f.pointer('pointerdown',500);f.pointer('pointermove',600);f.press('End');
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'');
  assert.equal(f.handle.getAttribute('aria-disabled'),'true');
  assert.equal(f.handle.getAttribute('aria-valuemax'),'420');
  assert.equal(f.window.document.body.classList.contains('composer-is-resizing'),false);f.close();
});

test('dynamic minimums clamp saved widths, follow current geometry and remain usable with a smaller peer maximum',()=>{
  let available=1800,minimum=600,maximum=1600;
  const stored=new Map([['test.regions.--panel-width','400']]);
  const f=setup({hostWidth:available,storage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},splitter:{min:()=>minimum,max:()=>maximum}});
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'600px');assert.equal(f.handle.getAttribute('aria-valuemin'),'600');
  assert.equal(stored.get('test.regions.--panel-width'),'400','restoring a clamp does not overwrite the preferred saved width');
  minimum=1000;available=2400;f.width(available);f.binder.refresh();
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'1000px');assert.equal(f.handle.getAttribute('aria-valuemin'),'1000');assert.equal(f.handle.getAttribute('aria-valuemax'),'1600');
  minimum=500;f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'1000px','a smaller minimum preserves a valid chosen size');
  f.press('Home');assert.equal(f.host.style.getPropertyValue('--panel-width'),'500px');assert.equal(stored.get('test.regions.--panel-width'),'500');
  minimum=1200;maximum=650;f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'650px');assert.equal(f.handle.getAttribute('aria-valuemin'),'650');assert.equal(f.handle.getAttribute('aria-valuemax'),'650');
  f.press('Home');assert.equal(stored.get('test.regions.--panel-width'),'650');assert.equal(f.panel.querySelector('textarea').value,'Keep this draft');f.close();
});

test('opt-in preferred widths survive automatic minimum clamps while explicit resizing updates the preference',()=>{
  let minimum=600;
  const stored=new Map([['test.regions.--panel-width','400']]);
  const f=setup({hostWidth:1800,storage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value),removeItem:key=>stored.delete(key)},splitter:{min:()=>minimum,preservePreferredWidth:true}});
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'600px');assert.equal(stored.get('test.regions.--panel-width'),'400');
  f.pointer('pointerdown',500);f.pointer('pointerup',500);
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'600px');assert.equal(stored.get('test.regions.--panel-width'),'400','a click without dragging does not save the automatically clamped width');
  minimum=1000;f.width(2400);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'1000px');assert.equal(stored.get('test.regions.--panel-width'),'400');
  minimum=320;f.width(1200);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'400px','returning to a smaller viewport restores the saved requested size');
  f.press('Home');assert.equal(f.host.style.getPropertyValue('--panel-width'),'320px');assert.equal(stored.get('test.regions.--panel-width'),'320');
  minimum=1000;f.width(2400);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'1000px');assert.equal(stored.get('test.regions.--panel-width'),'320');
  minimum=320;f.width(1200);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'320px','viewport clamps preserve the explicitly chosen Home width');
  f.pointer('pointerdown',500);f.pointer('pointermove',620);assert.equal(f.host.style.getPropertyValue('--panel-width'),'440px');assert.equal(stored.get('test.regions.--panel-width'),'320','a live drag waits for release before writing its new preference');
  f.pointer('pointerup',620);assert.equal(stored.get('test.regions.--panel-width'),'440');
  minimum=1000;f.width(2400);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'1000px');assert.equal(stored.get('test.regions.--panel-width'),'440');
  minimum=320;f.width(1200);f.binder.refresh();assert.equal(f.host.style.getPropertyValue('--panel-width'),'440px','the explicit drag becomes the requested width after a viewport roundtrip');
  assert.equal(f.handle.getAttribute('aria-valuemin'),'320');assert.equal(f.handle.getAttribute('aria-valuenow'),'440');assert.equal(f.panel.querySelector('textarea').value,'Keep this draft');f.close();
});

test('two handles for one region share the latest width after a viewport change',()=>{
  const f=setup({duplicate:true,storage:{getItem:()=> '700'}});
  f.host.querySelector('#second-divider').dispatchEvent(new f.window.KeyboardEvent('keydown',{key:'Home',bubbles:true,cancelable:true}));
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'300px');
  f.width(800);f.binder.refresh();
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'300px');f.close();
});

test('saved widths remain pending through a compact mount and apply at desktop size',()=>{
  const f=setup({viewport:900,storage:{getItem:()=> '700'}});
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'');
  f.window.innerWidth=1200;f.window.dispatchEvent(new f.window.Event('resize'));
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'700px');f.close();
});

test('saved widths apply after a hidden region obtains measurable space',()=>{
  const f=setup({hostWidth:0,storage:{getItem:()=> '700'}});
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'');
  f.width(1200);f.binder.refresh();
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'700px');f.close();
});

test('an oversized default remains within usable and accessible resize bounds',()=>{
  const f=setup({panelWidth:900});
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'840px');
  assert.equal(f.handle.getAttribute('aria-valuenow'),'840');
  f.press('ArrowRight');assert.equal(f.host.style.getPropertyValue('--panel-width'),'840px');
  f.press('ArrowLeft');assert.equal(f.host.style.getPropertyValue('--panel-width'),'824px');f.close();
});

test('an explicitly hidden region keeps its saved width pending without repainting',()=>{
  let changes=0;
  const f=setup({hidden:true,storage:{getItem:()=> '700'},onResize:()=>changes++});
  assert.equal(changes,0);assert.equal(f.handle.getAttribute('aria-disabled'),'true');
  f.panel.hidden=false;f.binder.refresh();
  assert.equal(f.host.style.getPropertyValue('--panel-width'),'700px');
  assert.equal(changes,1);f.close();
});

test('layout callbacks can adjust width and refresh without a competing resize loop',()=>{
  let changes=0;
  const f=setup({onResize:()=>{
    changes++;
    f.host.style.setProperty('--panel-width','500px');f.binder.refresh();
  }});
  f.press('End');
  assert.equal(changes,1);assert.equal(f.host.style.getPropertyValue('--panel-width'),'500px');
  assert.equal(f.window.localStorage.getItem('test.regions.--panel-width'),'500');
  f.binder.refresh();assert.equal(changes,1);f.close();
});

test('a native scrollbar outside the panel track does not inflate saved or keyboard resize widths',()=>{
  const f=setup(),input=f.panel.querySelector('textarea');
  f.panel.classList.add('shell-balanced-scroll');f.panel.style.setProperty('--shell-scroll-outset','10px');
  f.panel.getBoundingClientRect=()=>({width:(parseFloat(f.host.style.getPropertyValue('--panel-width'))||420)+(parseFloat(f.panel.style.getPropertyValue('--shell-scroll-outset'))||0)});
  f.binder.refresh();assert.equal(f.handle.getAttribute('aria-valuenow'),'420');
  f.press('ArrowRight');assert.equal(f.host.style.getPropertyValue('--panel-width'),'436px');assert.equal(f.window.localStorage.getItem('test.regions.--panel-width'),'436');assert.equal(f.handle.getAttribute('aria-valuenow'),'436');
  f.panel.style.setProperty('--shell-scroll-outset','0px');f.binder.refresh();assert.equal(f.handle.getAttribute('aria-valuenow'),'436');
  f.press('ArrowLeft');assert.equal(f.host.style.getPropertyValue('--panel-width'),'420px');assert.equal(f.panel.querySelector('textarea'),input);f.close();
});
