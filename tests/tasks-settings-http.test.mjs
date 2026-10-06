import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename, dirname } from 'node:path';
import { createApp } from '../server.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-tasks-settings-http-'));
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => Response.json({ items: [], metadata: {} }) } });
  await listenForFetch(app.server);
  t.after(async () => { await app.close(); assert.equal(dirname(dataDir), tmpdir()); assert.ok(basename(dataDir).startsWith('awiw-tasks-settings-http-'));
    await rm(dataDir, { recursive: true, force: true }); });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  return { app, async request(path, { method = 'GET', body = {}, marked = true } = {}) {
    const response = await fetch(base + path, { method, ...(['GET', 'HEAD'].includes(method) ? {} : {
      headers: { 'Content-Type': 'application/json', ...(marked ? { 'X-AWIW-Request': '1' } : {}) }, body: JSON.stringify(body) }) });
    return { status: response.status, data: method === 'HEAD' ? await response.text() : await response.json() };
  } };
}
const activityId = 'a'.repeat(32);
function record(extra = {}) {
  const now = new Date().toISOString();
  return { id: activityId, domain: 'comfy', action: 'workflow', status: 'running', titleEn: 'Test execution', titleKo: '실행 테스트',
    createdAt: now, updatedAt: now, detail: { facts: [], errors: [], log: 'first\nsecond\nBearer secret-value\nlast' }, ...extra };
}
test('application HTTP and internal Settings operations share commits, cache effects and safe reads', async t => {
  const f = await fixture(t); let credentials = 0, ratings = 0;
  f.app.curate.resetProviderCache = async () => { credentials++; };
  f.app.curate.invalidateContentRatings = async () => { ratings++; };
  assert.ok(Object.isFrozen(f.app.operations));
  assert.deepEqual((await f.request('/api/settings')).data, await f.app.operations.settings.readSettings());
  await f.app.operations.settings.saveAssetNavigationSettings({ visibility: 'show' });
  assert.equal((await f.request('/api/components/settings')).data.visible, true);
  await f.request('/api/settings/asset-navigation', { method: 'POST', body: { visibility: 'hide' } });
  assert.equal((await f.app.components.operations.readSettings()).visible, false);
  const denied = await f.request('/api/settings/civitai', { method: 'POST', body: { apiKey: 'no-commit' }, marked: false });
  assert.equal(denied.status, 403); assert.equal(credentials, 0);
  const saved = await f.request('/api/settings/civitai', { method: 'POST', body: { apiKey: 'first-fixture-key', mediaEnabled: false } });
  assert.equal(saved.status, 200); assert.equal(credentials, 1);
  await f.app.operations.settings.saveCivitaiSettings({ apiKey: 'second-fixture-key' }); assert.equal(credentials, 2);
  await f.request('/api/civitai/settings', { method: 'POST', body: { apiKey: 'legacy-fixture-key' } }); assert.equal(credentials, 3);
  assert.ok(!JSON.stringify((await f.request('/api/settings')).data).includes('fixture-key'));
  await f.app.operations.settings.saveContentRatings({ levels: ['PG'] }); assert.equal(ratings, 1);
  const same = await f.request('/api/civitai/content-ratings', { method: 'POST', body: { levels: ['PG'] } });
  assert.equal(same.status, 200); assert.equal(ratings, 1);
  const checked = await f.request('/api/settings/civitai/check', { method: 'POST' });
  assert.equal(checked.status, 200); assert.equal(checked.data.status, 'reachable'); assert.match(checked.data.note, /individual resources/);
  assert.deepEqual(await f.request('/api/settings', { method: 'HEAD' }), { status: 200, data: '' });
  f.app.curate.resetProviderCache = async () => { throw new Error('contains sensitive implementation details'); };
  const committed = await f.request('/api/settings/civitai', { method: 'POST', body: { apiKey: 'committed-fixture-key' } });
  assert.equal(committed.status, 503); assert.equal(committed.data.error.committed, true);
  assert.doesNotMatch(committed.data.error.message, /sensitive implementation/);
  assert.equal(f.app.civitai.tokenProvider(), 'committed-fixture-key');
});
test('Activity HTTP exposes task-id controls, bounded redacted logs and stale action rejection', async t => {
  const f = await fixture(t), owners = [];
  f.app.comfy.execution.cancel = async (environmentId, value) => { owners.push({ environmentId, value }); return { requested: true }; };
  f.app.activity.store.record(record({ controls: [{ action: 'cancel', method: 'POST', url: '/api/comfy/environments/env-one/cancel', body: { promptId: 'owned-prompt' } }] }));
  assert.deepEqual((await f.request('/api/activity/tasks')).data, await f.app.operations.activity.listTasks());
  const page = (await f.request('/api/activity/' + activityId + '/log?limit=6')).data;
  assert.equal(page.text, 'first\n'); assert.equal(page.hasMore, true);
  const tail = (await f.request('/api/activity/' + activityId + '/log?after=' + encodeURIComponent(page.nextCursor))).data;
  assert.doesNotMatch(tail.text, /secret-value/); assert.match(tail.text, /redacted/);
  assert.equal((await f.request('/api/activity/' + activityId + '/control', { method: 'POST', body: { action: 'cancel', url: '/api/settings/civitai' } })).status, 400);
  assert.equal((await f.request('/api/activity/' + activityId + '/control', { method: 'POST', body: { action: 'cancel' }, marked: false })).status, 403);
  const controlled = await f.request('/api/activity/' + activityId + '/control', { method: 'POST', body: { action: 'cancel' } });
  assert.equal(controlled.status, 200); assert.deepEqual(owners, [{ environmentId: 'env-one', value: { promptId: 'owned-prompt' } }]);
  f.app.activity.store.record(record({ status: 'complete', controls: [] }));
  assert.equal((await f.request('/api/activity/' + activityId + '/control', { method: 'POST', body: { action: 'cancel' } })).status, 409);
  assert.equal(owners.length, 1);
  await f.request('/api/activity/' + activityId + '/dismiss', { method: 'POST' });
  assert.ok((await f.app.operations.activity.getActivity({ activityId })).dismissedAt);
  assert.equal((await f.app.operations.activity.listActivity({ view: 'history' })).total, 1);
});

test('application shutdown drains a direct task control before closing its owner', async t => {
  const f = await fixture(t); let release, enter, finished = false, ownerClosed = false;
  const started = new Promise(resolve => { enter = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const closeOwner = f.app.components.close;
  f.app.components.close = async () => { assert.equal(finished, true); ownerClosed = true; await closeOwner(); };
  f.app.activity.setTaskController(async () => { enter(); await gate; finished = true; return { requested: true }; });
  f.app.activity.store.record(record({ controls: [{ action: 'cancel', method: 'POST', url: '/api/comfy/environments/env-one/cancel', body: { promptId: 'owned-prompt' } }] }));
  const call = f.app.operations.activity.controlTask({ activityId, action: 'cancel' }); await started;
  const closing = f.app.close();
  await new Promise(resolve => setImmediate(resolve)); assert.equal(ownerClosed, false);
  release(); await call; await closing; assert.equal(ownerClosed, true);
});
