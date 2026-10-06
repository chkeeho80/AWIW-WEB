import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createComponentsService } from '../backend/components.mjs';
import { createComfyCatalog } from '../backend/comfy-catalog.mjs';

async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-component-settings-'));
  const calls = { scans: 0, hashes: 0, registered: 0 };
  const library = { listComponentRoots: () => [], listSources: () => [], listModels: () => ({ items: [], total: 0 }),
    scanSource: () => { calls.scans++; }, hashModel: () => { calls.hashes++; }, addSource: () => { calls.registered++; } };
  const options = { dataDir, library, pollMs: 60000 };
  let service = await createComponentsService(options);
  const db = new DatabaseSync(path.join(dataDir, 'components.sqlite3'));
  t.after(async () => {
    await service.close(); db.close(); assert.equal(path.dirname(dataDir), tmpdir());
    assert.ok(path.basename(dataDir).startsWith('awiw-component-settings-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { db, calls, get service() { return service; },
    async reopen() { await service.close(); service = await createComponentsService(options); },
    http(method, body, signal) { return service.handle({ method, path: '/api/components/settings', body, signal }); } };
}

test('a failed visibility write leaves the previously persisted preference visible in memory', async t => {
  const f = await fixture(t), previous = f.service.settings();
  f.db.exec("CREATE TRIGGER component_settings_failure BEFORE INSERT ON state WHEN NEW.key='settings' BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END");
  await assert.rejects(f.http('PUT', { visibility: 'hide' }), /fixture storage failure/);
  assert.deepEqual(f.service.settings(), previous);
  assert.equal(f.db.prepare("SELECT data FROM state WHERE key='settings'").get(), undefined);
  assert.throws(() => f.service.activate(), /fixture storage failure/);
  assert.deepEqual(f.service.settings(), previous);
  f.db.exec('DROP TRIGGER component_settings_failure');
  assert.equal((await f.http('PUT', { visibility: 'show' })).data.visible, true);
});

test('direct visibility settings and existing HTTP methods share detached state without starting library work', async t => {
  const f = await fixture(t), ops = f.service.operations;
  assert.ok(Object.isFrozen(ops));
  assert.deepEqual(await ops.readSettings({}), { visibility: 'auto', activated: false, visible: false });
  const input = { visibility: 'show' }, saving = ops.saveSettings(input); input.visibility = 'hide';
  const result = await saving; assert.equal(result.visibility, 'show'); assert.equal(result.visible, true);
  result.visibility = 'caller mutation';
  assert.deepEqual((await f.http('HEAD')).data, await ops.readSettings({}));
  await f.http('PUT', { visibility: 'hide' });
  assert.deepEqual(await ops.readSettings({}), { visibility: 'hide', activated: false, visible: false });
  f.service.activate(); await ops.saveSettings({ visibility: 'auto' });
  await f.reopen();
  assert.deepEqual((await f.http('GET')).data, { visibility: 'auto', activated: true, visible: true });
  assert.deepEqual(f.calls, { scans: 0, hashes: 0, registered: 0 });
  await assert.rejects(f.http('POST', { visibility: 'show' }), { statusCode: 405 });
});

test('visibility operations reject malformed inputs, unsupported fields and pre-aborted work before persistence', async t => {
  const f = await fixture(t), ops = f.service.operations;
  for (const name of ['readSettings', 'saveSettings']) {
    for (const input of [null, [], new Date(), 'show', { get visibility() { throw new Error('private caller data'); } }]) {
      await assert.rejects(ops[name](input), error => error.statusCode === 400 && !error.message.includes('private'));
    }
    for (const options of [null, [], { extra: true }, { signal: {} }, { signal: Object.create(AbortSignal.prototype) }]) {
      await assert.rejects(ops[name]({}, options), { statusCode: 400 });
    }
    const controller = new AbortController(); controller.abort(new Error('private cancellation reason'));
    await assert.rejects(ops[name](name === 'saveSettings' ? { visibility: 'show' } : {}, { signal: controller.signal }),
      error => error.statusCode === 499 && !error.message.includes('private'));
  }
  for (const input of [{ visibility: 'invalid' }, { visibility: false }, { visibility: 'show', activated: true }, {}]) {
    await assert.rejects(ops.saveSettings(input), { statusCode: 400 });
  }
  await assert.rejects(ops.readSettings({ visibility: 'show' }), { statusCode: 400 });
  assert.deepEqual(f.service.settings(), { visibility: 'auto', activated: false, visible: false });
  assert.equal(f.db.prepare("SELECT data FROM state WHERE key='settings'").get(), undefined);
});

test('admitted direct and HTTP preference saves complete after immediate cancellation and drain before close', async t => {
  for (const route of ['direct', 'HTTP']) {
    const f = await fixture(t), controller = new AbortController(), options = { signal: controller.signal };
    const saving = route === 'direct' ? f.service.operations.saveSettings({ visibility: 'show' }, options)
      : f.http('PUT', { visibility: 'show' }, controller.signal);
    controller.abort(new Error('private disconnect reason')); options.signal = new AbortController().signal;
    const closing = f.service.close(); assert.equal(f.service.close(), closing);
    await assert.rejects(f.service.operations.saveSettings({ visibility: 'hide' }), { statusCode: 503 });
    const result = await saving; assert.equal(route === 'direct' ? result.visible : result.data.visible, true);
    await closing;
    assert.deepEqual(JSON.parse(f.db.prepare("SELECT data FROM state WHERE key='settings'").get().data), { visibility: 'show', activated: false });
  }
});

test('closing only component settings drains accepted saves while retaining the Components library database', async t => {
  const f = await fixture(t);
  const saving = f.service.operations.saveSettings({ visibility: 'show' });
  const closing = f.service.closeSettings(); assert.equal(f.service.closeSettings(), closing);
  await assert.rejects(f.service.operations.readSettings({}), { statusCode: 503 });
  assert.equal((await saving).visible, true); await closing;
  const listing = await f.service.handle({ method: 'GET', path: '/api/components' });
  assert.equal(listing.data.settings.visible, true); assert.equal(listing.data.total, 0);
  assert.equal(f.db.prepare("SELECT count(*) AS n FROM state WHERE key='settings'").get().n, 1);
});

test('an already admitted Comfy registration can finish its sticky activation while settings admission is stopped', async t => {
  let release, entered;
  const waiting = new Promise(resolve => { release = resolve; }), started = new Promise(resolve => { entered = resolve; });
  t.after(() => release());
  const f = await fixture(t), state = { environments: [], workflows: [] };
  const catalog = createComfyCatalog({ getState: () => state, publicEnvironment: item => item, live: new Map(),
    isClosing: () => false, save: async () => { entered(); await waiting; }, onEnvironmentRegistered: () => f.service.activate() });
  const registering = catalog.environments.save({ name: 'admitted', url: 'http://127.0.0.1:8188/' });
  await started; await f.service.closeSettings();
  await assert.rejects(f.service.operations.saveSettings({ visibility: 'hide' }), { statusCode: 503 });
  release(); assert.equal((await registering).created, true);
  assert.deepEqual(f.service.settings(), { visibility: 'auto', activated: true, visible: true });
  await f.service.close(); assert.throws(() => f.service.activate(), { statusCode: 503 });
});
