import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs, renameSync, writeFileSync, mkdirSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { publishDownload } from '../backend/download-publication.mjs';
import { fileIdentity } from '../backend/civitai-download.mjs';

const bytes = Buffer.from('a complete, fsynced, SHA256-verified download fixture');
const absent = async value => assert.rejects(fs.lstat(value), error => error.code === 'ENOENT');
async function fixture(t, names = {}) {
  const base = await fs.mkdtemp(path.join(tmpdir(), 'awiw-publication-'));
  const root = path.join(base, names.directory || 'models'); await fs.mkdir(root);
  const temporary = path.join(root, names.stage || '.awiw-fixture.part'), target = path.join(root, names.target || 'model.safetensors');
  const handle = await fs.open(temporary, 'wx');
  await handle.writeFile(bytes); await handle.sync();
  const identity = await handle.stat({ bigint: true }); await handle.close();
  const rootIdentity = fileIdentity(await fs.stat(root));
  t.after(async () => {
    assert.ok(path.resolve(base).startsWith(path.resolve(tmpdir()) + path.sep + 'awiw-publication-'));
    await fs.rm(base, { recursive: true, force: true });
  });
  return { base, root, temporary, target, identity, rootIdentity };
}

function helper({ onRequest, onCommit, ready = true } = {}) {
  const child = new EventEmitter();
  child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  child.kills = 0; child.requests = []; child.closed = false;
  child.finish = code => { if (!child.closed) { child.closed = true; child.emit('close', code); } };
  child.kill = () => { child.kills++; queueMicrotask(() => child.finish(null)); return true; };
  let input = '';
  child.stdin.on('data', chunk => {
    input += chunk;
    for (let index; (index = input.indexOf('\n')) !== -1;) {
      const value = JSON.parse(input.slice(0, index)); input = input.slice(index + 1); child.requests.push(value);
      if (child.requests.length === 1) {
        onRequest?.(value, child);
        if (ready) queueMicrotask(() => { if (!child.closed) child.stdout.write('{"ready":true}\n'); });
      } else onCommit?.(value, child);
    }
  });
  return child;
}

test('publication moves an ordinary verified file without copying or leaving another filename', async t => {
  const f = await fixture(t);
  const result = await publishDownload(f.temporary, f.target, f);
  assert.deepEqual(result, { committed: true, method: process.platform === 'win32' ? 'rename' : 'link' });
  const published = await fs.lstat(f.target, { bigint: true });
  for (const key of ['dev', 'ino', 'size', 'mtimeNs']) assert.equal(published[key], f.identity[key]);
  assert.equal(published.nlink, 1n); assert.deepEqual(await fs.readFile(f.target), bytes);
  await absent(f.temporary); assert.deepEqual(await fs.readdir(f.root), [path.basename(f.target)]);
});

test('publication supports persisted numeric verification receipts as well as bigint stats', async t => {
  const f = await fixture(t), identity = fileIdentity(await fs.stat(f.temporary));
  await publishDownload(f.temporary, f.target, { identity, rootIdentity: f.rootIdentity });
  assert.deepEqual(await fs.readFile(f.target), bytes); await absent(f.temporary);
});

test('persisted stage and root receipts compare decimal-string NTFS identities exactly', async t => {
  const f = await fixture(t), receipt = fileIdentity(await fs.stat(f.temporary));
  const identity = { ...receipt, dev: String(f.identity.dev), ino: String(f.identity.ino) };
  const root = await fs.stat(f.root, { bigint: true }), rootIdentity = { dev: String(root.dev), ino: String(root.ino) };
  await publishDownload(f.temporary, f.target, { identity, rootIdentity });
  assert.equal((await fs.lstat(f.target, { bigint: true })).ino, f.identity.ino); await absent(f.temporary);
});

test('noncanonical and precision-losing identity strings never match verified files or folders', async t => {
  const f = await fixture(t), identity = { dev: String(f.identity.dev), ino: String(f.identity.ino), size: String(f.identity.size), mtimeNs: String(f.identity.mtimeNs) };
  for (const ino of ['0' + identity.ino, ' ' + identity.ino, identity.ino + '.0', String(f.identity.ino + 1n)]) {
    await assert.rejects(publishDownload(f.temporary, f.target, { identity: { ...identity, ino } }), error => error.reasonCode === 'stage-changed');
  }
  const root = await fs.stat(f.root, { bigint: true });
  await assert.rejects(publishDownload(f.temporary, f.target, { identity, rootIdentity: { dev: String(root.dev), ino: String(root.ino + 1n) } }), error => error.reasonCode === 'directory-changed');
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('existing target files and directories are preserved and the verified stage is retained', async t => {
  for (const directory of [false, true]) {
    const f = await fixture(t);
    if (directory) await fs.mkdir(f.target); else await fs.writeFile(f.target, 'existing user model');
    await assert.rejects(publishDownload(f.temporary, f.target, f), error => error.code === 'EEXIST');
    if (directory) assert.equal((await fs.stat(f.target)).isDirectory(), true);
    else assert.equal(await fs.readFile(f.target, 'utf8'), 'existing user model');
    assert.deepEqual(await fs.readFile(f.temporary), bytes);
  }
});

test('a target created after native preparation wins without being overwritten', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t); let checks = 0;
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, assertDirectory: async () => {
    if (++checks === 2) await fs.writeFile(f.target, 'late user model', { flag: 'wx' });
  } }), error => error.code === 'EEXIST');
  assert.equal(checks, 2); assert.equal(await fs.readFile(f.target, 'utf8'), 'late user model');
  assert.deepEqual(await fs.readFile(f.temporary), bytes);
});

test('two ready Windows publishers racing for one destination commit exactly one original inode', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t), other = path.join(f.root, '.awiw-other.part');
  await fs.writeFile(other, 'other complete verified bytes');
  const otherIdentity = await fs.stat(other, { bigint: true });
  let release, prepared = 0;
  const barrier = new Promise(resolve => { release = resolve; });
  const guard = () => { let checks = 0; return async () => {
    if (++checks === 2) { if (++prepared === 2) release(); await barrier; }
  }; };
  const results = await Promise.allSettled([
    publishDownload(f.temporary, f.target, { ...f, assertDirectory: guard() }),
    publishDownload(other, f.target, { identity: otherIdentity, rootIdentity: f.rootIdentity, assertDirectory: guard() }),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  const failed = results.find(result => result.status === 'rejected'); assert.equal(failed.reason.code, 'EEXIST');
  const winner = results[0].status === 'fulfilled' ? f : { temporary: other, identity: otherIdentity };
  const loser = results[0].status === 'rejected' ? f.temporary : other;
  assert.equal((await fs.stat(f.target, { bigint: true })).ino, winner.identity.ino);
  assert.equal((await fs.stat(f.target, { bigint: true })).nlink, 1n); await absent(winner.temporary);
  assert.equal((await fs.stat(loser)).isFile(), true);
});

test('Unicode, apostrophes and command-like names travel through JSON without execution', async t => {
  const f = await fixture(t, { directory: "한글 O'Brien $(Write-Output secret); literal", target: "모델 O'Brien $(Write-Output secret); 모델.safetensors" });
  let invocation;
  const spawnImpl = (...args) => { invocation = args; return spawn(...args); };
  await publishDownload(f.temporary, f.target, { ...f, spawnImpl });
  assert.deepEqual(await fs.readFile(f.target), bytes);
  if (process.platform === 'win32') {
    assert.equal(invocation[2].windowsHide, true); assert.equal(invocation[2].shell, false);
    assert.ok(!invocation[1].some(argument => argument.includes(f.root)));
    assert.ok(invocation[1].includes('-NonInteractive')); assert.ok(invocation[1].includes('-File'));
  }
});

test('invalid verification receipts and different or relative directories cannot publish', async t => {
  const f = await fixture(t), elsewhere = path.join(f.base, 'other'); await fs.mkdir(elsewhere);
  for (const [temporary, target, identity] of [
    [f.temporary, f.target, undefined], [f.temporary, f.target, { dev: 0, ino: 0, size: 1 }],
    ['relative.part', f.target, f.identity], [f.temporary, path.join(elsewhere, 'model'), f.identity],
    [f.temporary, f.temporary, f.identity],
  ]) await assert.rejects(publishDownload(temporary, target, { identity }));
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('Windows reserved names and alternate data streams are rejected without native work', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t);
  for (const filename of ['model.safetensors:metadata', 'NUL', 'model.safetensors.', 'model.safetensors ']) {
    await assert.rejects(publishDownload(f.temporary, path.join(f.root, filename), { ...f, spawnImpl: () => assert.fail('must not spawn') }), error => error.code === 'INVALID_DOWNLOAD_PUBLICATION_PATH');
  }
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('directory junctions or symlinks cannot redirect publication to another folder', async t => {
  const f = await fixture(t), alias = path.join(f.base, 'alias');
  await fs.symlink(f.root, alias, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(publishDownload(path.join(alias, path.basename(f.temporary)), path.join(alias, path.basename(f.target)), f), error => error.reasonCode === 'directory-changed');
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('changed stage content or inode is rejected without removing the replacement', async t => {
  for (const replace of [false, true]) {
    const f = await fixture(t);
    if (replace) await fs.rename(f.temporary, path.join(f.root, '.original.part'));
    await fs.writeFile(f.temporary, 'unverified replacement');
    await assert.rejects(publishDownload(f.temporary, f.target, f), error => error.reasonCode === 'stage-changed');
    assert.equal(await fs.readFile(f.temporary, 'utf8'), 'unverified replacement'); await absent(f.target);
  }
});

test('native preparation rejects a stage replaced during helper startup', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t);
  const spawnImpl = (...args) => {
    renameSync(f.temporary, path.join(f.root, '.original.part')); writeFileSync(f.temporary, 'unverified replacement');
    return spawn(...args);
  };
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, spawnImpl }), error => error.reasonCode === 'stage-changed');
  assert.equal(await fs.readFile(f.temporary, 'utf8'), 'unverified replacement'); await absent(f.target);
});

test('native preparation rejects a destination directory replaced during helper startup', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t), old = path.join(f.base, 'old-models');
  const spawnImpl = (...args) => {
    renameSync(f.root, old); mkdirSync(f.root); writeFileSync(f.temporary, 'replacement directory file');
    // This replacement belongs to another writer and must survive failure.
    return spawn(...args);
  };
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, spawnImpl }), error => error.reasonCode === 'directory-changed');
  assert.deepEqual(await fs.readFile(path.join(old, path.basename(f.temporary))), bytes);
  assert.equal(await fs.readFile(f.temporary, 'utf8'), 'replacement directory file');
  await absent(f.target);
});

test('Windows native guards deny stage writes and destination renames during the commit check', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t); let checks = 0;
  await publishDownload(f.temporary, f.target, { ...f, assertDirectory: async () => {
    if (++checks === 2) {
      await assert.rejects(fs.writeFile(f.temporary, 'must not change verified bytes'), error => ['EACCES', 'EPERM', 'EBUSY'].includes(error.code));
      await assert.rejects(fs.rename(f.root, path.join(f.base, 'changed-root')), error => ['EACCES', 'EPERM', 'EBUSY'].includes(error.code));
    }
  } });
  assert.deepEqual(await fs.readFile(f.target), bytes);
});

test('application directory guards can refuse commit and leave both paths untouched', async t => {
  const f = await fixture(t); let checks = 0;
  const refusal = new Error('the registered model source changed');
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, assertDirectory: () => { if (++checks === 2) throw refusal; } }), error => error === refusal);
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('abort before native readiness kills only the hidden helper and retains the stage', async t => {
  const f = await fixture(t), controller = new AbortController();
  const child = helper({ ready: false, onRequest: () => queueMicrotask(() => controller.abort()) });
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, platform: 'win32', signal: controller.signal, spawnImpl: () => child }), error => error.name === 'AbortError');
  assert.equal(child.kills, 1); assert.equal(child.requests.length, 1);
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('abort before starting native work does not spawn or touch either path', async t => {
  const f = await fixture(t), controller = new AbortController(); controller.abort();
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, signal: controller.signal, spawnImpl: () => assert.fail('must not spawn') }), error => error.name === 'AbortError');
  assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('cancellation at native readiness closes the real helper before any rename', { skip: process.platform !== 'win32' }, async t => {
  const f = await fixture(t), controller = new AbortController(); let checks = 0;
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, signal: controller.signal, assertDirectory: () => { if (++checks === 2) controller.abort(); } }), error => error.name === 'AbortError');
  assert.equal(checks, 2); assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
});

test('a lost native receipt after commit is reconciled after crash or cancellation', async t => {
  for (const cancelled of [false, true]) {
    const f = await fixture(t), controller = new AbortController();
    const child = helper({ onCommit: (_, child) => {
      renameSync(f.temporary, f.target);
      if (cancelled) controller.abort(); else child.finish(1);
    } });
    const result = await publishDownload(f.temporary, f.target, { ...f, platform: 'win32', signal: controller.signal, spawnImpl: () => child });
    assert.deepEqual(result, { committed: true, method: 'rename' });
    assert.deepEqual(await fs.readFile(f.target), bytes); await absent(f.temporary);
  }
});

test('helper startup, malformed responses and timeout failures never delete or publish files', async t => {
  for (const mode of ['startup', 'malformed', 'timeout']) {
    const f = await fixture(t);
    const child = helper({ ready: false, onRequest: (_, child) => {
      if (mode === 'startup') queueMicrotask(() => { child.emit('error', new Error('private helper startup diagnostics')); child.finish(1); });
      if (mode === 'malformed') queueMicrotask(() => child.stdout.write('not json\n'));
    } });
    // Keep the timeout fixture alive while the adapter's production timer stays unref'ed.
    const keepAlive = setInterval(() => {}, 1000);
    try {
      await assert.rejects(publishDownload(f.temporary, f.target, { ...f, platform: 'win32', spawnImpl: () => child, timeoutMs: 20 }), error => error.code === 'DOWNLOAD_PUBLICATION_FAILED' && !error.message.includes('private'));
    } finally { clearInterval(keepAlive); }
    assert.deepEqual(await fs.readFile(f.temporary), bytes); await absent(f.target);
  }
});

test('a claimed helper success with another writer\'s target is never accepted as a verified commit', async t => {
  const f = await fixture(t), child = helper({ onCommit: (_, child) => {
    writeFileSync(f.target, 'unverified user file'); child.stdout.write('{"published":true}\n'); child.finish(0);
  } });
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, platform: 'win32', spawnImpl: () => child }), error => error.reasonCode === 'stage-changed');
  assert.equal(await fs.readFile(f.target, 'utf8'), 'unverified user file'); assert.deepEqual(await fs.readFile(f.temporary), bytes);
});

test('POSIX publication fallback atomically refuses late targets and removes only its own stage', async t => {
  const f = await fixture(t); let checks = 0;
  await assert.rejects(publishDownload(f.temporary, f.target, { ...f, platform: 'linux', assertDirectory: async () => {
    if (++checks === 2) await fs.writeFile(f.target, 'late user file');
  } }), error => error.code === 'EEXIST');
  assert.equal(await fs.readFile(f.target, 'utf8'), 'late user file'); assert.deepEqual(await fs.readFile(f.temporary), bytes);
  await fs.unlink(f.target);
  assert.deepEqual(await publishDownload(f.temporary, f.target, { ...f, platform: 'linux' }), { committed: true, method: 'link' });
  await absent(f.temporary); assert.equal((await fs.lstat(f.target)).nlink, 1);
});
