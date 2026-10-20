import { spawnSync } from 'node:child_process';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const contractRoot = fileURLToPath(new URL('..', import.meta.url));
const entry = (file, group, jsWrapper, dependencies = [], wrapperToken = file) =>
  Object.freeze({ id: file.replace(/\.py$/, ''), file, group, jsWrapper, wrapperToken, dependencies: Object.freeze(dependencies) });

// A new tests/*.py must be assigned a command and dependency group here. A file
// existing in tests/ is not evidence that npm test executes it.
export const pythonContracts = Object.freeze([
  entry('awiw-node-storage.py', 'cpu', 'python-contracts.test.mjs'),
  entry('test_prompt_encoder_preservation.py', 'cpu', 'python-contracts.test.mjs'),
  entry('test_qwen_image21_native.py', 'cpu', 'python-contracts.test.mjs'),
  entry('test_sampler_preview_policy.py', 'cpu', 'python-contracts.test.mjs'),
  entry('test_flux3_image_native.py', 'cpu', 'flux3-image-native.test.mjs'),
  entry('test_model_studio_loading.py', 'cpu', 'model-studio-loading.test.mjs'),
  entry('test_prompt_generator_native_textgen.py', 'cpu', 'prompt-generator-native-textgen.test.mjs'),
  entry('test_sampler_integer_precision.py', 'cpu', 'sampler-integer-precision.test.mjs'),
  entry('test_upscale_core_only.py', 'cpu', 'upscale-core-only.test.mjs'),
  entry('test_upscale_migration.py', 'cpu', 'upscale-migration.test.mjs'),
  entry('test_verify_node_only_pack.py', 'cpu', 'verify-node-only-pack.test.mjs'),
  entry('test-generation-archive-model-files-behavior.py', 'cpu', 'generation-archive-provenance.test.mjs', ['numpy', 'PIL'], 'test-generation-archive-${name}-behavior.py'),
  entry('test-generation-archive-provenance-behavior.py', 'cpu', 'generation-archive-provenance.test.mjs', ['numpy', 'PIL'], 'test-generation-archive-${name}-behavior.py'),
  entry('radio-speech-node.py', 'native', 'radio-speech-node.test.mjs', ['numpy', 'torch', 'torchaudio']),
  entry('ace-edit-runtime-contract.py', 'native', null, ['torch', 'loguru']),
]);

export async function inspectPythonContracts({ root = contractRoot } = {}) {
  const files = (await readdir(resolve(root, 'tests'))).filter(file => file.endsWith('.py')).sort();
  const registered = new Set(pythonContracts.map(item => item.file));
  const issues = files.filter(file => !registered.has(file)).map(file => `Unclassified Python test: ${file}`);
  const rows = [];
  for (const contract of pythonContracts) {
    if (!files.includes(contract.file)) issues.push(`Missing Python test: ${contract.file}`);
    let wrapperPresent = false;
    if (contract.jsWrapper) {
      try { wrapperPresent = (await readFile(resolve(root, 'tests', contract.jsWrapper), 'utf8')).includes(contract.wrapperToken); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      if (!wrapperPresent) issues.push(`Missing JS wrapper reference: ${contract.file} -> ${contract.jsWrapper}`);
    }
    rows.push({ ...contract, wrapperPresent });
  }
  return { ok: !issues.length, total: files.length, cpu: rows.filter(row => row.group === 'cpu').length,
    native: rows.filter(row => row.group === 'native').length, issues, contracts: rows };
}

export function pythonContractExitCode(results) {
  if (results.some(row => row.status === 'failed')) return 1;
  if (results.some(row => row.status !== 'passed')) return 2;
  return results.length ? 0 : 1;
}

export function runPythonContract(contract, { root = contractRoot, python, env = process.env, spawn = spawnSync } = {}) {
  if (!python) python = contract.group === 'native' ? env.AWIW_TEST_COMFY_PYTHON : env.AWIW_TEST_PYTHON;
  if (!python && contract.group === 'native') return { ...contract, status: 'unavailable', testsRun: 0, skipped: [],
    reason: 'Set AWIW_TEST_COMFY_PYTHON to an existing test runtime. This command does not install one.' };
  python ||= process.platform === 'win32' ? 'python' : 'python3';
  const args = ['-B', resolve(root, 'tools/run-python-contract.py'), resolve(root, 'tests', contract.file),
    '--requires', contract.dependencies.join(',')];
  if (contract.file === 'ace-edit-runtime-contract.py') args.push('--require-comfy');
  const startedAt = Date.now();
  const child = spawn(python, args, { cwd: root, windowsHide: true, encoding: 'utf8', timeout: 120_000,
    maxBuffer: 4 * 1024 * 1024, env: { ...env, PYTHONDONTWRITEBYTECODE: '1', PYTHONUTF8: '1' } });
  const common = { ...contract, durationMs: Date.now() - startedAt, stdout: child.stdout || '', stderr: child.stderr || '' };
  if (child.error) return { ...common, status: child.error.code === 'ENOENT' ? 'unavailable' : 'failed',
    testsRun: 0, skipped: [], reason: child.error.message };
  const marker = (child.stdout || '').split(/\r?\n/).findLast(line => line.startsWith('AWIW_PYTHON_CONTRACT_RESULT '));
  let report;
  try { report = marker && JSON.parse(marker.slice('AWIW_PYTHON_CONTRACT_RESULT '.length)); } catch { /* Invalid output is a failure. */ }
  if (!report || !['passed', 'partial', 'failed', 'unavailable'].includes(report.status)
    || !Number.isInteger(report.testsRun) || report.testsRun < 0 || !Array.isArray(report.skipped)
    || report.status === 'passed' && (!report.testsRun || report.skipped.length))
    return { ...common, status: 'failed', testsRun: 0, skipped: [], reason: `Python exited ${child.status} without a valid contract report.` };
  if (child.status !== (report.status === 'passed' ? 0 : report.status === 'failed' ? 1 : 2))
    return { ...common, status: 'failed', testsRun: report.testsRun || 0, skipped: report.skipped || [], reason: 'Python exit status and contract report disagree.' };
  return { ...common, ...report };
}

export async function runPythonContractCommand(args = process.argv.slice(2)) {
  const command = args[0] || 'inventory';
  if (!['inventory', 'cpu', 'native', 'all'].includes(command) || args.slice(1).some(arg => arg !== '--json'))
    throw new Error('Usage: node tools/python-contracts.mjs inventory|cpu|native|all [--json]');
  const inventory = await inspectPythonContracts();
  if (command === 'inventory' || !inventory.ok) {
    if (args.includes('--json')) console.log(JSON.stringify(inventory, null, 2));
    else {
      console.log(`Python contracts: ${inventory.total} files; ${inventory.cpu} CPU, ${inventory.native} native.`);
      for (const row of inventory.contracts) console.log(`${row.group.padEnd(6)} ${row.file} | npm test: ${row.jsWrapper || 'separate native command'} | dependencies: ${row.dependencies.join(', ') || 'stdlib'}`);
      for (const issue of inventory.issues) console.error(issue);
    }
    return inventory.ok ? 0 : 1;
  }
  const results = inventory.contracts.filter(row => command === 'all' || row.group === command).map(row => runPythonContract(row));
  const exitCode = pythonContractExitCode(results);
  const report = { group: command, status: exitCode === 0 ? 'passed' : exitCode === 1 ? 'failed' : 'incomplete',
    testsRun: results.reduce((sum, row) => sum + (row.testsRun || 0), 0),
    skipped: results.reduce((sum, row) => sum + (row.skipped?.length || 0), 0), results };
  if (args.includes('--json')) console.log(JSON.stringify(report, null, 2));
  else {
    for (const row of results) {
      console.log(`${row.status.toUpperCase().padEnd(11)} ${row.file}: ${row.testsRun || 0} tests, ${row.skipped?.length || 0} skipped${row.reason ? `; ${row.reason}` : ''}`);
      if (row.status === 'failed') console.error(row.stderr);
      for (const skip of row.skipped || []) console.log(`  SKIP ${skip.test}: ${skip.reason}`);
    }
    console.log(`${report.testsRun} tests; ${report.skipped} skipped. ${report.status === 'passed' ? 'All selected contracts passed.' : 'Incomplete checks are not a passing verification.'}`);
  }
  return exitCode;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  runPythonContractCommand().then(code => { process.exitCode = code; }).catch(error => { console.error(error.message); process.exitCode = 1; });
