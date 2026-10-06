import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Script } from 'node:vm';
import { JSDOM } from 'jsdom';
import { renderThemeSettings } from '../src/theme-settings.js';

const initializer = new Script(await readFile(new URL('../src/theme-init.js', import.meta.url), 'utf8'), { filename: 'theme-init.js' });

function setup(t, { saved, savedSidebar, systemDark = false, storageUnavailable = false } = {}) {
  const dom = new JSDOM('<!doctype html><html><head><meta name="theme-color" content="#f6f7f5"></head><body></body></html>', {
    url: 'http://127.0.0.1:4173/', runScripts: 'outside-only',
  });
  t.after(() => dom.window.close());
  const { window } = dom, { document } = window;
  const storage = window.localStorage;
  if (saved !== undefined) storage.setItem('awiw.theme', saved);
  if (savedSidebar !== undefined) storage.setItem('awiw.sidebar-collapsed', savedSidebar);
  if (storageUnavailable) Object.defineProperty(window, 'localStorage', {
    get() { throw new window.DOMException('Storage is unavailable', 'SecurityError'); },
  });
  const media = new window.EventTarget();
  media.matches = systemDark;
  media.media = '(prefers-color-scheme: dark)';
  window.matchMedia = query => { assert.equal(query, media.media); return media; };
  const changes = [];
  window.addEventListener('awiw:themechange', event => changes.push({ ...event.detail }));
  // Execute with only the head present, as the blocking bootstrap script does.
  document.body.remove();
  initializer.runInContext(dom.getInternalVMContext());
  return {
    window, document, storage, changes,
    theme: () => document.documentElement.dataset.theme,
    preference: () => document.documentElement.dataset.themePreference,
    chromeColor: () => document.querySelector('meta[name="theme-color"]').content,
    systemChange(dark) { media.matches = dark; media.dispatchEvent(new window.Event('change')); },
    storageChange(key, newValue) { window.dispatchEvent(new window.StorageEvent('storage', { key, newValue, storageArea: storage })); },
  };
}

function renderControls(t, fixture, locale = 'en') {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', { configurable: true, value: fixture.window });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'window', original); else delete globalThis.window; });
  const body = fixture.document.body || fixture.document.documentElement.appendChild(fixture.document.createElement('body'));
  body.innerHTML = renderThemeSettings((english, korean) => locale === 'ko' ? korean : english);
  return body;
}

function selectedControl(document) {
  return [...document.querySelectorAll('input[name="appearance-theme"]:checked')].map(input => input.value);
}

test('navigation starts collapsed before the body exists and honors a remembered expansion', t => {
  const fresh = setup(t);
  assert.equal(fresh.document.body, null);
  assert.ok(fresh.document.documentElement.classList.contains('sidebar-collapsed'));
  const expanded = setup(t, { savedSidebar: 'false' });
  assert.equal(expanded.document.documentElement.classList.contains('sidebar-collapsed'), false);
});

test('a remembered dark appearance reaches the document and browser chrome before the body exists', t => {
  const f = setup(t, { saved: 'dark' });
  assert.equal(f.document.body, null);
  assert.equal(f.theme(), 'dark');
  assert.equal(f.preference(), 'dark');
  assert.equal(f.chromeColor(), '#101112');
  assert.deepEqual(f.changes, [{ theme: 'dark', preference: 'dark' }]);
});

test('a new browser starts light even when the device is dark, and choosing dark survives the next load', t => {
  const f = setup(t, { systemDark: true });
  assert.equal(f.theme(), 'light');
  assert.equal(f.chromeColor(), '#f6f7f5');
  assert.equal(f.window.awiwTheme.set('dark'), true);
  const next = setup(t, { saved: f.storage.getItem('awiw.theme') });
  assert.equal(next.theme(), 'dark');
  assert.equal(next.chromeColor(), '#101112');
});

test('device changes follow System but never override an explicit Light or Dark choice', t => {
  const f = setup(t, { saved: 'system' });
  renderControls(t, f);
  assert.equal(f.theme(), 'light');
  assert.deepEqual(selectedControl(f.document), ['system']);
  f.systemChange(true);
  assert.equal(f.theme(), 'dark');
  assert.equal(f.chromeColor(), '#101112');
  assert.deepEqual(selectedControl(f.document), ['system']);
  f.window.awiwTheme.set('dark');
  const count = f.changes.length;
  f.systemChange(false);
  assert.equal(f.theme(), 'dark');
  assert.equal(f.changes.length, count);
  assert.deepEqual(selectedControl(f.document), ['dark']);
  f.window.awiwTheme.set('light');
  f.systemChange(true);
  assert.equal(f.theme(), 'light');
  assert.deepEqual(selectedControl(f.document), ['light']);
  f.window.awiwTheme.set('system');
  assert.equal(f.theme(), 'dark');
  assert.deepEqual(selectedControl(f.document), ['system']);
});

test('another tab can change or clear appearance without leaving the visible radio selection stale', t => {
  const f = setup(t, { systemDark: true });
  renderControls(t, f);
  f.storageChange('awiw.theme', 'dark');
  assert.equal(f.theme(), 'dark');
  assert.equal(f.chromeColor(), '#101112');
  assert.deepEqual(selectedControl(f.document), ['dark']);
  f.storageChange('awiw.theme', 'system');
  assert.equal(f.preference(), 'system');
  assert.deepEqual(selectedControl(f.document), ['system']);
  f.systemChange(false);
  assert.equal(f.theme(), 'light');
  f.storageChange('awiw.theme', 'not-a-theme');
  assert.equal(f.window.awiwTheme.get(), 'light');
  assert.deepEqual(selectedControl(f.document), ['light']);
  f.storageChange('awiw.theme', 'dark');
  f.storageChange('awiw.language', 'ko');
  assert.equal(f.theme(), 'dark');
  f.storageChange('awiw.theme', null);
  assert.equal(f.theme(), 'light');
  assert.equal(f.chromeColor(), '#f6f7f5');
  assert.deepEqual(selectedControl(f.document), ['light']);
  f.storageChange('awiw.theme', 'dark');
  f.storageChange(null, null);
  assert.equal(f.theme(), 'light');
  assert.deepEqual(selectedControl(f.document), ['light']);
});

test('blocked storage prevents persistence, not immediate appearance or control changes', t => {
  const f = setup(t, { storageUnavailable: true });
  renderControls(t, f);
  assert.equal(f.theme(), 'light');
  assert.equal(f.window.awiwTheme.set('dark'), false);
  assert.equal(f.theme(), 'dark');
  assert.equal(f.chromeColor(), '#101112');
  assert.deepEqual(selectedControl(f.document), ['dark']);
  assert.equal(f.window.awiwTheme.set('system'), false);
  f.systemChange(true);
  assert.equal(f.theme(), 'dark');
  assert.deepEqual(selectedControl(f.document), ['system']);
});

test('invalid stored or requested themes cannot create an unsupported appearance or overwrite a valid choice', t => {
  const f = setup(t, { saved: 'sepia' });
  assert.equal(f.theme(), 'light');
  f.window.awiwTheme.set('dark');
  const count = f.changes.length;
  for (const value of ['DARK', '', null, undefined, 0, {}, '<script>']) f.window.awiwTheme.set(value);
  assert.equal(f.theme(), 'dark');
  assert.equal(f.chromeColor(), '#101112');
  assert.equal(f.storage.getItem('awiw.theme'), 'dark');
  assert.equal(f.changes.length, count);
});

for (const [locale, legend, labels, hint] of [
  ['en', 'Theme', ['Light', 'Dark', 'System'], 'Images and videos keep their original colors.'],
  ['ko', '테마', ['라이트', '다크', '시스템 설정'], '이미지와 영상의 원래 색상은 유지됩니다.'],
]) {
  test(`${locale} appearance settings identify all three choices and preserve System selection when resolved to Dark`, t => {
    const f = setup(t, { saved: 'system', systemDark: true });
    const controls = renderControls(t, f, locale);
    assert.equal(controls.querySelector('legend').textContent, legend);
    assert.deepEqual([...controls.querySelectorAll('.theme-choice-title')].map(item => item.textContent), labels);
    assert.deepEqual([...controls.querySelectorAll('input')].map(input => [input.type, input.name, input.value]), [
      ['radio', 'appearance-theme', 'light'], ['radio', 'appearance-theme', 'dark'], ['radio', 'appearance-theme', 'system'],
    ]);
    assert.deepEqual(selectedControl(f.document), ['system']);
    assert.ok(controls.textContent.includes(hint));
    f.window.awiwTheme.set('light');
    assert.deepEqual(selectedControl(f.document), ['light']);
    assert.equal(f.theme(), 'light');
  });
}
