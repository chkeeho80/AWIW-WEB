import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCivitaiCurate } from '../src/civitai-curate.js';
import { getLocale, setLocale } from '../src/i18n.js';

const settle = async () => { for (let n = 0; n < 12; n++) await new Promise(resolve => setImmediate(resolve)); };
const rules = { creators: [], resources: [], baseModels: [], includeTerms: [], excludeTerms: [], sort: 'Newest', period: 'Week' };
async function fixture(t) {
  const dom = new JSDOM('<main id="host"></main>', { url: 'http://127.0.0.1:4173/#civitai/curate', pretendToBeVisual: true });
  const keys = ['document', 'window', 'localStorage', 'AbortController', 'FormData', 'CustomEvent', 'navigator', 'fetch', 'matchMedia'];
  const previous = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])), locale = getLocale(), calls = [], notifications = [];
  for (const key of keys.slice(0, 7)) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  Object.defineProperty(globalThis, 'matchMedia', { configurable: true, value: () => ({ matches: true }) });
  globalThis.fetch = async (url, options = {}) => {
    const path = String(url).replace('/api/civitai/curate/', ''), body = options.body && JSON.parse(options.body);
    calls.push({ path, body, method: options.method || 'GET' });
    if (path === 'catalog') return Response.json({ baseModels: [], sorts: ['Newest'], periods: ['Week'] });
    if (path === 'feeds') return Response.json({ items: [{ id: 'feed', name: 'Saved feed', revision: 1, rules }], selectedId: 'feed' });
    if (path === 'collections') return Response.json({ items: [{ id: 21, name: 'Saved collection' }] });
    if (path.endsWith('/cache')) return Response.json({ result: null });
    if (path === 'query') return Response.json({ items: [{ id: 1, username: 'fixture', prompt: 'Kept image prompt', resources: [] }, { id: 2, username: 'fixture-two', prompt: 'Second image prompt', resources: [] }], nextCursor: null, streamCount: 1, scannedCount: 2 });
    if (path === 'resources') return Response.json({ references: [], items: [] });
    throw new Error(`Unexpected fixture request ${path}`);
  };
  setLocale('en');
  const host = document.querySelector('#host'), ui = createCivitaiCurate({toast:(message,options)=>notifications.push({message,...options})});
  ui.setContentRatings({ configured: true, mask: 1, revision: 1 }); ui.mount(host); await settle();
  t.after(() => { ui.unmount(); dom.window.close(); for (const [key, value] of previous) value ? Object.defineProperty(globalThis, key, value) : delete globalThis[key]; setLocale(locale); });
  const click = action => { const button = host.querySelector(`[data-curate="${action}"]`); assert.ok(button, action); button.click(); };
  const geometry = () => {
    const layout = host.querySelector('[data-civitai-region-layout="curate"]'), panel = host.querySelector('[data-civitai-region-panel]');
    layout.getBoundingClientRect = () => ({ width: 1800 });
    panel.getBoundingClientRect = () => ({ width: panel.getAttribute('data-civitai-region-collapsed') === 'true' ? 20 : parseFloat(layout.style.getPropertyValue('--civitai-region-size')) || 270 });
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    return { layout, panel, toggle: panel.querySelector('[data-civitai-region-toggle]'), resize: panel.querySelector('[data-civitai-region-resize]') };
  };
  return { host, ui, dom, calls, notifications, click, geometry };
}

test('Curate copy confirms only after the clipboard write resolves and keeps the displayed prompt', async t => {
  const f = await fixture(t); f.click('image'); await settle();
  let resolve, copied;
  Object.defineProperty(f.dom.window.navigator, 'clipboard', {configurable:true,value:{writeText:value=>{copied=value;return new Promise(done=>{resolve=done;});}}});
  const count = f.calls.length, prompt = f.host.querySelector('.curate-prompt');
  f.click('copy-prompt'); await settle();
  assert.equal(copied, 'Kept image prompt'); assert.deepEqual(f.notifications, []);
  resolve(); await settle();
  assert.deepEqual(f.notifications, [{message:'Prompt copied.',kind:'success'}]);
  assert.equal(f.host.querySelector('.curate-prompt'), prompt); assert.equal(f.calls.length, count);
});

test('Curate missing clipboard is caught and reports a manual copy fallback without success', async t => {
  const f = await fixture(t); f.click('image'); await settle();
  Object.defineProperty(f.dom.window.navigator, 'clipboard', {configurable:true,value:undefined});
  const count = f.calls.length;
  f.click('copy-prompt'); await settle();
  assert.equal(f.notifications.length, 1); assert.equal(f.notifications[0].kind, 'error');
  assert.match(f.notifications[0].message, /Select the text and copy it manually/);
  assert.equal(f.host.querySelector('.curate-prompt').textContent, 'Kept image prompt'); assert.equal(f.calls.length, count);
});

test('Curate denied clipboard reports an error rather than a copied confirmation', async t => {
  const f = await fixture(t); f.click('image'); await settle();
  Object.defineProperty(f.dom.window.navigator, 'clipboard', {configurable:true,value:{writeText:async()=>{throw new Error('Clipboard permission denied');}}});
  f.click('copy-prompt'); await settle();
  assert.deepEqual(f.notifications.map(item=>item.kind), ['error']);
  assert.match(f.notifications[0].message, /Could not copy the prompt/);
});

test('Curate collapse, keyboard and pointer resizing retain unsaved filter inputs and loaded media without requests', async t => {
  const f = await fixture(t); f.click('editor');
  const field = f.host.querySelector('[data-curate-field="name"]'), card = f.host.querySelector('[data-curate="image"]');
  field.value = 'Unfinished feed'; field.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  const count = f.calls.length, g = f.geometry();
  g.toggle.click(); assert.equal(g.panel.getAttribute('data-civitai-region-collapsed'), 'true');
  assert.equal(g.panel.querySelector('.civitai-region-main').hidden, true);
  assert.match(g.panel.querySelector('.civitai-region-label').textContent, /Library & filters/);
  g.toggle.click(); g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '286px');
  for (const [type, x] of [['pointerdown', 300], ['pointermove', 330], ['pointerup', 330]]) {
    const event = new f.dom.window.MouseEvent(type, { bubbles: true, button: 0, clientX: x });
    Object.defineProperty(event, 'pointerId', { value: 1 }); g.resize.dispatchEvent(event);
  }
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '316px');
  assert.equal(f.host.querySelector('[data-curate-field="name"]'), field);
  assert.equal(field.value, 'Unfinished feed'); assert.equal(f.host.querySelector('[data-curate="image"]'), card);
  assert.equal(f.calls.length, count);
  assert.equal(f.dom.window.localStorage.getItem('awiw.civitai-region.curate.--civitai-region-size'), '316');
});

test('Library and Filters tabs preserve an unsaved draft and do not requery or save the feed', async t => {
  const f = await fixture(t), count = f.calls.length;
  assert.equal(f.host.querySelector('#curate-library').hidden, false);
  f.host.querySelector('[data-curate-scroll="library"]').scrollTop = 220;
  f.click('editor');
  const field = f.host.querySelector('[data-curate-field="includeTerms"]'); field.value = 'quiet forest';
  field.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  assert.equal(f.host.querySelector('#curate-library').hidden, true);
  f.host.querySelector('[data-curate-scroll="rules"]').scrollTop = 340;
  f.host.querySelector('[data-curate-scroll="library"]').scrollTop = 0;
  f.click('library'); assert.equal(f.host.querySelector('#curate-library').hidden, false);
  assert.equal(f.host.querySelector('[data-curate-scroll="library"]').scrollTop, 220);
  assert.equal(f.host.querySelector('#curate-filters'), null);
  f.click('editor'); assert.equal(f.host.querySelector('[data-curate-field="includeTerms"]').value, 'quiet forest');
  assert.equal(f.host.querySelector('[data-curate-scroll="rules"]').scrollTop, 340);
  assert.match(f.host.querySelector('[data-curate-draft]').textContent, /Changes are not saved/);
  assert.equal(f.calls.length, count);
  assert.equal(f.host.querySelectorAll('.curate-results-toolbar').length, 1);
  assert.equal(f.host.querySelector('.curate-topbar'), null);
  assert.ok(f.host.querySelector('.curate-library-section [data-curate="add-collection"][aria-label="Add collection"]'));
});

test('Curate saved width and collapse restore across repaint and remount without changing the selected result', async t => {
  const f = await fixture(t), g = f.geometry();
  g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
  g.toggle.click(); f.click('view');
  assert.equal(f.host.querySelector('[data-civitai-region-panel]').getAttribute('data-civitai-region-collapsed'), 'true');
  assert.match(f.host.textContent, /Saved feed/);
  f.ui.unmount(); f.ui.mount(f.host); await settle();
  const restored = f.geometry(); assert.equal(restored.panel.getAttribute('data-civitai-region-collapsed'), 'true');
  restored.toggle.click();
  assert.equal(restored.layout.style.getPropertyValue('--civitai-region-size'), '318px');
  assert.equal(f.host.querySelectorAll('[data-curate="image"]').length, 2);
});

test('resizing with ArrowRight in image details does not also navigate to the next image', async t => {
  const f = await fixture(t); f.click('image'); await settle();
  const g = f.geometry(), detail = f.host.querySelector('.curate-detail'), prompt = f.host.querySelector('.curate-prompt'), count = f.calls.length;
  g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '286px');
  assert.equal(f.host.querySelector('.curate-detail'), detail); assert.equal(f.host.querySelector('.curate-prompt'), prompt);
  assert.equal(prompt.textContent, 'Kept image prompt'); assert.match(detail.querySelector('.curate-detail-header').textContent, /1 \/ 2/);
  assert.equal(f.calls.length, count);
});
