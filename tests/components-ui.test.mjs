import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComponents } from '../src/components.js';
import { setLocale } from '../src/i18n.js';

const flush = async () => { for (let i = 0; i < 8; i++) await tick(); };
const sha = 'a'.repeat(64);
const source = { id: 'source-one', name: 'Comfy models', path: 'D:/Comfy/models', status: 'ready' };
const otherSource = { id: 'source-two', name: 'Comfy models', path: 'E:/Comfy/models', status: 'ready' };
const model = (id = 'vae', patch = {}) => ({ id, sourceId: source.id, file: id + '.safetensors', name: id, path: `D:/Comfy/models/vae/${id}.safetensors`, componentKind: 'vae', sizeBytes: 1024 ** 3, availability: 'available', hash: null, hashStatus: 'idle', ...patch });
const listing = (patch = {}) => ({ items: [model()], sources: [source], total: 1, facets: { kinds: [{ id: 'vae', count: 1 }] }, job: null, settings: { visibility: 'auto', visible: true, activated: true }, ...patch });
const discovery = (patch = {}) => ({ environment: { id: 'one', name: 'Comfy' }, folders: [
  { id: 'default', path: 'D:/Comfy/models/vae', label: 'ComfyUI · vae', kind: 'vae', exists: true, sourceId: source.id, registered: true },
  { id: 'extra', path: 'E:/Encoders', label: 'Extra · extra_model_paths.yaml', kind: 'text-encoder', exists: true },
  { id: 'missing', path: 'D:/Comfy/models/clip_vision', label: 'ComfyUI · clip_vision', kind: 'clip-vision', exists: false },
], warnings: [], ...patch });
const pickerTrigger = (host, selector) => host.querySelector(selector)?.nextElementSibling?.querySelector('.choice-picker-trigger');
const discoveredScroller = host => host.querySelector('[data-c-scroll^="discovered:"]');

function fixture(t, { data = listing(), discoveryData = discovery(), handler, language = 'en' } = {}) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173/#assets/components', pretendToBeVisual: true });
  const names = ['window', 'document', 'AbortController', 'CustomEvent', 'localStorage', 'fetch', 'setTimeout', 'clearTimeout'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of ['window', 'document', 'AbortController', 'CustomEvent', 'localStorage']) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: dom.window[name] });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', ''); };
  dom.window.HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); };
  const timers = new Map(); let nextTimer = 0;
  globalThis.setTimeout = (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = id => timers.delete(id);
  const calls = [], opened = [], toasts = [], visibility = [];
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url, 'http://localhost');
    const call = { path: parsed.pathname, query: parsed.searchParams, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal, options };
    calls.push(call); const result = await handler?.(call, data); if (result !== undefined) return result;
    if (call.path === '/api/components') return Response.json(data);
    if (call.path === '/api/comfy/environments') return Response.json({ items: [{ id: 'one', name: 'Comfy' }, { id: 'two', name: 'Second environment' }] });
    if (call.path === '/api/components/discovery') return Response.json(discoveryData);
    if (call.path === '/api/components/sources') {
      assert.equal(options.headers['X-AWIW-Request'], '1');
      data.job = { id: 'job-one', status: 'running', phase: 'scan', sourceIds: [source.id], completed: 0, total: 1, failed: 0 };
      return Response.json({ sources: [source], reused: [source.id], job: data.job });
    }
    if (call.path === '/api/components/hashes') {
      assert.equal(options.headers['X-AWIW-Request'], '1');
      data.job = { ...data.job, status: call.body.action === 'pause' ? 'paused' : 'running' };
      return Response.json({ job: data.job });
    }
    assert.fail('Unexpected request: ' + call.method + ' ' + url);
  };
  setLocale(language);
  const host = dom.window.document.querySelector('main');
  const ui = createComponents({ openModel: id => opened.push(id), toast: message => toasts.push(message), onVisibilityChanged: value => visibility.push(value) });
  host.innerHTML = ui.render(); ui.mount(host);
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; });
  return { host, ui, dom, data, calls, timers, opened, toasts, visibility,
    click(action, value) { const control = [...host.querySelectorAll(`[data-c-action="${action}"]`)].find(button => !button.hidden && (value === undefined || button.dataset.value === value)); assert.ok(control, action); control.click(); },
    change(selector, value) { const target = host.querySelector(selector); assert.ok(target, selector); if (target.type === 'checkbox') target.checked = value; else target.value = value; target.dispatchEvent(new dom.window.Event('change', { bubbles: true })); },
    async timer(ms) { const entry = [...timers].find(([, timer]) => timer.ms === ms); assert.ok(entry, `Expected timer ${ms}`); timers.delete(entry[0]); entry[1].fn(); await flush(); },
  };
}

test('opening Components loads only the library and puts details and file actions on the selected component', async t => {
  const f = fixture(t, { data: listing({ items: [model('vae', { hash: sha, hashStatus: 'ready' }), model('t5', { componentKind: 'text-encoder' })], total: 2 }) });
  await flush(); assert.deepEqual(f.calls.map(call => call.path), ['/api/components']);
  assert.equal(f.host.querySelectorAll('tbody tr').length, 2); assert.equal(f.host.querySelector('img:not(.icon),[onerror]'), null);
  assert.equal(f.host.querySelectorAll('thead th').length, 4);
  assert.match(f.host.querySelector('.components-inspector').textContent, /Fingerprint ready/);
  assert.equal(f.host.querySelectorAll('a[href="#comfy/model-hub"]').length, 1, 'Identity comparison is shown once for the selected file');
  assert.doesNotMatch(f.host.querySelector('tbody').textContent, /Compare in Model Hub|Indexed/);
  assert.equal(f.host.querySelectorAll('[data-hash-state="fingerprint"]').length, 1);
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashPending"]').length, 1);
  assert.deepEqual(f.visibility.at(-1), { visibility: 'auto', visible: true, activated: true });
  assert.equal(f.host.querySelector('[data-c-action="select"][data-value="vae"]').getAttribute('aria-pressed'), 'true');
  f.click('files', 'vae'); assert.ok(f.dom.window.document.querySelector('dialog.model-file-actions'));
  assert.match(f.dom.window.document.querySelector('dialog.model-file-actions').textContent, /D:\/Comfy\/models\/vae\/vae.safetensors/);
  f.dom.window.document.querySelector('dialog.model-file-actions [data-action="close"]').click();
  f.click('select', 't5'); assert.deepEqual(f.opened, [], 'Selecting a row stays in the component browser');
  assert.match(f.host.querySelector('.components-inspector').textContent, /t5.safetensors/);
  f.click('open', 't5'); assert.deepEqual(f.opened, ['t5']);
  f.ui.unmount(); assert.equal(f.dom.window.document.querySelector('dialog'), null);
});

for (const [language, label] of [['en', 'Model Patch'], ['ko', '모델 패치']]) {
  test(`native model patches use one ${language} type label across navigation, list, details and folder discovery`, async t => {
    const file = 'Qwen-Image-2.1-Fun-Controlnet-Union.safetensors';
    const patchFolder = { path: 'D:/Comfy/models/model_patches', label: 'ComfyUI · model_patches', kind: 'model-patch', exists: true, registered: true, sourceId: source.id };
    const f = fixture(t, {
      language,
      data: listing({ items: [model('union', { file, path: patchFolder.path + '/' + file, componentKind: 'model-patch' })], facets: { kinds: [{ id: 'model-patch', count: 1 }] } }),
      discoveryData: discovery({ folders: [patchFolder] }),
    });
    await flush();
    const navigation = f.host.querySelector('[data-c-action="kind"][data-value="model-patch"]');
    assert.ok(navigation);
    assert.equal(navigation.querySelector('span').textContent, label);
    assert.equal(navigation.querySelector('.components-kind-count').textContent, '1');
    assert.equal(f.host.querySelector('.components-type').textContent, label);
    assert.equal(f.host.querySelector('.components-inspector-facts dd').textContent, label);
    f.click('kind', 'model-patch'); await flush();
    assert.equal(f.calls.at(-1).query.get('kind'), 'model-patch');
    assert.equal(f.host.querySelector('[data-c-action="kind"][data-value="model-patch"]').getAttribute('aria-pressed'), 'true');
    f.click('manage'); await flush();
    assert.equal(f.host.querySelector('.components-folder-kind').textContent, label);
    assert.equal(f.host.querySelector('[data-c-folder]').dataset.cFolder, 'd:/comfy/models/model_patches');
    assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0, 'Viewing the new kind does not start file preparation');
  });
}

test('manual component folders can explicitly register the dedicated model patch role', async t => {
  const f = fixture(t, {
    discoveryData: discovery({ folders: [] }),
    handler: call => call.path === '/api/directories/pick' ? Response.json({ supported: true, path: 'F:/Native patches' }) : undefined,
  });
  await flush(); f.click('manage'); await flush(); f.click('browse'); await flush();
  const choice = f.host.querySelector('[data-c-manual-kind] option[value="model-patch"]');
  assert.ok(choice); assert.equal(choice.textContent, 'Model Patch');
  f.change('[data-c-manual-kind]', 'model-patch');
  f.click('register'); await flush();
  assert.deepEqual(f.calls.find(call => call.path === '/api/components/sources').body.folders, [{ path: 'F:/Native patches', kind: 'model-patch' }]);
});

test('discovery reads actual folders without starting scans; existing registered folders remain selectable', async t => {
  const f = fixture(t); await flush(); f.click('manage'); await flush();
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
  assert.equal(f.host.querySelectorAll('[data-c-folder]').length, 3);
  assert.match(f.host.textContent, /Extra · extra_model_paths.yaml/); assert.match(f.host.textContent, /Already registered/);
  const inputs = [...f.host.querySelectorAll('[data-c-folder]')]; assert.equal(inputs[0].disabled, false); assert.equal(inputs[2].disabled, true);
  inputs[0].focus(); inputs[0].click();
  assert.equal(f.dom.window.document.activeElement.dataset.cFolder, 'd:/comfy/models/vae');
  assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, false);
  f.click('register'); await flush();
  assert.deepEqual(f.calls.find(call => call.path === '/api/components/sources').body, { folders: [{ path: 'D:/Comfy/models/vae', kind: 'vae' }], environmentId: 'one' });
  assert.match(f.host.textContent, /Scanning files/); assert.match(f.toasts[0], /Folders registered/);
});

test('Select all and Clear selection only change selectable existing folders and never start preparation', async t => {
  const found = discovery();
  found.folders.push({ path: 'G:/Excluded', kind: 'adapter', exists: true, selectable: false });
  found.folders.push({ path: 'G:/Disabled', kind: 'adapter', exists: true, disabled: true });
  const f = fixture(t, { discoveryData: found });
  await flush(); f.click('manage'); await flush();
  assert.equal(f.host.querySelector('[data-c-action="clear-folders"]').disabled, true);
  f.click('select-all-folders');
  assert.deepEqual([...f.host.querySelectorAll('[data-c-folder]:checked')].map(input => input.dataset.cFolder), ['d:/comfy/models/vae', 'e:/encoders']);
  assert.equal(f.host.querySelectorAll('[data-c-folder]:disabled').length, 3);
  assert.match(f.host.querySelector('[data-c-selected-count]').textContent, /2 folders selected/);
  assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, false);
  f.click('clear-folders');
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 0);
  assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, true);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
  setLocale('ko');
  assert.equal(f.host.querySelector('[data-c-action="select-all-folders"]').textContent, '전체 선택');
  assert.equal(f.host.querySelector('[data-c-action="clear-folders"]').textContent, '선택 해제');
});

test('folder checks retain list nodes, scroll, focus and selection while job polls preserve the same position', async t => {
  const folders = Array.from({ length: 24 }, (_, index) => ({ path: `D:/Comfy/component-${index}`, kind: 'vae', exists: true }));
  const f = fixture(t, { discoveryData: discovery({ folders }), data: listing({ job: { id: 'job', status: 'running', phase: 'hash', completed: 1, total: 3, current: 'D:/large-file.safetensors', bytesCompleted: 256, bytesTotal: 2048, failed: 0 } }) });
  await flush(); f.click('manage'); await flush();
  const scroller = discoveredScroller(f.host), checkbox = f.host.querySelectorAll('[data-c-folder]')[14];
  scroller.scrollTop = 460; scroller.scrollLeft = 17; f.host.scrollTop = 125;
  checkbox.focus(); checkbox.click();
  assert.equal(discoveredScroller(f.host), scroller, 'Checking a folder must not recreate its list');
  assert.equal(scroller.scrollTop, 460); assert.equal(scroller.scrollLeft, 17);
  assert.equal(f.dom.window.document.activeElement, checkbox); assert.equal(checkbox.checked, true);
  assert.match(f.host.querySelector('[data-c-selected-count]').textContent, /1 folders selected/);
  f.data.job.bytesCompleted = 1024; await f.timer(1800);
  const refreshed = discoveredScroller(f.host);
  assert.equal(refreshed.scrollTop, 460); assert.equal(refreshed.scrollLeft, 17); assert.equal(f.host.scrollTop, 125);
  assert.equal(f.dom.window.document.activeElement.dataset.cFolder, checkbox.dataset.cFolder);
  assert.equal(f.dom.window.document.activeElement.checked, true); assert.match(f.host.textContent, /Current file: 1 KB \/ 2 KB/);
  const selectAll = f.host.querySelector('[data-c-action="select-all-folders"]'); selectAll.focus(); selectAll.click();
  assert.equal(discoveredScroller(f.host), refreshed); assert.equal(refreshed.scrollTop, 460);
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 24);
  assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, true, 'An active job still prevents another scan');
  await f.timer(1800);
  assert.equal(discoveredScroller(f.host).scrollTop, 460);
  assert.equal(f.dom.window.document.activeElement.dataset.cAction, 'select-all-folders');
  f.click('clear-folders'); assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 0);
  assert.equal(discoveredScroller(f.host).scrollTop, 460);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('bulk folder selection includes manually chosen folders and job refresh preserves their type control', async t => {
  const f = fixture(t, { handler: call => call.path === '/api/directories/pick' ? Response.json({ supported: true, path: 'F:/Manual' }) : undefined });
  await flush(); f.click('manage'); await flush(); f.click('browse'); await flush();
  f.click('clear-folders'); f.click('select-all-folders');
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 3);
  f.change('[data-c-manual-kind]', 'adapter');
  const manualKind = pickerTrigger(f.host, '[data-c-manual-kind]'); manualKind.focus();
  const discovered = f.host.querySelector('[data-c-scroll^="discovered:"]'); discovered.scrollTop = 72;
  await f.ui.reload({ quiet: true });
  assert.equal(f.dom.window.document.activeElement, pickerTrigger(f.host, '[data-c-manual-kind]'));
  assert.equal(f.host.querySelector('[data-c-manual-kind]').dataset.cManualKind, 'f:/manual');
  assert.equal(f.host.querySelector('[data-c-manual-kind]').value, 'adapter');
  assert.equal(f.host.querySelector('[data-c-scroll^="discovered:"]').scrollTop, 72);
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 3);
  assert.equal(f.calls.some(call => ['/api/components/sources', '/api/components/hashes'].includes(call.path)), false);
});

test('Browse uses the native folder picker and waits for explicit register; cancel does not register', async t => {
  let choose = 'F:/My components';
  const f = fixture(t, { handler: call => call.path === '/api/directories/pick' ? Response.json(choose ? { supported: true, path: choose } : { supported: true, cancelled: true }) : undefined });
  await flush(); f.click('manage'); await flush(); f.click('browse'); await flush();
  assert.ok(f.calls.some(call => call.path === '/api/directories/pick'));
  assert.equal(f.calls.some(call => call.path === '/api/components/sources'), false);
  assert.match(f.host.textContent, /F:\/My components/);
  f.change('[data-c-manual-kind]', 'adapter');
  f.click('register'); await flush();
  assert.deepEqual(f.calls.find(call => call.path === '/api/components/sources').body.folders, [{ path: 'F:/My components', kind: 'adapter' }]);
  choose = ''; f.click('browse'); await flush();
  assert.equal(f.calls.filter(call => call.path === '/api/components/sources').length, 1);
  assert.equal(f.dom.window.document.querySelector('.awiw-folder-picker'), null);
});

test('hash progress polls while running and pause/resume preserve the explicit queue', async t => {
  const f = fixture(t, { data: listing({ job: { id: 'job', status: 'running', phase: 'hash', completed: 1, total: 3, current: 'D:/large-file.safetensors', bytesCompleted: 1024, bytesTotal: 2048, failed: 0 } }) });
  await flush(); assert.match(f.host.textContent, /1 \/ 3 files/); assert.match(f.host.textContent, /Current file: 1 KB \/ 2 KB/);
  assert.equal(f.host.querySelector('progress').value, 1);
  f.click('pause'); await flush(); assert.match(f.host.textContent, /Preparation paused/); assert.match(f.host.textContent, /Current file: 1 KB \/ 2 KB/);
  assert.equal([...f.timers.values()].some(timer => timer.ms === 1800), false);
  f.click('resume'); await flush(); await f.timer(1800);
  assert.deepEqual(f.calls.filter(call => call.path === '/api/components/hashes').map(call => call.body.action), ['pause', 'resume']);
  assert.ok([...f.timers.values()].some(timer => timer.ms === 1800));
  f.ui.unmount(); assert.equal([...f.timers.values()].filter(timer => [250, 1800].includes(timer.ms)).length, 0);
});

test('successful preparation removes stale progress while failures remain visible', async t => {
  const f = fixture(t, { data: listing({ job: { id: 'job', status: 'complete', phase: 'complete', completed: 2, total: 2, current: '', bytesCompleted: 134, bytesTotal: 134, failed: 0 } }) });
  await flush();
  assert.equal(f.host.querySelector('.components-progress'), null);
  assert.equal(f.host.querySelector('.components-library-status'), null, 'A successful past job must not add another row above the files');
  assert.doesNotMatch(f.host.textContent, /Preparation complete|Current file:|134 B/);
  f.data.job.current = 'D:/previous-file.safetensors'; await f.ui.reload();
  assert.equal(f.host.querySelector('.components-progress'), null);
  f.data.job.failed = 1; await f.ui.reload();
  assert.match(f.host.querySelector('.components-progress').textContent, /1 failed/);
  assert.doesNotMatch(f.host.querySelector('.components-progress').textContent, /Current file:|134 B/);
  f.data.job = { ...f.data.job, status: 'error', error: 'The component folder is unavailable.' };
  await f.ui.reload();
  assert.match(f.host.querySelector('.components-progress').textContent, /Preparation needs attention|folder is unavailable/);
});

test('idle library refresh follows watcher scans and replacement automatic hash jobs without showing an old completion', async t => {
  const oldJob = { id: 'previous-job', status: 'complete', phase: 'complete', completed: 80, total: 80, failed: 0 };
  const f = fixture(t, { data: listing({ job: oldJob, items: [model('ready', { hash: sha, hashStatus: 'ready' })] }) });
  await flush();
  assert.equal(f.host.querySelector('.components-progress'), null);
  assert.ok([...f.timers.values()].some(timer => timer.ms === 15000));
  f.data.sources = [{ ...source, status: 'scanning', progress: { status: 'scanning', indexed: 3 } }, { ...source, id: 'older-source', progress: { status: 'complete', indexed: 80 } }];
  await f.timer(15000);
  const scanning = f.host.querySelector('.components-progress');
  assert.match(scanning.textContent, /Scanning files/);
  assert.match(scanning.textContent, /3 files indexed/);
  assert.doesNotMatch(scanning.textContent, /Preparation complete|80 \/ 80/);
  assert.equal(scanning.dataset.componentJobStatus, 'scanning');
  assert.equal(scanning.querySelector('progress').hasAttribute('value'), false);
  assert.equal(scanning.querySelector('[data-c-action="pause"]'), null, 'A watcher scan is not the old component operation');
  f.data.sources = [source];
  f.data.items = [model('moved'), model('new'), model('other'), model('last')];
  f.data.total = 4;
  f.data.job = { id: 'automatic-job', status: 'running', phase: 'hash', completed: 1, total: 4, failed: 0, current: 'D:/moved.safetensors' };
  await f.timer(1800);
  assert.match(f.host.querySelector('.components-progress').textContent, /Calculating fingerprints/);
  assert.match(f.host.querySelector('.components-progress').textContent, /1 \/ 4 files/);
  assert.equal(f.host.querySelector('progress').max, 4);
  f.data.job.total = 5;
  await f.timer(1800);
  assert.match(f.host.querySelector('.components-progress').textContent, /1 \/ 5 files/);
  f.data.job = { ...f.data.job, status: 'complete', phase: 'complete', completed: 5, current: '' };
  f.data.items = f.data.items.map(item => ({ ...item, hash: sha, hashStatus: 'ready' }));
  await f.timer(1800);
  assert.equal(f.host.querySelector('.components-progress'), null);
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashPending"]').length, 0);
  assert.ok([...f.timers.values()].some(timer => timer.ms === 15000));
  assert.equal(f.calls.some(call => call.method !== 'GET'), false, 'Refresh never starts or resumes hashing itself');
  f.ui.unmount();
  assert.equal([...f.timers.values()].filter(timer => [250, 1800, 15000].includes(timer.ms)).length, 0);
});

test('refresh suspends while hidden and focus discovers new jobs without resuming paused work', async t => {
  const f = fixture(t, { data: listing({ job: { id: 'job', status: 'paused', phase: 'hash', completed: 1, total: 3 } }) });
  await flush();
  assert.ok([...f.timers.values()].some(timer => timer.ms === 15000));
  await f.timer(15000);
  assert.match(f.host.querySelector('.components-progress').textContent, /Preparation paused/);
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
  Object.defineProperty(f.dom.window.document, 'hidden', { configurable: true, value: true });
  f.dom.window.document.dispatchEvent(new f.dom.window.Event('visibilitychange'));
  assert.equal([...f.timers.values()].filter(timer => [250, 1800, 15000].includes(timer.ms)).length, 0);
  const requests = f.calls.length;
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await flush();
  assert.equal(f.calls.length, requests);
  Object.defineProperty(f.dom.window.document, 'hidden', { configurable: true, value: false });
  f.data.job = { id: 'resumed-elsewhere', status: 'running', phase: 'hash', completed: 2, total: 3 };
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await flush();
  assert.match(f.host.querySelector('.components-progress').textContent, /2 \/ 3 files/);
  assert.ok([...f.timers.values()].some(timer => timer.ms === 1800));
  f.ui.unmount();
  const unmountedRequests = f.calls.length;
  f.dom.window.dispatchEvent(new f.dom.window.Event('focus'));
  await flush();
  assert.equal(f.calls.length, unmountedRequests);
  assert.equal([...f.timers.values()].filter(timer => [250, 1800, 15000].includes(timer.ms)).length, 0);
});

test('missing file records stay visible without claiming they are queued for hashing', async t => {
  const f = fixture(t, { data: listing({ items: [model('moved-away', { availability: 'missing' }), model('cached-missing', { availability: 'missing', hash: sha, hashStatus: 'ready' }), model('offline', { availability: 'unavailable' })], total: 3 }) });
  await flush();
  assert.equal(f.host.querySelectorAll('tbody tr').length, 3);
  assert.match(f.host.querySelector('.components-inspector').textContent, /Cannot hash a missing file/);
  assert.equal(f.host.querySelector('[data-c-row="moved-away"]').dataset.cAvailability, 'missing');
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashPending"]').length, 0);
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashMissingFile"]').length, 2, 'A cached hash does not imply that its file is present');
  assert.equal(f.host.querySelector('[data-c-action="start-hashes"]'), null);
  f.click('select', 'cached-missing');
  assert.equal(f.host.querySelector('.components-hash-value').textContent, sha, 'A saved fingerprint remains useful after a file moves');
  assert.equal(f.host.querySelector('[data-c-action="files"]').disabled, true);
  assert.equal(f.host.querySelector('[data-c-file-availability]').dataset.cFileAvailability, 'missing');
  assert.match(f.host.querySelector('.components-fingerprint-state').textContent, /Last recorded fingerprint/);
  f.click('select', 'offline');
  assert.match(f.host.querySelector('.components-inspector').textContent, /File access needed to calculate hash/);
  assert.equal(f.host.querySelector('[data-c-action="files"]').disabled, true);
  f.click('select', 'moved-away');
  setLocale('ko');
  assert.match(f.host.querySelector('.components-inspector').textContent, /파일이 없어 해시 계산 불가/);
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('type, source, status and sort filters reset pagination and Korean search waits for IME composition', async t => {
  const f = fixture(t, { data: listing({ items: Array.from({ length: 60 }, (_, index) => model('file-' + index)), sources: [source, otherSource], total: 121 }) });
  const scrollFileList = () => { const list = f.host.querySelector('[data-c-scroll="component-files"]'); list.scrollTop = 100; list.scrollLeft = 14; f.host.scrollTop = 80; };
  const assertOnlyFileListReset = () => { const list = f.host.querySelector('[data-c-scroll="component-files"]'); assert.equal(list.scrollTop, 0); assert.equal(list.scrollLeft, 0); assert.equal(f.host.scrollTop, 80); };
  await flush(); scrollFileList(); f.click('next'); await flush(); assertOnlyFileListReset(); assert.equal(f.calls.at(-1).query.get('offset'), '60'); assert.equal(f.calls.at(-1).query.get('limit'), '60');
  scrollFileList();
  f.click('kind', 'text-encoder'); await flush(); assert.equal(f.calls.at(-1).query.get('kind'), 'text-encoder'); assert.equal(f.calls.at(-1).query.get('offset'), '0');
  assertOnlyFileListReset();
  assert.equal(f.host.querySelector('[data-c-action="kind"][data-value="text-encoder"]').getAttribute('aria-pressed'), 'true');
  scrollFileList();
  f.change('[data-c-field="sourceId"]', source.id); await flush(); assert.equal(f.calls.at(-1).query.get('sourceId'), source.id);
  assertOnlyFileListReset();
  f.click('next'); await flush();
  scrollFileList();
  f.change('[data-c-field="status"]', 'missing'); await flush(); assert.equal(f.calls.at(-1).query.get('status'), 'missing'); assert.equal(f.calls.at(-1).query.get('offset'), '0');
  assertOnlyFileListReset();
  f.click('next'); await flush();
  scrollFileList();
  f.change('[data-c-field="sort"]', 'recent'); await flush(); assert.equal(f.calls.at(-1).query.get('sort'), 'recent'); assert.equal(f.calls.at(-1).query.get('offset'), '0');
  assertOnlyFileListReset();
  scrollFileList();
  const input = f.host.querySelector('[data-c-field="query"]'); input.focus();
  input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart', { bubbles: true })); input.value = '인코더';
  input.dispatchEvent(new f.dom.window.InputEvent('input', { bubbles: true, isComposing: true }));
  assert.equal([...f.timers.values()].some(timer => timer.ms === 250), false);
  input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend', { bubbles: true })); await f.timer(250);
  assertOnlyFileListReset();
  assert.equal(f.calls.at(-1).query.get('q'), '인코더'); assert.equal(f.dom.window.document.activeElement.value, '인코더');
  assert.ok(f.calls.filter(call => call.path === '/api/components').every(call => call.query.get('limit') === '60'));
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
  f.data.items = []; f.data.total = 0; await f.ui.reload({ quiet: true });
  f.click('reset'); await flush();
  assert.deepEqual(['q', 'kind', 'sourceId', 'status', 'sort', 'offset'].map(key => f.calls.at(-1).query.get(key)), ['', 'all', 'all', 'all', 'name', '0']);
});

test('empty, filtered-empty, error and retry flows remain usable and local data is escaped', async t => {
  let fail = false;
  const f = fixture(t, { data: listing({ items: [], sources: [], total: 0 }), handler: call => call.path === '/api/components' && fail ? Response.json({ error: { message: 'Cannot read <unsafe>' } }, { status: 500 }) : undefined });
  await flush(); assert.match(f.host.textContent, /Bring your supporting models together/);
  f.click('kind', 'adapter'); await flush(); assert.match(f.host.textContent, /No matching components/);
  fail = true; f.click('refresh'); await flush(); assert.match(f.host.textContent, /Cannot read <unsafe>/); assert.equal(f.host.querySelector('unsafe'), null);
  fail = false; f.data.items = [model('<img src=x onerror=bad()>', { path: 'E:/<script>bad</script>', hash: sha, hashStatus: 'error' })]; f.data.total = 1;
  f.click('refresh'); await flush(); assert.equal(f.host.querySelector('img:not(.icon),[onerror]'), null); assert.equal(f.host.querySelector('script'), null);
  assert.match(f.host.textContent, /Hash needs attention/); assert.equal(f.host.querySelector('[data-hash-state="fingerprint"]'), null);
  setLocale('ko'); assert.match(f.host.textContent, /모델 허브에서 일치 여부 확인/); assert.match(f.host.textContent, /텍스트 인코더/);
});

test('registration errors keep selection and do not claim success', async t => {
  const f = fixture(t, { handler: call => call.path === '/api/components/sources' ? Response.json({ error: { message: 'The folder could not be found or read.' } }, { status: 400 }) : undefined });
  await flush(); f.click('manage'); await flush(); f.host.querySelector('[data-c-folder]').click(); f.click('register'); await flush();
  assert.match(f.host.querySelector('[role="alert"]').textContent, /folder could not be found/);
  assert.equal(f.host.querySelector('[data-c-folder]').checked, true); assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, false); assert.deepEqual(f.toasts, []);
});

test('component selection is local, preserves keyboard focus and survives refresh until the file leaves the page', async t => {
  const f = fixture(t, { data: listing({ items: [model('vae'), model('encoder', { componentKind: 'text-encoder', path: 'E:/Encoders/encoder.safetensors' })], total: 2 }) });
  await flush();
  const originalRequests = f.calls.length;
  const selectedButton = f.host.querySelector('[data-c-action="select"][data-value="encoder"]');
  assert.equal(selectedButton.tagName, 'BUTTON');
  assert.equal(selectedButton.type, 'button');
  assert.match(selectedButton.getAttribute('aria-label'), /encoder.safetensors/);
  const originalList = f.host.querySelector('[data-c-scroll="component-files"]');
  originalList.scrollTop = 100; originalList.scrollLeft = 14; f.host.scrollTop = 80;
  selectedButton.focus(); selectedButton.click();
  assert.equal(f.calls.length, originalRequests);
  assert.deepEqual(f.opened, []);
  assert.equal(f.dom.window.document.activeElement.dataset.value, 'encoder');
  assert.equal(f.host.querySelectorAll('[data-c-action="select"][aria-pressed="true"]').length, 1);
  assert.equal(f.host.querySelector('[data-c-action="select"][data-value="encoder"]').getAttribute('aria-pressed'), 'true');
  assert.equal(f.host.querySelector('.components-full-path').textContent, 'E:/Encoders/encoder.safetensors');
  assert.equal(f.host.querySelector('[data-c-scroll="component-files"]').scrollTop, 100);
  assert.equal(f.host.querySelector('[data-c-scroll="component-files"]').scrollLeft, 14);
  assert.equal(f.host.scrollTop, 80);
  f.data.items = [model('new-first'), model('encoder', { componentKind: 'text-encoder', path: 'E:/Encoders/encoder.safetensors', hash: sha, hashStatus: 'ready' })];
  await f.ui.reload({ quiet: true });
  assert.equal(f.host.querySelector('[data-c-action="select"][data-value="encoder"]').getAttribute('aria-pressed'), 'true');
  assert.equal(f.host.querySelector('.components-hash-value').textContent, sha);
  assert.equal(f.dom.window.document.activeElement.dataset.value, 'encoder');
  assert.equal(f.host.querySelector('[data-c-scroll="component-files"]').scrollTop, 100);
  assert.equal(f.host.querySelector('[data-c-scroll="component-files"]').scrollLeft, 14);
  assert.equal(f.host.scrollTop, 80);
  f.data.items = [model('new-first')]; f.data.total = 1;
  await f.ui.reload({ quiet: true });
  assert.equal(f.host.querySelector('[data-c-action="select"][data-value="new-first"]').getAttribute('aria-pressed'), 'true');
  assert.equal(f.host.querySelector('.components-inspector-name h3').textContent, 'new-first.safetensors');
  assert.doesNotMatch(f.host.querySelector('.components-inspector').textContent, /encoder.safetensors/);
  f.data.items = []; f.data.total = 0;
  await f.ui.reload({ quiet: true });
  assert.equal(f.host.querySelector('.components-inspector-name'), null);
  assert.equal(f.host.querySelector('[data-c-action="files"]'), null);
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('same-named folders keep their full paths and one folder needs no dropdown', async t => {
  const f = fixture(t, { data: listing({ sources: [source, otherSource] }) });
  await flush();
  const folderSelect = f.host.querySelector('[data-c-field="sourceId"]');
  assert.deepEqual([...folderSelect.options].map(option => option.textContent).slice(1), ['D:/Comfy/models', 'E:/Comfy/models']);
  assert.equal(folderSelect.hidden, true);
  const trigger = pickerTrigger(f.host, '[data-c-field="sourceId"]');
  trigger.focus(); trigger.click();
  const popup = f.dom.window.document.querySelector('[role="listbox"]');
  assert.equal(popup.parentNode, f.dom.window.document.body);
  popup.querySelector('[data-index="2"]').click(); await flush();
  assert.equal(f.calls.at(-1).query.get('sourceId'), otherSource.id);
  assert.equal(f.dom.window.document.activeElement, pickerTrigger(f.host, '[data-c-field="sourceId"]'));
  f.data.sources = [otherSource]; await f.ui.reload({ quiet: true });
  assert.equal(f.host.querySelector('[data-c-field="sourceId"]'), null);
  assert.match(f.host.querySelector('.components-source-summary').textContent, /E:\/Comfy\/models/);
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('manager Escape closes the modal and returns focus without registering any folders', async t => {
  const f = fixture(t, { handler: call => call.path === '/api/comfy/environments' ? Response.json({ items: [{ id: 'one', name: 'Comfy' }] }) : undefined }); await flush();
  const manageButton = f.host.querySelector('[data-c-action="manage"]'); manageButton.focus(); manageButton.click(); await flush();
  const dialog = f.host.querySelector('dialog.components-manager-dialog');
  assert.ok(dialog.open);
  assert.equal(dialog.getAttribute('aria-labelledby'), 'components-folders-title');
  assert.equal(f.host.querySelector('[data-c-field="environment"]').options.length, 1);
  assert.equal(pickerTrigger(f.host, '[data-c-field="environment"]').hidden, true, 'The sole environment is plain text, not a dropdown');
  f.host.querySelector('[data-c-folder]').click();
  const cancel = new f.dom.window.Event('cancel', { cancelable: true }); dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true);
  assert.equal(f.host.querySelector('dialog.components-manager-dialog'), null);
  assert.equal(f.dom.window.document.activeElement.dataset.cAction, 'manage');
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
  f.click('manage'); await flush(); f.click('close-manager');
  assert.equal(f.host.querySelector('dialog.components-manager-dialog'), null);
  assert.equal(f.dom.window.document.activeElement.dataset.cAction, 'manage');
});

test('background polling waits for an open filter picker and does not tear down a keyboard choice', async t => {
  const f = fixture(t); await flush();
  const trigger = pickerTrigger(f.host, '[data-c-field="status"]');
  trigger.focus(); trigger.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  assert.equal(trigger.getAttribute('aria-expanded'), 'true');
  const popup = f.dom.window.document.querySelector('[role="listbox"]'), requests = f.calls.length;
  await f.timer(15000);
  assert.equal(f.calls.length, requests);
  assert.equal(f.dom.window.document.querySelector('[role="listbox"]'), popup);
  assert.equal(f.dom.window.document.activeElement, trigger);
  trigger.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  assert.equal(f.dom.window.document.querySelector('[role="listbox"]'), null);
  await f.timer(15000);
  assert.equal(f.calls.length, requests + 1);
  assert.equal(f.dom.window.document.activeElement, pickerTrigger(f.host, '[data-c-field="status"]'));
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('active-job polling preserves an unfinished Korean search until composition and debounce finish', async t => {
  const f = fixture(t, { data: listing({ job: { id: 'job', status: 'running', phase: 'hash', completed: 1, total: 3 } }) });
  await flush();
  const input = f.host.querySelector('[data-c-field="query"]'), requests = f.calls.length;
  input.focus(); input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart', { bubbles: true }));
  input.value = '텍스트 인코더';
  input.dispatchEvent(new f.dom.window.InputEvent('input', { bubbles: true, isComposing: true }));
  await f.timer(1800);
  assert.equal(f.calls.length, requests);
  assert.equal(f.host.querySelector('[data-c-field="query"]'), input);
  assert.equal(f.dom.window.document.activeElement, input);
  input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend', { bubbles: true }));
  await f.timer(1800);
  assert.equal(f.calls.length, requests, 'The pending debounce also counts as editing');
  await f.timer(250);
  assert.equal(f.calls.at(-1).query.get('q'), '텍스트 인코더');
  assert.equal(f.dom.window.document.activeElement.value, '텍스트 인코더');
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('a late discovery response cannot replace the newly selected environment', async t => {
  let resolveFirst;
  const f = fixture(t, { handler: call => call.path === '/api/components/discovery' ? call.query.get('environmentId') === 'one' ? new Promise(resolve => { resolveFirst = resolve; }) : Response.json(discovery({ folders: [{ path: 'X:/Second', kind: 'vae', exists: true }] })) : undefined });
  await flush(); f.click('manage'); await flush();
  // The environment list is available even while its first discovery is pending.
  f.change('[data-c-field="environment"]', 'two'); await flush();
  resolveFirst(Response.json(discovery())); await flush();
  assert.match(f.host.querySelector('.components-manager').textContent, /X:\/Second/); assert.doesNotMatch(f.host.querySelector('.components-manager').textContent, /D:\/Comfy\/models\/vae/);
});

test('unmount aborts pending list and picker requests and ignores their late responses', async t => {
  let resolveList;
  const f = fixture(t, { handler: call => call.path === '/api/components' ? new Promise(resolve => { resolveList = resolve; }) : undefined });
  await flush(); const signal = f.calls[0].signal; f.ui.unmount(); f.host.innerHTML = 'another workspace';
  assert.equal(signal.aborted, true); resolveList(Response.json(listing())); await flush(); assert.equal(f.host.textContent, 'another workspace');
  assert.equal(f.visibility.length, 0); assert.equal([...f.timers.values()].filter(timer => [250, 1800].includes(timer.ms)).length, 0);
});

test('component navigation owns library actions and collapse retains filters, focus and list nodes', async t => {
  const f = fixture(t); await flush();
  const navigation = f.host.querySelector('[data-asset-navigation-panel]');
  const assertGap = () => {
    const panel = f.host.querySelector('[data-asset-navigation-panel]'), gap = f.host.querySelector('[data-asset-navigation-gap]');
    assert.equal(f.host.querySelectorAll('[data-asset-navigation-gap]').length, 1);
    assert.equal(panel.querySelector('[data-asset-navigation-resize]'), null, 'The sidebar card does not reserve an internal resize column');
    assert.equal(panel.nextElementSibling, gap);
    assert.ok(gap.nextElementSibling.matches('.components-browser-content'));
    const handle = gap.querySelector('[data-asset-navigation-resize]');
    assert.equal(handle.getAttribute('aria-controls'), 'components-navigation');
    return handle;
  };
  assertGap();
  const footer = navigation.querySelector('.asset-navigation-actions');
  for (const action of ['manage', 'refresh', 'start-hashes']) assert.ok(footer.querySelector(`[data-c-action="${action}"]`), action);
  assert.equal(f.host.querySelector('.components-heading,.components-footnote'), null);
  f.change('[data-c-field="status"]', 'available'); await flush();
  const search = f.host.querySelector('[data-c-field="query"]');
  search.value = 'vae'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await f.timer(250);
  const activeSearch = f.host.querySelector('[data-c-field="query"]'), files = f.host.querySelector('[data-components-list]');
  activeSearch.focus(); activeSearch.setSelectionRange(1, 2);
  const count = f.calls.length;
  f.host.querySelector('[data-asset-navigation-toggle]').click();
  assert.equal(f.host.querySelector('[data-components-list]'), files);
  assert.equal(f.host.querySelector('[data-c-field="query"]'), activeSearch);
  assert.equal(f.dom.window.document.activeElement, activeSearch);
  assert.equal(activeSearch.selectionStart, 1); assert.equal(activeSearch.selectionEnd, 2);
  assert.equal(f.calls.length, count, 'collapse does not reload the library');
  assert.equal(f.host.querySelector('[data-asset-navigation-body]').hidden, true);
  assert.equal(f.dom.window.localStorage.getItem('awiw.asset-navigation.components.collapsed'), 'true');
  assert.equal(assertGap().hidden, true);
  await f.ui.reload();
  assert.equal(assertGap().hidden, true, 'Reload keeps one external gap with a disabled handle for the collapsed sidebar');
  assert.equal(f.host.querySelector('[data-asset-navigation-layout]').dataset.assetNavigationCollapsed, 'true');
  assert.equal(f.host.querySelector('[data-c-field="query"]').value, 'vae');
  assert.equal(f.host.querySelector('[data-c-field="status"]').value, 'available');
  assert.equal(f.dom.window.document.activeElement.dataset.cField, 'query');
  assert.match(createComponents().render(), /data-asset-navigation-collapsed="true"/);
});

test('file details collapse keeps both scroll positions, search and selection through refresh', async t => {
  const f = fixture(t, { data: listing({ items: [model('vae'), model('encoder', { componentKind: 'text-encoder' })], total: 2 }) });
  await flush();
  const search = f.host.querySelector('[data-c-field="query"]');
  const files = f.host.querySelector('[data-c-scroll="component-files"]');
  const inspector = f.host.querySelector('[data-c-scroll="component-inspector"]');
  files.scrollTop = 160; inspector.scrollTop = 45;
  search.focus(); search.setSelectionRange(0, 0);
  const calls = f.calls.length;
  f.click('toggle-inspector');
  assert.equal(f.host.querySelector('[data-components-list]'), files);
  assert.equal(f.host.querySelector('[data-c-scroll="component-inspector"]'), inspector);
  assert.equal(files.scrollTop, 160); assert.equal(inspector.scrollTop, 45);
  assert.equal(f.dom.window.document.activeElement, search);
  assert.equal(f.calls.length, calls, 'Collapsing file details never queries the library');
  assert.equal(f.host.querySelector('.components-inspector-content').hidden, true);
  assert.equal(f.host.querySelector('[data-c-inspector-label]').hidden, false);
  assert.equal(f.host.querySelector('[data-c-action="toggle-inspector"]').getAttribute('aria-expanded'), 'false');
  assert.match(createComponents().render(), /data-c-inspector-collapsed="true"/);
  await f.ui.reload();
  assert.equal(f.host.querySelector('.components-inspector-content').hidden, true);
  assert.equal(f.host.querySelector('[data-c-scroll="component-files"]').scrollTop, 160);
  assert.equal(f.host.querySelector('[data-c-scroll="component-inspector"]').scrollTop, 45);
  f.click('select', 'encoder');
  f.click('toggle-inspector');
  assert.equal(f.host.querySelector('.components-inspector-content').hidden, false);
  assert.equal(f.host.querySelector('.components-inspector-name h3').textContent, 'encoder.safetensors');
  setLocale('ko');
  assert.equal(f.host.querySelector('[data-c-action="toggle-inspector"]').getAttribute('aria-label'), '파일 정보 접기');
});

test('file details header and named restore rail keep focus visible through polling and reopening', async t => {
  const f = fixture(t); await flush();
  const panel = f.host.querySelector('[data-c-inspector]');
  const body = panel.querySelector('.components-inspector-body');body.scrollTop = 91;
  const header = panel.querySelector('.components-region-heading [data-c-inspector-toggle]');
  const rail = panel.querySelector('.components-inspector-rail [data-c-inspector-toggle]');
  assert.equal(header.hidden, false); assert.equal(rail.hidden, true);
  assert.ok(header.classList.contains('panel-header-toggle'));
  assert.match(header.querySelector('.icon').src, /chevron-right\.svg$/);
  const gap = f.host.querySelector('[data-c-inspector-gap]');
  const resize = gap.querySelector('[data-c-resize-inspector]');
  assert.equal(panel.querySelector('[data-c-resize-inspector]'), null, 'Details do not reserve an internal resize column');
  assert.equal(gap.nextElementSibling, panel);
  assert.ok(gap.previousElementSibling.matches('.components-library'));
  assert.equal(resize.hidden, false);
  const requests = f.calls.length;
  header.focus();header.click();
  assert.equal(header.hidden, true);assert.equal(rail.hidden, false);
  assert.equal(f.dom.window.document.activeElement, rail);
  assert.equal(resize.hidden, true);
  assert.equal(resize.tabIndex, -1);
  assert.equal(f.host.querySelector('.components-inspector-body'), body);assert.equal(body.scrollTop, 91);
  assert.equal(f.calls.length, requests, 'Header collapse is presentation only');
  await f.ui.reload();
  const restoredRail = f.host.querySelector('[data-c-inspector-toggle="rail"]');
  assert.equal(f.dom.window.document.activeElement, restoredRail);
  assert.equal(restoredRail.hidden, false);
  assert.equal(f.host.querySelectorAll('[data-c-inspector-gap]').length, 1);
  assert.equal(f.host.querySelector('[data-c-resize-inspector]').hidden, true);
  restoredRail.click();
  const restoredHeader = f.host.querySelector('[data-c-inspector-toggle="header"]');
  assert.equal(restoredHeader.hidden, false);assert.equal(restoredRail.hidden, true);
  assert.equal(f.dom.window.document.activeElement, restoredHeader);
  assert.equal(f.host.querySelector('[data-c-resize-inspector]').hidden, false);
  assert.equal(f.host.querySelector('.components-inspector-body').scrollTop, 91);
});

test('file details resizing survives repaint and disposes obsolete boundaries without replacing inputs', async t => {
  const f = fixture(t); await flush();
  const prototype = f.dom.window.HTMLElement.prototype;
  const rect = prototype.getBoundingClientRect;
  prototype.getBoundingClientRect = function () {
    if (this.classList.contains('components-browser-content')) return { width: 1000 };
    if (this.classList.contains('components-inspector-content')) return { width: parseFloat(this.parentElement.parentElement.style.getPropertyValue('--components-inspector-size')) || 300 };
    return rect.call(this);
  };
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  const sizeKey = 'awiw.asset-regions.components.--components-inspector-size';
  f.dom.window.localStorage.setItem(sizeKey, '300');
  await f.ui.reload();
  const handles = f.host.querySelectorAll('[data-c-resize-inspector]');
  assert.equal(handles.length, 1);
  assert.equal(handles[0].getAttribute('aria-disabled'), 'false');
  assert.equal(handles[0].getAttribute('aria-valuenow'), '300');
  assert.equal(f.host.querySelector('.components-browser-content').style.getPropertyValue('--components-inspector-size'), '300px', 'The saved width still measures only the details content after moving its resize gap');
  assert.ok(handles[0].parentElement.matches('.components-inspector-gap'));
  assert.equal(f.host.querySelector('.components-inspector').contains(handles[0]), false);
  const files = f.host.querySelector('[data-components-list]'), search = f.host.querySelector('[data-c-field="query"]');
  handles[0].focus();
  const press = (handle, key) => handle.dispatchEvent(new f.dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  press(handles[0], 'ArrowLeft');
  assert.equal(f.dom.window.localStorage.getItem(sizeKey), '316');
  assert.equal(handles[0].getAttribute('aria-valuenow'), '316');
  assert.equal(f.host.querySelector('[data-components-list]'), files);
  assert.equal(f.host.querySelector('[data-c-field="query"]'), search);
  await f.ui.reload();
  const layout = f.host.querySelector('.components-browser-content');
  assert.equal(layout.style.getPropertyValue('--components-inspector-size'), '316px');
  assert.equal(f.dom.window.document.activeElement.hasAttribute('data-c-resize-inspector'), true);
  press(handles[0], 'End');
  assert.equal(f.dom.window.localStorage.getItem(sizeKey), '316', 'Replaced boundaries must lose their listeners');
  f.click('toggle-inspector');
  for (const handle of f.host.querySelectorAll('[data-c-resize-inspector]')) {
    assert.equal(handle.getAttribute('aria-disabled'), 'true');
    assert.equal(handle.hidden, true);
    assert.equal(handle.tabIndex, -1);
  }
  assert.equal(f.dom.window.document.activeElement, f.host.querySelector('[data-c-inspector-toggle="rail"]'), 'Collapsing while the external resize handle is focused transfers focus to the named restore rail');
  f.click('toggle-inspector');
  const currentHandle = f.host.querySelector('[data-c-resize-inspector]');
  assert.equal(currentHandle.hidden, false);
  assert.equal(layout.style.getPropertyValue('--components-inspector-size'), '316px');
  f.dom.window.innerWidth = 750;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(currentHandle.getAttribute('aria-disabled'), 'true');
  assert.equal(currentHandle.tabIndex, -1);
  press(currentHandle, 'End');
  assert.equal(f.dom.window.localStorage.getItem(sizeKey), '316', 'Narrow screens cannot resize or overwrite the saved details width');
  f.dom.window.innerWidth = 1920;f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(currentHandle.getAttribute('aria-disabled'), 'false');
  assert.equal(currentHandle.tabIndex, 0);
  assert.equal(currentHandle.getAttribute('aria-valuenow'), '316');
  f.ui.unmount();
  press(currentHandle, 'End');
  f.dom.window.dispatchEvent(new f.dom.window.Event('resize'));
  assert.equal(layout.style.getPropertyValue('--components-inspector-size'), '316px');
  assert.equal(f.dom.window.document.body.classList.contains('composer-is-resizing'), false);
});

test('unmount closes a pending native picker and never registers its late selection', async t => {
  let resolvePick;
  const f = fixture(t, { handler: call => call.path === '/api/directories/pick' ? new Promise(resolve => { resolvePick = resolve; }) : undefined });
  await flush(); f.click('manage'); await flush(); f.click('browse'); await flush();
  assert.ok(f.dom.window.document.querySelector('.awiw-folder-picker'));
  const request = f.calls.find(call => call.path === '/api/directories/pick'); f.ui.unmount(); f.host.innerHTML = 'another workspace';
  assert.equal(request.signal.aborted, true); assert.equal(f.dom.window.document.querySelector('.awiw-folder-picker'), null);
  resolvePick(Response.json({ supported: true, path: 'F:/Too late' })); await flush();
  assert.equal(f.host.textContent, 'another workspace'); assert.equal(f.calls.some(call => call.path === '/api/components/sources'), false);
});
