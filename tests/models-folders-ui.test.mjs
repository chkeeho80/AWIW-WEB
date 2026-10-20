import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createModels } from '../src/models.js';
import { setLocale } from '../src/i18n.js';

async function until(predicate) { for (let i = 0; i < 150 && !predicate(); i++) await tick(); assert.ok(predicate(), 'The folder interaction should finish.'); }
class Surface {
  isConnected = true; html = ''; listeners = new Map();
  set innerHTML(value) { this.html = value; } get innerHTML() { return this.html; }
  contains() { return true; } querySelector() { return null; } querySelectorAll() { return []; }
  addEventListener(name, handler, { signal } = {}) { const handlers = this.listeners.get(name) || new Set(); handlers.add(handler); this.listeners.set(name, handlers); signal?.addEventListener('abort', () => handlers.delete(handler), { once: true }); }
  emit(name, target) { for (const handler of this.listeners.get(name) || []) handler({ target, preventDefault() {} }); }
  click(dataset) { const target = { dataset, disabled: false, closest: () => target, hasAttribute: () => false }; this.emit('click', target); }
  input(field, value) { this.emit('input', { dataset: { mField: field }, value }); }
  select(path, checked = true) { this.emit('change', { dataset: { mFolder: path }, checked }); }
  submit(form) { this.emit('submit', { dataset: { mForm: form } }); }
  add(path) { this.input('folderPath', path); this.submit('add-folder'); }
}
async function setup(t, { batch, language = 'en', sourceOverride = {}, extraSources = [], models = [], control, failures, browserStorage } = {}) {
  const keys = ['fetch', 'document', 'window', 'setTimeout', 'clearTimeout', 'localStorage', 'sessionStorage'];
  const originals = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const calls = [], toasts = [], timers = new Map(), sources = [{ id: 'existing', name: 'Existing models', path: 'X:/Existing', status: 'ready', modelCount: 0, ...sourceOverride }, ...extraSources]; let nextTimer = 0;
  const directories = {
    '': { path: '', roots: [{ path: 'X:/', name: 'X:' }, { path: 'Y:/', name: 'Y:' }] },
    'X:/': { path: 'X:/', parent: '', items: [{ path: 'X:/Checkpoints', name: 'Checkpoints' }, { path: 'X:/LoRA', name: 'LoRA' }] },
    'Y:/': { path: 'Y:/', parent: '', items: [{ path: 'Y:/Diffusion', name: 'Diffusion' }] },
    'X:/Checkpoints': { path: 'X:/Checkpoints', parent: 'X:/', items: [] },
  };
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null, documentElement: { lang: 'en' }, body: { classList: { contains: () => true } } } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {}, addEventListener() {}, removeEventListener() {} } });
  if (browserStorage) for (const name of ['localStorage', 'sessionStorage']) Object.defineProperty(globalThis, name, { configurable: true, value: browserStorage[name] });
  globalThis.setTimeout = (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; }; globalThis.clearTimeout = id => timers.delete(id);
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url, 'http://localhost');
    const call = { path: parsed.pathname, query: parsed.searchParams, method: options.method || 'GET', body: options.body ? JSON.parse(options.body) : undefined };
    calls.push(call);
    if (call.path === '/api/model-assets/sources') return Response.json({ items: sources });
    if (call.path === '/api/model-assets') return Response.json({ items: models, total: models.length, facets: { groups: [], bases: [], statuses: [], familyGroups: [] } });
    if (call.path === '/api/model-actions/watch' && call.method === 'PUT') {
      assert.equal(options.headers['X-AWIW-Request'], '1');
      const source = sources.find(item => item.id === call.body.sourceId); assert.ok(source);
      source.watchEnabled = call.body.enabled; source.watching = call.body.enabled; source.watchStatus = call.body.enabled ? 'watching' : 'off';
      return Response.json({ items: sources.map(item => ({ sourceId: item.id, enabled: !!item.watchEnabled })) });
    }
    if (call.path === '/api/directories') { const directory = directories[call.query.get('path')]; assert.ok(directory, 'Unexpected folder path'); return Response.json(directory); }
    if (call.path === '/api/model-sources/batch') {
      assert.equal(options.headers['X-AWIW-Request'], '1');
      return batch ? batch(call, sources) : Response.json({ items: call.body.paths.map(path => ({ path, status: 'registered', scanStarted: true })), registered: call.body.paths.length, failed: 0 });
    }
    if (call.path === '/api/civitai/source-sync/failures') {
      assert.equal(call.method, 'GET'); return failures ? failures(call) : Response.json({ items: [], total: 0, offset: 0, limit: 50 });
    }
    if (call.path.startsWith('/api/civitai/source-sync')) {
      assert.equal(options.headers['X-AWIW-Request'], '1');
      if (control) return control(call, sources);
      const ids = call.path.endsWith('/existing') ? ['existing'] : call.body.sourceIds;
      for (const source of sources.filter(item => ids.includes(item.id))) {
        const action = call.body.action;
        if (['enable', 'disable'].includes(action)) source.civitaiAutoSync = action === 'enable';
        source.civitaiSync = { enabled: source.civitaiAutoSync, total: 3, completed: 1, pending: 2, failed: 0, matched: 1, status: action === 'disable' ? 'disabled' : action === 'pause' ? 'paused' : 'queued' };
      }
      return Response.json({ items: sources });
    }
    assert.fail('Unexpected request: ' + call.method + ' ' + url);
  };
  setLocale(language);
  const root = new Surface(); let ui = createModels({ toast: message => toasts.push(message) }); root.innerHTML = ui.render(); ui.mount(root);
  t.after(() => { ui.unmount(); setLocale('en'); for (const [key, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; });
  await until(() => root.html.includes('X:/Existing'));
  root.click({ mAction: 'manage' });
  return { root, get ui() { return ui; }, calls, sources, models, timers, toasts, review: () => root.html.split('<div data-m-folder-review>')[1].split('<div data-m-folder-results>')[0], async recreate() { ui.unmount(); ui = createModels({ toast: message => toasts.push(message) }); root.innerHTML = ui.render(); ui.mount(root); await until(() => root.html.includes('X:/Existing')); await tick(); }, async timer(ms) { const entry = [...timers].find(([, timer]) => timer.ms === ms); assert.ok(entry, 'Expected a ' + ms + 'ms poll'); timers.delete(entry[0]); await entry[1].fn(); await tick(); } };
}

function sourceMarkup(f, id) {
  const detailsId = `model-source-details-${id}`;
  const article = (f.root.html.match(/<article\b[^>]*>[\s\S]*?<\/article>/g) || []).find(markup => markup.includes(`id="${detailsId}"`));
  assert.ok(article, `Expected the registered folder row for ${id}`);
  const details = (article.match(/<[^>]+>/g) || []).find(tag => tag.includes(`id="${detailsId}"`));
  const toggle = (article.match(/<button\b[^>]*>/g) || []).find(tag => tag.includes('data-m-action="toggle-source-details"') && tag.includes(`data-value="${id}"`));
  assert.ok(details?.includes('model-source-details'), 'Each row must expose its own details region');
  assert.ok(toggle?.includes(`aria-controls="${detailsId}"`), 'The disclosure must identify its own details region');
  const summary = article.slice(0, article.indexOf(details));
  return { article, details, toggle, summary };
}

test('folder monitoring controls immediately refresh sources and poll external file changes without a separate refresh', async t => {
  const f = await setup(t, { sourceOverride: { watchEnabled: false } });
  assert.match(sourceMarkup(f, 'existing').summary, /Monitoring off/);
  assert.doesNotMatch(f.root.html, /data-m-action="watch-folders"/);
  f.root.click({ mAction: 'toggle-source-details', value: 'existing' });
  f.root.emit('change', { dataset: { mWatchSource: 'existing' }, checked: true });
  await until(() => sourceMarkup(f, 'existing').summary.includes('Watching'));
  assert.match(sourceMarkup(f, 'existing').article, /data-m-watch-source="existing" checked/);
  assert.deepEqual(f.calls.filter(call => call.method === 'PUT').map(call => [call.path, call.body]), [['/api/model-actions/watch', { sourceId: 'existing', enabled: true }]]);
  f.sources[0].modelCount = 1;
  f.models.push({ id: 'watched', sourceId: 'existing', name: 'Added outside AWIW', file: 'added.safetensors', availability: 'available' });
  await f.timer(3000); assert.match(f.root.html, /Added outside AWIW/);
  f.models[0].availability = 'missing'; await f.timer(3000); assert.match(f.root.html, /File missing/);
  f.root.emit('change', { dataset: { mWatchSource: 'existing' }, checked: false });
  await until(() => sourceMarkup(f, 'existing').summary.includes('Monitoring off'));
  assert.doesNotMatch(sourceMarkup(f, 'existing').article, /data-m-watch-source="existing" checked/);
  assert.equal(f.timers.size, 0, 'Disabling the last idle watched source must stop watch-only polling');
});

test('folder manager separates registration from compact registered rows and starts every folder collapsed', async t => {
  const f = await setup(t, { sourceOverride: { modelCount: 17, civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'complete', total: 17, completed: 17, matched: 17 } }, extraSources: [{ id: 'other', name: 'Other models', path: 'Y:/Another library/Models', status: 'ready', modelCount: 31, civitaiAutoSync: false }] });
  assert.match(f.root.html, /class="[^"]*\bmodel-folder-registry\b/);
  assert.match(f.root.html, /class="[^"]*\bmodel-folder-add\b/);
  for (const source of f.sources) {
    const row = sourceMarkup(f, source.id);
    assert.match(row.summary, /class="[^"]*\bmodel-source-row\b/);
    assert.ok(row.summary.includes(source.path), 'The full distinguishing path must be visible without opening details');
    assert.ok(row.summary.includes(String(source.modelCount)), 'Model count must remain visible in the compact row');
    const checkbox = (row.summary.match(/<input\b[^>]*>/g) || []).find(tag => tag.includes(`data-m-sync-source="${source.id}"`));
    assert.ok(checkbox, 'Per-folder auto sync must be accessible before expanding details');
    assert.equal(/\schecked(?:\s|>)/.test(checkbox), !!source.civitaiAutoSync);
    assert.match(row.toggle, /aria-expanded="false"/);
    assert.match(row.details, /\shidden(?:\s|>)/);
  }
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0, 'Opening the manager must not scan or sync anything');
});

test('same-name folders expand independently and keep their disclosure state while source data refreshes', async t => {
  const f = await setup(t, { sourceOverride: { name: 'Models', watchEnabled: true, modelCount: 4 }, extraSources: [{ id: 'second', name: 'Models', path: 'Y:/Models', status: 'ready', modelCount: 9 }] });
  const before = structuredClone(f.sources);
  f.root.click({ mAction: 'toggle-source-details', value: 'second' });
  assert.match(sourceMarkup(f, 'existing').details, /\shidden(?:\s|>)/);
  assert.doesNotMatch(sourceMarkup(f, 'second').details, /\shidden(?:\s|>)/);
  assert.match(sourceMarkup(f, 'second').toggle, /aria-expanded="true"/);
  assert.deepEqual(f.sources, before, 'Disclosure must not mutate registered source data');
  f.sources[0].modelCount = 23; f.sources[1].modelCount = 47;
  await f.timer(3000);
  assert.ok(sourceMarkup(f, 'existing').summary.includes('X:/Existing'));
  assert.ok(sourceMarkup(f, 'second').summary.includes('Y:/Models'));
  assert.ok(sourceMarkup(f, 'existing').summary.includes('23'));
  assert.ok(sourceMarkup(f, 'second').summary.includes('47'));
  assert.match(sourceMarkup(f, 'existing').toggle, /aria-expanded="false"/);
  assert.match(sourceMarkup(f, 'second').toggle, /aria-expanded="true"/);
  assert.doesNotMatch(sourceMarkup(f, 'second').details, /\shidden(?:\s|>)/);
  f.root.click({ mAction: 'toggle-source-details', value: 'existing' });
  f.root.click({ mAction: 'toggle-source-details', value: 'second' });
  assert.match(sourceMarkup(f, 'existing').toggle, /aria-expanded="true"/);
  assert.match(sourceMarkup(f, 'second').toggle, /aria-expanded="false"/);
  assert.match(sourceMarkup(f, 'second').details, /\shidden(?:\s|>)/);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('requesting folder removal reveals its confirmation without removing or syncing any folder', async t => {
  const f = await setup(t, { extraSources: [{ id: 'second', name: 'Other models', path: 'Y:/Models', status: 'ready', modelCount: 9 }] });
  const before = structuredClone(f.sources);
  f.root.click({ mAction: 'request-remove', value: 'second' });
  const row = sourceMarkup(f, 'second');
  assert.match(row.toggle, /aria-expanded="true"/);
  assert.doesNotMatch(row.details, /\shidden(?:\s|>)/);
  assert.match(row.article, /data-m-action="confirm-remove" data-value="second"/);
  assert.doesNotMatch(sourceMarkup(f, 'existing').article, /data-m-action="confirm-remove"/);
  f.root.click({ mAction: 'cancel-remove' });
  assert.doesNotMatch(sourceMarkup(f, 'second').article, /data-m-action="confirm-remove"/);
  assert.deepEqual(f.sources, before);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('Models closes a finished sync summary without changing results and shows later failures again', async t => {
  const f = await setup(t, { sourceOverride: { watchEnabled: true, civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', total: 582, completed: 582, pending: 0, matched: 563, noMatch: 18, cached: 428, failed: 1, error: 'Preview failed' } } });
  assert.match(f.root.html, /data-m-action="dismiss-civitai-summary"/);
  assert.match(f.root.html, /aria-label="Close completed Civitai sync summary"/);
  const before = structuredClone(f.sources);
  f.root.click({ mAction: 'dismiss-civitai-summary' });
  assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  assert.match(f.root.html, /Preview failed/); assert.match(f.root.html, /data-m-action="retry-civitai-source"/);
  await f.timer(3000); assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  assert.deepEqual(f.sources, before); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
  f.ui.unmount(); f.root.innerHTML = f.ui.render(); f.ui.mount(f.root);
  await until(() => f.root.html.includes('X:/Existing')); await tick();
  assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  f.sources[0].civitaiSync.error = 'New failure'; await f.timer(3000);
  assert.match(f.root.html, /asset-progress-remote-banner/); assert.match(f.root.html, /New failure/);
  setLocale('ko'); assert.match(f.ui.render(), /완료된 Civitai 동기화 요약 닫기/);
});

test('closing a completed Civitai summary survives a new Models instance and browser session until new results or work', async t => {
  const local = new Map(), session = new Map();
  const storage = values => ({ getItem: key => values.get(key), setItem: (key, value) => values.set(key, value), removeItem: key => values.delete(key) });
  const f = await setup(t, { browserStorage: { localStorage: storage(local), sessionStorage: storage(session) }, sourceOverride: {
    watchEnabled: true, civitaiAutoSync: true,
    civitaiSync: { enabled: true, status: 'error', total: 3, completed: 3, pending: 0, matched: 2, failed: 1, cached: 0, error: 'Preview unavailable', failureRevision: 'failure-1' },
  } });
  f.root.click({ mAction: 'dismiss-civitai-summary' });
  assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  assert.ok(local.has('awiw.models.dismissed-civitai-summary.v1'));
  session.clear();
  Object.assign(f.sources[0].civitaiSync, { cached: 2, updatedAt: '2026-09-27T08:00:00Z' });
  await f.recreate();
  assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  f.root.click({ mAction: 'manage-civitai' });
  assert.match(f.root.html, /Preview unavailable/);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0, 'Closing and restoring the summary never changes server results');

  f.sources[0].civitaiSync.failureRevision = 'failure-2';
  await f.timer(3000);
  assert.match(f.root.html, /asset-progress-remote-banner/);
  f.root.click({ mAction: 'dismiss-civitai-summary' });
  assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  Object.assign(f.sources[0].civitaiSync, { status: 'running', completed: 2, pending: 1 });
  await f.timer(3000);
  assert.match(f.root.html, /asset-progress-remote-banner/);
  assert.match(f.root.html, /Syncing with Civitai/);
  assert.doesNotMatch(f.root.html, /data-m-action="dismiss-civitai-summary"/);
  assert.equal(local.has('awiw.models.dismissed-civitai-summary.v1'), false);
  Object.assign(f.sources[0].civitaiSync, { status: 'error', completed: 3, pending: 0 });
  await f.timer(1000);
  assert.match(f.root.html, /data-m-action="dismiss-civitai-summary"/);
});

test('Models closes completed local issues independently of Civitai and keeps folder evidence for review', async t => {
  const progress = { status: 'error', phase: 'complete', startedAt: '2026-09-23T06:00:00Z', indexed: 2, total: 2, metadata: { completed: 1, failed: 1, total: 2 }, thumbnails: { completed: 1, skipped: 1, total: 2 }, error: 'Model metadata could not be read' };
  const f = await setup(t, { sourceOverride: { watchEnabled: true, progress, civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', total: 2, completed: 2, failed: 1, pending: 0, error: 'Civitai request failed' } } });
  assert.match(f.root.html, /data-m-action="dismiss-local-summary"/);
  assert.match(f.root.html, /aria-label="Close completed library update summary"/);
  assert.match(f.root.html, /Library update complete/);
  const before = structuredClone(f.sources);
  f.root.click({ mAction: 'dismiss-local-summary' });
  assert.doesNotMatch(f.root.html, /asset-progress-local-banner/); assert.match(f.root.html, /asset-progress-remote-banner/);
  assert.match(sourceMarkup(f, 'existing').article, /Model metadata could not be read/);
  assert.match(sourceMarkup(f, 'existing').article, /1 failed/); assert.match(sourceMarkup(f, 'existing').article, /1 skipped/);
  await f.timer(3000); assert.doesNotMatch(f.root.html, /asset-progress-local-banner/);
  assert.deepEqual(f.sources, before); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
  f.ui.unmount(); f.root.innerHTML = f.ui.render(); f.ui.mount(f.root); await until(() => f.root.html.includes('X:/Existing')); await tick();
  assert.doesNotMatch(f.root.html, /asset-progress-local-banner/);
  f.sources[0].progress.startedAt = '2026-09-23T09:00:00Z'; await f.timer(3000);
  assert.match(f.root.html, /asset-progress-local-banner/);
  setLocale('ko'); assert.match(f.ui.render(), /완료된 라이브러리 갱신 요약 닫기/);
});

test('Models cannot dismiss a local preparation error while files are still pending', async t => {
  const f = await setup(t, { sourceOverride: { progress: { status: 'error', phase: 'complete', indexed: 10, total: 10, metadata: { completed: 1, failed: 1, total: 10 }, thumbnails: { completed: 10, total: 10 }, error: 'Other files still need preparation' } } });
  assert.match(f.root.html, /Library update needs attention/); assert.doesNotMatch(f.root.html, /data-m-action="dismiss-local-summary"/);
  f.root.click({ mAction: 'dismiss-local-summary' }); assert.match(f.root.html, /asset-progress-local-banner/);
});

test('failure details load on demand, explain an ambiguous hash and keep a bounded readable list after dismissal', async t => {
  const items = Array.from({ length: 53 }, (_, index) => ({ assetId: 'asset_' + index, sourceId: 'existing', file: index ? `model-${index}.safetensors` : '<model>.safetensors', sourceName: 'Models & LoRAs', phase: index ? 'sync' : 'metadata', reasonCode: index ? null : 'hash-ambiguous', error: index ? 'Original error details' : 'Multiple returned Civitai files have this hash; an exact file could not be selected. <technical>', updatedAt: '2026-09-22T12:00:00Z' }));
  const f = await setup(t, { sourceOverride: { civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', total: 53, completed: 53, failed: 53 } }, failures: call => {
    const offset = Number(call.query.get('offset')), limit = Number(call.query.get('limit'));
    assert.equal(limit, 50); return Response.json({ items: items.slice(offset, offset + limit), total: items.length, offset, limit });
  } });
  const requests = () => f.calls.filter(call => call.path.endsWith('/failures'));
  assert.equal(requests().length, 0); assert.match(f.root.html, /View failures \(53\)/);
  f.root.click({ mAction: 'dismiss-civitai-summary' }); assert.doesNotMatch(f.root.html, /asset-progress-remote-banner/);
  assert.match(f.root.html, /data-m-action="view-sync-failures"/);
  f.root.click({ mAction: 'view-sync-failures', value: 'existing' }); await until(() => f.root.html.includes('50 / 53 failures shown'));
  assert.equal(requests()[0].query.get('sourceId'), 'existing'); assert.match(f.root.html, /&lt;model&gt;.safetensors/); assert.match(f.root.html, /Models &amp; LoRAs/);
  assert.match(f.root.html, /AWIW did not attach an uncertain match/); assert.match(f.root.html, /Retrying the same lookup may produce the same result/);
  assert.match(f.root.html, /&lt;technical&gt;/); assert.doesNotMatch(f.root.html, /<technical>/);
  assert.equal((f.root.html.match(/class="model-sync-failure"/g) || []).length, 50);
  f.root.click({ mAction: 'more-sync-failures' }); await until(() => f.root.html.includes('53 / 53 failures shown'));
  assert.equal(requests()[1].query.get('offset'), '50'); assert.equal((f.root.html.match(/class="model-sync-failure"/g) || []).length, 53);
  setLocale('ko'); assert.match(f.ui.render(), /불확실한 정보를 연결하지 않았습니다/); assert.match(f.ui.render(), /기술 상세/);
  f.root.click({ mAction: 'close-sync-failures' }); assert.doesNotMatch(f.root.html, /class="model-sync-failure"/);
  assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('closing or changing a failure scope rejects late reads and list errors can be retried without changing sync state', async t => {
  const pending = []; let nextError = false;
  const f = await setup(t, { sourceOverride: { civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', total: 1, completed: 1, failed: 1 } }, failures: call => {
    if (nextError) { nextError = false; return Response.json({ error: { message: 'List unavailable' } }, { status: 503 }); }
    return new Promise(resolve => pending.push({ call, resolve }));
  } });
  const result = file => Response.json({ items: [{ assetId: file, sourceId: 'existing', file, sourceName: 'Models', phase: 'sync', error: 'Recorded failure' }], total: 1, offset: 0, limit: 50 });
  f.root.click({ mAction: 'view-sync-failures', value: '' }); await until(() => pending.length === 1);
  f.root.click({ mAction: 'close-sync-failures' }); f.root.click({ mAction: 'view-sync-failures', value: 'existing' }); await until(() => pending.length === 2);
  pending[1].resolve(result('latest.safetensors')); await until(() => f.root.html.includes('latest.safetensors'));
  pending[0].resolve(result('stale.safetensors')); await tick(); assert.doesNotMatch(f.root.html, /stale.safetensors/);
  nextError = true; f.root.click({ mAction: 'refresh-sync-failures' }); await until(() => f.root.html.includes('List unavailable'));
  assert.match(f.root.html, /latest.safetensors/);
  f.root.click({ mAction: 'refresh-sync-failures' }); await until(() => pending.length === 3); pending[2].resolve(Response.json({ items: [], total: 0, offset: 0, limit: 50 }));
  await until(() => f.root.html.includes('No failed files remain')); assert.doesNotMatch(f.root.html, /latest.safetensors|List unavailable/);
  assert.equal(f.sources[0].civitaiSync.failed, 1); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('the shell failure opener reads details only when mounted and does not reopen after close or remount', async t => {
  const item = { assetId: 'model_failed', sourceId: 'existing', file: 'Review-this.safetensors', sourceName: 'Models', phase: 'metadata', reasonCode: 'identity-mismatch', error: 'The returned files do not identify one exact match for this hash.' };
  const f = await setup(t, { sourceOverride: { civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', failed: 1 } }, failures: () => Response.json({ items: [item], total: 1, offset: 0, limit: 50 }) });
  f.root.click({ mAction: 'close-manage' });
  const before = structuredClone(f.sources), reads = () => f.calls.filter(call => call.path.endsWith('/failures'));
  assert.equal(reads().length, 0);
  await f.ui.openSyncFailures();
  assert.equal(reads().length, 1); assert.equal(reads()[0].query.has('sourceId'), false);
  assert.match(f.root.html, /Review-this.safetensors/); assert.match(f.root.html, /data-m-action="review-sync-model" data-value="model_failed"/);
  assert.match(f.root.html, /data-m-action="failure-sync-controls"/);
  f.root.click({ mAction: 'close-sync-failures' }); assert.doesNotMatch(f.root.html, /class="model-sync-failure"/);
  f.ui.unmount(); await f.ui.openSyncFailures(); f.ui.openSyncStatus(); assert.equal(reads().length, 1, 'Unmounted public openers cannot fetch or queue a later popup');
  f.root.innerHTML = f.ui.render(); f.ui.mount(f.root); await tick();
  assert.doesNotMatch(f.root.html, /class="model-sync-failure"/); assert.equal(reads().length, 1);
  await f.ui.openSyncFailures(); assert.equal(reads().length, 2); assert.match(f.root.html, /Review-this.safetensors/);
  assert.deepEqual(f.sources, before); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('failure sync controls close the list and focus folder controls without retrying or changing the source', async t => {
  const item = { assetId: 'model_failed', sourceId: 'existing', file: 'Preview-failed.safetensors', sourceName: 'Models', phase: 'thumbnail', error: 'Preview unavailable' };
  const f = await setup(t, { sourceOverride: { civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'error', failed: 1 } }, failures: () => Response.json({ items: [item], total: 1, offset: 0, limit: 50 }) });
  f.root.click({ mAction: 'close-manage' });
  let focused = 0;
  f.root.querySelector = selector => selector === '[data-m-sync-heading]' ? { focus() { focused++; } } : null;
  const before = structuredClone(f.sources);
  await f.ui.openSyncFailures(); assert.match(f.root.html, /class="model-sync-failure"/);
  f.root.click({ mAction: 'failure-sync-controls' });
  assert.doesNotMatch(f.root.html, /class="model-sync-failure"/); assert.equal(focused, 1);
  assert.match(f.root.html, /data-m-action="retry-civitai-source"/);
  f.root.click({ mAction: 'close-manage' }); f.ui.openSyncStatus(); assert.equal(focused, 2);
  assert.deepEqual(f.sources, before); assert.equal(f.calls.filter(call => call.method !== 'GET').length, 0);
});

test('Models selects sibling folders across navigation, keeps the basket on close, and submits one batch', async t => {
  const f = await setup(t);
  f.root.click({ mAction: 'browse' }); await until(() => f.root.html.includes('data-m-browse="X:/"'));
  f.root.click({ mBrowse: 'X:/' }); await until(() => f.root.html.includes('data-m-folder="X:/LoRA"'));
  f.root.select('X:/Checkpoints'); f.root.select('X:/LoRA');
  assert.match(f.root.html, /2 folders selected/);
  f.root.click({ mBrowse: 'X:/Checkpoints' }); await until(() => f.root.html.includes('Select this folder'));
  assert.match(f.root.html, /data-m-folder="X:\/Checkpoints" checked/);
  f.root.click({ mAction: 'browse-path', value: '' }); await until(() => f.root.html.includes('data-m-browse="Y:/"'));
  f.root.click({ mBrowse: 'Y:/' }); await until(() => f.root.html.includes('data-m-folder="Y:/Diffusion"'));
  f.root.select('Y:/Diffusion'); f.root.select('Y:/'); f.root.select('Y:/', false);
  f.root.click({ mAction: 'close-browser' }); f.root.click({ mAction: 'browse' });
  await until(() => f.root.html.includes('data-m-folder="Y:/Diffusion" checked'));
  assert.match(f.review(), /3 folders selected/);
  f.root.click({ mAction: 'choose-directory' }); f.root.click({ mAction: 'register-folders' });
  await until(() => f.root.html.includes('3 registered · 0 failed'));
  assert.deepEqual(f.calls.filter(call => call.method === 'POST').map(call => [call.path, call.body]), [['/api/model-sources/batch', { paths: ['X:/Checkpoints', 'X:/LoRA', 'Y:/Diffusion'], autoSync: true }]]);
  assert.match(f.review(), /0 folders selected/);
  assert.deepEqual(f.sources.map(source => source.path), ['X:/Existing']);
});

test('Models deduplicates paths and retries only failed registrations, including registered scan failures', async t => {
  let attempt = 0;
  const f = await setup(t, { batch: call => {
    attempt++;
    return Response.json({ items: call.body.paths.map(path => ({ path, status: attempt === 1 && path === 'X:/Missing' ? 'error' : 'registered', scanStarted: path !== 'X:/LoRA', error: path === 'X:/Missing' && attempt === 1 ? 'Folder does not exist' : path === 'X:/LoRA' ? 'Scan worker unavailable' : undefined })) });
  } });
  for (const path of ['X:/Checkpoints', 'X:/LoRA', 'X:/Missing', ' X:/LoRA ']) f.root.add(path);
  assert.match(f.review(), /3 folders selected/);
  f.root.click({ mAction: 'register-folders' }); await until(() => f.root.html.includes('2 registered · 1 failed'));
  assert.match(f.review(), /1 folder selected/); assert.match(f.review(), /X:\/Missing/); assert.doesNotMatch(f.review(), /X:\/LoRA|X:\/Checkpoints/);
  assert.match(f.root.html, /Registered · scan could not start/); assert.match(f.root.html, /Folder does not exist/);
  f.root.click({ mAction: 'register-folders' }); await until(() => f.root.html.includes('1 registered · 0 failed'));
  assert.deepEqual(f.calls.filter(call => call.method === 'POST').map(call => call.body.paths), [['X:/Checkpoints', 'X:/LoRA', 'X:/Missing'], ['X:/Missing']]);
  assert.match(f.review(), /0 folders selected/);
});

test('Models locks selection and duplicate submission until registration settles', async t => {
  let release;
  const f = await setup(t, { batch: call => new Promise(resolve => { release = () => resolve(Response.json({ items: call.body.paths.map(path => ({ path, status: 'registered', scanStarted: true })) })); }) });
  f.root.add('X:/Checkpoints'); f.root.click({ mAction: 'register-folders' }); await until(() => !!release);
  assert.match(f.review(), /data-m-action="register-folders"[^>]*disabled/);
  f.root.click({ mAction: 'register-folders' }); f.root.click({ mAction: 'clear-folders' }); f.root.click({ mAction: 'remove-folder', value: 'X:/Checkpoints' });
  f.root.select('Y:/Diffusion'); f.root.add('Y:/Diffusion'); f.root.click({ mAction: 'browse' });
  assert.match(f.review(), /1 folder selected/); assert.doesNotMatch(f.review(), /Y:\/Diffusion/);
  assert.equal(f.calls.filter(call => call.method === 'POST').length, 1); assert.equal(f.calls.filter(call => call.path === '/api/directories').length, 0);
  release(); await until(() => f.root.html.includes('1 registered · 0 failed')); assert.match(f.review(), /0 folders selected/);
});

test('Models keeps paths after a request error and allows removing or replacing failed selections', async t => {
  const f = await setup(t, { batch: () => Response.json({ error: { message: 'Registration temporarily unavailable' } }, { status: 503 }) });
  f.root.add('X:/Checkpoints'); f.root.add('X:/LoRA'); f.root.click({ mAction: 'register-folders' }); await until(() => f.root.html.includes('Registration temporarily unavailable'));
  assert.match(f.review(), /2 folders selected/);
  f.root.click({ mAction: 'remove-folder', value: 'X:/LoRA' }); f.root.add('Y:/Diffusion');
  assert.match(f.review(), /X:\/Checkpoints/); assert.match(f.review(), /Y:\/Diffusion/); assert.doesNotMatch(f.review(), /X:\/LoRA/);
  f.root.click({ mAction: 'clear-folders' }); assert.match(f.review(), /0 folders selected/);
});

test('Models bounds each batch to 100 folders without losing the next manually entered path', async t => {
  const f = await setup(t);
  for (let i = 0; i < 100; i++) f.root.add('X:/Folder-' + i);
  f.root.add('X:/Extra'); assert.match(f.root.html, /up to 100 folders/); assert.match(f.root.html, /value="X:\/Extra"/); assert.match(f.review(), /100 folders selected/); assert.doesNotMatch(f.review(), /X:\/Extra/);
  f.root.click({ mAction: 'remove-folder', value: 'X:/Folder-0' }); f.root.submit('add-folder');
  assert.match(f.review(), /X:\/Extra/); assert.match(f.review(), /100 folders selected/);
});

test('Models provides Korean batch controls while English remains the default', async t => {
  const f = await setup(t, { language: 'ko' }); f.root.add('X:/Checkpoints');
  assert.match(f.review(), /폴더 1개 선택됨/); assert.match(f.review(), /폴더 1개 등록하고 검색/); assert.doesNotMatch(f.root.html, /models\.(?:selected|registerSelected|addToSelection)/);
  assert.doesNotMatch(f.root.html, /data-m-action="enable-all-civitai"/);
});

test('new model folder registration explains Civitai auto sync and can opt out before the batch', async t => {
  const f = await setup(t); f.root.add('X:/Checkpoints');
  assert.match(f.review(), /data-m-auto-sync checked/); assert.match(f.review(), /model identifiers and file hashes/); assert.match(f.review(), /Original model files are not uploaded/);
  f.root.emit('change', { dataset: { mAutoSync: '' }, checked: false }); assert.doesNotMatch(f.review(), /data-m-auto-sync checked/);
  f.root.click({ mAction: 'register-folders' }); await until(() => f.root.html.includes('1 registered · 0 failed'));
  assert.deepEqual(f.calls.find(call => call.path === '/api/model-sources/batch').body, { paths: ['X:/Checkpoints'], autoSync: false });
  assert.equal(f.calls.filter(call => call.path.startsWith('/api/civitai/source-sync')).length, 0);
});

test('an existing folder can enable or disable auto sync individually and remote controls never call the local pause API', async t => {
  const f = await setup(t); assert.match(f.root.html, /Civitai auto sync is off for this folder/); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  assert.doesNotMatch(f.root.html, /data-m-action="enable-all-civitai"|Enable auto sync for existing folders/);
  f.root.click({ mAction: 'manage-civitai' }); assert.equal(f.calls.filter(call => call.method === 'POST').length, 0);
  f.root.emit('change', { dataset: { mSyncSource: 'existing' }, checked: true }); await until(() => f.root.html.includes('Pause Civitai sync'));
  const enable = f.calls.find(call => call.method === 'POST');
  assert.equal(enable.path, '/api/civitai/source-sync/existing'); assert.deepEqual(enable.body, { action: 'enable' });
  assert.doesNotMatch(f.root.html, /data-m-action="pause-source"/);
  f.root.click({ mAction: 'pause-civitai-source', value: 'existing' }); await until(() => f.root.html.includes('Resume Civitai sync'));
  f.root.click({ mAction: 'resume-civitai-source', value: 'existing' }); await until(() => f.root.html.includes('Pause Civitai sync'));
  f.sources[0].civitaiSync.status = 'error'; f.sources[0].civitaiSync.failed = 1; await f.timer(1000);
  assert.match(f.root.html, /Retry Civitai sync/);
  f.root.click({ mAction: 'retry-civitai-source', value: 'existing' }); await until(() => f.root.html.includes('Pause Civitai sync'));
  f.root.emit('change', { dataset: { mSyncSource: 'existing' }, checked: false }); await until(() => f.root.html.includes('Civitai auto sync is off for this folder'));
  const posts = f.calls.filter(call => call.method === 'POST');
  assert.deepEqual(posts.map(call => call.body.action), ['enable', 'pause', 'resume', 'retry', 'disable']);
  assert.ok(posts.every(call => call.path === '/api/civitai/source-sync/existing'));
});

test('remote-only work polls completed local folders and publishes model metadata without dropping the cached cards', async t => {
  const models = [{ id: 'model', sourceId: 'existing', file: 'saved.safetensors', name: 'Saved local model', kind: 'LoRA', family: 'IL', availability: 'available', hasPreview: true }];
  const f = await setup(t, { models, sourceOverride: { civitaiAutoSync: true, progress: { status: 'complete', phase: 'complete', total: 3, indexed: 3 }, civitaiSync: { enabled: true, status: 'running', phase: 'hashing', current: 'saved.safetensors', total: 3, completed: 0, pending: 3, bytesDone: 1048576, bytesTotal: 2097152 } } });
  assert.match(f.root.html, /Saved local model/); assert.match(f.root.html, /Computing SHA-256/); assert.match(f.root.html, /1 MB \/ 2 MB/); assert.doesNotMatch(f.root.html, /data-m-action="pause-source"/);
  f.models[0].displayName = 'Civitai metadata title'; f.models[0].previewRevision = 'new-preview';
  Object.assign(f.sources[0].civitaiSync, { status: 'complete', phase: 'complete', completed: 3, pending: 0, matched: 2, noMatch: 1 });
  await f.timer(1000);
  assert.match(f.root.html, /Civitai metadata title/); assert.match(f.root.html, /\/api\/models\/model\/preview\?v=new-preview/); assert.match(f.root.html, /Civitai sync complete/); assert.match(f.root.html, /1 with no public match/);
  assert.equal(f.timers.size, 0, 'Finished remote work must stop polling an unwatched idle folder');
});

test('remote backoff keeps a slower poll and local pause does not hide the independent Civitai state', async t => {
  const f = await setup(t, { sourceOverride: { userPaused: true, progress: { status: 'paused', phase: 'preparing', total: 3, indexed: 3 }, civitaiAutoSync: true, civitaiSync: { enabled: true, status: 'waiting', phase: 'waiting', total: 3, completed: 1, pending: 2, retryAt: '2026-09-23T12:00:00Z', error: 'Rate limit reached' } } });
  assert.match(f.root.html, /Next retry:/); assert.match(f.root.html, /Civitai sync waiting/); assert.match(f.root.html, /data-m-action="resume-source"/); assert.match(f.root.html, /data-m-action="pause-civitai-source"/); assert.match(f.root.html, /data-m-action="retry-civitai-source"/);
  await f.timer(3000); assert.ok([...f.timers.values()].some(timer => timer.ms === 3000));
  f.root.click({ mAction: 'retry-civitai-source', value: 'existing' }); await until(() => f.root.html.includes('Civitai sync queued'));
  assert.deepEqual(f.calls.filter(call => call.method === 'POST').map(call => [call.path, call.body]), [['/api/civitai/source-sync/existing', { action: 'retry' }]]);
});

test('failed Civitai control leaves the existing folder state visible for retry', async t => {
  const f = await setup(t, { control: () => Response.json({ error: { message: 'Civitai worker unavailable' } }, { status: 503 }) });
  f.root.emit('change', { dataset: { mSyncSource: 'existing' }, checked: true }); await until(() => f.root.html.includes('Civitai worker unavailable'));
  assert.match(f.root.html, /Civitai auto sync is off for this folder/); assert.equal(f.toasts.length, 0); assert.equal(f.sources[0].civitaiAutoSync, undefined);
  const dialog = f.root.html.split('data-m-dialog="sources"')[1].split('</dialog>')[0];
  const commonError = dialog.indexOf('data-m-source-error');
  assert.ok(commonError >= 0 && commonError < dialog.search(/class="[^"]*\bfolder-manager-layout\b/), 'Folder action errors must stay above both independently scrolled panes');
  assert.equal((dialog.match(/Civitai worker unavailable/g) || []).length, 1);
});
