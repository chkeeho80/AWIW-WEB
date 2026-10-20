import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:net';
import { mkdtemp, mkdir, readFile, readdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createComfyManagedProvision, downloadManagedArchive, MANAGED_AWIW_NODES, MANAGED_ACE_EDIT_NODES, MANAGED_COMFY_PROFILE } from '../backend/comfy-managed-provision.mjs';
import { ACE_EDIT_PROFILE } from '../tools/install-ace-edit-nodes.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const rejected = code => error => error.statusCode === code;
async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-managed-provision-test-')));
  t.after(async () => { const temp = await realpath(tmpdir()); assert.ok(resolve(base).startsWith(resolve(temp) + sep)); await rm(base, { recursive: true, force: true }); });
  const controller = new AbortController(), messages = [], calls = [];
  const control = { signal: controller.signal, append: value => messages.push(value), setPid: () => {}, guard: async () => {
    if (controller.signal.aborted) throw Object.assign(new Error('Canceled fixture'), { statusCode: 409 });
  } };
  const put = async (path, value) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, value); };
  const destination = join(base, 'downloads', 'archive.zip');
  const content = Buffer.from('verified runtime bytes');
  const asset = { url: 'https://official.invalid/pinned.zip', sha256: digest(content), bytes: content.length };
  const job = { id: 'fixture-install-job', ownerToken: 'fixture-install-owner', target: base,
    root: join(base, 'ComfyUI'), git: join(base, 'tools', 'git', 'cmd', 'git.exe'), profile: 'cpu', port: 48188 };
  job.python = join(job.root, 'venv', 'Scripts', 'python.exe');
  await mkdir(job.root);
  return { base, controller, control, messages, calls, put, destination, content, asset, job };
}

test('only a complete SHA256 verified runtime archive is published for extraction', async t => {
  const f = await fixture(t);
  const result = await downloadManagedArchive(f.asset, f.destination, f.control, async (url, options) => {
    assert.equal(url, f.asset.url); assert.deepEqual(options.headers, {}); assert.equal(options.signal.aborted, false);
    return new Response(f.content);
  });
  assert.equal(result, f.destination); assert.deepEqual(await readFile(result), f.content);
  assert.deepEqual(await readdir(dirname(result)), ['archive.zip']);
});

test('verified cache is reused without network, while wrong cache is quarantined', async t => {
  const f = await fixture(t); await f.put(f.destination, f.content);
  await downloadManagedArchive(f.asset, f.destination, f.control, () => assert.fail('Verified cache must not fetch.'));
  await writeFile(f.destination, 'incorrect bytes');
  await downloadManagedArchive(f.asset, f.destination, f.control, async () => new Response(f.content));
  assert.deepEqual(await readFile(f.destination), f.content);
  const quarantine = (await readdir(dirname(f.destination))).find(name => name.startsWith('archive.zip.invalid-'));
  assert.ok(quarantine); assert.equal(await readFile(join(dirname(f.destination), quarantine), 'utf8'), 'incorrect bytes');
});

test('checksum mismatch prevents tool extraction and quarantines the bad partial archive', async t => {
  const f = await fixture(t), content = Buffer.from('bad bytes');
  const service = createComfyManagedProvision({ fetchImpl: async () => new Response(content), run: async () => { f.calls.push('execute'); } });
  await assert.rejects(service.tools(f.job, f.control), rejected(502));
  assert.deepEqual(f.calls, []);
  const files = await readdir(join(f.base, 'downloads'));
  assert.ok(files.some(name => name.startsWith('mingit.zip.part.invalid-')));
  assert.ok(!files.includes('mingit.zip'));
});

test('an interrupted archive resumes from its actual byte offset and verifies the whole archive', async t => {
  const f = await fixture(t), offset = 5; await f.put(f.destination + '.part', f.content.subarray(0, offset));
  await downloadManagedArchive(f.asset, f.destination, f.control, async (url, options) => {
    assert.equal(options.headers.Range, `bytes=${offset}-`);
    return new Response(f.content.subarray(offset), { status: 206, headers: { 'content-range': `bytes ${offset}-${f.content.length - 1}/${f.content.length}` } });
  });
  assert.deepEqual(await readFile(f.destination), f.content);
});

test('an already complete verified partial file publishes without an invalid end-of-file Range request', async t => {
  const f = await fixture(t); await f.put(f.destination + '.part', f.content);
  await downloadManagedArchive(f.asset, f.destination, f.control, () => assert.fail('A verified complete partial file does not need the network.'));
  assert.deepEqual(await readFile(f.destination), f.content);
  assert.deepEqual(await readdir(dirname(f.destination)), ['archive.zip']);
});

test('size mismatch and oversized responses cannot publish executable archives', async t => {
  const f = await fixture(t);
  await assert.rejects(downloadManagedArchive({ ...f.asset, bytes: f.content.length + 1 }, f.destination, f.control,
    async () => new Response(f.content)), rejected(502));
  await assert.rejects(readFile(f.destination), { code: 'ENOENT' });
  await assert.rejects(downloadManagedArchive({ ...f.asset, bytes: 1 }, f.destination, f.control,
    async () => new Response(f.content)), rejected(413));
  await assert.rejects(readFile(f.destination), { code: 'ENOENT' });
});

test('a server ignoring Range restarts the partial transfer instead of appending duplicate bytes', async t => {
  const f = await fixture(t); await f.put(f.destination + '.part', f.content.subarray(0, 7));
  await downloadManagedArchive(f.asset, f.destination, f.control, async () => new Response(f.content, { status: 200 }));
  assert.deepEqual(await readFile(f.destination), f.content);
});

test('a wrong Content-Range does not corrupt or publish the saved partial transfer', async t => {
  const f = await fixture(t), partial = f.content.subarray(0, 3); await f.put(f.destination + '.part', partial);
  await assert.rejects(downloadManagedArchive(f.asset, f.destination, f.control, async () =>
    new Response(f.content, { status: 206, headers: { 'content-range': `bytes 0-${f.content.length - 1}/${f.content.length}` } })), rejected(502));
  assert.deepEqual(await readFile(f.destination + '.part'), partial);
  await assert.rejects(readFile(f.destination), { code: 'ENOENT' });
});

test('a stream failure retains received bytes for a later successful range retry', async t => {
  const f = await fixture(t), partial = f.content.subarray(0, 6);
  const stream = { status: 200, ok: true, headers: new Headers(), body: (async function* () { yield partial; throw new Error('connection reset'); })() };
  await assert.rejects(downloadManagedArchive(f.asset, f.destination, f.control, async () => stream), /connection reset/);
  assert.deepEqual(await readFile(f.destination + '.part'), partial);
  await downloadManagedArchive(f.asset, f.destination, f.control, async (url, options) => {
    assert.equal(options.headers.Range, `bytes=${partial.length}-`);
    return new Response(f.content.subarray(partial.length), { status: 206, headers: { 'content-range': `bytes ${partial.length}-${f.content.length - 1}/${f.content.length}` } });
  });
  assert.deepEqual(await readFile(f.destination), f.content);
});

test('canceled transfers never make network requests or publish an executable archive', async t => {
  const f = await fixture(t); f.controller.abort();
  await assert.rejects(downloadManagedArchive(f.asset, f.destination, f.control, () => assert.fail('Cancellation must be checked before fetching.')), rejected(409));
  await assert.rejects(readFile(f.destination), { code: 'ENOENT' });
});

test('cancellation during transfer retains the received prefix and never publishes it as a completed archive', async t => {
  const f = await fixture(t), prefix = f.content.subarray(0, 5);
  const response = { ok: true, status: 200, headers: new Headers(), body: (async function* () {
    yield prefix; f.controller.abort(); yield f.content.subarray(prefix.length);
  })() };
  await assert.rejects(downloadManagedArchive(f.asset, f.destination, f.control, async () => response), rejected(409));
  assert.deepEqual(await readFile(f.destination + '.part'), prefix);
  await assert.rejects(readFile(f.destination), { code: 'ENOENT' });
});

for (const suffix of ['', '.part']) test(`linked ${suffix ? 'partial' : 'cached'} archive destinations cannot redirect writes`, async t => {
  const f = await fixture(t), outside = join(f.base, 'outside'); await mkdir(outside); await f.put(join(outside, 'keep.txt'), 'Preserved.');
  await mkdir(dirname(f.destination)); await symlink(outside, f.destination + suffix, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(downloadManagedArchive(f.asset, f.destination, f.control, () => assert.fail('Linked paths must be rejected before network access.')), rejected(409));
  assert.equal(await readFile(join(outside, 'keep.txt'), 'utf8'), 'Preserved.'); assert.deepEqual(await readdir(outside), ['keep.txt']);
});

test('dependency installation uses the selected isolated Python and checks resolver conflicts before runtime admission', async t => {
  const f = await fixture(t);
  const service = createComfyManagedProvision({ run: async (job, control, file, args, cwd) => { f.calls.push({ file, args, cwd }); return ''; } });
  for (const profile of ['cpu', 'nvidia-cu128', 'nvidia-cu130']) {
    f.calls.length = 0; f.job.profile = profile;
    await service.dependencies(f.job, f.control);
    assert.ok(f.calls.every(item => item.file === f.job.python && item.cwd === f.job.root));
    const pip = f.calls.filter(item => item.args.includes('pip'));
    assert.ok(pip.every(item => item.args.includes('-I') && item.args.includes('--isolated')));
    const install = pip.find(item => item.args.includes('--index-url'));
    assert.equal(install.args[install.args.indexOf('--index-url') + 1], `https://download.pytorch.org/whl/${profile === 'cpu' ? 'cpu' : profile.slice(-5)}`);
    assert.ok(install.args.includes('torch==2.11.0') && install.args.includes('torchvision==0.26.0') && install.args.includes('torchaudio==2.11.0'));
    assert.ok(f.calls.at(-2).args.includes('check'));
    assert.ok(f.calls.at(-1).args.at(-1).includes(profile === 'cpu' ? 'torch.version.cuda is None' : 'torch.cuda.is_available()'));
    const constraints = await readFile(join(f.base, 'torch-constraints.txt'), 'utf8');
    assert.match(constraints, /torch==2\.11\.0\n/); assert.match(constraints, /torchvision==0\.26\.0\n/);
  }
});

test('dependency resolver failure prevents the runtime smoke check', async t => {
  const f = await fixture(t);
  const service = createComfyManagedProvision({ run: async (job, control, file, args) => {
    f.calls.push(args); if (args.includes('check')) throw new Error('dependency conflict'); return '';
  } });
  await assert.rejects(service.dependencies(f.job, f.control), /dependency conflict/);
  assert.ok(!f.calls.some(args => args[1] === '-c'));
});

test('source verification rejects changed remotes, changed HEAD and uncommitted edits before Python execution', async t => {
  const f = await fixture(t);
  for (const name of ['main.py', 'folder_paths.py', 'requirements.txt']) await f.put(join(f.job.root, name), '# fixture');
  for (const kind of ['remote', 'head', 'dirty', 'moved-tag']) {
    const service = createComfyManagedProvision({ run: async (job, control, file, args) => {
      assert.equal(file, f.job.git); assert.ok(args.includes('protocol.file.allow=never'));
      if (args.includes('remote')) return kind === 'remote' ? 'https://untrusted.invalid/ComfyUI.git' : MANAGED_COMFY_PROFILE.repository;
      if (args.includes('rev-parse')) return kind === 'moved-tag' || args.at(-1) === 'HEAD' && kind === 'head' ? 'different' : '6b747c0428c343e1417219641db93a4fb7cb69ae';
      if (args.includes('diff') && kind === 'dirty') throw new Error('changed worktree');
      return '';
    } });
    await assert.rejects(service.source(f.job, f.control), kind === 'dirty' ? /changed worktree/ : rejected(409));
  }
});

test('a clean source at the pinned official commit records its exact revision', async t => {
  const f = await fixture(t);
  for (const name of ['main.py', 'folder_paths.py', 'requirements.txt']) await f.put(join(f.job.root, name), '# fixture');
  const service = createComfyManagedProvision({ run: async (job, control, file, args) => {
    if (args.includes('remote')) return MANAGED_COMFY_PROFILE.repository;
    if (args.includes('rev-parse')) return '6b747c0428c343e1417219641db93a4fb7cb69ae';
    return '';
  } });
  await service.source(f.job, f.control);
  assert.equal(f.job.comfyCommit, '6b747c0428c343e1417219641db93a4fb7cb69ae');
});

test('bundled node installation runs ownership callbacks and constrains its dependencies to the same Torch triplet', async t => {
  const f = await fixture(t), targetPath = join(f.job.root, 'custom_nodes', 'Anythingwhatiwant'), acePath = join(f.job.root, 'custom_nodes', 'AWIWACEStep15Edit');
  await f.put(join(targetPath, 'requirements.txt'), 'fixture-dependency\n');
  let guardCalls = 0;
  const control = { ...f.control, guard: async () => { guardCalls++; await f.control.guard(); } };
  const service = createComfyManagedProvision({ pack: { install: async (root, options) => {
    assert.equal(root, f.job.root); await options.beforeCommit(); options.beforePublish(); return { targetPath, bundleVersion: 'verified-fixture' };
  } }, installAceEdit: async ({ comfyRoot, beforeCommit }) => { assert.equal(comfyRoot, f.job.root); await beforeCommit(); return { profile: ACE_EDIT_PROFILE, destination: acePath }; },
  run: async (job, passedControl, file, args) => { f.calls.push({ file, args }); return ''; } });
  const result = await service.nodes(f.job, control);
  assert.deepEqual(result, { version: 'verified-fixture', path: targetPath, aceEdit: { profile: ACE_EDIT_PROFILE, path: acePath } }); assert.ok(guardCalls >= 3);
  assert.equal(f.calls[0].file, f.job.python);
  assert.ok(f.calls[0].args.includes(join(targetPath, 'requirements.txt')));
  assert.ok(f.calls[0].args.includes(join(f.base, 'torch-constraints.txt')));
  assert.ok(f.calls[0].args.includes('--isolated'));
  assert.ok(f.calls[1].args.includes(join(acePath, 'requirements.txt'))); assert.ok(f.calls[1].args.includes(join(f.base, 'torch-constraints.txt')));
  assert.ok(f.calls[2].args.includes('check'));
});

test('managed Repaint verification refuses missing calibration/dependency readiness even when the core API is ready', async t => {
  const f = await fixture(t), schemas = Object.fromEntries([...MANAGED_AWIW_NODES, ...MANAGED_ACE_EDIT_NODES].map(name => [name, { input: {}, output: [], description: ACE_EDIT_PROFILE }]));
  f.job.installedNodes = { aceEdit: { profile: ACE_EDIT_PROFILE } };
  const service = createComfyManagedProvision({ fetchImpl: async url => Response.json(url.endsWith('/system_stats') ? { system: {}, devices: [] } : schemas), readinessTimeout: 50 });
  schemas.AWIWACEStep15EditBridge.description = 'Calibration or dependencies missing.';
  await assert.rejects(service.ready(f.job, f.control), error => error.statusCode === 422 && /Music Repaint/.test(error.message));
  schemas.AWIWACEStep15EditBridge.description = ACE_EDIT_PROFILE;
  await service.ready(f.job, f.control); assert.equal(f.job.compatibility.status, 'ready');
});

test('ready requires the Comfy API and every bundled AWIW node instead of accepting a listening port alone', async t => {
  const f = await fixture(t), all = Object.fromEntries(MANAGED_AWIW_NODES.map(name => [name, { input: {}, output: [] }]));
  let missing = true;
  const service = createComfyManagedProvision({ fetchImpl: async url => {
    f.calls.push(url);
    return Response.json(url.endsWith('/system_stats') ? { system: {}, devices: [] } : missing ? {} : all);
  }, readinessTimeout: 50 });
  await assert.rejects(service.ready(f.job, f.control), rejected(422));
  missing = false; await service.ready(f.job, f.control);
  assert.equal(f.calls.filter(url => url.endsWith('/object_info')).length, 2);
  assert.ok(f.messages.some(value => /AWIW node schemas are ready/.test(value)));
  assert.equal(f.job.compatibility.scope, 'api-and-node-schemas');
  assert.equal(f.job.compatibility.generationValidated, false);
});

test('port checks reject an occupied loopback port without interrupting its existing service', async t => {
  const server = createServer(); await new Promise(done => server.listen(0, '127.0.0.1', done));
  t.after(() => new Promise(done => server.close(done)));
  const port = server.address().port, service = createComfyManagedProvision();
  await assert.rejects(service.checkPort(port), rejected(409)); assert.equal(server.listening, true);
});

async function linkedModelFixture(t) {
  const f = await fixture(t);
  const folders = [join(f.base, 'registered weights', 'checkpoints'), join(f.base, 'registered weights', 'model_patches')];
  const weights = ['checkpoint.safetensors', 'qwen-union.safetensors'];
  for (let i = 0; i < folders.length; i++) await f.put(join(folders[i], weights[i]), `Existing weight ${i}.`);
  const yaml = selected => 'awiw_registered_models:\n' + selected.map((path, i) =>
    `  ${i ? 'model_patches' : 'checkpoints'}: ${JSON.stringify(path.replaceAll('\\', '/'))}\n`).join('');
  return { ...f, folders, weights, paths: { content: yaml(folders), folders }, yaml,
    config: join(f.job.root, 'extra_model_paths.yaml'), receipt: join(f.job.target, '.awiw-model-paths.json') };
}

test('registered model folders are referenced by owned YAML without copying or downloading weights', async t => {
  const f = await linkedModelFixture(t);
  const service = createComfyManagedProvision({ fetchImpl: () => assert.fail('Model linking must not download weights.'),
    run: () => assert.fail('Model linking must not execute a copier or scanner.') });
  await service.modelPaths(f.job, f.control, f.paths);
  assert.equal(await readFile(f.config, 'utf8'), f.paths.content);
  assert.deepEqual(await readdir(f.job.root), ['extra_model_paths.yaml']);
  for (let i = 0; i < f.folders.length; i++) {
    assert.deepEqual(await readdir(f.folders[i]), [f.weights[i]]);
    assert.equal(await readFile(join(f.folders[i], f.weights[i]), 'utf8'), `Existing weight ${i}.`);
  }
  const receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.deepEqual(receipt, { schema: 1, id: f.job.id, ownerToken: f.job.ownerToken,
    digest: digest(f.paths.content), pendingDigest: null });
  assert.equal(f.job.modelPathsDigest, receipt.digest);
  assert.ok(f.messages.some(value => /Linked 2 registered model folders.*No model files were copied or downloaded/.test(value)));
});

test('an unchanged owned model config refreshes to the current registered folders using durable ownership', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  // The installer can restart before its state-store digest update. The
  // sidecar, rather than that stale in-memory field, proves config ownership.
  const resumedJob = { ...f.job }; delete resumedJob.modelPathsDigest;
  const refreshed = { folders: [f.folders[0]], content: f.yaml([f.folders[0]]) };
  await service.modelPaths(resumedJob, f.control, refreshed);
  assert.equal(await readFile(f.config, 'utf8'), refreshed.content);
  const receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(receipt.digest, digest(refreshed.content)); assert.equal(receipt.pendingDigest, null);
  assert.equal(resumedJob.modelPathsDigest, receipt.digest);
  assert.equal(await readFile(join(f.folders[1], f.weights[1]), 'utf8'), 'Existing weight 1.');
});

test('external edits to a managed model config are preserved and rejected before its ownership receipt changes', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const receipt = await readFile(f.receipt), edited = '# User-authored model paths\ncustom:\n  checkpoints: D:/personal\n';
  await writeFile(f.config, edited);
  await assert.rejects(service.modelPaths(f.job, f.control, f.paths), error => error.statusCode === 409 && /edited/.test(error.message));
  assert.equal(await readFile(f.config, 'utf8'), edited);
  assert.deepEqual(await readFile(f.receipt), receipt);
});

test('a preexisting model config with no owned sidecar is never adopted or overwritten', async t => {
  const f = await linkedModelFixture(t), original = '# Existing Comfy user configuration\n';
  await f.put(f.config, original);
  await assert.rejects(createComfyManagedProvision().modelPaths(f.job, f.control, f.paths), rejected(409));
  assert.equal(await readFile(f.config, 'utf8'), original);
  await assert.rejects(readFile(f.receipt), { code: 'ENOENT' });
});

for (const changed of ['id', 'ownerToken']) test(`model paths ownership with a different ${changed} cannot be adopted`, async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const config = await readFile(f.config), receipt = await readFile(f.receipt);
  await assert.rejects(service.modelPaths({ ...f.job, [changed]: 'unrelated-installation' }, f.control, f.paths), rejected(409));
  assert.deepEqual(await readFile(f.config), config); assert.deepEqual(await readFile(f.receipt), receipt);
});

for (const linked of ['config', 'receipt']) test(`a linked model paths ${linked} cannot redirect publication outside the owned installation`, async t => {
  const f = await linkedModelFixture(t), outside = join(f.base, 'outside-config');
  await mkdir(outside); await f.put(join(outside, 'keep.txt'), 'Do not replace.');
  // A Windows junction is a reparse point requiring no developer-mode file
  // symlink permission. Both files and directories must be rejected here.
  await symlink(outside, f[linked], process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createComfyManagedProvision().modelPaths(f.job, f.control, f.paths), rejected(409));
  assert.deepEqual(await readdir(outside), ['keep.txt']);
  assert.equal(await readFile(join(outside, 'keep.txt'), 'utf8'), 'Do not replace.');
  await assert.rejects(readFile(f[linked === 'config' ? 'receipt' : 'config']), { code: 'ENOENT' });
});

for (const configWritten of [false, true]) test(`pending ownership resumes safely after a crash ${configWritten ? 'after' : 'before'} config publication`, async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const updated = { content: f.yaml([f.folders[0]]), folders: [f.folders[0]] };
  await writeFile(f.receipt, JSON.stringify({ schema: 1, id: f.job.id, ownerToken: f.job.ownerToken,
    digest: digest(f.paths.content), pendingDigest: digest(updated.content) }));
  if (configWritten) await writeFile(f.config, updated.content);
  const resumedJob = { ...f.job }; delete resumedJob.modelPathsDigest;
  await service.modelPaths(resumedJob, f.control, updated);
  assert.equal(await readFile(f.config, 'utf8'), updated.content);
  const receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(receipt.digest, digest(updated.content)); assert.equal(receipt.pendingDigest, null);
  assert.equal(resumedJob.modelPathsDigest, receipt.digest);
});

test('a pending receipt never authorizes an externally edited config matching neither committed nor pending digest', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const receipt = JSON.stringify({ schema: 1, id: f.job.id, ownerToken: f.job.ownerToken,
    digest: digest(f.paths.content), pendingDigest: digest(f.yaml([f.folders[0]])) });
  await writeFile(f.receipt, receipt); await writeFile(f.config, '# External edit while installation was stopped.\n');
  await assert.rejects(service.modelPaths(f.job, f.control, f.paths), rejected(409));
  assert.equal(await readFile(f.config, 'utf8'), '# External edit while installation was stopped.\n');
  assert.equal(await readFile(f.receipt, 'utf8'), receipt);
});

test('cancellation after pending ownership is durable leaves the old config intact and allows an owned retry', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const updated = { content: f.yaml([f.folders[0]]), folders: [f.folders[0]] };
  let guards = 0;
  const interruptedControl = { ...f.control, guard: async () => {
    if (++guards === 2) throw Object.assign(new Error('Interrupted before config publication'), { statusCode: 409 });
  } };
  await assert.rejects(service.modelPaths(f.job, interruptedControl, updated), rejected(409));
  assert.equal(await readFile(f.config, 'utf8'), f.paths.content);
  let receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(receipt.digest, digest(f.paths.content)); assert.equal(receipt.pendingDigest, digest(updated.content));
  await service.modelPaths(f.job, f.control, updated);
  assert.equal(await readFile(f.config, 'utf8'), updated.content);
  receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(receipt.digest, digest(updated.content)); assert.equal(receipt.pendingDigest, null);
});

test('no registered model folders does not create an empty config or download models', async t => {
  const f = await fixture(t), service = createComfyManagedProvision({ fetchImpl: () => assert.fail('No model downloads.'),
    run: () => assert.fail('No model copy commands.') });
  await service.modelPaths(f.job, f.control, { content: '', folders: [] });
  assert.deepEqual(await readdir(f.job.root), []);
  await assert.rejects(readFile(join(f.base, '.awiw-model-paths.json')), { code: 'ENOENT' });
  assert.ok(f.messages.some(value => /No registered model folders to link/.test(value)));
});

test('resuming after every registered folder was removed clears owned references with a valid empty YAML mapping', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const resumedJob = { ...f.job }; delete resumedJob.modelPathsDigest;
  await service.modelPaths(resumedJob, f.control, { content: '', folders: [] });
  const content = await readFile(f.config, 'utf8');
  // ComfyUI iterates yaml.safe_load(config). Comment-only YAML produces None
  // and would fail startup, so an owned empty refresh must be an empty map.
  assert.equal(content.split('\n').filter(line => !line.trim().startsWith('#')).join('\n').trim(), '{}');
  for (const folder of f.folders) assert.ok(!content.includes(folder) && !content.includes(folder.replaceAll('\\', '/')));
  const receipt = JSON.parse(await readFile(f.receipt, 'utf8'));
  assert.equal(receipt.id, f.job.id); assert.equal(receipt.ownerToken, f.job.ownerToken);
  assert.equal(receipt.digest, digest(content)); assert.equal(receipt.pendingDigest, null);
  assert.equal(resumedJob.modelPathsDigest, receipt.digest);
  for (let i = 0; i < f.folders.length; i++) {
    assert.deepEqual(await readdir(f.folders[i]), [f.weights[i]]);
    assert.equal(await readFile(join(f.folders[i], f.weights[i]), 'utf8'), `Existing weight ${i}.`);
  }
});

test('an empty registered-folder refresh still preserves and rejects an externally edited owned config', async t => {
  const f = await linkedModelFixture(t), service = createComfyManagedProvision();
  await service.modelPaths(f.job, f.control, f.paths);
  const receipt = await readFile(f.receipt), original = '# Personal changes\ncustom:\n  checkpoints: D:/personal\n';
  await writeFile(f.config, original);
  await assert.rejects(service.modelPaths(f.job, f.control, { content: '', folders: [] }), rejected(409));
  assert.equal(await readFile(f.config, 'utf8'), original); assert.deepEqual(await readFile(f.receipt), receipt);
});
