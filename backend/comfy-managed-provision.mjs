import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createHash, randomUUID } from 'node:crypto';
import { folderUsage } from './storage-cleanup.mjs';
import { mkdir, open, lstat, readdir, readFile, writeFile, rename, rm, unlink, statfs } from 'node:fs/promises';
import { basename, join, dirname, sep } from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { validateManagedSoftware } from './comfy-managed-release.mjs';
import { createManagedSageProvision } from './comfy-managed-sage.mjs';
import { createManagedVcRuntime } from './comfy-managed-vc-runtime.mjs';
import { hashFile } from './file-digest.mjs';
import { managedFailureNextAction, managedUnknownFailure, managedDefaultNextAction } from '../shared/comfy-managed-codes.js';
import { installAceEditNodes, ACE_EDIT_PROFILE } from './comfy-ace-edit-install.mjs';
import { fail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { comfyApiUrl } from './comfy-transport.mjs';

const exec = promisify(execFile);
const processGuardSource = fileURLToPath(new URL('../resources/comfy-managed-process.ps1', import.meta.url));
export const MANAGED_COMFY_PROFILE = Object.freeze({
  comfyVersion: '0.38.0', comfyTag: 'v0.38.0', comfyCommit: '6b747c0428c343e1417219641db93a4fb7cb69ae',
  repository: 'https://github.com/Comfy-Org/ComfyUI.git',
  pythonVersion: '3.13.16', torchVersion: '2.11.0', torchvisionVersion: '0.26.0', torchaudioVersion: '2.11.0',
  git: { url: 'https://github.com/git-for-windows/git/releases/download/v2.56.0.windows.1/MinGit-2.56.0-64-bit.zip',
    sha256: '064b440ff870ed5198527e8f3a92cdf5bd2fd0fedf5e718af95e3fdaddeff718', bytes: 39602073 },
  python: { url: 'https://github.com/astral-sh/python-build-standalone/releases/download/20261003/cpython-3.13.16%2B20261003-x86_64-pc-windows-msvc-install_only.tar.gz',
    sha256: '5e100ee3d592ff500f4408a624f054d202e32d9dba8a12b2226bef81083fd778' },
});
export const MANAGED_AWIW_NODES = ['ModelStudio', 'LoRAStudio', 'PromptEncoder', 'EmptyLatentStudio', 'SamplerStudio', 'VAEDecodeStudio', 'ImagePreview', 'GenerationArchive', 'SeedMemory'].map(name => 'Anythingwhatiwant_' + name);
export const MANAGED_ACE_EDIT_NODES = ['AWIWACEStep15RepaintTextEncode', 'AWIWACEStep15EditBridge', 'AWIWACEStep15SpliceAudio'];
const flags = ['-c', 'core.autocrlf=false', '-c', 'protocol.file.allow=never'];
const present = path => lstat(path).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
const canceled = control => { if (control.signal.aborted) throw fail(409, 'Installation canceled.'); };

export const managedInstallMinimumFreeBytes = profile => (profile === 'cpu' ? 8 : 20) * 1024 ** 3;

// A storage reading is a dated observation, not a download-size estimate or a
// promise that generation models will fit. Failure to read it is never hidden.
// An installation that goes on needs only what is not there yet.
export async function inspectManagedInstallStorage(target, profile, { statfsImpl = statfs, now = Date.now, resuming = false } = {}) {
  const result = { target, profile, minimumFreeBytes: managedInstallMinimumFreeBytes(profile), freeBytes: null,
    checkedPath: null, checkedAt: new Date(now()).toISOString(), status: 'unavailable',
    scope: 'execution-environment-only', modelsIncluded: false };
  try {
    let parent = target;
    while (!await present(parent)) { const next = dirname(parent); if (next === parent) return result; parent = next; }
    const disk = await statfsImpl(parent, { bigint: true });
    const freeBytes = Number(disk.bavail * disk.bsize);
    if (!Number.isSafeInteger(freeBytes) || freeBytes < 0) return result;
    const held = resuming && parent === target ? (await folderUsage(target))?.bytes || 0 : 0;
    return { ...result, minimumFreeBytes: Math.max(result.minimumFreeBytes - held, 2 * 1024 ** 3), checkedPath: parent, freeBytes, status: 'measured' };
  } catch (error) { return { ...result, issue: ['EACCES', 'EPERM'].includes(error.code) ? 'permission-denied' : 'storage-unavailable' }; }
}

// The code → next-action table is shared with the setup screen (shared/comfy-managed-codes.js).
export function managedInstallFailure(error, stage) {
  let code = error?.code;
  if (!Object.hasOwn(managedFailureNextAction, code) && ['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT'].includes(error?.cause?.code)) code = 'managed-install-network';
  if (['EACCES', 'EPERM'].includes(code)) code = 'managed-install-permission';
  else if (code === 'ENOSPC') code = 'managed-install-disk-space';
  else if (['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT'].includes(code)) code = 'managed-install-network';
  else if (code === 'ENOENT' && error?.spawnargs) code = 'managed-install-tool-missing';
  if (code === 'managed-install-command' && stage === 'dependencies') code = 'managed-install-dependencies';
  if (!Object.hasOwn(managedFailureNextAction, code)) code = managedUnknownFailure;
  return { code, nextAction: managedFailureNextAction[code] || managedDefaultNextAction, retryable: !['managed-install-vc-runtime-running', 'managed-install-vc-runtime-unknown'].includes(code) };
}

async function plainTree(path) {
  const info = await present(path); if (!info) return;
  if (info.isSymbolicLink()) throw fail(409, 'The managed installation contains a linked path.');
  if (info.isDirectory()) for (const item of await readdir(path)) await plainTree(join(path, item));
  else if (!info.isFile()) throw fail(409, 'The managed installation contains an unsupported file.');
}
async function terminate(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === 'win32') await exec('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 }).catch(() => child.kill());
  else child.kill('SIGTERM');
}
function spawnManaged(job, file, args, cwd, { systemInstaller = false } = {}) {
  // A shared Windows installer must outlive an observation timeout. Every
  // ordinary app-owned tool remains in the existing kill-on-close Job Object.
  const supervised = process.platform === 'win32' && job.processGuard && !systemInstaller;
  const executable = supervised ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : file;
  const parameters = supervised ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', job.processGuard,
    '-Payload', Buffer.from(JSON.stringify({ executable: file, args, cwd }), 'utf8').toString('base64')] : args;
  const child = spawn(executable, parameters, { cwd, shell: false, windowsHide: true, stdio: [supervised ? 'pipe' : 'ignore', 'pipe', 'pipe'],
    env: { ...process.env, PATH: [job.git ? dirname(job.git) : '', dirname(file), process.env.PATH].filter(Boolean).join(sep === '\\' ? ';' : ':'),
      GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(job.target, 'tools', 'empty-git-config'),
      ...(job.nodeDataDir ? { AWIW_NODE_DATA_DIR: job.nodeDataDir } : {}),
      PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', PIP_DISABLE_PIP_VERSION_CHECK: '1' } });
  child.stdin?.on('error', () => {});
  return child;
}
function command(job, control, file, args, cwd, { timeout = 30 * 60_000, capture = false, logOutput = true, failureCode = 'managed-install-command', systemInstaller = false, onLine } = {}) {
  canceled(control);
  control.append(`$ ${[file, ...args].map(value => /\s/.test(value) ? JSON.stringify(value) : value).join(' ')}\n`);
  return new Promise((resolve, reject) => {
    const child = spawnManaged(job, file, args, cwd, { systemInstaller });
    control.setPid(child.pid);
    let output = '', line = '', spawnError, timedOut = false, overflow = false;
    const abort = () => { if (systemInstaller) child.kill(); else void terminate(child); };
    control.signal.addEventListener('abort', abort, { once: true });
    // Stopped when nothing is heard for that long, not when it takes long: a slow line still finishes.
    const late = () => { timedOut = true; abort(); }; let timer = setTimeout(late, timeout);
    for (const stream of [child.stdout, child.stderr]) {
      stream.setEncoding('utf8'); stream.on('data', text => {
        if (!timedOut) { clearTimeout(timer); timer = setTimeout(late, timeout); }
        if (onLine && stream === child.stdout) {
          const lines = (line + text).split('\n'); line = lines.pop();
          text = lines.filter(value => !onLine(value.trim())).map(value => value + '\n').join('');
        }
        if (logOutput) control.append(text);
        if (capture) {
          if (output.length + text.length > 4 * 1024 ** 2) { overflow = true; abort(); }
          else output += text;
        }
      });
    }
    child.on('error', error => { spawnError = error; });
    child.on('close', (code, signal) => {
      clearTimeout(timer); control.signal.removeEventListener('abort', abort); control.setPid(null);
      if (control.signal.aborted) reject(fail(409, 'Installation canceled.', 'managed-install-canceled'));
      else if (spawnError) reject(spawnError);
      else if (timedOut) reject(fail(504, 'The installation command timed out. Resume to continue.', 'managed-install-timeout'));
      else if (overflow) reject(fail(413, 'The installation command produced too much validation output.'));
      else if (code !== 0 || signal) reject(Object.assign(fail(409, 'Installation command failed. Check the recorded output.', failureCode), { diagnostic: capture ? output.slice(-12000) : '' }));
      else resolve(output.trim());
    });
  });
}

// How much of the packages has arrived. pip tells the bytes of one file at a time, so the whole is what the resolved plan
// says will come, asked of the same servers. Unknown sizes mean no number at all, never a guessed one.
export async function managedPackageProgress(planPath, control, fetchImpl = fetch) {
  const key = name => name.toLowerCase().replace(/[-_.]+/g, '-'), sizes = new Map();
  try {
    const { install } = JSON.parse(await readFile(planPath, 'utf8'));
    await Promise.all(install.map(async item => {
      const response = await fetchImpl(item.download_info.url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.any([control.signal, AbortSignal.timeout(15000)]) });
      const size = Number(response.headers.get('content-length'));
      if (!response.ok || !Number.isSafeInteger(size) || size <= 0) throw new Error('unknown size');
      sizes.set(key(item.metadata.name), size);
    }));
  } catch { sizes.clear(); }
  const totalBytes = [...sizes.values()].reduce((sum, size) => sum + size, 0) || null, counted = new Set();
  let done = 0, current = '', part = 0, size = 0;
  const show = phase => { try { control.setProgress?.({ component: 'torch', phase, receivedBytes: totalBytes ? Math.min(totalBytes, done + part) : 0, totalBytes }); } catch { /* Rendering is optional. */ } };
  const finish = () => { if (current && !counted.has(current)) { counted.add(current); done += sizes.get(current) ?? size; } current = ''; part = size = 0; };
  // Returns true for the lines that are only progress and do not belong in the log.
  return line => {
    const bytes = /^Progress (\d+) of (\d+)$/.exec(line);
    if (bytes) { if (!counted.has(current)) part = Number(bytes[1]); size = Number(bytes[2]); show('downloading'); return true; }
    const file = /^(?:Downloading|Resuming download|Using cached) (\S+)/.exec(line)?.[1], ready = /^Requirement already satisfied: ([\w.-]+)/.exec(line)?.[1];
    if (file && !file.endsWith('.metadata')) { finish(); current = key(file.split('/').at(-1).split('-')[0]); show('downloading'); }
    else if (ready) { finish(); current = sizes.has(key(ready)) ? key(ready) : ''; finish(); }
    else if (line.startsWith('Installing collected packages')) { finish(); show('installing'); }
    return false;
  };
}

// A partial transfer is retained for a range retry. Only verified archives are
// extracted; mismatches are quarantined rather than accepted as executables.
export async function downloadManagedArchive(asset, destination, control, fetchImpl = fetch) {
  const component = /(?:^|[\\/])mingit\.zip$/.test(destination) ? 'git' : /(?:^|[\\/])python\.tar\.gz$/.test(destination) ? 'python' : 'accelerators';
  const progress = (phase, receivedBytes = 0, totalBytes = null) => {
    try { control.setProgress?.({ component, phase, receivedBytes, totalBytes }); } catch { /* Rendering is optional. */ }
  };
  progress('checking');
  await control.guard(); await mkdir(dirname(destination), { recursive: true });
  const ready = await present(destination);
  if (ready) {
    if (!ready.isFile() || ready.isSymbolicLink()) throw fail(409, 'The download cache was redirected.');
    if (await hashFile(destination) === asset.sha256) return destination;
    await rename(destination, destination + '.invalid-' + randomUUID());
  }
  const partial = destination + '.part', info = await present(partial);
  if (info && (!info.isFile() || info.isSymbolicLink())) throw fail(409, 'The partial download was redirected.');
  const offset = info?.size || 0;
  if (info && (!asset.bytes || offset === asset.bytes) && await hashFile(partial) === asset.sha256) {
    await replaceAtomicFile(partial, destination); return destination;
  }
  let response;
  try { response = await fetchImpl(asset.url, { signal: AbortSignal.any([control.signal, AbortSignal.timeout(30 * 60_000)]), headers: offset ? { Range: `bytes=${offset}-` } : {}, redirect: 'follow' }); }
  catch (error) {
    if (control.signal.aborted) throw error;
    const cause = error.cause?.code || error.code;
    if (['ECONNRESET', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT'].includes(cause) || error.name === 'TimeoutError')
      throw fail(502, 'The runtime download could not reach its source. Check the connection and resume.', 'managed-install-network');
    throw error;
  }
  if (!response.ok || !response.body) throw fail(502, `Runtime download failed (${response.status}).`, 'managed-install-download-response');
  const range = response.headers.get('content-range');
  const append = response.status === 206 && range?.startsWith(`bytes ${offset}-`);
  if (response.status === 206 && !append) throw fail(502, 'The download server returned an unexpected range.', 'managed-install-integrity');
  const declared = response.headers.get('content-length');
  const rangeParts = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(range || '');
  const validSize = value => Number.isSafeInteger(value) && value > 0 && value <= 1024 ** 4;
  const declaredBytes = /^\d+$/.test(declared || '') && validSize(Number(declared)) ? Number(declared) : null;
  const rangeTotal = append && rangeParts && Number(rangeParts[1]) === offset
    && Number(rangeParts[2]) >= offset && Number(rangeParts[2]) < Number(rangeParts[3]) && validSize(Number(rangeParts[3])) ? Number(rangeParts[3]) : null;
  const totalBytes = validSize(asset.bytes) ? asset.bytes : append ? rangeTotal : response.status === 200 ? declaredBytes : null;
  const file = await open(partial, append ? 'a' : 'w');
  let bytes = append ? offset : 0, last = 0;
  progress('downloading', bytes, totalBytes);
  try {
    for await (const chunk of response.body) {
      canceled(control); bytes += chunk.length;
      if (bytes > (asset.bytes || 512 * 1024 ** 2)) throw fail(413, 'The runtime download exceeds its expected size.', 'managed-install-integrity');
      await file.writeFile(chunk);
      progress('downloading', bytes, totalBytes);
      if (Date.now() - last > 2000) { last = Date.now(); control.append(`Downloading ${destination.split(/[\\/]/).at(-1)} · ${(bytes / 1024 ** 2).toFixed(1)} MiB\n`); }
    }
  } finally { await file.close(); }
  await control.guard();
  progress('verifying', bytes, totalBytes);
  if (asset.bytes && bytes !== asset.bytes || await hashFile(partial) !== asset.sha256) {
    await rename(partial, partial + '.invalid-' + randomUUID()); throw fail(502, 'Runtime archive checksum verification failed.', 'managed-install-integrity');
  }
  await replaceAtomicFile(partial, destination); return destination;
}

export function createComfyManagedProvision({ pack, fetchImpl = fetch, run = command, readinessTimeout = 180000, installAceEdit = installAceEditNodes, inspectStorage = inspectManagedInstallStorage, ensureVcRuntime = null } = {}) {
  const sage = createManagedSageProvision({ run, downloadArchive: downloadManagedArchive, fetchImpl });
  const vcRuntime = createManagedVcRuntime({ run, fetchImpl });
  const prepareVcRuntime = ensureVcRuntime || ((job, control) => vcRuntime.ensure(job, control));
  const software = job => validateManagedSoftware(job.software || MANAGED_COMFY_PROFILE, MANAGED_COMFY_PROFILE);
  const checkPort = port => new Promise((resolve, reject) => {
    const server = createServer(); server.unref();
    server.once('error', error => reject(error.code === 'EADDRINUSE'
      ? fail(409, 'This local port is already in use. Choose another port.', 'managed-install-port-in-use') : error));
    server.listen({ host: '127.0.0.1', port, exclusive: true }, () => server.close(error => error ? reject(error) : resolve()));
  });
  async function extract(job, control, archive, destination) {
    try { control.setProgress?.({ phase: 'extracting', component: job.stage === 'python' ? 'python' : job.stage === 'tools' ? 'git' : 'accelerators' }); } catch { /* Rendering is optional. */ }
    await control.guard(); await plainTree(destination); await mkdir(destination, { recursive: true });
    const listing = await run(job, control, 'tar.exe', ['-tf', archive], job.target, { capture: true, logOutput: false });
    for (const name of listing.split(/\r?\n/).filter(Boolean)) {
      if (/^[\\/]|^[a-z]:|(^|[\\/])\.\.([\\/]|$)/i.test(name)) throw fail(502, 'Runtime archive contains an unsafe path.', 'managed-install-integrity');
    }
    await run(job, control, 'tar.exe', ['-xf', archive, '-C', destination], job.target);
    await plainTree(destination);
  }
  async function ready(job, control, child = null) {
    const deadline = Date.now() + readinessTimeout;
    while (Date.now() < deadline) {
      await control.guard();
      if (child && (child.exitCode !== null || child.signalCode !== null)) throw fail(409, 'ComfyUI stopped before the startup check completed.');
      try {
        const signal = AbortSignal.any([control.signal, AbortSignal.timeout(5000)]);
        const stats = await fetchImpl(comfyApiUrl('system_stats', `http://127.0.0.1:${job.port}`), { signal });
        if (stats.ok) {
          const data = await stats.json(); if (!data.system || !Array.isArray(data.devices)) throw new Error('Unexpected ComfyUI response.');
          const response = await fetchImpl(comfyApiUrl('object_info', `http://127.0.0.1:${job.port}`), { signal });
          if (!response.ok) throw new Error('Node schemas unavailable.');
          const schemas = await response.json(), missing = MANAGED_AWIW_NODES.filter(name => !schemas[name]);
          if (missing.length) throw Object.assign(fail(422, `AWIW nodes did not load: ${missing.join(', ')}.`), { compatibilityFailure: true });
          const invalid = MANAGED_AWIW_NODES.filter(name => !schemas[name]?.input || typeof schemas[name].input !== 'object' || !Array.isArray(schemas[name].output));
          if (invalid.length) throw Object.assign(fail(422, `AWIW node schemas are invalid: ${invalid.join(', ')}.`), { compatibilityFailure: true });
          if (job.installedNodes?.aceEdit) {
            const unavailable = MANAGED_ACE_EDIT_NODES.filter(name => !schemas[name]?.input || !Array.isArray(schemas[name]?.output)
              || !String(schemas[name]?.description || '').includes(ACE_EDIT_PROFILE));
            if (unavailable.length) throw Object.assign(fail(422, `Music Repaint runtime did not become ready: ${unavailable.join(', ')}.`), { compatibilityFailure: true });
          }
          job.compatibility = { status: 'ready', scope: 'api-and-node-schemas', checkedAt: new Date().toISOString(),
            nodeCount: MANAGED_AWIW_NODES.length, generationValidated: false };
          control.append('ComfyUI API and AWIW node schemas are ready. Generation model and output validation are separate.\n'); return job.compatibility;
        }
      } catch (error) { if (error.statusCode === 422) throw error; canceled(control); }
      await new Promise(resolve => {
        const done = () => { clearTimeout(timer); control.signal.removeEventListener('abort', done); resolve(); };
        const timer = setTimeout(done, 500); control.signal.addEventListener('abort', done, { once: true });
      });
    }
    throw fail(504, 'ComfyUI did not become ready. Check the startup log and resume.');
  }
  return {
    checkPort, ready, requirements: job => inspectStorage(job.target, job.profile, { resuming: job.resuming === true }),
    accelerators: (job, control) => sage.ensure(job, control),
    async prepareFallback(job, control) {
      await control.guard();
      // Keep the rejected, app-owned candidate until the other version is complete. No user
      // installation is adopted, deleted or rewritten by this recovery path.
      await plainTree(job.root);
      const retained = join(job.target, 'rejected-ComfyUI-' + randomUUID());
      if (await present(job.root)) await rename(job.root, retained);
      job.retainedCandidates = [...(job.retainedCandidates || []), retained];
      delete job.packageManifest; delete job.compatibility; delete job.installedNodes; delete job.comfyCommit;
      control.append(`Retained rejected source and environment at ${retained}.\n`);
    },
    /** The version taken instead is complete: the rejected one, a whole installation of several GB, is of no use any more. */
    async dropRejected(job) {
      for (const path of job.retainedCandidates || []) if (dirname(path) === job.target && basename(path).startsWith('rejected-ComfyUI-')) await rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
      job.retainedCandidates = [];
    },
    async tools(job, control) {
      await control.guard();
      const tools = join(job.target, 'tools'); await plainTree(tools); await mkdir(tools, { recursive: true });
      job.processGuard = join(tools, 'run-owned.ps1');
      const guardFile = await present(job.processGuard);
      if (guardFile && (!guardFile.isFile() || guardFile.isSymbolicLink())) throw fail(409, 'The process supervisor was redirected.');
      await writeFile(job.processGuard, await readFile(processGuardSource));
      job.requirements = await inspectStorage(job.target, job.profile, { resuming: true });
      if (job.requirements.status !== 'measured') throw fail(409, 'Available disk space could not be checked for this installation folder.',
        job.requirements.issue === 'permission-denied' ? 'managed-install-permission' : 'managed-install-space-unavailable');
      if (job.requirements.freeBytes < job.requirements.minimumFreeBytes) throw fail(409, 'There is not enough free disk space for this execution environment.', 'managed-install-disk-space');
      const archive = await downloadManagedArchive(MANAGED_COMFY_PROFILE.git, join(job.target, 'downloads', 'mingit.zip'), control, fetchImpl);
      await extract(job, control, archive, join(job.target, 'tools', 'git'));
      job.git = join(job.target, 'tools', 'git', 'cmd', 'git.exe');
      await run(job, control, job.git, ['--version'], job.target, { capture: true });
    },
    async source(job, control) {
      const selected = software(job);
      const gitArgs = [...flags, '-c', 'core.hooksPath=' + join(job.target, 'tools', 'no-hooks')];
      if (!await present(job.root)) {
        const stage = join(job.target, 'source-stage');
        if (await present(stage)) { await plainTree(stage); await rename(stage, stage + '.interrupted-' + randomUUID()); }
        await run(job, control, job.git, [...gitArgs, 'clone', '--depth', '1', '--branch', selected.comfyTag, selected.repository, stage], job.target);
        await control.guard(); await rename(stage, job.root);
      }
      for (const file of ['main.py', 'folder_paths.py', 'requirements.txt']) {
        const info = await present(join(job.root, file)); if (!info?.isFile() || info.isSymbolicLink()) throw fail(409, 'The ComfyUI source is incomplete.');
      }
      const head = await run(job, control, job.git, [...gitArgs, 'rev-parse', 'HEAD'], job.root, { capture: true });
      const tag = await run(job, control, job.git, [...gitArgs, 'rev-parse', selected.comfyTag + '^{commit}'], job.root, { capture: true });
      const remote = await run(job, control, job.git, [...gitArgs, 'remote', 'get-url', 'origin'], job.root, { capture: true });
      if (head !== tag || head !== selected.comfyCommit || remote !== selected.repository) throw fail(409, 'The managed ComfyUI source revision changed.', 'managed-install-ownership');
      await run(job, control, job.git, [...gitArgs, 'diff', '--quiet', 'HEAD'], job.root);
      job.comfyCommit = head;
    },
    async python(job, control) {
      const archive = await downloadManagedArchive(MANAGED_COMFY_PROFILE.python, join(job.target, 'downloads', 'python.tar.gz'), control, fetchImpl);
      const tools = join(job.target, 'tools');
      await extract(job, control, archive, tools);
      const base = join(tools, 'python', 'python.exe');
      const version = await run(job, control, base, ['-I', '-c', 'import sys,ensurepip,venv,ssl; print(".".join(map(str,sys.version_info[:3])))'], job.target, { capture: true });
      if (version !== MANAGED_COMFY_PROFILE.pythonVersion) throw fail(409, 'The managed Python version is unexpected.');
      await control.guard(); await plainTree(join(job.root, 'venv'));
      await run(job, control, base, ['-I', '-m', 'venv', join(job.root, 'venv')], job.target);
      await run(job, control, job.python, ['-I', '-m', 'pip', '--version'], job.root);
    },
    async dependencies(job, control) {
      await control.guard();
      // Python has been prepared, but no large Torch dependency download has
      // started. The Windows runtime is a shared OS prerequisite, not a model
      // or a reason to silently switch the selected CPU/CUDA profile.
      await prepareVcRuntime(job, control);
      await control.guard();
      try { control.setProgress?.({ phase: 'checking', component: 'torch' }); } catch { /* Rendering is optional. */ }
      const { torchVersion, torchvisionVersion, torchaudioVersion } = MANAGED_COMFY_PROFILE;
      const constraints = join(job.target, 'torch-constraints.txt');
      await writeFile(constraints, `torch==${torchVersion}\ntorchvision==${torchvisionVersion}\ntorchaudio==${torchaudioVersion}\n`);
      const index = 'https://download.pytorch.org/whl/' + ({ 'nvidia-cu130': 'cu130', 'nvidia-cu128': 'cu128', cpu: 'cpu' }[job.profile]);
      // Inspect the candidate dependency solution before changing the venv.
      // Only an explicit resolver/Python incompatibility triggers fallback;
      // network errors, cancellation and GPU failures remain resumable errors.
      try {
        await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'install', '--dry-run', '--ignore-installed',
          '--report', join(job.target, 'dependency-plan.json'), '--extra-index-url', index,
          '-r', join(job.root, 'requirements.txt'), '-c', constraints], job.root, { capture: true });
      } catch (error) {
        // (Without a connection pip says "No matching distribution found" too, after trying again a few times.)
        if (/Retrying \(Retry|Connection(?:Error| broken| aborted| reset)|NewConnectionError|NameResolutionError|Read timed out|getaddrinfo failed/i.test(error.diagnostic || ''))
          throw fail(502, 'The connection was lost while the packages were being looked up. Continue the installation when you are online again.', 'managed-install-network');
        if (!control.signal.aborted && /ResolutionImpossible|requires a different Python|No matching distribution found|Could not find a version|conflicting dependencies|Cannot install/i.test(error.diagnostic || ''))
          error.compatibilityFailure = true;
        throw error;
      }
      const onLine = await managedPackageProgress(join(job.target, 'dependency-plan.json'), control, fetchImpl);
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'install', '--progress-bar', 'raw', '--index-url', index,
        `torch==${torchVersion}`, `torchvision==${torchvisionVersion}`, `torchaudio==${torchaudioVersion}`], job.root, { onLine });
      await control.guard();
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'install', '--progress-bar', 'raw', '-r', join(job.root, 'requirements.txt'), '-c', constraints], job.root, { onLine });
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'check'], job.root);
      const test = job.profile === 'cpu' ? 'import torch; print(torch.__version__); assert torch.version.cuda is None' :
        'import torch; print(torch.__version__,torch.version.cuda); assert torch.cuda.is_available(), "NVIDIA runtime or driver unavailable"; print((torch.ones(1,device="cuda")+1).item())';
      await run(job, control, job.python, ['-I', '-c', test], job.root, { failureCode: 'managed-install-runtime-check' });
    },
    async nodes(job, control) {
      await control.guard();
      const result = await pack.install(job.root, { beforeCommit: control.guard, beforePublish: () => canceled(control) });
      const requirements = join(result.targetPath, 'requirements.txt');
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'install', '-r', requirements, '-c', join(job.target, 'torch-constraints.txt')], job.root);
      await control.guard();
      const aceEdit = await installAceEdit({ comfyRoot: job.root, beforeCommit: control.guard });
      control.append(`Installed Music Repaint runtime ${aceEdit.profile}. Existing ACE models are reused.\n`);
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'install', '-r', join(aceEdit.destination, 'requirements.txt'), '-c', join(job.target, 'torch-constraints.txt')], job.root);
      await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'check'], job.root);
      return { version: result.bundleVersion, path: result.targetPath, aceEdit: { profile: aceEdit.profile, path: aceEdit.destination } };
    },
    async modelPaths(job, control, paths) {
      await control.guard();
      const file = join(job.root, 'extra_model_paths.yaml');
      const receipt = join(job.target, '.awiw-model-paths.json'), receiptInfo = await present(receipt);
      const hasPaths = Boolean(paths?.content && paths.folders?.length);
      if (!hasPaths && !receiptInfo) {
        control.append('No registered model folders to link. No models were downloaded.\n'); return;
      }
      const content = hasPaths ? paths.content : '# AWIW managed model paths v1\n{}\n';
      const previous = await present(file), digest = createHash('sha256').update(content).digest('hex');
      let record;
      if (receiptInfo) {
        if (!receiptInfo.isFile() || receiptInfo.isSymbolicLink()) throw fail(409, 'The managed model paths receipt was redirected.');
        record = JSON.parse(await readFile(receipt, 'utf8'));
        if (record.id !== job.id || record.ownerToken !== job.ownerToken) throw fail(409, 'The managed model paths ownership changed.');
      }
      let oldDigest = null;
      if (previous) {
        if (!previous.isFile() || previous.isSymbolicLink()) throw fail(409, 'The managed model paths file was redirected.');
        oldDigest = await hashFile(file);
        if (!record || ![record.digest, record.pendingDigest].includes(oldDigest))
          throw fail(409, 'The managed model paths file was edited. Its contents were preserved.');
      }
      const saveOwnership = async value => {
        const temporary = receipt + '.tmp-' + randomUUID();
        await writeFile(temporary, JSON.stringify({ schema: 1, id: job.id, ownerToken: job.ownerToken, ...value }), { flag: 'wx' });
        await replaceAtomicFile(temporary, receipt);
      };
      // Reference typed registered folders without copying weights into the
      // installation. A pending digest makes either side of a crash between
      // the receipt and config writes recoverable without adopting user edits.
      await saveOwnership({ digest: oldDigest, pendingDigest: digest });
      await control.guard();
      const temporary = file + '.tmp-' + randomUUID();
      try {
        await writeFile(temporary, content, { flag: 'wx' });
        await replaceAtomicFile(temporary, file);
      } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
      await saveOwnership({ digest, pendingDigest: null });
      job.modelPathsDigest = digest;
      control.append(`Linked ${hasPaths ? paths.folders.length : 0} registered model folders. No model files were copied or downloaded.\n`);
    },
    async verify(job, control) {
      await checkPort(job.port); await control.guard();
      const packages = await run(job, control, job.python, ['-I', '-m', 'pip', '--isolated', 'list', '--format=json', '--disable-pip-version-check'], job.root, { capture: true, logOutput: false });
      let manifest;
      try { manifest = JSON.parse(packages); } catch { throw fail(409, 'The installed package manifest could not be read.'); }
      if (!Array.isArray(manifest) || manifest.some(item => typeof item.name !== 'string' || typeof item.version !== 'string'))
        throw fail(409, 'The installed package manifest was invalid.');
      job.packageManifest = { schema: 1, pythonVersion: software(job).pythonVersion, recordedAt: new Date().toISOString(),
        requirementsSha256: await hashFile(join(job.root, 'requirements.txt')),
        packages: manifest.map(({ name, version }) => ({ name, version })).sort((a, b) => a.name.localeCompare(b.name)) };
      await writeFile(join(job.target, 'installed-packages.json'), JSON.stringify(job.packageManifest, null, 2));
      // The Windows Job Object owns the whole temporary verification tree;
      // Python itself can start normally without an extra stdin watcher thread.
      const args = ['main.py', '--listen', '127.0.0.1', '--port', String(job.port), '--disable-auto-launch', ...(job.profile === 'cpu' ? ['--cpu'] : [])];
      control.append('Starting ComfyUI for its installation check.\n');
      const child = spawnManaged(job, job.python, args, job.root);
      control.setPid(child.pid);
      const finished = new Promise(resolve => { child.once('close', resolve); child.once('error', error => { control.append(error.message + '\n'); resolve(); }); });
      for (const stream of [child.stdout, child.stderr]) { stream.setEncoding('utf8'); stream.on('data', control.append); }
      const abort = () => { void terminate(child); }; control.signal.addEventListener('abort', abort, { once: true });
      try { await ready(job, control, child); }
      finally { control.signal.removeEventListener('abort', abort); await terminate(child); await finished; control.setPid(null); }
      await checkPort(job.port);
    },
  };
}
