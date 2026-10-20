import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createModels } from '../src/models.js';
import { setLocale } from '../src/i18n.js';

async function until(predicate) {
  for (let i = 0; i < 150 && !predicate(); i++) await tick();
  assert.ok(predicate(), 'The model summary interaction did not settle.');
}

const classes = () => ({ add() {}, remove() {}, toggle() {}, contains: name => name === 'reduce-motion' });
class Surface {
  html = ''; isConnected = true; listeners = new Map(); classList = classes();
  set innerHTML(value) { this.html = value; }
  get innerHTML() { return this.html; }
  contains() { return true; }
  querySelector() { return null; }
  querySelectorAll() { return []; }
  addEventListener(name, fn, { signal } = {}) {
    const listeners = this.listeners.get(name) || new Set();
    listeners.add(fn); this.listeners.set(name, listeners);
    signal?.addEventListener('abort', () => listeners.delete(fn), { once: true });
  }
  click(dataset) {
    const button = { dataset, disabled: false, hasAttribute: () => false, closest: () => button, querySelector: () => null, focus() {} };
    for (const fn of this.listeners.get('click') || []) fn({ target: button, preventDefault() {} });
  }
}

async function fixture(t) {
  const names = ['fetch', 'document', 'window', 'navigator', 'setTimeout', 'clearTimeout'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const root = new Surface(), calls = [], dialogs = [], prompts = [], loras = [], copies = [], timers = new Map();
  let serial = 0, holdDetail = false, releaseDetail;
  const source = { id: 'source', name: 'Local models', path: 'X:/Models', status: 'ready', watchEnabled: true, modelCount: 2 };
  // Deliberately no metadata, hashes, Civitai version, triggers or provenance
  // in these list records: detail must be obtained through the detail endpoint.
  const items = [
    { id: 'video-model', sourceId: 'source', name: 'Original filename', displayName: 'Video cover LoRA', file: 'video.safetensors', path: 'X:/Models/video.safetensors', folder: 'Styles', sizeBytes: 4096, modifiedAt: '2026-09-29T00:00:00Z', availability: 'available', group: 'loras', kind: 'LoRA', family: 'IL', base: 'Illustrious', hasPreview: false, previewRevision: 'remote-v1', remotePreview: '/api/civitai/media/poster', remotePreviewSource: 'civitai', remoteMedia: { type: 'video', videoUrl: '/api/civitai/media/clip', posterUrl: '/api/civitai/media/poster', width: 320, height: 480 }, metadataSummary: { version: 'Version one' }, refreshState: 'refreshing', sourceStatus: 'ready', hashStatus: 'ready' },
    { id: 'missing-model', sourceId: 'source', name: 'Missing model', file: 'missing.safetensors', path: 'X:/Models/missing.safetensors', folder: 'Archived', sizeBytes: 8192, modifiedAt: '2026-09-28T00:00:00Z', availability: 'missing', group: 'loras', kind: 'LoRA', family: 'IL', base: 'Illustrious', hasPreview: false, refreshState: 'stale', sourceStatus: 'ready', hashStatus: 'ready' },
  ];
  const digest = 'a'.repeat(64);
  const full = () => ({
    ...items[0], format: 'safetensors', refreshState: 'current',
    metadata: { ss_network_dim: '16', caption: 'Full embedded metadata' },
    metadataSummary: { version: 'Version one', creator: 'Detail creator', description: 'Full detail description', tags: ['detail-tag'] },
    triggerWords: ['first trigger', 'second trigger'], hash: digest, hashProfileVersion: 2,
    hashes: [{ algorithm: 'SHA-256', digest, status: 'ready' }],
    declaredHashes: [{ algorithm: 'AutoV2', digest: '1234567890', file: 'video.safetensors' }],
    provenancePrimary: { provider: 'civarchive', verified: true },
    civitai: { status: 'matched', fileId: 56, version: { id: 34, modelId: 12, name: 'Version one', baseModel: 'Illustrious', creator: 'Detail creator', images: [{ type: 'image', previewUrl: '/api/civitai/media/detail-example' }] } },
  });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: {
    activeElement: null, documentElement: { lang: 'en' }, body: { classList: classes(), append: dialog => dialogs.push(dialog) },
    createElement: tag => ({ tagName: tag.toUpperCase(), innerHTML: '', setAttribute() {}, addEventListener() {}, querySelector: () => ({ focus() {} }), showModal() {}, close() {}, remove() {} }),
  } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { dispatchEvent() {}, addEventListener() {}, scrollX: 0, scrollY: 0, scrollTo() {} } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { writeText: async value => copies.push(value) } } });
  globalThis.setTimeout = (fn, ms) => { const id = ++serial; timers.set(id, { fn, ms }); return id; };
  globalThis.clearTimeout = id => timers.delete(id);
  globalThis.fetch = async (url, options = {}) => {
    const parsed = new URL(url, 'http://localhost'), method = options.method || 'GET';
    calls.push({ path: parsed.pathname, query: parsed.searchParams, method });
    assert.equal(method, 'GET', 'Reading summaries and reviewing actions never mutates an asset.');
    if (parsed.pathname === '/api/model-assets/sources') {
      assert.equal(parsed.searchParams.get('purpose'), 'all');
      assert.equal(parsed.searchParams.get('scope'), null);
      return Response.json({ items: [source] });
    }
    if (parsed.pathname === '/api/model-assets') {
      assert.equal(parsed.searchParams.get('view'), 'summary');
      assert.equal(parsed.searchParams.get('purpose'), 'all');
      assert.equal(parsed.searchParams.get('scope'), 'all');
      return Response.json({ items, total: 2, facets: { total: 2, groups: [{ id: 'loras', count: 2 }], statuses: [{ id: 'available', count: 1 }, { id: 'missing', count: 1 }], familyGroups: [{ group: 'loras', family: 'IL', count: 2 }] } });
    }
    if (parsed.pathname === '/api/model-assets/video-model') {
      if (holdDetail) await new Promise(resolve => { releaseDetail = resolve; });
      return Response.json(full());
    }
    if (parsed.pathname === '/api/models/video-model/related-images') return Response.json({ items: [], total: 0 });
    if (parsed.pathname === '/api/asset-provenance/models/video-model') return Response.json({ asset: { id: 'video-model', sha256: digest, primarySourceId: 'official' }, sources: [{ id: 'official', provider: 'huggingface', verified: true, sha256: digest, status: 'available', metadata: { name: 'Verified official source', description: 'Saved source description' } }] });
    assert.fail('Unexpected summary UI request ' + url);
  };
  setLocale('en');
  const ui = createModels({ openPrompt: value => prompts.push(value), openLora: value => loras.push(value) });
  root.innerHTML = ui.render(); ui.mount(root);
  t.after(() => {
    ui.unmount(); delete globalThis.window; setLocale('en');
    for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name];
  });
  await until(() => root.html.includes('Video cover LoRA'));
  return { root, ui, calls, dialogs, prompts, loras, copies, items, source, timers, digest,
    holdDetail() { holdDetail = true; },
    async releaseDetail() { await until(() => !!releaseDetail); holdDetail = false; releaseDetail(); await tick(); },
    async poll() { const entry = [...timers].find(([, timer]) => timer.ms === 3000); assert.ok(entry, 'Watched folders schedule a quiet refresh.'); timers.delete(entry[0]); await entry[1].fn(); await tick(); },
  };
}

test('summary list retains video posters, warnings, list facts and batch-delete target paths', async t => {
  const f = await fixture(t);
  assert.match(f.root.html, /data-video-src="\/api\/civitai\/media\/clip"/);
  assert.match(f.root.html, /preload="none"/);
  assert.doesNotMatch(f.root.html, /<video[^>]*\ssrc=/, 'Browsing does not immediately load the video.');
  assert.match(f.root.html, /Version one/);
  assert.match(f.root.html, /model-warning-badge">Updating · saved preview/);
  f.root.click({ mView: 'list' });
  assert.match(f.root.html, /Styles/); assert.match(f.root.html, /4 KB/); assert.match(f.root.html, /Archived/);
  f.root.click({ mAction: 'selection-mode' }); f.root.click({ mAction: 'select-loaded' });
  assert.match(f.root.html, /data-m-action="batch-delete"[^>]*disabled/);
  f.root.click({ mSelect: 'missing-model' });
  assert.doesNotMatch(f.root.html, /data-m-action="batch-delete"[^>]*disabled/);
  f.root.click({ mAction: 'batch-delete' });
  assert.match(f.dialogs.at(-1).innerHTML, /X:\/Models\/video\.safetensors/);
  assert.ok(f.calls.every(call => ['/api/model-assets/sources', '/api/model-assets'].includes(call.path)));
});

test('skinny list opens full detail and preserves examples, triggers, metadata, hashes, provenance and LoRA handoff', async t => {
  const f = await fixture(t); f.holdDetail();
  const opening = f.ui.open('video-model', { history: false, navigate: false });
  assert.match(f.root.html, /Video cover LoRA/);
  assert.doesNotMatch(f.root.html, /Full detail description/);
  await f.releaseDetail(); await opening;
  assert.match(f.root.html, /Full detail description/); assert.match(f.root.html, /Detail creator/);
  assert.match(f.root.html, /Shared model\/version listing/); assert.match(f.root.html, /detail-example/);
  f.root.click({ mAction: 'triggers' });
  assert.deepEqual(f.prompts[0].sourceReference, { type: 'model', id: 'video-model' });
  assert.equal(f.prompts[0].positive, 'first trigger, second trigger');
  f.root.click({ mAction: 'send-lora' });
  assert.deepEqual(f.loras[0], { modelId: 'video-model', name: 'Video cover LoRA', file: 'video.safetensors' });
  f.root.click({ mAction: 'detail-tab', value: 'metadata' });
  assert.match(f.root.html, /Full embedded metadata/); assert.match(f.root.html, /ss_network_dim/);
  f.root.click({ mAction: 'detail-tab', value: 'file' });
  assert.match(f.root.html, new RegExp(f.digest)); assert.match(f.root.html, /1234567890/);
  f.root.click({ mAction: 'copy-computed-hash', value: '0' }); await tick();
  assert.deepEqual(f.copies, [f.digest]);
  assert.equal(f.calls.filter(call => call.path.includes('/asset-provenance/')).length, 0);
  f.root.click({ mAction: 'detail-tab', value: 'sources' });
  await until(() => f.root.html.includes('Verified official source'));
  assert.match(f.root.html, /SHA-256 match/); assert.match(f.root.html, /Saved source description/);
  assert.equal(f.calls.filter(call => call.path === '/api/model-assets/video-model').length, 1);
  assert.ok(f.calls.every(call => call.method === 'GET'));
});

test('quiet summary refresh updates list state without replacing full detail with the smaller projection', async t => {
  const f = await fixture(t); await f.ui.open('video-model', { history: false, navigate: false });
  assert.match(f.root.html, /Full detail description/);
  f.items[0].displayName = 'Refreshed model title'; f.items[0].previewRevision = 'remote-v2';
  f.source.status = 'error'; f.source.error = 'Folder temporarily offline';
  await f.poll();
  assert.match(f.root.html, /Refreshed model title/); assert.match(f.root.html, /Full detail description/);
  assert.match(f.root.html, /first trigger/); assert.match(f.root.html, /Folder temporarily offline/);
  const before = f.calls.filter(call => call.path === '/api/model-assets').length;
  await f.ui.closeDetail({ history: false });
  assert.equal(f.calls.filter(call => call.path === '/api/model-assets').length, before);
  assert.match(f.root.html, /Refreshed model title/); assert.match(f.root.html, /2 \/ 2 models loaded/);
});
