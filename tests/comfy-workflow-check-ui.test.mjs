import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyWorkflowCheck } from '../src/comfy-workflow-check.js';
import { setLocale } from '../src/i18n.js';
const tick = async () => { for (let n = 0; n < 3; n++) await new Promise(done => setImmediate(done)); };
const report = { valid: false, nodeCount: 2, errors: [{ nodeId: '2', input: 'images', code: 'required_input_missing', message: 'Required <images> missing' }], warnings: [{ code: 'native_validation_not_run', message: 'Runtime checks remain' }] };
function setup(t, api = async () => report) {
  const dom = new JSDOM('<main></main>', { url: 'http://127.0.0.1:4173/' });
  const keys = ['window', 'document', 'AbortController', 'CustomEvent'], saved = new Map(keys.map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of keys) Object.defineProperty(globalThis, key, { configurable: true, value: dom.window[key] });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  setLocale('en'); const calls = [], notices = [], esc = text => String(text).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
  const check = createComfyWorkflowCheck({ esc, toast: text => notices.push(text), api: async (...args) => { calls.push(args); return api(...args); } });
  const host = document.querySelector('main'); check.mount(host, { environment: { id: 'one' } });
  t.after(() => { check.unmount(); setLocale('en'); dom.window.close(); for (const [key, value] of saved) value ? Object.defineProperty(globalThis, key, value) : delete globalThis[key]; });
  const node = name => document.querySelector(`[data-workflow-check-${name}]`);
  return { check, calls, notices, host, node, text(value) { node('json').value = value; node('json').dispatchEvent(new dom.window.Event('input')); }, file(value) { Object.defineProperty(node('file'), 'files', { configurable: true, value: [value] }); node('file').dispatchEvent(new dom.window.Event('change')); } };
}
test('explicit inspection renders escaped per-input errors, preserves the JSON and never submits or uploads', async t => {
  const f = setup(t); f.check.open(); assert.equal(document.querySelector('dialog').open, true); assert.equal(f.node('run').disabled, true);
  const json = '{"1":{"class_type":"Source","inputs":{}}}'; f.text(json); f.node('run').click(); await tick();
  assert.deepEqual(f.calls, [['/environments/one/validate-workflow', { workflow: JSON.parse(json) }]]);
  assert.equal(f.node('json').value, json); assert.match(f.node('result').textContent, /2 · images/);
  assert.match(f.node('result').textContent, /Required <images> missing/); assert.equal(f.node('result').querySelector('images'), null);
  assert.equal(f.node('result').querySelector('details').open, false);
  f.node('close').click(); assert.equal(document.querySelector('dialog'), null);
});
test('invalid and oversized JSON and oversized local files do not contact the server', async t => {
  const f = setup(t); f.check.open(); f.text('bad JSON'); f.node('run').click(); await tick(); assert.match(f.node('error').textContent, /valid JSON/);
  f.text('x'.repeat(3500001)); f.node('run').click(); await tick(); assert.match(f.node('error').textContent, /3.5 MB/);
  let reads = 0; f.file({ size: 3500001, text: async () => { reads++; return '{}'; } }); await tick();
  assert.equal(reads, 0); assert.equal(f.calls.length, 0);
});
test('a local JSON file is only read into the editor until Check is pressed', async t => {
  const f = setup(t); f.check.open(); f.file({ size: 20, text: async () => '{"file":"read only"}' }); await tick();
  assert.equal(f.node('json').value, '{"file":"read only"}'); assert.equal(f.calls.length, 0);
});
test('editing and closing invalidate late results and remount cannot display another environments result', async t => {
  let resolve; const f = setup(t, () => new Promise(done => { resolve = done; })); f.check.open(); f.text('{"old":{}}'); f.node('run').click();
  f.text('{"new":{}}'); resolve(report); await tick(); assert.equal(f.node('result').textContent, ''); assert.equal(f.node('run').disabled, false);
  f.node('run').click(); const oldResolve = resolve; f.check.unmount(); f.check.mount(f.host, { environment: { id: 'two' } }); f.check.open(); oldResolve(report); await tick();
  assert.equal(f.node('result').textContent, ''); assert.equal(f.node('json').value, ''); assert.equal(f.calls.length, 2);
});
test('a late file read does not overwrite later typed JSON and missing environment explains why the checker cannot open', async t => {
  let resolve; const f = setup(t); f.check.open(); f.file({ size: 20, text: () => new Promise(done => { resolve = done; }) });
  f.text('{"typed":{}}'); resolve('{"late":{}}'); await tick(); assert.equal(f.node('json').value, '{"typed":{}}');
  f.check.mount(f.host, { environment: null }); f.check.open(); assert.equal(document.querySelector('dialog'), null); assert.match(f.notices[0], /environment/);
});
