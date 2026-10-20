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
  const render = controller => `<div ${controller.layoutAttributes()}>${controller.render({ id: 'navigation', label: 'Folders', content: '<input aria-label="Filter folders" value="Video">', actions: '<button>Manage folders</button>' })}${controller.renderResizeGap({id:'navigation'})}<section><video src="clip.mp4"></video></section></div>`;
  return { dom, root, render };
}

test('collapsing navigation preserves input values, result nodes and persisted preference through repaint', t => {
  const { root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'videos' });
  root.innerHTML = render(controller);
  controller.mount(root);
  const video = root.querySelector('video'), input = root.querySelector('input');
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
  assert.equal(root.querySelector('input'), input);
  assert.equal(root.querySelector('video'), video);
  assert.equal(input.value, 'Video');
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, false);
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  const next = createAssetNavigationPanel({ key: 'videos' });
  root.innerHTML = render(next); next.restore(root);
  assert.equal(root.querySelector('[data-asset-navigation-toggle]:not([hidden])').getAttribute('aria-expanded'), 'false');
  assert.equal(root.querySelector('[data-asset-navigation-layout]').dataset.assetNavigationCollapsed, 'true');
  assert.match(createAssetNavigationPanel({ key: 'models' }).layoutAttributes(), /collapsed="false"/);
});

test('hiding a focused navigation moves focus to its visible toggle and unmount aborts toggles', t => {
  const { dom, root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'images' });
  root.innerHTML = render(controller);
  const events = new dom.window.AbortController(); controller.mount(root, { signal: events.signal });
  const toggle = root.querySelector('[data-asset-navigation-toggle]:not([hidden])');
  assert.ok(toggle.closest('.asset-navigation-heading'));
  assert.ok(toggle.classList.contains('panel-header-toggle'));
  root.querySelector('input').focus(); toggle.click();
  const restore = root.querySelector('[data-asset-navigation-toggle]:not([hidden])');
  assert.equal(toggle.hidden, true); assert.equal(restore.dataset.assetNavigationToggle, 'rail');
  assert.equal(dom.window.document.activeElement, restore);
  events.abort(); restore.click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
});

test('library headers own the collapse control and expanded boundaries expose only one SVG-free resize target', t => {
  const { root, render } = setup(t);
  for (const key of ['models','images','videos','music','prompts','components','activity']) {
    root.innerHTML = render(createAssetNavigationPanel({key}));
    const header = root.querySelector('.asset-navigation-heading [data-asset-navigation-toggle]');
    const rail = root.querySelector('.asset-navigation-rail');
    assert.equal(header.hidden, false); assert.match(header.querySelector('img.icon').src, /chevron-left\.svg$/);
    assert.ok(rail.classList.contains('panel-resize-gap'));
    assert.equal(rail.querySelectorAll('[data-asset-navigation-resize]').length, 1);
    assert.equal(rail.querySelector('[data-asset-navigation-toggle]').hidden, true);
    assert.match(rail.querySelector('[data-asset-navigation-toggle] img.icon').src, /chevron-right\.svg$/);
    assert.equal(rail.querySelector('.asset-region-label').textContent, 'Folders');
  }
});

test('blocked browser storage still permits local navigation toggles', t => {
  const { root, render } = setup(t);
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('Blocked'); } });
  const controller = createAssetNavigationPanel({ key: 'prompts' });
  root.innerHTML = render(controller); controller.mount(root);
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  assert.equal(root.querySelector('[data-asset-navigation-body]').hidden, true);
});

test('external navigation resizes between columns while collapse keeps the original named restore rail', t => {
  const { dom, root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'models', externalResize: true });
  root.innerHTML = render(controller); controller.mount(root);
  const layout = root.querySelector('[data-asset-navigation-layout]');
  const panel = root.querySelector('[data-asset-navigation-panel]');
  const gap = root.querySelector('[data-asset-navigation-gap]');
  const handle = root.querySelector('[data-asset-navigation-resize]');
  const input = root.querySelector('input'), video = root.querySelector('video');
  assert.ok(layout.hasAttribute('data-asset-navigation-external-resize'));
  assert.equal(gap.parentElement, layout); assert.equal(panel.nextElementSibling, gap);
  assert.equal(panel.querySelector('[data-asset-navigation-resize]'), null);
  assert.equal(handle.parentElement, gap); assert.equal(handle.hidden, false);
  input.focus(); root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  const restore = panel.querySelector('[data-asset-navigation-toggle="rail"]');
  assert.equal(restore.hidden, false); assert.equal(dom.window.document.activeElement, restore);
  assert.equal(handle.hidden, true); assert.equal(root.querySelector('input'), input); assert.equal(root.querySelector('video'), video);
  const recovered = createAssetNavigationPanel({ key: 'models', externalResize: true });
  assert.match(render(recovered), /data-asset-navigation-resize[^>]*hidden/);
  restore.click();
  assert.equal(handle.hidden, false); assert.equal(root.querySelector('[data-asset-navigation-gap]'), gap);
  assert.equal(dom.window.document.activeElement, panel.querySelector('[data-asset-navigation-toggle="header"]'));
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
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  assert.equal(refreshed.open, true);
  assert.equal(renderAssetNavigationActions({primary:'<button>Manage folders</button>'}).includes('<details'), false);
});

for (const externalResize of [false, true]) test(`navigation resize (${externalResize ? 'between columns' : 'internal rail'}) persists through repaint, disables while collapsed, and disposes on unmount`, t => {
  const { dom, root, render } = setup(t), controller = createAssetNavigationPanel({ key: 'models', externalResize });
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
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  const handle = root.querySelector('[data-asset-navigation-resize]');
  assert.equal(handle.getAttribute('aria-disabled'), 'true');
  press(handle); assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '236px');
  root.querySelector('[data-asset-navigation-toggle]:not([hidden])').click();
  layout = paint(); controller.restore(root);
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '236px');
  press(root.querySelector('[data-asset-navigation-resize]'));
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '252px');
  events.abort(); press(root.querySelector('[data-asset-navigation-resize]'));
  assert.equal(layout.style.getPropertyValue('--asset-navigation-size'), '252px');
});
