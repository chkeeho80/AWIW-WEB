import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { restoreVideoReferences, moveVideoReference, renderVideoReferenceInputs } from '../src/composer-video-references.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const tr = (key, values) => key + (values ? ':' + Object.values(values).join('|') : '');
const button = (action, label, options = {}) => `<button type="button" data-cv-action="${action}"${options.value === undefined ? '' : ` data-value="${esc(options.value)}"`}${options.disabled ? ' disabled' : ''}${options.accessibleLabel ? ` aria-label="${esc(options.accessibleLabel)}"` : ''}>${esc(label)}</button>`;
const choices = (key, label, values, selected) => `<label>${esc(label)}<select data-cv-field="${key}">${values.map(v => `<option value="${esc(v.value)}"${v.value === selected ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>`;
const source = (id, extra = {}) => ({ id, name: 'Image ' + id, width: 864, height: 480, url: `/api/comfy/environments/env-1/video/sources/${id}/file`, ...extra });
const documentFor = options => new JSDOM(renderVideoReferenceInputs({ draft: { mode: 'reference', referenceSourceIds: ['a', 'b'] }, sources: { a: source('a'), b: source('b') }, esc, tr, button, choices, ...options })).window.document;

test('reference restoration is opt-in and cannot add fields to ordinary FL/Wan/LTX drafts', () => {
  for (const value of [undefined, null, [], {}, { recipeId: 'minimax-h3', mode: 'image' }, { recipeId: 'wan22-i2v', sourceId: 'start', refImageSize: 'max' }]) assert.deepEqual(restoreVideoReferences(value), {});
  assert.deepEqual(restoreVideoReferences({ recipeId: 'minimax-h3-ref2va' }), { referenceSourceIds: [], refImageSize: 'match' });
  assert.deepEqual(restoreVideoReferences({ mode: 'reference', refImageSize: 'max', guideSourceId: 'guide-1' }), { referenceSourceIds: [], refImageSize: 'max', guideSourceId: 'guide-1' });
  assert.deepEqual(restoreVideoReferences({ referenceSourceIds: undefined, refImageSize: 'unknown', guideSourceId: '../bad' }), { referenceSourceIds: [], refImageSize: 'match' });
});

test('reference restoration keeps the first nine valid unique identities in order without mutating input', () => {
  const value = { mode: 'reference', referenceSourceIds: ['first', '../bad', 'second', 'first', '', null, 42, 'a/b', 'a?b', 'x'.repeat(201), ...Array.from({ length: 12 }, (_, i) => 'ref-' + i)], refImageSize: 'max' };
  const before = structuredClone(value), result = restoreVideoReferences(value);
  assert.deepEqual(result.referenceSourceIds, ['first', 'second', ...Array.from({ length: 7 }, (_, i) => 'ref-' + i)]);
  assert.deepEqual(value, before); assert.equal(result.refImageSize, 'max');
  result.referenceSourceIds.push('new'); assert.deepEqual(value, before);
});

test('reference movement is immutable, limited to adjacent positions and safe at boundaries', () => {
  const ids = Object.freeze(['a', 'b', 'c']);
  assert.deepEqual(moveVideoReference(ids, 1, -1), ['b', 'a', 'c']);
  assert.deepEqual(moveVideoReference(ids, 1, 1), ['a', 'c', 'b']);
  for (const [index, delta] of [[0, -1], [2, 1], [-1, 1], [3, -1], [1.5, 1], [1, 0], [1, 2], [1, '1']]) assert.deepEqual(moveVideoReference(ids, index, delta), ids);
  assert.deepEqual(ids, ['a', 'b', 'c']); assert.deepEqual(moveVideoReference(null, 0, 1), []);
});

test('reference rendering numbers image order, exposes dimensions and gives each row accessible controls', () => {
  const d = documentFor({ draft: { referenceSourceIds: ['b', 'a'], refImageSize: 'max' } });
  const rows = [...d.querySelectorAll('.cv-reference-row')];
  assert.deepEqual(rows.map(row => row.querySelector('strong').textContent), ['<Picture 1>', '<Picture 2>']);
  assert.deepEqual(rows.map(row => row.querySelector('img').alt), ['Image b', 'Image a']);
  assert.equal(rows[0].querySelector('small').textContent, '864 × 480');
  assert.equal(rows[0].querySelector('[data-cv-action="reference-up"]').disabled, true);
  assert.equal(rows[1].querySelector('[data-cv-action="reference-down"]').disabled, true);
  assert.equal(rows[0].querySelector('[data-cv-action="reference-down"]').dataset.value, '0');
  assert.equal(rows[1].querySelector('[data-cv-action="reference-remove"]').getAttribute('aria-label'), 'referenceRemove:2|Image a');
  assert.equal(d.querySelector('[data-cv-field="refImageSize"]').value, 'max');
  const upload = d.querySelector('[data-cv-upload="reference"]');
  assert.equal(upload.multiple, true); assert.equal(upload.accept, 'image/png,image/jpeg,image/webp,image/avif');
});

test('rendering escapes source names and errors and rejects external, unrelated or malformed image URLs', () => {
  for (const url of ['https://example.com/pic.png', '//evil.test/a', 'javascript:alert(1)', '/api/comfy/../other', '/api/comfy/environments/env/video/sources/b/file', '/api/comfy/environments/env/video/sources/a/file?redirect=https://evil.test', '/api/comfy/environments/env/video/sources/a/file\\evil']) {
    const d = documentFor({ draft: { referenceSourceIds: ['a'] }, sources: { a: source('a', { url, name: '"><script>bad()</script>' }) }, errors: { a: '<img src=x onerror=bad()>' }, error: '<svg onload=bad()>' });
    assert.equal(d.querySelectorAll('img,script,svg').length, 0);
    assert.equal(d.querySelector('.cv-reference-identity span').textContent, '"><script>bad()</script>');
    assert.equal(d.querySelectorAll('[onerror],[onload]').length, 0);
    assert.equal(d.querySelectorAll('[role="alert"]').length, 2);
  }
  assert.equal(documentFor({ sources: { a: source('other'), b: source('b') } }).querySelectorAll('img').length, 1);
});

test('missing source and inherited object properties remain removable without becoming unsafe media', () => {
  const d = documentFor({ draft: { referenceSourceIds: ['__proto__', 'missing'] }, sources: {} });
  assert.equal(d.querySelectorAll('img').length, 0);
  assert.equal(d.querySelectorAll('[data-cv-action="reference-remove"]').length, 2);
  assert.equal(d.querySelector('.cv-reference-identity span').textContent, 'referenceMissing');
});

test('reference limit disables additions while busy state also prevents row changes and sizing interaction', () => {
  const draft = { mode: 'reference', referenceSourceIds: Array.from({ length: 9 }, (_, i) => 'r' + i) };
  const full = documentFor({ draft });
  for (const action of ['choose-reference-asset', 'choose-reference-file']) assert.equal(full.querySelector(`[data-cv-action="${action}"]`).disabled, true);
  assert.equal(full.querySelector('[data-cv-upload]').disabled, true);
  assert.equal(full.querySelector('.cv-tag').textContent, 'referenceCount:9|9');
  assert.equal(full.querySelector('[data-cv-action="reference-remove"]').disabled, false);
  const busy = documentFor({ disabled: true });
  assert.ok([...busy.querySelectorAll('button')].every(button => button.disabled));
  assert.equal(busy.querySelector('.cv-reference-sizing').hasAttribute('inert'), true);
});
