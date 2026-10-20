import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { createComposerWorkSession } from '../src/composer-work-session.js';

const key = 'awiw.composer.works.music.v1';
const clone = value => structuredClone(value);
const work = (id, text) => ({ id, title: id, snapshot: { text }, updatedAt: '2026-10-17T00:00:00Z', saveKind: 'manual', savedAt: '2026-10-17T00:00:00Z' });
const initial = () => ({ revision: 1, state: { items: [work('first', 'Original first'), work('second', 'Original second'), work('closed', 'Closed authoring')], openIds: ['first', 'second'], activeId: 'first' } });
const settle = async () => { for (let n = 0; n < 12; n++) await tick(); };
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

function sharedServer() {
  let record = initial();
  const calls = [], holds = new Map(), failures = new Map(), saveHolds = new Map(), saveFailures = new Map(), pending = [];
  return {
    calls,
    get record() { return clone(record); },
    holdNext(client) { const gate = deferred(); holds.set(client, gate); pending.push(gate); return gate; },
    failNext(client, error = new Error('The shared list is offline')) { failures.set(client, error); },
    holdNextSave(client) { const gate = deferred(); saveHolds.set(client, gate); pending.push(gate); return gate; },
    failNextSave(client, error = new Error('Cannot save this edit to disk')) { saveFailures.set(client, error); },
    releaseAll() { pending.forEach(gate => gate.resolve()); },
    store(client) {
      return {
        async load() {
          calls.push({ client, kind: 'GET' });
          const snapshot = clone(record), gate = holds.get(client), failure = failures.get(client);
          holds.delete(client); failures.delete(client);
          if (gate) await gate.promise;
          if (failure) throw failure;
          return snapshot;
        },
        async save(kind, input) {
          calls.push({ client, kind: 'PUT', input: clone(input) });
          const gate = saveHolds.get(client), failure = saveFailures.get(client);
          saveHolds.delete(client); saveFailures.delete(client);
          if (gate) await gate.promise;
          if (failure) throw failure;
          if (input.revision !== record.revision) throw Object.assign(new Error('Changed in another browser'), { status: 409 });
          record = { revision: record.revision + 1, state: clone(input.state) };
          return clone(record);
        },
      };
    },
  };
}

async function browser(t, server, name, { busy = () => false } = {}) {
  const dom = new JSDOM('<main></main>', { url: 'http://localhost:4173' }), root = dom.window.document.querySelector('main');
  dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
  const record = server.record, cache = new Map([[key, JSON.stringify({ ...record, pending: false, committed: record })]]);
  let author = clone(record.state.items.find(item => item.id === record.state.activeId).snapshot), applies = 0;
  const notices = [], session = createComposerWorkSession({ kind: 'music', hasLegacyWork: false, store: server.store(name),
    storage: { getItem: name => cache.get(name) || null, setItem: (name, value) => cache.set(name, value) },
    getSnapshot: () => author,
    applySnapshot: async value => { author = value; root.querySelector('textarea').value = value.text; applies++; },
    createSnapshot: () => ({ text: '' }), isBusy: busy, toast: (message, options) => notices.push({ message, ...options }) });
  root.innerHTML = session.render() + '<textarea aria-label="Authoring"></textarea><footer>' + session.renderSaveButton() + '</footer>';
  root.querySelector('textarea').value = author.text;
  root.addEventListener('input', event => { if (event.target.matches('textarea')) { author = { text: event.target.value }; session.capture(); } });
  t.after(async () => { server.releaseAll(); await settle(); session.unmount(); await settle(); dom.window.close(); });
  await session.mount(root);
  const click = async (action, id) => {
    const control = root.querySelector(`[data-work-action="${action}"]${id ? `[data-work-id="${id}"]` : ''}`);
    assert.ok(control, 'Missing real work control: ' + action); control.click(); await settle();
  };
  const edit = text => { const field = root.querySelector('textarea'); field.value = text; field.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  return { session, root, dom, notices, click, edit, cache,
    get author() { return clone(author); }, get applies() { return applies; },
    uncapturedEdit: text => { author = { text }; root.querySelector('textarea').value = text; } };
}

async function saveNew(ui, text = 'A newly saved work') {
  assert.equal(await ui.session.createWork(), true);
  ui.edit(text); await ui.session.save(); return ui.session.getActiveId();
}
const clientCalls = (server, name, kind) => server.calls.filter(call => call.client === name && (!kind || call.kind === kind));
const texts = state => state.items.map(item => item.snapshot.text);

test('Open reads work saved in another browser while retaining dirty authoring, selection and locally closed tabs', async t => {
  const server = sharedServer(), a = await browser(t, server, 'A'), b = await browser(t, server, 'B');
  await b.click('close', 'second');
  await b.session.flush();
  const savedId = await saveNew(a);
  b.edit('B keeps these unsaved words');
  const before = b.session.getState(), getCalls = clientCalls(server, 'B', 'GET').length;
  await b.click('open');
  const state = b.session.getState();
  assert.equal(clientCalls(server, 'B', 'GET').length, getCalls + 1);
  assert.ok(state.items.some(item => item.id === savedId));
  assert.ok(b.root.querySelector(`[data-work-action="choose"][data-work-id="${savedId}"]`));
  assert.equal(b.author.text, 'B keeps these unsaved words');
  assert.equal(state.activeId, before.activeId); assert.deepEqual(state.openIds, before.openIds);
  assert.ok(!state.openIds.includes('second')); assert.ok(!state.openIds.includes('closed'));
  assert.ok(!state.openIds.includes(savedId), 'Refreshing the picker must not open a remote tab.');
});

test('same-work cross-browser changes survive Open as separate recoverable versions and remain durably saveable', async t => {
  const server = sharedServer(), a = await browser(t, server, 'A'), b = await browser(t, server, 'B');
  b.edit('Browser B local performance');
  a.edit('Browser A saved performance'); await a.session.save();
  await b.click('open');
  assert.equal(b.author.text, 'Browser B local performance');
  assert.ok(texts(b.session.getState()).includes('Browser A saved performance'));
  assert.ok(texts(b.session.getState()).includes('Browser B local performance'));
  assert.equal(b.session.getState().items.find(item => item.id === b.session.getActiveId()).snapshot.text, 'Browser B local performance');
  await b.session.save();
  assert.ok(texts(server.record.state).includes('Browser A saved performance'));
  assert.ok(texts(server.record.state).includes('Browser B local performance'));
  assert.ok(b.session.getState().items.some(item => /recovered/i.test(item.title)));
});

test('typing and text selection during a delayed Open GET are not replaced by its response', async t => {
  const server = sharedServer(), b = await browser(t, server, 'B'), gate = server.holdNext('B');
  await b.click('open');
  b.edit('Words entered while the picker list is loading');
  const input = b.root.querySelector('textarea'); input.focus(); input.setSelectionRange(6, 15);
  const applies = b.applies;
  gate.resolve(); await settle();
  assert.equal(b.author.text, 'Words entered while the picker list is loading');
  assert.equal(input.value, b.author.text); assert.equal(input.selectionStart, 6); assert.equal(input.selectionEnd, 15);
  assert.equal(b.applies, applies, 'A list response must not reapply the active editor snapshot.');
  assert.equal(b.root.ownerDocument.activeElement, input);
});

test('a delayed Open response cannot switch authoring back after selecting another current work', async t => {
  const server = sharedServer(), b = await browser(t, server, 'B'), gate = server.holdNext('B');
  await b.click('open'); await b.click('activate', 'second');
  assert.equal(b.session.getActiveId(), 'second'); b.edit('New words in the second work');
  gate.resolve(); await settle();
  assert.equal(b.session.getActiveId(), 'second'); assert.equal(b.author.text, 'New words in the second work');
  assert.equal(b.session.getState().items.find(item => item.id === 'second').snapshot.text, 'New words in the second work');
});

test('Open responses after unmount cannot modify the abandoned session or authoring on another page', async t => {
  const server = sharedServer(), a = await browser(t, server, 'A'), b = await browser(t, server, 'B');
  const newId = await saveNew(a), gate = server.holdNext('B');
  await b.click('open'); const before = b.session.getState(); b.session.unmount();
  b.uncapturedEdit('Imported authoring after leaving this composer'); const applies = b.applies;
  gate.resolve(); await settle();
  assert.equal(b.author.text, 'Imported authoring after leaving this composer'); assert.equal(b.applies, applies);
  assert.deepEqual(b.session.getState(), before); assert.ok(!b.session.getState().items.some(item => item.id === newId));
});

test('a failed Open GET preserves the current work and cached rows, and another Open retries successfully', async t => {
  const server = sharedServer(), a = await browser(t, server, 'A'), b = await browser(t, server, 'B');
  const savedId = await saveNew(a); b.edit('Do not erase this draft after a failed read');
  const before = b.session.getState(); server.failNext('B');
  await b.click('open');
  assert.equal(b.author.text, 'Do not erase this draft after a failed read');
  assert.deepEqual(b.session.getState(), before);
  assert.ok(b.notices.some(item => item.kind === 'error' && /offline/.test(item.message)));
  const gets = clientCalls(server, 'B', 'GET').length;
  await b.click('open');
  assert.equal(clientCalls(server, 'B', 'GET').length, gets + 1);
  assert.ok(b.session.getState().items.some(item => item.id === savedId));
  assert.equal(b.author.text, 'Do not erase this draft after a failed read');
  assert.notEqual(b.session.getSaveStatus().phase, 'error', 'A successful retry clears its resolved list-read error.');
});

test('repeated Open clicks share one in-flight GET without saving or switching work', async t => {
  const server = sharedServer(), b = await browser(t, server, 'B'), gate = server.holdNext('B');
  const gets = clientCalls(server, 'B', 'GET').length, saves = clientCalls(server, 'B', 'PUT').length, before = b.session.getState();
  await b.click('open'); await b.click('open');
  assert.equal(clientCalls(server, 'B', 'GET').length, gets + 1);
  assert.equal(clientCalls(server, 'B', 'PUT').length, saves);
  gate.resolve(); await settle();
  assert.equal(b.session.getActiveId(), before.activeId); assert.deepEqual(b.session.getState().openIds, before.openIds);
});

test('an older Open response cannot roll back a manual save completed while its GET was pending', async t => {
  const server = sharedServer(), b = await browser(t, server, 'B'), gate = server.holdNext('B');
  await b.click('open');
  b.edit('Confirmed edit saved during a slow list GET'); await b.session.save();
  const committed = server.record, activeId = b.session.getActiveId();
  assert.equal(committed.state.items.find(item => item.id === activeId).saveKind, 'manual');
  gate.resolve(); await settle();
  assert.equal(b.author.text, 'Confirmed edit saved during a slow list GET');
  assert.deepEqual(b.session.getState(), committed.state);
  assert.equal(b.session.getSaveStatus().phase, 'saved');
  assert.equal(b.session.getSaveStatus().recoveredCount, 0);
  assert.equal(JSON.parse(b.cache.get(key)).revision, committed.revision);
});

test('Open waiting for a failed in-flight save preserves the unsaved edit and its unresolved write error', async t => {
  const server = sharedServer(), b = await browser(t, server, 'B'), gate = server.holdNextSave('B');
  server.failNextSave('B'); b.edit('Unsaved edit after disk failure');
  const saving = b.session.save().catch(error => error), activeId = b.session.getActiveId();
  await settle(); const gets = clientCalls(server, 'B', 'GET').length;
  await b.click('open');
  assert.equal(clientCalls(server, 'B', 'GET').length, gets, 'A refresh must wait for the active write rather than race its revision.');
  gate.resolve(); assert.match((await saving).message, /Cannot save/); await settle();
  assert.equal(clientCalls(server, 'B', 'GET').length, gets + 1);
  assert.equal(b.author.text, 'Unsaved edit after disk failure'); assert.equal(b.session.getActiveId(), activeId);
  assert.equal(b.session.getState().items.find(item => item.id === activeId).snapshot.text, 'Unsaved edit after disk failure');
  assert.equal(server.record.state.items.find(item => item.id === activeId).snapshot.text, 'Original first');
  assert.equal(b.session.getSaveStatus().phase, 'error', 'A successful list GET does not confirm a failed PUT or dismiss its unresolved error.');
  assert.match(b.session.getSaveStatus().message, /Cannot save/);
  assert.equal(JSON.parse(b.cache.get(key)).pending, true);
  await b.session.save();
  assert.equal(server.record.state.items.find(item => item.id === activeId).snapshot.text, 'Unsaved edit after disk failure');
  assert.equal(b.session.getSaveStatus().phase, 'saved');
  assert.equal(b.session.getSaveStatus().message, '');
  assert.equal(JSON.parse(b.cache.get(key)).pending, false);
});

for (const activity of ['generation', 'plugin action']) test(`Open cannot write or replace authoring during an active ${activity}`, async t => {
  const server = sharedServer(); let busy = false;
  const b = await browser(t, server, 'B', { busy: () => busy });
  busy = true; b.session.paint();
  const before = b.session.getState(), calls = clientCalls(server, 'B').length;
  await b.click('open');
  assert.deepEqual(b.session.getState(), before); assert.equal(b.author.text, 'Original first');
  assert.equal(clientCalls(server, 'B').length, calls);
});
