import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rename, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAtomicStateStore } from '../backend/atomic-state-store.mjs';

const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-state-store-'));
  const path = join(directory, 'state.json');
  const initialState = { environments: [], jobs: [{ id: 'existing', status: 'complete' }] };
  await writeFile(path, JSON.stringify(initialState));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const events = [];
  const store = createAtomicStateStore({ path, initialState, records: state => state.jobs,
    onRecordCommitted: record => events.push(record), ...options });
  return { path, state: structuredClone(initialState), events, store, read: async () => JSON.parse(await readFile(path, 'utf8')) };
}

test('burst saves publish one latest immutable snapshot and acknowledge it only after rename', async t => {
  const writes = [];
  let renamed = false;
  const f = await fixture(t, { fs: {
    async writeFile(path, bytes, options) { writes.push({ path, bytes, options }); await writeFile(path, bytes, options); },
    async rename(from, to) { await rename(from, to); renamed = true; },
  } });
  f.state.environments.push({ id: 'one' });
  const first = f.store.save(f.state);
  f.state.environments.push({ id: 'two' });
  const second = f.store.save(f.state);
  f.state.environments.push({ id: 'unsaved' });
  await Promise.all([first, second]);
  assert.equal(renamed, true);
  assert.equal(writes.length, 1);
  assert.equal(writes[0].options.mode, 0o600);
  assert.deepEqual((await f.read()).environments, [{ id: 'one' }, { id: 'two' }]);
  assert.deepEqual(f.events, [], 'changing environments does not replay unchanged jobs');
});

test('replacement keeps the injected filesystem method receiver', async t => {
  const adapter = { calls: 0, writeFile,
    async rename(from, to) { assert.equal(this, adapter); this.calls++; await rename(from, to); } };
  const f = await fixture(t, { fs: adapter });
  f.state.jobs[0].status = 'running';
  await f.store.save(f.state); await f.store.flush();
  assert.equal(adapter.calls, 1); assert.equal((await f.read()).jobs[0].status, 'running');
});

test('a running write remains ordered while later queued writes coalesce and retain their acknowledgments', async t => {
  const entered = deferred(), finish = deferred(), secondEntered = deferred(), secondFinish = deferred();
  const writes = [];
  const f = await fixture(t, { fs: {
    async writeFile(path, bytes, options) {
      writes.push(JSON.parse(bytes));
      if (writes.length === 1) { entered.resolve(); await finish.promise; }
      else { secondEntered.resolve(); await secondFinish.promise; }
      await writeFile(path, bytes, options);
    }, rename,
  } });
  f.state.version = 1;
  const first = f.store.save(f.state);
  await entered.promise;
  f.state.version = 2;
  let secondSettled = false;
  const second = f.store.save(f.state).then(() => { secondSettled = true; });
  f.state.version = 3;
  const third = f.store.save(f.state);
  finish.resolve();
  await first;
  await secondEntered.promise;
  assert.equal((await f.read()).version, 1);
  assert.equal(secondSettled, false);
  const flushing = f.store.flush();
  secondFinish.resolve();
  await Promise.all([second, third, flushing]);
  assert.deepEqual(writes.map(state => state.version), [1, 3]);
  assert.equal((await f.read()).version, 3);
});

test('a transient locked rename keeps one staged snapshot, pending acknowledgments and queued saves ordered', async t => {
  const retryEntered = deferred(), releaseRename = deferred();
  t.after(() => releaseRename.resolve());
  const writes = [], renameCalls = [];
  const f = await fixture(t, { fs: {
    async writeFile(path, bytes, options) { writes.push(bytes); await writeFile(path, bytes, options); },
    async rename(from, to) {
      renameCalls.push([from, to]);
      if (renameCalls.length === 1) throw Object.assign(new Error('Temporary scanner lock'), { code: 'EPERM' });
      if (renameCalls.length === 2) { retryEntered.resolve(); await releaseRename.promise; }
      await rename(from, to);
    },
  } });
  f.state.jobs[0].status = 'running';
  let firstSettled = false, laterSettled = false, flushed = false;
  const first = f.store.save(f.state).then(() => { firstSettled = true; });
  await Promise.race([retryEntered.promise, first]);
  f.state.jobs[0].status = 'canceled';
  const second = f.store.save(f.state).then(() => { laterSettled = true; });
  f.state.jobs[0].status = 'queued';
  const third = f.store.save(f.state);
  const flushing = f.store.flush().then(() => { flushed = true; });
  await Promise.resolve();
  assert.equal(firstSettled, false); assert.equal(laterSettled, false); assert.equal(flushed, false);
  assert.equal(writes.length, 1, 'Retrying a rename never rewrites the staged bytes or starts a later queued snapshot.');
  assert.deepEqual(renameCalls, [[f.path + '.tmp', f.path], [f.path + '.tmp', f.path]]);
  assert.equal(await readFile(f.path + '.tmp', 'utf8'), writes[0]);
  assert.equal((await f.read()).jobs[0].status, 'complete'); assert.deepEqual(f.events, []);
  releaseRename.resolve();
  await Promise.all([first, second, third, flushing]);
  assert.deepEqual(writes.map(bytes => JSON.parse(bytes).jobs[0].status), ['running', 'queued']);
  assert.equal((await f.read()).jobs[0].status, 'queued');
  assert.deepEqual(f.events.map(event => event.status), ['running', 'queued']);
  assert.equal(firstSettled, true); assert.equal(laterSettled, true); assert.equal(flushed, true);
});

test('rename failure retains the old file, rejects a coalesced batch, and the same store can retry', async t => {
  let failRename = true, attempts = 0;
  const error = Object.assign(new Error('Rename refused'), { code: 'EACCES' });
  const f = await fixture(t, { fs: { writeFile, async rename(from, to) {
    attempts++;
    if (failRename) throw error;
    await rename(from, to);
  } } });
  f.state.jobs[0].status = 'running';
  const first = f.store.save(f.state), second = f.store.save(f.state);
  for (const result of await Promise.allSettled([first, second])) {
    assert.equal(result.status, 'rejected');
    assert.equal(result.reason, error, 'Exhaustion preserves the original storage error object for every waiter.');
  }
  assert.equal(attempts, 6, 'The existing five bounded delays permit at most six rename attempts.');
  await assert.rejects(f.store.flush(), cause => cause === error);
  assert.equal((await f.read()).jobs[0].status, 'complete');
  assert.deepEqual(f.events, []);
  failRename = false;
  await f.store.save(f.state);
  await f.store.flush();
  assert.equal((await f.read()).jobs[0].status, 'running');
  assert.deepEqual(f.events, [{ id: 'existing', status: 'running' }]);
});

test('a non-lock storage error is returned immediately and a later save restores the same queue', async t => {
  let failing = true, writes = 0, attempts = 0;
  const error = Object.assign(new Error('No disk space'), { code: 'ENOSPC' });
  const f = await fixture(t, { fs: {
    async writeFile(path, bytes, options) { writes++; await writeFile(path, bytes, options); },
    async rename(from, to) { attempts++; if (failing) throw error; await rename(from, to); },
  } });
  f.state.jobs[0].status = 'running';
  await assert.rejects(f.store.save(f.state), cause => cause === error);
  await assert.rejects(f.store.flush(), cause => cause === error);
  assert.equal(writes, 1); assert.equal(attempts, 1);
  assert.equal((await f.read()).jobs[0].status, 'complete'); assert.deepEqual(f.events, []);
  failing = false;
  f.state.jobs[0].status = 'canceled';
  await f.store.save(f.state); await f.store.flush();
  assert.equal(writes, 2); assert.equal(attempts, 2);
  assert.equal((await f.read()).jobs[0].status, 'canceled');
  assert.deepEqual(f.events, [{ id: 'existing', status: 'canceled' }]);
});

test('an in-flight failure does not reject or block a newer pending save', async t => {
  const entered = deferred(), finish = deferred();
  let attempt = 0;
  const f = await fixture(t, { fs: { async writeFile(path, bytes, options) {
    if (++attempt === 1) { entered.resolve(); await finish.promise; throw new Error('Disk unavailable'); }
    await writeFile(path, bytes, options);
  }, rename } });
  f.state.jobs[0].status = 'running';
  const failed = f.store.save(f.state);
  await entered.promise;
  f.state.jobs[0].status = 'canceled';
  const recovered = f.store.save(f.state);
  finish.resolve();
  await assert.rejects(failed, /Disk unavailable/);
  await recovered;
  await f.store.flush();
  assert.equal((await f.read()).jobs[0].status, 'canceled');
  assert.deepEqual(f.events, [{ id: 'existing', status: 'canceled' }]);
});

test('notifications are detached changed records; deletion does not erase historical Activity', async t => {
  const f = await fixture(t);
  f.state.jobs.push({ id: 'new', status: 'queued', detail: { node: 1 } });
  await f.store.save(f.state);
  f.state.jobs[1].detail.node = 2;
  assert.equal(f.events[0].detail.node, 1);
  await f.store.save(f.state);
  await f.store.save(f.state);
  assert.equal(f.events.length, 2);
  f.state.jobs = [];
  await f.store.save(f.state);
  assert.equal(f.events.length, 2);
  f.state.jobs.push({ id: 'existing', status: 'complete' });
  await f.store.save(f.state);
  assert.equal(f.events.length, 3, 'reintroduced records are new relative to the committed baseline');
});

test('observer failures cannot fail saves or poison the next write', async t => {
  let attempts = 0;
  const f = await fixture(t, { onRecordCommitted() { attempts++; throw new Error('Activity unavailable'); } });
  f.state.jobs[0].status = 'running';
  await f.store.save(f.state);
  f.state.jobs[0].status = 'complete';
  await f.store.save(f.state);
  await f.store.flush();
  assert.equal(attempts, 2);
  assert.equal((await f.read()).jobs[0].status, 'complete');
});

test('flush reports a newer invalid snapshot even if an older write subsequently succeeds', async t => {
  const entered = deferred(), finish = deferred();
  const f = await fixture(t, { fs: { async writeFile(path, bytes, options) {
    entered.resolve(); await finish.promise; await writeFile(path, bytes, options);
  }, rename } });
  f.state.version = 1;
  const first = f.store.save(f.state);
  await entered.promise;
  f.state.circular = f.state;
  await assert.rejects(f.store.save(f.state), /circular/i);
  finish.resolve();
  await first;
  await assert.rejects(f.store.flush(), /circular/i);
  assert.equal((await f.read()).version, 1);
  delete f.state.circular;
  f.state.version = 2;
  await f.store.save(f.state);
  await f.store.flush();
  assert.equal((await f.read()).version, 2);
});
