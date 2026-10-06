import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createSidebar } from '../src/sidebar.js';

function setup(t, saved) {
  const dom = new JSDOM('<aside id="sidebar"><button class="sidebar-toggle"></button><a class="nav-item" aria-label="Assets"></a></aside>', { url: 'http://localhost/' });
  const keys = ['document', 'window', 'localStorage', 'matchMedia', 'innerHeight'];
  const original = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const media = new dom.window.EventTarget(); media.matches = true;
  for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true, value: key === 'matchMedia' ? () => media : dom.window[key] });
  if (saved !== undefined) localStorage.setItem('awiw.sidebar-collapsed', saved);
  t.after(() => {
    dom.window.close();
    for (const [key, descriptor] of original) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  });
  createSidebar({ icon: () => '', translate: key => key });
  return dom.window.document;
}

test('the main menu defaults to icons and retains an explicit expansion across startup', t => {
  const document = setup(t), button = document.querySelector('button');
  assert.ok(document.documentElement.classList.contains('sidebar-collapsed'));
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  button.click();
  assert.equal(document.documentElement.classList.contains('sidebar-collapsed'), false);
  assert.equal(localStorage.getItem('awiw.sidebar-collapsed'), 'false');
});

test('a saved expanded main menu is respected', t => {
  const document = setup(t, 'false');
  assert.equal(document.documentElement.classList.contains('sidebar-collapsed'), false);
  document.querySelector('button').click();
  assert.equal(document.querySelector('button').getAttribute('aria-label'), 'shell.expandSidebar');
});

test('a collapsed live-status tooltip updates its label and avoids a duplicate native tooltip', async t => {
  const document = setup(t), link = document.createElement('a');
  link.className='nav-item';link.setAttribute('aria-label','Open Launcher · Online');link.title='Open Launcher · Online';
  document.querySelector('#sidebar').append(link);
  link.dispatchEvent(new window.FocusEvent('focusin',{bubbles:true}));
  const tooltip=document.querySelector('#sidebar-tooltip');
  assert.equal(tooltip.hidden,false);
  assert.equal(tooltip.textContent,'Open Launcher · Online');
  assert.equal(link.hasAttribute('title'),false);
  link.setAttribute('aria-label','Open Launcher · Offline');link.title='Open Launcher · Offline';
  await Promise.resolve();await Promise.resolve();
  assert.equal(tooltip.textContent,'Open Launcher · Offline');
  assert.equal(link.hasAttribute('title'),false);
  link.dispatchEvent(new window.FocusEvent('focusout',{bubbles:true}));
  assert.equal(tooltip.hidden,true);
  assert.equal(link.title,'Open Launcher · Offline');
});
