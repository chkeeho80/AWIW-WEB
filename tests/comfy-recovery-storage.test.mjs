import test from 'node:test';
import assert from 'node:assert/strict';
import { lstat, mkdtemp, mkdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { ensureRecoveryDirectory, moveRecoveryTree } from '../backend/comfy-recovery-storage.mjs';
import { createComfyManagement } from '../backend/comfy-management.mjs';

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-recovery-storage-')));
  const cleanup = [];
  t.after(async () => { for (const close of cleanup) await close(); assert.ok(resolve(base).startsWith(resolve(await realpath(tmpdir())) + sep)); await rm(base, { recursive: true, force: true }); });
  const sourceRoot = join(base, 'external-comfy'), destinationRoot = join(base, 'awiw', 'data', 'recovery');
  await mkdir(sourceRoot); await ensureRecoveryDirectory(destinationRoot);
  const source = join(sourceRoot, 'package'), destination = join(destinationRoot, 'backup', 'package');
  await mkdir(join(source, 'nested'), { recursive: true }); await writeFile(join(source, '__init__.py'), 'original node'); await writeFile(join(source, 'nested', 'private.txt'), 'user data');
  return { base, sourceRoot, source, destinationRoot, destination, cleanup };
}
const exdev = async () => { throw Object.assign(new Error('Different drives'), { code: 'EXDEV' }); };
test('cross-volume recovery verifies all bytes before removing the exact original', async t => {
  const f = await fixture(t), result = await moveRecoveryTree({ ...f, renameImpl: exdev });
  assert.equal(result.mode, 'verified-copy'); assert.match(result.digest, /^[a-f0-9]{64}$/);
  assert.equal(await readFile(join(f.destination, 'nested', 'private.txt'), 'utf8'), 'user data');
  await assert.rejects(readFile(join(f.source, '__init__.py')), { code: 'ENOENT' });
});
test('a source edit during cross-volume publication preserves both copies instead of deleting user changes', async t => {
  const f = await fixture(t); let calls = 0;
  await assert.rejects(moveRecoveryTree({ ...f, renameImpl: exdev, guard: async () => {
    if (++calls === 2) await writeFile(join(f.source, '__init__.py'), 'edited during copy');
  } }), /changed before source removal/);
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), 'edited during copy');
  assert.equal(await readFile(join(f.destination, '__init__.py'), 'utf8'), 'original node');
});

test('cross-volume recovery also publishes an empty directory without overwriting its reserved stage', async t => {
  const f = await fixture(t), source = join(f.sourceRoot, 'empty'), destination = join(f.destinationRoot, 'backup', 'empty');
  await mkdir(source);
  const result = await moveRecoveryTree({ ...f, source, destination, renameImpl: exdev });
  assert.equal(result.mode, 'verified-copy'); assert.equal((await lstat(destination)).isDirectory(), true);
  await assert.rejects(lstat(source), { code: 'ENOENT' });
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), 'original node');
});
test('an occupied recovery destination is never adopted or overwritten', async t => {
  const f = await fixture(t); await mkdir(f.destination, { recursive: true }); await writeFile(join(f.destination, 'keep.txt'), 'existing');
  await assert.rejects(moveRecoveryTree({ ...f, renameImpl: exdev }), /occupied/);
  assert.equal(await readFile(join(f.destination, 'keep.txt'), 'utf8'), 'existing');
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), 'original node');
});
test('a linked recovery parent cannot redirect writes into an unrelated folder', async t => {
  const f = await fixture(t), other = join(f.base, 'unrelated'); await mkdir(other);
  await symlink(other, join(f.destinationRoot, 'backup'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(moveRecoveryTree({ ...f }), /linked or redirected/);
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), 'original node');
});
test('cross-volume copies reject linked entries while leaving the original intact', async t => {
  const f = await fixture(t), other = join(f.base, 'other'); await mkdir(other);
  await symlink(other, join(f.source, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(moveRecoveryTree({ ...f, renameImpl: exdev }), /linked entries/);
  assert.equal(await readFile(join(f.source, '__init__.py'), 'utf8'), 'original node');
});

test('new app-owned node backups and legacy Comfy backups both restore through persisted receipts', async t => {
  const f = await fixture(t), root = f.sourceRoot, dir = join(f.base, 'state');
  await mkdir(dir); await mkdir(join(root, 'custom_nodes')); await writeFile(join(root, 'main.py'), '# fixture');
  await rename(f.source, join(root, 'custom_nodes', 'example'));
  const env = { id: 'fixture', root, python: process.execPath, url: 'http://127.0.0.1:1/' };
  const create = recoveryDir => createComfyManagement({ dir, recoveryDir, getEnv: () => env, saveEnvironments: async () => {}, log() {} });
  let service = await create(); f.cleanup.push(() => service.close());
  async function apply(kind, fields = {}) {
    const plan = await service.operations.reviewAction(env.id, { kind, ...fields });
    const started = await service.operations.applyAction(env.id, { planId: plan.id });
    for (let i = 0; i < 300; i++) {
      const job = (await service.operations.getJobs(env.id)).jobs.find(item => item.id === started.id);
      if (job && !['queued', 'running'].includes(job.status)) { assert.equal(job.status, 'complete', job.error); return job; }
      await new Promise(done => setTimeout(done, 5));
    }
    assert.fail('Fixture management operation did not finish.');
  }
  const legacy = await apply('node-remove', { name: 'example' });
  assert.ok(legacy.backup.startsWith(join(root, 'awiw-backups') + sep));
  await service.close(); service = await create(f.destinationRoot);
  await apply('node-restore', { jobId: legacy.id });
  assert.equal(await readFile(join(root, 'custom_nodes', 'example', '__init__.py'), 'utf8'), 'original node');
  const current = await apply('node-remove', { name: 'example' });
  assert.ok(current.backup.startsWith(f.destinationRoot + sep));
  await apply('node-restore', { jobId: current.id });
  assert.equal(await readFile(join(root, 'custom_nodes', 'example', 'nested', 'private.txt'), 'utf8'), 'user data');
});
