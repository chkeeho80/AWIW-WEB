import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough, Writable } from 'node:stream';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { selectDownloadTransfer, captureDownloadResume, downloadVerifiedAria2 } from '../backend/download-transfer.mjs';
import { fileIdentity, identityMatches, recoverDownloadStage } from '../backend/civitai-download.mjs';

const body = Buffer.from('a verified resumable download fixture with exact bytes');
const sha = value => createHash('sha256').update(value).digest('hex');
const transfer = executable => ({ engine: 'aria2', executable, version: '1.37.0', connections: 4 });
const key = (target, sizeBytes, sha256) => [target, sizeBytes, sha256.toLowerCase()].join('\0');

async function fixture(t) {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-transfer-')));
  const executable = path.join(root, 'aria2c.exe'), target = path.join(root, 'model.safetensors');
  await fs.writeFile(executable, 'fixture executable');
  t.after(async () => {
    const relative = path.relative(os.tmpdir(), root);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative));
    await fs.rm(root, { recursive: true, force: true });
  });
  return { root, executable, target };
}

function childProcess(action) {
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  let input = '';
  child.stdin = new Writable({ write(chunk, encoding, done) { input += chunk.toString(); done(); }, final(done) {
    done(); Promise.resolve().then(() => action?.(child, input)).catch(error => { child.emit('error', error); child.emit('close', 1); });
  } });
  child.kill = () => { child.emit('close', 1); return true; };
  return child;
}

function versionSpawn(calls) {
  return (executable, args, options) => {
    calls.push({ executable, args, options }); const child = childProcess();
    queueMicrotask(() => { child.stdout.write('aria2 version 1.37.0\n'); child.emit('close', 0); }); return child;
  };
}

async function resumeJob(f, { contents = body.subarray(0, 9), sizeBytes = body.length, sha256 = sha(body), ownerId } = {}) {
  const id = 'job_' + randomUUID(), owner = ownerId || id, temporary = path.join(f.root, '.awiw-' + owner + '.part');
  await fs.writeFile(temporary, contents); await fs.writeFile(temporary + '.aria2', 'fixture saved segments');
  const job = { id, destination: f.target, completed: contents.length, resumeAvailable: false, staging: { root: f.root, path: temporary, ownerId: owner,
    engine: 'aria2', sourceKey: key(f.target, sizeBytes, sha256), rootIdentity: fileIdentity(await fs.stat(f.root, { bigint: true })),
    fileIdentity: fileIdentity(await fs.lstat(temporary, { bigint: true })), resumable: false } };
  assert.equal(await captureDownloadResume(job, { activeTransfer: true }), true);
  return job;
}

async function runVerified(f, job, { bytes = body, sizeBytes = bytes.length, sha256 = sha(bytes), action, assertDirectory } = {}) {
  const calls = [], saved = [];
  const result = await downloadVerifiedAria2({ job, root: f.root, target: f.target, sizeBytes, sha256, transfer: transfer(f.executable),
    openResponse: async () => { assert.fail('The isolated fake child should not contact a provider.'); },
    assertDirectory: assertDirectory || (async () => {}), save: value => saved.push(structuredClone(value)),
    aria2Options: { spawnImpl: (executable, args, options) => {
      calls.push({ executable, args, options });
      return childProcess(async (child, input) => {
        const directory = /\n  dir=(.*)\n/.exec(input)?.[1], name = /\n  out=(.*)\n/.exec(input)?.[1];
        const staged = path.join(directory, name);
        if (action) await action({ child, input, staged, job });
        else { await fs.writeFile(staged, bytes); await fs.unlink(staged + '.aria2').catch(error => { if (error.code !== 'ENOENT') throw error; }); child.emit('close', 0); }
      });
    } } });
  return { result, calls, saved };
}

test('automatic transfer uses built-in below the threshold and aria2 exactly at the threshold', async t => {
  const f = await fixture(t), calls = [], options = { env: { Path: f.root }, platform: 'win32', spawnImpl: versionSpawn(calls) };
  const threshold = 2048 * 1024 ** 2;
  assert.deepEqual(await selectDownloadTransfer({}, threshold - 1, options), { engine: 'builtin' });
  assert.equal(calls.length, 0);
  assert.deepEqual(await selectDownloadTransfer({}, threshold, options), { ...transfer(f.executable) });
  assert.equal(calls.length, 1); assert.deepEqual(calls[0].args, ['--no-conf=true', '--version']);
  assert.equal(calls[0].options.shell, false); assert.equal(calls[0].options.windowsHide, true);
  assert.deepEqual(await selectDownloadTransfer({ thresholdMiB: 1, connections: 8 }, 1024 ** 2, options), { ...transfer(f.executable), connections: 8 });
});

test('explicit built-in never probes aria2 and explicit unavailable aria2 cannot fall back', async t => {
  const f = await fixture(t), calls = [], options = { env: { PATH: '' }, platform: 'win32', spawnImpl: versionSpawn(calls) };
  assert.deepEqual(await selectDownloadTransfer({ engine: 'builtin' }, 20 * 1024 ** 3, options), { engine: 'builtin' });
  await assert.rejects(selectDownloadTransfer({ engine: 'aria2' }, 1, options), { code: 'aria2-unavailable', statusCode: 409 });
  assert.equal(calls.length, 0);
  const picked = await selectDownloadTransfer({ engine: 'aria2', aria2Path: f.executable }, 1, options);
  assert.equal(picked.engine, 'aria2'); assert.equal(picked.executable, f.executable);
});

test('automatic missing aria2 selects built-in with a visible warning and does not claim resume', async () => {
  const result = await selectDownloadTransfer({}, 2048 * 1024 ** 2, { env: { PATH: '' }, platform: 'win32' });
  assert.equal(result.engine, 'builtin'); assert.match(result.warning, /aria2 is unavailable.*built-in downloader/);
  assert.match(result.warning, /Install aria2 or set its executable path/);
  assert.equal(result.executable, undefined); assert.equal(result.resumed, undefined);
});

test('resume capture and restart retain the exact sparse stage/control receipts without counting sparse length as progress', async t => {
  const f = await fixture(t), job = await resumeJob(f);
  const handle = await fs.open(job.staging.path, 'r+'); await handle.truncate(8 * 1024 ** 2); await handle.close();
  job.completed = 9; assert.equal(await captureDownloadResume(job), true);
  const recorded = structuredClone(job.staging), restarted = structuredClone(job);
  assert.deepEqual(await recoverDownloadStage(restarted), { recovered: false, cleaned: false, retained: true });
  assert.deepEqual(restarted.staging, recorded); assert.equal(restarted.completed, 9);
  assert.equal((await fs.stat(job.staging.path)).size, 8 * 1024 ** 2);
  assert.equal(await fs.readFile(job.staging.path + '.aria2', 'utf8'), 'fixture saved segments');
});

test('resume capture rejects an unowned path, changed stage inode, control inode or destination-root identity', async t => {
  const f = await fixture(t);
  const cases = ['path', 'stage', 'control', 'root'];
  for (const mismatch of cases) {
    const job = await resumeJob(f), stage = job.staging;
    if (mismatch === 'path') {
      const foreign = path.join(f.root, 'user-owned.part'); await fs.writeFile(foreign, body); await fs.writeFile(foreign + '.aria2', 'user control');
      stage.path = foreign; stage.fileIdentity = fileIdentity(await fs.stat(foreign)); stage.controlIdentity = fileIdentity(await fs.stat(foreign + '.aria2'));
    }
    if (mismatch === 'stage') { await fs.rename(stage.path, stage.path + '.previous'); await fs.writeFile(stage.path, 'replacement stage'); }
    if (mismatch === 'control') { await fs.rename(stage.path + '.aria2', stage.path + '.previous-control'); await fs.writeFile(stage.path + '.aria2', 'replacement control'); }
    if (mismatch === 'root') stage.rootIdentity.ino = -1;
    assert.equal(await captureDownloadResume(job), false, mismatch);
    assert.ok(await fs.stat(stage.path), mismatch + ' must preserve the named file');
  }
});

test('discard cleans only exact recorded stage/control files and preserves other jobs and unowned replacements', async t => {
  const f = await fixture(t), job = await resumeJob(f), other = await resumeJob(f);
  assert.deepEqual(await recoverDownloadStage(job, { discard: true }), { recovered: false, cleaned: true });
  await assert.rejects(fs.stat(job.staging.path), { code: 'ENOENT' }); await assert.rejects(fs.stat(job.staging.path + '.aria2'), { code: 'ENOENT' });
  assert.equal(await fs.readFile(other.staging.path + '.aria2', 'utf8'), 'fixture saved segments');
  const replacement = await resumeJob(f), stage = replacement.staging;
  await fs.rename(stage.path + '.aria2', stage.path + '.recorded-control'); await fs.writeFile(stage.path + '.aria2', 'unowned replacement');
  const rejected = await recoverDownloadStage(replacement);
  assert.equal(rejected.retained, undefined); assert.equal(rejected.cleaned, true);
  assert.equal(await fs.readFile(stage.path + '.aria2', 'utf8'), 'unowned replacement');
  assert.ok(await fs.stat(stage.path + '.recorded-control'));
});

test('restart recovery rejects mismatched path/root receipts without deleting user files', async t => {
  const f = await fixture(t), job = await resumeJob(f), realPath = job.staging.path;
  job.staging.rootIdentity.ino = -1;
  assert.deepEqual(await recoverDownloadStage(job), { recovered: false, cleaned: false });
  assert.ok(await fs.stat(realPath)); assert.ok(await fs.stat(realPath + '.aria2'));
  job.staging.rootIdentity = fileIdentity(await fs.stat(f.root)); job.staging.path = path.join(f.root, 'user-file.part');
  await fs.writeFile(job.staging.path, 'do not remove');
  assert.deepEqual(await recoverDownloadStage(job, { discard: true }), { recovered: false, cleaned: false });
  assert.equal(await fs.readFile(job.staging.path, 'utf8'), 'do not remove'); assert.ok(await fs.stat(realPath));
});

test('verified aria2 adopts the exact prior owner stage, rehashes it and supplies a publication identity', async t => {
  const f = await fixture(t), previousOwner = 'job_' + randomUUID(), job = await resumeJob(f, { ownerId: previousOwner });
  const stage = structuredClone(job.staging);
  const { result, calls, saved } = await runVerified(f, job, { sha256: sha(body).toUpperCase(), action: async ({ child, staged }) => {
    assert.equal(staged, stage.path); assert.equal(String((await fs.stat(staged, { bigint: true })).ino), stage.fileIdentity.ino);
    assert.equal(await fs.readFile(staged + '.aria2', 'utf8'), 'fixture saved segments');
    await fs.writeFile(staged, body); await fs.unlink(staged + '.aria2'); child.emit('close', 0);
  } });
  assert.equal(result.temporary, stage.path); assert.equal(result.verifiedStat.size, BigInt(body.length));
  assert.equal(result.verifiedStat.ino, (await fs.stat(stage.path, { bigint: true })).ino);
  assert.equal(job.transfer.resumed, true); assert.equal(job.resumeAvailable, false); assert.equal(job.staging.resumable, false);
  assert.equal(job.staging.ownerId, previousOwner); assert.equal(job.staging.verifiedIdentity.size, body.length);
  assert.equal(calls.length, 1); assert.ok(saved.some(receipt => receipt.transfer.resumed));
  assert.deepEqual(await fs.readFile(result.temporary), body); await assert.rejects(fs.stat(f.target), { code: 'ENOENT' });
});

test('changed SHA256 or declared size discards the old resume pair and starts a fresh verified stage', async t => {
  const f = await fixture(t);
  for (const change of ['sha256', 'sizeBytes']) {
    const oldOwner = 'job_' + randomUUID(), job = await resumeJob(f, { ownerId: oldOwner });
    const previousPath = job.staging.path, nextBody = change === 'sha256' ? Buffer.alloc(body.length, 65) : Buffer.concat([body, Buffer.from('extra')]);
    const { result } = await runVerified(f, job, { bytes: nextBody, action: async ({ child, staged }) => {
      assert.notEqual(staged, previousPath); assert.equal((await fs.stat(staged)).size, 0);
      await assert.rejects(fs.stat(previousPath), { code: 'ENOENT' }); await assert.rejects(fs.stat(previousPath + '.aria2'), { code: 'ENOENT' });
      await fs.writeFile(staged, nextBody); child.emit('close', 0);
    } });
    assert.equal(job.transfer.resumed, false); assert.equal(job.staging.ownerId, job.id);
    assert.deepEqual(await fs.readFile(result.temporary), nextBody);
  }
});

test('SHA256 mismatch rejects a completed aria2 file and cleans its owned stage/control before publication', async t => {
  const f = await fixture(t), job = await resumeJob(f);
  await assert.rejects(runVerified(f, job, { action: async ({ child, staged }) => {
    await fs.writeFile(staged, Buffer.alloc(body.length, 66)); child.emit('close', 0);
  } }), { code: 'download-integrity' });
  assert.equal(job.staging, null); assert.equal(job.resumeAvailable, false);
  await assert.rejects(fs.stat(f.target), { code: 'ENOENT' });
  assert.equal((await fs.readdir(f.root)).some(name => name.endsWith('.part') || name.endsWith('.aria2')), false);
});

test('an interrupted owned aria2 child retains its exact stage and control for retry', async t => {
  const f = await fixture(t), job = { id: 'job_' + randomUUID() };
  await assert.rejects(runVerified(f, job, { action: async ({ child, staged }) => {
    await fs.writeFile(staged, body.subarray(0, 11)); await fs.writeFile(staged + '.aria2', 'saved interrupt receipt'); child.emit('close', 1);
  } }), { code: 'ARIA2_DOWNLOAD_FAILED' });
  assert.equal(job.resumeAvailable, true); assert.equal(job.staging.resumable, true);
  assert.equal(job.staging.controlIdentity.ino, String((await fs.stat(job.staging.path + '.aria2', { bigint: true })).ino));
  assert.deepEqual(await recoverDownloadStage(structuredClone(job)), { recovered: false, cleaned: false, retained: true });
  await assert.rejects(fs.stat(f.target), { code: 'ENOENT' });
});

test('resume recovery refuses a stage or control with an extra hard link', async t => {
  const f = await fixture(t);
  for (const linked of ['stage', 'control']) {
    const job = await resumeJob(f), named = job.staging.path + (linked === 'control' ? '.aria2' : '');
    await fs.link(named, named + '.user-alias');
    const receipt = await recoverDownloadStage(job);
    assert.notEqual(receipt.retained, true, linked + ' must not be adopted for writing while another name exposes it');
    assert.ok(await fs.stat(named + '.user-alias'));
  }
});

test('a fresh aria2 stage refuses an existing unowned control file before invoking the downloader', async t => {
  const f = await fixture(t);
  for (const suffix of ['.aria2', '.aria2__temp']) {
    const job = { id: 'job_' + randomUUID() }, control = path.join(f.root, '.awiw-' + job.id + '.part' + suffix);
    await fs.writeFile(control, 'keep unowned control file');
    let invoked = false;
    await assert.rejects(runVerified(f, job, { action: async ({ child, staged }) => { invoked = true; await fs.writeFile(staged, body); child.emit('close', 0); } }), { code: 'download-stage-conflict' });
    assert.equal(invoked, false); assert.equal(await fs.readFile(control, 'utf8'), 'keep unowned control file');
    await assert.rejects(fs.stat(f.target), { code: 'ENOENT' });
  }
});

test('persisted decimal-string identities retain exact NTFS inodes above the safe integer limit', () => {
  const ino = 1030479889738345387n, neighboring = ino + 1n;
  assert.equal(Number(ino), Number(neighboring), 'These distinct NTFS IDs collide when represented as Number.');
  const identity = fileIdentity({ dev: 7n, ino, size: 10n, mtimeNs: 1234567890n });
  assert.deepEqual(identity, { dev: '7', ino: String(ino), size: 10, modified: 1234.56789 });
  const receipt = JSON.parse(JSON.stringify(identity));
  assert.equal(identityMatches({ dev: 7n, ino }, receipt), true);
  assert.equal(identityMatches({ dev: 7n, ino: neighboring }, receipt), false);
  assert.equal(identityMatches({ dev: 7n, ino }, { dev: 7, ino: Number(ino) }), true, 'Legacy Number receipts remain readable.');
});

test('owned aria2 temporary control receipts are cleaned while unowned replacements survive', async t => {
  const f = await fixture(t), job = { id: 'job_' + randomUUID() };
  await assert.rejects(runVerified(f, job, { action: async ({ child, staged }) => {
    await fs.writeFile(staged, body.subarray(0, 7)); await fs.writeFile(staged + '.aria2', 'saved control');
    await fs.writeFile(staged + '.aria2__temp', 'owned pending control'); child.emit('close', 1);
  } }), { code: 'ARIA2_DOWNLOAD_FAILED' });
  const temporary = job.staging.path + '.aria2__temp';
  assert.equal(job.staging.controlTemporaryIdentity.ino, String((await fs.stat(temporary, { bigint: true })).ino));
  await fs.rename(temporary, temporary + '.recorded'); await fs.writeFile(temporary, 'unowned replacement control');
  await recoverDownloadStage(job, { discard: true });
  assert.equal(await fs.readFile(temporary, 'utf8'), 'unowned replacement control');
  assert.equal(await fs.readFile(temporary + '.recorded', 'utf8'), 'owned pending control');
  const owned = { id: 'job_' + randomUUID() };
  await assert.rejects(runVerified(f, owned, { action: async ({ child, staged }) => {
    await fs.writeFile(staged, body.subarray(0, 7)); await fs.writeFile(staged + '.aria2', 'saved control');
    await fs.writeFile(staged + '.aria2__temp', 'owned pending control'); child.emit('close', 1);
  } }), { code: 'ARIA2_DOWNLOAD_FAILED' });
  const ownedTemporary = owned.staging.path + '.aria2__temp'; await recoverDownloadStage(owned, { discard: true });
  await assert.rejects(fs.stat(ownedTemporary), { code: 'ENOENT' });
});

test('changed destination discards prior resumable data and an inode substitution cannot pass verification', async t => {
  const f = await fixture(t), job = await resumeJob(f, { ownerId: 'job_' + randomUUID() });
  const previousPath = job.staging.path, next = { ...f, target: path.join(f.root, 'different-model.safetensors') };
  await runVerified(next, job);
  assert.equal(job.transfer.resumed, false); await assert.rejects(fs.stat(previousPath), { code: 'ENOENT' });
  const changed = await resumeJob(f), stage = changed.staging; let inspections = 0;
  await assert.rejects(runVerified(f, changed, { assertDirectory: async () => {
    if (++inspections === 3) { await fs.rename(stage.path, stage.path + '.verified-inode'); await fs.writeFile(stage.path, body); }
  } }), { code: 'download-integrity' });
  assert.equal(changed.resumeAvailable, false); assert.equal(changed.staging, null);
  assert.deepEqual(await fs.readFile(stage.path), body, 'A substituted file is never removed as an owned stage.');
  await assert.rejects(fs.stat(f.target), { code: 'ENOENT' });
});
