import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createApp } from '../server.mjs';

async function until(read, predicate) {
  for (let attempt = 0; attempt < 100; attempt++) {
    const value = await read();
    if (predicate(value)) return value;
    await delay(10);
  }
  assert.fail('The fixture operation did not reach its expected state.');
}

async function fixture(t) {
  const sandbox = resolve('.development', 'runs');
  await mkdir(sandbox, { recursive: true });
  const root = await mkdtemp(join(sandbox, 'activity-integration-'));
  const dataDir = join(root, '.awiw-data'), originalFetch = globalThis.fetch, external = [];
  let app, base;
  const rejectExternal = async url => { external.push(String(url)); throw new Error('This Activity fixture must not contact another service.'); };
  globalThis.fetch = rejectExternal;
  t.after(async () => {
    try { await app?.close(); }
    finally {
      globalThis.fetch = originalFetch;
      const target = resolve(root);
      assert.ok(target.startsWith(sandbox + sep) && target.split(sep).at(-1).startsWith('activity-integration-'));
      await rm(target, { recursive: true, force: true });
    }
  });
  async function start() {
    app = await createApp({ dataDir, civitaiOptions: { fetchImpl: rejectExternal } });
    await listenForFetch(app.server);
    base = 'http://127.0.0.1:' + app.server.address().port;
  }
  await start();
  return {
    root, external, get app() { return app; },
    async restart() { await app.close(); app = null; await start(); },
    async request(path, { method = 'GET', body, guard = true } = {}) {
      const mutation = !['GET', 'HEAD'].includes(method);
      const response = await originalFetch(base + path, { method, ...(mutation ? {
        headers: { 'Content-Type': 'application/json', ...(guard ? { 'X-AWIW-Request': '1' } : {}) },
        body: JSON.stringify(body || {}),
      } : {}) });
      return { status: response.status, data: await response.json() };
    },
  };
}

test('server records committed Saved prompts, keeps working-draft autosaves quiet, and retains dismissal after restart', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/activity?view=history')).data.total, 0);
  let document = (await f.request('/api/prompts/state')).data;
  document.state.draft.title = 'Working draft only';
  document = (await f.request('/api/prompts/state', { method: 'PUT', body: document })).data;
  assert.equal((await f.request('/api/activity?view=history')).data.total, 0);
  document.state.saved.push({ id: 'saved-fixture', title: 'Saved 한글 prompt', positive: 'Do not copy this private prompt into Activity.' });
  const saved = await f.request('/api/prompts/state', { method: 'PUT', body: document });
  assert.equal(saved.status, 200);
  const history = (await f.request('/api/activity?view=history&domain=prompts')).data;
  assert.equal(history.total, 1, 'A fast save is recorded before any UI or background poll');
  const item = history.items[0];
  assert.equal(item.action, 'prompt-saved'); assert.equal(item.target, 'Saved 한글 prompt');
  assert.doesNotMatch(JSON.stringify((await f.request('/api/activity/' + item.id)).data), /Do not copy this private prompt/);
  assert.equal((await f.request('/api/activity/' + item.id + '/dismiss', { method: 'POST', guard: false })).status, 403);
  assert.equal((await f.request('/api/activity/' + item.id + '/dismiss', { method: 'POST' })).status, 200);
  assert.equal((await f.request('/api/activity?view=tasks&domain=prompts')).data.total, 0);
  assert.equal((await f.request('/api/activity?view=history&domain=prompts')).data.total, 1);
  assert.equal((await f.request('/api/prompts/state')).data.state.saved.length, 1, 'Dismissal does not remove the saved prompt');
  await f.restart();
  const restored = (await f.request('/api/activity?view=history&domain=prompts')).data;
  assert.equal(restored.total, 1, 'Importing existing Saved entries must not duplicate a recorded save');
  assert.equal(restored.items[0].id, item.id);
  assert.equal((await f.request('/api/activity?view=tasks&domain=prompts')).data.total, 0, 'A dismissed task must not reappear after restart');
  assert.equal(f.external.length, 0);
});

test('fast empty-folder registration, scan and removal retain readable history without deleting the folder', async t => {
  const f = await fixture(t), folder = join(f.root, 'Readable Models');
  await mkdir(folder);
  const added = await f.request('/api/model-sources/batch', { method: 'POST', body: { paths: [folder], autoSync: false } });
  assert.equal(added.status, 200); assert.equal(added.data.registered, 1);
  const source = added.data.items[0].source;
  await until(() => f.app.library.listSources(), sources => sources[0]?.status === 'ready' && !f.app.library.isSourceBusy(source.id));
  const before = (await f.request('/api/activity?view=history&domain=assets')).data;
  const scan = before.items.find(item => item.action === 'scan');
  assert.ok(scan, 'Even an empty scan completed between polls is recorded');
  assert.equal(scan.status, 'complete');
  assert.equal(before.items.filter(item => item.action === 'folder-registered').length, 1);
  assert.equal((await f.request('/api/model-sources/' + source.id, { method: 'DELETE' })).status, 200);
  const history = (await f.request('/api/activity?view=history&domain=assets')).data;
  for (const action of ['folder-registered', 'folder-removed']) {
    const record = history.items.find(item => item.action === action);
    assert.ok(record, action + ' should be retained');
    assert.equal(record.target, 'Readable Models');
    const detail = (await f.request('/api/activity/' + record.id)).data.detail;
    assert.ok(detail.facts.some(fact => fact.value === folder));
  }
  assert.deepEqual((await f.request('/api/activity/' + scan.id)).data.controls, [], 'Unregistered folders must not expose stale scan actions');
  assert.equal((await stat(folder)).isDirectory(), true, 'Removing the registration preserves its physical target');
  const identities = history.items.map(item => item.id).sort();
  assert.equal((await f.request('/api/activity/dismiss-completed', { method: 'POST' })).status, 200);
  await f.restart();
  assert.deepEqual((await f.request('/api/activity?view=history&domain=assets')).data.items.map(item => item.id).sort(), identities);
  assert.equal((await f.request('/api/model-sources')).data.items.length, 0);
  assert.equal((await stat(folder)).isDirectory(), true);
  assert.equal(f.external.length, 0);
});

test('reading Tasks and Activity does not poll the Comfy network or legacy per-domain jobs endpoints', async t => {
  const f = await fixture(t);
  const registered = await f.request('/api/comfy/environments', { method: 'POST', body: { name: 'Offline fixture', url: 'http://127.0.0.1:65431/' } });
  assert.equal(registered.status, 201);
  let legacyEvents = 0;
  const handle = f.app.comfy.handle;
  f.app.comfy.handle = context => { if (context.path === '/api/comfy/events') legacyEvents++; return handle(context); };
  for (const view of ['tasks', 'history']) {
    const response = await f.request('/api/activity?view=' + view);
    assert.equal(response.status, 200); assert.ok(Array.isArray(response.data.items));
  }
  assert.equal(legacyEvents, 0);
  assert.equal(f.external.length, 0, 'Viewing local activity must not require ComfyUI to be online');
});

test('HTTP watch preferences record actual changes with their folder name and skip repeated assignments', async t => {
  const f = await fixture(t), folder = join(f.root, 'Watched Models');
  await mkdir(folder);
  const added = await f.request('/api/model-sources/batch', { method: 'POST', body: { paths: [folder], autoSync: false } });
  assert.equal(added.status, 200);
  const source = added.data.items[0].source;
  await until(() => f.app.library.listSources(), sources => sources[0]?.status === 'ready' && !f.app.library.isSourceBusy(source.id));
  const initial = (await f.request('/api/model-actions/watch')).data.items.find(item => item.sourceId === source.id);
  assert.equal(typeof initial.enabled, 'boolean');
  const changes = async () => (await f.request('/api/activity?view=history&domain=assets')).data.items.filter(item => item.action === 'folder-watch');
  const assign = enabled => f.request('/api/model-actions/watch', { method: 'PUT', body: { sourceId: source.id, enabled, debounceMs: initial.debounceMs } });
  assert.equal((await changes()).length, 0);
  assert.equal((await assign(initial.enabled)).status, 200);
  assert.equal((await changes()).length, 0, 'Reapplying the current setting is not a new user change');
  assert.equal((await assign(!initial.enabled)).status, 200);
  const recorded = await changes();
  assert.equal(recorded.length, 1);
  assert.equal(recorded[0].target, 'Watched Models');
  assert.equal(recorded[0].route, '#assets/models');
  assert.equal(recorded[0].titleEn, initial.enabled ? 'Folder watching disabled' : 'Folder watching enabled');
  const detail = (await f.request('/api/activity/' + recorded[0].id)).data.detail;
  assert.ok(detail.facts.some(fact => fact.value === folder), 'The detail preserves the readable folder path');
  assert.equal((await assign(!initial.enabled)).status, 200);
  assert.deepEqual((await changes()).map(item => item.id), [recorded[0].id], 'Repeating the changed value must not duplicate history');
  assert.equal(f.external.length, 0);
});
