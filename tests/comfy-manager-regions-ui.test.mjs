import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComfyManager } from '../src/comfy-manager.js';
import { setLocale } from '../src/i18n.js';

const flush = async () => { for (let index = 0; index < 8; index++) await tick(); };
const node = (id, extra = {}) => ({ id, name: id, path: '/fixture/' + id, sourceKind: 'git', git: true, version: '1.0.0', head: 'a'.repeat(40), disabled: false, dependencies: ['requirements.txt'], capabilities: { canDisable: true, canUpdate: true, canRemove: true }, ...extra });
const row = (id, availability = 'available') => ({ id, name: id, availability, state: availability, canReview: availability === 'available', installedVersion: '1.0.0', latestVersion: '1.1.0', installedRevision: 'a'.repeat(40), latestRevision: 'b'.repeat(40) });

function fixture(t, leaf = 'custom-nodes', { initialJobStatus = 'running' } = {}) {
  const dom = new JSDOM('<!doctype html><main></main>', { url: 'http://localhost:4173/#comfy/' + leaf, pretendToBeVisual: true });
  const names = ['window', 'document', 'AbortController', 'localStorage', 'FormData', 'CustomEvent', 'setInterval', 'clearInterval'];
  const originals = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  for (const name of names.slice(0, 6)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: dom.window[name] });
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const timers = new Map(); let serial = 0;
  globalThis.setInterval = callback => { const id = ++serial; timers.set(id, callback); return id; };
  globalThis.clearInterval = id => timers.delete(id);
  const data = { root: '/fixture', core: { version: '0.1.0' }, nodes: [node('Alpha', { trackedChanges: [' M node.py'], trackedDirty: true }), node('Beta')], jobs: [{ id: 'job', kind: leaf === 'updates' ? 'nodes-update' : 'node-dependencies', name: 'Fixture operation', status: initialJobStatus }], check: { checkedAt: '2026-10-04T00:00:00Z', rows: [row('Alpha'), row('Beta'), row('Current', 'current')] }, operation: { canReview: true, canApply: true, blocker: null } };
  const calls = [];
  setLocale('en');
  const host = dom.window.document.querySelector('main');
  const ui = createComfyManager({ api: async (path, body) => {
    calls.push({ path, body });
    if (path.includes('/management')) return structuredClone(data);
    if (path.includes('/jobs')) return { jobs: structuredClone(data.jobs), operation: structuredClone(data.operation) };
    assert.fail('No remote check, install or update is allowed by this fixture: ' + path);
  } });
  ui.mount(host, { environmentId: 'fixture', leaf });
  t.after(() => { ui.unmount(); setLocale('en'); dom.window.close(); for (const [name, descriptor] of originals) if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; });
  return { dom, host, data, calls,
    click(action, value) { const button = [...host.querySelectorAll('[data-cm]')].find(node => node.dataset.cm === action && (value === undefined || node.dataset.value === value)); assert.ok(button, action); button.click(); },
    async poll() { await [...timers.values()][0](); await flush(); },
  };
}

test('Custom Nodes separates list, detail and actions while inventory polling retains scroll, disclosure and focus', async t => {
  const f = fixture(t); await flush();
  const list = f.host.querySelector('[data-cm-scroll="installed-list"]');
  const detail = f.host.querySelector('[data-cm-scroll="installed-detail-Alpha"]');
  assert.ok(list.closest('[data-comfy-region-panel]'));
  assert.equal(detail.querySelector('[data-cm="disable"]'), null, 'Package actions stay outside the scrolling facts');
  assert.ok(f.host.querySelector('.cm-package-detail-actions [data-cm="disable"]'));
  list.scrollTop = 170; detail.scrollTop = 230;
  const files = detail.querySelector('details'); files.open = true;
  const filter = f.host.querySelector('[data-cm-filter]'); filter.focus();
  f.data.jobs[0].status = 'complete'; await f.poll();
  assert.equal(f.host.querySelector('[data-cm-scroll="installed-list"]').scrollTop, 170);
  assert.equal(f.host.querySelector('[data-cm-scroll="installed-detail-Alpha"]').scrollTop, 230);
  assert.equal(f.host.querySelector('[data-cm-expansion="local-Alpha"]').open, true);
  assert.equal(document.activeElement, f.host.querySelector('[data-cm-filter]'));
  const selected = f.host.querySelector('[data-cm="select"][data-value="Beta"]'); selected.focus(); selected.click();
  assert.equal(f.host.querySelector('[data-cm-scroll="installed-list"]').scrollTop, 170);
  assert.equal(f.host.querySelector('[data-cm-scroll="installed-detail-Beta"]').scrollTop, 0);
  assert.equal(document.activeElement.dataset.value, 'Beta');
  assert.equal(document.activeElement.getAttribute('aria-pressed'), 'true');
});

test('Custom Nodes collapse keeps filters and selection through refresh without starting remote work', async t => {
  const f = fixture(t); await flush(); f.click('select', 'Beta');
  const query = f.host.querySelector('[data-cm-search]'); query.focus(); query.value = 'Beta'; query.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  const toggle = f.host.querySelector('[data-comfy-region-toggle]'); toggle.click();
  assert.equal(f.host.querySelector('[data-comfy-region-layout]').dataset.comfyRegionCollapsed, 'true');
  f.click('refresh'); await flush();
  assert.equal(f.host.querySelector('[data-comfy-region-layout]').dataset.comfyRegionCollapsed, 'true');
  assert.equal(f.host.querySelector('[data-cm-search]').value, 'Beta');
  f.host.querySelector('[data-comfy-region-toggle]').click();
  assert.equal(f.host.querySelector('[data-cm="select"][data-value="Beta"]').getAttribute('aria-pressed'), 'true');
  assert.ok(f.calls.every(call => call.path.includes('/management') || call.path.includes('/jobs')));
});

test('Custom Nodes toolbar collapse preserves keyboard focus across polling and returns it from the named rail', async t => {
  const f = fixture(t); await flush();
  const panel = f.host.querySelector('[data-comfy-region-panel]'), header = panel.querySelector('.cm-list-toolbar .panel-header-toggle');
  assert.equal(panel.querySelector('.comfy-region-heading'), null);
  assert.equal(panel.querySelectorAll('.panel-header-toggle').length, 1); assert.equal(panel.querySelectorAll('[role=separator]').length, 1);
  assert.equal(header.getAttribute('aria-controls'), 'cm-installed-list'); header.focus();
  f.data.jobs[0].status = 'complete'; await f.poll();
  const currentHeader = f.host.querySelector('.cm-list-toolbar .panel-header-toggle'), currentPanel = currentHeader.closest('[data-comfy-region-panel]');
  assert.equal(document.activeElement, currentHeader);
  currentHeader.click(); const restore = currentPanel.querySelector('.comfy-region-rail [data-comfy-region-toggle]');
  assert.equal(document.activeElement, restore); assert.equal(restore.hidden, false); assert.equal(currentPanel.querySelector('[role=separator]').hidden, true);
  restore.click(); assert.equal(document.activeElement, currentHeader); assert.equal(currentHeader.getAttribute('aria-expanded'), 'true');
  assert.ok(f.calls.every(call => call.path.includes('/management') || call.path.includes('/jobs')));
});

test('Install alternatives retain form values, destination feedback and folder disclosure without starting an operation', async t => {
  const f = fixture(t); await flush(); f.click('mode', 'install');
  assert.equal(f.host.querySelectorAll('.cm-registry-search-state').length, 1, 'An empty Registry search has one status explanation');
  assert.equal(f.host.querySelector('.cm-registry-layout .cm-list-status'), null);
  f.click('source', 'git');
  const source = f.host.querySelector('[data-cm-install-field="source"]');
  source.focus(); source.value = 'https://github.com/example/UnionTools.git';
  source.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  assert.equal(document.activeElement, source, 'Destination feedback does not replace the active input');
  assert.match(f.host.querySelector('[data-cm-install-destination]').textContent, /\/fixture\/custom_nodes\/UnionTools/);
  assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled, false);
  const advanced = f.host.querySelector('[data-cm-install-advanced]'); advanced.open = true;
  advanced.dispatchEvent(new f.dom.window.Event('toggle'));
  const name = f.host.querySelector('[data-cm-install-name]'); name.value = 'Union Tools';
  name.dispatchEvent(new f.dom.window.Event('input', { bubbles: true }));
  f.click('source', 'local');
  assert.equal(f.host.querySelector('[data-cm-install-field="source"]').value, '', 'Each alternative keeps its own draft');
  assert.equal(f.host.querySelector('[data-cm-install-submit]').disabled, true);
  f.click('source', 'git');
  const form = f.host.querySelector('[data-cm-form="node-git-install"]');
  assert.deepEqual(Object.fromEntries(new FormData(form)), { repository: 'https://github.com/example/UnionTools.git', name: 'Union Tools' });
  assert.equal(form.querySelector('[data-cm-install-advanced]').open, true);
  assert.match(form.querySelector('[data-cm-install-destination]').textContent, /\/fixture\/custom_nodes\/Union Tools/);
  assert.equal(form.querySelector('[data-cm-install-submit]').disabled, false);
  assert.ok(f.calls.every(call => call.path.includes('/management') || call.path.includes('/jobs')));
});

test('Updates owns one scroll region and preserves selected targets and expanded groups when a job finishes', async t => {
  const f = fixture(t, 'updates', { initialJobStatus: 'complete' }); await flush();
  assert.equal(f.host.querySelector('[data-comfy-region-layout]'), null);
  assert.equal(f.host.querySelector('.cm-updates-content .cm-check-toolbar'), null, 'Checking controls remain outside the scrolling update content');
  const content = f.host.querySelector('[data-cm-scroll="updates"]'); content.scrollTop = 250;
  const group = f.host.querySelector('[data-cm-expansion="currentNodes"]'); group.open = true;
  const checkbox = f.host.querySelector('[data-cm-target="Beta"]'); checkbox.focus(); checkbox.checked = true; checkbox.dispatchEvent(new f.dom.window.Event('change', { bubbles: true }));
  const inventoryReads = f.calls.filter(call => call.path.includes('/management')).length;
  f.data.jobs[0].status = 'running'; f.data.jobs[0].stage = 'updating-1-of-2'; await f.poll();
  assert.equal(f.calls.filter(call => call.path.includes('/management')).length, inventoryReads, 'Live progress does not replace the existing inventory');
  assert.match(f.host.querySelector('.cm-current-operation').textContent, /Updating package 1 of 2/);
  assert.equal(f.host.querySelector('[data-cm-expansion="currentNodes"]').open, true);
  assert.equal(document.activeElement, checkbox);
  f.data.jobs[0].status = 'complete'; await f.poll();
  assert.equal(f.host.querySelector('[data-cm-scroll="updates"]').scrollTop, 250);
  assert.equal(f.host.querySelector('[data-cm-expansion="currentNodes"]').open, true);
  assert.equal(f.host.querySelector('[data-cm-target="Beta"]').checked, true);
  assert.equal(document.activeElement, f.host.querySelector('[data-cm-target="Beta"]'));
  assert.ok(f.calls.every(call => call.path.includes('/management') || call.path.includes('/jobs')));
});
