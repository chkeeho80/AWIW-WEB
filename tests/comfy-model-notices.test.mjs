import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyModelNotices, MINIMAX_H3_MODEL_NOTICE as notice } from '../backend/comfy-model-notices.mjs';

const acceptedBody = { version: notice.version, acknowledged: true };
const fixedAt = '2026-10-05T03:00:00.000Z';
async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-model-notice-'));
  let service = await createComfyModelNotices({ directory, clock: () => new Date(fixedAt), ...options });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { directory, path: join(directory, 'model-notices.json'), get service() { return service; },
    async restart(next = {}) { await service.close(); service = await createComfyModelNotices({ directory, ...next }); },
  };
}

test('notice defaults to unacknowledged and strict confirmation stores only the version, timestamp and link snapshot locally', async t => {
  const f = await fixture(t);
  assert.deepEqual(f.service.read(notice.id), { ...notice, acknowledged: false, acknowledgedAt: null });
  assert.throws(() => f.service.assertAcknowledged(notice.id), error => error.statusCode === 409 && error.code === 'model_notice_required');
  for (const body of [{}, { version: notice.version }, { version: 'old', acknowledged: true }, { version: notice.version, acknowledged: false }, { ...acceptedBody, acknowledgedAt: 'client-time' }, { ...acceptedBody, email: 'unused@example.com' }]) {
    assert.throws(() => f.service.acknowledge(notice.id, body), error => error.statusCode === 400 && error.code === 'invalid_model_notice');
  }
  const saved = await f.service.acknowledge(notice.id, acceptedBody);
  assert.deepEqual(saved, { ...notice, acknowledged: true, acknowledgedAt: fixedAt });
  assert.doesNotThrow(() => f.service.assertAcknowledged(notice.id));
  assert.deepEqual(JSON.parse(await readFile(f.path, 'utf8')), { schemaVersion: 1, receipts: [{ ...notice, acknowledgedAt: fixedAt }] });
  assert.deepEqual(await readdir(f.directory), ['model-notices.json']);
  await f.restart(); assert.deepEqual(f.service.read(notice.id), saved);
});

test('confirmation is serialized and idempotent while pending writes never unlock the notice', async t => {
  let release, started, writes = 0;
  const start = new Promise(done => { started = done; }), wait = new Promise(done => { release = done; });
  const f = await fixture(t, { fs: { async writeFile(...args) { writes++; started(); await wait; return writeFile(...args); } } });
  const first = f.service.acknowledge(notice.id, acceptedBody), second = f.service.acknowledge(notice.id, acceptedBody);
  await start;
  assert.equal(f.service.read(notice.id).acknowledged, false);
  assert.throws(() => f.service.assertAcknowledged(notice.id), { code: 'model_notice_required' });
  release(); const [a, b] = await Promise.all([first, second]);
  assert.deepEqual(a, b); assert.equal(writes, 1);
  assert.equal((await f.service.acknowledge(notice.id, acceptedBody)).acknowledgedAt, fixedAt);
});

test('failed writes or atomic renames leave the receipt unacknowledged and allow a later successful retry', async t => {
  for (const operation of ['writeFile', 'rename']) {
    let failNext = true;
    const native = { writeFile, rename }[operation];
    const f = await fixture(t, { fs: { async [operation](...args) { if (failNext) throw new Error('Fixture disk failure'); return native(...args); } } });
    await assert.rejects(f.service.acknowledge(notice.id, acceptedBody), error => error.statusCode === 503 && error.code === 'model_notice_save_failed');
    assert.equal(f.service.read(notice.id).acknowledged, false);
    assert.throws(() => f.service.assertAcknowledged(notice.id), { code: 'model_notice_required' });
    assert.deepEqual(await readdir(f.directory), []);
    failNext = false; assert.equal((await f.service.acknowledge(notice.id, acceptedBody)).acknowledged, true);
  }
});

test('notice version or link changes require a fresh receipt while malformed and unreadable records fail closed', async t => {
  const f = await fixture(t); await f.service.acknowledge(notice.id, acceptedBody);
  const updated = { ...notice, version: '2026-10-06-v2' };
  await f.restart({ notices: [updated] }); assert.equal(f.service.read(notice.id).acknowledged, false);
  await f.service.acknowledge(notice.id, { version: updated.version, acknowledged: true });
  await f.restart({ notices: [{ ...updated, licenseUrl: notice.licenseUrl + '?new' }] });
  assert.equal(f.service.read(notice.id).acknowledged, false);
  await f.service.close(); await writeFile(f.path, '{broken receipt');
  await f.restart(); assert.equal(f.service.read(notice.id).acknowledged, false);
  assert.equal(await readFile(f.path, 'utf8'), '{broken receipt', 'GET does not overwrite malformed data');
  await f.restart({ fs: { async readFile() { throw new Error('Fixture read denied'); } } });
  assert.equal(f.service.read(notice.id).acknowledged, false);
});

test('model notice API exposes one installation-level DTO and supports only exact known routes and methods', async t => {
  const f = await fixture(t), path = '/api/comfy/model-notices/' + notice.id;
  assert.deepEqual((await f.service.handle({ method: 'GET', path })).data, f.service.read(notice.id));
  const result = await f.service.handle({ method: 'POST', path, body: acceptedBody }); assert.equal(result.data.acknowledged, true);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments' }), null);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/comfy/model-notices/unknown' }), { statusCode: 404 });
  await assert.rejects(f.service.handle({ method: 'DELETE', path }), { statusCode: 405 });
  await assert.rejects(f.service.handle({ method: 'GET', path: path + '/extra' }), { statusCode: 404 });
});

test('shutdown drains a pending atomic confirmation and rejects newly admitted writes', async t => {
  let release, started;
  const start = new Promise(done => { started = done; }), wait = new Promise(done => { release = done; });
  const f = await fixture(t, { fs: { async rename(...args) { started(); await wait; return rename(...args); } } });
  const operation = f.service.acknowledge(notice.id, acceptedBody); await start;
  let done = false; const closing = f.service.close().then(() => { done = true; });
  await assert.rejects(f.service.acknowledge(notice.id, acceptedBody), { statusCode: 503 });
  assert.equal(done, false); release(); await operation; await closing;
  await f.restart(); assert.equal(f.service.read(notice.id).acknowledged, true);
});
