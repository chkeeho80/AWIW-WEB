import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readdir, readFile, writeFile, rename, realpath, lstat, rm, symlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdirSync, renameSync, symlinkSync } from 'node:fs';
import { promisify } from 'node:util';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { createComfyManagerOperations } from '../backend/comfy-manager-operations.mjs';
import { verifyContainedUnlinkedPath } from '../backend/comfy-maintenance-paths.mjs';
import { parseGitStatus } from '../backend/comfy-git-state.mjs';

const exec = promisify(execFile);
const git = async (cwd, args) => {
  const result = await exec('git', ['-c', 'core.hooksPath=' + join(cwd, '.git', 'no-hooks'), ...args], { cwd, windowsHide: true });
  return args.includes('-z') ? result.stdout : result.stdout.trim();
};
const exists = path => lstat(path).then(() => true).catch(error => { if (error.code === 'ENOENT') return false; throw error; });
const directoryLink = (target, path) => symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir');
const conflict = error => error.statusCode === 409;

function archive() {
  const name = Buffer.from('__init__.py'), data = Buffer.from('# fixture package');
  let crc = 0xffffffff;
  for (const byte of data) { crc ^= byte; for (let index = 0; index < 8; index++) crc = crc & 1 ? 0xedb88320 ^ crc >>> 1 : crc >>> 1; }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20, 4); local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(name.length, 28);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12); end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

async function registryFixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-maintenance-paths-')), root = join(temp, 'ComfyUI'), dir = join(temp, 'owner');
  await mkdir(join(root, 'custom_nodes'), { recursive: true }); await mkdir(dir);
  await writeFile(join(root, 'main.py'), '# fixture');
  let downloads = 0;
  const hooks = { duringDownload: null };
  const env = { id: 'test', root, url: 'http://127.0.0.1:1', python: process.execPath };
  const service = await createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log: () => {},
    fetchImpl: async url => {
      if (url.endsWith('.zip')) { if (++downloads > 1) await hooks.duringDownload?.(); return new Response(archive()); }
      return Response.json({ node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusActive', deprecated: false,
        downloadUrl: 'https://cdn.comfy.org/fixture.zip', dependencies: [] });
    } });
  t.after(async () => { await service.close(); assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep)); assert.ok(temp.includes('awiw-maintenance-paths-')); await rm(temp, { recursive: true, force: true }); });
  const review = () => service.operations.reviewAction(env.id, { kind: 'node-registry-install', nodeId: 'fixture-node', version: '1.2.3' });
  async function finish(job) {
    for (let index = 0; index < 200; index++) {
      const value = service.jobs().find(item => item.id === job.id);
      if (!['queued', 'running'].includes(value.status)) return value;
      await new Promise(resolveWait => setTimeout(resolveWait, 5));
    }
    throw new Error('Fixture maintenance job did not finish.');
  }
  return { temp, root, service, env, hooks, review, finish };
}

for (const collision of ['Fixture-Node.DISABLED', '.disabled/Fixture-Node', 'FIXTURE-NODE']) {
  test(`Registry review refuses existing case-folded package ${collision}`, async t => {
    const f = await registryFixture(t), target = join(f.root, 'custom_nodes', collision);
    await mkdir(target, { recursive: true }); await writeFile(join(target, 'preserve.txt'), 'original');
    await assert.rejects(f.review(), conflict);
    assert.equal(await readFile(join(target, 'preserve.txt'), 'utf8'), 'original'); assert.deepEqual(f.service.jobs(), []);
  });
}

test('Registry review refuses linked custom_nodes even when the target remains inside ComfyUI', async t => {
  const f = await registryFixture(t), base = join(f.root, 'custom_nodes'), other = join(f.root, 'other-nodes');
  await rename(base, other); await directoryLink(other, base);
  await assert.rejects(f.review(), conflict); assert.deepEqual(f.service.jobs(), []); assert.equal(await exists(join(other, 'fixture-node')), false);
});

test('Registry apply rejects a replaced custom_nodes directory before admitting any job', async t => {
  const f = await registryFixture(t), plan = await f.review(), base = join(f.root, 'custom_nodes');
  await rename(base, join(f.root, 'original-nodes')); await mkdir(base);
  await assert.rejects(f.service.operations.applyAction(f.env.id, { planId: plan.id }), conflict);
  assert.deepEqual(f.service.jobs(), []); assert.equal(await exists(join(base, 'fixture-node')), false);
});

test('Registry publish rejects a parent redirected during archive download and leaves outside files intact', async t => {
  const f = await registryFixture(t), plan = await f.review(), base = join(f.root, 'custom_nodes'), outside = join(f.temp, 'outside');
  await mkdir(outside); await writeFile(join(outside, 'preserve.txt'), 'outside bytes');
  f.hooks.duringDownload = async () => { await rename(base, join(f.root, 'original-nodes')); await directoryLink(outside, base); };
  const job = await f.finish(await f.service.operations.applyAction(f.env.id, { planId: plan.id }));
  assert.equal(job.status, 'failed'); assert.equal(job.recovery, 'not-needed');
  assert.equal(await exists(join(outside, 'fixture-node')), false); assert.equal(await readFile(join(outside, 'preserve.txt'), 'utf8'), 'outside bytes');
});

test('Registry publish checks newly occupied disabled names after archive download', async t => {
  const f = await registryFixture(t), plan = await f.review(), collision = join(f.root, 'custom_nodes', '.disabled', 'FIXTURE-NODE');
  f.hooks.duringDownload = async () => { await mkdir(collision, { recursive: true }); await writeFile(join(collision, 'preserve.txt'), 'arrived during download'); };
  const job = await f.finish(await f.service.operations.applyAction(f.env.id, { planId: plan.id }));
  assert.equal(job.status, 'failed'); assert.equal(await exists(plan.destination), false);
  assert.equal(await readFile(join(collision, 'preserve.txt'), 'utf8'), 'arrived during download');
});

test('Registry install retains its directory evidence without treating unrelated new nodes as replacement', async t => {
  const f = await registryFixture(t), plan = await f.review();
  f.hooks.duringDownload = async () => { await mkdir(join(f.root, 'custom_nodes', 'other-package')); };
  const job = await f.finish(await f.service.operations.applyAction(f.env.id, { planId: plan.id }));
  assert.equal(job.status, 'complete'); assert.equal(await readFile(join(plan.destination, '__init__.py'), 'utf8'), '# fixture package');
  assert.ok(plan.installBaseProof); assert.ok(plan.rootIdentity);
});

async function updateFixture(t, name = 'node-a') {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-maintenance-update-')), root = join(temp, 'ComfyUI'), seed = join(temp, 'seed');
  await mkdir(seed); await git(seed, ['init', '-b', 'main']); await git(seed, ['config', 'user.email', 'fixture@example.invalid']); await git(seed, ['config', 'user.name', 'Fixture']);
  await writeFile(join(seed, 'main.py'), '# initial'); await writeFile(join(seed, 'comfyui_version.py'), '__version__ = "1.0.0"'); await writeFile(join(seed, '__init__.py'), '# original');
  await writeFile(join(seed, '.gitignore'), 'custom_nodes/\nawiw-backups/\n'); await git(seed, ['add', '.']); await git(seed, ['commit', '-m', 'initial']);
  await git(temp, ['clone', seed, root]); await mkdir(join(root, 'custom_nodes'));
  const node = join(root, 'custom_nodes', name), outside = join(temp, 'outside-node');
  await git(temp, ['clone', seed, node]); await git(temp, ['clone', seed, outside]);
  const initial = await git(node, ['rev-parse', 'HEAD']);
  await writeFile(join(seed, '__init__.py'), '# reviewed update'); await git(seed, ['add', '.']); await git(seed, ['commit', '-m', 'update']); await git(seed, ['tag', 'v1.1.0']);
  const hooks = { persist: null }, env = { id: 'test', root };
  const packagePath = async (currentRoot, id) => {
    const base = await realpath(join(currentRoot, 'custom_nodes')), target = join(base, id), info = await lstat(target);
    if (info.isSymbolicLink()) throw Object.assign(new Error('Linked package folders cannot be managed here.'), { statusCode: 409 });
    const canonical = await realpath(target);
    if (!canonical.startsWith(currentRoot + sep)) throw Object.assign(new Error('The package is outside the configured custom_nodes folder.'), { statusCode: 409 });
    return canonical;
  };
  const repoInfo = async path => {
    const [head, branch, status] = await Promise.all([git(path, ['rev-parse', 'HEAD']), git(path, ['branch', '--show-current']), git(path, ['status', '--porcelain=v1', '-z'])]);
    return { git: true, head, branch, ...parseGitStatus(status), remote: 'https://github.com/Comfy-Org/ComfyUI.git' };
  };
  const operations = createComfyManagerOperations({ git, repoInfo, packagePath, rootFor: async () => realpath(env.root), repositoryUrl: value => value,
    append: (job, value) => { job.output += value; }, persist: async () => hooks.persist?.(),
    fetchImpl: async () => Response.json({ tag_name: 'v1.1.0', draft: false, prerelease: false }) });
  t.after(async () => { assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep)); assert.ok(temp.includes('awiw-maintenance-update-')); await rm(temp, { recursive: true, force: true }); });
  const plan = { id: randomUUID(), root, kind: 'nodes-update', warnings: [], commands: [] };
  await operations.review(env, { names: [name] }, plan);
  const replaceNode = async () => { await rename(node, join(temp, 'reviewed-node')); await directoryLink(outside, node); };
  return { temp, root, seed, node, outside, initial, operations, env, plan, hooks, replaceNode };
}

test('node update rejects a same-revision linked replacement before changing either checkout', async t => {
  const f = await updateFixture(t); await f.replaceNode();
  await assert.rejects(f.operations.execute(f.env, f.plan, { output: '' }), conflict);
  assert.equal(await git(f.outside, ['rev-parse', 'HEAD']), f.initial); assert.equal(await git(f.outside, ['branch', '--list', 'awiw-backup/*']), '');
  assert.equal(await git(join(f.temp, 'reviewed-node'), ['rev-parse', 'HEAD']), f.initial);
});

test('node update rechecks its named target after queued stage persistence before merging', async t => {
  const f = await updateFixture(t), job = { output: '' };
  f.hooks.persist = async () => { if (job.stage === 'updating-1-of-1') { f.hooks.persist = null; await f.replaceNode(); } };
  await assert.rejects(f.operations.execute(f.env, f.plan, job), conflict);
  assert.equal(await git(f.outside, ['rev-parse', 'HEAD']), f.initial); assert.equal(await git(f.outside, ['branch', '--list', 'awiw-backup/*']), '');
  assert.equal(await git(join(f.temp, 'reviewed-node'), ['rev-parse', 'HEAD']), f.initial); assert.equal(job.recovery, 'not-needed');
});

test('node update rejects a replacement of the entire custom_nodes parent with an outside junction', async t => {
  const f = await updateFixture(t), base = join(f.root, 'custom_nodes'), outsideBase = join(f.temp, 'outside-base');
  await mkdir(outsideBase); await rename(f.outside, join(outsideBase, 'node-a')); await rename(base, join(f.root, 'reviewed-nodes')); await directoryLink(outsideBase, base);
  await assert.rejects(f.operations.execute(f.env, f.plan, { output: '' }), conflict);
  assert.equal(await git(join(outsideBase, 'node-a'), ['rev-parse', 'HEAD']), f.initial);
});

test('same-revision directory replacement and renamed Comfy roots fail identity proof without following links', async t => {
  const f = await updateFixture(t); await rename(f.node, join(f.temp, 'reviewed-node')); await rename(f.outside, f.node);
  await assert.rejects(f.operations.execute(f.env, f.plan, { output: '' }), conflict); assert.equal(await git(f.node, ['rev-parse', 'HEAD']), f.initial);
  await rename(f.root, join(f.temp, 'reviewed-root')); await mkdir(join(f.root, 'custom_nodes'), { recursive: true }); await writeFile(join(f.root, 'main.py'), '# replaced root');
  await assert.rejects(f.operations.execute(f.env, f.plan, { output: '' }), conflict); assert.equal(await exists(join(f.root, 'awiw-backups')), false);
});

test('a custom-node package named core remains a node target and receives its reviewed update', async t => {
  const f = await updateFixture(t, 'core'), job = { output: '' };
  await f.operations.execute(f.env, f.plan, job);
  assert.equal(await git(f.node, ['rev-parse', 'HEAD']), f.plan.targets[0].commit); assert.equal(job.recovery, 'retained');
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial);
});

test('a substituted later batch target stops the first update before any source changes', async t => {
  const f = await updateFixture(t), second = join(f.root, 'custom_nodes', 'node-b');
  await git(f.temp, ['clone', f.node, second]); await git(second, ['remote', 'set-url', 'origin', f.seed]);
  const plan = { id: randomUUID(), root: f.root, kind: 'nodes-update', warnings: [], commands: [] };
  await f.operations.review(f.env, { names: ['node-a', 'node-b'] }, plan);
  await rename(second, join(f.temp, 'reviewed-second')); await directoryLink(f.outside, second);
  await assert.rejects(f.operations.execute(f.env, plan, { output: '' }), conflict);
  assert.equal(await git(f.node, ['rev-parse', 'HEAD']), f.initial); assert.equal(await git(f.node, ['branch', '--list', 'awiw-backup/*']), '');
  assert.equal(await git(f.outside, ['rev-parse', 'HEAD']), f.initial); assert.equal(await git(f.outside, ['branch', '--list', 'awiw-backup/*']), '');
});

async function lifecycleFixture(t, name = 'fixture-node') {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-maintenance-lifecycle-')), root = join(temp, 'ComfyUI'), dir = join(temp, 'owner');
  const base = join(root, 'custom_nodes'), outside = join(temp, 'outside-nodes'), hooks = { afterQueued: null, error: null };
  await mkdir(join(base, name), { recursive: true }); await mkdir(dir);
  await writeFile(join(root, 'main.py'), '# fixture'); await writeFile(join(base, name, 'preserve.txt'), 'reviewed original bytes');
  const env = { id: 'fixture', root, url: 'http://127.0.0.1:1', python: process.execPath };
  const service = await createComfyManagement({ dir, getEnv: () => env, saveEnvironments: async () => {}, log: () => {}, onActivity: event => {
    if (event.kind === 'comfy-job' && event.data.status === 'queued' && hooks.afterQueued) {
      const hook = hooks.afterQueued; hooks.afterQueued = null;
      try { hook(); } catch (error) { hooks.error = error; }
    }
  } });
  t.after(async () => { await service.close(); assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep)); assert.ok(temp.includes('awiw-maintenance-lifecycle-')); await rm(temp, { recursive: true, force: true }); });
  const review = body => service.operations.reviewMaintenanceAction(env.id, body);
  const apply = plan => service.operations.applyMaintenanceAction(env.id, { planId: plan.planId, reviewDigest: plan.reviewDigest });
  async function finish(receipt) {
    for (let index = 0; index < 200; index++) {
      const job = service.jobs().find(item => item.id === receipt.job.id);
      if (!['queued', 'running'].includes(job.status)) return job;
      await new Promise(resolveWait => setTimeout(resolveWait, 5));
    }
    throw new Error('Fixture lifecycle job did not finish.');
  }
  const swapBase = async () => { await rename(base, outside); await directoryLink(outside, base); };
  return { temp, root, base, outside, env, service, hooks, review, apply, finish, swapBase };
}

for (const kind of ['node-enable', 'node-disable', 'node-remove', 'node-restore']) {
  test(`${kind} rejects an outside parent junction preserving the reviewed source inode before admission`, async t => {
    const name = kind === 'node-enable' ? 'fixture-node.disabled' : 'fixture-node', f = await lifecycleFixture(t, name);
    let removal;
    if (kind === 'node-restore') removal = await f.finish(await f.apply(await f.review({ kind: 'node-remove', nodeId: name })));
    const plan = await f.review(kind === 'node-restore' ? { kind, jobId: removal.id } : { kind, nodeId: name });
    const jobsBefore = f.service.jobs().length;
    await f.swapBase();
    await assert.rejects(f.apply(plan), conflict);
    assert.equal(f.service.jobs().length, jobsBefore);
    const preserved = kind === 'node-restore' ? join(removal.backup, 'preserve.txt') : join(f.outside, name, 'preserve.txt');
    assert.equal(await readFile(preserved, 'utf8'), 'reviewed original bytes');
    if (kind !== 'node-remove') assert.equal(await exists(join(f.outside, kind === 'node-disable' ? name + '.disabled' : 'fixture-node')), false);
  });
}

test('node-disable rechecks its parent after the accepted queued receipt is persisted and before rename', async t => {
  const f = await lifecycleFixture(t), plan = await f.review({ kind: 'node-disable', nodeId: 'fixture-node' });
  let swapped = false;
  f.hooks.afterQueued = () => { renameSync(f.base, f.outside); symlinkSync(f.outside, f.base, process.platform === 'win32' ? 'junction' : 'dir'); swapped = true; };
  const job = await f.finish(await f.apply(plan));
  assert.equal(f.hooks.error, null); assert.equal(swapped, true); assert.equal(job.status, 'failed');
  assert.equal(await readFile(join(f.outside, 'fixture-node', 'preserve.txt'), 'utf8'), 'reviewed original bytes');
  assert.equal(await exists(join(f.outside, 'fixture-node.disabled')), false);
});

test('node-restore rejects a backup ancestor junction preserving the reviewed source inode', async t => {
  const f = await lifecycleFixture(t), removal = await f.finish(await f.apply(await f.review({ kind: 'node-remove', nodeId: 'fixture-node' })));
  const plan = await f.review({ kind: 'node-restore', jobId: removal.id }), backupBase = join(f.root, 'awiw-backups', 'custom-nodes'), outside = join(f.temp, 'outside-backups');
  await rename(backupBase, outside); await directoryLink(outside, backupBase);
  const jobsBefore = f.service.jobs().length;
  await assert.rejects(f.apply(plan), conflict);
  assert.equal(f.service.jobs().length, jobsBefore); assert.equal(await exists(join(f.base, 'fixture-node')), false);
  assert.equal(await readFile(join(outside, removal.planId, 'fixture-node', 'preserve.txt'), 'utf8'), 'reviewed original bytes');
});

test('node-disable retains a destination appearing after queued receipt persistence', async t => {
  const f = await lifecycleFixture(t), plan = await f.review({ kind: 'node-disable', nodeId: 'fixture-node' }), destination = join(f.base, 'fixture-node.disabled');
  let appeared = false;
  f.hooks.afterQueued = () => { mkdirSync(destination); appeared = true; };
  const job = await f.finish(await f.apply(plan));
  assert.equal(f.hooks.error, null); assert.equal(appeared, true); assert.equal(job.status, 'failed');
  assert.equal(await readFile(join(f.base, 'fixture-node', 'preserve.txt'), 'utf8'), 'reviewed original bytes');
  assert.deepEqual(await readdir(destination), []);
});

async function pythonFixture(t) {
  const temp = await mkdtemp(join(tmpdir(), 'awiw-maintenance-python-')), root = join(temp, 'ComfyUI'), parent = join(root, 'python-envs');
  const venv = join(parent, 'fixture'), bin = join(venv, process.platform === 'win32' ? 'Scripts' : 'bin'), python = join(bin, process.platform === 'win32' ? 'python.exe' : 'python');
  await mkdir(join(root, 'custom_nodes'), { recursive: true }); await mkdir(bin, { recursive: true });
  await writeFile(join(root, 'main.py'), '# fixture'); await writeFile(join(venv, 'pyvenv.cfg'), 'fixture');
  await writeFile(join(venv, 'marker'), 'original environment'); await writeFile(python, '# mock executable; never executed');
  const env = { id: 'fixture', root, python }, hooks = { persist: null, run: null }, calls = [], job = { output: '' };
  const operations = createComfyManagerOperations({ rootFor: async () => realpath(root), pythonFor: async () => python,
    fingerprint: async path => { const info = await lstat(path); return `${path}:${info.dev}:${info.ino}:${info.mtimeMs}:${info.size}`; },
    treeSize: async () => ({ bytes: 100, files: 3, digest: 'same-fixture-tree' }), inspectPackages: async () => [],
    fetchImpl: async url => url.endsWith('.zip') ? new Response(archive()) : Response.json({ node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusActive', deprecated: false,
      downloadUrl: 'https://cdn.comfy.org/fixture.zip', dependencies: ['fixture-dependency'] }),
    append: (value, output) => { value.output += output; }, persist: async () => hooks.persist?.(job),
    runCommand: async (...args) => { calls.push(args); if (args[2].at(-1) === 'check') return { captured: true, complete: true, exitCode: 0, signal: null, stdout: 'No broken requirements found.\n', stderr: '' }; await hooks.run?.(...args); } });
  const plan = { id: randomUUID(), root, environmentId: env.id, kind: 'node-registry-install', warnings: [], commands: [] };
  await operations.review(env, { nodeId: 'fixture-node', version: '1.2.3' }, plan);
  t.after(async () => { assert.ok(resolve(temp).startsWith(resolve(tmpdir()) + sep)); assert.ok(temp.includes('awiw-maintenance-python-')); await rm(temp, { recursive: true, force: true }); });
  const outside = join(temp, 'outside-environments'), swapParent = async () => { await rename(parent, outside); await directoryLink(outside, parent); };
  return { temp, root, parent, venv, bin, python, env, hooks, calls, job, plan, operations, outside, swapParent, execute: () => operations.execute(env, plan, job) };
}

test('Python backup rejects a nested environment parent junction preserving reviewed inode and tree evidence', async t => {
  const f = await pythonFixture(t); await f.swapParent();
  await assert.rejects(f.execute(), conflict);
  assert.equal(f.calls.length, 0); assert.equal(await exists(join(f.root, 'awiw-backups')), false);
  assert.equal(await readFile(join(f.outside, 'fixture', 'marker'), 'utf8'), 'original environment');
});

test('Python backup rechecks canonical environment ancestry after its queued stage is persisted', async t => {
  const f = await pythonFixture(t);
  f.hooks.persist = async job => { if (job.stage === 'backing-up-environment' && !job.environmentReady) { f.hooks.persist = null; await f.swapParent(); } };
  await assert.rejects(f.execute(), conflict);
  assert.equal(f.calls.length, 0); assert.equal(f.job.environmentReady, undefined); assert.equal(f.job.recovery, 'not-needed');
  assert.equal(await exists(f.job.environmentBackup), false); assert.equal(await readFile(join(f.outside, 'fixture', 'marker'), 'utf8'), 'original environment');
});

test('Python pip guard rejects a redirected bin parent after baseline verification and before package installation', async t => {
  const f = await pythonFixture(t), outside = join(f.temp, 'outside-bin');
  f.hooks.persist = async job => { if (job.stage === 'installing-package') { f.hooks.persist = null; await rename(f.bin, outside); await directoryLink(outside, f.bin); } };
  await assert.rejects(f.execute(), conflict);
  assert.equal(f.calls.length, 1); assert.equal(f.calls[0][2].at(-1), 'check'); assert.equal(f.job.recovery, 'not-needed');
  assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original environment'); assert.equal(await exists(join(outside, process.platform === 'win32' ? 'python.exe' : 'python')), true);
});

test('Python recovery does not rename an environment redirected outside its reviewed root after installation begins', async t => {
  const f = await pythonFixture(t);
  f.hooks.run = async () => { await writeFile(join(f.venv, 'marker'), 'changed before relocation'); await f.swapParent(); throw new Error('fixture install failure'); };
  await assert.rejects(f.execute(), /fixture install failure.*Recovery needs attention/);
  assert.equal(f.job.recovery, 'blocked'); assert.equal(await readFile(join(f.outside, 'fixture', 'marker'), 'utf8'), 'changed before relocation');
  assert.equal(await readFile(join(f.job.environmentBackup, 'marker'), 'utf8'), 'original environment');
  assert.equal(await exists(join(f.root, 'awiw-backups', 'management', f.plan.id, 'failed-environment')), false);
});

test('Python recovery rejects a redirected backup ancestor without moving the current environment or outside backup', async t => {
  const f = await pythonFixture(t), backups = join(f.root, 'awiw-backups'), outside = join(f.temp, 'outside-backups');
  f.hooks.run = async () => { await writeFile(join(f.venv, 'marker'), 'changed before failure'); await rename(backups, outside); await directoryLink(outside, backups); throw new Error('fixture install failure'); };
  await assert.rejects(f.execute(), /fixture install failure.*Recovery needs attention/);
  assert.equal(f.job.recovery, 'blocked'); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'changed before failure');
  assert.equal(await readFile(join(outside, 'management', f.plan.id, 'environment', 'marker'), 'utf8'), 'original environment');
  assert.equal(await exists(join(outside, 'management', f.plan.id, 'failed-environment')), false);
});

test('Python backup validates future recovery directory ancestry before creating any outside directory', async t => {
  const f = await pythonFixture(t), outside = join(f.temp, 'outside-backups');
  await mkdir(outside); await writeFile(join(outside, 'preserve.txt'), 'outside original'); await directoryLink(outside, join(f.root, 'awiw-backups'));
  await assert.rejects(f.execute(), conflict);
  assert.equal(f.calls.length, 0); assert.deepEqual(await readdir(outside), ['preserve.txt']); assert.equal(f.job.environmentBackup, undefined);
});

test('directory containment allows a normal virtual-environment executable leaf symlink', async t => {
  const f = await pythonFixture(t), executable = join(f.temp, 'system-interpreter');
  await writeFile(executable, '# mock external interpreter'); await rm(f.python);
  try { await symlink(executable, f.python, 'file'); }
  catch (error) { if (process.platform === 'win32' && ['EPERM', 'EACCES'].includes(error.code)) { t.skip('This Windows account cannot create executable-file symlinks.'); return; } throw error; }
  await verifyContainedUnlinkedPath(f.root, f.venv); await verifyContainedUnlinkedPath(f.venv, f.bin);
  assert.equal((await lstat(f.python)).isSymbolicLink(), true);
});
