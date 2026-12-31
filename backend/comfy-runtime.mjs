import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, appendFile, realpath, stat, open, rename, readdir } from 'node:fs/promises';
import { join, resolve, dirname, relative, isAbsolute, sep, extname, basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { createComfyModelPathConfig, inspectComfyModelPaths } from './comfy-model-paths.mjs';
import { createAtomicStateStore } from './atomic-state-store.mjs';
import { createComfyRuntimeOperations } from './comfy-runtime-operations.mjs';
import { createComfyRuntimeHttpHandler } from './comfy-runtime-http.mjs';
import { comfyRunDetail, comfyRuntimeSummary, comfyPresetSummary, comfyRuntimeLogPage } from './comfy-runtime-projections.mjs';
import { createComfyLauncherPresetActions } from './comfy-launcher-preset-operations.mjs';
import { createComfyLauncherPresetHttpHandler } from './comfy-launcher-preset-mcp-http.mjs';
import { createMigratedComfyModelPathConfig } from './comfy-migration-model-paths.mjs';
import { launchPresetRevision } from './comfy-launcher-preset-projections.mjs';
import { ensureRecoveryDirectory } from './comfy-recovery-storage.mjs';
import { managedComfyOutputDirectory } from './comfy-managed-paths.mjs';
import { MANAGED_SAGE_REVISION, MANAGED_SAGE_WHEELS } from './comfy-managed-sage.mjs';
import { fail } from './app-error.mjs';
import { pathKey, caseKey } from './file-paths.mjs';
import { comfyApiUrl } from './comfy-transport.mjs';

const exec = promisify(execFile);
const copy = value => structuredClone(value);
const liveStates = new Set(['starting', 'starting-slow', 'running', 'stopping']);
const memoryArgs = { automatic: [], normal_vram: ['--normalvram'], high_vram: ['--highvram'], conserve_vram: ['--disable-dynamic-vram', '--lowvram'], no_vram: ['--novram'], cpu: ['--cpu'], gpu_only: ['--gpu-only'], dynamic_off: ['--disable-dynamic-vram'] };
// dynamic_off: models are loaded and unloaded the classic way. A person swap then filled 62 GB of RAM (0.4 GB left) where dynamic VRAM left
// 26 GB and was faster (ComfyUI 0.50.0, 2026-12-31). Kept for the case it was made for: a 15 GB text encoder stayed resident when a 21 GB
// video model was loaded ("0 models unloaded"), and the two were paged in and out of VRAM over PCIe at every step.
const managerArgs = { disabled: [], enabled: ['--enable-manager'], background: ['--enable-manager', '--disable-manager-ui'], legacy: ['--enable-manager-legacy-ui'] };
const attentionArgs = { automatic: [], sage: ['--use-sage-attention'], flash: ['--use-flash-attention'], pytorch: ['--use-pytorch-cross-attention'], split: ['--use-split-cross-attention'], quad: ['--use-quad-cross-attention'], ck: ['--use-ck-attention'] };
const previewArgs = { default: [], none: ['--preview-method', 'none'], auto: ['--preview-method', 'auto'], latent2rgb: ['--preview-method', 'latent2rgb'], taesd: ['--preview-method', 'taesd'] };
const reserved = new Set(['--listen', '--port', '--output-directory', '--models-directory', '--extra-model-paths-config', '--disable-smart-memory', ...Object.values(memoryArgs).flat(), ...Object.values(managerArgs).flat(), ...Object.values(attentionArgs).flat()]);
export const defaultComfyLaunchOptions = () => ({ memory: 'automatic', manager: 'disabled', attention: 'automatic', previewMethod: 'default', disableSmartMemory: false, outputDirectory: '', modelsDirectory: '', extraModelPathsConfigs: [], advancedArguments: '' });

export function parseComfyArguments(value) {
  const text = String(value || '');
  if (text.length > 8000 || /[\0\r\n]/.test(text)) throw fail(400, 'Use a single line of ComfyUI arguments.');
  const args = []; let token = '', quote = '', started = false;
  for (let index = 0; index < text.length; index++) {
    const c = text[index];
    if (quote) { if (c === quote) quote = ''; else token += c; started = true; }
    else if (c === '"' || c === "'") { quote = c; started = true; }
    else if (/\s/.test(c)) { if (started) { args.push(token); token = ''; started = false; } }
    else { token += c; started = true; }
  }
  if (quote) throw fail(400, 'Close the quote in the launch arguments.');
  if (started) args.push(token);
  if (args.some(arg => ['&', '&&', '|', '||', ';', '>', '>>', '<'].includes(arg))) throw fail(400, 'Enter ComfyUI arguments, not shell commands.');
  return args;
}
const boundedText = async (path, limit = 1024 * 1024) => { const info = await stat(path); if (!info.isFile() || info.size > limit) throw fail(413, 'The configuration file is too large to inspect.'); return readFile(path, 'utf8'); };
const existingDirectory = async value => { if (!isAbsolute(value)) throw fail(400, 'Use a full folder path.'); const path = await realpath(value).catch(() => { throw fail(400, 'The selected folder does not exist: ' + value); }); if (!(await stat(path)).isDirectory()) throw fail(400, 'Choose a folder: ' + value); return path; };
async function installation(env) {
  const root = await existingDirectory(env.root || '');
  if (!(await stat(join(root, 'main.py')).catch(() => null))?.isFile()) throw fail(400, 'This installation has no main.py.');
  if (!env.python || !isAbsolute(env.python) || !(await stat(env.python).catch(() => null))?.isFile()) throw fail(400, 'Register the Python executable for this installation.');
  const url = new URL(env.url);
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.pathname !== '/' || url.username || url.password || url.search || url.hash) throw fail(400, 'Launcher requires a local HTTP ComfyUI address.');
  return { root, python: env.python, host: url.hostname === '[::1]' ? '::1' : '127.0.0.1', port: Number(url.port || 80), url };
}

const samePath = (left, right) => typeof left === 'string' && typeof right === 'string' && isAbsolute(left) && isAbsolute(right)
  && pathKey(left) === pathKey(right);
const distributionName = value => String(value).toLowerCase().replace(/[-_.]+/g, '-');
async function installedDistribution(sitePackages, entries, name) {
  const candidates = entries.filter(entry => entry.isDirectory() && entry.name.endsWith('.dist-info')
    && distributionName(entry.name.slice(0, entry.name.lastIndexOf('-'))).startsWith(distributionName(name) + '-'));
  if (candidates.length !== 1) throw new Error('The installed ' + name + ' package metadata is missing or ambiguous.');
  const text = await boundedText(join(sitePackages, candidates[0].name, 'METADATA'), 128 * 1024);
  const packageName = text.match(/^Name: ([^\r\n]+)$/m)?.[1], version = text.match(/^Version: ([^\r\n]+)$/m)?.[1];
  if (distributionName(packageName) !== distributionName(name) || !version) throw new Error('The installed ' + name + ' package metadata is invalid.');
  return version;
}

// Read the installer proof and package metadata only. Launcher polling must not
// import Python/GPU modules or run another kernel validation process.
async function inspectManagedSage(env) {
  const unverified = reason => ({ status: 'unverified', revision: MANAGED_SAGE_REVISION, version: null, kernel: null, checkedAt: null, reason, validation: null });
  let receipt;
  try { receipt = JSON.parse(await boundedText(join(dirname(env.root || ''), '.awiw-managed-install.json'), 256 * 1024)); }
  catch { return unverified('SageAttention has not been verified for this built-in environment.'); }
  if (!env.setup?.installationId || receipt.id !== env.setup.installationId || !samePath(receipt.root, env.root)
    || !samePath(receipt.python, env.python) || !samePath(receipt.target, dirname(env.root))
    || !samePath(env.python, join(env.root, 'venv', 'Scripts', 'python.exe')))
    return unverified('The SageAttention installation ownership record does not match this environment.');
  const sage = receipt.accelerators;
  if (!sage || sage.revision !== MANAGED_SAGE_REVISION) return unverified('SageAttention setup or verification is required for this built-in environment.');
  const compact = { status: ['ready', 'failed', 'unsupported', 'queued', 'running'].includes(sage.status) ? sage.status : 'unverified',
    revision: MANAGED_SAGE_REVISION, version: typeof sage.version === 'string' ? sage.version.slice(0, 100) : null,
    kernel: ['sageattention2', 'sageattention2++'].includes(sage.kernel) ? sage.kernel : null,
    checkedAt: typeof sage.checkedAt === 'string' && Number.isFinite(Date.parse(sage.checkedAt)) ? sage.checkedAt : null,
    reason: String(sage.reason || (sage.status === 'failed' ? 'SageAttention GPU verification failed. ComfyUI can use standard attention.' : 'SageAttention setup is not ready.')).slice(0, 500), validation: null };
  if (sage.status !== 'ready') return compact;
  try {
    const validation = sage.validation, wheel = MANAGED_SAGE_WHEELS[{ '12.8': 'cu128', '13.0': 'cu130' }[sage.cuda]];
    if (!wheel || !Array.isArray(sage.python) || sage.python.length !== 3 || sage.python[0] !== 3 || sage.python[1] !== 13 || !Number.isSafeInteger(sage.python[2])
      || sage.version !== wheel.version || sage.torch !== '2.11.0+' + (sage.cuda === '13.0' ? 'cu130' : 'cu128')
      || !['80', '86', '89', '90', '120'].includes(sage.gpu?.capability?.join?.(''))
      || !Array.isArray(sage.packages) || sage.packages.length !== 2
      || [wheel, MANAGED_SAGE_WHEELS.triton].some(asset => !sage.packages.some(item => item.name === asset.name && item.version === asset.version && item.url === asset.url && item.sha256 === asset.sha256))
      || !compact.checkedAt || !compact.kernel || validation?.scope !== 'gpu-kernel-and-sdpa-reference' || validation.cases !== 8
      || validation.generationValidated !== false || !Number.isFinite(validation.maxRelativeRmse) || validation.maxRelativeRmse > .06
      || !Number.isFinite(validation.minCosine) || validation.minCosine < .995 || !Number.isFinite(validation.maxAbsoluteError) || validation.maxAbsoluteError > .15)
      throw new Error('The SageAttention GPU verification record does not match the supported runtime.');
    const venv = dirname(dirname(env.python)), sitePackages = join(venv, 'Lib', 'site-packages');
    if (!samePath(await realpath(env.root), env.root) || !samePath(await realpath(env.python), env.python) || !samePath(await realpath(sitePackages), sitePackages))
      throw new Error('The verified SageAttention environment has been redirected.');
    const config = await boundedText(join(venv, 'pyvenv.cfg'), 16 * 1024);
    if (config.match(/^version\s*=\s*([\d.]+)\s*$/m)?.[1] !== sage.python.join('.')) throw new Error('The Python version changed after SageAttention verification.');
    const entries = await readdir(sitePackages, { withFileTypes: true });
    const versions = await Promise.all([installedDistribution(sitePackages, entries, 'sageattention'), installedDistribution(sitePackages, entries, 'triton-windows'), installedDistribution(sitePackages, entries, 'torch')]);
    if (versions[0] !== wheel.version || versions[1] !== MANAGED_SAGE_WHEELS.triton.version || versions[2] !== sage.torch)
      throw new Error('Installed SageAttention, Triton or PyTorch changed after GPU verification.');
    const torchVersion = await boundedText(join(sitePackages, 'torch', 'version.py'), 16 * 1024);
    if (torchVersion.match(/^cuda(?:\s*:[^=\r\n]+)?\s*=\s*['"]([^'"]+)['"]/m)?.[1] !== sage.cuda)
      throw new Error('The CUDA runtime changed after SageAttention verification.');
    compact.reason = ''; compact.validation = { scope: validation.scope, cases: validation.cases, generationValidated: false };
    return compact;
  } catch (error) { return { ...compact, status: 'unverified', reason: error.code ? 'Installed SageAttention verification files are missing or unreadable.' : error.message, validation: null }; }
}

export async function inspectComfyCapabilities(env) {
  const file = join(env.root || '', 'comfy', 'cli_args.py'); let text = '', error = '';
  try { text = await boundedText(file); } catch (failure) { error = failure.code === 'ENOENT' ? 'The installed ComfyUI option catalog was not found.' : failure.message; }
  // Read literal add_argument declarations only; never import or execute ComfyUI.
  const flags = new Set();
  for (const match of text.matchAll(/\.add_argument\s*\(\s*((?:["'][^"'\r\n]+["']\s*,?\s*)+)/g)) for (const quoted of match[1].matchAll(/["'](--[a-zA-Z0-9][a-zA-Z0-9-]*)["']/g)) flags.add(quoted[1]);
  const supported = mapping => Object.entries(mapping).map(([id, args]) => { const options = args.filter(arg => arg.startsWith('--')); return { id, flags: options, available: options.every(flag => flags.has(flag)), missing: options.filter(flag => !flags.has(flag)) }; });
  const result = { known: flags.size > 0, source: file, flags: [...flags].sort(), memory: supported(memoryArgs), manager: supported(managerArgs), attention: supported(attentionArgs), previewMethod: supported(previewArgs), error, dependencyCheck: 'not-performed' };
  if (env.setup?.managed === true && env.setup.origin === 'awiw') {
    const sage = await inspectManagedSage(env), mode = result.attention.find(item => item.id === 'sage');
    Object.assign(mode, { flagSupported: mode.available, dependencyReady: sage.status === 'ready', reason: sage.reason });
    mode.available = mode.flagSupported && mode.dependencyReady;
    result.dependencyCheck = 'sage-managed-receipt'; result.accelerators = { sage };
  }
  return result;
}

export async function validateComfyLaunchOptions(env, value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Choose valid launch options.');
  const config = { ...defaultComfyLaunchOptions(), ...value }, installed = await installation(env), capabilities = await inspectComfyCapabilities(env);
  for (const [field, mapping] of [['memory', memoryArgs], ['manager', managerArgs], ['attention', attentionArgs], ['previewMethod', previewArgs]]) if (!Object.hasOwn(mapping, config[field])) throw fail(400, 'Unknown ' + field + ' option.');
  if (config.memory === 'cpu' && ['sage', 'flash', 'ck'].includes(config.attention)) throw fail(400, 'This attention backend cannot be used with CPU mode.');
  if (config.attention === 'sage' && capabilities.dependencyCheck === 'sage-managed-receipt'
    && !capabilities.attention.find(item => item.id === 'sage')?.dependencyReady)
    throw fail(409, capabilities.accelerators.sage.reason || 'SageAttention is not ready in this built-in environment. Choose standard attention or wait for setup.');
  const args = [...memoryArgs[config.memory], ...managerArgs[config.manager], ...attentionArgs[config.attention], ...previewArgs[config.previewMethod]];
  config.disableSmartMemory = Boolean(config.disableSmartMemory); if (config.disableSmartMemory) args.push('--disable-smart-memory');
  for (const [field, flag] of [['outputDirectory', '--output-directory'], ['modelsDirectory', '--models-directory']]) {
    config[field] = String(config[field] || '').trim();
    if (config[field]) { config[field] = await existingDirectory(config[field]); args.push(flag, config[field]); }
  }
  if (!Array.isArray(config.extraModelPathsConfigs) || config.extraModelPathsConfigs.length > 24) throw fail(400, 'Choose up to 24 extra model path YAML files.');
  config.extraModelPathsConfigs = [...new Set(config.extraModelPathsConfigs.filter(Boolean).map(String))];
  for (let index = 0; index < config.extraModelPathsConfigs.length; index++) {
    const path = config.extraModelPathsConfigs[index];
    if (!isAbsolute(path) || !['.yaml', '.yml'].includes(extname(path).toLowerCase())) throw fail(400, 'Use a full path to an existing YAML file.');
    await boundedText(path); config.extraModelPathsConfigs[index] = await realpath(path);
  }
  if (config.extraModelPathsConfigs.length) args.push('--extra-model-paths-config', ...config.extraModelPathsConfigs);
  config.advancedArguments = String(config.advancedArguments || '').trim();
  const advanced = parseComfyArguments(config.advancedArguments);
  // Older presets may already choose previews through additional arguments.
  // Preserve those commands until the user explicitly chooses this control.
  if (config.previewMethod !== 'default' && advanced.some(arg => arg.split('=')[0] === '--preview-method')) throw fail(400, 'Preview method is already set in Additional arguments. Remove --preview-method there before using the preview control.');
  if (advanced.length && !advanced[0].startsWith('--')) throw fail(400, 'Additional arguments must begin with a ComfyUI -- option.');
  for (const arg of advanced) if (arg.startsWith('--')) { const flag = arg.split('=')[0]; if (reserved.has(flag)) throw fail(400, 'Set ' + flag + ' using its dedicated control.'); if (!capabilities.flags.includes(flag)) throw fail(400, 'This installation does not declare ' + flag + '.'); }
  args.push(...advanced);
  const requested = args.filter(arg => arg.startsWith('--')).map(arg => arg.split('=')[0]);
  const missing = requested.filter(flag => !capabilities.flags.includes(flag));
  if (missing.length) throw fail(400, 'This installation does not declare these options: ' + missing.join(', '));
  const warnings = [];
  if (!capabilities.known) warnings.push('The option catalog is unavailable. Only the default launch configuration can be used.');
  if (config.attention !== 'automatic' || config.manager !== 'disabled') warnings.push('The installed command-line option is supported; availability of optional Python packages is checked by ComfyUI at startup.');
  return { config, args, command: [installed.python, join(installed.root, 'main.py'), '--listen', installed.host, '--port', String(installed.port), ...args], capabilities, warnings, ...installed, url: installed.url.href };
}

async function portOpen({ host, port }) {
  return new Promise(done => { const socket = createConnection({ host, port }); let settled = false; const finish = value => { if (settled) return; settled = true; socket.destroy(); done(value); }; socket.setTimeout(500); socket.once('connect', () => finish(true)); socket.once('error', () => finish(false)); socket.once('timeout', () => finish(false)); });
}
/** Nobody answers at this address: whatever engine was there has ended. No answer in time says nothing. */
export async function nothingListens(address) {
  const url = new URL(address), port = Number(url.port || (url.protocol === 'https:' ? 443 : 80));
  return new Promise(done => { const socket = createConnection({ host: url.hostname.replace(/^\[|\]$/g, ''), port }); const finish = value => { socket.destroy(); done(value); };
    socket.setTimeout(3000); socket.once('connect', () => finish(false)); socket.once('timeout', () => finish(false)); socket.once('error', error => finish(error.code === 'ECONNREFUSED')); });
}
export async function terminate(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') await exec('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }).catch(() => child.kill());
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
}
// ComfyUI can replace its own process: ComfyUI-Manager's Restart starts a new one and ends the one AWIW started. The new one
// keeps the same command line, so it is found by that - the same main.py and the same --port - never by the port alone.
async function comfyProcessIds(command) {
  if (process.platform !== 'win32' || !Array.isArray(command)) return [];
  const main = String(command[1] || ''), at = command.indexOf('--port'), port = at > 0 ? String(command[at + 1] || '') : '';
  if (!main || !/^\d+$/.test(port)) return [];
  const script = "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains($env:AWIW_COMFY_MAIN) -and $_.CommandLine -match ('--port ' + $env:AWIW_COMFY_PORT + '(\\s|$)') } | ForEach-Object { $_.ProcessId }";
  const { stdout } = await exec('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 20000, env: { ...process.env, AWIW_COMFY_MAIN: main, AWIW_COMFY_PORT: port } });
  return String(stdout).split(/\s+/).filter(value => /^\d+$/.test(value)).map(Number);
}
async function terminateComfyByCommand(command) {
  const ids = await comfyProcessIds(command).catch(() => []);
  for (const id of ids) await exec('taskkill', ['/PID', String(id), '/T', '/F'], { windowsHide: true, timeout: 10000 }).catch(() => {});
  return ids;
}
async function comfyQueueBusy({ host, port }) {
  const response = await fetch(comfyApiUrl('queue', `http://${host.includes(':') ? '[' + host + ']' : host}:${port}`), { signal: AbortSignal.timeout(1500), redirect: 'error' }).catch(() => null);
  const queue = response?.ok ? await response.json().catch(() => null) : null;
  return Boolean(queue?.queue_running?.length || queue?.queue_pending?.length);
}
const quote = args => args.map(arg => /\s|"/.test(arg) ? JSON.stringify(arg) : arg).join(' ');

export async function createComfyRuntime({ dir, appRoot, getEnv, startsUnlessOff = () => [], log = () => {}, isEnvironmentBusy = () => false, isClosing = () => false, beforeStart = async () => {}, startupTimeoutMs = 120000, probeIntervalMs = 700, onActivity = () => {}, stateStoreFs, spawnProcess = spawn } = {}) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  await mkdir(join(dir, 'runtime-logs'), { recursive: true });
  const stateFile = join(dir, 'runtime.json');
  let saved; try { saved = JSON.parse(await readFile(stateFile, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; saved = {}; }
  const environments = saved.environments || {}, runs = saved.runs || [], processes = new Map(), locks = new Set(), tails = new Map();
  let closed = false, closing;
  const activeCalls = new Set();
  let checkpointGuard;
  const stateStore = createAtomicStateStore({
    path: stateFile,
    initialState: { environments, runs },
    records: state => state.runs,
    onRecordCommitted: run => onActivity({ kind: 'comfy-runtime', data: run }),
    fs: { writeFile: stateStoreFs?.writeFile || writeFile, rename: async (...args) => {
      checkpointGuard?.();
      return (stateStoreFs?.rename || rename)(...args);
    } },
  });
  const leftBehind = runs.filter(run => liveStates.has(run.state) && Array.isArray(run.command)).map(run => ({ command: [...run.command], environmentId: run.environmentId }));
  const leftWorking = new Set();
  for (const run of runs) if (liveStates.has(run.state)) { run.state = 'interrupted'; run.finishedAt = new Date().toISOString(); run.error = 'AWIW stopped before this session ended. Saved output is still available.'; delete run.pid; }
  // Snapshot each checkpoint after prior writes settle. Preset candidates only
  // enter live state after commit, so another environment cannot persist a
  // failed candidate while its save is still in flight.
  let persistenceQueue = Promise.resolve();
  let committedState = structuredClone({ environments, runs });
  const persist = change => {
    const task = persistenceQueue.then(async () => {
      const preferences = change ? { ...environments, [change.environmentId]: change.preferences } : environments;
      const candidate = structuredClone({ environments: preferences, runs });
      let committed = false;
      checkpointGuard = change?.guard;
      try {
        checkpointGuard?.();
        await stateStore.save(candidate);
        committed = true;
        checkpointGuard?.();
      } catch (error) {
        checkpointGuard = undefined;
        // An environment replacement during the filesystem commit must not
        // publish the stale candidate or leave it available after restart.
        if (committed || change?.guard) {
          // A revision guard can reject the temporary file before rename.
          // Reaffirm the last valid checkpoint so flush cannot retain the
          // rejected candidate or its failed writer state across shutdown.
          try { await stateStore.save(committedState); }
          catch (recovery) { throw new AggregateError([error, recovery], 'Launcher preference rollback failed.'); }
        }
        throw error;
      } finally { checkpointGuard = undefined; }
      committedState = candidate;
      if (change) environments[change.environmentId] = change.preferences;
    });
    persistenceQueue = task.catch(() => {});
    return task;
  };
  const settings = id => {
    const preferences = environments[id] ||= { selectedPresetId: 'default', defaultPresetId: 'default', presets: [] };
    if (!Array.isArray(preferences.presets)) preferences.presets = [];
    const ids = new Set(['default', ...preferences.presets.map(item => item.id)]);
    if (!ids.has(preferences.defaultPresetId)) preferences.defaultPresetId = 'default';
    if (!ids.has(preferences.selectedPresetId)) preferences.selectedPresetId = preferences.defaultPresetId;
    return preferences;
  };
  for (const id of Object.keys(environments)) settings(id);
  const ownedOutputDirectory = env => managedComfyOutputDirectory(env, { appRoot });
  const withOwnedOutput = (env, config) => ({ ...config, outputDirectory: config.outputDirectory || ownedOutputDirectory(env) });
  async function prepareOwnedOutput(env) { const path = ownedOutputDirectory(env); if (path) await ensureRecoveryDirectory(path); }
  const allPresets = id => [{ id: 'default', name: 'ComfyUI defaults', builtin: true,
    config: { ...defaultComfyLaunchOptions(), extraModelPathsConfigs: [...(settings(id).builtinModelPathsConfigs || [])] } }, ...settings(id).presets]
    .map(item => ({ ...item, config: withOwnedOutput(getEnv(id), item.config) }));
  function includeImportedModelPaths(config, selected) {
    const directory = resolve(dir, 'launch-configs');
    const imported = (selected?.config.extraModelPathsConfigs || []).filter(path =>
      typeof path === 'string' && caseKey(dirname(resolve(path))) === caseKey(directory)
      && /^migration-models-[a-f0-9]{24}\.yaml$/.test(basename(path)));
    if (!imported.length) return config;
    return { ...config, extraModelPathsConfigs: [...new Set([...(config.extraModelPathsConfigs || []), ...imported])] };
  }
  const preset = (id, presetId) => allPresets(id).find(item => item.id === presetId);
  /** Why the ComfyUI that starts with AWIW did not, until it is started. */
  const withAppErrors = new Map();
  const latest = id => runs.findLast(item => item.environmentId === id);
  const publicRun = run => run ? copy(run) : null;
  const logFile = run => join(dir, 'runtime-logs', run.id + '.log');
  const streamFile = run => join(dir, 'runtime-logs', run.id + '.jsonl');
  async function readTail(run) {
    if (!run) return [];
    if (tails.has(run.id)) return tails.get(run.id);
    const handle = await open(streamFile(run), 'r').catch(() => null); if (!handle) return [];
    try { const info = await handle.stat(), size = Math.min(info.size, 256000), buffer = Buffer.alloc(size); await handle.read(buffer, 0, size, info.size - size); const lines = buffer.toString('utf8').split('\n'); if (info.size > size) lines.shift(); const entries = lines.filter(Boolean).flatMap(line => { try { return [JSON.parse(line)]; } catch { return []; } }).slice(-1200); tails.set(run.id, entries); return entries; } finally { await handle.close(); }
  }
  function append(run, stream, text) {
    const entry = { seq: (run.logSequence || 0) + 1, at: new Date().toISOString(), stream, text: String(text) }; run.logSequence = entry.seq;
    const tail = tails.get(run.id) || []; tail.push(entry); let chars = tail.reduce((sum, row) => sum + row.text.length, 0); while (tail.length > 1200 || chars > 160000) chars -= tail.shift().text.length; tails.set(run.id, tail);
    const runtime = processes.get(run.environmentId);
    const prior = runtime?.logWrites || Promise.resolve();
    const task = prior.then(async () => { await appendFile(streamFile(run), JSON.stringify(entry) + '\n'); await appendFile(logFile(run), `[${entry.at}] [${stream}] ${entry.text}` + (entry.text.endsWith('\n') ? '' : '\n')); }).catch(error => { run.logError = error.message; log(run.environmentId, 'comfy-runtime-log-error', error.message); });
    if (runtime) runtime.logWrites = task;
    return task;
  }
  async function snapshot(id, runId) {
    const active = processes.get(id), run = runId ? runs.find(item => item.id === runId && item.environmentId === id) : latest(id);
    if (runId && !run) throw fail(404, 'This launch session was not found.');
    const runtime = active ? { ...publicRun(active.run), owned: true } : { ...publicRun(latest(id)), state: latest(id)?.state || 'stopped', owned: false };
    return { runtime, history: runs.filter(item => item.environmentId === id).slice(-50).reverse().map(publicRun), logs: { runId: run?.id || '', path: run ? logFile(run) : '', entries: copy(await readTail(run)) } };
  }
  function selectedRun(id, runId) {
    const run = runId ? runs.find(item => item.id === runId && item.environmentId === id) : latest(id);
    if (runId && !run) throw fail(404, 'This launch session was not found.');
    return run;
  }
  function summarySnapshot(id, { runId, detail, history = true } = {}) {
    const viewed = selectedRun(id, runId), active = processes.get(id), run = active?.run || latest(id);
    const runtime = comfyRuntimeSummary(run, Boolean(active));
    return { runtime, hasError: runtime.hasError, ...(detail === 'run' ? { detail: { ...comfyRunDetail(run, viewed ? logFile(viewed) : ''), ...(withAppErrors.has(id) ? { withAppError: withAppErrors.get(id) } : {}) } } : {}), ...(history ? {
      history: runs.filter(item => item.environmentId === id).slice(-50).reverse()
        .map(item => comfyRuntimeSummary(item, active?.run.id === item.id)),
    } : {}) };
  }
  const launchResult = (env, body) => body.view === 'summary'
    ? summarySnapshot(env.id, { history: false }) : snapshot(env.id);
  function assertCurrentRun(id, runId) {
    if (runId && processes.get(id)?.run.id !== runId)
      throw fail(409, 'This launch session is no longer active. Read the current runtime before retrying.');
  }
  async function finish(runtime, code, signal, spawnError) {
    if (runtime.finished) return; runtime.finished = true; clearInterval(runtime.timer);
    const run = runtime.run; run.exitCode = code; run.signal = signal || ''; run.finishedAt = new Date().toISOString(); delete run.pid;
    run.state = run.stopRequested ? 'stopped' : 'failed';
    if (!run.stopRequested) run.error = spawnError?.message || (code === 0 ? 'ComfyUI exited before it was stopped from AWIW.' : `ComfyUI exited with code ${code ?? 'unknown'}${signal ? ' (' + signal + ')' : ''}.`);
    await append(run, 'system', run.stopRequested ? 'ComfyUI stopped.' : run.error); await runtime.logWrites;
    if (processes.get(run.environmentId) === runtime) processes.delete(run.environmentId);
    // Process cleanup must settle even when the disk cannot record its exit.
    try { await persist(); } finally { runtime.resolveDone(); }
  }
  async function waitForExit(runtime) {
    let timer;
    try {
      await Promise.race([runtime.done, new Promise((_, reject) => {
        timer = setTimeout(() => reject(fail(409, 'ComfyUI has not exited yet. Inspect its output before retrying.')), 12000);
        timer.unref?.();
      })]);
    } finally { clearTimeout(timer); }
  }
  async function start(env, body = {}) {
    if (processes.has(env.id)) throw fail(409, 'ComfyUI is already managed by AWIW. Use Restart or Stop.');
    const selected = preset(env.id, body.presetId || settings(env.id).selectedPresetId || settings(env.id).defaultPresetId);
    if (body.presetId && !selected) throw fail(404, 'The launch preset was not found.');
    await prepareOwnedOutput(env);
    const plan = await validateComfyLaunchOptions(env, withOwnedOutput(env, includeImportedModelPaths(body.config || selected?.config || defaultComfyLaunchOptions(), selected)));
    if (await portOpen(plan)) throw fail(409, 'The configured port is already in use. AWIW will not stop or take over that process.');
    const run = { id: randomUUID(), environmentId: env.id, name: env.name, state: 'starting', presetId: selected?.id || '', presetName: selected?.name || '', config: plan.config, command: plan.command, startedAt: new Date().toISOString(), readyAt: '', finishedAt: '', exitCode: null, error: '', logSequence: 0 };
    withAppErrors.delete(env.id); runs.push(run); const runtime = { run, child: null, logWrites: Promise.resolve(), probeBusy: false, finished: false }; runtime.done = new Promise(done => { runtime.resolveDone = done; }); processes.set(env.id, runtime);
    try {
      await append(run, 'system', '$ ' + quote(plan.command)); await persist();
      await beforeStart().catch(error => append(run, 'system', 'Known model hashes were not handed over: ' + error.message));
      // Windows redirected Python streams otherwise inherit the system code page,
      // while AWIW decodes the pipes as UTF-8. Keep both sides on the same encoding.
      // These settings apply only to this Comfy process and its child processes.
      const child = spawnProcess(plan.python, plan.command.slice(1), { cwd: plan.root, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: dirname(plan.python) + (process.platform === 'win32' ? ';' : ':') + (process.env.PATH || ''), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1', AWIW_NODE_DATA_DIR: resolve(dir, '..', 'node-data'), AWIW_PRESETS_DIR: resolve(dir, '..', 'model-presets') } });
      runtime.child = child; run.pid = child.pid;
      // Remember the preset used for an accepted launch, without saving one-time option edits.
      if (child.pid && selected) settings(env.id).selectedPresetId = selected.id;
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', text => { void append(run, 'stdout', text); }); child.stderr?.on('data', text => { void append(run, 'stderr', text); });
      const finishInBackground = (...args) => { void finish(runtime, ...args).catch(error => log(env.id, 'comfy-runtime-save-error', error.message)); };
      child.on('error', error => {
        // A post-spawn error can mean a failed kill rather than an exited
        // process. Only a spawn failure may finish without a close event.
        if (!child.pid) finishInBackground(null, '', error);
        else log(env.id, 'comfy-runtime-process-error', error.message);
      });
      child.once('close', (code, signal) => finishInBackground(code, signal));
      runtime.timer = setInterval(async () => {
        if (runtime.probeBusy || runtime.finished || run.stopRequested || run.readyAt) return;
        runtime.probeBusy = true;
        try {
          const response = await fetch(comfyApiUrl('system_stats', `http://${plan.host.includes(':') ? '[' + plan.host + ']' : plan.host}:${plan.port}`), { signal: AbortSignal.timeout(1500), redirect: 'error' }).catch(() => null);
          const info = response?.ok ? await response.json().catch(() => null) : null;
          if (runtime.finished || run.stopRequested) return;
          if (info && (info.system || Array.isArray(info.devices))) { run.state = 'running'; run.readyAt = new Date().toISOString(); await append(run, 'system', 'ComfyUI is ready.'); await persist(); }
          else if (Date.now() - Date.parse(run.startedAt) > startupTimeoutMs && run.state === 'starting') { run.state = 'starting-slow'; await append(run, 'system', 'Startup is taking longer than expected. The process is still alive; inspect its output below.'); await persist(); }
        } catch (error) { log(env.id, 'comfy-runtime-save-error', error.message); }
        finally { runtime.probeBusy = false; }
      }, probeIntervalMs); runtime.timer.unref?.(); await persist();
    } catch (error) {
      // A failed state write after spawn must not abandon an owned child.
      if (runtime.child?.pid) {
        run.stopRequested = true; run.state = 'stopping'; run.error = error.message;
        await terminate(runtime.child);
        // terminate() can only request an exit on some platforms. Keep
        // ownership until the child close/error callback confirms completion.
        await waitForExit(runtime);
      } else {
        await finish(runtime, null, '', error).catch(saveError => log(env.id, 'comfy-runtime-save-error', saveError.message));
      }
      await runtime.done;
      throw error;
    }
    return launchResult(env, body);
  }
  async function stop(id, summary = false) {
    const runtime = processes.get(id); if (!runtime) throw fail(409, 'AWIW does not own a running process for this environment.');
    runtime.run.stopRequested = true; runtime.run.state = 'stopping'; await append(runtime.run, 'system', 'Stop requested.');
    // Releasing an owned process must not depend on available disk space.
    await persist().catch(error => log(id, 'comfy-runtime-save-error', error.message));
    await terminate(runtime.child);
    // The process AWIW started has already ended, yet its output is still open: ComfyUI restarted itself. Stop the new one.
    if ((typeof runtime.child?.exitCode === 'number' || runtime.child?.signalCode) && !runtime.finished) {
      const ids = await terminateComfyByCommand(runtime.run.command);
      if (ids.length) await append(runtime.run, 'system', `ComfyUI had restarted itself; the new process was stopped (${ids.join(', ')}).`).catch(() => {});
    }
    await waitForExit(runtime);
    await stateStore.flush();
    return summary ? summarySnapshot(id, { history: false }) : snapshot(id);
  }
  async function options(env) {
    await prepareOwnedOutput(env);
    const prefs = copy(settings(env.id)), presets = copy(allPresets(env.id));
    const config = copy(presets.find(item => item.id === prefs.selectedPresetId)?.config || defaultComfyLaunchOptions());
    const [capabilities, modelPaths] = await Promise.all([
      inspectComfyCapabilities(env),
      inspectComfyModelPaths(env, config, { managedDirectory: join(dir, 'launch-configs') }),
    ]);
    return { config, presets, selectedPresetId: prefs.selectedPresetId, defaultPresetId: prefs.defaultPresetId, startWithApp: prefs.startWithApp ?? startsUnlessOff().includes(env.id), capabilities, modelPaths };
  }
  async function updatePreset(env, body, { createId, bounded = false, guard } = {}) {
    const prefs = copy(settings(env.id)), current = [{ id: 'default', builtin: true, config: defaultComfyLaunchOptions() }, ...prefs.presets].find(item => item.id === body.id);
    // Whether this environment's ComfyUI is started, with its default preset, when AWIW starts (see startWithApp below).
    if (body.action === 'startWithApp') { if (typeof body.value !== 'boolean') throw fail(400, 'Say whether ComfyUI starts with AWIW.'); prefs.startWithApp = body.value; }
    else if (body.action === 'save') {
      const name = String(body.name || '').trim(); if (!name || name.length > 100) throw fail(400, 'Name the preset using up to 100 characters.');
      if (body.id === 'default') throw fail(400, 'Save the built-in defaults as a new preset.');
      if (body.id && !current) throw fail(404, 'The preset was not found.');
      if (prefs.presets.some(item => item.id !== body.id && item.name.toLowerCase() === name.toLowerCase())) throw fail(409, 'A preset already uses this name.');
      const { config } = await validateComfyLaunchOptions(env, body.config || current?.config || {});
      guard?.();
      if (!body.id && prefs.presets.length >= 40) throw fail(400, 'This environment already has 40 presets.');
      const item = { id: body.id || createId || randomUUID(), name, config, updatedAt: new Date().toISOString() };
      if (current) prefs.presets.splice(prefs.presets.findIndex(row => row.id === body.id), 1, item); else prefs.presets.push(item);
      prefs.selectedPresetId = item.id;
    } else {
      if (!current) throw fail(404, 'The preset was not found.');
      if (body.action === 'select') prefs.selectedPresetId = current.id;
      else if (body.action === 'default') { prefs.defaultPresetId = current.id; prefs.selectedPresetId = current.id; }
      else if (body.action === 'delete') { if (current.builtin) throw fail(400, 'The built-in defaults cannot be deleted.'); prefs.presets = prefs.presets.filter(item => item.id !== current.id); if (prefs.selectedPresetId === current.id) prefs.selectedPresetId = prefs.defaultPresetId === current.id ? 'default' : prefs.defaultPresetId; if (prefs.defaultPresetId === current.id) prefs.defaultPresetId = 'default'; }
      else throw fail(400, 'Unknown preset action.');
    }
    await persist({ environmentId: env.id, preferences: prefs, guard });
    return bounded ? undefined : options(env);
  }
  async function importScript(env, body) {
    const path = await realpath(String(body.path || '')), base = await realpath(env.root), parent = dirname(base), rel = relative(parent, path);
    if (isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep) || !['.bat', '.cmd', '.sh'].includes(extname(path).toLowerCase())) throw fail(400, 'Choose a launch script inside this installation or its portable parent.');
    const content = await boundedText(path, 128000), lines = content.split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^(?:@?echo\s+off|rem\s|::|#|pause\b)/i.test(line));
    const launch = lines.filter(line => /(?:^|[\s\\/])main\.py(?:["']?\s|$)/i.test(line));
    if (launch.length !== 1 || /[%$`&|<>^]/.test(launch[0])) throw fail(400, 'Only one literal Python main.py command can be imported. Variables, chaining and shell expressions are not imported.');
    const tokens = parseComfyArguments(launch[0]), main = tokens.findIndex(token => /(?:^|[\\/])main\.py$/i.test(token));
    if (main < 1 || tokens.slice(0, main).some(token => token.startsWith('-') && token !== '-s' && token !== '-u')) throw fail(400, 'This script command cannot be imported safely.');
    const args = tokens.slice(main + 1), config = defaultComfyLaunchOptions(), advanced = [], warnings = ['Only literal launch arguments were imported. The script, environment variables, and Python executable were not executed or changed.'];
    const memoryModes = new Set(args.flatMap(arg => Object.entries(memoryArgs).filter(([, values]) => values.includes(arg)).map(([id]) => id)));
    // --disable-dynamic-vram is part of conserve_vram (with --lowvram) and is dynamic_off on its own.
    if (memoryModes.has('conserve_vram') || memoryModes.has('dynamic_off')) { memoryModes.delete(args.includes('--lowvram') ? 'dynamic_off' : 'conserve_vram'); if (args.includes('--lowvram')) memoryModes.add('conserve_vram'); }
    const attentionModes = new Set(args.flatMap(arg => Object.entries(attentionArgs).filter(([, values]) => values.includes(arg)).map(([id]) => id)));
    if (memoryModes.size > 1 || attentionModes.size > 1) throw fail(400, 'The script contains conflicting memory or attention options. Resolve them before importing.');
    for (let index = 0; index < args.length; index++) {
      const arg = args[index], flag = arg.split('=')[0];
      if (['--listen', '--port'].includes(flag)) { if (!arg.includes('=') && args[index + 1] && !args[index + 1].startsWith('--')) index++; warnings.push('The registered local address is retained; script ' + flag + ' was not imported.'); continue; }
      if (flag === '--disable-smart-memory') { config.disableSmartMemory = true; continue; }
      if (['--output-directory', '--models-directory', '--extra-model-paths-config'].includes(flag)) {
        const value = arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : args[++index]; if (!value || value.startsWith('--')) throw fail(400, 'The script is missing a path after ' + flag + '.');
        const resolved = isAbsolute(value) ? value : resolve(dirname(path), value);
        if (flag === '--extra-model-paths-config') { config.extraModelPathsConfigs.push(resolved); while (args[index + 1] && !args[index + 1].startsWith('--')) config.extraModelPathsConfigs.push(resolve(dirname(path), args[++index])); }
        else config[flag === '--output-directory' ? 'outputDirectory' : 'modelsDirectory'] = resolved;
        continue;
      }
      let mapped = false;
      for (const [field, mapping] of [['memory', memoryArgs], ['manager', managerArgs], ['attention', attentionArgs]]) {
        const entry = field === 'memory' && memoryModes.size === 1 && mapping[[...memoryModes][0]].includes(flag) ? [[...memoryModes][0]] : Object.entries(mapping).find(([, values]) => values.includes(flag));
        if (entry) { config[field] = entry[0]; mapped = true; break; }
      }
      if (!mapped) advanced.push(arg);
    }
    if (args.includes('--disable-manager-ui')) config.manager = 'background';
    config.advancedArguments = quote(advanced); const plan = await validateComfyLaunchOptions(env, config); return { ...plan, warnings: [...warnings, ...plan.warnings] };
  }
  async function createModelConfig(env, body) {
    return createComfyModelPathConfig(env, String(body.folder || '').trim(), { managedDirectory: join(dir, 'launch-configs') });
  }
  async function configureImportedModelPaths(env, body) {
    await prepareOwnedOutput(env);
    const prefs = copy(settings(env.id)), revision = launchPresetRevision(env, prefs);
    const selected = copy(preset(env.id, prefs.selectedPresetId));
    const guard = () => {
      const current = getEnv(env.id);
      if (!current || launchPresetRevision(current, settings(env.id)) !== revision)
        throw fail(409, 'The target Launcher settings changed during model import. Retry the import connection.');
    };
    const mapping = await createMigratedComfyModelPathConfig({ managedDirectory: join(dir, 'launch-configs'), sources: body.sources });
    guard();
    const paths = [...new Set([...(selected?.config.extraModelPathsConfigs || []), mapping.configPath])];
    const { config, ...plan } = await validateComfyLaunchOptions(env, { ...selected.config, extraModelPathsConfigs: paths });
    guard();
    const changed = JSON.stringify(selected.config.extraModelPathsConfigs || []) !== JSON.stringify(config.extraModelPathsConfigs);
    const current = processes.get(env.id)?.run;
    const alreadyLoaded = Boolean(current?.config.extraModelPathsConfigs?.includes(mapping.configPath));
    const restartRequired = !alreadyLoaded && (Boolean(current) || await portOpen(plan));
    guard();
    if (changed) {
      if (selected.builtin) prefs.builtinModelPathsConfigs = config.extraModelPathsConfigs;
      else prefs.presets.find(item => item.id === selected.id).config = config;
      await persist({ environmentId: env.id, preferences: prefs, guard });
    }
    return { ...mapping, presetId: selected.id, restartRequired, changed, automaticRestart: false };
  }
  function assertAvailable() { if (closed || isClosing()) throw fail(503, 'Launcher is closing.'); }
  const locked = (operation, { launching = false } = {}) => async (env, body) => {
    if (locks.has(env.id)) throw fail(409, 'Another Launcher action is in progress.');
    locks.add(env.id);
    try {
      const busy = launching ? isEnvironmentBusy(env.id) : false;
      if (busy) throw fail(409, `Another environment action is running${typeof busy === 'string' ? ` (${busy})` : ''}. Wait for it to finish before starting ComfyUI.`);
      return await operation(env, body);
    } finally { locks.delete(env.id); }
  };
  const presetActions = createComfyLauncherPresetActions({ preferences: settings, presets: allPresets,
    inspectCapabilities: inspectComfyCapabilities, validateOptions: validateComfyLaunchOptions, updatePreset, locked, getEnvironment: getEnv });
  const { operations, assertEnvironment } = createComfyRuntimeOperations({ getEnv, assertAvailable, activeCalls, actions: {
    ...presetActions,
    readRuntime: (env, body) => body.view === 'summary' ? summarySnapshot(env.id, body) : snapshot(env.id, body.runId),
    readRuntimeLogs: async (env, body) => {
      if (body.view !== 'summary') return (await snapshot(env.id, body.runId)).logs;
      const run = selectedRun(env.id, body.runId);
      return comfyRuntimeLogPage({ environmentId: env.id, run, entries: await readTail(run), after: body.after, limit: body.limit });
    },
    openRuntimeLog: async (env, body) => {
      const run = runs.find(item => item.environmentId === env.id && item.id === body.runId) || (!body.runId ? latest(env.id) : null);
      if (!run) throw fail(404, 'No launch output is available.');
      await processes.get(env.id)?.logWrites;
      return { handle: await open(logFile(run), 'r'), mime: 'text/plain; charset=utf-8', downloadName: `comfy-${run.id}.log` };
    },
    readLaunchOptions: (env, body) => body.view === 'summary'
      ? comfyPresetSummary(settings(env.id), allPresets(env.id)) : options(env),
    startRuntime: locked(start, { launching: true }),
    stopRuntime: locked(async (env, body) => {
      assertCurrentRun(env.id, body.runId);
      return stop(env.id, body.view === 'summary');
    }),
    restartRuntime: locked(async (env, body) => {
      if (!processes.has(env.id)) throw fail(409, 'Only a ComfyUI session started by AWIW can be restarted.');
      assertCurrentRun(env.id, body.runId);
      const current = processes.get(env.id).run, previous = copy(current.config);
      if (body.view === 'summary' && !preset(env.id, current.presetId))
        throw fail(409, 'The active launch preset is no longer available. Save or choose a preset before restarting.');
      await prepareOwnedOutput(env);
      const next = withOwnedOutput(env, includeImportedModelPaths(body.config || previous, preset(env.id, body.presetId || settings(env.id).selectedPresetId)));
      await validateComfyLaunchOptions(env, next);
      await stop(env.id, true);
      return start(env, { ...body, ...(body.view === 'summary' ? { presetId: current.presetId } : {}), config: next });
    }, { launching: true }),
    previewLaunchOptions: locked((env, body) => validateComfyLaunchOptions(env, body.config)),
    updateLaunchPreset: locked(updatePreset),
    importLaunchScript: locked(importScript),
    createModelPathConfig: locked(createModelConfig),
    configureImportedModelPaths: locked(configureImportedModelPaths),
  } });
  const browserHandle = createComfyRuntimeHttpHandler({ operations, assertAvailable, assertEnvironment });
  const presetHandle = createComfyLauncherPresetHttpHandler({ operations, assertAvailable, assertEnvironment });
  const handle = request => /\/launch-options\/mcp\/presets(?:\/|$)/.test(request.path)
    ? presetHandle(request) : browserHandle(request);
  async function shutdown() {
    // An accepted launch may still be validating or persisting before spawn.
    // Drain it before collecting owned processes so none can appear afterward.
    await Promise.allSettled([...activeCalls]);
    const results = await Promise.allSettled([...processes.keys()].map(id => stop(id, true)));
    const errors = results.filter(result => result.status === 'rejected').map(result => result.reason);
    await persistenceQueue;
    try { await stateStore.flush(); } catch (error) { if (!errors.includes(error)) errors.push(error); }
    for (const error of errors) log(null, 'comfy-runtime-close-error', `ComfyUI could not be closed: ${error?.message || error}`);
    if (errors.length) throw new AggregateError(errors, 'ComfyUI runtime cleanup failed.');
  }
  function close() {
    if (!closing) { closed = true; closing = shutdown(); }
    return closing;
  }
  // A ComfyUI that AWIW itself started and could not stop before it closed is stopped now, so it can be started and stopped from
  // AWIW again. One that is still working through its queue is left alone.
  for (const { command, environmentId } of leftBehind) {
    const at = command.indexOf('--port'), listen = command.indexOf('--listen'), target = { host: String(listen > 0 ? command[listen + 1] : '127.0.0.1'), port: Number(at > 0 ? command[at + 1] : 0) };
    if (!target.port || !(await portOpen(target))) continue;
    if (await comfyQueueBusy(target)) { leftWorking.add(environmentId); log(null, 'comfy-runtime-leftover-busy', `A ComfyUI left running by an earlier AWIW session is still working (port ${target.port}); it was left as it is.`); continue; }
    const ids = await terminateComfyByCommand(command);
    if (ids.length) log(null, 'comfy-runtime-leftover-stopped', `A ComfyUI left running by an earlier AWIW session was stopped (port ${target.port}; ${ids.join(', ')}).`);
  }
  await persist();
  // When AWIW starts: each environment set to start with it (AWIW's own ComfyUI unless switched off), not already running, is started with the preset it was last started
  // with (its default when it never was) — as if Start had been pressed there. One that cannot start (its port taken by a ComfyUI
  // started elsewhere, say) is left as it is.
  async function startWithApp() { const started = [];
    for (const id of new Set([...startsUnlessOff(), ...Object.keys(environments)])) { const prefs = settings(id);
      if (!(prefs.startWithApp ?? startsUnlessOff().includes(id)) || processes.has(id) || locks.has(id) || closed) continue;
      try { const env = await getEnv(id); if (!env) continue; await operations.startRuntime({ environmentId: id, presetId: prefs.selectedPresetId || prefs.defaultPresetId || 'default' }); started.push(id); log(id, 'comfy-runtime-start-with-app', `ComfyUI started with AWIW: ${env.name || id}`); }
      catch (error) { withAppErrors.set(id, error?.message || String(error)); log(id, 'comfy-runtime-start-with-app-error', `ComfyUI did not start with AWIW (${id}): ${error?.message || error}`); } }
    return started; }
  return { activityRuns:()=>runs.map(publicRun), handle, operations, startWithApp, relocate: async (id, moved) => { if (environments[id]) await persist({ environmentId: id, preferences: moved(environments[id]) }); }, leftWorking: id => leftWorking.has(id), isActive: id => processes.has(id) || locks.has(id),
    // True when any launch preset of this ComfyUI saves results somewhere other than its default folder.
    hasCustomOutputDirectory: id => { const own = ownedOutputDirectory(getEnv(id)); return !own || allPresets(id).some(item => resolve(item.config.outputDirectory).toLowerCase() !== resolve(own).toLowerCase()); },
    modelHubConfig(id) {
      const active = processes.get(id)?.run;
      const prefs = settings(id);
      return copy(active?.config || preset(id, prefs.selectedPresetId)?.config || defaultComfyLaunchOptions());
    },
    modelHubContext(id) {
      const active = processes.get(id)?.run;
      const selected = preset(id, active?.presetId || settings(id).selectedPresetId);
      return { configSource: active ? 'running' : 'preset', presetName: selected?.name || '' };
    },
    activity(id) {
      const current = processes.get(id)?.run;
      return { state: current?.state || (locks.has(id) ? 'starting' : latest(id)?.state || 'stopped'), owned: Boolean(current), pid: current?.pid || null };
    },
    close };
}
