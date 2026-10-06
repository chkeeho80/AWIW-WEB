import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyRegionPanel } from '../src/comfy-region-panel.js';
import { setLocale } from '../src/i18n.js';

function fixture(t) {
  const dom = new JSDOM('<main id="first"></main><main id="second"></main>', {
    url: 'http://localhost:4173/#comfy/model-hub', pretendToBeVisual: true,
  });
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.window.localStorage });
  setLocale('en');
  t.after(() => {
    setLocale('en'); dom.window.close();
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous); else delete globalThis.localStorage;
  });
  const create = (key = 'catalog') => createComfyRegionPanel({ key, label: 'Catalog', defaultWidth: 320, min: 220, max: 640 });
  function paint(controller, root = dom.window.document.querySelector('#first')) {
    root.innerHTML = `<div ${controller.layoutAttributes()}>${controller.render({ id: 'catalog-body', content: '<input aria-label="Search models" value="Qwen">' })}<section><video src="existing.mp4"></video></section></div>`;
    const layout = root.querySelector('[data-comfy-region-layout]'), panel = root.querySelector('[data-comfy-region-panel]');
    layout.getBoundingClientRect = () => ({ width: 1600 });
    panel.getBoundingClientRect = () => ({ width: panel.dataset.comfyRegionCollapsed === 'true' ? 20 : parseFloat(layout.style.getPropertyValue('--comfy-region-size')) || 320 });
    return { root, layout, panel, handle: panel.querySelector('[data-comfy-region-resize]'), toggle: panel.querySelector('[data-comfy-region-toggle]') };
  }
  const press = handle => handle.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  return { dom, create, paint, press };
}

test('restore reconnects resized regions after repaint and detaches handles belonging to the previous DOM', t => {
  const f = fixture(t), controller = f.create(); t.after(() => controller.dispose());
  const previous = f.paint(controller); controller.mount(previous.root);
  f.press(previous.handle);
  assert.equal(previous.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  const current = f.paint(controller); controller.restore(current.root);
  assert.equal(current.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  const input = current.root.querySelector('input'), video = current.root.querySelector('video');
  f.press(previous.handle);
  assert.equal(previous.layout.style.getPropertyValue('--comfy-region-size'), '336px', 'The replaced handle must no longer resize its detached layout.');
  f.press(current.handle);
  assert.equal(current.layout.style.getPropertyValue('--comfy-region-size'), '352px');
  assert.equal(current.root.querySelector('input'), input);
  assert.equal(current.root.querySelector('video'), video);
});

test('moving mounts, external abort and explicit dispose deactivate old click and resize handlers', t => {
  const f = fixture(t), controller = f.create(); t.after(() => controller.dispose());
  const first = f.paint(controller), firstAbort = new f.dom.window.AbortController();
  controller.mount(first.root, { signal: firstAbort.signal });
  const second = f.paint(controller, f.dom.window.document.querySelector('#second')), secondAbort = new f.dom.window.AbortController();
  controller.mount(second.root, { signal: secondAbort.signal });
  first.toggle.click(); f.press(first.handle);
  assert.equal(controller.isCollapsed(), false);
  assert.equal(first.layout.style.getPropertyValue('--comfy-region-size'), '');
  firstAbort.abort(); second.toggle.click();
  assert.equal(controller.isCollapsed(), true, 'A previous root abort must not deactivate the current mount.');
  second.toggle.click(); f.press(second.handle);
  assert.equal(second.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  secondAbort.abort(); second.toggle.click(); f.press(second.handle);
  assert.equal(controller.isCollapsed(), false);
  assert.equal(second.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  controller.mount(second.root); controller.dispose(); second.toggle.click(); f.press(second.handle);
  assert.equal(controller.isCollapsed(), false);
  assert.equal(second.layout.style.getPropertyValue('--comfy-region-size'), '336px');
});

test('aborting an obsolete owner after remounting the same root cannot dispose the new owner', t => {
  const f = fixture(t), controller = f.create(); t.after(() => controller.dispose());
  const region = f.paint(controller), obsolete = new f.dom.window.AbortController(), current = new f.dom.window.AbortController();
  controller.mount(region.root, { signal: obsolete.signal });
  controller.mount(region.root, { signal: current.signal });
  obsolete.abort(); region.toggle.click();
  assert.equal(controller.isCollapsed(), true);
  region.toggle.click(); f.press(region.handle);
  assert.equal(region.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  current.abort(); region.toggle.click(); f.press(region.handle);
  assert.equal(controller.isCollapsed(), false);
  assert.equal(region.layout.style.getPropertyValue('--comfy-region-size'), '336px');
});

test('a fresh controller restores its own saved collapse and width preferences without sharing another category state', t => {
  const f = fixture(t), original = f.create(); t.after(() => original.dispose());
  const first = f.paint(original); original.mount(first.root); f.press(first.handle); first.toggle.click(); original.dispose();
  const restored = f.create(); t.after(() => restored.dispose());
  const next = f.paint(restored); restored.mount(next.root);
  assert.equal(next.panel.dataset.comfyRegionCollapsed, 'true');
  assert.equal(next.toggle.getAttribute('aria-expanded'), 'false');
  next.toggle.click();
  assert.equal(next.layout.style.getPropertyValue('--comfy-region-size'), '336px');
  assert.equal(next.root.querySelector('input').value, 'Qwen');
  const other = f.create('console'); t.after(() => other.dispose());
  const independent = f.paint(other, f.dom.window.document.querySelector('#second')); other.mount(independent.root);
  assert.equal(other.isCollapsed(), false);
  assert.equal(independent.layout.style.getPropertyValue('--comfy-region-size'), '');
});

test('an already aborted owner cannot attach live handlers to a region', t => {
  const f = fixture(t), controller = f.create(); t.after(() => controller.dispose());
  const region = f.paint(controller), owner = new f.dom.window.AbortController(); owner.abort();
  controller.mount(region.root, { signal: owner.signal });
  region.toggle.click(); f.press(region.handle);
  assert.equal(controller.isCollapsed(), false);
  assert.equal(region.layout.style.getPropertyValue('--comfy-region-size'), '');
});
