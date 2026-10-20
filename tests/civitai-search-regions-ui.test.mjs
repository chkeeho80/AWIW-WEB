import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createCivitai } from '../src/civitai.js';
import { getLocale, setLocale } from '../src/i18n.js';

const settle = async () => { for (let n = 0; n < 12; n++) await new Promise(resolve => setImmediate(resolve)); };
const version = id => ({
  id, modelId: 1, modelName: 'Fixture model', name: `Version ${id}`, type: 'LORA', baseModel: 'SDXL', creator: 'fixture', description: 'Preserved description', triggerWords: ['fixture'],
  images: [{ id: 10, type: 'video', videoUrl: '/fixtures/sample.mp4', previewUrl: '/fixtures/poster.png' }, { id: 11, type: 'image', previewUrl: '/fixtures/sample.png' }],
  files: [{ id: id * 10, name: `fixture-${id}.safetensors`, hashes: { SHA256: 'a'.repeat(64) }, ownedIds: [] }],
});
async function fixture(t) {
  const dom = new JSDOM('<main id="host"></main>', { url: 'http://127.0.0.1:4173/#civitai/search', pretendToBeVisual: true });
  Object.defineProperty(dom.window, 'innerWidth', { configurable: true, value: 1800, writable: true });
  const keys = ['document', 'window', 'localStorage', 'AbortController', 'CustomEvent', 'fetch'], locale = getLocale();
  const previous = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)])), calls = [];
  for (const key of keys.slice(0, 5)) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(String(url), 'http://localhost'), call = { path: parsed.pathname, query: Object.fromEntries(parsed.searchParams), method: options.method || 'GET', body: options.body && JSON.parse(options.body) };
    calls.push(call);
    if (call.path === '/api/model-sources') return Response.json({ items: [{ id: 'models', path: 'D:/Models' }] });
    if (call.path === '/api/civitai/settings') return Response.json({ showDownloadLocationNotice: true });
    if (call.path === '/api/civitai/search') return Response.json({ versions: [version(101), version(102)], nextCursor: null });
    throw new Error(`Unexpected fixture request ${call.method} ${call.path}`);
  };
  setLocale('en');
  const host = document.querySelector('#host'), ui = createCivitai();
  ui.setContentRatings({ configured: true, mask: 1, revision: 1 }); host.innerHTML = ui.render(); ui.mount(host); await settle();
  t.after(() => { ui.unmount(); dom.window.close(); for (const [key, value] of previous) value ? Object.defineProperty(globalThis, key, value) : delete globalThis[key]; setLocale(locale); });
  const input = (id, value, type = 'input') => { const node = host.querySelector(`#${id}`); assert.ok(node, id); node.value = String(value); node.dispatchEvent(new dom.window.Event(type, { bubbles: true })); return node; };
  const click = (action, value) => { const button = host.querySelector(`[data-c-action="${action}"]${value === undefined ? '' : `[data-value="${value}"]`}`); assert.ok(button, action); button.click(); };
  const search = async () => { input('c-query', 'model:1'); host.querySelector('#c-search-form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })); await settle(); assert.ok(host.querySelector('#c-version')); };
  const geometry = (key, defaultWidth, width = 1800) => {
    const layout = host.querySelector(`[data-civitai-region-layout="${key}"]`), panel = host.querySelector(`[data-civitai-region-key="${key}"]`);
    assert.ok(layout, key); assert.ok(panel, key);
    layout.getBoundingClientRect = () => ({ width });
    panel.getBoundingClientRect = () => ({ width: panel.getAttribute('data-civitai-region-collapsed') === 'true' ? 20 : parseFloat(layout.style.getPropertyValue('--civitai-region-size')) || defaultWidth });
    dom.window.dispatchEvent(new dom.window.Event('resize'));
    return { layout, panel, toggle: panel.querySelector('[data-civitai-region-toggle]'), resize: panel.querySelector('[data-civitai-region-resize]') };
  };
  return { ui, host, dom, calls, input, click, search, geometry };
}

test('search options collapse and actual keyboard/pointer resizing preserve unsent query and filters without requests', async t => {
  const f = await fixture(t), query = f.input('c-query', 'Unsent query'), creator = f.input('c-creator', 'Unsent creator');
  const type = f.input('c-type', 'LORA', 'change'), sort = f.input('c-sort', 'Highest Rated', 'change');
  const count = f.calls.length, g = f.geometry('search-options', 244);
  g.toggle.click(); assert.equal(g.panel.querySelector('.civitai-region-main').hidden, true);
  assert.equal(g.panel.querySelector('.civitai-region-label').textContent, 'Search options');
  g.toggle.click(); g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '260px');
  for (const [eventType, x] of [['pointerdown', 300], ['pointermove', 330], ['pointerup', 330]]) {
    const event = new f.dom.window.MouseEvent(eventType, { bubbles: true, button: 0, clientX: x });
    Object.defineProperty(event, 'pointerId', { value: 1 }); g.resize.dispatchEvent(event);
  }
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '290px');
  for (const [id, node, value] of [['c-query', query, 'Unsent query'], ['c-creator', creator, 'Unsent creator'], ['c-type', type, 'LORA'], ['c-sort', sort, 'Highest Rated']]) {
    assert.equal(f.host.querySelector(`#${id}`), node); assert.equal(node.value, value);
  }
  assert.equal(f.calls.length, count);
  assert.equal(f.dom.window.localStorage.getItem('awiw.civitai-region.search-options.--civitai-region-size'), '290');
});

test('model information and files collapse/resize preserve live sample media, scroll and version/destination selections', async t => {
  const f = await fixture(t); await f.search(); f.input('c-version', 102, 'change'); f.input('c-destination', 'models', 'change');
  const video = f.host.querySelector('video'), versionSelect = f.host.querySelector('#c-version'), destination = f.host.querySelector('#c-destination');
  video.currentTime = 4.5;
  const infoScroll = f.host.querySelector('[data-c-scroll="info"]'), filesScroll = f.host.querySelector('[data-c-scroll="files"]');
  infoScroll.scrollTop = 178; filesScroll.scrollTop = 99;
  const info = f.geometry('search-info', 360, 1400), files = f.geometry('search-files', 344), count = f.calls.length;
  info.toggle.click(); files.toggle.click();
  assert.equal(info.panel.querySelector('.civitai-region-main').hidden, true); assert.equal(files.panel.querySelector('.civitai-region-main').hidden, true);
  assert.equal(f.host.querySelector('video'), video); assert.equal(video.currentTime, 4.5);
  info.toggle.click(); files.toggle.click();
  info.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  files.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(info.layout.style.getPropertyValue('--civitai-region-size'), '376px');
  assert.equal(files.layout.style.getPropertyValue('--civitai-region-size'), '328px');
  assert.equal(f.host.querySelector('video'), video); assert.equal(video.currentTime, 4.5);
  assert.equal(f.host.querySelector('#c-version'), versionSelect); assert.equal(versionSelect.value, '102');
  assert.equal(f.host.querySelector('#c-destination'), destination); assert.equal(destination.value, 'models');
  assert.equal(f.host.querySelector('[data-c-scroll="info"]'), infoScroll); assert.equal(infoScroll.scrollTop, 178);
  assert.equal(f.host.querySelector('[data-c-scroll="files"]'), filesScroll); assert.equal(filesScroll.scrollTop, 99);
  assert.match(filesScroll.textContent, /fixture-102\.safetensors/); assert.equal(f.calls.length, count);
});

test('independent Search region preferences survive repaint/remount without leaking between options, info and files', async t => {
  const f = await fixture(t), options = f.geometry('search-options', 244);
  options.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true })); options.toggle.click();
  await f.search();
  const info = f.geometry('search-info', 360, 1400), files = f.geometry('search-files', 344);
  info.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true, cancelable: true }));
  files.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowLeft', shiftKey: true, bubbles: true, cancelable: true })); info.toggle.click();
  const storage = f.dom.window.localStorage;
  for (const [key, width, collapsed] of [['search-options', '292', 'true'], ['search-info', '408', 'true'], ['search-files', '392', 'false']]) {
    assert.equal(storage.getItem(`awiw.civitai-region.${key}.--civitai-region-size`), width);
    // Untoggled regions have the default expanded preference rather than a redundant stored flag.
    assert.equal(storage.getItem(`awiw.civitai-region.${key}.collapsed`) || 'false', collapsed);
  }
  const searches = f.calls.filter(call => call.path === '/api/civitai/search').length;
  f.ui.unmount(); f.ui.mount(f.host); await settle();
  const restoredInfo = f.geometry('search-info', 360, 1400), restoredFiles = f.geometry('search-files', 344);
  assert.equal(restoredInfo.panel.getAttribute('data-civitai-region-collapsed'), 'true');
  assert.equal(restoredFiles.panel.getAttribute('data-civitai-region-collapsed'), 'false');
  restoredInfo.toggle.click(); assert.equal(restoredInfo.layout.style.getPropertyValue('--civitai-region-size'), '408px');
  assert.equal(restoredFiles.layout.style.getPropertyValue('--civitai-region-size'), '392px');
  assert.equal(f.host.querySelector('#c-version').value, '101');
  f.click('back'); const restoredOptions = f.geometry('search-options', 244);
  assert.equal(restoredOptions.panel.getAttribute('data-civitai-region-collapsed'), 'true'); restoredOptions.toggle.click();
  assert.equal(restoredOptions.layout.style.getPropertyValue('--civitai-region-size'), '292px');
  assert.equal(f.host.querySelector('#c-query').value, 'model:1');
  assert.equal(f.calls.filter(call => call.path === '/api/civitai/search').length, searches);
  assert.ok(f.calls.every(call => call.method === 'GET'));
});

test('stacked Files disables horizontal resizing, keeps its preferred width and restores wide sizing without replacing sample media', async t => {
  const f = await fixture(t); await f.search();
  const g = f.geometry('search-files', 344), video = f.host.querySelector('video'), destination = f.host.querySelector('#c-destination');
  const filesScroll = f.host.querySelector('[data-c-scroll="files"]'), key = 'awiw.civitai-region.search-files.--civitai-region-size';
  video.currentTime = 4.5; filesScroll.scrollTop = 99;
  g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '328px');
  assert.equal(f.dom.window.localStorage.getItem(key), '328');
  const requests = f.calls.length;
  f.dom.window.innerWidth = 900;
  g.layout.getBoundingClientRect = () => ({ width: 834 });
  g.panel.getBoundingClientRect = () => ({ width: 834 });
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(g.resize.getAttribute('aria-disabled'), 'true'); assert.equal(g.resize.tabIndex, -1);
  g.resize.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '328px');
  assert.equal(f.dom.window.localStorage.getItem(key), '328');
  destination.focus(); g.toggle.click();
  const rail = g.panel.querySelector('.civitai-region-rail [data-civitai-region-toggle]');
  assert.equal(f.dom.window.document.activeElement, rail);
  g.toggle.click();
  assert.equal(f.host.querySelector('video'), video); assert.equal(video.currentTime, 4.5);
  assert.equal(f.host.querySelector('#c-destination'), destination);
  assert.equal(f.host.querySelector('[data-c-scroll="files"]'), filesScroll); assert.equal(filesScroll.scrollTop, 99);
  f.dom.window.innerWidth = 1800;
  g.layout.getBoundingClientRect = () => ({ width: 1800 });
  g.panel.getBoundingClientRect = () => ({ width: parseFloat(g.layout.style.getPropertyValue('--civitai-region-size')) || 344 });
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(g.resize.getAttribute('aria-disabled'), 'false'); assert.equal(g.resize.tabIndex, 0);
  assert.equal(g.layout.style.getPropertyValue('--civitai-region-size'), '328px');
  assert.equal(f.dom.window.localStorage.getItem(key), '328');
  assert.equal(f.host.querySelector('video'), video); assert.equal(f.calls.length, requests);
});
