import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, realpath, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import test from 'node:test';
import { inspectComfyInstallation } from '../backend/comfy-inspection.mjs';

async function fixture(t) {
  const base = await mkdtemp(join(tmpdir(), 'awiw-comfy-inspection-'));
  t.after(async () => {
    assert.ok(resolve(base).startsWith(resolve(tmpdir()) + sep));
    await rm(base, { recursive: true, force: true });
  });
  const put = async (relativePath, content = '') => {
    const path = join(base, relativePath);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    return path;
  };
  const directory = async relativePath => {
    const path = join(base, relativePath); await mkdir(path, { recursive: true }); return path;
  };
  return { base: await realpath(base), put, directory };
}
const interpreter = name => process.platform === 'win32' ? `${name}/Scripts/python.exe` : `${name}/bin/python`;
const hasIssue = (result, code) => result.issues.some(issue => issue.code === code);
const errorCode = code => error => error.statusCode === code;

test('inspects a venv installation and packages without executing Python or reading model contents', async t => {
  const f = await fixture(t);
  const main = await f.put('install/main.py', 'raise RuntimeError("must never run")');
  const version = await f.put('install/comfyui_version.py', '__version__ = "0.8.1"\nraise RuntimeError("must never import")');
  const python = await f.put(`install/${interpreter('.venv')}`, 'not an executable');
  await f.directory('install/custom_nodes/a-package');
  await f.directory('install/custom_nodes/z-package.disabled');
  await f.directory('install/custom_nodes/.hidden');
  await f.directory('install/custom_nodes/__pycache__');
  await f.put('install/custom_nodes/single.py', 'raise RuntimeError("must never import")');
  await f.put('install/custom_nodes/disabled.py.disabled');
  await f.put('install/custom_nodes/example.py.example');
  await f.put('install/custom_nodes/README.md');
  const model = await f.put('install/models/untouched.bin', 'private model data');
  const before = await Promise.all([main, version, python, model].map(file => stat(file)));

  const result = await inspectComfyInstallation({ path: join(f.base, 'install') });
  assert.equal(result.root, join(f.base, 'install'));
  assert.equal(result.selectedPath, result.root);
  assert.equal(result.installationType, 'venv');
  assert.equal(result.version, '0.8.1');
  assert.deepEqual(result.python, { path: python, source: '.venv', exists: true, candidates: [{ path: python, source: '.venv' }] });
  assert.equal(result.paths.models, join(result.root, 'models'));
  assert.equal(result.paths.output, join(result.root, 'output'));
  assert.deepEqual(result.paths.extraModelConfigs, []);
  assert.deepEqual(result.customNodes.packages.map(item => item.name), ['a-package', 'disabled.py.disabled', 'single.py', 'z-package.disabled']);
  assert.equal(result.customNodes.total, 4);
  assert.equal(result.customNodes.disabled, 2);
  assert.equal(result.customNodes.truncated, false);
  assert.equal(result.customNodes.available, true);
  assert.ok(result.customNodes.packages.every(item => !Object.hasOwn(item, 'loaded')));
  assert.deepEqual(result.launch, { host: '127.0.0.1', port: 8188, flags: [], scripts: [] });
  const after = await Promise.all([main, version, python, model].map(file => stat(file)));
  assert.deepEqual(after.map(info => info.mtimeMs), before.map(info => info.mtimeMs));
  assert.equal(await readFile(model, 'utf8'), 'private model data');
});

test('portable parent and inner ComfyUI both identify the embedded interpreter; scripts remain inert text', async t => {
  const f = await fixture(t);
  await f.put('portable/ComfyUI/main.py');
  await f.directory('portable/ComfyUI/custom_nodes');
  const python = await f.put('portable/python_embeded/python.exe', 'not an executable');
  const sentinel = join(f.base, 'must-not-exist.txt');
  const scriptText = `echo executed > "${sentinel}"\npython_embeded\\python.exe ComfyUI\\main.py --listen 0.0.0.0 --port 9999`;
  const script = await f.put('portable/run_nvidia_gpu.bat', scriptText);
  for (const selection of ['portable', 'portable/ComfyUI']) {
    const result = await inspectComfyInstallation({ path: join(f.base, selection) });
    assert.equal(result.root, join(f.base, 'portable/ComfyUI'));
    assert.equal(result.installationType, 'portable');
    assert.equal(result.python.path, process.platform === 'win32' ? python : '');
    assert.equal(result.python.source, process.platform === 'win32' ? 'portable' : '');
    if (process.platform !== 'win32') assert.ok(hasIssue(result, 'python-not-found'));
    assert.deepEqual(result.launch.scripts, [{ name: 'run_nvidia_gpu.bat', path: script, text: scriptText, truncated: false }]);
    assert.equal(result.launch.host, '127.0.0.1');
    assert.equal(result.launch.port, 8188);
    assert.deepEqual(result.launch.flags, []);
    assert.ok(hasIssue(result, 'launch-settings-not-imported'));
  }
  await assert.rejects(stat(sentinel), { code: 'ENOENT' });
});

test('manual installs report missing Python and accept an explicit existing file without executing it', async t => {
  const f = await fixture(t); await f.put('manual/main.py');
  const selected = join(f.base, 'manual');
  const result = await inspectComfyInstallation({ path: selected });
  assert.equal(result.installationType, 'manual');
  assert.equal(result.version, '');
  assert.deepEqual(result.python, { path: '', source: '', exists: false, candidates: [] });
  assert.ok(hasIssue(result, 'python-not-found'));
  assert.ok(hasIssue(result, 'custom-nodes-not-found'));
  const python = await f.put('separate-environment/python', 'must not execute');
  const explicit = await inspectComfyInstallation({ path: selected, python });
  assert.equal(explicit.python.path, python);
  assert.equal(explicit.python.source, 'explicit');
  assert.ok(!hasIssue(explicit, 'python-not-found'));
  await assert.rejects(inspectComfyInstallation({ path: selected, python: 'python' }), errorCode(400));
  await assert.rejects(inspectComfyInstallation({ path: selected, python: selected }), errorCode(400));
  await assert.rejects(inspectComfyInstallation({ path: selected, python: join(f.base, 'missing-python') }), errorCode(400));
});

test('explicit selection preserves venv classification and multiple-environment discovery', async t => {
  const f = await fixture(t); await f.put('install/main.py');
  const first = await f.put(`install/${interpreter('.venv')}`);
  const second = await f.put(`install/${interpreter('venv')}`);
  const selected = join(f.base, 'install');
  const automatic = await inspectComfyInstallation({ path: selected });
  assert.equal(automatic.python.path, first);
  assert.ok(hasIssue(automatic, 'multiple-python-environments'));
  const explicit = await inspectComfyInstallation({ path: selected, python: second });
  assert.equal(explicit.python.path, second);
  assert.equal(explicit.python.source, 'explicit');
  assert.equal(explicit.installationType, 'venv');
  assert.equal(explicit.python.candidates.length, 2);
  assert.ok(!hasIssue(explicit, 'multiple-python-environments'));
});

test('wrong-platform interpreter locations are not automatically selected', async t => {
  const f = await fixture(t); await f.put('install/main.py');
  const wrongLocation = process.platform === 'win32' ? '.venv/bin/python' : '.venv/Scripts/python.exe';
  await f.put(`install/${wrongLocation}`);
  const result = await inspectComfyInstallation({ path: join(f.base, 'install') });
  assert.equal(result.python.exists, false);
  assert.deepEqual(result.python.candidates, []);
  assert.ok(hasIssue(result, 'python-not-found'));
});

test('invalid, relative, device, nonexistent and non-Comfy selections produce clear errors', async t => {
  const f = await fixture(t);
  const file = await f.put('file.txt');
  const empty = await f.directory('empty');
  for (const options of [undefined, null, [], {}, { path: '' }, { path: 'relative' }, { path: 'C:relative' }, { path: f.base + '\u0000' }, { path: '\\\\?\\C:\\somewhere' }, { path: file }, { path: empty }]) {
    await assert.rejects(inspectComfyInstallation(options), errorCode(400));
  }
  await assert.rejects(inspectComfyInstallation({ path: join(f.base, 'absent') }), errorCode(404));
  await assert.rejects(stat(join(f.base, 'absent')), { code: 'ENOENT' });
});

test('extra path configs are reported unresolved, without evaluating YAML or adopting external locations', async t => {
  const f = await fixture(t); await f.put('install/main.py');
  const yaml = await f.put('install/extra_model_paths.yaml', 'malicious: !!python/object/apply:os.system ["must-not-execute"]\ncustom:\n  base_path: /external\n  models: private\n');
  const yml = await f.put('install/extra_model_paths.yml', 'other:\n  custom_nodes: ../other-nodes\n');
  await f.put('install/extra_model_paths.yaml.example', 'ignore this template');
  const result = await inspectComfyInstallation({ path: join(f.base, 'install') });
  assert.deepEqual(result.paths.extraModelConfigs, [{ path: yaml, resolved: false }, { path: yml, resolved: false }]);
  assert.equal(result.paths.models, join(f.base, 'install/models'));
  assert.equal(result.paths.customNodes, join(f.base, 'install/custom_nodes'));
  assert.ok(hasIssue(result, 'external-paths-not-resolved'));
});

test('large custom-node directories and launch scripts are bounded and marked incomplete', async t => {
  const f = await fixture(t); await f.put('install/main.py');
  await Promise.all(Array.from({ length: 514 }, (_, index) => f.directory(`install/custom_nodes/node-${index}`)));
  const script = await f.put('install/run.bat', 'x'.repeat(40000));
  const result = await inspectComfyInstallation({ path: join(f.base, 'install') });
  assert.equal(result.customNodes.total, 512);
  assert.equal(result.customNodes.packages.length, 512);
  assert.equal(result.customNodes.truncated, true);
  assert.ok(hasIssue(result, 'custom-nodes-truncated'));
  assert.equal(result.launch.scripts[0].text.length, 32768);
  assert.equal(result.launch.scripts[0].truncated, true);
  assert.equal((await stat(script)).size, 40000);
});

test('directory links cannot escape the selected root during root discovery or custom-node inspection', async t => {
  const f = await fixture(t);
  const root = await f.directory('root');
  const outside = await f.directory('root-other');
  await f.put('root-other/main.py');
  await f.directory('root-other/private-node');
  try { await symlink(outside, join(root, 'ComfyUI'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) {
    if (['EPERM', 'EACCES', 'ENOTSUP'].includes(error.code)) return t.skip('Directory links are unavailable in this test environment.');
    throw error;
  }
  await assert.rejects(inspectComfyInstallation({ path: root }), errorCode(400));
  await f.put('root/main.py');
  await symlink(outside, join(root, 'custom_nodes'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = await inspectComfyInstallation({ path: root });
  assert.deepEqual(result.customNodes.packages, []);
  assert.equal(result.customNodes.available, false);
  assert.ok(hasIssue(result, 'custom-nodes-outside-installation'));
});

test('Unix venv interpreter symlinks retain the venv executable path', { skip: process.platform === 'win32' }, async t => {
  const f = await fixture(t); await f.put('install/main.py');
  const systemPython = await f.put('system/python', 'must not execute');
  await f.directory('install/.venv/bin');
  const venvPython = join(f.base, 'install/.venv/bin/python');
  await symlink(systemPython, venvPython);
  const result = await inspectComfyInstallation({ path: join(f.base, 'install') });
  assert.equal(result.python.path, venvPython);
  assert.equal(result.python.source, '.venv');
});
