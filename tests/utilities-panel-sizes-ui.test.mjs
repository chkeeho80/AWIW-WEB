import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createUtilities } from '../src/utilities.js';
import { getLocale, setLocale } from '../src/i18n.js';
import { PANEL_SIZE_RESET_EVENT } from '../src/panel-size-preferences.js';

const widthKeys = [
  'awiw.asset-navigation.models.width.--asset-navigation-size',
  'awiw.asset-regions.components.--components-inspector-size',
  'awiw.composer.image.regions.v1.--ci-result-width',
];
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character]));
async function flush() { for (let index = 0; index < 8; index++) await tick(); }

async function fixture(t, language = 'en') {
  const dom = new JSDOM('<!doctype html><html data-theme="dark"><body class="settings-page reduce-motion"><main></main><textarea id="unsaved-draft">Keep my unsaved text</textarea></body></html>', { url: 'http://127.0.0.1:4173/#settings/general' });
  const keys = ['window', 'document', 'CustomEvent', 'localStorage', 'fetch'];
  const original = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys.filter(key => key !== 'fetch')) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: key === 'window' ? dom.window : dom.window[key] });
  dom.window.awiwTheme = { get: () => 'dark' };
  setLocale(language);
  const storage = dom.window.localStorage, calls = [], events = [];
  const saved = {
    'awiw.asset-navigation.models.collapsed': 'true',
    'awiw.asset-regions.components.inspector.collapsed': 'true',
    'awiw.composer.image.draft': JSON.stringify({ prompt: 'A retained draft', model: 'local-model' }),
    'awiw.theme': 'dark',
    'awiw.language': language,
    'awiw.reduce-motion': 'true',
    'awiw.asset-folder-sort.models': 'recent',
  };
  for (const [key, value] of Object.entries(saved)) storage.setItem(key, value);
  widthKeys.forEach((key, index) => storage.setItem(key, String(300 + index * 40)));
  const dispatch = dom.window.dispatchEvent.bind(dom.window);
  dom.window.dispatchEvent = event => { events.push(event); return dispatch(event); };
  globalThis.fetch = async (url, options = {}) => {
    assert.equal(url, '/api/app/runtime'); assert.equal(options.method || 'GET', 'GET');
    calls.push({ url, method: options.method || 'GET' });
    return Response.json({ instanceId: 'test', managed: false, state: 'running', activeTasks: [] });
  };
  const ui = createUtilities({ escapeHtml }), root = dom.window.document.querySelector('main');
  const mount = (host = root) => { host.innerHTML = ui.render('settings', 'general'); ui.mount(host, 'settings', 'general'); return host; };
  mount(); await flush();
  t.after(() => {
    ui.unmount(); setLocale('en'); dom.window.close();
    for (const [key, descriptor] of original) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
  });
  return { dom, root, ui, mount, storage, saved, calls, events };
}

for (const [language, title, label, feedback] of [
  ['en', 'Panel sizes', 'Reset panel sizes', 'Panel sizes reset to their defaults.'],
  ['ko', '패널 너비', '패널 너비 초기화', '패널 너비를 기본값으로 되돌렸습니다.'],
]) test(`${language} General settings reset panel widths while preserving unrelated preferences and drafts`, async t => {
  const f = await fixture(t, language);
  const section = f.root.querySelector('.settings-appearance-region .settings-panel-sizes');
  const button = section.querySelector('[data-u-action="reset-panel-sizes"]'), status = section.querySelector('[role="status"]');
  assert.equal(section.querySelector('h3').textContent, title); assert.equal(button.textContent, label);
  assert.equal(status.textContent, '');
  const drafts = f.dom.window.document.querySelector('#unsaved-draft'), languageSelect = f.root.querySelector('#language-select'), motion = f.root.querySelector('#reduce-motion'), theme = f.root.querySelector('[name="appearance-theme"][value="dark"]');
  const requests = f.calls.length;
  button.focus(); button.click();
  assert.equal(status.textContent, feedback);
  for (const key of widthKeys) assert.equal(f.storage.getItem(key), null, 'Saved widths for every workspace are removed by the real reset API');
  for (const [key, value] of Object.entries(f.saved)) assert.equal(f.storage.getItem(key), value, key);
  assert.equal(f.dom.window.document.activeElement, button);
  assert.equal(languageSelect.value, language); assert.equal(getLocale(), language);
  assert.equal(f.root.querySelector('#language-select'), languageSelect);
  assert.equal(motion.checked, true); assert.equal(theme.checked, true);
  assert.equal(f.dom.window.document.documentElement.dataset.theme, 'dark');
  assert.equal(f.dom.window.document.body.classList.contains('reduce-motion'), true);
  assert.equal(drafts.value, 'Keep my unsaved text'); assert.equal(drafts.isConnected, true);
  assert.equal(f.root.querySelector('dialog'), null, 'A width reset is immediate');
  assert.equal(f.calls.length, requests, 'Resetting browser panel sizes makes no server requests');
  assert.equal(f.events.length, 1, 'The real API notifies mounted workspaces once');
  assert.equal(f.events[0].type, PANEL_SIZE_RESET_EVENT);
});

for (const [language, feedback] of [
  ['en', 'Panel sizes reset for this session. This browser could not save the reset.'],
  ['ko', '이번 실행의 패널 너비를 기본값으로 되돌렸습니다. 브라우저에 초기화 상태를 저장하지 못했습니다.'],
]) test(`${language} General settings report when the browser cannot persist a panel reset`, async t => {
  const f = await fixture(t, language);
  Object.defineProperty(f.dom.window, 'localStorage', { configurable: true, get() { throw new Error('Storage blocked'); } });
  f.root.querySelector('[data-u-action="reset-panel-sizes"]').click();
  assert.equal(f.root.querySelector('[data-u-panel-sizes-status]').textContent, feedback);
  assert.equal(f.storage.getItem(widthKeys[0]), '300', 'A failed persistence attempt is not reported as deleting the saved width');
  assert.equal(f.events.length, 1); assert.equal(f.events[0].type, PANEL_SIZE_RESET_EVENT);
  for (const [key, value] of Object.entries(f.saved)) assert.equal(f.storage.getItem(key), value, key);
});

test('General settings dispose the old reset handler and bind one handler after remount', async t => {
  const f = await fixture(t), oldButton = f.root.querySelector('[data-u-action="reset-panel-sizes"]');
  const next = f.dom.window.document.createElement('main'); f.dom.window.document.body.append(next); f.mount(next); await flush();
  oldButton.click(); assert.equal(f.storage.getItem(widthKeys[0]), '300'); assert.equal(f.events.length, 0);
  const button = next.querySelector('[data-u-action="reset-panel-sizes"]'); button.click();
  assert.equal(f.events.length, 1); assert.equal(f.storage.getItem(widthKeys[0]), null);
  f.ui.unmount(); f.storage.setItem(widthKeys[0], '360'); button.click();
  assert.equal(f.storage.getItem(widthKeys[0]), '360'); assert.equal(f.events.length, 1);
  f.mount(next); await flush(); next.querySelector('[data-u-action="reset-panel-sizes"]').click();
  assert.equal(f.events.length, 2); assert.equal(f.storage.getItem(widthKeys[0]), null);
});
