import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, stat, symlink, lstat } from 'node:fs/promises';
import { join, dirname, relative } from 'node:path';
import { tmpdir } from 'node:os';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash } from 'node:crypto';
import { createComfyManagerOperations, inspectRegistryArchive } from '../backend/comfy-manager-operations.mjs';
import { createComfyManagement } from '../backend/comfy-management.mjs';
import { filterComfyPackages } from '../src/comfy-manager.js';
import { parseGitStatus, hasTrackedChanges, assertGitUpdatePathsSafe } from '../backend/comfy-git-state.mjs';

const exec = promisify(execFile);
const git = async (cwd, args) => { const result = (await exec('git', ['-c', 'core.hooksPath=/dev/null', ...args], { cwd, windowsHide: true })).stdout; return args.includes('-z') ? result : result.trim(); };
const has = file => stat(file).then(() => true).catch(() => false);
async function repoInfo(path) { try { const [head, branch, status, remote] = await Promise.all([git(path, ['rev-parse', 'HEAD']), git(path, ['branch', '--show-current']), git(path, ['status', '--porcelain=v1', '-z']), git(path, ['remote', 'get-url', 'origin'])]); return { git: true, head, branch, ...parseGitStatus(status), remote }; } catch { return { git: false }; } }
const dependencyResult = (lines = []) => ({ captured: true, complete: true, exitCode: lines.length ? 1 : 0, signal: null, stdout: lines.length ? lines.join('\n') + '\n' : 'No broken requirements found.\n', stderr: '' });
async function fixture(t, { run = async () => {}, check = async () => dependencyResult(), fetchImpl, persist = async () => {}, inspectPackages = async () => [{ name: 'torch', version: '2.9.0+cu130' }], applicationRecovery = false } = {}) {
  const cleanup = [];
  const temp = await mkdtemp(join(tmpdir(), 'awiw-manager-ops-')), root = join(temp, 'ComfyUI'), venv = join(root, 'venv'), seed = join(temp, 'seed');
  await mkdir(seed); await git(seed, ['init', '-b', 'main']); await git(seed, ['config', 'user.email', 'fixture@example.invalid']); await git(seed, ['config', 'user.name', 'Fixture']);
  await writeFile(join(seed, 'main.py'), '# fixture'); await writeFile(join(seed, 'comfyui_version.py'), '__version__ = "1.0.0"'); await writeFile(join(seed, '__init__.py'), '# node'); await writeFile(join(seed, '.gitignore'), 'custom_nodes/\nvenv/\nmodels/\nawiw-backups/\n');
  await git(seed, ['add', '.']); await git(seed, ['commit', '-m', 'initial']); await git(temp, ['clone', seed, root]);
  await mkdir(join(root, 'custom_nodes')); await mkdir(join(venv, 'bin'), { recursive: true }); await writeFile(join(venv, 'pyvenv.cfg'), 'fixture'); await writeFile(join(venv, 'marker'), 'original');
  await mkdir(join(root, 'models')); await writeFile(join(root, 'models', 'preserve.txt'), 'original asset');
  const initial = await git(root, ['rev-parse', 'HEAD']), calls = [], env = { id: 'test', root, python: join(venv, 'bin', 'python'), url: 'http://127.0.0.1:1' };
  const recoveryBase = applicationRecovery ? join(temp, 'awiw-data', 'recovery', 'comfy') : join(root, 'awiw-backups');
  const operations = createComfyManagerOperations({ git, repoInfo, repositoryUrl: () => 'https://github.com/Comfy-Org/ComfyUI.git', rootFor: async () => root, pythonFor: async () => env.python, packagePath: async (_, name) => join(root, 'custom_nodes', name), fingerprint: async file => file, treeSize: async () => ({ bytes: 100, digest: 'fixture' }), recoveryBaseFor: () => recoveryBase, fetchImpl: fetchImpl || (async () => Response.json({ tag_name: 'v1.1.0', draft: false, prerelease: false })), runCommand: async (...args) => { calls.push(args); return args[2].at(-1) === 'check' ? check(...args) : run(...args); }, append: (job, value) => { job.output = (job.output || '') + value; }, persist, inspectPackages });
  async function updateSeed(requirements = true) { await writeFile(join(seed, 'comfyui_version.py'), '__version__ = "1.1.0"'); if (requirements) await writeFile(join(seed, 'requirements.txt'), '# fixture requirements'); await git(seed, ['add', '.']); await git(seed, ['commit', '-m', 'update']); await git(seed, ['tag', 'v1.1.0']); }
  const plan = kind => ({ id: createHash('sha256').update(Math.random().toString()).digest('hex').slice(0, 16), root, kind, warnings: [], commands: [] });
  t.after(async () => { for (const close of cleanup) await close(); assert.ok(relative(tmpdir(), temp).startsWith('awiw-manager-ops-')); await rm(temp, { recursive: true, force: true }); });
  return { temp, root, venv, seed, initial, calls, operations, env, updateSeed, plan, cleanup, recoveryBase };
}
function zip(entries) {
  const table = Array.from({ length: 256 }, (_, n) => { for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; });
  const local = [], central = []; let offset = 0;
  for (const [name, value] of Object.entries(entries)) { const n = Buffer.from(name), data = Buffer.from(value); let crc = 0xffffffff; for (const byte of data) crc = table[(crc ^ byte) & 255] ^ crc >>> 8; crc = (crc ^ 0xffffffff) >>> 0;
    const l = Buffer.alloc(30); l.writeUInt32LE(0x04034b50); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(data.length, 18); l.writeUInt32LE(data.length, 22); l.writeUInt16LE(n.length, 26); local.push(l, n, data);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(data.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(offset, 42); central.push(c, n); offset += l.length + n.length + data.length;
  }
  const directory = Buffer.concat(central), end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(entries).length, 8); end.writeUInt16LE(Object.keys(entries).length, 10); end.writeUInt32LE(directory.length, 12); end.writeUInt32LE(offset, 16); return Buffer.concat([...local, directory, end]);
}

test('Registry ZIP validation rejects traversal, colliding Windows paths and corruption before extraction', () => {
  assert.equal(inspectRegistryArchive(zip({ '__init__.py': '# node', 'folder/data.txt': 'okay' })).files.length, 2);
  for (const name of ['../outside.py', '/absolute.py', 'C:/outside.py', 'folder\\escape.py', 'AUX.txt', 'folder./x', '.git/config']) assert.throws(() => inspectRegistryArchive(zip({ '__init__.py': '', [name]: 'x' })), /unsafe/);
  assert.throws(() => inspectRegistryArchive(zip({ '__init__.py': '', 'A.py': '', 'a.py': '' })), /duplicate/);
  assert.throws(() => inspectRegistryArchive(zip({ '__init__.py': '', folder: 'file', 'folder/file': 'nested' })), /collide/);
  const corrupt = zip({ '__init__.py': '# hello' }); corrupt[45] ^= 1; assert.throws(() => inspectRegistryArchive(corrupt), /integrity|header/);
});

test('official stable Core update applies requirements with runtime constraints and retains recovery evidence', async t => {
  const f = await fixture(t); await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  assert.equal(plan.targets[0].releaseTag, 'v1.1.0'); assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial, 'review leaves checkout unchanged');
  assert.deepEqual(plan.preservedPackages, [{ name: 'torch', version: '2.9.0+cu130' }]);
  const job = { output: '' }; await f.operations.execute(f.env, plan, job);
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), plan.targets[0].commit); assert.equal(job.recovery, 'retained');
  assert.ok(f.calls.some(([, , args]) => args.includes('--constraint') && args.includes('-r') && args.includes('--isolated'))); assert.ok(f.calls.some(([, , args]) => args.at(-1) === 'check'));
  assert.equal(await readFile(join(f.root, 'models', 'preserve.txt'), 'utf8'), 'original asset'); assert.ok(await has(join(job.backup, 'environment', 'marker')));
});

test('application recovery storage restores failed Core update without creating backups in ComfyUI', async t => {
  const f = await fixture(t, { applicationRecovery: true, run: async () => {
    await writeFile(join(f.venv, 'marker'), 'changed by attempted update'); throw new Error('fixture dependency failure');
  } });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  const job = { output: '' }; await assert.rejects(f.operations.execute(f.env, plan, job), /fixture dependency failure/);
  assert.equal(job.recovery, 'restored'); assert.equal(plan.recoveryBase, f.recoveryBase);
  assert.equal(job.backup, join(f.recoveryBase, 'management', plan.id));
  assert.equal(await has(join(f.root, 'awiw-backups')), false);
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial);
  assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  assert.equal(await readFile(join(job.backup, 'failed-environment', 'marker'), 'utf8'), 'changed by attempted update');
  assert.equal(await readFile(join(f.root, 'models', 'preserve.txt'), 'utf8'), 'original asset');
});

test('batch node failure restores every updated source and the original Python environment', async t => {
  const f = await fixture(t, { run: async (job, python, args, cwd) => { await writeFile(join(f.venv, 'marker'), 'changed'); if (cwd.endsWith('node-b')) throw new Error('fixture dependency failure'); } });
  for (const name of ['node-a', 'node-b']) { await git(f.temp, ['clone', f.seed, join(f.root, 'custom_nodes', name)]); await writeFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'user bytes'); }
  await f.updateSeed(); const plan = f.plan('nodes-update'); await f.operations.review(f.env, { names: ['node-a', 'node-b'] }, plan);
  const job = { output: '' }; await assert.rejects(f.operations.execute(f.env, plan, job), /fixture dependency failure/);
  assert.equal(job.recovery, 'restored'); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  for (const name of ['node-a', 'node-b']) { assert.equal(await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD']), f.initial); assert.equal(await readFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'utf8'), 'user bytes'); }
});

test('a recovery status write failure cannot skip restoring changed Core source and Python', async t => {
  const operationError = new Error('fixture dependency failure');
  let recoveryWriteFailed = false;
  const job = { output: '' };
  const f = await fixture(t, {
    run: async () => { await writeFile(join(f.venv, 'marker'), 'changed'); throw operationError; },
    persist: async () => { if (job.stage === 'restoring') { recoveryWriteFailed = true; throw new Error('fixture storage full'); } },
  });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  await assert.rejects(f.operations.execute(f.env, plan, job), error => {
    assert.equal(error, operationError);
    assert.match(error.message, /fixture dependency failure/);
    assert.match(error.message, /Recovery status could not be saved: fixture storage full/);
    assert.doesNotMatch(error.message, /Recovery needs attention/);
    return true;
  });
  assert.equal(recoveryWriteFailed, true); assert.equal(job.recovery, 'restored');
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial);
  assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  assert.equal(await readFile(join(f.root, 'models', 'preserve.txt'), 'utf8'), 'original asset');
  assert.equal(await readFile(join(dirname(job.environmentBackup), 'failed-environment', 'marker'), 'utf8'), 'changed');
});

test('a recovery status write failure still restores every previously changed batch source', async t => {
  const job = { output: '' };
  const f = await fixture(t, {
    run: async (_job, _python, _args, cwd) => {
      await writeFile(join(f.venv, 'marker'), 'changed');
      if (cwd.endsWith('node-b')) throw new Error('fixture batch failure');
    },
    persist: async () => { if (job.stage === 'restoring') throw new Error('fixture storage full'); },
  });
  for (const name of ['node-a', 'node-b']) {
    await git(f.temp, ['clone', f.seed, join(f.root, 'custom_nodes', name)]);
    await writeFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'user bytes');
  }
  await f.updateSeed(); const plan = f.plan('nodes-update');
  await f.operations.review(f.env, { names: ['node-a', 'node-b'] }, plan);
  await assert.rejects(f.operations.execute(f.env, plan, job), /fixture batch failure.*Recovery status could not be saved/);
  assert.equal(job.recovery, 'restored');
  assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  for (const name of ['node-a', 'node-b']) {
    assert.equal(await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD']), f.initial);
    assert.equal(await readFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'utf8'), 'user bytes');
  }
});

test('storage failure and a genuine source recovery conflict are both reported while Python is restored', async t => {
  const job = { output: '' };
  const f = await fixture(t, {
    run: async () => {
      await writeFile(join(f.venv, 'marker'), 'changed');
      await writeFile(join(f.root, 'main.py'), '# new user edit');
      throw new Error('fixture dependency failure');
    },
    persist: async () => { if (job.stage === 'restoring') throw new Error('fixture storage full'); },
  });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  await assert.rejects(f.operations.execute(f.env, plan, job), error => {
    assert.match(error.message, /fixture dependency failure/);
    assert.match(error.message, /Recovery needs attention:.*Source changed outside this operation/);
    assert.match(error.message, /Recovery status could not be saved: fixture storage full/);
    return true;
  });
  assert.equal(job.recovery, 'blocked');
  assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  assert.equal(await readFile(join(f.root, 'main.py'), 'utf8'), '# new user edit');
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), plan.targets[0].commit);
});

test('dirty or changed-after-review source cannot be overwritten and malformed batches are rejected', async t => {
  const f = await fixture(t); await f.updateSeed(false); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  await writeFile(join(f.root, 'main.py'), '# user edit'); await assert.rejects(f.operations.execute(f.env, plan, { output: '' }), /changed after review/);
  assert.equal(await readFile(join(f.root, 'main.py'), 'utf8'), '# user edit'); await assert.rejects(f.operations.review(f.env, {}, f.plan('core-update')), /Local changes/);
  await assert.rejects(f.operations.review(f.env, { names: 'node-a' }, f.plan('nodes-update')), /as a list/);
});

test('Registry exact version installs archive and receipt, and changed archive never publishes a package', async t => {
  let archive = zip({ '__init__.py': '# registry node' });
  const metadata = { node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusActive', deprecated: false, downloadUrl: 'https://cdn.comfy.org/fixture/node.zip', dependencies: [] };
  const f = await fixture(t, { fetchImpl: async url => url.endsWith('.zip') ? new Response(archive) : Response.json(metadata) });
  let plan = f.plan('node-registry-install'); await f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, plan);
  assert.equal(await has(plan.destination), false); await f.operations.execute(f.env, plan, { output: '' });
  const receipt = JSON.parse(await readFile(join(plan.destination, '.awiw-registry.json'), 'utf8')); assert.equal(receipt.version, '1.2.3'); assert.equal(receipt.sha256, plan.archiveSha256);
  plan = f.plan('node-registry-install'); await f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3', name: 'other-node' }, plan); archive = zip({ '__init__.py': '# replaced remote data' });
  await assert.rejects(f.operations.execute(f.env, plan, { output: '' }), /changed after review/); assert.equal(await has(plan.destination), false);
});

test('inactive Registry packages and nonofficial archive hosts cannot be installed', async t => {
  let metadata = { node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusPending', downloadUrl: 'https://cdn.comfy.org/fixture.zip' };
  const f = await fixture(t, { fetchImpl: async () => Response.json(metadata) });
  await assert.rejects(f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, f.plan('node-registry-install')), /inactive/);
  metadata.status = 'NodeVersionStatusActive'; metadata.downloadUrl = 'http://127.0.0.1/private';
  await assert.rejects(f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, f.plan('node-registry-install')), /official HTTPS/);
});

test('Registry dependency failure restores Python and does not publish the package; escaping requirements are rejected during review', async t => {
  let archive = zip({ '__init__.py': '# node', 'requirements.txt': '# requirements' });
  const metadata = { node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusActive', downloadUrl: 'https://cdn.comfy.org/fixture/node.zip', dependencies: ['fixture-package==1.0.0'] };
  const f = await fixture(t, { fetchImpl: async url => url.endsWith('.zip') ? new Response(archive) : Response.json(metadata), run: async () => { await writeFile(join(f.venv, 'marker'), 'changed by attempted installation'); throw new Error('fixture install failed'); } });
  const plan = f.plan('node-registry-install'); await f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, plan);
  assert.equal(plan.dependencyFiles[0].text, '# requirements'); const job = { output: '' };
  await assert.rejects(f.operations.execute(f.env, plan, job), /fixture install failed/); assert.equal(job.recovery, 'restored'); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original'); assert.equal(await has(plan.destination), false);
  archive = zip({ '__init__.py': '# node', 'requirements.txt': '-r ../../outside.txt' });
  await assert.rejects(f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, f.plan('node-registry-install')), /inside the reviewed package/);
});

test('management inventories .disabled children, enables exact records and never mistakes local nodes for the parent Core Git repository', async t => {
  const f = await fixture(t); const packageRoot = join(f.root, 'custom_nodes', '.disabled', 'test-node'); await mkdir(packageRoot, { recursive: true }); await writeFile(join(packageRoot, '__init__.py'), '# disabled original');
  const dir = join(f.temp, 'management'); await mkdir(dir); const service = await createComfyManagement({ dir, getEnv: () => f.env, saveEnvironments: async () => {}, log: () => {} }); f.cleanup.push(() => service.close());
  const call = (action, body) => service.handle({ path: '/api/comfy/environments/test/' + action, method: body ? 'POST' : 'GET', body });
  const inventory = (await call('management')).data; assert.equal(inventory.nodes[0].id, '.disabled/test-node'); assert.equal(inventory.nodes[0].disabled, true); assert.equal(inventory.nodes[0].git, false); assert.equal(inventory.nodes[0].capabilities.canUpdate, false);
  const plan = (await call('review', { kind: 'node-enable', name: '.disabled/test-node' })).data; const started = (await call('apply', { planId: plan.id })).data;
  for (let i = 0; i < 200 && service.jobs().find(job => job.id === started.id).status !== 'complete'; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(service.jobs().find(job => job.id === started.id).status, 'complete'); assert.equal(await readFile(join(f.root, 'custom_nodes', 'test-node', '__init__.py'), 'utf8'), '# disabled original');
  assert.equal((await call('management')).data.nodes[0].disabled, false);
});

test('package filtering searches repository names and separates enabled, disabled and needs-review records', () => {
  const nodes = [{ name: 'Alpha', id: 'alpha', remote: 'https://github.com/example/first', disabled: false }, { name: 'Beta', id: '.disabled/beta', disabled: true, dirty: true }];
  assert.deepEqual(filterComfyPackages(nodes, 'first'), [nodes[0]]); assert.deepEqual(filterComfyPackages(nodes, '', 'disabled'), [nodes[1]]); assert.deepEqual(filterComfyPackages(nodes, '', 'reviewStatus'), [nodes[1]]);
});

test('update checks distinguish behind, current, ahead and diverged Git histories without changing working trees', async t => {
  const f = await fixture(t), names = ['behind', 'current', 'ahead', 'diverged'];
  for (const name of names) {
    const path = join(f.root, 'custom_nodes', name);
    await git(f.temp, ['clone', f.seed, path]);
    await git(path, ['config', 'user.email', 'fixture@example.invalid']); await git(path, ['config', 'user.name', 'Fixture']);
  }
  await f.updateSeed(false);
  for (const name of ['current', 'ahead']) {
    const path = join(f.root, 'custom_nodes', name); await git(path, ['fetch', 'origin', 'main']); await git(path, ['merge', '--ff-only', 'FETCH_HEAD']);
  }
  for (const name of ['ahead', 'diverged']) {
    const path = join(f.root, 'custom_nodes', name); await writeFile(join(path, 'local-only.txt'), 'Keep this local commit');
    await git(path, ['add', 'local-only.txt']); await git(path, ['commit', '-m', 'local work']);
  }
  const before = new Map(await Promise.all(names.map(async name => [name, await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD'])])));
  const result = await f.operations.check(f.env);
  for (const [name, availability, canReview] of [['behind', 'available', true], ['current', 'current', false], ['ahead', 'ahead', false], ['diverged', 'diverged', false]]) {
    const row = result.rows.find(item => item.id === name);
    assert.equal(row.availability, availability); assert.equal(row.state, availability); assert.equal(row.canReview, canReview);
    assert.equal(await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD']), before.get(name));
    assert.equal(await git(join(f.root, 'custom_nodes', name), ['status', '--porcelain']), '');
  }
  assert.equal(result.rows.find(item => item.id === 'ahead').reasonCode, 'local_ahead');
  assert.equal(result.rows.find(item => item.id === 'diverged').reasonCode, 'diverged');
});

test('node checks and review show the versions at their exact installed and fetched revisions, ignoring stale Registry receipts', async t => {
  const f = await fixture(t), node = join(f.root, 'custom_nodes', 'versioned-node');
  await writeFile(join(f.seed, 'pyproject.toml'), '[project]\nname = "fixture-node"\nversion = "1.2.0"');
  await git(f.seed, ['add', '.']); await git(f.seed, ['commit', '-m', 'package version']);
  await git(f.temp, ['clone', f.seed, node]);
  const installed = await git(node, ['rev-parse', 'HEAD']);
  await writeFile(join(node, '.awiw-registry.json'), JSON.stringify({ version: '0.1.0', nodeId: 'stale-receipt' }));
  await writeFile(join(f.seed, 'pyproject.toml'), '[project]\nname = "fixture-node"\nversion = "1.3.0"');
  await f.updateSeed(false); const target = await git(f.seed, ['rev-parse', 'HEAD']);
  let inventory = await f.operations.inventory(f.env);
  assert.equal(inventory.nodes[0].version, '1.2.0'); assert.equal(inventory.nodes[0].versionSource, 'pyproject.toml');
  const row = (await f.operations.check(f.env)).rows.find(item => item.id === 'versioned-node');
  assert.equal(row.installedVersion, '1.2.0'); assert.equal(row.latestVersion, '1.3.0');
  assert.equal(row.installedRevision, installed); assert.equal(row.latestRevision, target);
  assert.equal(row.installed, '1.2.0'); assert.equal(row.latest, '1.3.0'); assert.equal(row.canReview, true);
  assert.equal(await git(node, ['rev-parse', 'HEAD']), installed);
  const plan = f.plan('nodes-update'); await f.operations.review(f.env, { names: ['versioned-node'] }, plan);
  assert.equal(plan.targets[0].installedVersion, '1.2.0'); assert.equal(plan.targets[0].latestVersion, '1.3.0');
  assert.equal(plan.targets[0].installedRevision, installed); assert.equal(plan.targets[0].latestRevision, target);
  await git(node, ['merge', '--ff-only', target]);
  inventory = await f.operations.inventory(f.env);
  const refreshed = inventory.check.rows.find(item => item.id === 'versioned-node');
  assert.equal(refreshed.installedVersion, '1.3.0'); assert.equal(refreshed.installedRevision, target);
  assert.equal(refreshed.availability, 'unknown'); assert.equal(refreshed.latest, null); assert.equal(refreshed.latestVersion, null); assert.equal(refreshed.latestRevision, null);
});

test('a newer node revision can retain the same package version while an unversioned checkout stays explicitly unknown', async t => {
  const f = await fixture(t), unversioned = join(f.root, 'custom_nodes', 'unversioned'), versioned = join(f.root, 'custom_nodes', 'versioned');
  await git(f.temp, ['clone', f.seed, unversioned]);
  await writeFile(join(f.seed, '__init__.py'), '__version__ = "1.5.2"'); await git(f.seed, ['add', '.']); await git(f.seed, ['commit', '-m', 'node version']);
  await git(f.temp, ['clone', f.seed, versioned]);
  await writeFile(join(f.seed, 'new.py'), '# new code, same declared release'); await f.updateSeed(false);
  const rows = (await f.operations.check(f.env)).rows, known = rows.find(row => row.id === 'versioned'), unknown = rows.find(row => row.id === 'unversioned');
  assert.equal(known.installedVersion, '1.5.2'); assert.equal(known.latestVersion, '1.5.2'); assert.notEqual(known.installedRevision, known.latestRevision); assert.equal(known.canReview, true);
  assert.equal(unknown.installedVersion, null); assert.equal(unknown.installed, unknown.installedRevision.slice(0, 12)); assert.equal(unknown.latestVersion, '1.5.2');
});

test('a node without package metadata does not borrow the Core release or a tag on a different commit', async t => {
  const f = await fixture(t), node = join(f.root, 'custom_nodes', 'unversioned');
  await git(f.seed, ['tag', 'v0.4.0']); await git(f.temp, ['clone', f.seed, node]);
  await writeFile(join(f.seed, 'change.py'), '# after old tag'); await f.updateSeed(false);
  const row = (await f.operations.check(f.env)).rows.find(item => item.id === 'unversioned');
  assert.equal(row.installedVersion, '0.4.0'); assert.equal(row.latestVersion, null);
  assert.equal(row.latest, row.latestRevision.slice(0, 12)); assert.equal(row.state, 'available');
});

test('Core availability survives local exclusions and refresh updates file blockers without remote requests or stale revision guesses', async t => {
  let remoteCalls = 0;
  const f = await fixture(t, { fetchImpl: async () => { remoteCalls++; return Response.json({ tag_name: 'v1.1.0', draft: false, prerelease: false }); } });
  await git(f.root, ['remote', 'set-url', 'origin', 'https://github.com/Comfy-Org/ComfyUI.git']);
  await writeFile(join(f.root, 'my-launcher.bat'), 'keep my launcher'); await writeFile(join(f.root, 'main.py'), '# my tracked edit');
  const checked = await f.operations.check(f.env), row = checked.rows.find(item => item.id === 'core');
  assert.equal(row.state, 'excluded'); assert.equal(row.availability, 'available'); assert.equal(row.canReview, false); assert.equal(row.reasonCode, 'local_changes');
  assert.deepEqual(row.untrackedChanges, ['?? my-launcher.bat']); assert.ok(row.trackedChanges.some(value => value.endsWith('main.py')));
  await rm(join(f.root, 'my-launcher.bat')); await git(f.root, ['restore', 'main.py']);
  let inventory = await f.operations.inventory(f.env), refreshed = inventory.check.rows.find(item => item.id === 'core');
  assert.equal(refreshed.state, 'available'); assert.equal(refreshed.canReview, true); assert.deepEqual(refreshed.untrackedChanges, []); assert.deepEqual(refreshed.trackedChanges, []);
  assert.equal(inventory.check.checkedAt, checked.checkedAt); assert.equal(remoteCalls, 1);
  await git(f.root, ['config', 'user.email', 'fixture@example.invalid']); await git(f.root, ['config', 'user.name', 'Fixture']);
  await writeFile(join(f.root, 'local.txt'), 'local revision'); await git(f.root, ['add', 'local.txt']); await git(f.root, ['commit', '-m', 'local revision']);
  inventory = await f.operations.inventory(f.env); refreshed = inventory.check.rows.find(item => item.id === 'core');
  assert.equal(refreshed.availability, 'unknown'); assert.equal(refreshed.canReview, false); assert.equal(remoteCalls, 1);
});

test('NUL status preserves Unicode and leading-space paths, distinguishes renames, and fails closed without complete dirty evidence', () => {
  const status = parseGitStatus('??  한글 이름.txt\0?? folder/\0 M tracked.py\0R  new name.py\0old name.py\0');
  assert.deepEqual(status.untrackedPaths, [' 한글 이름.txt', 'folder/']); assert.deepEqual(status.trackedPaths, ['tracked.py', 'new name.py']);
  assert.equal(status.trackedDirty, true); assert.equal(hasTrackedChanges({ dirty: true }), true);
  assert.equal(hasTrackedChanges({ dirty: true, changes: ['?? only-user.txt'], changesTruncated: true }), true);
  assert.equal(hasTrackedChanges(parseGitStatus('?? only-user.txt\0')), false);
});

test('unrelated user files permit Core check and review, survive update, and can share a directory with new source files', async t => {
  const f = await fixture(t);
  await mkdir(join(f.seed, 'shared')); await writeFile(join(f.seed, 'shared', 'new.py'), '# new source'); await f.updateSeed(false);
  await mkdir(join(f.root, 'shared')); await writeFile(join(f.root, 'shared', 'personal.txt'), 'keep shared user bytes'); await writeFile(join(f.root, 'my-launcher.bat'), 'keep launcher');
  await git(f.root, ['remote', 'set-url', 'origin', 'https://github.com/Comfy-Org/ComfyUI.git']);
  const row = (await f.operations.check(f.env)).rows.find(item => item.id === 'core');
  assert.equal(row.availability, 'available'); assert.equal(row.canReview, true); assert.equal(row.reasonCode, 'update_available'); assert.equal(row.trackedChanges.length, 0); assert.equal(row.untrackedChanges.length, 2);
  await git(f.root, ['remote', 'set-url', 'origin', f.seed]);
  const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  assert.ok(plan.commands.some(args => args.includes('--no-overwrite-ignore')));
  await f.operations.execute(f.env, plan, { output: '' });
  assert.equal(await readFile(join(f.root, 'my-launcher.bat'), 'utf8'), 'keep launcher'); assert.equal(await readFile(join(f.root, 'shared', 'personal.txt'), 'utf8'), 'keep shared user bytes');
  assert.equal(await readFile(join(f.root, 'shared', 'new.py'), 'utf8'), '# new source');
});

test('review rejects exact, parent, folder, ignored, Unicode, case and symlink collisions without touching user files', async t => {
  const f = await fixture(t);
  for (const file of ['collision.txt', 'parent/child.py', 'replace-folder', '한글 이름.txt', 'Case.txt', 'ignored.txt', 'linked/child.py']) { await mkdir(dirname(join(f.seed, file)), { recursive: true }); await writeFile(join(f.seed, file), '# new source'); }
  await f.updateSeed(false); await git(f.root, ['fetch', 'origin', 'main']); const target = await git(f.root, ['rev-parse', 'FETCH_HEAD']);
  await writeFile(join(f.root, '.git', 'info', 'exclude'), 'ignored.txt\n');
  const cases = [
    ['collision.txt', 'collision.txt', false], ['parent', 'parent', false], ['replace-folder/personal.txt', 'replace-folder/', true],
    ['한글 이름.txt', '한글 이름.txt', false], ['ignored.txt', 'ignored.txt', false],
    ...(process.platform === 'win32' ? [['case.txt', 'Case.txt', false]] : []),
  ];
  for (const [file, reported, directory] of cases) {
    await mkdir(dirname(join(f.root, file)), { recursive: true }); await writeFile(join(f.root, file), 'preserve this exactly');
    await assert.rejects(assertGitUpdatePathsSafe(git, f.root, f.initial, target), error => error.code === 'untracked_conflict' && error.conflicts.some(item => item.path === reported));
    await assert.rejects(f.operations.review(f.env, {}, f.plan('core-update')), error => error.code === 'untracked_conflict');
    assert.equal(await readFile(join(f.root, file), 'utf8'), 'preserve this exactly'); assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial);
    await rm(join(f.root, directory ? 'replace-folder' : file), { recursive: directory });
  }
  const outside = join(f.temp, 'linked-user-folder'); await mkdir(outside); await writeFile(join(outside, 'personal.txt'), 'external bytes');
  await symlink(outside, join(f.root, 'linked'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(assertGitUpdatePathsSafe(git, f.root, f.initial, target), error => error.code === 'untracked_conflict' && error.conflicts.some(item => item.path === 'linked'));
  assert.equal((await lstat(join(f.root, 'linked'))).isSymbolicLink(), true); assert.equal(await readFile(join(outside, 'personal.txt'), 'utf8'), 'external bytes');
});

test('new conflicting files after review are rechecked before apply and leave the checkout unchanged', async t => {
  const f = await fixture(t); await writeFile(join(f.seed, 'new-file.txt'), 'upstream'); await f.updateSeed(false);
  const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  await writeFile(join(f.root, 'new-file.txt'), 'user file added after review');
  await assert.rejects(f.operations.execute(f.env, plan, { output: '' }), error => error.code === 'untracked_conflict');
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial); assert.equal(await readFile(join(f.root, 'new-file.txt'), 'utf8'), 'user file added after review');
});

test('a previous node installer cannot introduce a conflicting file into the next batch target unnoticed', async t => {
  const f = await fixture(t, { run: async (_job, _python, args, cwd) => {
    if (cwd.endsWith('node-a') && args.includes('-r')) await writeFile(join(f.root, 'custom_nodes', 'node-b', 'new-file.txt'), 'created during prior install');
  } });
  for (const name of ['node-a', 'node-b']) {
    await git(f.temp, ['clone', f.seed, join(f.root, 'custom_nodes', name)]);
    await writeFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'keep user bytes');
  }
  await writeFile(join(f.seed, 'new-file.txt'), 'upstream'); await f.updateSeed();
  const plan = f.plan('nodes-update'); await f.operations.review(f.env, { names: ['node-a', 'node-b'] }, plan);
  const job = { output: '' }; await assert.rejects(f.operations.execute(f.env, plan, job), error => error.code === 'untracked_conflict');
  assert.equal(job.recovery, 'restored');
  for (const name of ['node-a', 'node-b']) {
    assert.equal(await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD']), f.initial);
    assert.equal(await readFile(join(f.root, 'custom_nodes', name, 'personal.txt'), 'utf8'), 'keep user bytes');
  }
  assert.equal(await readFile(join(f.root, 'custom_nodes', 'node-b', 'new-file.txt'), 'utf8'), 'created during prior install');
});

test('rollback never replaces a new local file at a source path that the update removed', async t => {
  const f = await fixture(t, { run: async () => { await writeFile(join(f.root, 'restore-me.txt'), 'new user content'); throw new Error('fixture install failure'); } });
  await writeFile(join(f.seed, 'restore-me.txt'), 'original tracked source'); await git(f.seed, ['add', 'restore-me.txt']); await git(f.seed, ['commit', '-m', 'old source']);
  await git(f.root, ['fetch', 'origin', 'main']); await git(f.root, ['merge', '--ff-only', 'FETCH_HEAD']);
  await git(f.seed, ['rm', 'restore-me.txt']); await f.updateSeed();
  const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan);
  const job = { output: '' }; await assert.rejects(f.operations.execute(f.env, plan, job), /Recovery needs attention:.*restore-me/);
  assert.equal(job.recovery, 'blocked'); assert.equal(await readFile(join(f.root, 'restore-me.txt'), 'utf8'), 'new user content');
  assert.equal(await git(f.root, ['rev-parse', 'HEAD']), plan.targets[0].commit);
  assert.equal(await git(f.root, ['rev-parse', job.sourceRecovery[0].backupRef]), plan.targets[0].head);
});

test('Windows target file/directory case collisions fail before filesystem inspection', async () => {
  const hash = 'a'.repeat(40), mockGit = async (_root, args) => args.at(-1) === 'old' ? '' : `100644 blob ${hash}\tfoo\0` + `100644 blob ${hash}\tFOO/bar\0`;
  await assert.rejects(assertGitUpdatePathsSafe(mockGit, 'unused', 'old', 'new', { platform: 'win32' }), /conflicting file and directory/);
});

const preexisting = [
  'sam3 0.1.0 has requirement ftfy==6.1.1, but you have ftfy 6.3.1.',
  'sam3 0.1.0 has requirement numpy<2,>=1.26, but you have numpy 2.3.2.',
];
test('Core baseline is captured at apply before mutations; unchanged conflicts warn without rollback', async t => {
  let scans = 0;
  const f = await fixture(t, { check: async (_job, _python, _args, _cwd, options) => {
    assert.equal(options.capture, true); assert.deepEqual(options.acceptedExitCodes, [0, 1]);
    assert.equal(await git(f.root, ['rev-parse', 'HEAD']), scans++ === 0 ? f.initial : plan.targets[0].commit);
    return dependencyResult(preexisting);
  }, run: async () => { await writeFile(join(f.venv, 'marker'), 'updated environment'); } });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan); assert.equal(scans, 0, 'review is not a stale dependency baseline');
  const job = { output: '' }; await f.operations.execute(f.env, plan, job);
  assert.equal(scans, 2); assert.equal(job.dependencyCheck.status, 'warning'); assert.equal(job.dependencyCheck.phase, 'after'); assert.deepEqual(job.dependencyCheck.unchanged, preexisting); assert.deepEqual(job.dependencyCheck.introduced, []);
  assert.equal(job.recovery, 'retained'); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'updated environment'); assert.equal(await readFile(join(job.environmentBackup, 'marker'), 'utf8'), 'original');
});
test('new, changed installed-version, changed requirement and missing-package conflicts restore Core and Python', async t => {
  const cases = [
    [...preexisting, 'fresh 1.0 requires absent, which is not installed.'],
    [preexisting[0], preexisting[1].replace('2.3.2', '2.4.0')],
    [preexisting[0].replace('ftfy==6.1.1', 'ftfy==6.2.0'), preexisting[1]],
    [preexisting[0], 'sam3 0.1.0 requires numpy, which is not installed.'],
  ];
  for (const [index, after] of cases.entries()) await t.test(`case ${index + 1}`, async st => {
    let scan = 0;
    const f = await fixture(st, { check: async () => dependencyResult(scan++ ? after : preexisting), run: async () => { await writeFile(join(f.venv, 'marker'), 'changed'); } });
    await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan); const job = { output: '' };
    await assert.rejects(f.operations.execute(f.env, plan, job), /new or changed conflict/);
    assert.equal(job.errorCode, 'dependency_conflicts'); assert.equal(job.dependencyCheck.status, 'failed'); assert.deepEqual(job.dependencyCheck.before, preexisting); assert.equal(job.dependencyCheck.introduced.length, 1);
    assert.equal(job.recovery, 'restored'); assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
  });
});
test('resolved dependency conflicts are recorded and do not cause failure', async t => {
  let scan = 0; const f = await fixture(t, { check: async () => dependencyResult(scan++ ? [] : preexisting) });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan); const job = { output: '' }; await f.operations.execute(f.env, plan, job);
  assert.equal(job.dependencyCheck.status, 'passed'); assert.deepEqual(job.dependencyCheck.resolved, preexisting); assert.deepEqual(job.dependencyCheck.after, []); assert.equal(job.recovery, 'retained');
});
test('failed baseline and failed final inspection are unverified and never accepted as zero conflicts', async t => {
  for (const phase of ['before', 'after']) await t.test(phase, async st => {
    let scan = 0, installs = 0;
    const f = await fixture(st, { check: async () => { if (phase === 'before' || scan++ > 0) return { ...dependencyResult(), stderr: 'WARNING: Error parsing dependencies of broken-package' }; return dependencyResult(preexisting); }, run: async () => { installs++; await writeFile(join(f.venv, 'marker'), 'changed'); } });
    await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan); const job = { output: '' };
    await assert.rejects(f.operations.execute(f.env, plan, job), /could not complete/);
    assert.equal(job.dependencyCheck.status, 'unverified'); assert.equal(job.dependencyCheck.phase, phase); assert.equal(job.errorCode, 'dependency_check_unverified');
    assert.equal(job.recovery, phase === 'before' ? 'not-needed' : 'restored'); assert.equal(installs, phase === 'before' ? 0 : 1); assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original');
    if (phase === 'after') assert.deepEqual(job.dependencyCheck.before, preexisting);
  });
});
test('batch nodes compare one immediate baseline to the final environment and restore every target for a new conflict', async t => {
  let scan = 0;
  const f = await fixture(t, { check: async () => dependencyResult(scan++ ? [...preexisting, 'node-b 1.0 requires absent, which is not installed.'] : preexisting) });
  for (const name of ['node-a', 'node-b']) await git(f.temp, ['clone', f.seed, join(f.root, 'custom_nodes', name)]);
  await f.updateSeed(); const plan = f.plan('nodes-update'); await f.operations.review(f.env, { names: ['node-a', 'node-b'] }, plan); const job = { output: '' };
  await assert.rejects(f.operations.execute(f.env, plan, job), /new or changed conflict/); assert.equal(scan, 2); assert.equal(job.recovery, 'restored');
  for (const name of ['node-a', 'node-b']) assert.equal(await git(join(f.root, 'custom_nodes', name), ['rev-parse', 'HEAD']), f.initial);
});
test('Registry installs retain preexisting conflicts and reject newly introduced ones before publication', async t => {
  for (const newConflict of [false, true]) await t.test(String(newConflict), async st => {
    let scan = 0; const archive = zip({ '__init__.py': '# registry fixture', 'requirements.txt': '# requirements' });
    const metadata = { node_id: 'fixture-node', version: '1.2.3', status: 'NodeVersionStatusActive', downloadUrl: 'https://cdn.comfy.org/fixture/node.zip', dependencies: [] };
    const f = await fixture(st, { fetchImpl: async url => url.endsWith('.zip') ? new Response(archive) : Response.json(metadata), check: async () => dependencyResult(scan++ && newConflict ? [...preexisting, 'fixture-node 1.2.3 requires absent, which is not installed.'] : preexisting), run: async () => { await writeFile(join(f.venv, 'marker'), 'installed'); } });
    const plan = f.plan('node-registry-install'); await f.operations.review(f.env, { nodeId: 'fixture-node', version: '1.2.3' }, plan); const job = { output: '' };
    if (newConflict) { await assert.rejects(f.operations.execute(f.env, plan, job), /new or changed conflict/); assert.equal(job.recovery, 'restored'); assert.equal(await has(plan.destination), false); assert.equal(await readFile(join(f.venv, 'marker'), 'utf8'), 'original'); }
    else { await f.operations.execute(f.env, plan, job); assert.equal(job.dependencyCheck.status, 'warning'); assert.equal(job.recovery, 'retained'); assert.equal(await has(plan.destination), true); }
    assert.equal(scan, 2);
  });
});
test('unchanged dependency warnings do not bypass preserved torch runtime verification', async t => {
  let inspect = 0;
  const f = await fixture(t, { check: async () => dependencyResult(preexisting), inspectPackages: async () => [{ name: 'torch', version: inspect++ ? '2.10.0' : '2.9.0+cu130' }] });
  await f.updateSeed(); const plan = f.plan('core-update'); await f.operations.review(f.env, {}, plan); const job = { output: '' };
  await assert.rejects(f.operations.execute(f.env, plan, job), /torch changed unexpectedly/); assert.equal(job.recovery, 'restored'); assert.equal(await git(f.root, ['rev-parse', 'HEAD']), f.initial);
});
