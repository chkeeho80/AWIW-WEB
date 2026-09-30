import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { setTimeout as pause } from 'node:timers/promises';
import { createComposerLoraPicker } from '../src/composer-lora-picker.js';

const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
const asset = (id = 'asset-a') => ({ id, displayName: 'Handmade paper', name: 'paper', file: '4f671.safetensors', fileRevision: 'revision-a', folder: 'Styles', base: 'SDXL', hasPreview: true, previewRevision: 'rev-2', availability: 'available' });
const mapping = (modelId = 'asset-a', environmentId = 'env-a') => ({ modelId, environmentId, verified: true, fileRevision: 'revision-a', lora: { name: 'styles/paper.safetensors', trainedWords: ['paper texture'] } });
async function until(check) { for (let i = 0; i < 150; i++) { if (check()) return; await pause(10); } assert.fail('LoRA picker did not settle'); }
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
function fixture(t, { fetchOverride, selected = [], files = ['styles/paper.safetensors'] } = {}) {
  const dom = new JSDOM('<button id="opener">Choose LoRAs</button><div id="slot"></div>', { url: 'http://localhost:4173' });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  const document = dom.window.document, host = document.querySelector('#slot'), calls = [], additions = [];
  const fetcher = async (url, options = {}) => {
    calls.push({ url, body: options.body ? JSON.parse(options.body) : undefined, signal: options.signal });
    if (fetchOverride) { const result = await fetchOverride(url, options); if (result) return result; }
    if (url.startsWith('/api/models?')) return json({ items: [asset()], total: 1 });
    if (url.endsWith('/lora-transfer')) return json(mapping());
    throw new Error('Unexpected LoRA picker request: ' + url);
  };
  const picker = createComposerLoraPicker({ fetcher, getSelectedNames: () => selected, onAdd: value => { additions.push(value); selected.push(value.name); } });
  document.querySelector('#opener').focus();
  picker.open({ host, environmentId: 'env-a', files });
  t.after(() => { picker.unmount(); dom.window.close(); });
  const click = (action, value) => {
    const control = [...host.querySelectorAll(`[data-clp-action="${action}"]`)].find(el => value === undefined || el.dataset.value === value);
    assert.ok(control, action + ': ' + value); control.click();
  };
  const search = value => { const input = host.querySelector('[data-clp-search]'); input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const tab = name => host.querySelector(`[data-clp-tab="${name}"]`).click();
  return { picker, dom, document, host, files, calls, additions, selected, click, search, tab };
}

test('asset selection verifies the exact environment file and preserves human labels without adding trigger words', async t => {
  const verification = deferred();
  const f = fixture(t, { fetchOverride: url => url.endsWith('/lora-transfer') ? verification.promise : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  const query = new URL(f.calls[0].url, 'http://localhost').searchParams;
  assert.equal(query.get('group'), 'loras'); assert.equal(query.get('status'), 'available'); assert.equal(query.get('scope'), 'models'); assert.equal(query.get('limit'), '24');
  assert.equal(f.host.querySelector('.clp-thumb img').getAttribute('src'), '/api/models/asset-a/preview?v=rev-2');
  assert.match(f.host.textContent, /Handmade paper/); assert.match(f.host.textContent, /SDXL/);
  f.click('add-asset', 'asset-a'); await until(() => f.calls.some(call => call.url.endsWith('/lora-transfer')));
  assert.deepEqual(f.calls.at(-1).body, { modelId: 'asset-a', fileRevision: 'revision-a' }); assert.equal(f.additions.length, 0);
  verification.resolve(json(mapping()));
  await until(() => f.additions.length === 1 && f.host.querySelector('[data-clp-action="add-asset"]').textContent === 'Added');
  assert.deepEqual(f.additions[0], { name: 'styles/paper.safetensors', strengthModel: 1, strengthClip: 1, modelId: 'asset-a', displayName: 'Handmade paper', previewUrl: '/api/models/asset-a/preview?v=rev-2', version: '', base: 'SDXL', triggerWords: ['paper texture'] });
  assert.equal(f.host.querySelector('dialog').open, true);
  f.tab('files'); f.click('add-file', 'styles/paper.safetensors'); assert.equal(f.additions.length, 1);
  assert.equal(f.host.querySelector('[data-clp-action="add-file"]').disabled, true);
});

test('an asset matching an already selected execution name is verified then marked Added without duplicating', async t => {
  const f = fixture(t, { selected: ['styles\\paper.safetensors'] });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => f.host.querySelector('[data-clp-action="add-asset"]').textContent === 'Added');
  assert.equal(f.additions.length, 0); assert.equal(f.calls.filter(call => call.url.endsWith('/lora-transfer')).length, 1);
  assert.match(f.host.querySelector('[data-clp-status]').textContent, /already added/);
});

test('asset thumbnails use saved same-origin media proxies without loading an external provider URL', async t => {
  const poster = '/api/civitai/media/be63ac861112c38822fc1ad44b9ccdb11d5af219a16000de2cad10c3a37733a9';
  const f = fixture(t, { fetchOverride: url => url.startsWith('/api/models?') ? json({ items: [
    { ...asset('cached'), hasPreview: false, remotePreview: poster, remoteMedia: { type: 'image', posterUrl: poster } },
    { ...asset('external'), hasPreview: false, remotePreview: 'https://example.com/private-preview.png' },
  ], total: 2 }) : null });
  await until(() => f.host.querySelectorAll('[data-clp-action="add-asset"]').length === 2);
  assert.deepEqual([...f.host.querySelectorAll('.clp-thumb img')].map(image => image.getAttribute('src')), [poster]);
});

test('a transfer for a different local file or environment is rejected and unavailable files show the server error', async t => {
  let unavailable = false;
  const f = fixture(t, { fetchOverride: url => url.endsWith('/lora-transfer') ? unavailable ? json({ error: { message: 'The exact local file is not available in this environment.' } }, 409) : json(mapping('different-asset', 'env-a')) : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => !f.host.querySelector('[data-clp-error]').hidden);
  assert.match(f.host.querySelector('[data-clp-error]').textContent, /could not verify this exact local LoRA/); assert.equal(f.additions.length, 0);
  unavailable = true; f.click('add-asset', 'asset-a'); await until(() => f.host.querySelector('[data-clp-error]').textContent.includes('not available'));
  assert.equal(f.additions.length, 0); assert.equal(f.host.querySelector('[data-clp-action="add-asset"]').disabled, false);
});

test('reopening for a different environment aborts verification and ignores a late successful response', async t => {
  const verification = deferred();
  const f = fixture(t, { fetchOverride: url => url.endsWith('/lora-transfer') ? verification.promise : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => f.calls.some(call => call.url.endsWith('/lora-transfer')));
  const oldRequest = f.calls.at(-1);
  f.picker.open({ host: f.host, environmentId: 'env-b', files: ['other.safetensors'] });
  assert.equal(oldRequest.signal.aborted, true);
  verification.resolve(json(mapping())); await pause(30);
  assert.equal(f.additions.length, 0); assert.equal(f.host.querySelectorAll('dialog').length, 1);
  f.tab('files'); assert.match(f.host.textContent, /other.safetensors/); assert.doesNotMatch(f.host.textContent, /paper.safetensors/);
});

test('asset search is paged and a late listing cannot replace a newer query', async t => {
  const firstPage = deferred(); let first = true;
  const f = fixture(t, { fetchOverride: url => {
    if (!url.startsWith('/api/models?')) return null;
    if (first) { first = false; return firstPage.promise; }
    const params = new URL(url, 'http://localhost').searchParams;
    return json({ items: [{ ...asset('result-' + params.get('offset')), displayName: 'New search result' }], total: 30 });
  } });
  await until(() => f.calls.length === 1); const oldRequest = f.calls[0];
  f.search('new title'); await until(() => f.calls.length === 2 && f.host.textContent.includes('New search result'));
  assert.equal(oldRequest.signal.aborted, true);
  assert.equal(new URL(f.calls[1].url, 'http://localhost').searchParams.get('q'), 'new title');
  firstPage.resolve(json({ items: [{ ...asset('stale'), displayName: 'Stale result' }], total: 1 })); await pause(20);
  assert.doesNotMatch(f.host.textContent, /Stale result/);
  f.click('next'); await until(() => f.calls.length === 3 && f.host.querySelector('[data-value="result-24"]'));
  assert.equal(new URL(f.calls[2].url, 'http://localhost').searchParams.get('offset'), '24');
});

test('installed files are searchable by folder, paged at forty, and can be added without asset matching', async t => {
  const files = Array.from({ length: 45 }, (_, index) => `styles/paper-${String(index).padStart(2, '0')}.safetensors`);
  files.push('portraits/ink.safetensors');
  const f = fixture(t, { files }); f.tab('files');
  assert.equal(f.host.querySelectorAll('[data-clp-action="add-file"]').length, 40); assert.equal(f.host.querySelector('select'), null);
  f.click('next'); assert.equal(f.host.querySelectorAll('[data-clp-action="add-file"]').length, 6);
  f.search('portraits'); assert.equal(f.host.querySelectorAll('[data-clp-action="add-file"]').length, 1);
  f.click('add-file', 'portraits/ink.safetensors'); await until(() => f.host.querySelector('[data-clp-action="add-file"]').textContent === 'Added');
  assert.deepEqual(f.additions, [{ name: 'portraits/ink.safetensors', strengthModel: 1, strengthClip: 1 }]);
  assert.equal(f.calls.some(call => call.url.endsWith('/lora-transfer')), false); assert.equal(f.host.querySelector('dialog').open, true);
});

test('Escape closes and aborts pending requests while restoring focus to the opener', async t => {
  const listing = deferred();
  const f = fixture(t, { fetchOverride: () => listing.promise });
  await until(() => f.calls.length === 1);
  const cancel = new f.dom.window.Event('cancel', { cancelable: true });
  f.host.querySelector('dialog').dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true); assert.equal(f.calls[0].signal.aborted, true); assert.equal(f.host.querySelector('dialog'), null);
  assert.equal(f.document.activeElement.id, 'opener');
  listing.resolve(json({ items: [asset()], total: 1 })); await pause(20); assert.equal(f.host.childElementCount, 0);
});

test('closing after the caller repaints uses its focus-return callback for the replacement opener', async t => {
  const f = fixture(t); f.picker.close();
  f.picker.open({ host: f.host, environmentId: 'env-a', files: f.files, focusReturn: () => f.document.querySelector('#replacement').focus() });
  const replacement = f.document.createElement('button'); replacement.id = 'replacement'; replacement.textContent = 'Choose LoRAs';
  f.document.querySelector('#opener').replaceWith(replacement);
  f.picker.close(); assert.equal(f.document.activeElement.id, 'replacement');
});

test('picker hands off cached selected-version trigger words only after exact file revision verification', async t => {
  const verification = deferred();
  const f = fixture(t, { fetchOverride: url => url.startsWith('/api/models?') ? json({ items: [{ ...asset(), fileRevision: 'cached-file-v3', triggerWords: ['old local phrase'], metadataSummary: { version: 'v3', source: 'civitai', triggerWords: [' cached phrase ', 'CACHED PHRASE', 'paint, brush'] } }], total: 1 }) : url.endsWith('/lora-transfer') ? verification.promise : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => f.calls.some(call => call.url.endsWith('/lora-transfer')));
  assert.deepEqual(f.calls.at(-1).body, { modelId: 'asset-a', fileRevision: 'cached-file-v3' });
  assert.equal(f.additions.length, 0);
  verification.resolve(json({ ...mapping(), fileRevision: 'cached-file-v3', lora: { name: 'styles/paper.safetensors', trainedWords: [] } }));
  await until(() => f.additions.length === 1);
  assert.equal(f.additions[0].version, 'v3'); assert.deepEqual(f.additions[0].triggerWords, ['cached phrase', 'paint, brush']);
  assert.equal(Object.hasOwn(f.additions[0], 'prompt'), false); assert.equal(Object.hasOwn(f.additions[0], 'trainedWords'), false);
  assert.equal(f.calls.length, 2);
});

test('picker refuses stale list metadata when verification returns a different file revision', async t => {
  const f = fixture(t, { fetchOverride: url => url.endsWith('/lora-transfer') ? json({ ...mapping(), fileRevision: 'new-file-revision' }) : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => !f.host.querySelector('[data-clp-error]').hidden);
  assert.equal(f.additions.length, 0); assert.match(f.host.querySelector('[data-clp-error]').textContent, /could not verify this exact local LoRA/);
  assert.equal(f.host.querySelector('[data-clp-action="add-asset"]').disabled, false);
});

test('picker refuses an unversioned list asset instead of attaching unchecked trigger metadata', async t => {
  const f = fixture(t, { fetchOverride: url => url.startsWith('/api/models?') ? json({ items: [{ ...asset(), fileRevision: undefined, triggerWords: ['unverified'] }], total: 1 }) : null });
  await until(() => f.host.querySelector('[data-clp-action="add-asset"]'));
  f.click('add-asset', 'asset-a'); await until(() => !f.host.querySelector('[data-clp-error]').hidden);
  assert.equal(f.additions.length, 0); assert.equal(f.calls.some(call => call.url.endsWith('/lora-transfer')), false);
});
