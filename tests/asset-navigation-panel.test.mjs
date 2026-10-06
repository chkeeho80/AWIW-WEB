import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createAssetNavigationPanel, renderAssetNavigationActions } from '../src/asset-navigation-panel.js';

function setup(t) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost/' });
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: dom.window.localStorage });
  t.after(() => {
    dom.window.close();
    if (original) Object.defineProperty(globalThis, 'localStorage', original); else delete globalThis.localStorage;
  });
  const root = dom.window.document.querySelector('main');
  const render = controller => `<div ${controller.layoutAttributes()}>${controller.render({ id: 'navigation', label: 'Folders', content: '<input aria-label="Filter folders" value="Video">', actions: '<button>Manage folders</button>' })}<section><video src="clip.mp4"></video></section></div>`;
  return { dom, root, render };
}

test('collapsing navigation preserves input values, result nodes and persisted preference through repaint', t => {
  const { root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'videos' });
  root.innerHTML = render(controller);
  controller.mount(root);
  const video = root.querySelector('video'), input = root.querySelector('input');
  root.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
  assert.equal(root.querySelector('input'), input);
  assert.equal(root.querySelector('video'), video);
  assert.equal(input.value, 'Video');
  root.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, false);
  root.querySelector('[data-asset-navigation-toggle]').click();
  const next = createAssetNavigationPanel({ key: 'videos' });
  root.innerHTML = render(next); next.restore(root);
  assert.equal(root.querySelector('[data-asset-navigation-toggle]').getAttribute('aria-expanded'), 'false');
  assert.equal(root.querySelector('[data-asset-navigation-layout]').dataset.assetNavigationCollapsed, 'true');
  assert.match(createAssetNavigationPanel({ key: 'models' }).layoutAttributes(), /collapsed="false"/);
});

test('hiding a focused navigation moves focus to its visible toggle and unmount aborts toggles', t => {
  const { dom, root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'images' });
  root.innerHTML = render(controller);
  const events = new dom.window.AbortController(); controller.mount(root, { signal: events.signal });
  const toggle = root.querySelector('[data-asset-navigation-toggle]');
  root.querySelector('input').focus(); toggle.click();
  assert.equal(dom.window.document.activeElement, toggle);
  events.abort(); toggle.click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
});

test('blocked browser storage still permits local navigation toggles', t => {
  const { root, render } = setup(t);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Blocked'); } });
  const controller = createAssetNavigationPanel({ key: 'prompts' });
  root.innerHTML = render(controller); controller.mount(root);
  root.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
});

test('library tools remain open and keyboard focused through navigation refresh while management stays last', t => {
  const { dom, root } = setup(t), controller = createAssetNavigationPanel({ key: 'components' });
  const paint = () => {
    const actions = renderAssetNavigationActions({ primary: '<button data-manage>Manage folders</button>', tools: '<button data-refresh>Refresh</button><button data-hashes>Calculate hashes</button>' });
    root.innerHTML = `<div ${controller.layoutAttributes()}>${controller.render({id:'navigation',label:'Component types',content:'<button>Upscalers</button>',actions})}<section>Files</section></div>`;
    controller.restore(root);
  };
  paint(); controller.mount(root);
  const menu = root.querySelector('[data-asset-navigation-tools]');
  menu.open = true; menu.querySelector('summary').focus();
  paint();
  const refreshed = root.querySelector('[data-asset-navigation-tools]');
  assert.equal(refreshed.open, true);
  assert.equal(dom.window.document.activeElement, refreshed.querySelector('summary'));
  assert.equal(root.querySelector('.asset-navigation-actions').lastElementChild.className, 'asset-navigation-primary');
  assert.ok(root.querySelector('[data-refresh]')); assert.ok(root.querySelector('[data-hashes]'));
  root.querySelector('[data-asset-navigation-toggle]').click();
  root.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(refreshed.open, true);
  assert.equal(renderAssetNavigationActions({primary:'<button>Manage folders</button>'}).includes('<details'), false);
});

test('navigation resize persists through repaint, disables while collapsed, and disposes on unmount', t => {
  const { dom, root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'models' });
  const paint = () => {
    root.innerHTML = render(controller);
    const layout = root.querySelector('[data-asset-navigation-layout]');
    layout.getBoundingClientRect = () => ({ width: 1600 });
    root.querySelector('[data-asset-navigation-panel]').getBoundingClientRect = () => ({ width: layout.dataset.assetNavigationCollapsed === 'true' ? 40 : parseFloat(layout.style.getPropertyValue('--asset-navigation-size')) || 220 });
    return layout;
  };
  let layout = paint();
  const events = new dom.window.AbortController(); controller.mount(root, { signal: events.signal });
  const input = root.querySelector('input'), video = root.querySelector('video');
  const press = handle => handle.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  press(root.querySelector('[data-asset-navigation-resize]'));
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '236px');
  assert.equal(root.querySelector('input'), input); assert.equal(root.querySelector('video'), video);
  root.querySelector('[data-asset-navigation-toggle]').click();
  const handle = root.querySelector('[data-asset-navigation-resize]');
  assert.equal(handle.getAttribute('aria-disabled'), 'true');
  press(handle); assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '236px');
  root.querySelector('[data-asset-navigation-toggle]').click();
  layout = paint(); controller.restore(root);
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '236px');
  press(root.querySelector('[data-asset-navigation-resize]'));
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '252px');
  events.abort(); press(root.querySelector('[data-asset-navigation-resize]'));
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '252px');
});
