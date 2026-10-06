import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, basename, dirname } from 'node:path';
import { createApp } from '../server.mjs';
import { activityId as hashedId } from '../backend/activity-store.mjs';

const id = number => number.toString(16).padStart(32, '0');
function record(number, status = 'running', extra = {}) {
  const now = new Date().toISOString();
  return { id: id(number), domain: 'comfy', action: 'execution', status, titleEn: 'Fixture task', titleKo: '테스트 작업',
    createdAt: now, updatedAt: now, detail: { facts: [], errors: [], log: 'Local fixture log' }, ...extra };
}
const cancelControl = { action: 'cancel', method: 'POST', url: '/api/comfy/environments/fixture/cancel', body: { promptId: 'owned-fixture' } };

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-mcp-task-http-'));
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => Response.json({ items: [], metadata: {} }) } });
  await listenForFetch(app.server);
  t.after(async () => {
    await app.close();
    assert.equal(dirname(dataDir), tmpdir());
    assert.ok(basename(dataDir).startsWith('awiw-mcp-task-http-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + app.server.address().port;
  return { app, async post(path, body = {}, marked = true) {
    const response = await fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json',
      ...(marked ? { 'X-AWIW-Request': '1' } : {}) }, body: JSON.stringify(body) });
    const text = await response.text();
    return { status: response.status, data: JSON.parse(text), bytes: Buffer.byteLength(text) };
  } };
}

test('Task summary dispatch bounds a large owner result while preserving default HTTP response', async t => {
  const f = await fixture(t), payload = { requested: false, job: { graph: 'x'.repeat(4 * 1024 * 1024 + 1000),
    path: 'C:\\private-fixture\\model.safetensors', settings: { privateSetting: 'do not expose' } } };
  let calls = 0;
  f.app.activity.setTaskController(() => { calls++; return payload; });
  f.app.activity.store.record(record(1, 'running', { controls: [cancelControl] }));
  const route = '/api/activity/' + id(1) + '/control';
  const summary = await f.post(route + '?view=summary', { action: 'cancel' });
  assert.equal(summary.status, 200);
  assert.deepEqual(summary.data, { activityId: id(1), action: 'cancel', dispatched: true, requested: false });
  assert.ok(summary.bytes < 200);
  assert.doesNotMatch(JSON.stringify(summary.data), /private|graph|settings|path/);
  const full = await f.post(route, { action: 'cancel' });
  assert.equal(full.status, 200); assert.ok(full.bytes > 4 * 1024 * 1024);
  assert.deepEqual(full.data, payload); assert.equal(calls, 2);
  f.app.activity.setTaskController(() => ({ requested: 'false', status: 'running', privateData: payload }));
  const booleanOnly = await f.post(route + '?view=summary', { action: 'cancel' });
  assert.deepEqual(booleanOnly.data, { activityId: id(1), action: 'cancel', dispatched: true });
});

test('Task mutation summary validates query and existing action guards before dispatch', async t => {
  const f = await fixture(t); let calls = 0;
  f.app.activity.setTaskController(() => { calls++; return { requested: true }; });
  f.app.activity.store.record(record(1, 'running', { controls: [cancelControl] }));
  const routes = [
    ['/api/activity/' + id(1) + '/control', { action: 'cancel' }],
    ['/api/activity/' + id(1) + '/dismiss', {}],
    ['/api/activity/dismiss-completed', {}],
  ];
  for (const [route, body] of routes) {
    for (const query of ['view=full', 'view=', 'unknown=summary', 'view=summary&view=summary', 'view=summary&unknown=value']) {
      assert.equal((await f.post(route + '?' + query, body)).status, 400);
    }
  }
  const controlRoute = routes[0][0] + '?view=summary';
  assert.equal((await f.post(controlRoute, { action: 'cancel' }, false)).status, 403);
  assert.equal((await f.post(controlRoute, { action: 'arbitrary' })).status, 400);
  assert.equal((await f.post(controlRoute, { action: 'cancel', url: '/api/settings' })).status, 400);
  assert.equal((await f.post(controlRoute, { action: 'retry' })).status, 409);
  assert.equal((await f.post('/api/activity/' + id(99) + '/control?view=summary', { action: 'cancel' })).status, 404);
  assert.equal(calls, 0);
  assert.equal((await f.app.operations.activity.getActivity({ activityId: id(1) })).dismissedAt, null);
  f.app.activity.store.record(record(1, 'complete', { controls: [] }));
  assert.equal((await f.post(controlRoute, { action: 'cancel' })).status, 409); assert.equal(calls, 0);
});

test('Task dismissal summaries retain history and bulk dismissal leaves attention tasks visible', async t => {
  const f = await fixture(t);
  for (const [index, status] of ['complete', 'canceled', 'failed', 'partial', 'interrupted', 'running'].entries()) {
    f.app.activity.store.record(record(index + 1, status));
  }
  const dismiss = await f.post('/api/activity/' + id(3) + '/dismiss?view=summary');
  assert.equal(dismiss.status, 200);
  assert.deepEqual(dismiss.data, { activityId: id(3), status: 'failed', dismissedAt: dismiss.data.dismissedAt, historyRetained: true });
  assert.ok(Number.isFinite(Date.parse(dismiss.data.dismissedAt)));
  assert.doesNotMatch(JSON.stringify(dismiss.data), /detail|log|controls/);
  assert.equal((await f.post('/api/activity/' + id(6) + '/dismiss?view=summary')).status, 409);
  const bulk = await f.post('/api/activity/dismiss-completed?view=summary');
  assert.deepEqual(bulk.data, { dismissed: 2, historyRetained: true });
  assert.deepEqual((await f.app.operations.activity.listTasks()).items.map(item => item.id).sort(), [id(4), id(5), id(6)]);
  assert.equal((await f.app.operations.activity.listActivity({ view: 'history' })).total, 6);
  assert.deepEqual((await f.post('/api/activity/dismiss-completed')).data, { dismissed: 0 });
  const defaultDismiss = await f.post('/api/activity/' + id(4) + '/dismiss');
  assert.equal(defaultDismiss.data.id, id(4)); assert.equal(defaultDismiss.data.detail.log, 'Local fixture log');
  assert.ok(defaultDismiss.data.dismissedAt); assert.equal(defaultDismiss.data.historyRetained, undefined);
  assert.equal((await f.app.operations.activity.listActivity({ view: 'history' })).total, 6);
});

test('Model Hub Activity retry controls match the owner supported failure states', async t => {
  const f = await fixture(t), job = 'fixture-model-hub-job';
  for (const status of ['partial', 'complete', 'failed', 'canceled', 'interrupted']) {
    f.app.activity.capture({ kind: 'comfy-model-download', data: { id: job, environmentId: 'fixture', status,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() } });
    const item = await f.app.operations.activity.getActivity({ activityId: hashedId('comfy-model-download:' + job) });
    assert.deepEqual(item.controls.map(control => control.action), ['failed', 'canceled', 'interrupted'].includes(status) ? ['retry'] : []);
  }
});
