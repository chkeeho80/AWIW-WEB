import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, readFile, writeFile, rename, appendFile, realpath, stat, open } from 'node:fs/promises';
import { join, resolve, dirname, relative, isAbsolute, sep, extname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { createConnection } from 'node:net';
import { createComfyModelPathConfig, inspectComfyModelPaths } from './comfy-model-paths.mjs';

const exec = promisify(execFile);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const copy = value => structuredClone(value);
const liveStates = new Set(['starting', 'starting-slow', 'running', 'stopping']);
const memoryArgs = { automatic: [], normal_vram: ['--normalvram'], high_vram: ['--highvram'], conserve_vram: ['--disable-dynamic-vram', '--lowvram'], no_vram: ['--novram'], cpu: ['--cpu'], gpu_only: ['--gpu-only'] };
const managerArgs = { disabled: [], enabled: ['--enable-manager'], background: ['--enable-manager', '--disable-manager-ui'], legacy: ['--enable-manager-legacy-ui'] };
const attentionArgs = { automatic: [], sage: ['--use-sage-attention'], flash: ['--use-flash-attention'], pytorch: ['--use-pytorch-cross-attention'], split: ['--use-split-cross-attention'], quad: ['--use-quad-cross-attention'], ck: ['--use-ck-attention'] };
const reserved = new Set(['--listen', '--port', '--output-directory', '--models-directory', '--extra-model-paths-config', '--disable-smart-memory', ...Object.values(memoryArgs).flat(), ...Object.values(managerArgs).flat(), ...Object.values(attentionArgs).flat()]);
export const defaultComfyLaunchOptions = () => ({ memory: 'automatic', manager: 'disabled', attention: 'automatic', disableSmartMemory: false, outputDirectory: '', modelsDirectory: '', extraModelPathsConfigs: [], advancedArguments: '' });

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

export async function inspectComfyCapabilities(env) {
  const file = join(env.root || '', 'comfy', 'cli_args.py'); let text = '', error = '';
  try { text = await boundedText(file); } catch (failure) { error = failure.code === 'ENOENT' ? 'The installed ComfyUI option catalog was not found.' : failure.message; }
  // Read literal add_argument declarations only; never import or execute ComfyUI.
  const flags = new Set();
  for (const match of text.matchAll(/\.add_argument\s*\(\s*((?:["'][^"'\r\n]+["']\s*,?\s*)+)/g)) for (const quoted of match[1].matchAll(/["'](--[a-zA-Z0-9][a-zA-Z0-9-]*)["']/g)) flags.add(quoted[1]);
  const supported = mapping => Object.entries(mapping).map(([id, args]) => ({ id, flags: args, available: args.every(flag => flags.has(flag)), missing: args.filter(flag => !flags.has(flag)) }));
  return { known: flags.size > 0, source: file, flags: [...flags].sort(), memory: supported(memoryArgs), manager: supported(managerArgs), attention: supported(attentionArgs), error, dependencyCheck: 'not-performed' };
}

export async function validateComfyLaunchOptions(env, value = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(400, 'Choose valid launch options.');
  const config = { ...defaultComfyLaunchOptions(), ...value }, installed = await installation(env), capabilities = await inspectComfyCapabilities(env);
  for (const [field, mapping] of [['memory', memoryArgs], ['manager', managerArgs], ['attention', attentionArgs]]) if (!Object.hasOwn(mapping, config[field])) throw fail(400, 'Unknown ' + field + ' option.');
  if (config.memory === 'cpu' && ['sage', 'flash', 'ck'].includes(config.attention)) throw fail(400, 'This attention backend cannot be used with CPU mode.');
  const args = [...memoryArgs[config.memory], ...managerArgs[config.manager], ...attentionArgs[config.attention]];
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
async function terminate(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') await exec('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }).catch(() => child.kill());
  else { try { process.kill(-child.pid, 'SIGTERM'); } catch { child.kill('SIGTERM'); } }
}
const quote = args => args.map(arg => /\s|"/.test(arg) ? JSON.stringify(arg) : arg).join(' ');

export async function createComfyRuntime({ dir, getEnv, log = () => {}, isEnvironmentBusy = () => false, startupTimeoutMs = 120000, probeIntervalMs = 700, onActivity = () => {} } = {}) {
  const activityObserver=onActivity;onActivity=event=>{try{activityObserver(event);}catch{ /* Logging cannot block the operation. */ }};
  await mkdir(join(dir, 'runtime-logs'), { recursive: true });
  const stateFile = join(dir, 'runtime.json');
  let saved; try { saved = JSON.parse(await readFile(stateFile, 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; saved = {}; }
  const environments = saved.environments || {}, runs = saved.runs || [], processes = new Map(), locks = new Set(), tails = new Map();
  let writes = Promise.resolve(), closed = false;
  for (const run of runs) if (liveStates.has(run.state)) { run.state = 'interrupted'; run.finishedAt = new Date().toISOString(); run.error = 'AWIW stopped before this session ended. Saved output is still available.'; delete run.pid; }
  const persist = () => { const json = JSON.stringify({ environments, runs }, null, 2); const write = writes.catch(() => {}).then(async () => { await writeFile(stateFile + '.tmp', json); await rename(stateFile + '.tmp', stateFile); for(const run of JSON.parse(json).runs)onActivity({kind:'comfy-runtime',data:run}); }); writes = write; return write; };
  const settings = id => {
    const preferences = environments[id] ||= { selectedPresetId: 'default', defaultPresetId: 'default', presets: [] };
    if (!Array.isArray(preferences.presets)) preferences.presets = [];
    const ids = new Set(['default', ...preferences.presets.map(item => item.id)]);
    if (!ids.has(preferences.defaultPresetId)) preferences.defaultPresetId = 'default';
    if (!ids.has(preferences.selectedPresetId)) preferences.selectedPresetId = preferences.defaultPresetId;
    return preferences;
  };
  for (const id of Object.keys(environments)) settings(id);
  const allPresets = id => [{ id: 'default', name: 'ComfyUI defaults', builtin: true, config: defaultComfyLaunchOptions() }, ...settings(id).presets];
  const preset = (id, presetId) => allPresets(id).find(item => item.id === presetId);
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
  async function finish(runtime, code, signal, spawnError) {
    if (runtime.finished) return; runtime.finished = true; clearInterval(runtime.timer);
    const run = runtime.run; run.exitCode = code; run.signal = signal || ''; run.finishedAt = new Date().toISOString(); delete run.pid;
    run.state = run.stopRequested ? 'stopped' : 'failed';
    if (!run.stopRequested) run.error = spawnError?.message || (code === 0 ? 'ComfyUI exited before it was stopped from AWIW.' : `ComfyUI exited with code ${code ?? 'unknown'}${signal ? ' (' + signal + ')' : ''}.`);
    await append(run, 'system', run.stopRequested ? 'ComfyUI stopped.' : run.error); await runtime.logWrites;
    if (processes.get(run.environmentId) === runtime) processes.delete(run.environmentId);
    await persist(); runtime.resolveDone();
  }
  async function start(env, body = {}) {
    if (closed) throw fail(503, 'Launcher is closing.');
    if (processes.has(env.id)) throw fail(409, 'ComfyUI is already managed by AWIW. Use Restart or Stop.');
    const selected = preset(env.id, body.presetId || settings(env.id).selectedPresetId || settings(env.id).defaultPresetId);
    if (body.presetId && !selected) throw fail(404, 'The launch preset was not found.');
    const plan = await validateComfyLaunchOptions(env, body.config || selected?.config || defaultComfyLaunchOptions());
    if (await portOpen(plan)) throw fail(409, 'The configured port is already in use. AWIW will not stop or take over that process.');
    const run = { id: randomUUID(), environmentId: env.id, name: env.name, state: 'starting', presetId: selected?.id || '', presetName: selected?.name || '', config: plan.config, command: plan.command, startedAt: new Date().toISOString(), readyAt: '', finishedAt: '', exitCode: null, error: '', logSequence: 0 };
    runs.push(run); const runtime = { run, child: null, logWrites: Promise.resolve(), probeBusy: false, finished: false }; runtime.done = new Promise(done => { runtime.resolveDone = done; }); processes.set(env.id, runtime);
    await append(run, 'system', '$ ' + quote(plan.command)); await persist();
    try {
      // Windows redirected Python streams otherwise inherit the system code page,
      // while AWIW decodes the pipes as UTF-8. Keep both sides on the same encoding.
      // These settings apply only to this Comfy process and its child processes.
      const child = spawn(plan.python, plan.command.slice(1), { cwd: plan.root, shell: false, windowsHide: true, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PATH: dirname(plan.python) + (process.platform === 'win32' ? ';' : ':') + (process.env.PATH || ''), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' } });
      runtime.child = child; run.pid = child.pid;
      // Remember the preset used for an accepted launch, without saving one-time option edits.
      if (child.pid && selected) settings(env.id).selectedPresetId = selected.id;
      child.stdout?.setEncoding('utf8'); child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', text => { void append(run, 'stdout', text); }); child.stderr?.on('data', text => { void append(run, 'stderr', text); });
      child.once('error', error => { void finish(runtime, null, '', error); }); child.once('close', (code, signal) => { void finish(runtime, code, signal); });
      runtime.timer = setInterval(async () => {
        if (runtime.probeBusy || runtime.finished || run.stopRequested || run.readyAt) return;
        runtime.probeBusy = true;
        try {
          const response = await fetch(`http://${plan.host.includes(':') ? '[' + plan.host + ']' : plan.host}:${plan.port}/system_stats`, { signal: AbortSignal.timeout(1500), redirect: 'error' }).catch(() => null);
          const info = response?.ok ? await response.json().catch(() => null) : null;
          if (runtime.finished || run.stopRequested) return;
          if (info && (info.system || Array.isArray(info.devices))) { run.state = 'running'; run.readyAt = new Date().toISOString(); await append(run, 'system', 'ComfyUI is ready.'); await persist(); }
          else if (Date.now() - Date.parse(run.startedAt) > startupTimeoutMs && run.state === 'starting') { run.state = 'starting-slow'; await append(run, 'system', 'Startup is taking longer than expected. The process is still alive; inspect its output below.'); await persist(); }
        } finally { runtime.probeBusy = false; }
      }, probeIntervalMs); runtime.timer.unref?.(); await persist();
    } catch (error) { await finish(runtime, null, '', error); }
    return snapshot(env.id);
  }
  async function stop(id) {
    const runtime = processes.get(id); if (!runtime) throw fail(409, 'AWIW does not own a running process for this environment.');
    runtime.run.stopRequested = true; runtime.run.state = 'stopping'; await append(runtime.run, 'system', 'Stop requested.'); await persist(); await terminate(runtime.child);
    await Promise.race([runtime.done, new Promise((_, reject) => { const timer = setTimeout(() => reject(fail(409, 'ComfyUI has not exited yet. Inspect its output before retrying.')), 12000); timer.unref?.(); runtime.done.finally(() => clearTimeout(timer)); })]); return snapshot(id);
  }
  async function options(env) {
    const prefs = settings(env.id), config = copy(preset(env.id, prefs.selectedPresetId)?.config || defaultComfyLaunchOptions());
    const [capabilities, modelPaths] = await Promise.all([
      inspectComfyCapabilities(env),
      inspectComfyModelPaths(env, config, { managedDirectory: join(dir, 'launch-configs') }),
    ]);
    return { config, presets: copy(allPresets(env.id)), selectedPresetId: prefs.selectedPresetId, defaultPresetId: prefs.defaultPresetId, capabilities, modelPaths };
  }
  async function updatePreset(env, body) {
    const prefs = settings(env.id), current = preset(env.id, body.id);
    if (body.action === 'save') {
      const name = String(body.name || '').trim(); if (!name || name.length > 100) throw fail(400, 'Name the preset using up to 100 characters.');
      if (body.id === 'default') throw fail(400, 'Save the built-in defaults as a new preset.');
      if (body.id && !current) throw fail(404, 'The preset was not found.');
      if (prefs.presets.some(item => item.id !== body.id && item.name.toLowerCase() === name.toLowerCase())) throw fail(409, 'A preset already uses this name.');
      const { config } = await validateComfyLaunchOptions(env, body.config || current?.config || {});
      if (!body.id && prefs.presets.length >= 40) throw fail(400, 'This environment already has 40 presets.');
      const item = { id: body.id || randomUUID(), name, config, updatedAt: new Date().toISOString() };
      if (current) prefs.presets.splice(prefs.presets.findIndex(row => row.id === body.id), 1, item); else prefs.presets.push(item);
      prefs.selectedPresetId = item.id;
    } else {
      if (!current) throw fail(404, 'The preset was not found.');
      if (body.action === 'select') prefs.selectedPresetId = current.id;
      else if (body.action === 'default') { prefs.defaultPresetId = current.id; prefs.selectedPresetId = current.id; }
      else if (body.action === 'delete') { if (current.builtin) throw fail(400, 'The built-in defaults cannot be deleted.'); prefs.presets = prefs.presets.filter(item => item.id !== current.id); if (prefs.selectedPresetId === current.id) prefs.selectedPresetId = prefs.defaultPresetId === current.id ? 'default' : prefs.defaultPresetId; if (prefs.defaultPresetId === current.id) prefs.defaultPresetId = 'default'; }
      else throw fail(400, 'Unknown preset action.');
    }
    await persist(); return options(env);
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
        const entry = Object.entries(mapping).find(([, values]) => values.includes(flag));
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
  async function handle({ method, path, body = {}, query = new URLSearchParams() }) {
    const match = path.match(/^\/api\/comfy\/environments\/([^/]+)\/(runtime(?:\/(?:start|restart|stop|logs|log-file))?|launch-options(?:\/(?:preview|presets|import-script|model-paths))?)$/);
    if (!match) return null;
    const env = getEnv(decodeURIComponent(match[1])); if (!env) throw fail(404, 'The ComfyUI environment was not found.'); const action = match[2];
    const runId = body?.runId || query?.get?.('runId') || query?.runId || '';
    if (method === 'GET' && action === 'runtime') return { data: await snapshot(env.id, runId) };
    if ((method === 'GET' || method === 'POST') && action === 'runtime/logs') return { data: (await snapshot(env.id, runId)).logs };
    if (method === 'GET' && action === 'runtime/log-file') { const run = runs.find(item => item.environmentId === env.id && item.id === runId) || (!runId ? latest(env.id) : null); if (!run) throw fail(404, 'No launch output is available.'); await processes.get(env.id)?.logWrites; return { file: { handle: await open(logFile(run), 'r'), mime: 'text/plain; charset=utf-8', downloadName: `comfy-${run.id}.log` } }; }
    if (method === 'GET' && action === 'launch-options') return { data: await options(env) };
    if (method !== 'POST') throw fail(405, 'Unsupported Launcher method.');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw fail(400, 'Provide a Launcher request object.');
    if (locks.has(env.id)) throw fail(409, 'Another Launcher action is in progress.'); locks.add(env.id);
    try {
      if (['runtime/start', 'runtime/restart'].includes(action) && isEnvironmentBusy(env.id)) throw fail(409, 'Another environment action is running. Wait for it to finish before starting ComfyUI.');
      if (action === 'runtime/start') return { status: 202, data: await start(env, body) };
      if (action === 'runtime/stop') return { data: await stop(env.id) };
      if (action === 'runtime/restart') { if (!processes.has(env.id)) throw fail(409, 'Only a ComfyUI session started by AWIW can be restarted.'); const previous = copy(processes.get(env.id).run.config); await validateComfyLaunchOptions(env, body.config || previous); await stop(env.id); return { status: 202, data: await start(env, { ...body, config: body.config || previous }) }; }
      if (action === 'launch-options/preview') return { data: await validateComfyLaunchOptions(env, body.config) };
      if (action === 'launch-options/presets') return { data: await updatePreset(env, body) };
      if (action === 'launch-options/import-script') return { data: await importScript(env, body) };
      if (action === 'launch-options/model-paths') return { data: await createModelConfig(env, body) };
      throw fail(405, 'Unsupported Launcher action.');
    } finally { locks.delete(env.id); }
  }
  await persist();
  return { activityRuns:()=>runs.map(publicRun), handle, isActive: id => processes.has(id) || locks.has(id),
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
    async close() { closed = true; await Promise.allSettled([...processes.keys()].map(id => stop(id))); await writes; } };
}
