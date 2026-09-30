import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComponents } from '../src/components.js';
import { setLocale } from '../src/i18n.js';

const flush = async () => { for (let i = 0; i < 8; i++) await tick(); };
const sha = 'a'.repeat(64);
const source = { id: 'source-one', name: 'Comfy models', path: 'D:/Comfy/models', status: 'ready' };
const model = (id = 'vae', patch = {}) => ({ id, sourceId: source.id, file: id + '.safetensors', name: id, path: `D:/Comfy/models/vae/${id}.safetensors`, componentKind: 'vae', sizeBytes: 1024 ** 3, availability: 'available', hash: null, hashStatus: 'idle', ...patch });
const listing = (patch = {}) => ({ items: [model()], sources: [source], total: 1, facets: { kinds: [{ id: 'vae', count: 1 }] }, job: null, settings: { visibility: 'auto', visible: true, activated: true }, ...patch });
const discovery = (patch = {}) => ({ environment: { id: 'one', name: 'Comfy' }, folders: [
  { id: 'default', path: 'D:/Comfy/models/vae', label: 'ComfyUI · vae', kind: 'vae', exists: true, sourceId: source.id, registered: true },
  { id: 'extra', path: 'E:/Encoders', label: 'Extra · extra_model_paths.yaml', kind: 'text-encoder', exists: true },
  { id: 'missing', path: 'D:/Comfy/models/clip_vision', label: 'ComfyUI · clip_vision', kind: 'clip-vision', exists: false },
], warnings: [], ...patch });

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
    click(action, value) { const control = [...host.querySelectorAll(`[data-c-action="${action}"]`)].find(button => value === undefined || button.dataset.value === value); assert.ok(control, action); control.click(); },
    change(selector, value) { const target = host.querySelector(selector); assert.ok(target, selector); if (target.type === 'checkbox') target.checked = value; else target.value = value; target.dispatchEvent(new dom.window.Event('change', { bubbles: true })); },
    async timer(ms) { const entry = [...timers].find(([, timer]) => timer.ms === ms); assert.ok(entry, `Expected timer ${ms}`); timers.delete(entry[0]); entry[1].fn(); await flush(); },
  };
}

test('opening Components loads only the library, reuses model details and keeps computed hashes distinct from official identities', async t => {
  const f = fixture(t, { data: listing({ items: [model('vae', { hash: sha, hashStatus: 'ready' }), model('t5', { componentKind: 'text-encoder' })], total: 2 }) });
  await flush(); assert.deepEqual(f.calls.map(call => call.path), ['/api/components']);
  assert.equal(f.host.querySelectorAll('tbody tr').length, 2); assert.equal(f.host.querySelector('img'), null);
  assert.match(f.host.textContent, /Fingerprint ready/); assert.match(f.host.textContent, /Compare in Model Hub/);
  assert.equal(f.host.querySelectorAll('[data-hash-state="fingerprint"]').length, 1);
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashPending"]').length, 1);
  f.click('open', 't5'); assert.deepEqual(f.opened, ['t5']);
  assert.deepEqual(f.visibility.at(-1), { visibility: 'auto', visible: true, activated: true });
  f.click('files', 'vae'); assert.ok(f.dom.window.document.querySelector('dialog.model-file-actions'));
  assert.match(f.dom.window.document.querySelector('dialog').textContent, /D:\/Comfy\/models\/vae\/vae.safetensors/);
  f.ui.unmount(); assert.equal(f.dom.window.document.querySelector('dialog'), null);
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
  const scroller = f.host.querySelector('[data-c-scroll]'), checkbox = f.host.querySelectorAll('[data-c-folder]')[14];
  scroller.scrollTop = 460; scroller.scrollLeft = 17; f.host.scrollTop = 125;
  checkbox.focus(); checkbox.click();
  assert.equal(f.host.querySelector('[data-c-scroll]'), scroller, 'Checking a folder must not recreate its list');
  assert.equal(scroller.scrollTop, 460); assert.equal(scroller.scrollLeft, 17);
  assert.equal(f.dom.window.document.activeElement, checkbox); assert.equal(checkbox.checked, true);
  assert.match(f.host.querySelector('[data-c-selected-count]').textContent, /1 folders selected/);
  f.data.job.bytesCompleted = 1024; await f.timer(1800);
  const refreshed = f.host.querySelector('[data-c-scroll]');
  assert.equal(refreshed.scrollTop, 460); assert.equal(refreshed.scrollLeft, 17); assert.equal(f.host.scrollTop, 125);
  assert.equal(f.dom.window.document.activeElement.dataset.cFolder, checkbox.dataset.cFolder);
  assert.equal(f.dom.window.document.activeElement.checked, true); assert.match(f.host.textContent, /Current file: 1 KB \/ 2 KB/);
  const selectAll = f.host.querySelector('[data-c-action="select-all-folders"]'); selectAll.focus(); selectAll.click();
  assert.equal(f.host.querySelector('[data-c-scroll]'), refreshed); assert.equal(refreshed.scrollTop, 460);
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 24);
  assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, true, 'An active job still prevents another scan');
  await f.timer(1800);
  assert.equal(f.host.querySelector('[data-c-scroll]').scrollTop, 460);
  assert.equal(f.dom.window.document.activeElement.dataset.cAction, 'select-all-folders');
  f.click('clear-folders'); assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 0);
  assert.equal(f.host.querySelector('[data-c-scroll]').scrollTop, 460);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('bulk folder selection includes manually chosen folders and job refresh preserves their type control', async t => {
  const f = fixture(t, { handler: call => call.path === '/api/directories/pick' ? Response.json({ supported: true, path: 'F:/Manual' }) : undefined });
  await flush(); f.click('manage'); await flush(); f.click('browse'); await flush();
  f.click('clear-folders'); f.click('select-all-folders');
  assert.equal(f.host.querySelectorAll('[data-c-folder]:checked').length, 3);
  f.change('[data-c-manual-kind]', 'adapter');
  const manualKind = f.host.querySelector('[data-c-manual-kind]'); manualKind.focus();
  const discovered = f.host.querySelector('[data-c-scroll^="discovered:"]'); discovered.scrollTop = 72;
  await f.ui.reload({ quiet: true });
  assert.equal(f.dom.window.document.activeElement.dataset.cManualKind, 'f:/manual');
  assert.equal(f.dom.window.document.activeElement.value, 'adapter');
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

test('completed preparation hides leftover per-file byte counters', async t => {
  const f = fixture(t, { data: listing({ job: { id: 'job', status: 'complete', phase: 'complete', completed: 2, total: 2, current: '', bytesCompleted: 134, bytesTotal: 134, failed: 0 } }) });
  await flush(); assert.match(f.host.textContent, /Preparation complete/); assert.match(f.host.textContent, /2 \/ 2 files/);
  assert.doesNotMatch(f.host.querySelector('.components-progress').textContent, /Current file:|134 B/);
  f.data.job.current = 'D:/previous-file.safetensors'; await f.ui.reload();
  assert.doesNotMatch(f.host.querySelector('.components-progress').textContent, /Current file:|134 B/);
});

test('idle library refresh follows watcher scans and replacement automatic hash jobs without showing an old completion', async t => {
  const oldJob = { id: 'previous-job', status: 'complete', phase: 'complete', completed: 80, total: 80, failed: 0 };
  const f = fixture(t, { data: listing({ job: oldJob, items: [model('ready', { hash: sha, hashStatus: 'ready' })] }) });
  await flush();
  assert.match(f.host.querySelector('.components-progress').textContent, /Preparation complete/);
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
  assert.match(f.host.querySelector('.components-progress').textContent, /Preparation complete/);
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
  assert.match(f.host.querySelector('[data-c-row="moved-away"]').textContent, /Cannot hash a missing file/);
  assert.equal(f.host.querySelectorAll('[data-hash-state="hashPending"]').length, 0);
  assert.equal(f.host.querySelectorAll('[data-hash-state="fingerprint"]').length, 1, 'A saved fingerprint remains useful after a file moves');
  assert.equal(f.host.querySelector('[data-c-action="start-hashes"]'), null);
  setLocale('ko');
  assert.match(f.host.querySelector('[data-c-row="moved-away"]').textContent, /파일이 없어 해시 계산 불가/);
  assert.equal(f.calls.some(call => call.method !== 'GET'), false);
});

test('type/source filters and pagination send bounded requests, and Korean search waits for IME composition', async t => {
  const f = fixture(t, { data: listing({ items: Array.from({ length: 60 }, (_, index) => model('file-' + index)), total: 121 }) });
  await flush(); f.click('next'); await flush(); assert.equal(f.calls.at(-1).query.get('offset'), '60'); assert.equal(f.calls.at(-1).query.get('limit'), '60');
  f.change('[data-c-field="kind"]', 'text-encoder'); await flush(); assert.equal(f.calls.at(-1).query.get('kind'), 'text-encoder'); assert.equal(f.calls.at(-1).query.get('offset'), '0');
  f.change('[data-c-field="sourceId"]', source.id); await flush(); assert.equal(f.calls.at(-1).query.get('sourceId'), source.id);
  const input = f.host.querySelector('[data-c-field="query"]'); input.focus();
  input.dispatchEvent(new f.dom.window.CompositionEvent('compositionstart', { bubbles: true })); input.value = '인코더';
  input.dispatchEvent(new f.dom.window.InputEvent('input', { bubbles: true, isComposing: true }));
  assert.equal([...f.timers.values()].some(timer => timer.ms === 250), false);
  input.dispatchEvent(new f.dom.window.CompositionEvent('compositionend', { bubbles: true })); await f.timer(250);
  assert.equal(f.calls.at(-1).query.get('q'), '인코더'); assert.equal(f.dom.window.document.activeElement.value, '인코더');
});

test('empty, filtered-empty, error and retry flows remain usable and local data is escaped', async t => {
  let fail = false;
  const f = fixture(t, { data: listing({ items: [], sources: [], total: 0 }), handler: call => call.path === '/api/components' && fail ? Response.json({ error: { message: 'Cannot read <unsafe>' } }, { status: 500 }) : undefined });
  await flush(); assert.match(f.host.textContent, /Bring your supporting models together/);
  f.change('[data-c-field="kind"]', 'adapter'); await flush(); assert.match(f.host.textContent, /No matching components/);
  fail = true; f.click('refresh'); await flush(); assert.match(f.host.textContent, /Cannot read <unsafe>/); assert.equal(f.host.querySelector('unsafe'), null);
  fail = false; f.data.items = [model('<img src=x onerror=bad()>', { path: 'E:/<script>bad</script>', hash: sha, hashStatus: 'error' })]; f.data.total = 1;
  f.click('refresh'); await flush(); assert.equal(f.host.querySelector('img'), null); assert.equal(f.host.querySelector('script'), null);
  assert.match(f.host.textContent, /Hash needs attention/); assert.equal(f.host.querySelector('[data-hash-state="fingerprint"]'), null);
  setLocale('ko'); assert.match(f.host.textContent, /모델 허브에서 일치 여부 확인/); assert.match(f.host.textContent, /텍스트 인코더/);
});

test('registration errors keep selection and do not claim success', async t => {
  const f = fixture(t, { handler: call => call.path === '/api/components/sources' ? Response.json({ error: { message: 'The folder could not be found or read.' } }, { status: 400 }) : undefined });
  await flush(); f.click('manage'); await flush(); f.host.querySelector('[data-c-folder]').click(); f.click('register'); await flush();
  assert.match(f.host.querySelector('[role="alert"]').textContent, /folder could not be found/);
  assert.equal(f.host.querySelector('[data-c-folder]').checked, true); assert.equal(f.host.querySelector('[data-c-action="register"]').disabled, false); assert.deepEqual(f.toasts, []);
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
