import test from 'node:test';
import assert from 'node:assert/strict';
import { createFolderPicker } from '../src/folder-picker.js';
import { setLocale } from '../src/i18n.js';

const settle = async () => { for (let index = 0; index < 8; index++) await new Promise(resolve => setImmediate(resolve)); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
function browser(t) {
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document'), originalFetch = globalThis.fetch;
  const document = { activeElement: null, documentElement: { lang: 'en' } }, dialogs = [], requests = [];
  class Node {
    constructor(selector = '') { this.selector = selector; this.dataset = {}; this.value = ''; this.disabled = false; this.isConnected = true; }
    matches(selector) { return selector === this.selector; }
    closest() { return this; }
    focus() { this.focused = true; document.activeElement = this; }
  }
  class Dialog extends Node {
    listeners = new Map(); nodes = new Map(); attributes = new Map(); open = false; html = '';
    set innerHTML(html) { this.html = html; this.nodes.clear(); }
    get innerHTML() { return this.html; }
    setAttribute(name, value) { this.attributes.set(name, value); if (name === 'open') this.open = true; }
    querySelector(selector) {
      if (!this.nodes.has(selector)) { const node = new Node(selector); if (selector === '[data-folder-picker-path]') node.value = this.html.match(/data-folder-picker-path value="([^"]*)"/)?.[1] || ''; this.nodes.set(selector, node); }
      return this.nodes.get(selector);
    }
    addEventListener(name, callback, { signal } = {}) { const handlers = this.listeners.get(name) || new Set(); handlers.add(callback); this.listeners.set(name, handlers); signal?.addEventListener('abort', () => handlers.delete(callback), { once: true }); }
    emit(name, event = {}) { let prevented = false; const payload = { target: this, preventDefault() { prevented = true; }, ...event }; for (const handler of this.listeners.get(name) || []) handler(payload); return prevented; }
    showModal() { this.open = true; this.showCount = (this.showCount || 0) + 1; }
    close() { this.open = false; this.emit('close'); }
    remove() { this.isConnected = false; for (const node of this.nodes.values()) node.isConnected = false; document.body.children = document.body.children.filter(item => item !== this); }
    click(action, path = '') { const target = new Node(); target.dataset = { folderPickerAction: action, path }; this.emit('click', { target }); }
    submit(path) { this.querySelector('[data-folder-picker-path]').value = path; this.emit('submit', { target: new Node('[data-folder-picker-form]') }); }
  }
  const trigger = new Node('trigger'); document.activeElement = trigger;
  document.body = { children: [], append(dialog) { this.children.push(dialog); } };
  document.createElement = tag => { assert.equal(tag, 'dialog'); const dialog = new Dialog(); dialogs.push(dialog); return dialog; };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document });
  t.after(() => { setLocale('en'); if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument); else delete globalThis.document; globalThis.fetch = originalFetch; });
  return { document, dialogs, trigger, requests };
}
const directories = {
  '': { path: '', parent: null, items: [], roots: [{ name: 'Home', path: '/home/fixture' }, { name: 'Disk', path: '/disk' }] },
  '/disk': { path: '/disk', parent: '/', items: [{ name: 'ComfyUI', path: '/disk/ComfyUI' }], roots: [] },
  '/disk/ComfyUI': { path: '/disk/ComfyUI', parent: '/disk', items: [], roots: [] },
};

test('opens a modal immediately, prefers the native picker, returns its path and restores focus', async t => {
  const b = browser(t), native = deferred(), nativeCalls = [], browseCalls = [];
  const picker = createFolderPicker({ nativePick: options => { nativeCalls.push(options); return native.promise; }, browseDirectories: path => browseCalls.push(path) });
  const chosen = picker.choose({ initialPath: '/disk', title: 'ComfyUI folder' }), dialog = b.dialogs[0];
  assert.equal(dialog.open, true); assert.equal(dialog.showCount, 1); assert.match(dialog.innerHTML, /ComfyUI folder/); assert.match(dialog.innerHTML, /system selection window/);
  assert.equal(nativeCalls[0].initialPath, '/disk'); assert.equal(nativeCalls[0].signal.aborted, false); assert.deepEqual(browseCalls, []);
  native.resolve({ supported: true, cancelled: false, path: '/disk/ComfyUI' });
  assert.equal(await chosen, '/disk/ComfyUI'); assert.equal(dialog.isConnected, false); assert.equal(b.document.activeElement, b.trigger); assert.deepEqual(browseCalls, []);
});

test('native cancellation closes the dialog without unexpectedly opening the AWIW fallback', async t => {
  const b = browser(t); let browsed = false;
  const picker = createFolderPicker({ nativePick: async () => ({ supported: true, cancelled: true }), browseDirectories: () => { browsed = true; } });
  assert.equal(await picker.choose(), null); assert.equal(browsed, false); assert.equal(b.document.body.children.length, 0);
});

test('unsupported native selection keeps the same modal and supports locations, folder rows, parent and current-folder selection', async t => {
  const b = browser(t), calls = [];
  const picker = createFolderPicker({ nativePick: async () => ({ supported: false, reason: 'unsupported-platform' }), browseDirectories: async path => { calls.push(path); return directories[path]; } });
  const chosen = picker.choose(); await settle(); const dialog = b.dialogs[0];
  assert.equal(b.dialogs.length, 1); assert.equal(dialog.showCount, 1); assert.match(dialog.innerHTML, /Home/); assert.match(dialog.innerHTML, /folder-directory-row/); assert.match(dialog.innerHTML, /chevron|svg/);
  dialog.click('browse', '/disk'); await settle(); assert.match(dialog.innerHTML, /ComfyUI/); assert.match(dialog.innerHTML, /Up one folder/);
  dialog.click('browse', '/disk/ComfyUI'); await settle(); assert.match(dialog.innerHTML, /has no subfolders/);
  dialog.click('browse', '/disk'); await settle(); dialog.click('select');
  assert.equal(await chosen, '/disk'); assert.deepEqual(calls, ['', '/disk', '/disk/ComfyUI', '/disk']);
});

test('Choose in AWIW aborts native waiting and ignores its late success', async t => {
  const b = browser(t), native = deferred(); let nativeSignal;
  const picker = createFolderPicker({ nativePick: ({ signal }) => { nativeSignal = signal; return native.promise; }, browseDirectories: async path => directories[path] });
  const chosen = picker.choose({ initialPath: '/disk' }); const dialog = b.dialogs[0]; dialog.click('web'); await settle();
  assert.equal(nativeSignal.aborted, true); assert.match(dialog.innerHTML, /Select this folder/);
  native.resolve({ supported: true, path: '/late/native-choice' }); await settle(); assert.equal(dialog.open, true);
  dialog.click('select'); assert.equal(await chosen, '/disk');
});

test('Escape, external abort and a replacement choose each cancel only their own pending request', async t => {
  const b = browser(t), nativeCalls = [];
  const picker = createFolderPicker({ nativePick: options => { const pending = deferred(); nativeCalls.push({ ...options, ...pending }); return pending.promise; } });
  let chosen = picker.choose(); assert.equal(b.dialogs[0].emit('cancel'), true); assert.equal(await chosen, null); assert.equal(nativeCalls[0].signal.aborted, true);
  const controller = new AbortController(); chosen = picker.choose({ signal: controller.signal }); controller.abort(); assert.equal(await chosen, null); assert.equal(nativeCalls[1].signal.aborted, true);
  const old = picker.choose(), current = picker.choose({ initialPath: '/new' }); assert.equal(await old, null); assert.equal(nativeCalls[2].signal.aborted, true);
  nativeCalls[2].resolve({ supported: true, path: '/old' }); await settle(); assert.equal(b.document.body.children.length, 1);
  nativeCalls[3].resolve({ supported: true, cancelled: true }); assert.equal(await current, null);
});

test('directory failures stay recoverable and late folder reads cannot replace a newer selection', async t => {
  const b = browser(t), slow = deferred(); let slowSignal;
  const picker = createFolderPicker({ nativePick: async () => { throw new Error('Native helper unavailable'); }, browseDirectories: async (path, { signal }) => {
    if (path === '/missing') throw new Error('Folder not found.');
    if (path === '/slow') { slowSignal = signal; return slow.promise; }
    return directories[path];
  } });
  const chosen = picker.choose(); await settle(); const dialog = b.dialogs[0]; assert.match(dialog.innerHTML, /Native helper unavailable/); dialog.submit('/missing'); await settle();
  assert.match(dialog.innerHTML, /Folder not found/); dialog.click('select'); assert.equal(dialog.open, true);
  dialog.submit('/slow'); dialog.click('browse', '/disk'); await settle(); assert.equal(slowSignal.aborted, true);
  slow.resolve({ path: '/slow', parent: '/', items: [{ name: 'STALE_FOLDER', path: '/slow/stale' }], roots: [] }); await settle();
  assert.doesNotMatch(dialog.innerHTML, /STALE_FOLDER/); dialog.click('select'); assert.equal(await chosen, '/disk');
});

test('default requests use the native endpoint first and include request header and abort signals', async t => {
  const b = browser(t); globalThis.fetch = async (url, options = {}) => {
    b.requests.push({ url, options });
    return Response.json(url === '/api/directories/pick' ? { supported: false } : directories['']);
  };
  const picker = createFolderPicker(), chosen = picker.choose({ initialPath: '' }); await settle();
  assert.equal(b.requests[0].url, '/api/directories/pick'); assert.equal(b.requests[0].options.method, 'POST');
  assert.equal(b.requests[0].options.headers['X-AWIW-Request'], '1'); assert.deepEqual(JSON.parse(b.requests[0].options.body), { initialPath: '' });
  assert.equal(b.requests[1].url, '/api/directories?path='); assert.ok(b.requests[1].options.signal);
  picker.cancel(); assert.equal(await chosen, null); assert.equal(b.requests[1].options.signal.aborted, true);
});

test('Korean UI and escaped names stay inside the dedicated body dialog', async t => {
  const b = browser(t); setLocale('ko');
  const picker = createFolderPicker({ nativePick: async () => ({ supported: false }), browseDirectories: async () => ({ path: '', roots: [{ name: '<img src=x onerror=bad>', path: '/"bad' }] }) });
  const chosen = picker.choose({ title: '폴더 선택 <test>' }); await settle();
  assert.equal(b.document.body.children.length, 1); assert.match(b.dialogs[0].innerHTML, /폴더 선택 &lt;test&gt;/); assert.match(b.dialogs[0].innerHTML, /현재 폴더 선택/);
  assert.doesNotMatch(b.dialogs[0].innerHTML, /<img/); assert.match(b.dialogs[0].innerHTML, /&quot;bad/);
  picker.cancel(); assert.equal(await chosen, null);
});
