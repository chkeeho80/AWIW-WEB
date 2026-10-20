import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiService } from '../backend/civitai.mjs';

function gate() {
  let release, entered;
  return { wait: new Promise(resolve => { release = resolve; }), release: () => release(),
    started: new Promise(resolve => { entered = resolve; }), enter: () => entered() };
}
async function fixture(t) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'awiw-settings-ops-'));
  const state = { calls: [], block: null, status: 200, fail: null };
  const options = { dataDir, library: { listSources: () => [], listResourceModels: () => [], getModel: () => null },
    fetchImpl: async (url, options) => {
      state.calls.push({ url, options });
      const block = state.block, failure = state.fail, status = state.status;
      if (block) { block.enter(); await block.wait; }
      if (failure) throw failure;
      return Response.json({ items: [], metadata: {} }, { status });
    } };
  let service = await createCivitaiService(options);
  const db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  t.after(async () => {
    state.block?.release(); state.effectHold?.release(); await service.close(); db.close();
    assert.equal(path.dirname(dataDir), tmpdir());
    assert.ok(path.basename(dataDir).startsWith('awiw-settings-ops-'));
    await rm(dataDir, { recursive: true, force: true });
  });
  return { dataDir, state, db, get service() { return service; },
    async reopen() { await service.close(); service = await createCivitaiService(options); },
    http(method, suffix, body, signal) { return service.handle({ method, path: '/api/civitai/' + suffix, body, signal }); } };
}

test('a check started for an earlier key cannot verify the changed settings', async t => {
  for (const status of [200, 401]) {
    const f = await fixture(t);
    await f.http('POST', 'settings', { apiKey: 'earlier-fixture-key' });
    f.state.block = gate(); f.state.status = status;
    const check = status === 200 ? f.http('POST', 'check', {}) : f.service.operations.checkConnection({});
    const rejected = assert.rejects(check, { statusCode: 409 });
    await f.state.block.started;
    await f.http('POST', 'settings', { apiKey: 'current-fixture-key' });
    f.state.block.release(); await rejected;
    assert.equal(f.service.settings().lastCheck, null);
    assert.equal(f.state.calls[0].options.headers.Authorization, 'Bearer earlier-fixture-key');
  }
});

test('the Civitai visit domain persists without changing credentials, media or provider request routes', async t => {
  const f = await fixture(t), ops = f.service.operations;
  assert.equal((await ops.readSettings()).preferredDomain, 'civitai.com');
  await ops.saveSettings({ apiKey: 'preserved-fixture-key', mediaEnabled: false });
  const before = await ops.readSettings();
  const saved = await f.http('POST', 'settings', { preferredDomain: 'civitai.red' });
  assert.deepEqual(saved.data, { ...before, preferredDomain: 'civitai.red' });
  assert.equal(f.service.tokenProvider(), 'preserved-fixture-key');
  await f.reopen();
  assert.equal((await f.service.operations.readSettings()).preferredDomain, 'civitai.red');
  await f.service.operations.checkConnection({});
  assert.equal(new URL(f.state.calls[0].url).hostname, 'civitai.com', 'Visit preference does not rewrite authenticated API traffic');
  for (const preferredDomain of ['https://civitai.red', 'civitai.red/path', 'other.invalid', '', null, 1]) {
    await assert.rejects(f.service.operations.saveSettings({ preferredDomain }), { statusCode: 400 });
    assert.equal((await f.service.operations.readSettings()).preferredDomain, 'civitai.red');
  }
  assert.equal((await f.service.operations.saveSettings({ preferredDomain: 'civitai.com' })).preferredDomain, 'civitai.com');
});

test('an older connection check cannot replace the result of a newer check', async t => {
  const f = await fixture(t), first = gate(); f.state.block = first; f.state.effectHold = first;
  const checking = f.service.operations.checkConnection({});
  const rejected = assert.rejects(checking, { statusCode: 409 }); await first.started;
  f.state.block = null; f.state.status = 401;
  await assert.rejects(f.service.operations.checkConnection({}), { statusCode: 401 });
  const latest = (await f.service.operations.readSettings({})).lastCheck;
  assert.equal(latest.status, 'error');
  first.release(); await rejected;
  assert.deepEqual((await f.service.operations.readSettings({})).lastCheck, latest);
});

test('settings and ratings expose detached shared operations and exact HTTP addresses', async t => {
  const f = await fixture(t), ops = f.service.operations;
  assert.ok(Object.isFrozen(ops));
  const input = { apiKey: 'local-fixture-key', mediaEnabled: false,
    showDownloadLocationNotice: false, downloadRouting: { defaultPath: path.join(f.dataDir, 'new-downloads'), kinds: {}, categories: {} } };
  const saving = ops.saveSettings(input); input.apiKey = 'caller-mutated-key'; input.downloadRouting.defaultPath = 'not an absolute path';
  const saved = await saving;
  assert.equal(saved.configured, true); assert.equal(saved.source, 'local');
  assert.equal(saved.downloadDefaultPath, path.join(f.dataDir, 'new-downloads'));
  assert.doesNotMatch(JSON.stringify(saved), /local-fixture-key|caller-mutated-key/);
  assert.deepEqual((await f.http('HEAD', 'settings')).data, saved);
  saved.downloadRouting.defaultPath = 'caller mutation';
  assert.equal((await ops.readSettings({})).downloadRouting.defaultPath, path.join(f.dataDir, 'new-downloads'));
  const ratings = await ops.saveContentRatings({ levels: ['PG13', 'PG'] });
  ratings.levels.push('XXX');
  assert.deepEqual((await f.http('HEAD', 'content-ratings')).data.levels, ['PG', 'PG13']);
  assert.equal((await ops.saveContentRatings({ levels: ['PG', 'PG13'] })).revision, 1);
  const checked = await ops.checkConnection({});
  assert.equal(checked.status, 'reachable'); assert.equal(checked.keyPresent, true);
  assert.match(checked.note, /catalog responded.*individual resources/i);
  assert.equal(f.state.calls[0].options.headers.Authorization, 'Bearer local-fixture-key');
  assert.deepEqual((await ops.readSettings({})).lastCheck, checked);
  await f.reopen();
  assert.equal((await f.service.operations.readSettings({})).showDownloadLocationNotice, false);
  assert.deepEqual((await f.service.operations.readContentRatings({})).levels, ['PG', 'PG13']);
  assert.equal(f.service.tokenProvider(), 'local-fixture-key');
  for (const file of ['civitai.sqlite3', 'civitai.sqlite3-wal']) {
    const bytes = await readFile(path.join(f.dataDir, file)).catch(error => { if (error.code === 'ENOENT') return Buffer.alloc(0); throw error; });
    assert.equal(bytes.includes(Buffer.from('local-fixture-key')), false);
  }
  for (const suffix of ['settings', 'content-ratings', 'check']) await assert.rejects(f.http('DELETE', suffix, {}), { statusCode: 405 });
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/not-civitai' }), null);
});

test('settings operations validate copyable objects and cancellation before work starts', async t => {
  const f = await fixture(t), ops = f.service.operations;
  for (const name of ['readSettings', 'saveSettings', 'readContentRatings', 'saveContentRatings', 'checkConnection']) {
    for (const input of [null, [], 'private-fixture-key', new Date(), { copy: () => {} }]) {
      await assert.rejects(ops[name](input), error => error.statusCode === 400 && !error.message.includes('private-fixture-key'));
    }
    const throwingInput = { get apiKey() { throw Object.assign(new Error('private-fixture-key'), { statusCode: 400 }); } };
    await assert.rejects(ops[name](throwingInput), error => error.statusCode === 400 && !error.message.includes('private-fixture-key'));
    for (const options of [null, [], 'bad', { signal: {} }, { signal: Object.create(AbortSignal.prototype) }]) await assert.rejects(ops[name]({}, options), { statusCode: 400 });
    const controller = new AbortController(); controller.abort(new Error('private-fixture-key'));
    await assert.rejects(ops[name]({ apiKey: 'not-admitted-key', levels: ['PG'] }, { signal: controller.signal }), error => error.statusCode === 499 && !error.message.includes('private-fixture-key'));
  }
  for (const input of [{ apiKey: 'bad\nkey' }, { apiKey: 1 }, { mediaEnabled: 1 }, { showDownloadLocationNotice: 1 },
    { downloadSourceId: 1 }, { apiKey: 'not-committed-key', downloadRouting: { defaultPath: 'relative' } }]) {
    await assert.rejects(ops.saveSettings(input), { statusCode: 400 });
  }
  await assert.rejects(ops.saveContentRatings({ levels: [] }), { statusCode: 400 });
  assert.equal(f.service.settings().configured, false); assert.equal(f.service.contentRatings().configured, false);
  assert.equal(f.state.calls.length, 0);
});

test('accepted direct and HTTP local saves finish their effects after cancellation and drain on close', async t => {
  for (const route of ['direct', 'HTTP']) {
    const f = await fixture(t), hold = gate(), controller = new AbortController();
    f.state.effectHold = hold;
    f.service.setSettingsEffects({ onCredentialsChanged: async () => { hold.enter(); await hold.wait; } });
    const call = route === 'direct' ? f.service.operations.saveSettings({ apiKey: 'committed-fixture-key' }, { signal: controller.signal })
      : f.http('POST', 'settings', { apiKey: 'committed-fixture-key' }, controller.signal);
    await hold.started; controller.abort(new Error('private-disconnect-reason'));
    let closed = false; const closing = f.service.close(); assert.equal(f.service.close(), closing);
    void closing.then(() => { closed = true; }); await pause(5); assert.equal(closed, false);
    await assert.rejects(f.service.operations.readSettings({}), { statusCode: 503 });
    hold.release(); const receipt = await call; assert.equal(route === 'direct' ? receipt.configured : receipt.data.configured, true);
    await closing;
    assert.ok(f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get());
  }
});

test('connection cancellation and shutdown do not persist a failure or release SQLite during provider work', async t => {
  for (const route of ['direct', 'HTTP', 'shutdown']) {
    const f = await fixture(t), controller = new AbortController(); f.state.block = gate();
    const call = route === 'direct' ? f.service.operations.checkConnection({}, { signal: controller.signal }) : f.http('POST', 'check', {}, controller.signal);
    const rejected = assert.rejects(call, error => error.statusCode === 499 && !error.message.includes('private-reason'));
    await f.state.block.started; if (route !== 'shutdown') controller.abort(new Error('private-reason'));
    let closed = false; const closing = f.service.close(); void closing.then(() => { closed = true; });
    await pause(5); assert.equal(closed, false);
    f.state.block.release(); await rejected; await closing;
    assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='lastCheck'").get(), undefined);
    assert.equal(f.state.calls[0].options.signal.aborted, true);
  }
});

test('a failed storage transaction rolls back credentials and settings without running cache effects', async t => {
  const f = await fixture(t), ops = f.service.operations;
  await ops.saveSettings({ apiKey: 'prior-fixture-key', mediaEnabled: true });
  const previous = await ops.readSettings({}), encrypted = f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get().value;
  let effects = 0; f.service.setSettingsEffects({ onCredentialsChanged: () => { effects++; } });
  f.db.exec("CREATE TRIGGER settings_failure BEFORE UPDATE ON settings WHEN NEW.key='mediaEnabled' BEGIN SELECT RAISE(ABORT,'fixture storage failure'); END");
  await assert.rejects(ops.saveSettings({ apiKey: 'uncommitted-fixture-key', mediaEnabled: false }), /fixture storage failure/);
  assert.equal(f.service.tokenProvider(), 'prior-fixture-key'); assert.deepEqual(await ops.readSettings({}), previous);
  assert.equal(f.db.prepare("SELECT value FROM settings WHERE key='apiKey'").get().value, encrypted); assert.equal(effects, 0);
  f.db.exec('DROP TRIGGER settings_failure');
  assert.equal((await ops.saveSettings({ mediaEnabled: false })).mediaEnabled, false);
  assert.equal(f.service.tokenProvider(), 'prior-fixture-key');
});

test('accepted local saves serialize their commits and effects in invocation order', async t => {
  const f = await fixture(t), hold = gate(), events = [], controller = new AbortController();
  f.state.effectHold = hold;
  f.service.setSettingsEffects({ onCredentialsChanged: async () => { events.push('key'); if (events.length === 1) { hold.enter(); await hold.wait; } },
    onContentRatingsChanged: () => { events.push('ratings'); } });
  const first = f.service.operations.saveSettings({ apiKey: 'first-fixture-key' }); await hold.started;
  const second = f.service.operations.saveSettings({ apiKey: 'second-fixture-key' }, { signal: controller.signal });
  const third = f.service.operations.saveContentRatings({ levels: ['R'] }, { signal: controller.signal });
  controller.abort(); await pause(5);
  assert.equal(f.service.tokenProvider(), 'first-fixture-key'); assert.equal(f.service.contentRatings().configured, false);
  hold.release(); await Promise.all([first, second, third]);
  assert.equal(f.service.tokenProvider(), 'second-fixture-key'); assert.equal(f.service.contentRatings().mask, 4);
  assert.deepEqual(events, ['key', 'key', 'ratings']);
});

test('settings alone can drain before dependent caches close while Civitai retains its database', async t => {
  const f = await fixture(t), hold = gate(); f.state.effectHold = hold;
  f.service.setSettingsEffects({ onCredentialsChanged: async () => { hold.enter(); await hold.wait; } });
  const saving = f.service.operations.saveSettings({ apiKey: 'committed-fixture-key' }); await hold.started;
  let stopped = false; const closing = f.service.closeSettings(); assert.equal(f.service.closeSettings(), closing);
  void closing.then(() => { stopped = true; }); await pause(5); assert.equal(stopped, false);
  await assert.rejects(f.service.operations.saveSettings({ apiKey: 'not-admitted-key' }), { statusCode: 503 });
  hold.release(); await saving; await closing;
  assert.equal(f.service.settings().configured, true);
  f.service.storeVersion({ id: 11, modelId: 10, name: 'still open', images: [], files: [] });
  assert.equal((await f.service.operations.getVersion({ versionId: 11, cached: true })).name, 'still open');
});

test('cache invalidation belongs to shared settings operations, with committed effects reporting safely', async t => {
  const f = await fixture(t), events = [];
  f.service.setSettingsEffects({ onCredentialsChanged: (...args) => { events.push(['key', ...args]); },
    onContentRatingsChanged: (...args) => { events.push(['ratings', ...args]); } });
  await f.service.operations.saveSettings({ apiKey: 'fixture-secret', mediaEnabled: false });
  await f.http('POST', 'settings', { apiKey: '' });
  await f.service.operations.saveContentRatings({ levels: ['PG'] });
  await f.http('POST', 'content-ratings', { levels: ['PG'] });
  await f.http('POST', 'content-ratings', { levels: ['R'] });
  assert.deepEqual(events, [['key'], ['key'], ['ratings'], ['ratings']]);
  await assert.rejects(f.service.operations.saveSettings({ apiKey: 'not-saved-fixture-key', mediaEnabled: 'false' }), { statusCode: 400 });
  assert.equal(events.length, 4);
  f.service.setSettingsEffects({ onCredentialsChanged: () => { throw new Error('fixture-secret private handler details'); } });
  await assert.rejects(f.service.operations.saveSettings({ apiKey: 'persisted-fixture-key' }), error => {
    assert.equal(error.statusCode, 503); assert.equal(error.committed, true);
    assert.match(error.message, /saved/); assert.doesNotMatch(error.message + JSON.stringify(error), /fixture-secret|private handler/); return true;
  });
  assert.equal(f.service.tokenProvider(), 'persisted-fixture-key');
});

test('environment credentials retain precedence and network failures never echo them', async t => {
  const previous = process.env.CIVITAI_API_KEY;
  t.after(() => { if (previous === undefined) delete process.env.CIVITAI_API_KEY; else process.env.CIVITAI_API_KEY = previous; });
  process.env.CIVITAI_API_KEY = 'environment-fixture-secret';
  const f = await fixture(t);
  await f.service.operations.saveSettings({ apiKey: 'local-fixture-secret' });
  assert.equal(f.service.tokenProvider(), 'environment-fixture-secret');
  assert.equal((await f.service.operations.readSettings({})).source, 'environment');
  f.state.fail = new Error('environment-fixture-secret local-fixture-secret private-provider-details');
  await assert.rejects(f.service.operations.checkConnection({}), error => error.statusCode === 503 && !/fixture-secret|private-provider/.test(error.message));
  assert.equal(f.state.calls[0].options.headers.Authorization, 'Bearer environment-fixture-secret');
  assert.doesNotMatch(JSON.stringify(await f.service.operations.readSettings({})), /fixture-secret|private-provider/);
});
