import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { join, relative, isAbsolute, sep } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectComfyCapabilities, validateComfyLaunchOptions } from '../backend/comfy-runtime.mjs';
import { launchPresetCapabilities } from '../backend/comfy-launcher-preset-projections.mjs';
import { MANAGED_SAGE_REVISION, MANAGED_SAGE_WHEELS } from '../backend/comfy-managed-sage.mjs';

async function fixture(t) {
  const target = await mkdtemp(join(tmpdir(), 'awiw-sage-capabilities-')), root = join(target, 'ComfyUI');
  const venv = join(root, 'venv'), sitePackages = join(venv, 'Lib', 'site-packages'), python = join(venv, 'Scripts', 'python.exe');
  await mkdir(join(root, 'comfy'), { recursive: true }); await mkdir(join(venv, 'Scripts'), { recursive: true });
  await mkdir(join(sitePackages, 'torch'), { recursive: true });
  await writeFile(join(root, 'main.py'), '# not executed'); await writeFile(python, 'not a Python executable; polling must only read files');
  await writeFile(join(root, 'comfy', 'cli_args.py'), 'parser.add_argument("--use-sage-attention")\n');
  await writeFile(join(venv, 'pyvenv.cfg'), 'version = 3.13.16\r\ninclude-system-site-packages = false\r\n');
  await writeFile(join(sitePackages, 'torch', 'version.py'), "cuda: Optional[str] = '13.0'\n");
  const wheel = MANAGED_SAGE_WHEELS.cu130;
  async function metadata(name, version, folder = name.replaceAll('-', '_') + '-' + version + '.dist-info') {
    const directory = join(sitePackages, folder); await mkdir(directory, { recursive: true });
    await writeFile(join(directory, 'METADATA'), `Metadata-Version: 2.1\r\nName: ${name}\r\nVersion: ${version}\r\n`);
    return directory;
  }
  const sageDirectory = await metadata('sageattention', wheel.version);
  await metadata('triton-windows', MANAGED_SAGE_WHEELS.triton.version); await metadata('torch', '2.11.0+cu130');
  const env = { id: 'builtin', name: 'Built-in fixture', root, python, url: 'http://127.0.0.1:1/',
    setup: { managed: true, origin: 'awiw', installationId: 'owned-installation' } };
  const receipt = { id: env.setup.installationId, target, root, python, status: 'complete', accelerators: {
    revision: MANAGED_SAGE_REVISION, status: 'ready', checkedAt: '2026-10-07T06:30:00.000Z',
    version: wheel.version, kernel: 'sageattention2++', python: [3, 13, 16], torch: '2.11.0+cu130', cuda: '13.0',
    gpu: { name: 'RTX 5090', capability: [12, 0], device: 0 },
    packages: [wheel, MANAGED_SAGE_WHEELS.triton].map(({ name, version, url, sha256 }) => ({ name, version, url, sha256 })),
    validation: { scope: 'gpu-kernel-and-sdpa-reference', cases: 8, generationValidated: false,
      maxRelativeRmse: .01, minCosine: .999, maxAbsoluteError: .04 },
  } };
  const file = join(target, '.awiw-managed-install.json'), save = () => writeFile(file, JSON.stringify(receipt));
  t.after(async () => { const path = relative(tmpdir(), target); assert.ok(path && !isAbsolute(path) && path !== '..' && !path.startsWith('..' + sep)); await rm(target, { recursive: true, force: true }); });
  return { env, receipt, save, file, venv, sitePackages, sageDirectory, metadata };
}
const sageMode = capabilities => capabilities.attention.find(item => item.id === 'sage');

test('built-in Sage stays disabled until its owner has a verified installation receipt', async t => {
  const f = await fixture(t), capabilities = await inspectComfyCapabilities(f.env);
  assert.equal(capabilities.dependencyCheck, 'sage-managed-receipt');
  assert.deepEqual(sageMode(capabilities).missing, []);
  assert.equal(sageMode(capabilities).flagSupported, true); assert.equal(sageMode(capabilities).dependencyReady, false);
  assert.equal(sageMode(capabilities).available, false); assert.equal(capabilities.accelerators.sage.status, 'unverified');
  await assert.rejects(validateComfyLaunchOptions(f.env, { attention: 'sage' }), error => error.statusCode === 409 && /verified/.test(error.message));
  assert.equal((await validateComfyLaunchOptions(f.env)).config.attention, 'automatic');
});

test('matching package metadata keeps the verified Sage mode and compact preset projection available without executing Python', async t => {
  const f = await fixture(t); await f.save();
  const capabilities = await inspectComfyCapabilities(f.env), projected = launchPresetCapabilities(capabilities);
  assert.equal(sageMode(capabilities).available, true); assert.equal(sageMode(capabilities).dependencyReady, true);
  assert.equal(projected.dependencyCheck, 'sage-managed-receipt'); assert.equal(sageMode(projected).missingCount, 0);
  assert.equal(sageMode(projected).flagSupported, true); assert.equal(sageMode(projected).dependencyReady, true);
  assert.deepEqual(projected.accelerators, capabilities.accelerators);
  assert.deepEqual(projected.accelerators.sage.validation, { scope: 'gpu-kernel-and-sdpa-reference', cases: 8, generationValidated: false });
  assert.doesNotMatch(JSON.stringify(projected), /python.exe|site-packages|\"packages\"|\"gpu\"/);
  assert.ok((await validateComfyLaunchOptions(f.env, { attention: 'sage' })).args.includes('--use-sage-attention'));
});

test('failed or pending accelerator setup does not disable standard ComfyUI launch', async t => {
  for (const status of ['failed', 'unsupported', 'queued', 'running']) await t.test(status, async t => {
    const f = await fixture(t); f.receipt.accelerators.status = status; await f.save();
    const capabilities = await inspectComfyCapabilities(f.env);
    assert.equal(capabilities.accelerators.sage.status, status); assert.equal(sageMode(capabilities).available, false);
    await assert.rejects(validateComfyLaunchOptions(f.env, { attention: 'sage' }), { statusCode: 409 });
    await validateComfyLaunchOptions(f.env);
  });
});

test('ownership, revisions and reviewed GPU validation must still agree with the environment', async t => {
  const changes = {
    'different installation': f => { f.receipt.id = 'another-installation'; },
    'different root': f => { f.receipt.root = join(f.receipt.target, 'AnotherComfyUI'); },
    'different Python': f => { f.receipt.python = join(f.receipt.root, 'other-python.exe'); },
    'stale verification': f => { f.receipt.accelerators.revision = 'previous-review'; },
    'different wheel': f => { f.receipt.accelerators.packages[0].sha256 = '0'.repeat(64); },
    'missing accuracy cases': f => { f.receipt.accelerators.validation.cases = 1; },
    'failed accuracy': f => { f.receipt.accelerators.validation.maxRelativeRmse = .5; },
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async t => {
    const f = await fixture(t); change(f); await f.save();
    const capabilities = await inspectComfyCapabilities(f.env);
    assert.equal(capabilities.accelerators.sage.status, 'unverified'); assert.equal(sageMode(capabilities).available, false);
  });
});

test('changed or missing installed metadata invalidates an otherwise successful GPU receipt', async t => {
  const changes = {
    'removed Sage metadata': f => rm(join(f.sageDirectory, 'METADATA')),
    'duplicate Sage distribution': f => f.metadata('sageattention', '1.0.6'),
    'different Torch package': f => writeFile(join(f.sitePackages, 'torch-2.11.0+cu130.dist-info', 'METADATA'), 'Name: torch\nVersion: 2.12.0+cu130\n'),
    'different Triton package': f => writeFile(join(f.sitePackages, 'triton_windows-' + MANAGED_SAGE_WHEELS.triton.version + '.dist-info', 'METADATA'), 'Name: triton-windows\nVersion: 3.7.0\n'),
    'different Python version': f => writeFile(join(f.venv, 'pyvenv.cfg'), 'version = 3.14.0\n'),
    'different CUDA runtime': f => writeFile(join(f.sitePackages, 'torch', 'version.py'), "cuda = '12.8'\n"),
  };
  for (const [name, change] of Object.entries(changes)) await t.test(name, async t => {
    const f = await fixture(t); await f.save(); await change(f);
    const capabilities = await inspectComfyCapabilities(f.env);
    assert.equal(capabilities.accelerators.sage.status, 'unverified'); assert.equal(sageMode(capabilities).available, false);
    assert.equal(capabilities.accelerators.sage.validation, null);
  });
});

test('oversized receipt and unsupported Sage CLI remain unavailable', async t => {
  const f = await fixture(t); await writeFile(f.file, ' '.repeat(256 * 1024 + 1));
  assert.equal(sageMode(await inspectComfyCapabilities(f.env)).available, false);
  await f.save(); await writeFile(join(f.env.root, 'comfy', 'cli_args.py'), 'parser.add_argument("--cpu")');
  const mode = sageMode(await inspectComfyCapabilities(f.env));
  assert.equal(mode.flagSupported, false); assert.equal(mode.dependencyReady, true); assert.equal(mode.available, false);
  await assert.rejects(validateComfyLaunchOptions(f.env, { attention: 'sage' }), { statusCode: 400 });
});

test('external registrations retain flag-only capabilities and runtime dependency checks', async t => {
  const f = await fixture(t); delete f.env.setup;
  const capabilities = await inspectComfyCapabilities(f.env), projected = launchPresetCapabilities(capabilities);
  assert.equal(capabilities.dependencyCheck, 'not-performed'); assert.equal(sageMode(capabilities).available, true);
  assert.equal(capabilities.accelerators, undefined); assert.equal(sageMode(capabilities).dependencyReady, undefined);
  assert.deepEqual(sageMode(projected), { id: 'sage', available: true, missingCount: 0 });
  assert.equal(projected.accelerators, undefined); await validateComfyLaunchOptions(f.env, { attention: 'sage' });
});
