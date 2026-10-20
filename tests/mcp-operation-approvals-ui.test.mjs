import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountMcpOperationApprovals } from '../src/mcp-operation-approvals.js';

const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)); };
test('owner UI shows actual reviewed target, never approves on open/close and sends only explicit exact digest', async t => {
  const dom = new JSDOM('<div class="header-trailing"></div>', { url: 'http://127.0.0.1:4173', pretendToBeVisual: true });
  const doc = dom.window.document;
  doc.defaultView.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  doc.defaultView.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const requests = [], item = { id: '019a021b-65db-7000-8000-111111111111', digest: 'a'.repeat(64),
    title: 'Delete test only', toolName: 'awiw_fixture_remove', connectionLabel: 'Fixture', expiresAt: '2026-10-19T14:00:00Z',
    arguments: { target: '<script>not code</script>' }, review: { destination: 'exact reviewed fixture folder' } };
  const ui = mountMcpOperationApprovals({ doc, intervalMs: 100000, fetchImpl: async (path, options) => {
    requests.push({ path, options }); return { ok: true, json: async () => options ? { status: 'running' } : { items: [item] } };
  } });
  t.after(() => { ui.dispose(); dom.window.close(); });
  await settle(); doc.getElementById('mcp-operation-requests').click();
  assert.equal(doc.querySelector('dialog').open, true);
  assert.ok(doc.querySelector('dialog').textContent.includes('exact reviewed fixture folder'));
  assert.ok(doc.querySelector('dialog').textContent.includes('<script>not code</script>'));
  assert.equal(doc.querySelector('dialog script'), null); assert.equal(requests.filter(value => value.options).length, 0);
  doc.querySelector('[data-close]').click(); assert.equal(requests.filter(value => value.options).length, 0);
  doc.getElementById('mcp-operation-requests').click(); doc.querySelector('[data-decide="approve"]').click(); await settle();
  const writes = requests.filter(value => value.options); assert.equal(writes.length, 1);
  assert.equal(writes[0].path, '/api/mcp/operations/' + item.id + '/approve');
  assert.deepEqual(JSON.parse(writes[0].options.body), { digest: item.digest });
});

test('an empty pending queue still exposes recovery-required storage and never offers execution', async t => {
  const dom = new JSDOM('<div class="header-trailing"></div>', { url: 'http://127.0.0.1:4173', pretendToBeVisual: true });
  const doc = dom.window.document;
  doc.defaultView.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  doc.defaultView.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const writes = [];
  const ui = mountMcpOperationApprovals({ doc, intervalMs: 100000, fetchImpl: async (path, options) => {
    if (options) writes.push(path);
    return { ok: true, json: async () => ({ items: [], storage: {
      state: 'recovery-required', mutationsAllowed: false, reason: '<script>private failure text</script>',
    } }) };
  } });
  t.after(() => { ui.dispose(); dom.window.close(); });
  await settle();
  const button = doc.getElementById('mcp-operation-requests');
  assert.equal(button.hidden, false);
  assert.match(button.textContent, /attention|점검/);
  button.click();
  assert.match(doc.querySelector('[data-storage-warning]').textContent, /repeating|중복/);
  assert.doesNotMatch(doc.querySelector('dialog').textContent, /private failure text/);
  assert.equal(doc.querySelector('dialog script'), null);
  doc.querySelector('[data-close]').click();
  assert.equal(writes.length, 0);
});

test('recovery-required storage disables pending approval without discarding its reviewed target', async t => {
  const dom = new JSDOM('<div class="header-trailing"></div>', { url: 'http://127.0.0.1:4173', pretendToBeVisual: true });
  const doc = dom.window.document;
  doc.defaultView.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  const item = { id: '019a021b-65db-7000-8000-111111111112', digest: 'b'.repeat(64), title: 'Existing request',
    toolName: 'awiw_fixture_remove', connectionLabel: 'Fixture', arguments: { target: 'preserved fixture' } };
  const writes = [];
  const ui = mountMcpOperationApprovals({ doc, intervalMs: 100000, fetchImpl: async (path, options) => {
    if (options) writes.push(path);
    return { ok: true, json: async () => ({ items: [item], storage: { state: 'recovery-required', mutationsAllowed: false } }) };
  } });
  t.after(() => { ui.dispose(); dom.window.close(); });
  await settle(); doc.getElementById('mcp-operation-requests').click();
  assert.match(doc.querySelector('dialog').textContent, /preserved fixture/);
  assert.ok([...doc.querySelectorAll('[data-decide]')].every(control => control.disabled));
  doc.querySelector('[data-decide="approve"]').click(); await settle();
  assert.equal(writes.length, 0);
});
