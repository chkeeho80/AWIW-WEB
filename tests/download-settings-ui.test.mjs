import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createUtilities } from '../src/utilities.js';
import { setLocale } from '../src/i18n.js';
import { FAMILY_ORDER } from '../src/model-families.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
async function until(predicate) { for (let i = 0; i < 100 && !predicate(); i++) await tick(); assert.ok(predicate(), 'The expected settings state should arrive.'); }
class Surface {
  isConnected = true; html = ''; nodes = [];
  set innerHTML(value) {
    this.html = value;
    this.nodes = [...value.matchAll(/<(input|button|details|span|dialog|select)\b([^>]*)>/g)].map(([, tag, attributes]) => {
      const attrs = Object.fromEntries([...attributes.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].map(([, key, value]) => [key, value ?? '']));
      const dataset = Object.fromEntries(Object.entries(attrs).filter(([key]) => key.startsWith('data-')).map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()), value]));
      return { tag, attrs, dataset, value: attrs.value || '', checked: Object.hasOwn(attrs, 'checked'), disabled: Object.hasOwn(attrs, 'disabled'), open: Object.hasOwn(attrs, 'open'), textContent: '', showModal() { this.open = true; } };
    });
  }
  get innerHTML() { return this.html; }
  querySelectorAll(selector) {
    const match = selector.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return match ? this.nodes.filter(node => Object.hasOwn(node.attrs, match[1]) && (match[2] === undefined || node.attrs[match[1]] === match[2])) : [];
  }
  querySelector(selector) { return selector.startsWith('#') ? this.nodes.find(node => node.attrs.id === selector.slice(1)) : this.querySelectorAll(selector)[0]; }
  click(action, value = '', namespace = 'd') {
    const target = { dataset: { [namespace + 'Action']: action, value }, disabled: false, closest(selector) { return selector === `[data-${namespace}-action]` ? this : null; } };
    return this.onclick?.({ target });
  }
  input(field, value) { return this.oninput?.({ target: { dataset: { dField: field }, value } }); }
  notice(checked) { const target = this.querySelector('[data-d-notice]'); assert.ok(target); target.checked = checked; return this.onchange?.({ target }); }
  toggle(key, open = true) { const node = this.querySelectorAll('[data-d-disclosure]').find(node => node.dataset.dDisclosure === key); assert.ok(node); node.open = open; node.ontoggle(); }
}
async function setup(t, { language = 'en', routing = {}, notice, settingsGet, settingsSave, directoryGet, sourcesError } = {}) {
  const globals = ['fetch', 'document', 'window'], originals = new Map(globals.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { documentElement: { lang: 'en' }, body: { classList: { contains: () => false } } } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {} } });
  setLocale(language);
  const calls = [], toasts = [];
  let settings = { configured: true, source: 'saved', mediaEnabled: false, downloadSourceId: 'existing', downloadRouting: { defaultPath: '', kinds: {}, categories: {}, ...routing }, downloadFallbackPath: 'C:/AWIW/data/downloads', downloadDefaultPath: routing.defaultPath || 'C:/AWIW/data/downloads', ...(notice === undefined ? {} : { showDownloadLocationNotice: notice }) };
  const directories = {
    '': { path: '', parent: null, roots: [{ path: 'X:/', name: 'X:' }], items: [] },
    'X:/': { path: 'X:/', parent: null, roots: [], items: [{ path: 'X:/Custom', name: 'Custom' }] },
    'X:/Custom': { path: 'X:/Custom', parent: 'X:/', roots: [], items: [] },
    'Y:/Registered': { path: 'Y:/Registered', parent: 'Y:/', roots: [], items: [{ path: 'Y:/Registered/Child', name: 'Child' }] },
  };
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url, 'http://localhost'), call = { path: parsed.pathname, query: parsed.searchParams, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, headers: options.headers || {} };
    calls.push(call);
    if (call.path === '/api/civitai/settings') {
      if (call.method === 'GET') return settingsGet ? settingsGet(call, settings) : Response.json(settings);
      assert.equal(call.headers['X-AWIW-Request'], '1');
      if (settingsSave) return settingsSave(call, settings);
      settings = { ...settings, ...call.body, ...(call.body.downloadRouting ? { downloadDefaultPath: call.body.downloadRouting.defaultPath || settings.downloadFallbackPath } : {}) };
      return Response.json(settings);
    }
    if (call.path === '/api/model-sources') return sourcesError ? Response.json({ error: { message: 'Sources offline' } }, { status: 503 }) : Response.json({ items: [{ id: 'existing', name: 'Registered models', path: 'Y:/Registered' }] });
    if (call.path === '/api/directories') {
      if (directoryGet) return directoryGet(call);
      const directory = directories[call.query.get('path')];
      return directory ? Response.json(directory) : Response.json({ error: { message: 'Folder does not exist yet.' } }, { status: 400 });
    }
    assert.fail('Unexpected request: ' + call.method + ' ' + url);
  };
  const ui = createUtilities({ escapeHtml: esc, toast: message => toasts.push(message) }), root = new Surface();
  root.innerHTML = ui.render('settings', 'downloads'); ui.mount(root, 'settings', 'downloads');
  t.after(() => { ui.unmount(); setLocale('en'); for (const [key, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; });
  if (!settingsGet) await until(() => !root.html.includes('Loading download settings') && !root.html.includes('다운로드 설정 불러오는 중'));
  return { ui, root, calls, toasts, html: () => ui.render('settings', 'downloads'), settings: () => settings };
}

test('Downloads starts compact with portable default, ordered families and a single Other destination', async t => {
  const f = await setup(t);
  assert.match(f.root.html, /Default destination/); assert.match(f.root.html, /placeholder="C:\/AWIW\/data\/downloads"/);
  assert.match(f.root.html, /Category folders/); assert.match(f.root.html, /0 custom folders/);
  assert.equal((f.root.html.match(/<details[^>]* open/g) || []).length, 0);
  assert.equal((f.root.html.match(/data-d-field="other"/g) || []).length, 1);
  assert.doesNotMatch(f.root.html, /data-d-field="[^"]*:OTHER"/);
  for (const [group, families] of Object.entries(FAMILY_ORDER)) {
    const actual = [...f.root.html.matchAll(new RegExp(`data-d-field="${group}:([^\"]+)"`, 'g'))].map(match => match[1]);
    assert.deepEqual(actual, families.filter(family => family !== 'OTHER'));
  }
  assert.match(f.root.html, /LoRA\/KR2/); assert.match(f.root.html, /FLUX\.2 Klein/);
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});

test('manual custom paths are draft-only and one save preserves API-key, media, and old source settings', async t => {
  const f = await setup(t);
  f.root.input('default', '  D:\\New downloads  '); f.root.input('loras', 'E:\\Models\\Loras'); f.root.input('loras:KR2', 'Z:\\Krea & <special>');
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  assert.match(f.html(), /value="Z:\\Krea &amp; &lt;special&gt;"/); assert.match(f.html(), /E:\\Models\\Loras\\IL/);
  assert.match(f.html(), /2 custom folders/); assert.match(f.html(), /Unsaved changes/);
  await f.root.click('save');
  const writes = f.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].body, { downloadRouting: { defaultPath: 'D:\\New downloads', kinds: { loras: 'E:\\Models\\Loras' }, categories: { 'loras:KR2': 'Z:\\Krea & <special>' } } });
  assert.equal(f.settings().configured, true); assert.equal(f.settings().mediaEnabled, false); assert.equal(f.settings().downloadSourceId, 'existing');
  assert.match(f.root.html, /Download settings saved/); assert.match(f.root.html, /data-d-action="save" disabled/);
  assert.equal(f.toasts.length, 1);
});

test('individual reset returns to the current inherited folder and disclosures survive refreshes', async t => {
  const f = await setup(t, { routing: { defaultPath: 'D:/Base', kinds: { loras: 'E:/Loras' }, categories: { 'loras:KR2': 'F:/Krea' } } });
  f.root.toggle('categories'); f.root.toggle('loras'); f.root.click('reset', 'loras:KR2');
  assert.match(f.root.html, /data-d-disclosure="categories" open/); assert.match(f.root.html, /data-d-disclosure="loras" open/);
  assert.match(f.root.html, /data-d-field="loras:KR2"[^>]*value=""[^>]*placeholder="E:\/Loras\/KR2"/);
  f.root.click('reset', 'loras'); assert.match(f.root.html, /placeholder="D:\/Base\/LoRA\/KR2"/);
  f.root.click('reset', 'default'); assert.match(f.root.html, /placeholder="C:\/AWIW\/data\/downloads\/LoRA\/KR2"/);
  assert.match(f.root.html, /0 custom folders/);
  await f.root.click('save'); assert.deepEqual(f.calls.find(call => call.method === 'POST').body.downloadRouting, { defaultPath: '', kinds: {}, categories: {} });
});

test('failed saves retain all edited paths, prevent duplicate saves, and can retry', async t => {
  const pending = deferred(); let attempts = 0;
  const f = await setup(t, { settingsSave: (call, settings) => ++attempts === 1 ? pending.promise : Response.json({ ...settings, downloadRouting: call.body.downloadRouting }) });
  f.root.input('loras:KR2', 'D:/Keep draft'); const saving = f.root.click('save');
  await until(() => f.calls.some(call => call.method === 'POST'));
  assert.match(f.root.html, /Saving…/); assert.match(f.root.html, /data-d-field="loras:KR2"[^>]*disabled/);
  await f.root.click('save'); f.root.input('loras:KR2', 'D:/Not allowed'); f.root.click('reset', 'loras:KR2');
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 1);
  pending.resolve(Response.json({ error: { message: 'Cannot use this destination' } }, { status: 400 })); await saving;
  assert.match(f.root.html, /Cannot use this destination/); assert.match(f.root.html, /value="D:\/Keep draft"/); assert.match(f.root.html, /Unsaved changes/);
  await f.root.click('save'); assert.equal(attempts, 2); assert.match(f.root.html, /Download settings saved/);
});

test('folder navigation uses arrows and Use this folder, and selecting a registered folder only changes the draft', async t => {
  const f = await setup(t); f.root.input('default', 'X:/');
  await f.root.click('browse', 'default'); assert.match(f.root.html, /data-d-action="browse-path" data-value="X:\/Custom"/); assert.match(f.root.html, /download-folder-arrow/);
  assert.doesNotMatch(f.root.html.split('<dialog')[1], /type="checkbox"/); assert.match(f.root.html, /Use this folder/);
  await f.root.click('browse-path', 'X:/Custom'); assert.match(f.root.html, /Parent folder/);
  f.root.click('use-folder'); assert.doesNotMatch(f.root.html, /data-d-browser/); assert.match(f.root.html, /data-d-field="default"[^>]*value="X:\/Custom"/);
  await f.root.click('browse', 'loras');
  assert.match(f.root.html, /Folder does not exist yet/); assert.match(f.root.html, /data-d-action="use-folder" disabled/);
  await f.root.onchange({ target: { dataset: { dSource: '' }, value: 'Y:/Registered' } });
  assert.match(f.root.html, /data-d-action="browse-path" data-value="Y:\/Registered\/Child"/);
  f.root.click('use-folder'); assert.match(f.root.html, /data-d-field="loras"[^>]*value="Y:\/Registered"/);
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
});

test('typed browser paths and returning to drives preserve other drafts', async t => {
  const f = await setup(t); f.root.input('loras:KR2', 'Z:/Unrelated'); await f.root.click('browse', 'default');
  f.root.oninput({ target: { dataset: { dBrowseInput: '' }, value: 'X:/Custom' } });
  let prevented = false; await f.root.onsubmit({ target: { dataset: { dForm: 'browse' } }, preventDefault() { prevented = true; } }); assert.equal(prevented, true);
  assert.match(f.root.html, /class="download-current-path">X:\/Custom/);
  await f.root.click('browse-path', ''); assert.match(f.root.html, /data-d-action="browse-path" data-value="X:\/"/);
  f.root.click('close-browser'); assert.match(f.root.html, /value="Z:\/Unrelated"/); assert.match(f.root.html, /data-d-field="default"[^>]*value=""/);
});

test('closing and reopening folder navigation rejects older directory results', async t => {
  const pending = [];
  const f = await setup(t, { directoryGet: () => { const request = deferred(); pending.push(request); return request.promise; } });
  const first = f.root.click('browse', 'default'); await until(() => pending.length === 1);
  f.root.click('close-browser'); const second = f.root.click('browse', 'loras'); await until(() => pending.length === 2);
  pending[1].resolve(Response.json({ path: 'X:/Current', parent: 'X:/', items: [] })); await second;
  pending[0].resolve(Response.json({ path: 'X:/Stale', parent: 'X:/', items: [] })); await first;
  assert.match(f.root.html, /X:\/Current/); assert.doesNotMatch(f.root.html, /X:\/Stale/);
  f.root.click('use-folder'); assert.match(f.root.html, /data-d-field="loras"[^>]*value="X:\/Current"/); assert.match(f.root.html, /data-d-field="default"[^>]*value=""/);
});

test('late settings reads and saves cannot overwrite a new mount or another Settings page', async t => {
  const reads = [], pendingSave = deferred();
  const f = await setup(t, { settingsGet: () => { const request = deferred(); reads.push(request); return request.promise; }, settingsSave: () => pendingSave.promise });
  await until(() => reads.length === 1);
  const second = new Surface(); second.innerHTML = f.ui.render('settings', 'downloads'); f.ui.mount(second, 'settings', 'downloads'); await until(() => reads.length === 2);
  reads[1].resolve(Response.json({ downloadRouting: { defaultPath: 'D:/Current', kinds: {}, categories: {} }, downloadFallbackPath: 'C:/Default' })); await until(() => second.html.includes('value="D:/Current"'));
  reads[0].resolve(Response.json({ downloadRouting: { defaultPath: 'D:/Stale', kinds: {}, categories: {} } })); await tick(); assert.doesNotMatch(second.html, /D:\/Stale/);
  second.input('default', 'D:/Saving'); const save = second.click('save');
  const civitai = new Surface(); civitai.innerHTML = f.ui.render('settings', 'civitai'); f.ui.mount(civitai, 'settings', 'civitai');
  pendingSave.resolve(Response.json({ error: { message: 'Old download save failure' } }, { status: 503 })); await save;
  assert.match(civitai.html, /Personal API key/); assert.doesNotMatch(civitai.html, /Old download save failure|D:\/Saving/); assert.equal(f.toasts.length, 0);
});

test('Korean controls translate paths, disclosures, browser navigation and saved status', async t => {
  const f = await setup(t, { language: 'ko' });
  for (const text of ['기본 저장 폴더', '분류별 폴더', '사용자 지정 폴더 0개', '계열별 폴더', '찾아보기', '초기화', '설정 저장', '다운로드 전에 저장 위치 안내 표시', '다운로드 폴더를 변경할 수 있는 링크']) assert.ok(f.root.html.includes(text), text);
  f.root.input('default', 'X:/'); await f.root.click('browse', 'default');
  for (const text of ['폴더 선택', '이 폴더 사용', '드라이브 및 홈', '등록된 모델 폴더']) assert.ok(f.root.html.includes(text), text);
  f.root.click('use-folder'); await f.root.click('save'); assert.match(f.root.html, /다운로드 설정을 저장했습니다/);
});

test('registered-folder read failures do not prevent arbitrary custom paths', async t => {
  const f = await setup(t, { sourcesError: true });
  f.root.input('default', 'D:/Independent'); await f.root.click('save'); assert.match(f.root.html, /Download settings saved/);
});

test('General settings and existing Civitai API-key and preview handlers remain intact', async t => {
  const f = await setup(t);
  assert.match(f.ui.render('settings', 'general'), /id="language-select"/); assert.match(f.ui.render('settings', 'general'), /id="reduce-motion"/);
  const civitai = new Surface(); civitai.innerHTML = f.ui.render('settings', 'civitai');
  f.ui.mount(civitai, 'settings', 'civitai'); await until(() => civitai.html.includes('API key saved'));
  assert.match(civitai.html, /Enter a replacement key/); assert.match(civitai.html, /data-u-action="remove-key"/);
  const key = civitai.querySelector('#u-api-key'); key.value = 'mock-personal-key';
  await civitai.click('save-key', '', 'u');
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { apiKey: 'mock-personal-key' });
  assert.doesNotMatch(civitai.html, /mock-personal-key/);
  await civitai.onchange({ target: { id: 'u-media', checked: true } });
  assert.deepEqual(f.calls.filter(call => call.method === 'POST')[1].body, { mediaEnabled: true });
  const routing = structuredClone(f.settings().downloadRouting);
  assert.deepEqual(routing, { defaultPath: '', kinds: {}, categories: {} });
});

test('a Civitai key save finishing after navigation cannot replace the Downloads controller or draft', async t => {
  const pending = deferred();
  const f = await setup(t, { settingsSave: () => pending.promise });
  const civitai = new Surface(); civitai.innerHTML = f.ui.render('settings', 'civitai'); f.ui.mount(civitai, 'settings', 'civitai');
  await until(() => civitai.html.includes('API key saved'));
  civitai.querySelector('#u-api-key').value = 'mock-key'; const saving = civitai.click('save-key', '', 'u');
  const downloads = new Surface(); downloads.innerHTML = f.ui.render('settings', 'downloads'); f.ui.mount(downloads, 'settings', 'downloads');
  await until(() => !downloads.html.includes('Loading download settings'));
  downloads.input('loras:KR2', 'D:/Draft remains');
  pending.resolve(Response.json({ configured: true })); await saving;
  assert.match(f.ui.render('settings', 'downloads'), /value="D:\/Draft remains"/);
  downloads.click('reset', 'loras:KR2');
  assert.match(downloads.html, /data-d-field="loras:KR2"[^>]*value=""/);
  assert.doesNotMatch(downloads.html, /D:\/Draft remains/);
});

test('save-location notice defaults on, stays draft-only until saved, and persists after reopening', async t => {
  const f = await setup(t);
  assert.match(f.root.html, /Show save-location notice before downloading/);
  assert.match(f.root.html, /Shows the destination and a link to change download folders/);
  assert.equal(f.root.querySelector('[data-d-notice]').checked, true);
  f.root.notice(false);
  assert.match(f.html(), /Unsaved changes/); assert.equal(f.root.querySelector('[data-d-action="save"]').disabled, false);
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  f.root.notice(true); await f.root.click('save');
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 0, 'Returning to the loaded preference leaves no change to save');
  f.root.notice(false); await f.root.click('save');
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { showDownloadLocationNotice: false });
  assert.equal(f.settings().configured, true); assert.equal(f.settings().mediaEnabled, false); assert.equal(f.settings().downloadSourceId, 'existing');
  assert.equal(f.root.querySelector('[data-d-notice]').checked, false);
  f.ui.unmount(); f.ui.mount(f.root, 'settings', 'downloads');
  await until(() => !f.root.html.includes('Loading download settings'));
  assert.equal(f.root.querySelector('[data-d-notice]').checked, false);
  assert.equal(f.root.querySelector('[data-d-action="save"]').disabled, true);
});

test('a saved false notice preference can be re-enabled without submitting any folder settings', async t => {
  const f = await setup(t, { notice: false, routing: { defaultPath: 'D:/Existing', kinds: { loras: 'E:/Models' }, categories: {} } });
  const routing = structuredClone(f.settings().downloadRouting);
  assert.equal(f.root.querySelector('[data-d-notice]').checked, false);
  f.root.notice(true); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  await f.root.click('save');
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { showDownloadLocationNotice: true });
  assert.deepEqual(f.settings().downloadRouting, routing); assert.equal(f.settings().downloadDefaultPath, 'D:/Existing');
  f.ui.unmount(); f.ui.mount(f.root, 'settings', 'downloads'); await until(() => !f.root.html.includes('Loading download settings'));
  assert.equal(f.root.querySelector('[data-d-notice]').checked, true);
});

test('saving only paths leaves a notice preference changed elsewhere untouched', async t => {
  const f = await setup(t, { notice: true });
  f.settings().showDownloadLocationNotice = false;
  f.root.input('loras:KR2', 'D:/New Krea'); await f.root.click('save');
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { downloadRouting: { defaultPath: '', kinds: {}, categories: { 'loras:KR2': 'D:/New Krea' } } });
  assert.equal(f.settings().showDownloadLocationNotice, false);
  assert.equal(f.root.querySelector('[data-d-notice]').checked, false, 'The fresh server preference becomes the new baseline');
});

test('saving only the notice preference keeps folder changes made elsewhere', async t => {
  const f = await setup(t, { notice: true });
  const changedRouting = { defaultPath: 'D:/Changed elsewhere', kinds: { other: 'E:/Other' }, categories: {} };
  f.settings().downloadRouting = changedRouting;
  f.root.notice(false); await f.root.click('save');
  assert.deepEqual(f.calls.find(call => call.method === 'POST').body, { showDownloadLocationNotice: false });
  assert.deepEqual(f.settings().downloadRouting, changedRouting);
  assert.match(f.root.html, /value="D:\/Changed elsewhere"/); assert.match(f.root.html, /value="E:\/Other"/);
});

test('one save submits both edited paths and notice preference, preserving both after a failure', async t => {
  let fail = true;
  const f = await setup(t, { notice: true, settingsSave: (call, settings) => fail ? Response.json({ error: { message: 'Settings temporarily unavailable' } }, { status: 503 }) : Response.json({ ...settings, ...call.body }) });
  f.root.input('default', 'D:/New default'); f.root.notice(false); await f.root.click('save');
  assert.match(f.root.html, /Settings temporarily unavailable/); assert.match(f.root.html, /value="D:\/New default"/);
  assert.equal(f.root.querySelector('[data-d-notice]').checked, false); assert.match(f.root.html, /Unsaved changes/);
  fail = false; await f.root.click('save');
  const expected = { downloadRouting: { defaultPath: 'D:/New default', kinds: {}, categories: {} }, showDownloadLocationNotice: false };
  const writes = f.calls.filter(call => call.method === 'POST'); assert.equal(writes.length, 2);
  assert.deepEqual(writes[0].body, expected); assert.deepEqual(writes[1].body, expected);
  assert.match(f.root.html, /Download settings saved/); assert.equal(f.root.querySelector('[data-d-action="save"]').disabled, true);
});
