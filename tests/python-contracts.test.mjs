import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { inspectPythonContracts, pythonContracts, pythonContractExitCode, runPythonContract } from '../tools/python-contracts.mjs';

test('all Python test files have a dependency group and a current default or native command', async () => {
  const inventory = await inspectPythonContracts();
  assert.deepEqual(inventory.issues, []);
  assert.equal(inventory.total, 15);
  assert.equal(inventory.cpu, 13);
  assert.equal(inventory.native, 2);
  assert.ok(inventory.contracts.filter(row => row.group === 'cpu').every(row => row.wrapperPresent));
  assert.equal(inventory.contracts.find(row => row.file === 'ace-edit-runtime-contract.py').jsWrapper, null);
});

test('inventory rejects an added unclassified Python file or a removed wrapper reference', async t => {
  const root = await mkdtemp(join(tmpdir(), 'awiw-python-inventory-'));
  t.after(async () => { assert.equal(dirname(root), tmpdir()); await rm(root, { recursive: true, force: true }); });
  await mkdir(join(root, 'tests'));
  const wrappers = new Map();
  for (const row of pythonContracts) {
    await writeFile(join(root, 'tests', row.file), '# fixture');
    if (row.jsWrapper) wrappers.set(row.jsWrapper, (wrappers.get(row.jsWrapper) || '') + row.wrapperToken + '\n');
  }
  for (const [file, content] of wrappers) await writeFile(join(root, 'tests', file), content);
  assert.equal((await inspectPythonContracts({ root })).ok, true);
  await writeFile(join(root, 'tests', 'unclassified.py'), '# must not silently disappear');
  await writeFile(join(root, 'tests', 'model-studio-loading.test.mjs'), '// removed');
  const inventory = await inspectPythonContracts({ root });
  assert.ok(inventory.issues.some(issue => issue.includes('unclassified.py')));
  assert.ok(inventory.issues.some(issue => issue.includes('test_model_studio_loading.py')));
});

const cpuContract = pythonContracts.find(row => row.file === 'test_prompt_encoder_preservation.py');
const fakeSpawn = (report, status) => () => ({ status, stdout: 'AWIW_PYTHON_CONTRACT_RESULT ' + JSON.stringify(report), stderr: '' });
test('runner distinguishes missing interpreter, failed tests, internal skips, and malformed reports', () => {
  const absent = runPythonContract(cpuContract, { spawn: () => ({ error: Object.assign(new Error('missing interpreter'), { code: 'ENOENT' }) }) });
  assert.equal(absent.status, 'unavailable');
  const skipped = runPythonContract(cpuContract, { spawn: fakeSpawn({ status: 'partial', testsRun: 4, skipped: [{ test: 'audio', reason: 'torch unavailable' }] }, 2) });
  assert.equal(skipped.status, 'partial'); assert.equal(skipped.skipped.length, 1);
  const failed = runPythonContract(cpuContract, { spawn: fakeSpawn({ status: 'failed', testsRun: 4, skipped: [], failures: 1 }, 1) });
  assert.equal(failed.status, 'failed');
  assert.equal(runPythonContract(cpuContract, { spawn: fakeSpawn({ status: 'passed', testsRun: 4, skipped: [] }, 1) }).status, 'failed');
  assert.equal(runPythonContract(cpuContract, { spawn: fakeSpawn({ status: 'passed', testsRun: 0, skipped: [] }, 0) }).status, 'failed');
  assert.equal(runPythonContract(cpuContract, { spawn: () => ({ status: 0, stdout: 'OK' }) }).status, 'failed');
  assert.equal(pythonContractExitCode([skipped, absent]), 2);
  assert.equal(pythonContractExitCode([failed, skipped]), 1);
  assert.equal(pythonContractExitCode([{ status: 'passed' }]), 0);
  assert.equal(pythonContractExitCode([]), 1);
});

test('native contracts require an explicitly selected interpreter and never install dependencies', () => {
  const contract = pythonContracts.find(row => row.file === 'ace-edit-runtime-contract.py');
  let calls = 0;
  const unavailable = runPythonContract(contract, { env: {}, spawn() { calls++; } });
  assert.equal(unavailable.status, 'unavailable'); assert.equal(calls, 0);
  const result = runPythonContract(contract, { env: { AWIW_TEST_COMFY_PYTHON: 'existing-python' }, spawn(file, args, options) {
    assert.equal(file, 'existing-python'); assert.ok(args.includes('--require-comfy'));
    assert.equal(options.env.PYTHONDONTWRITEBYTECODE, '1');
    assert.ok(!args.includes('pip'));
    return fakeSpawn({ status: 'passed', testsRun: 12, skipped: [] }, 0)();
  } });
  assert.equal(result.status, 'passed');
});

// These four were present in tests/ but missing from npm test. No weights or
// Comfy installation are required; the dedicated CPU command also fails on a
// missing interpreter instead of treating the skip as a completed check.
for (const file of ['awiw-node-storage.py', 'test_prompt_encoder_preservation.py',
  'test_qwen_image21_native.py', 'test_sampler_preview_policy.py']) {
  test(`CPU Python contract: ${file}`, t => {
    const result = runPythonContract(pythonContracts.find(row => row.file === file));
    if (result.status === 'unavailable') return t.skip(result.reason);
    assert.equal(result.status, 'passed', result.reason || result.stdout + result.stderr);
    assert.ok(result.testsRun > 0);
    assert.equal(result.skipped.length, 0);
    t.diagnostic(`${result.testsRun} Python tests executed; no internal skips.`);
  });
}
