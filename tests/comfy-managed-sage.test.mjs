import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { createManagedSageProvision, MANAGED_SAGE_REVISION, MANAGED_SAGE_WHEELS } from '../backend/comfy-managed-sage.mjs';

const marker = value => 'an unrelated library message\nAWIW_SAGE_RESULT=' + JSON.stringify(value);
async function fixture(t, overrides = {}) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-managed-sage-test-')));
  t.after(async () => { assert.ok(resolve(base).startsWith(resolve(await realpath(tmpdir())) + sep)); await rm(base, { recursive: true, force: true }); });
  const job = { id: 'owned-install', ownerToken: 'owned-token', target: base, root: join(base, 'ComfyUI'), profile: 'nvidia-cu130' };
  job.python = join(job.root, 'venv', 'Scripts', 'python.exe');
  await mkdir(dirname(job.python), { recursive: true }); await writeFile(job.python, 'fixture executable');
  const controller = new AbortController(), calls = [], downloads = [], messages = [];
  let guards = 0;
  const control = { signal: controller.signal, append: text => messages.push(text), guard: async () => {
    guards++; if (controller.signal.aborted) throw Object.assign(new Error('Canceled'), { name: 'AbortError' });
  } };
  const runtime = { platform: 'win32', machine: 'AMD64', implementation: 'CPython', python: [3, 13, 16],
    executable: job.python, prefix: join(job.root, 'venv'), torch: '2.11.0+cu130', cuda: '13.0',
    gpu: { name: 'NVIDIA GeForce RTX 5090', capability: [12, 0], device: 0 },
    packages: { sageattention: null, 'triton-windows': null, triton: null } };
  const valid = () => ({ validated: true, finite: true, cases: 8, torch: runtime.torch, cuda: runtime.cuda,
    version: runtime.cuda === '12.8' ? MANAGED_SAGE_WHEELS.cu128.version : MANAGED_SAGE_WHEELS.cu130.version,
    triton: MANAGED_SAGE_WHEELS.triton.version, capability: runtime.gpu.capability,
    metrics: Array.from({ length: 8 }, (_, index) => ({ dtype: index < 4 ? 'torch.float16' : 'torch.bfloat16',
      headDim: index % 4 < 2 ? 64 : 128, layout: index % 2 ? 'NHD' : 'HND', relativeRmse: 0.01, cosine: 0.999, maxAbsoluteError: 0.003 })) });
  const run = async (passedJob, passedControl, file, args, cwd, options) => {
    calls.push({ job: passedJob, control: passedControl, file, args, cwd, options });
    if (args.includes('-c')) return marker(args.at(-1).includes('sdpa_kernel') ? valid() : runtime);
    return 'No broken requirements found.';
  };
  const downloadArchive = async (asset, destination, passedControl, fetchImpl) => {
    downloads.push({ asset, destination, control: passedControl, fetchImpl }); return destination;
  };
  const service = createManagedSageProvision({ run, downloadArchive, now: () => 1791327600000, ...overrides });
  return { job, base, controller, control, calls, downloads, messages, runtime, valid, run, downloadArchive, service,
    get guards() { return guards; } };
}

test('NVIDIA cu130 installs reviewed matching wheels without changing core dependencies', async t => {
  const f = await fixture(t), receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.revision, MANAGED_SAGE_REVISION); assert.equal(receipt.status, 'ready'); assert.equal(receipt.installed, true);
  assert.equal(receipt.version, '2.2.0+cu130torch2.11'); assert.equal(receipt.kernel, 'sageattention2++');
  assert.equal(receipt.validation.cases, 8); assert.equal(receipt.validation.generationValidated, false);
  assert.deepEqual(f.downloads.map(item => item.asset), [MANAGED_SAGE_WHEELS.cu130, MANAGED_SAGE_WHEELS.triton]);
  const pip = f.calls.find(item => item.args.includes('install'));
  assert.ok(pip.args.includes('--isolated')); assert.ok(pip.args.includes('--no-index'));
  assert.ok(pip.args.includes('--no-deps')); assert.ok(pip.args.includes('--only-binary=:all:'));
  assert.ok(!pip.args.includes('--upgrade')); assert.ok(!pip.args.some(arg => arg.startsWith('torch==')));
  assert.ok(f.calls.every(item => item.file === f.job.python && item.cwd === f.job.root && item.args[0] === '-I'));
  assert.ok(f.downloads.every(item => item.destination.startsWith(join(f.base, 'downloads') + sep)));
  assert.ok(f.guards >= 5); assert.ok(f.calls.some(item => item.args.includes('check')));
  const verify = f.calls.at(-1).args.at(-1);
  assert.match(verify, /sageattn\(\*args/); assert.match(verify, /scaled_dot_product_attention/);
  assert.match(verify, /SDPBackend.MATH/); assert.match(verify, /torch\.isfinite/);
});

test('cu128 selects the cu128 Torch2.11 wheel using actual runtime CUDA metadata', async t => {
  const f = await fixture(t); f.job.profile = 'nvidia-cu128'; f.runtime.cuda = '12.8'; f.runtime.torch = '2.11.0+cu128';
  assert.equal((await f.service.ensure(f.job, f.control)).status, 'ready');
  assert.equal(f.downloads[0].asset, MANAGED_SAGE_WHEELS.cu128);
});

test('already installed reviewed versions are GPU checked and never downloaded or reinstalled', async t => {
  const f = await fixture(t);
  f.runtime.packages.sageattention = MANAGED_SAGE_WHEELS.cu130.version;
  f.runtime.packages['triton-windows'] = MANAGED_SAGE_WHEELS.triton.version;
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'ready'); assert.equal(receipt.installed, false); assert.deepEqual(f.downloads, []);
  assert.ok(!f.calls.some(item => item.args.includes('install'))); assert.equal(f.calls.length, 3);
});

test('a Sage1 installation is replaced with the reviewed Sage2 wheel, not accepted as ready', async t => {
  const f = await fixture(t); f.runtime.packages.sageattention = '1.0.6';
  f.runtime.packages['triton-windows'] = MANAGED_SAGE_WHEELS.triton.version;
  assert.equal((await f.service.ensure(f.job, f.control)).status, 'ready');
  assert.deepEqual(f.downloads.map(item => item.asset.name), ['sageattention']);
});

test('CPU profile skips Python/GPU work and preserves the core runtime', async t => {
  const f = await fixture(t); f.job.profile = 'cpu';
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'unsupported'); assert.match(receipt.reason, /NVIDIA/);
  assert.deepEqual(f.calls, []); assert.deepEqual(f.downloads, []);
});

for (const [name, mutate] of [
  ['unsupported Python ABI', f => { f.runtime.python = [3, 14, 0]; }],
  ['non CPython implementation', f => { f.runtime.implementation = 'PyPy'; }],
  ['unsupported PyTorch version', f => { f.runtime.torch = '2.10.0+cu130'; }],
  ['unsupported CUDA version', f => { f.runtime.cuda = '12.6'; }],
  ['CUDA profile mismatch', f => { f.job.profile = 'nvidia-cu128'; }],
  ['unsupported platform', f => { f.runtime.platform = 'linux'; }],
  ['unsupported GPU', f => { f.runtime.gpu.capability = [7, 5]; }],
  ['SM121 missing from the reviewed release dispatch', f => { f.runtime.gpu.capability = [12, 1]; }],
  ['no available NVIDIA GPU', f => { f.runtime.gpu = null; }],
  ['conflicting Triton distributions', f => { f.runtime.packages.triton = '3.6.0'; }],
]) test(name + ' cannot trigger downloads or mutations', async t => {
  const f = await fixture(t); mutate(f);
  assert.equal((await f.service.ensure(f.job, f.control)).status, 'unsupported');
  assert.deepEqual(f.downloads, []); assert.equal(f.calls.length, 1);
});

for (const capability of [[8, 0], [8, 6], [8, 9], [9, 0], [12, 0]]) test(`supported sm${capability.join('')} must still pass actual GPU verification`, async t => {
  const f = await fixture(t); f.runtime.gpu.capability = capability;
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'ready'); assert.equal(receipt.kernel, [89, 120].includes(Number(capability.join(''))) ? 'sageattention2++' : 'sageattention2');
  assert.equal(f.calls.at(-1).args[1], '-c');
});

test('a path outside the owned Python environment is rejected before any command', async t => {
  const f = await fixture(t); f.job.python = join(f.base, 'external-ComfyUI', 'python.exe');
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /owned ComfyUI virtual environment/);
  assert.deepEqual(f.calls, []); assert.deepEqual(f.downloads, []);
});

test('a venv junction cannot redirect an owned job into an external Python', async t => {
  const f = await fixture(t), external = join(f.base, 'external');
  await mkdir(join(external, 'Scripts'), { recursive: true }); await writeFile(join(external, 'Scripts', 'python.exe'), 'external preserved');
  await rm(join(f.job.root, 'venv'), { recursive: true });
  await symlink(external, join(f.job.root, 'venv'), process.platform === 'win32' ? 'junction' : 'dir');
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /redirected path/); assert.deepEqual(f.calls, []);
});

test('the observed Python executable and prefix must match the managed job', async t => {
  const f = await fixture(t); f.runtime.prefix = f.base;
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /owned Python/); assert.deepEqual(f.downloads, []);
});

test('changing ownership before pip prevents any package mutation', async t => {
  const f = await fixture(t); let guards = 0;
  f.control.guard = async () => { if (++guards === 4) throw new Error('Ownership changed'); };
  const receipt = await f.service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /Ownership changed/);
  assert.ok(!f.calls.some(item => item.args.includes('install')));
});

test('cancellation propagates instead of becoming a nonblocking accelerator failure', async t => {
  const f = await fixture(t); f.controller.abort();
  await assert.rejects(f.service.ensure(f.job, f.control), { name: 'AbortError' });
  assert.deepEqual(f.calls, []); assert.deepEqual(f.downloads, []);
});

test('cancellation between wheel download and pip leaves packages untouched', async t => {
  const f = await fixture(t);
  const service = createManagedSageProvision({ run: f.run, downloadArchive: async (asset, destination) => { f.controller.abort(); return destination; } });
  await assert.rejects(service.ensure(f.job, f.control), { name: 'AbortError' });
  assert.ok(!f.calls.some(item => item.args.includes('install')));
});

for (const [name, mutate] of [
  ['non-finite GPU output', value => { value.finite = false; }],
  ['accuracy failure', value => { value.metrics[2].relativeRmse = 0.2; }],
  ['wrong Torch after pip', value => { value.torch = '2.12.0+cu130'; }],
  ['wrong Sage version', value => { value.version = '1.0.6'; }],
  ['missing validation cases', value => { value.cases = 2; }],
]) test(name + ' produces a failed optional accelerator receipt', async t => {
  const f = await fixture(t);
  const service = createManagedSageProvision({ downloadArchive: f.downloadArchive, run: async (...args) => {
    const output = await f.run(...args);
    if (args[3].at(-1).includes('sdpa_kernel')) { const validation = f.valid(); mutate(validation); return marker(validation); }
    return output;
  } });
  const receipt = await service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /GPU accuracy/);
  assert.ok(f.messages.some(message => /standard attention/.test(message)));
});

test('pip check conflict prevents any GPU smoke acceptance', async t => {
  const f = await fixture(t);
  const service = createManagedSageProvision({ downloadArchive: f.downloadArchive, run: async (...args) => {
    if (args[3].includes('check')) throw new Error('Broken package requirements'); return f.run(...args);
  } });
  assert.equal((await service.ensure(f.job, f.control)).status, 'failed');
  assert.ok(!f.calls.some(item => item.args.at(-1).includes('sdpa_kernel')));
});

test('invalid or duplicate output markers cannot admit the accelerator', async t => {
  const f = await fixture(t);
  for (const output of ['{}', 'AWIW_SAGE_RESULT={bad}', marker(f.runtime) + '\nAWIW_SAGE_RESULT={}']) {
    const service = createManagedSageProvision({ downloadArchive: f.downloadArchive, run: async () => output });
    assert.equal((await service.ensure(f.job, f.control)).status, 'failed');
  }
  assert.deepEqual(f.downloads, []);
});

test('the download helper cannot substitute another wheel destination', async t => {
  const f = await fixture(t);
  const service = createManagedSageProvision({ run: f.run, downloadArchive: async () => join(f.base, 'unknown.whl') });
  const receipt = await service.ensure(f.job, f.control);
  assert.equal(receipt.status, 'failed'); assert.match(receipt.error, /unexpected path/);
  assert.ok(!f.calls.some(item => item.args.includes('install')));
});
