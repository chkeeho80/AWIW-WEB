import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createImageEditSourcePicker } from '../src/image-edit-source-picker.js';
import { setLocale } from '../src/i18n.js';

const image = (id, extra = {}) => ({ id, file: id + '.png', mediaType: 'image', format: 'png', availability: 'available', width: 640, height: 480,
  thumbnailUrl: `/api/gallery/images/${id}/thumbnail?v=abc`, ...extra });
const json = (value, status = 200) => new Response(JSON.stringify(value), { status });
async function until(check) { for (let n = 0; n < 100; n++) { if (check()) return; await pause(10); } assert.fail('Image source picker did not settle.'); }
function fixture(t, options = {}) {
  const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost:4173' }), root = dom.window.document.querySelector('#root');
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new dom.window.Event('close')); };
  const calls = [], chosen = [];
  const picker = createImageEditSourcePicker({ fetcher: async (url, init) => { calls.push({ url, init }); return options.fetcher ? options.fetcher(url, init) : json({ items: [image('one')], total: 1 }); },
    onChoose: options.onChoose || (value => { chosen.push(value); }) });
  picker.mount(root);
  const click = selector => { const node = root.querySelector(selector); assert.ok(node, selector); node.click(); };
  const file = (name = 'Photo.png', type = 'image/png', bytes = [137, 80, 78, 71]) => new dom.window.File([Uint8Array.from(bytes)], name, { type });
  function upload(value) { const input = root.querySelector('[data-ies-file]'); Object.defineProperty(input, 'files', { configurable: true, value: [value] }); input.dispatchEvent(new dom.window.Event('change', { bubbles: true })); }
  function drop(files) { const event = new dom.window.Event('drop', { bubbles: true, cancelable: true }); Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'], files } }); root.querySelector('[data-ies-drop]').dispatchEvent(event); return event; }
  t.after(() => { picker.unmount(); dom.window.close(); setLocale('en'); });
  return { picker, root, dom, calls, chosen, click, file, upload, drop };
}

test('asset picker sends only an available still-image identity and keeps remote thumbnails and markup out', async t => {
  const f = fixture(t, { fetcher: async () => json({ items: [image('one', { file: '<script>image</script>.png', thumbnailUrl: 'https://outside/private.png' }),
    image('missing', { availability: 'missing' }), image('video', { mediaType: 'video', format: 'mp4' }), image('gif', { format: 'gif' }), image('bad"id')], total: 5 }) });
  assert.equal(f.calls.length, 0, 'Landing does not request the library until it is opened.');
  f.click('[data-ies-action=assets]'); await until(() => f.root.querySelector('[data-ies-choose=one]'));
  const params = new URL(f.calls[0].url, 'http://local').searchParams;
  assert.equal(params.get('mediaType'), 'image'); assert.equal(params.get('limit'), '24'); assert.equal(params.get('offset'), '0');
  assert.equal(f.root.querySelectorAll('[data-ies-choose]').length, 1); assert.equal(f.root.querySelector('script'), null); assert.equal(f.root.querySelector('img'), null);
  f.click('[data-ies-choose=one]'); await until(() => f.root.querySelector('dialog') === null);
  assert.deepEqual(f.chosen, [{ assetId: 'one', name: '<script>image</script>.png' }]);
  assert.ok(f.calls.every(call => !call.init.method), 'Choosing an asset does not mutate or upload its original.');
});

test('asset search aborts obsolete requests, paginates on the server and ignores results after closing', async t => {
  let initialResolve, lateResolve;
  const f = fixture(t, { fetcher: async url => { const params = new URL(url, 'http://local').searchParams;
    if (!params.get('q')) return new Promise(resolve => initialResolve = resolve);
    if (params.get('q') === 'late') return new Promise(resolve => lateResolve = resolve);
    return json({ items: [image('found')], total: 30 }); } });
  const opener = f.root.querySelector('[data-ies-action=assets]'); opener.focus(); opener.click();
  const search = f.root.querySelector('[data-ies-search]'); search.value = 'boat'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await until(() => f.root.querySelector('[data-ies-choose=found]')); assert.equal(f.calls[0].init.signal.aborted, true);
  initialResolve(json({ items: [image('stale')], total: 1 })); await pause(20); assert.equal(f.root.querySelector('[data-ies-choose=stale]'), null);
  f.click('[data-ies-action=next]'); await until(() => new URL(f.calls.at(-1).url, 'http://local').searchParams.get('offset') === '24');
  await until(() => !f.root.querySelector('[data-ies-action=previous]').disabled); f.click('[data-ies-action=previous]');
  await until(() => new URL(f.calls.at(-1).url, 'http://local').searchParams.get('offset') === '0');
  search.value = 'late'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true })); await until(() => lateResolve);
  const cancel = new f.dom.window.Event('cancel', { cancelable: true }); f.root.querySelector('dialog').dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, true); assert.equal(f.dom.window.document.activeElement, opener);
  lateResolve(json({ items: [image('late')], total: 1 })); await pause(20); assert.equal(f.root.querySelector('dialog'), null);
});

test('asset loading and selection failures keep a concrete retry path', async t => {
  let reads = 0, selections = 0;
  const f = fixture(t, { fetcher: async () => ++reads === 1 ? json({ error: { message: 'Library offline.' } }, 503) : json({ items: [image('one')], total: 1 }),
    onChoose: async () => { if (++selections === 1) throw new Error('Original changed. Rescan its folder.'); return false; } });
  f.click('[data-ies-action=assets]'); await until(() => f.root.textContent.includes('Library offline.'));
  f.click('[data-ies-action=retry]'); await until(() => f.root.querySelector('[data-ies-choose=one]'));
  f.click('[data-ies-choose=one]'); await until(() => f.root.textContent.includes('Original changed.'));
  assert.equal(f.root.querySelector('[data-ies-choose=one]').disabled, false);
  f.click('[data-ies-choose=one]'); await until(() => f.root.textContent.includes('could not be opened'));
  assert.equal(selections, 2); assert.ok(f.root.querySelector('dialog').open);
});

test('cancelled source replacement keeps the asset picker open without an error and unchanged busy updates preserve focus', async t => {
  let selected = false;
  const f = fixture(t, { onChoose: async () => { selected = true; return null; } });
  f.click('[data-ies-action=assets]'); await until(() => f.root.querySelector('[data-ies-choose=one]'));
  const button = f.root.querySelector('[data-ies-choose=one]'); button.focus();
  f.picker.setBusy(false); f.picker.setBusy(false);
  assert.equal(f.root.querySelector('[data-ies-choose=one]'), button); assert.equal(f.dom.window.document.activeElement, button);
  button.click(); await until(() => selected && !f.root.querySelector('[data-ies-choose=one]').disabled);
  assert.ok(f.root.querySelector('dialog').open); assert.equal(f.root.querySelector('[data-ies-asset-error]').hidden, true);
  assert.equal(f.root.querySelector('[data-ies-error]').hidden, true);
});

test('local file input and drop share original import handling, including an extension-only image', async t => {
  const f = fixture(t);
  f.upload(f.file('Local photo.png')); await until(() => f.chosen.length === 1);
  assert.deepEqual(f.chosen[0], { imageDataUrl: 'data:image/png;base64,iVBORw==', name: 'Local photo.png' });
  const drop = f.drop([f.file('downloaded.webp', '', [82, 73, 70, 70])]); assert.equal(drop.defaultPrevented, true);
  await until(() => f.chosen.length === 2);
  assert.deepEqual(f.chosen[1], { imageDataUrl: 'data:image/webp;base64,UklGRg==', name: 'downloaded.webp' });
  assert.equal(f.calls.length, 0, 'File import hands bytes to the shared editor without invoking generation.');
});

test('invalid, oversized, empty and multiple files never reach the editor, and busy blocks replacement', async t => {
  const f = fixture(t);
  f.upload(f.file('vector.svg', 'image/svg+xml')); assert.match(f.root.textContent, /Choose a PNG/);
  const large = f.file(); Object.defineProperty(large, 'size', { value: 10 * 1024 * 1024 + 1 }); f.upload(large); assert.match(f.root.textContent, /up to 10 MiB/);
  f.upload(f.file('empty.png', 'image/png', [])); assert.match(f.root.textContent, /file is empty/);
  f.drop([f.file(), f.file()]); assert.match(f.root.textContent, /one image at a time/); assert.equal(f.chosen.length, 0);
  f.picker.setBusy(true); assert.equal(f.root.querySelector('[data-ies-action=file]').disabled, true); assert.equal(f.picker.openAssets(), false);
  f.drop([f.file()]); await pause(20); assert.equal(f.chosen.length, 0);
  f.picker.setBusy(false); f.drop([f.file()]); await until(() => f.chosen.length === 1);
});

test('malformed FileReader output is rejected and unmount aborts an in-flight file read', async t => {
  const f = fixture(t); let reader;
  f.dom.window.FileReader = class { constructor() { reader = this; } readAsDataURL() {} abort() { this.onabort?.(); } };
  f.upload(f.file()); assert.equal(f.root.querySelector('[data-ies-action=file]').disabled, true);
  reader.result = 'https://external/image.png'; reader.onload(); await until(() => f.root.textContent.includes('could not be read'));
  assert.equal(f.chosen.length, 0);
  let aborted = false; f.upload(f.file()); const late = reader; late.abort = () => { aborted = true; late.onabort(); };
  f.picker.unmount(); assert.equal(aborted, true); late.result = 'data:image/png;base64,iVBORw=='; late.onload(); await pause(20); assert.equal(f.chosen.length, 0);
  f.picker.mount(f.root); assert.equal(f.root.querySelector('[data-ies-action=file]').disabled, false);
});

test('canceling an older file read suppresses its late completion without resetting a newer read or asset dialog', async t => {
  const f = fixture(t), readers = [];
  f.dom.window.FileReader = class {
    constructor() { readers.push(this); }
    readAsDataURL() {}
    abort() { this.aborted = true; }
  };
  f.click('[data-ies-action=assets]'); await until(() => f.root.querySelector('[data-ies-choose=one]'));
  const modal = f.root.querySelector('dialog'), card = f.root.querySelector('[data-ies-choose=one]');
  f.upload(f.file('A.png')); assert.equal(f.picker.cancelPendingRead(), true); assert.equal(readers[0].aborted, true);
  assert.equal(f.root.querySelector('dialog'), modal); assert.equal(f.root.querySelector('[data-ies-choose=one]'), card);
  assert.equal(f.calls[0].init.signal.aborted, false); assert.equal(f.picker.cancelPendingRead(), false);
  f.upload(f.file('B.png')); readers[0].result = 'data:image/png;base64,iVBORw=='; readers[0].onload(); await pause(20);
  assert.equal(f.chosen.length, 0); assert.equal(f.root.querySelector('[data-ies-action=file]').disabled, true);
  readers[1].result = 'data:image/png;base64,iVBORw=='; readers[1].onload(); await until(() => f.chosen.length === 1);
  assert.deepEqual(f.chosen[0], { imageDataUrl: 'data:image/png;base64,iVBORw==', name: 'B.png' });
});

test('empty, unavailable page and Korean landing have accurate source guidance', async t => {
  setLocale('ko'); const f = fixture(t, { fetcher: async url => {
    const params = new URL(url, 'http://local').searchParams;
    return params.get('q') ? json({ items: [image('missing', { availability: 'missing' })], total: 1 }) : json({ items: [], total: 0 }); } });
  assert.match(f.root.textContent, /편집할 이미지를 선택하세요/); f.click('[data-ies-action=assets]');
  await until(() => f.root.textContent.includes('자산 → 이미지에서 폴더를 추가'));
  const search = f.root.querySelector('[data-ies-search]'); search.value = 'absent'; search.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  await until(() => f.root.textContent.includes('이 페이지에는 편집할 수 있는 이미지가 없어요'));
  assert.equal(f.root.querySelector('[data-ies-choose]'), null);
});
