import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { createActivityService } from '../backend/activity.mjs';
import { createActivityStore } from '../backend/activity-store.mjs';

const id = n => n.toString(16).padStart(32, '0');
const record = (n, status = 'complete', extra = {}) => ({ id: id(n), domain: 'assets', action: 'scan', status, titleEn: 'Folder scan', titleKo: '폴더 스캔', target: 'Pictures', createdAt: '2026-09-25T12:00:00Z', updatedAt: '2026-09-25T12:00:00Z', detail: { facts: [], errors: [] }, ...extra });
const deferred = () => { let resolve; const promise = new Promise(done => resolve = done); return { promise, resolve }; };

async function fixture(t) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-activity-ops-'));
  let now = Date.parse('2026-09-25T12:00:00Z');
  const open = () => createActivityService({ dataDir, clock: () => now, pollMs: 3600000 });
  let service = await open();
  const sql = new DatabaseSync(join(dataDir, 'activity.sqlite3'));
  t.after(async () => {
    await service.close();sql.close();
    const child = relative(tmpdir(), dataDir);
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, sql, get service() { return service; }, advance(ms) { now += ms; }, async reopen() { await service.close();service = await open();return service; } };
}

test('Activity exposes frozen Promise operations with copied filters, nested results and existing Tasks policy', async t => {
  const f = await fixture(t), ops = f.service.operations;
  assert.ok(Object.isFrozen(ops));
  assert.deepEqual(Object.keys(ops), ['listActivity', 'listTasks', 'listActiveWork', 'getActivity', 'dismissTask', 'dismissSelectedTasks', 'dismissCompletedTasks', 'readActivityLog', 'controlTask']);
  f.service.store.record(record(1));f.service.store.record(record(2, 'failed'));f.service.store.record(record(3, 'paused'));
  const input = { view: 'history', domain: 'assets', limit: 1 }, pending = ops.listActivity(input);
  assert.ok(pending instanceof Promise);input.domain = 'comfy';input.limit = 500;
  const page = await pending;assert.equal(page.total, 3);assert.equal(page.items.length, 1);
  const selected = await ops.getActivity({ activityId: id(2) });selected.detail.facts.push({ value: 'caller mutation' });selected.controls.push({ action: 'cancel' });
  assert.deepEqual((await ops.getActivity({ activityId: id(2) })).detail.facts, []);
  assert.deepEqual((await ops.getActivity({ activityId: id(2) })).controls, []);
  await ops.dismissTask({ activityId: id(2) });f.advance(11 * 60000);
  assert.deepEqual((await ops.listTasks()).items.map(item => item.id), [id(3)]);
  assert.equal((await ops.listActivity({ view: 'history' })).total, 3);
  await f.reopen();assert.ok((await f.service.operations.getActivity({ activityId: id(2) })).dismissedAt);
  assert.equal((await f.service.operations.dismissCompletedTasks()).dismissed, 1);
  assert.equal((await f.service.operations.listActivity({ view: 'history' })).total, 3);
});

test('validated Activity inputs reject unsupported fields, invalid options and pre-aborted changes', async t => {
  const f = await fixture(t), ops = f.service.operations;
  f.service.store.record(record(1));
  for (const input of [null, [], new Date(), { callback() {} }, { domain: ['assets'] }, { url: '/api/settings' }, { get domain() { assert.fail('Input accessors must not run.'); } }]) await assert.rejects(ops.listActivity(input), { statusCode: 400 });
  for (const options of [null, [], { signal: null }, { signal: {} }, { invented: true }]) await assert.rejects(ops.listActivity({}, options), { statusCode: 400 });
  await assert.rejects(ops.listTasks({ view: 'history' }), { statusCode: 400 });
  for (const activityId of ['', 1, 'invalid']) await assert.rejects(ops.getActivity({ activityId }), { statusCode: 400 });
  const controller = new AbortController();controller.abort();
  await assert.rejects(ops.dismissTask({ activityId: id(1) }, { signal: controller.signal }), { statusCode: 499 });
  await assert.rejects(ops.dismissCompletedTasks({}, { signal: controller.signal }), { statusCode: 499 });
  assert.equal(f.service.store.read(id(1)).dismissedAt, null);
  f.service.stop();for (const run of Object.values(ops)) await assert.rejects(run(), { statusCode: 503 });
  // Producer completion events remain writable until the SQLite drain finishes.
  f.service.capture({ kind: 'change', data: { domain: 'assets', action: 'favorite', titleEn: 'Favorite changed' } });
  assert.equal(f.service.store.list({ view: 'history' }).total, 2);
});

test('Activity HTTP keeps envelopes and gives GET and HEAD the same reads and validation', async t => {
  const f = await fixture(t), service = f.service;
  service.store.record(record(1, 'failed', { detail: { facts: [], errors: [], log: 'Bounded output' } }));
  for (const path of ['/api/activity', '/api/activity/tasks', '/api/activity/' + id(1), '/api/activity/' + id(1) + '/log']) {
    const get = await service.handle({ method: 'GET', path });
    assert.deepEqual(await service.handle({ method: 'HEAD', path }), get);
  }
  const listed = await service.handle({ method: 'GET', path: '/api/activity', query: new URLSearchParams('view=history&domain=assets&limit=1') });
  assert.deepEqual(listed, { data: await service.operations.listActivity({ view: 'history', domain: 'assets', limit: '1' }) });
  assert.equal(await service.handle({ method: 'GET', path: '/api/settings' }), null);
  await assert.rejects(service.handle({ method: 'HEAD', path: '/api/activity', query: new URLSearchParams('scope=unknown') }), { statusCode: 400 });
  await assert.rejects(service.handle({ method: 'POST', path: '/api/activity/' + id(1) + '/control', body: { action: 'cancel', url: '/api/settings' } }), { statusCode: 400 });
  await assert.rejects(service.handle({ method: 'PUT', path: '/api/activity' }), { statusCode: 404 });
});

test('Activity log pages redact credentials, follow appended output and reject replaced or foreign cursors', async t => {
  const f = await fixture(t), service = f.service, ops = service.operations;
  const log = 'Begin\nBearer PRIVATE\ntoken=TOPSECRET secret=HIDDEN\nEnd';
  service.store.record(record(1, 'running', { detail: { facts: [], errors: [], log } }));
  let page = await ops.readActivityLog({ activityId: id(1), limit: 7 }), text = page.text;
  assert.equal(page.complete, false);assert.equal(page.hasMore, true);assert.equal(page.truncated, true);assert.equal(page.storedTruncated, false);
  while (page.hasMore) { page = await ops.readActivityLog({ activityId: id(1), after: page.nextCursor, limit: 7 });text += page.text; }
  assert.doesNotMatch(text, /PRIVATE|TOPSECRET|HIDDEN/);assert.match(text, /redacted/);assert.equal(page.truncated, false);
  const cursor = page.nextCursor;
  service.store.record(record(1, 'complete', { detail: { facts: [], errors: [], log: log + '\nDone' } }));
  const appended = await ops.readActivityLog({ activityId: id(1), after: cursor });
  assert.equal(appended.text, '\nDone');assert.equal(appended.complete, true);
  service.store.record(record(2, 'complete', { detail: { facts: [], errors: [], log } }));
  await assert.rejects(ops.readActivityLog({ activityId: id(2), after: cursor }), { statusCode: 400 });
  service.store.record(record(1, 'complete', { detail: { facts: [], errors: [], log: 'Replacement output' } }));
  await assert.rejects(ops.readActivityLog({ activityId: id(1), after: cursor }), { statusCode: 409 });
  for (const input of [{ after: 'bad' }, { limit: 0 }, { limit: 60001 }, { limit: true }]) await assert.rejects(ops.readActivityLog({ activityId: id(1), ...input }), { statusCode: 400 });
});

test('retained log cutoffs are disclosed without changing the established 60000-character record limit', async t => {
  const f = await fixture(t), service = f.service;
  service.capture({ kind: 'comfy-job', data: { id: 'long-job', kind: 'diagnostic', status: 'complete', environmentId: 'test', createdAt: '2026-09-25T12:00:00Z', output: 'x'.repeat(60001) } });
  const item = (await service.operations.listActivity({ view: 'history' })).items[0];
  const page = await service.operations.readActivityLog({ activityId: item.id, limit: 60000 });
  assert.equal(page.text.length, 60000);assert.equal(page.storedTruncated, true);assert.equal(page.truncated, true);assert.equal(page.hasMore, false);assert.equal(page.complete, true);
});

test('task controls re-read supported stored actions, freeze copies and drain admitted work before SQLite closes', async t => {
  const f = await fixture(t), service = f.service, entered = deferred(), release = deferred(), calls = [];
  const control = { action: 'cancel', labelEn: 'Cancel', labelKo: '취소', method: 'POST', url: '/api/prompts/ai/runs/test/cancel', body: {} };
  service.store.record(record(1, 'running', { controls: [control] }));
  service.setTaskController(async request => {
    calls.push(request);entered.resolve();await release.promise;
    service.store.record(record(1, 'canceled', { detail: { facts: [], errors: [], log: 'Canceled locally.' } }));
    return { activityId: request.activityId, status: 'canceled' };
  });
  const input = { activityId: id(1), action: 'cancel' }, pending = service.operations.controlTask(input);input.action = 'retry';
  await entered.promise;assert.equal(calls[0].action, 'cancel');assert.ok(Object.isFrozen(calls[0].currentControl));assert.ok(Object.isFrozen(calls[0].currentControl.body));assert.ok(Object.isFrozen(calls[0].activity.detail));
  let closed = false;const closing = service.close();assert.equal(service.close(), closing);closing.then(() => closed = true);
  await Promise.resolve();assert.equal(closed, false);assert.equal(service.store.read(id(1)).status, 'running');
  await assert.rejects(service.operations.listTasks(), { statusCode: 503 });
  release.resolve();assert.deepEqual(await pending, { activityId: id(1), status: 'canceled' });await closing;
  const reopened = await f.reopen();assert.equal((await reopened.operations.getActivity({ activityId: id(1) })).status, 'canceled');
  reopened.setTaskController(() => { assert.fail('Obsolete control was dispatched.'); });
  reopened.store.record(record(2, 'running', { controls: [control] }));
  const stale = reopened.operations.controlTask({ activityId: id(2), action: 'cancel' });
  reopened.store.record(record(2, 'complete', { controls: [] }));
  await assert.rejects(stale, { statusCode: 409 });
  await assert.rejects(reopened.operations.controlTask({ activityId: id(2), action: 'arbitrary' }), { statusCode: 400 });
  reopened.store.record(record(3, 'running', { controls: [control] }));
  const ownerResult = { requested: true, detail: undefined, nested: { flag: true } };
  reopened.setTaskController(() => ownerResult);
  const returned = await reopened.operations.controlTask({ activityId: id(3), action: 'cancel' });
  assert.deepEqual(returned, ownerResult);returned.nested.flag = false;assert.equal(ownerResult.nested.flag, true);
  await assert.rejects(reopened.operations.controlTask({ activityId: id(3), action: 'cancel', detail: undefined }), { statusCode: 400 });
});

test('owner shutdown can drain internal task controls while retaining final producer events', async t => {
  const f = await fixture(t), service = f.service, entered = deferred(), release = deferred();
  service.store.record(record(1, 'running', { controls: [{ action: 'cancel', method: 'POST', url: '/api/prompts/ai/runs/owned/cancel', body: {} }] }));
  service.setTaskController(async () => { entered.resolve();await release.promise;service.store.record(record(1, 'canceled'));return { requested: true }; });
  const controlling = service.operations.controlTask({ activityId: id(1), action: 'cancel' });await entered.promise;
  service.stop();const drained = service.drainOperations();let complete = false;drained.then(() => complete = true);
  await Promise.resolve();assert.equal(complete, false);
  await assert.rejects(service.operations.controlTask({ activityId: id(1), action: 'cancel' }), { statusCode: 503 });
  release.resolve();assert.deepEqual(await controlling, { requested: true });await drained;
  assert.equal(service.store.read(id(1)).status, 'canceled');
  service.capture({ kind: 'change', data: { domain: 'assets', action: 'final-producer-event', titleEn: 'Producer stopped' } });
  assert.equal(service.store.list({ view: 'history' }).total, 2);
  await service.close();const reopened = await f.reopen();
  assert.equal((await reopened.operations.listActivity({ view: 'history' })).total, 2);
});

test('record write failures do not poison fingerprint retries or commit capture checkpoints', async t => {
  const f = await fixture(t), service = f.service;
  f.sql.exec("CREATE TRIGGER reject_record BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'Injected Activity insert failure'); END;");
  assert.throws(() => service.store.record(record(1)), /Injected Activity insert failure/);
  f.sql.exec('DROP TRIGGER reject_record');service.store.record(record(1));assert.equal(service.store.read(id(1)).status, 'complete');
  f.sql.exec("CREATE TRIGGER reject_import BEFORE INSERT ON activity WHEN NEW.domain='prompts' BEGIN SELECT RAISE(ABORT,'Injected checkpoint failure'); END;");
  const event = { kind: 'prompt-saved', imported: true, data: { id: 'saved-one', action: 'saved', updatedAt: '2026-09-25T12:00:00Z', title: 'Saved prompt' } };
  const originalError = console.error;console.error = () => {};
  try { service.capture(event); } finally { console.error = originalError; }
  assert.equal(service.store.getState('prompt-saved:last:saved-one'), null);
  f.sql.exec('DROP TRIGGER reject_import');service.capture(event);
  assert.equal(service.store.getState('prompt-saved:last:saved-one'), event.data.updatedAt);assert.equal(service.store.list({ view: 'history', domain: 'prompts' }).total, 1);
});

test('multi-record startup interruption is atomic and remains retryable after SQL failure', async t => {
  const f = await fixture(t), service = f.service;
  service.store.record(record(1, 'running'));service.store.record(record(2, 'queued'));service.store.record(record(3, 'paused'));service.store.record(record(4, 'failed'));service.store.dismiss(id(4));
  f.sql.exec("CREATE TRIGGER reject_interrupt BEFORE UPDATE ON activity WHEN NEW.id='" + id(2) + "' AND NEW.status='interrupted' BEGIN SELECT RAISE(ABORT,'Injected startup failure'); END;");
  await service.close();
  await assert.rejects(createActivityService({ dataDir: f.dataDir }), /Injected startup failure/);
  assert.deepEqual(f.sql.prepare("SELECT status FROM activity WHERE id IN (?,?) ORDER BY id").all(id(1), id(2)).map(row => row.status), ['running', 'queued']);
  f.sql.exec('DROP TRIGGER reject_interrupt');const reopened = await f.reopen();
  assert.equal(reopened.store.read(id(1)).status, 'interrupted');assert.equal(reopened.store.read(id(2)).status, 'interrupted');assert.equal(reopened.store.read(id(3)).status, 'paused');assert.ok(reopened.store.read(id(4)).dismissedAt);
  await reopened.close();
  const storage = await createActivityStore({ dataDir: f.dataDir });
  assert.equal(storage.read(id(1)).status, 'interrupted');assert.ok(storage.read(id(4)).dismissedAt);storage.close();
});

test('failed folder retry retirement rolls back all older alerts, dismissals and current checkpoints', async t => {
  const f = await fixture(t), service = f.service;
  const source = { id: 'models-test', name: 'Models', path: 'X:/Models' };
  const sync = (status, extra = {}) => ({ kind: 'source-sync', data: { ...source, civitaiSync: { enabled: true, status, total: 2, completed: status === 'complete' ? 2 : 0, updatedAt: '2026-09-25T12:00:00Z', ...extra } } });
  service.capture(sync('error', { error: 'Old failure' }));const first = service.store.list().items[0];
  service.capture(sync('running'));const current = service.store.list().items.find(item => item.status === 'running');
  f.sql.exec("CREATE TRIGGER reject_retirement BEFORE UPDATE ON activity WHEN NEW.id='" + first.id + "' AND NEW.dismissed_at IS NOT NULL BEGIN SELECT RAISE(ABORT,'Injected retirement failure'); END;");
  const originalError = console.error;console.error = () => {};
  try { service.capture(sync('complete', { pending: 0, matched: 2 })); } finally { console.error = originalError; }
  assert.equal(service.store.read(current.id).status, 'running');assert.equal(service.store.read(first.id).dismissedAt, null);assert.equal(service.store.getState('sync-run:models-test').status, 'running');
  f.sql.exec('DROP TRIGGER reject_retirement');service.capture(sync('complete', { pending: 0, matched: 2 }));
  assert.equal(service.store.read(current.id).status, 'complete');assert.ok(service.store.read(first.id).dismissedAt);assert.equal(service.store.list({ view: 'history' }).total, 2);
});
