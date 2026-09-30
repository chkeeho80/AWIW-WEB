import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createComfyLoraSend, createLoraBridge } from '../src/comfy-lora-send.js';
import { setLocale } from '../src/i18n.js';

const tick = () => new Promise(resolve => setImmediate(resolve));
const flush = async () => { await tick(); await tick(); };
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
const asset = { modelId: 'model-local-one', name: 'Local LoRA' };
const env = { id: 'comfy-one', name: 'My ComfyUI', url: 'http://localhost:8188/' };
const mapped = (name = 'styles/portrait.safetensors', revision = 'file-revision-1') => ({
  verified: true, fileRevision: revision,
  lora: { name, trainedWords: ['portrait', 'soft light'] },
});
const target = (id, nodeId = 7) => ({ targetId: id, nodeId, title: 'LoRA Studio', scope: 'Root' });
const canvas = (targets = [target('studio-one')], sessionId = 'session-one', workflowToken = 'workflow-one') => ({
  targets, sessionId, workflowToken, workflowName: 'Unsaved workflow',
});
const result = (targetId = 'studio-one', status = 'added', context = canvas()) => ({
  sessionId: context.sessionId, workflowToken: context.workflowToken, results: [{ targetId, status }],
});
function deferred() {
  let resolve, reject;
  const promise = new Promise((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

function browser(t, { timeoutMs = 5000 } = {}) {
  const dom = new JSDOM('<!doctype html><html><body><div id="handoff"></div></body></html>', { url: 'http://localhost:4173/#assets/models' });
  const saved = Object.fromEntries(['window', 'document', 'location', 'localStorage', 'AbortController', 'CustomEvent'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  for (const key of Object.keys(saved)) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: dom.window[key] });
  setLocale('en');
  const posts = [], calls = [], controllers = [], bridges = [];
  const bridge = createLoraBridge({ eventTarget: dom.window, timeoutMs }); bridges.push(bridge);
  const h = {
    window: dom.window, host: dom.window.document.getElementById('handoff'), bridge, posts, calls,
    apiHandler: async () => mapped(),
    frame(url = 'http://localhost:8188/') {
      // Only browser-owned iframe APIs used by the handoff are supplied. This
      // never navigates to a live Comfy instance or loads a remote document.
      const frame = dom.window.document.createElement('div');
      frame.dataset.source = url;
      frame.contentWindow = { postMessage(message, origin) { posts.push({ frame, message: structuredClone(message), origin }); } };
      return frame;
    },
    emit(frame, data, overrides = {}) {
      dom.window.dispatchEvent(new dom.window.MessageEvent('message', {
        source: frame.contentWindow, origin: new URL(frame.dataset.source).origin, data, ...overrides,
      }));
    },
    reply(post, data, overrides = {}) {
      h.emit(post.frame, { channel: 'awiw-comfy-lora', version: 1, type: 'result', requestId: post.message.requestId, ok: true, data, ...overrides });
    },
    ready(frame, sessionId = 'session-one', overrides = {}) {
      h.emit(frame, { channel: 'awiw-comfy-lora', version: 1, type: 'ready', sessionId }, overrides);
    },
    latest(type) { return posts.filter(post => post.message.type === type).at(-1); },
    all(type) { return posts.filter(post => post.message.type === type); },
    controller() {
      const controller = createComfyLoraSend({
        esc, bridge,
        api: (path, body) => { calls.push({ path, body: structuredClone(body) }); return h.apiHandler(path, body, calls.length); },
      });
      controllers.push(controller); return controller;
    },
    select(value) {
      const input = h.host.querySelector('[data-lora-field="target"]');
      input.value = value; input.dispatchEvent(new dom.window.Event('change', { bubbles: true }));
    },
    weight(field, value) {
      const input = h.host.querySelector(`[data-lora-field="${field}"]`);
      input.value = value; input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    },
    click(action) { h.host.querySelector(`[data-lora-action="${action}"]`).click(); },
  };
  t.after(() => {
    for (const controller of controllers) controller.unmount();
    for (const item of bridges) item.disconnect();
    setLocale('en'); dom.window.close();
    for (const [key, descriptor] of Object.entries(saved)) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
    }
  });
  return h;
}

async function opened(t, { targets = [target('studio-one')], apiHandler } = {}) {
  const h = browser(t); if (apiHandler) h.apiHandler = apiHandler;
  const controller = h.controller(), frame = h.frame();
  controller.open(asset); controller.mount(h.host, env); controller.setFrame(frame);
  h.reply(h.latest('discover'), canvas(targets)); await flush();
  return { ...h, controller, frame };
}

test('bridge ignores wrong source, origin, request, channel and version before accepting its own reply', async t => {
  const h = browser(t), frame = h.frame(); h.bridge.connect(frame);
  let settled = false;
  const pending = h.bridge.request('discover').then(value => { settled = true; return value; });
  const post = h.latest('discover');
  const envelope = { channel: 'awiw-comfy-lora', version: 1, type: 'result', requestId: post.message.requestId, ok: true, data: canvas() };
  h.emit(frame, envelope, { source: {} });
  h.emit(frame, envelope, { origin: 'http://localhost:8189' });
  for (const patch of [{ requestId: 'unknown' }, { channel: 'other' }, { version: 2 }, { type: 'unrelated' }]) h.emit(frame, { ...envelope, ...patch });
  await flush(); assert.equal(settled, false);
  assert.equal(post.origin, 'http://localhost:8188'); assert.notEqual(post.origin, '*');
  h.reply(post, canvas()); assert.deepEqual(await pending, canvas());
});

test('duplicate acknowledgements cannot satisfy a later request', async t => {
  const h = browser(t), frame = h.frame(); h.bridge.connect(frame);
  const first = h.bridge.request('discover'), old = h.latest('discover');
  h.reply(old, canvas()); await first;
  let settled = false;
  const second = h.bridge.request('discover').then(data => { settled = true; return data; });
  const current = h.latest('discover'); assert.notEqual(current.message.requestId, old.message.requestId);
  h.reply(old, canvas()); await flush(); assert.equal(settled, false);
  h.reply(current, canvas([], 'fresh-session', 'fresh-workflow'));
  assert.equal((await second).sessionId, 'fresh-session');
});

test('bridge ready is source-bound and fires once per receiver session', t => {
  const h = browser(t), frame = h.frame(); let count = 0; h.bridge.connect(frame, () => count++);
  h.ready(frame, 'one', { source: {} }); h.ready(frame, 'one', { origin: 'http://127.0.0.1:8188' });
  assert.equal(count, 0);
  h.ready(frame, 'one'); h.ready(frame, 'one'); assert.equal(count, 1);
  h.ready(frame, 'two'); assert.equal(count, 2);
});

test('disconnect aborts pending requests even when reconnecting the same WindowProxy', async t => {
  const h = browser(t), frame = h.frame(); h.bridge.connect(frame);
  const old = h.bridge.request('discover'); const rejection = assert.rejects(old, { name: 'AbortError' }); const post = h.latest('discover');
  h.bridge.connect(frame); await rejection;
  let settled = false; const next = h.bridge.request('discover').then(data => { settled = true; return data; });
  h.reply(post, canvas()); await flush(); assert.equal(settled, false);
  h.reply(h.latest('discover'), canvas()); await next;
});

test('multiple LoRA Studios require a deliberate target selection and never send automatically', async t => {
  const h = await opened(t, { targets: [target('one', 1), target('two', 2)] });
  assert.equal(h.host.querySelector('[data-lora-field="target"]').value, '');
  assert.equal(h.host.querySelector('[data-lora-action="apply"]').disabled, true);
  assert.equal(h.all('apply').length, 0); assert.equal(h.calls.length, 1);
  assert.match(h.host.textContent, /Existing LoRAs, weights and trigger selections are preserved/);
  assert.match(h.host.textContent, /Unsaved workflow/);
  h.select('two'); h.weight('strengthModel', '0.65'); h.weight('strengthClip', '0.8'); h.click('apply'); await flush();
  const post = h.latest('apply'); assert.deepEqual(post.message.targetIds, ['two']); assert.equal(post.message.create, undefined);
  assert.equal(post.message.lora.strengthModel, 0.65); assert.equal(post.message.lora.strengthClip, 0.8);
  assert.equal(post.message.sessionId, 'session-one'); assert.equal(post.message.workflowToken, 'workflow-one');
  assert.deepEqual(h.calls[1], { path: '/environments/comfy-one/lora-transfer', body: { modelId: asset.modelId, fileRevision: 'file-revision-1' } });
  h.reply(post, result('two')); await flush(); assert.match(h.host.textContent, /LoRA added to the workflow/);
});

test('creating a new node still requires clicking the explicit create action', async t => {
  const h = await opened(t, { targets: [] });
  assert.equal(h.host.querySelector('[data-lora-field="target"]').value, 'new');
  assert.equal(h.host.querySelector('[data-lora-action="apply"]').textContent, 'Create node & add');
  assert.equal(h.all('apply').length, 0);
  h.click('apply'); await flush(); const post = h.latest('apply');
  assert.equal(post.message.create, true); assert.equal(post.message.targetIds, undefined);
  h.reply(post, { ...result('created-studio'), created: true }); await flush(); assert.match(h.host.textContent, /LoRA added/);
});

test('already-present receipt explains that existing weights and selections were kept', async t => {
  const h = await opened(t); h.weight('strengthModel', '0.2'); h.click('apply'); await flush();
  const post = h.latest('apply'); h.reply(post, result('studio-one', 'already-present')); await flush();
  assert.match(h.host.textContent, /already in the selected node. Its settings were kept/);
  assert.doesNotMatch(h.host.textContent, /Use ComfyUI Undo/, 'A duplicate makes no change to undo');
  assert.equal(h.host.querySelector('[data-lora-action="apply"]'), null);
  h.reply(post, result('studio-one', 'already-present')); await flush(); assert.equal(h.all('apply').length, 1);
});

test('a changed file revision prevents any graph mutation request', async t => {
  const h = await opened(t, { apiHandler: async (_path, _body, count) => mapped(undefined, count === 1 ? 'file-revision-1' : 'file-revision-2') });
  h.click('apply'); await flush();
  assert.equal(h.all('apply').length, 0); assert.equal(h.calls[1].body.fileRevision, 'file-revision-1');
  assert.match(h.host.querySelector('[role="alert"]').textContent, /model file or its ComfyUI mapping changed/);
});

test('an unverified asset never enables sending even when the workflow is available', async t => {
  const h = await opened(t, { apiHandler: async () => ({ verified: false }) });
  assert.equal(h.host.querySelector('[data-lora-action="apply"]'), null);
  assert.match(h.host.querySelector('[role="alert"]').textContent, /could not be matched/);
  await h.controller.apply(); assert.equal(h.all('apply').length, 0);
});

test('environment switch ignores delayed mapping and iframe replies from the old installation', async t => {
  const h = browser(t), oldMapping = deferred();
  h.apiHandler = async path => path.includes('comfy-one') ? oldMapping.promise : mapped('other/new.safetensors', 'new-file');
  const controller = h.controller(), oldFrame = h.frame(), newFrame = h.frame('http://localhost:8190/');
  controller.open(asset); controller.mount(h.host, env); controller.setFrame(oldFrame); const oldDiscover = h.latest('discover');
  controller.mount(h.host, { id: 'comfy-two', name: 'Second Comfy', url: 'http://localhost:8190/' }); controller.setFrame(newFrame);
  h.reply(h.latest('discover'), canvas([target('new-target')], 'new-session', 'new-workflow')); await flush();
  oldMapping.resolve(mapped()); h.reply(oldDiscover, canvas([target('old-target')])); await flush();
  assert.match(h.host.textContent, /Second Comfy/); assert.equal(h.host.querySelector('[data-lora-field="target"]').value, 'new-target');
  h.click('apply'); await flush(); const post = h.latest('apply');
  assert.equal(post.frame, newFrame); assert.equal(post.origin, 'http://localhost:8190');
  assert.equal(post.message.lora.name, 'other/new.safetensors'); assert.equal(post.message.workflowToken, 'new-workflow');
  h.reply(post, result('new-target', 'added', canvas([], 'new-session', 'new-workflow'))); await flush();
});

test('unmount while file verification is pending prevents late sends or UI rewrites', async t => {
  const pending = deferred();
  const h = await opened(t, { apiHandler: async (_path, _body, count) => count === 1 ? mapped() : pending.promise });
  h.click('apply'); await flush(); assert.equal(h.all('apply').length, 0);
  h.controller.unmount(); const markup = h.host.innerHTML;
  pending.resolve(mapped()); await flush();
  assert.equal(h.all('apply').length, 0); assert.equal(h.host.innerHTML, markup);
});

test('iframe reload discards an old apply receipt and requires fresh workflow discovery', async t => {
  const h = await opened(t); h.click('apply'); await flush(); const oldApply = h.latest('apply');
  h.frame.dispatchEvent(new h.window.Event('load')); await flush(); const fresh = h.latest('discover');
  h.reply(oldApply, result()); await flush(); assert.equal(h.host.querySelector('.comfy-lora-success'), null);
  h.reply(fresh, canvas([target('after-reload')], 'session-after-reload', 'workflow-after-reload')); await flush();
  assert.equal(h.host.querySelector('[data-lora-field="target"]').value, 'after-reload');
  assert.equal(h.all('apply').length, 1);
  h.click('apply'); await flush(); const current = h.latest('apply');
  assert.equal(current.message.sessionId, 'session-after-reload'); assert.deepEqual(current.message.targetIds, ['after-reload']);
  h.reply(current, result('after-reload', 'added', canvas([], 'session-after-reload', 'workflow-after-reload'))); await flush();
});

test('ready triggers one additional discovery but repeated ready signals do not poll or apply', async t => {
  const h = await opened(t); const before = h.all('discover').length, calls = h.calls.length;
  h.ready(h.frame, 'session-one'); await flush(); assert.equal(h.all('discover').length, before + 1);
  h.reply(h.latest('discover'), canvas()); await flush();
  h.ready(h.frame, 'session-one'); h.ready(h.frame, 'session-one'); await flush();
  assert.equal(h.all('discover').length, before + 1); assert.equal(h.calls.length, calls + 1); assert.equal(h.all('apply').length, 0);
});

test('idle handoff does not install a background polling interval', async t => {
  const interval = t.mock.method(globalThis, 'setInterval', () => { throw new Error('The handoff must not poll'); });
  const h = await opened(t); await flush();
  assert.equal(interval.mock.callCount(), 0);
  assert.equal(h.calls.length, 1); assert.equal(h.all('discover').length, 1); assert.equal(h.all('apply').length, 0);
});

test('stale workflow and mismatched-session replies cannot be displayed as successful', async t => {
  const h = await opened(t); h.click('apply'); await flush();
  h.reply(h.latest('apply'), null, { ok: false, error: { code: 'stale-workflow', message: 'Workflow replaced' } }); await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent, /workflow or target node changed/);
  assert.equal(h.host.querySelector('.comfy-lora-success'), null);
  h.click('apply'); await flush(); h.reply(h.latest('apply'), result('studio-one', 'added', canvas([], 'different-session', 'workflow-one'))); await flush();
  assert.match(h.host.querySelector('[role="alert"]').textContent, /did not confirm/);
  assert.equal(h.host.querySelector('.comfy-lora-success'), null);
});

test('a result for a different target does not confirm the selected LoRA Studio', async t => {
  const h = await opened(t); h.click('apply'); await flush();
  h.reply(h.latest('apply'), result('unrelated-target')); await flush();
  assert.equal(h.host.querySelector('.comfy-lora-success'), null);
  assert.match(h.host.querySelector('[role="alert"]').textContent, /did not confirm/);
});

test('existing-target apply rejects extra results or an unexpected node creation', async t => {
  const h = await opened(t);
  for (const reply of [
    { ...result(), results: [result().results[0], { targetId: 'another-node', status: 'added' }] },
    { ...result(), created: true },
    { ...result(), results: [] },
  ]) {
    h.click('apply'); await flush(); h.reply(h.latest('apply'), reply); await flush();
    assert.equal(h.host.querySelector('.comfy-lora-success'), null);
    assert.match(h.host.querySelector('[role="alert"]').textContent, /did not confirm/);
  }
});

test('new-node apply requires explicit creation confirmation and an identifiable node', async t => {
  const h = await opened(t, { targets: [] });
  for (const reply of [result('new-node'), { ...result('new-node'), created: false }, { ...result(''), created: true }]) {
    h.click('apply'); await flush(); h.reply(h.latest('apply'), reply); await flush();
    assert.equal(h.host.querySelector('.comfy-lora-success'), null);
    assert.match(h.host.querySelector('[role="alert"]').textContent, /did not confirm/);
  }
});

test('invalid weights are rejected before mapping verification or bridge apply', async t => {
  const h = await opened(t); h.weight('strengthModel', '21'); h.click('apply'); await flush();
  assert.equal(h.calls.length, 1); assert.equal(h.all('apply').length, 0);
  assert.match(h.host.querySelector('[role="alert"]').textContent, /weights between -20 and 20/);
});

test('asset labels and workflow titles remain text rather than executable markup', async t => {
  const h = browser(t), controller = h.controller(), frame = h.frame();
  controller.open({ ...asset, name: '<img src=x onerror=alert(1)>' }); controller.mount(h.host, env); controller.setFrame(frame);
  h.reply(h.latest('discover'), { ...canvas([target('x" onclick="alert(1)')]), workflowName: '<svg onload=alert(1)>' }); await flush();
  assert.equal(h.host.querySelector('img, svg'), null); assert.match(h.host.textContent, /<img src=x/);
  assert.equal(h.host.querySelector('[onclick]'), null);
});
