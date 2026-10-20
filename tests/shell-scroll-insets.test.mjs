import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { measureShellScrollInsets, mountShellScrollInsets } from '../src/shell-scroll-insets.js';
import { mountShellPresentation } from '../src/shell-presentation.js';

const stylesheet = await readFile(new URL('../src/shell-scroll-insets.css', import.meta.url), 'utf8');
function environment(t, markup = '') {
  const dom = new JSDOM(`<!doctype html><html><head><style>${stylesheet}</style></head><body><main id="main">${markup}</main></body></html>`, { url: 'http://localhost/' });
  const win = dom.window, doc = win.document, frames = new Map();
  let frameId = 0;
  win.requestAnimationFrame = callback => { const id = ++frameId; frames.set(id, callback); return id; };
  win.cancelAnimationFrame = id => frames.delete(id);
  const observers = [];
  win.ResizeObserver = class {
    constructor(callback) { this.callback = callback; this.targets = new Set(); this.disconnected = false; observers.push(this); }
    observe(area) { this.targets.add(area); }
    unobserve(area) { this.targets.delete(area); }
    disconnect() { this.targets.clear(); this.disconnected = true; }
  };
  const computed = win.getComputedStyle.bind(win);
  win.getComputedStyle = area => {
    const style = computed(area);
    // JSDOM has no layout/custom-property calc resolution and does not expand
    // overflow shorthands in computed styles. Fill those browser results only.
    return new Proxy(style, { get(target, key) {
      if (key === 'overflowY' && area.style.overflow && !area.style.overflowY) return area.style.overflow;
      if (key === 'paddingInlineStart') return area.style.paddingInlineStart || (target.direction === 'rtl' ? target.paddingRight : target.paddingLeft);
      if (key === 'marginInlineEnd' && area.classList.contains('shell-balanced-scroll-outset')) return -(Number.parseFloat(area.style.getPropertyValue('--shell-scroll-outset')) || 0) + 'px';
      if (key === 'marginInlineEnd') return area.style.marginInlineEnd || target.marginRight;
      const value = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    } });
  };
  const controller = new win.AbortController();
  const geometry = (area, dimensions = {}) => {
    const box = { offsetWidth: 420, clientWidth: 410, ...dimensions };
    for (const key of ['offsetWidth', 'clientWidth']) Object.defineProperty(area, key, { configurable: true, get: () => box[key] });
    return box;
  };
  const pane = (className = 'asset-detail-content-body', style = '') => {
    const area = doc.createElement('div'); area.className = className;
    area.style.cssText = 'overflow:auto;padding:12px 20px;margin:0;' + style;
    doc.getElementById('main').append(area); geometry(area); return area;
  };
  const flush = async () => {
    await tick();
    const callbacks = [...frames.values()]; frames.clear();
    for (const callback of callbacks) callback(0);
    await tick();
  };
  const resize = () => observers.forEach(observer => observer.callback([...observer.targets].map(target => ({ target }))));
  t.after(() => { controller.abort(); dom.window.close(); });
  return { win, doc, controller, frames, observers, geometry, pane, flush, resize, mount: () => mountShellScrollInsets(doc, controller.signal) };
}
const inset = area => ({ inset: area.style.getPropertyValue('--shell-scroll-inset'), 'scrollbar-size': area.style.getPropertyValue('--shell-scrollbar-size'), outset: area.style.getPropertyValue('--shell-scroll-outset') });

test('a native scrollbar fits inside the original right inset and excludes both borders', async t => {
  const env = environment(t), area = env.pane('asset-detail-content-body', 'border-left:2px solid;border-right:3px solid;');
  env.geometry(area, { offsetWidth: 435, clientWidth: 420 }); env.mount(); await env.flush();
  assert.deepEqual(inset(area), { inset: '20px', 'scrollbar-size': '10px', outset: '0px' });
  const values = measureShellScrollInsets(area, env.win.getComputedStyle(area));
  assert.equal(Math.max(0, values.inset - values.gutter) + values.gutter, values.inset, 'Padding plus native gutter equals the unchanged left inset');
  assert.equal(area.classList.contains('shell-balanced-scroll'), true);
});

test('overlay scrollbars reserve zero extra pixels', async t => {
  const env = environment(t), area = env.pane(); env.geometry(area, { offsetWidth: 420, clientWidth: 420 });
  env.mount(); await env.flush();
  assert.deepEqual(inset(area), { inset: '20px', 'scrollbar-size': '0px', outset: '0px' });
});

test('responsive padding changes use the unchanged start inset rather than repeatedly shrinking the end', async t => {
  const env = environment(t), area = env.pane(); env.mount(); await env.flush();
  area.style.paddingLeft = '14px'; env.resize(); await env.flush();
  assert.equal(inset(area).inset, '14px');
  env.resize(); await env.flush(); assert.equal(inset(area).inset, '14px');
  area.style.paddingInlineStart = '18px'; env.resize(); await env.flush();
  assert.equal(inset(area).inset, '18px');
});

test('zero-padding bodies keep native bars in place until their caller provides an outset budget', async t => {
  const env = environment(t), area = env.pane('studio-ingredients', 'padding:0;'); env.mount(); await env.flush();
  assert.deepEqual(inset(area), { inset: '0px', 'scrollbar-size': '10px', outset: '0px' });
  assert.equal(area.classList.contains('shell-balanced-scroll-outset'), false);
  area.style.setProperty('--shell-scroll-outset-budget', '6px'); env.resize(); await env.flush();
  assert.equal(inset(area).outset, '6px'); assert.equal(area.classList.contains('shell-balanced-scroll-outset'), true);
  env.resize(); await env.flush(); assert.equal(inset(area).outset, '6px', 'The applied negative margin does not disable its own budget on the next frame');
});

test('outsets use only the uncovered gutter and never change an original nonzero margin', async t => {
  const env = environment(t), area = env.pane('ci-lora-list', 'padding:0 0 0 4px;--shell-scroll-outset-budget:20px;');
  const margin = env.pane('cv-inspector', 'padding:0;--shell-scroll-outset-budget:10px;'); margin.style.marginRight = '7px';
  const padded = env.pane('asset-detail-content-body', '--shell-scroll-outset-budget:10px;');
  env.mount(); await env.flush();
  assert.equal(inset(area).outset, '6px');
  assert.equal(inset(margin).outset, '0px'); assert.equal(margin.classList.contains('shell-balanced-scroll-outset'), false);
  assert.equal(env.win.getComputedStyle(margin).marginRight, '7px');
  assert.equal(inset(padded).outset, '0px'); assert.equal(padded.classList.contains('shell-balanced-scroll-outset'), false);
});

test('nested scrollers do not inherit the parent caller outset budget', async t => {
  const env = environment(t), parent = env.pane('studio-ingredients', 'padding:0;--shell-scroll-outset-budget:10px;');
  const child = env.pane('ci-lora-list', 'padding:0;'); parent.append(child);
  env.mount(); await env.flush();
  assert.equal(inset(parent).outset, '10px'); assert.equal(inset(child).outset, '0px');
  assert.equal(env.win.getComputedStyle(child).getPropertyValue('--shell-scroll-outset-budget'), '0px');
});

test('Music and Radio outer columns use measured native gutters within the layout budget and restore compact bodies', async t => {
  const env = environment(t, '<form class="cm-columns"></form><form class="cr-columns"><div class="cr-author"></div></form>');
  const music = env.doc.querySelector('.cm-columns'), radio = env.doc.querySelector('.cr-columns');
  const columns = [];
  for (const className of ['cm-author', 'cm-writing', 'cm-side', 'cr-preparation', 'cr-side']) {
    const area = env.pane(className, 'padding:0;--shell-scroll-outset-budget:12px;');
    const parent = className === 'cr-preparation' ? radio.firstElementChild : className.startsWith('cr-') ? radio : music;
    parent.append(area); columns.push(area);
  }
  const nested = env.pane('cm-writing', 'padding:0;--shell-scroll-outset-budget:12px;'); columns[0].append(nested);
  const button = env.doc.createElement('button'); button.type = 'button'; columns[1].append(button);
  button.focus(); columns[1].scrollTop = 183;
  env.geometry(columns[4], { offsetWidth:300, clientWidth:286 });
  env.mount(); await env.flush();
  for (const area of columns.slice(0, 4)) assert.equal(inset(area).outset, '10px', 'The real 10px native gutter is not guessed from the budget');
  assert.equal(inset(columns[4]).outset, '12px', 'An unusually wide native bar stays inside the 12px outer gap');
  assert.equal(inset(nested).outset, '0px', 'An identically named nested scroller is not an outer column');
  env.resize(); await env.flush(); assert.equal(inset(columns[1]).outset, '10px');
  columns.forEach(area => { area.style.overflow = 'visible'; }); env.resize(); await env.flush();
  for (const area of columns) {
    assert.equal(area.classList.contains('shell-balanced-scroll-outset'), false);
    assert.equal(inset(area).outset, '');
  }
  columns.forEach(area => { area.style.overflow = 'auto'; }); env.resize(); await env.flush();
  assert.equal(inset(columns[1]).outset, '10px'); assert.equal(env.doc.activeElement, button);
  assert.equal(columns[1].firstElementChild, button); assert.equal(columns[1].scrollTop, 183);
});

test('Music Video balances only its outer columns using the existing native-bar budget without replacing media or edits', async t => {
  const env = environment(t, '<div class="cmv-columns"></div>'), grid = env.doc.querySelector('.cmv-columns');
  const columns = Array.from({length:3},()=>{const area=env.pane('cmv-column','padding:0;--shell-scroll-outset-budget:12px;');grid.append(area);return area;});
  const nested=env.pane('cmv-column','padding:0;--shell-scroll-outset-budget:12px;');columns[0].append(nested);
  const field=env.doc.createElement('textarea'),video=env.doc.createElement('video');columns[1].append(field);columns[2].append(video);field.value='Preserve this scene edit';field.focus();columns[1].scrollTop=237;
  env.geometry(columns[2],{offsetWidth:420,clientWidth:406});env.mount();await env.flush();
  assert.deepEqual(columns.map(area=>inset(area).outset),['10px','10px','12px']);
  assert.equal(nested.classList.contains('shell-balanced-scroll'),false,'A nested card is not an outer music video column');
  env.resize();await env.flush();assert.equal(env.doc.activeElement,field);assert.equal(columns[1].firstElementChild,field);assert.equal(columns[2].firstElementChild,video);assert.equal(field.value,'Preserve this scene edit');assert.equal(columns[1].scrollTop,237);
  for(const area of columns)area.style.overflow='visible';env.resize();await env.flush();
  for(const area of columns){assert.equal(area.classList.contains('shell-balanced-scroll-outset'),false);assert.equal(inset(area).outset,'');}
});

test('Voice outer regions use the common native-bar budget and release it for collapsed rails without replacing audio or text',async t=>{
  const env=environment(t,'<div class="cvoice-scroll" style="overflow:auto;padding:0 18px;margin:0;"><div class="cvoice-body"></div></div>'),grid=env.doc.querySelector('.cvoice-body'),outer=env.doc.querySelector('.cvoice-scroll');env.geometry(outer);
  const columns=Array.from({length:3},()=>{const area=env.pane('cvoice-region','padding:0;--shell-scroll-outset-budget:12px;');grid.append(area);return area;});
  const gap=env.doc.createElement('div');gap.className='composer-region-divider panel-resize-gap';columns[0].after(gap);
  const nested=env.pane('cvoice-region','padding:0;--shell-scroll-outset-budget:12px;');columns[2].append(nested);
  const field=env.doc.createElement('textarea'),audio=env.doc.createElement('audio');columns[1].append(field);columns[0].append(audio);field.value='Preserve this corrected transcript';field.focus();columns[1].scrollTop=172;
  env.geometry(columns[2],{offsetWidth:420,clientWidth:406});env.mount();await env.flush();
  assert.deepEqual(columns.map(area=>inset(area).outset),['10px','10px','12px']);assert.equal(inset(nested).outset,'0px','only outer Voice regions may spend the shared gap');
  assert.equal(inset(outer).inset,'18px');assert.equal(inset(outer).outset,'0px','the compact outer scroll keeps its own balanced padding without spending a region gap');
  assert.equal(gap.style.getPropertyValue('--panel-resize-native-gutter'),'10px');
  columns[0].style.overflow='hidden';env.resize();await env.flush();
  assert.equal(columns[0].classList.contains('shell-balanced-scroll-outset'),false);assert.equal(inset(columns[0]).outset,'');assert.equal(gap.hasAttribute('data-panel-native-gutter'),false);
  columns[0].style.overflow='auto';env.resize();await env.flush();
  assert.equal(inset(columns[0]).outset,'10px');assert.equal(columns[0].firstElementChild,audio);assert.equal(columns[1].firstElementChild,field);assert.equal(field.value,'Preserve this corrected transcript');assert.equal(env.doc.activeElement,field);assert.equal(columns[1].scrollTop,172);
});

test('budgeted Composer native bars leave their adjacent resize hit area and release it on collapse, removal and abort', async t => {
  const env = environment(t, '<form class="cm-columns"><div class="cm-author" style="overflow:auto;padding:0;margin:0;--shell-scroll-outset-budget:12px;"></div><div class="composer-region-divider panel-resize-gap"><div class="composer-region-resize" role="separator" tabindex="0"></div></div></form>');
  const area = env.doc.querySelector('.cm-author'), gap = area.nextElementSibling;
  env.geometry(area, { offsetWidth:426, clientWidth:420 }); env.mount(); await env.flush();
  assert.equal(gap.style.getPropertyValue('--panel-resize-native-gutter'), '6px');
  assert.equal(gap.hasAttribute('data-panel-native-gutter'), true);
  area.style.overflow = 'hidden'; env.resize(); await env.flush();
  assert.equal(gap.hasAttribute('data-panel-native-gutter'), false);
  assert.equal(gap.style.getPropertyValue('--panel-resize-native-gutter'), '');
  area.style.overflow = 'auto'; env.resize(); await env.flush();
  assert.equal(gap.style.getPropertyValue('--panel-resize-native-gutter'), '6px');
  env.geometry(area, { offsetWidth:430, clientWidth:420 }); env.resize(); await env.flush();
  assert.equal(gap.style.getPropertyValue('--panel-resize-native-gutter'), '10px', 'Native accessibility fallback uses its measured width');
  gap.remove(); await env.flush();
  assert.equal(gap.hasAttribute('data-panel-native-gutter'), false);
  area.after(gap); await env.flush(); assert.equal(gap.hasAttribute('data-panel-native-gutter'), true);
  env.controller.abort(); assert.equal(gap.hasAttribute('data-panel-native-gutter'), false);
  assert.equal(gap.firstElementChild.tabIndex, 0, 'Keyboard resize remains owned by its existing handler');
});

test('controls, media, horizontal strips, clipped boxes and out-of-workspace lookalikes are excluded', async t => {
  const env = environment(t, '<textarea class="ie-controls" style="overflow:auto"></textarea><iframe class="ie-controls" style="overflow:auto"></iframe><div class="c-search-media-strip" style="overflow:auto"></div>');
  for (const area of env.doc.querySelectorAll('#main > *')) env.geometry(area);
  const hidden = env.pane('ie-controls', 'display:none;'), clipped = env.pane('settings-region-body', 'overflow:clip;');
  const contents = env.pane('ci-column-body', 'display:contents;'), rtl = env.pane('asset-detail-content-body', 'direction:rtl;');
  const outside = env.pane(); env.doc.body.append(outside);
  env.mount(); await env.flush();
  for (const area of [hidden, clipped, contents, rtl, outside, ...env.doc.querySelectorAll('textarea,iframe,.c-search-media-strip')]) {
    assert.equal(area.classList.contains('shell-balanced-scroll'), false); assert.equal(inset(area).inset, '');
  }
});

test('compact non-scroll bodies restore the caller padding and reveal again without replacing the DOM', async t => {
  const env = environment(t), area = env.pane('ie-controls'); area.innerHTML = '<button>Apply</button><video></video>';
  const button = area.firstElementChild, video = area.lastElementChild; video.currentTime = 3; button.focus(); area.scrollTop = 247;
  env.mount(); await env.flush(); area.style.overflow = 'visible'; env.resize(); await env.flush();
  assert.equal(area.classList.contains('shell-balanced-scroll'), false); assert.equal(inset(area).inset, '');
  assert.equal(area.style.paddingLeft, '20px'); assert.equal(area.style.paddingRight, '20px');
  area.style.overflow = 'auto'; env.resize(); await env.flush();
  assert.equal(area.classList.contains('shell-balanced-scroll'), true);
  assert.equal(area.firstElementChild, button); assert.equal(area.lastElementChild, video);
  assert.equal(env.doc.activeElement, button); assert.equal(area.scrollTop, 247); assert.equal(video.currentTime, 3);
});

test('async pane discovery and removal are coalesced and release detached observer targets', async t => {
  const env = environment(t); env.mount(); await env.flush();
  const area = env.pane(); area.append(env.doc.createElement('p')); area.append(env.doc.createElement('p'));
  await tick(); assert.equal(env.frames.size, 1); await env.flush();
  assert.equal(area.classList.contains('shell-balanced-scroll'), true); assert.ok(env.observers[0].targets.has(area));
  area.remove(); await env.flush();
  assert.equal(env.observers[0].targets.has(area), false); assert.equal(area.classList.contains('shell-balanced-scroll'), false);
});

test('unchanged resize notifications do not rewrite runtime variables', async t => {
  const env = environment(t), area = env.pane(), writes = [];
  const write = area.style.setProperty.bind(area.style); area.style.setProperty = (...args) => { writes.push(args); write(...args); };
  env.mount(); await env.flush(); const first = writes.length; assert.equal(first, 3);
  env.resize(); env.resize(); env.resize(); assert.equal(env.frames.size, 1); await env.flush();
  assert.equal(writes.length, first);
});

test('aborting cancels pending work and removes owned classes, variables and observers', async t => {
  const env = environment(t), area = env.pane('studio-ingredients', 'padding:0;--shell-scroll-outset-budget:10px;');
  env.mount(); await env.flush(); env.resize(); assert.equal(env.frames.size, 1); env.controller.abort();
  assert.equal(env.frames.size, 0); assert.equal(env.observers[0].disconnected, true);
  assert.equal(area.classList.contains('shell-balanced-scroll'), false); assert.equal(area.classList.contains('shell-balanced-scroll-outset'), false);
  assert.equal(inset(area).inset, ''); assert.equal(area.style.getPropertyValue('--shell-scroll-outset-budget'), '10px', 'The caller-owned budget survives cleanup');
  area.append(env.doc.createElement('p')); env.win.dispatchEvent(new env.win.Event('resize')); await tick(); assert.equal(env.frames.size, 0);
});

test('shell hover and active-scroll affordance keep their scroll body, focus and native media state', async t => {
  const env = environment(t), area = env.pane(); area.innerHTML = '<button>Details</button><video></video>';
  const button = area.firstElementChild, video = area.lastElementChild; video.currentTime = 8; button.focus(); area.scrollTop = 321;
  mountShellPresentation(env.doc, env.controller.signal); await env.flush();
  area.dispatchEvent(new env.win.Event('scroll')); env.resize(); await env.flush();
  assert.equal(area.classList.contains('shell-scroll-active'), true); assert.equal(area.classList.contains('shell-balanced-scroll'), true);
  assert.equal(area.firstElementChild, button); assert.equal(env.doc.activeElement, button); assert.equal(area.scrollTop, 321); assert.equal(video.currentTime, 8);
});

test('window resize remains a safe fallback when ResizeObserver is unavailable', async t => {
  const env = environment(t), area = env.pane(); delete env.win.ResizeObserver; env.mount(); await env.flush();
  area.style.paddingLeft = '16px'; env.win.dispatchEvent(new env.win.Event('resize')); await env.flush();
  assert.equal(inset(area).inset, '16px');
});
