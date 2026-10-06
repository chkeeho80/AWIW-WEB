import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { setTimeout as pause } from 'node:timers/promises';
import { createPromptsService } from '../backend/prompts.mjs';
import { createPrompts } from '../src/prompts.js';
import { createDraft, composeDraftOutput, draftOutput, finalIsStale } from '../src/prompts-core.js';

const recoveryKey = 'awiw.prompts.recovery.v1';
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
async function until(read, accept) {
  for (let i = 0; i < 250; i++) { const value = await read(); if (accept(value)) return value; await pause(10); }
  assert.fail('Compose state did not settle.');
}

async function fixture(t, seed = () => {}, options = {}) {
  const dataDir = await mkdtemp(path.join(os.tmpdir(), 'awiw-compose-ui-'));
  const service = await createPromptsService({ dataDir });
  const call = async (method, route, body) => (await service.handle({ method, path: '/api/prompts/' + route, body })).data;
  const first = await call('GET', 'state');
  first.state.draft = createDraft({ title: 'Working prompt', positive: 'My own description.', negative: 'Preserved legacy negative.' });
  seed(first.state); await call('PUT', 'state', first);
  const catalog = await call('GET', 'catalog');
  const descriptors = new Map(['fetch','localStorage','document','window','navigator'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  const stored = new Map(), handlers = new Map(), notices = [], feedback = [], clipboard = [];
  const modal = { showModal() {}, addEventListener() {} };
  const root = {
    isConnected: true, innerHTML: '', contains() { return true; }, querySelectorAll() { return []; },
    querySelector(selector) { return selector === '[data-p-dialog]' && this.innerHTML.includes('data-p-dialog') ? modal : null; },
    addEventListener(name, handler, options) {
      if (!handlers.has(name)) handlers.set(name, new Set());
      handlers.get(name).add(handler);
      options?.signal?.addEventListener('abort', () => handlers.get(name).delete(handler), { once: true });
    },
  };
  let client;
  t.after(async () => {
    try {
      client?.unmount();
      await until(() => JSON.parse(stored.get(recoveryKey) || '{}'), value => !value.dirty);
    } finally {
      for (const [key, descriptor] of descriptors) { if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key]; }
      service.close(); await rm(dataDir, { recursive: true, force: true });
    }
  });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => stored.get(key) || null, setItem: (key, value) => stored.set(key, value) } });
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { activeElement: null } });
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener() {} } });
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { clipboard: { async writeText(value) { clipboard.push(value); } } } });
  globalThis.fetch = async (url, options = {}) => {
    assert.ok(String(url).startsWith('/api/prompts/'));
    const route = String(url).slice('/api/prompts/'.length), method = options.method || 'GET';
    if (route === 'ai/status') return Response.json({ runtime: { ready: false, models: [], defaultModelIds: [] }, activeRun: null });
    if (route.startsWith('ai/runs') && method === 'GET') return Response.json({ runs: [] });
    if (method !== 'GET') assert.equal(options.headers['X-AWIW-Request'], '1');
    try { return Response.json(await call(method, route, options.body ? JSON.parse(options.body) : undefined)); }
    catch (error) { return Response.json({ error: { message: error.message } }, { status: error.statusCode || 500 }); }
  };
  client = createPrompts({ icon: () => '', escapeHtml: escape, toast: (message, detail) => { notices.push(message); feedback.push({ message, kind: detail?.kind }); }, navigate() {}, ...options });
  client.mount(root, 'prompt');
  await until(() => root.innerHTML, html => html.includes('data-p-source="positive"'));
  const dispatch = async (name, event) => { await Promise.all([...handlers.get(name)].map(handler => handler(event))); await pause(0); };
  return {
    client, root, catalog, clipboard, notices, feedback, call,
    current: () => JSON.parse(stored.get(recoveryKey)).state,
    recovery: () => JSON.parse(stored.get(recoveryKey)),
    click: (action, value = '') => dispatch('click', { target: { closest: selector => selector === '[data-p-action]' ? { dataset: { pAction: action, pValue: value } } : null } }),
    input: (dataset, value) => dispatch('input', { target: { dataset, value } }),
    change: (dataset, checked) => dispatch('change', { target: { dataset, checked, type: 'checkbox', matches: () => false } }),
  };
}

test('prompt autosave stays quiet and manual save confirms only after persistence completes', async t => {
  const f = await fixture(t);
  await f.input({ pSource: 'positive' }, 'A quietly saved draft.');
  await until(() => f.call('GET', 'state'), value => draftOutput(value.state.draft).positive === 'A quietly saved draft.');
  assert.deepEqual(f.feedback, [], 'routine draft autosave does not notify');

  const realFetch = globalThis.fetch;
  let release, writing = false;
  const pending = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async (url, request = {}) => {
    if (request.method === 'PUT') { writing = true; await pending; }
    return realFetch(url, request);
  };
  try {
    await f.click('save-current'); await until(() => writing, Boolean);
    assert.deepEqual(f.feedback, [], 'a pending disk write is not a saved result');
    assert.equal((await f.call('GET', 'state')).state.saved.length, 0);
    release();
    await until(() => f.feedback, value => value.length === 1);
    assert.equal(f.feedback[0].kind, 'success');
    assert.match(f.feedback[0].message, /Saved to your local prompt collection/);
    const persisted = await f.call('GET', 'state');
    assert.equal(draftOutput(persisted.state.saved[0]).positive, 'A quietly saved draft.');
  } finally { release(); globalThis.fetch = realFetch; }
});

test('failed manual prompt save retains recovery content and notifies failure before a successful retry', async t => {
  const f = await fixture(t), realFetch = globalThis.fetch;
  globalThis.fetch = async (url, request = {}) => request.method === 'PUT'
    ? Response.json({ error: { message: 'Fixture disk unavailable' } }, { status: 503 })
    : realFetch(url, request);
  try {
    await f.input({ pSource: 'positive' }, 'Keep this exact failed-save draft.');
    await f.click('save-current');
    await until(() => f.feedback, value => value.length === 1);
    assert.equal(f.feedback[0].kind, 'error');
    assert.match(f.feedback[0].message, /Could not save prompts: Fixture disk unavailable/);
    assert.doesNotMatch(f.feedback[0].message, /Saved to your local prompt collection/);
    assert.match(f.root.innerHTML, /data-p-action="save-details"/);
    assert.equal(draftOutput(f.current().saved[0]).positive, 'Keep this exact failed-save draft.');
    assert.equal((await f.call('GET', 'state')).state.saved.length, 0);
    globalThis.fetch = realFetch;
    await f.click('retry');
    await until(() => f.feedback, value => value.length === 2);
    assert.equal(f.feedback[1].kind, 'success');
    const persisted = await f.call('GET', 'state');
    assert.equal(persisted.state.saved.length, 1, 'retry does not create another saved asset');
    assert.equal(draftOutput(persisted.state.saved[0]).positive, 'Keep this exact failed-save draft.');
  } finally { globalThis.fetch = realFetch; }
});

test('prompt clipboard feedback waits for the actual write and reports rejected or unavailable clipboard', async t => {
  const f = await fixture(t);
  let complete, copied;
  navigator.clipboard.writeText = value => { copied = value; return new Promise(resolve => { complete = resolve; }); };
  await f.click('copy-current');
  assert.equal(copied, 'My own description.');
  assert.deepEqual(f.feedback, [], 'clipboard invocation alone is not success');
  complete();
  await until(() => f.feedback, value => value.length === 1);
  assert.deepEqual(f.feedback[0], { message: 'Copied', kind: 'success' });

  navigator.clipboard.writeText = async () => { throw new Error('Denied'); };
  await f.click('copy-current');
  await until(() => f.feedback, value => value.length === 2);
  assert.equal(f.feedback[1].kind, 'error');
  assert.match(f.feedback[1].message, /Select the output text and copy it/);
  navigator.clipboard = undefined;
  await f.click('copy-current');
  await until(() => f.feedback, value => value.length === 3);
  assert.equal(f.feedback[2].kind, 'error');
  assert.equal(f.feedback.filter(value => value.kind === 'success').length, 1);
});

test('manual prompt save completes persistence but suppresses obsolete feedback after unmount and remount', async t => {
  for (const failed of [false, true]) await t.test(failed ? 'late failure' : 'late success', async t => {
    const f = await fixture(t), realFetch = globalThis.fetch;
    let release, writing = false;
    const gate = new Promise(resolve => { release = resolve; });
    globalThis.fetch = async (url, request = {}) => {
      if (request.method === 'PUT') {
        writing = true; await gate;
        if (failed) return Response.json({ error: { message: 'Delayed disk failure' } }, { status: 503 });
      }
      return realFetch(url, request);
    };
    try {
      await f.click('save-current'); await until(() => writing, Boolean);
      f.client.unmount(); f.client.mount(f.root, 'prompt'); release();
      if (failed) await until(() => f.root.innerHTML, value => value.includes('Delayed disk failure'));
      else await until(() => f.recovery(), value => !value.dirty);
      await pause(0);
      assert.deepEqual(f.feedback, [], 'the departed manual action must not announce its result in a new mount');
      globalThis.fetch = realFetch;
      if (failed) await f.click('retry'); else await f.click('save-current');
      await until(() => f.feedback, value => value.length === 1);
      assert.equal(f.feedback[0].kind, 'success', 'a current manual action still reports its actual result');
      const persisted = await f.call('GET', 'state');
      assert.equal(persisted.state.saved.length, 1); assert.equal(draftOutput(persisted.state.saved[0]).positive, 'My own description.');
    } finally { release(); globalThis.fetch = realFetch; }
  });
});

test('a delayed prompt save does not announce against a different active working draft', async t => {
  const f = await fixture(t), realFetch = globalThis.fetch;
  let release, writing = false;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async (url, request = {}) => { if (request.method === 'PUT') { writing = true; await gate; } return realFetch(url, request); };
  try {
    await f.click('save-current'); await until(() => writing, Boolean);
    await f.click('new'); assert.equal(draftOutput(f.current().draft).positive, '');
    release(); await until(() => f.recovery(), value => !value.dirty); await pause(0);
    assert.deepEqual(f.feedback, [], 'the former active draft cannot claim a save for the newly selected draft');
    const persisted = await f.call('GET', 'state');
    assert.equal(persisted.state.saved.length, 1, 'suppressing obsolete UI feedback does not cancel the earlier save');
    assert.equal(draftOutput(persisted.state.saved[0]).positive, 'My own description.');
    assert.equal(draftOutput(persisted.state.draft).positive, '');
  } finally { release(); globalThis.fetch = realFetch; }
});

test('late clipboard results cannot notify a new mount or different working draft', async t => {
  for (const outcome of ['unmounted success', 'remounted failure', 'different draft']) await t.test(outcome, async t => {
    const f = await fixture(t), immediateWrite = navigator.clipboard.writeText;
    let resolve, reject;
    navigator.clipboard.writeText = () => new Promise((accept, fail) => { resolve = accept; reject = fail; });
    await f.click('copy-current');
    if (outcome === 'different draft') await f.click('new');
    else { f.client.unmount(); if (outcome === 'remounted failure') f.client.mount(f.root, 'prompt'); }
    if (outcome === 'remounted failure') reject(new Error('Late denied clipboard')); else resolve();
    await pause(0); assert.deepEqual(f.feedback, []);
    navigator.clipboard.writeText = immediateWrite;
    if (outcome === 'unmounted success') f.client.mount(f.root, 'prompt');
    if (outcome === 'different draft') await f.input({ pSource: 'positive' }, 'The current draft.');
    await f.click('copy-current'); await until(() => f.feedback, value => value.length === 1);
    assert.deepEqual(f.feedback[0], { message: 'Copied', kind: 'success' });
  });
});

test('Prompt assets and asset handoff use their owned routes while retaining the working draft', async t => {
  const moves = [], f = await fixture(t, () => {}, { navigate: (...route) => moves.push(route) });
  const working = structuredClone(f.current().draft);
  await f.click('go', 'saved'); assert.deepEqual(moves.at(-1), ['assets', 'prompts']);
  await f.click('go', 'prompt'); assert.deepEqual(moves.at(-1), ['composer', 'prompt']);
  assert.deepEqual(f.current().draft, working);
  await f.click('save-current'); const id = f.current().draft.savedId;
  await f.click('go', 'saved'); await f.click('saved-open', id);
  assert.deepEqual(moves.at(-1), ['composer', 'prompt']);
  f.client.openFromAsset({ positive: 'An imported image prompt.', source: 'image.png' });
  assert.deepEqual(moves.at(-1), ['composer', 'prompt']);
  assert.equal(draftOutput(f.current().draft).positive, 'An imported image prompt.');
  assert.equal(f.current().retainedDrafts.length, 1);
});

test('Compose adds, disables and removes materials independently from written text and hides retired navigation', async t => {
  const f = await fixture(t), style = f.catalog.styles[0], original = structuredClone(f.current().draft.variants);
  assert.doesNotMatch(f.root.innerHTML, /data-p-action="go" data-p-value="(?:library|scratch|styles|colors)"/);
  assert.doesNotMatch(f.root.innerHTML, /data-p-source="negative"/);
  await f.click('material-toggle', `styles:${style.id}`);
  let draft = f.current().draft, material = draft.materials[0];
  assert.equal(draft.materials.length, 1); assert.deepEqual(draft.variants, original);
  assert.equal(composeDraftOutput(draft).positive, 'My own description.\n' + style.natural.join('\n'));
  await f.change({ pMaterialEnabled: material.id }, false);
  draft = f.current().draft; assert.equal(draft.materials[0].enabled, false); assert.equal(composeDraftOutput(draft).positive, 'My own description.');
  await f.change({ pMaterialEnabled: material.id }, true);
  assert.equal(f.current().draft.materials[0].enabled, true);
  await f.click('authoring-format', 'tags');
  assert.equal(f.current().draft.materials[0].text, style.tags.join(', '));
  assert.equal(draftOutput(f.current().draft).positive, 'My own description.', 'format selection must not silently rewrite the user text');
  await f.click('authoring-format', 'natural');
  assert.equal(f.current().draft.materials[0].text, style.natural.join('\n'));
  const duplicatedText = material.text + '\nWritten by me.';
  await f.input({ pSource: 'positive' }, duplicatedText);
  await f.click('material-remove', material.id);
  draft = f.current().draft;
  assert.deepEqual(draft.materials, []); assert.equal(draftOutput(draft).positive, duplicatedText, 'removing a material must not delete matching user text');
  assert.equal(draftOutput(draft).negative, 'Preserved legacy negative.');
});

test('Final stays independent and becomes stale after draft edits; switching tabs never replaces either text', async t => {
  const f = await fixture(t);
  await f.click('finalize'); await f.input({ pFinal: '' }, 'My edited final.');
  const final = structuredClone(f.current().draft.final);
  await f.click('compose-view', 'edit'); await f.input({ pSource: 'positive' }, 'A newer draft.');
  assert.equal(finalIsStale(f.current().draft), true);
  await f.click('compose-view', 'output'); assert.deepEqual(f.current().draft.final, final);
  await f.click('copy-current'); assert.equal(f.clipboard.at(-1), 'My edited final.');
  await f.click('compose-view', 'edit'); await f.click('copy-current');
  assert.equal(f.clipboard.at(-1), 'A newer draft.'); assert.deepEqual(f.current().draft.final, final);
  assert.equal(draftOutput(f.current().draft).positive, 'A newer draft.');
});

test('Save Draft chooses the draft for Saved copy even when an older Final exists, and Save Final updates the same record', async t => {
  const f = await fixture(t);
  await f.click('finalize'); await f.input({ pFinal: '' }, 'Older final.');
  await f.click('compose-view', 'edit'); await f.input({ pSource: 'positive' }, 'New draft to save.');
  await f.click('save-current');
  const id = f.current().draft.savedId;
  assert.equal(f.current().saved.length, 1); assert.equal(f.current().saved[0].savedView, 'draft'); assert.equal(f.current().saved[0].final.text, 'Older final.');
  await f.click('go', 'saved'); await f.click('saved-copy', id); assert.equal(f.clipboard.at(-1), 'New draft to save.');
  await f.click('saved-open', id); await f.click('compose-view', 'output'); await f.click('save-current');
  assert.equal(f.current().saved.length, 1); assert.equal(f.current().saved[0].id, id); assert.equal(f.current().saved[0].savedView, 'final');
  await f.click('go', 'saved'); await f.click('saved-copy', id); assert.equal(f.clipboard.at(-1), 'Older final.');
  const persisted = await until(() => f.call('GET', 'state'), value => value.state.saved[0]?.savedView === 'final');
  assert.equal(draftOutput(persisted.state.saved[0]).positive, 'New draft to save.');
});

test('reopening the active Saved item keeps unsaved draft and Final edits instead of reloading its older snapshot', async t => {
  const f = await fixture(t);
  await f.click('finalize'); await f.click('save-current'); const id = f.current().draft.savedId;
  await f.input({ pFinal: '' }, 'Unsaved final edit.');
  await f.click('compose-view', 'edit'); await f.input({ pSource: 'positive' }, 'Unsaved draft edit.');
  const working = structuredClone(f.current().draft);
  await f.click('go', 'saved'); await f.click('saved-open', id);
  assert.deepEqual(f.current().draft, working); assert.equal(f.current().retainedDrafts.length, 0);
  assert.notEqual(f.current().saved[0].final.text, working.final.text);
  await f.click('compose-view', 'output'); await f.click('copy-current'); assert.equal(f.clipboard.at(-1), 'Unsaved final edit.');
});

test('prompt asset names and tags persist without changing the source, materials, Final or working draft', async t => {
  const f = await fixture(t);
  await f.click('finalize'); await f.input({ pFinal: '' }, 'The stored final.'); await f.click('save-current');
  const id = f.current().draft.savedId, snapshot = structuredClone(f.current().saved[0]);
  await f.input({ pFinal: '' }, 'My unsaved final edit.');
  const working = structuredClone(f.current().draft);
  await f.click('go', 'saved');
  assert.match(f.root.innerHTML, /Prompt assets/); assert.match(f.root.innerHTML, /data-p-action="saved-details"/);
  await f.click('saved-details', id);
  assert.doesNotMatch(f.root.innerHTML, /data-p-edit="content"/, 'metadata edits must not rewrite a saved prompt');
  await f.input({ pEdit: 'title' }, 'Moonlight archive'); await f.input({ pEdit: 'tags' }, 'night, blue, night');
  await f.click('editor-save');
  const persisted = await until(() => f.call('GET', 'state'), value => value.state.saved[0]?.title === 'Moonlight archive');
  const saved = persisted.state.saved[0];
  assert.equal(saved.id, id); assert.deepEqual(saved.tags, ['night', 'blue']);
  for (const key of Object.keys(snapshot).filter(key => !['title','tags','updated_at'].includes(key))) assert.deepEqual(saved[key], snapshot[key], key);
  assert.deepEqual(f.current().draft, working);
  await f.input({ pField: 'query' }, 'blue'); assert.match(f.root.innerHTML, /Moonlight archive/);
  await f.input({ pField: 'query' }, 'not-a-match'); assert.match(f.root.innerHTML, /No matching items/);
  await f.input({ pField: 'query' }, ''); await f.click('delete', 'saved:' + id);
  assert.equal(f.current().saved.length, 1, 'delete waits for confirmation');
  await f.click('cancel'); assert.equal(f.current().saved.length, 1);
  await f.click('delete', 'saved:' + id); await f.click('confirm');
  await until(() => f.call('GET', 'state'), value => value.state.saved.length === 0);
  assert.deepEqual(f.current().draft, working, 'deleting the asset must retain current draft edits');
});

test('Send to ComfyUI exposes only Final and preserves exact edited Unicode text after saving', async t => {
  const sent = [], persisted = [];
  const f = await fixture(t, undefined, { async openComfyPrompt(payload) { persisted.push(await f.call('GET', 'state')); sent.push(payload); } });
  assert.doesNotMatch(f.root.innerHTML, /data-p-action="send-final"/);
  await f.click('send-final'); assert.equal(sent.length, 0, 'the Draft action cannot send implicitly');
  await f.click('compose-view', 'output');
  assert.match(f.root.innerHTML, /data-p-action="send-final"[^>]*disabled/);
  await f.click('send-final'); assert.equal(sent.length, 0, 'no Final must not finalize automatically');
  await f.click('finalize');
  const text = '  달빛 속 고양이 🐈\n\nA quiet scene, (soft light:1.2).\n끝  ';
  await f.input({ pFinal: '' }, text);
  await f.click('compose-view', 'edit'); await f.input({ pSource: 'positive' }, 'Different draft, not sent.');
  await f.click('compose-view', 'output');
  assert.equal(finalIsStale(f.current().draft), true);
  assert.doesNotMatch(f.root.innerHTML, /data-p-action="send-final"[^>]*disabled/);
  await f.click('send-final'); await until(() => sent, value => value.length === 1);
  assert.deepEqual(sent, [{ text, negativePrompt: 'Preserved legacy negative.', name: 'Working prompt' }]);
  assert.equal(persisted[0].state.draft.final.text, text, 'database save finishes before navigation');
  assert.equal(draftOutput(persisted[0].state.draft).positive, 'Different draft, not sent.');
  assert.equal(f.current().saved.length, 0, 'sending does not create a Saved record');
  await f.input({ pFinal: '' }, ' \n '); await f.click('compose-view', 'output');
  assert.match(f.root.innerHTML, /data-p-action="send-final"[^>]*disabled/);
  await f.click('send-final'); assert.equal(sent.length, 1, 'empty Final must not send');
});

test('Saved sends the saved Final snapshot, never an old Final attached to a saved Draft', async t => {
  const sent = [], f = await fixture(t, undefined, { openComfyPrompt: value => sent.push(value) });
  const text = 'Saved 최종본\nSecond line.\n';
  await f.click('finalize'); await f.input({ pFinal: '' }, text); await f.click('save-current');
  const id = f.current().draft.savedId;
  await f.input({ pFinal: '' }, 'Unsaved changes remain in Compose.');
  await f.click('go', 'saved');
  assert.match(f.root.innerHTML, /data-p-action="saved-send"/);
  await f.click('saved-send', id); await until(() => sent, value => value.length === 1);
  assert.deepEqual(sent[0], { text, negativePrompt: 'Preserved legacy negative.', name: 'Working prompt' });
  assert.equal(f.current().draft.final.text, 'Unsaved changes remain in Compose.');
  await f.click('saved-send', 'missing'); assert.equal(sent.length, 1);
  await f.click('saved-open', id); await f.click('compose-view', 'edit'); await f.click('save-current');
  assert.ok(f.current().saved[0].final, 'Draft fixture intentionally retains an old Final');
  await f.click('go', 'saved'); assert.doesNotMatch(f.root.innerHTML, /data-p-action="saved-send"/);
  await f.click('saved-send', id); assert.equal(sent.length, 1);
});

test('Prompts remains independent when no ComfyUI callback is configured', async t => {
  const f = await fixture(t);
  await f.click('finalize'); assert.doesNotMatch(f.root.innerHTML, /data-p-action="send-final"/);
  await f.click('send-final'); await f.click('save-current');
  await f.click('go', 'saved'); assert.doesNotMatch(f.root.innerHTML, /data-p-action="saved-send"/);
  await f.click('saved-send', f.current().draft.savedId);
  assert.equal(f.notices.length, 1, 'only the usual Saved confirmation is shown');
});

test('expanded material categories replace a base pack and random history restores choices without rewriting the subject', async t => {
  const f=await fixture(t),first=f.catalog.styles[0],second=f.catalog.styles[1];
  for(const category of ['composition','lighting','mood','action','camera','environment'])assert.match(f.root.innerHTML,new RegExp(`data-p-action="material" data-p-value="${category}"`));
  await f.click('material-toggle',`styles:${first.id}`);await f.click('material-toggle',`styles:${second.id}`);
  assert.equal(f.current().draft.materials.length,1);assert.equal(f.current().draft.materials[0].sourceId,second.id);
  await f.click('material','lighting');assert.match(f.root.innerHTML,/p-material-illustration/);
  await f.click('material-toggle',`lighting:${f.catalog.lighting[0].id}`);
  const before=structuredClone(f.current().draft),subject=draftOutput(before).positive;
  await f.click('material-lock','styles');await f.click('randomize');
  const random=f.current(),record=random.randomizer.history[0];
  assert.equal(random.draft.materials.find(m=>m.sourceType==='styles').sourceId,second.id);
  assert.equal(random.draft.materials.length,8);assert.equal(draftOutput(random.draft).positive,subject);
  await f.click('undo');assert.deepEqual(f.current().draft,before,'Undo restores the full draft and its previous materials');
  await f.click('random-history');assert.match(f.root.innerHTML,/p-random-dialog/);
  await f.click('random-favorite',record.id);assert.equal(f.current().randomizer.history[0].favorite,true);
  await f.change({pRandomExclude:''},false);assert.equal(f.current().randomizer.excludePrevious,false);
  await f.click('random-restore',record.id);assert.deepEqual(f.current().draft.materials,record.materials);
  assert.equal(draftOutput(f.current().draft).positive,subject);assert.doesNotMatch(f.root.innerHTML,/p-random-dialog/);
  const persisted=await until(()=>f.call('GET','state'),value=>value.state.randomizer.history[0]?.favorite);
  assert.equal(persisted.state.randomizer.locks[0],'styles');
});

test('locking every category never silently overrides the locks or repeats an excluded combination',async t=>{
  const f=await fixture(t);
  for(const category of ['styles','colors','composition','lighting','mood','action','camera','environment'])await f.click('material-lock',category);
  await f.click('randomize');assert.equal(f.current().randomizer.history.length,1);assert.equal(f.current().draft.materials.length,0);
  await f.click('randomize');assert.equal(f.current().randomizer.history.length,1);assert.match(f.notices.at(-1),/All combinations/);
  assert.equal(draftOutput(f.current().draft).positive,'My own description.');
});

test('Send waits for persistence, ignores repeat clicks and stays put after a failed save', async t => {
  const sent = [], f = await fixture(t, undefined, { openComfyPrompt: value => sent.push(value) });
  await f.click('finalize'); await f.input({ pFinal: '' }, 'Pending final.');
  const realFetch = globalThis.fetch;
  let release, saving = false;
  const gate = new Promise(resolve => { release = resolve; });
  globalThis.fetch = async (url, options = {}) => {
    if (options.method === 'PUT') { saving = true; await gate; }
    return realFetch(url, options);
  };
  await f.click('send-final'); await until(() => saving, Boolean);
  await f.click('send-final'); assert.equal(sent.length, 0);
  release(); await until(() => sent, value => value.length === 1);
  globalThis.fetch = async (url, options = {}) => options.method === 'PUT'
    ? Response.json({ error: { message: 'Test disk unavailable' } }, { status: 500 })
    : realFetch(url, options);
  await f.input({ pFinal: '' }, 'Preserve this failed-save final.'); await f.click('send-final');
  await until(() => f.root.innerHTML, value => value.includes('Test disk unavailable'));
  assert.equal(sent.length, 1, 'no navigation after failed persistence');
  assert.equal(f.current().draft.final.text, 'Preserve this failed-save final.', 'recovery copy keeps the edited Final');
  globalThis.fetch = realFetch; await f.click('retry');
});
