import { pathKey } from './file-paths.mjs';
import { createHash, randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { lstat, mkdir, open, readFile, realpath, unlink, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const MANAGED_VC_RUNTIME_REVISION = 'windows-x64-vc14-load-check-v1';
export const MANAGED_VC_RUNTIME_URL = 'https://aka.ms/vc14/vc_redist.x64.exe';
export const MANAGED_VC_RUNTIME_DLLS = Object.freeze(['vcruntime140.dll', 'msvcp140.dll', 'vcruntime140_1.dll']);
const marker = 'AWIW_VC_RUNTIME_RESULT=';
const script = fileURLToPath(new URL('../resources/comfy-vc-runtime.ps1', import.meta.url));
const maxBytes = 64 * 1024 ** 2;
const stateName = '.awiw-vc-runtime-state.json';
const fail = (code, message, details) => Object.assign(new Error(message), { code, statusCode: 409, ...(details ? { vcRuntime: details } : {}) });
const version = value => typeof value === 'string' && /^\d+\.\d+\.\d+\.\d+$/.test(value);
const newer = (left, right) => {
  const a = left.split('.').map(Number), b = right.split('.').map(Number);
  for (let index = 0; index < 4; index++) if (a[index] !== b[index]) return a[index] > b[index];
  return false;
};
function progress(control, phase, receivedBytes = 0, totalBytes = null) {
  try { control.setProgress?.({ component: 'visual-cpp', phase, receivedBytes, totalBytes }); }
  catch { /* A missing or failed display must not change Windows installation. */ }
}
function result(output, mode) {
  const rows = String(output).split(/\r?\n/).filter(line => line.startsWith(marker));
  let value;
  try { if (rows.length === 1) value = JSON.parse(rows[0].slice(marker.length)); } catch { }
  if (!value || value.schema !== 1 || value.mode !== mode || value.architecture !== 'x64')
    throw fail('managed-install-vc-runtime-check', 'The Windows runtime check returned an invalid result. Check the installation log.');
  return value;
}
function probeResult(value) {
  if (!Array.isArray(value.dlls) || value.dlls.length !== MANAGED_VC_RUNTIME_DLLS.length
    || value.dlls.some((dll, index) => dll.name !== MANAGED_VC_RUNTIME_DLLS[index] || typeof dll.loadable !== 'boolean'
      || !Number.isSafeInteger(dll.errorCode) || dll.errorCode < 0)
    || value.ready !== value.dlls.every(dll => dll.loadable)
    || value.installedVersion !== null && !version(value.installedVersion)
    || value.bootId !== null && (typeof value.bootId !== 'string' || !Number.isFinite(Date.parse(value.bootId))))
    throw fail('managed-install-vc-runtime-check', 'The Windows runtime DLL check returned incomplete observations.');
  return { ready: value.ready, installedVersion: value.installedVersion, bootId: value.bootId,
    dlls: value.dlls.map(({ name, loadable, errorCode }) => ({ name, loadable, errorCode })) };
}
export async function digest(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}
async function scope(job, control, { downloads = false } = {}) {
  control.signal.throwIfAborted();
  if (typeof control.guard !== 'function' || !job?.id || !job.ownerToken || typeof job.target !== 'string' || !isAbsolute(job.target))
    throw fail('managed-install-ownership', 'The Windows runtime preparation needs an owned installation.');
  await control.guard();
  const target = resolve(job.target), info = await lstat(target);
  if (!info.isDirectory() || info.isSymbolicLink() || pathKey(await realpath(target)) !== pathKey(target))
    throw fail('managed-install-ownership', 'The owned Windows runtime installation folder was redirected.');
  if (downloads) {
    const folder = join(target, 'downloads');
    await mkdir(folder, { recursive: true });
    const item = await lstat(folder);
    if (!item.isDirectory() || item.isSymbolicLink() || pathKey(await realpath(folder)) !== pathKey(folder))
      throw fail('managed-install-ownership', 'The Windows runtime download folder was redirected.');
  }
  control.signal.throwIfAborted();
}
async function installationState(job) {
  const file = join(job.target, stateName), info = await lstat(file).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (!info) return null;
  let value;
  try { if (info.isFile() && !info.isSymbolicLink() && info.size <= 16000) value = JSON.parse(await readFile(file, 'utf8')); } catch { }
  if (!value || value.schema !== 1 || value.jobId !== job.id || value.revision !== MANAGED_VC_RUNTIME_REVISION
    || !/^[a-f0-9]{64}$/.test(value.installerSha256) || value.bootId !== null && (typeof value.bootId !== 'string' || !Number.isFinite(Date.parse(value.bootId)))
    || !['launch-pending', 'waiting-for-permission', 'still-running', 'finished', 'failed', 'canceled', 'newer-preserved'].includes(value.status))
    throw fail('managed-install-vc-runtime-unknown', 'The retained Windows runtime installation state could not be verified. Check Windows installation state before retrying.');
  return value;
}
async function writeInstallationState(job, control, value) {
  await scope(job, control);
  const file = join(job.target, stateName), temporary = file + '.' + randomUUID() + '.tmp';
  await writeFile(temporary, JSON.stringify(value), { flag: 'wx' });
  try { await replaceAtomicFile(temporary, file); } finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
function officialUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port
      && (url.hostname === 'aka.ms' || url.hostname === 'download.visualstudio.microsoft.com' || url.hostname === 'download.microsoft.com');
  } catch { return false; }
}
// No installer is distributed in the application. Download Microsoft's current
// x64 package only when required, then authenticate it locally before execution.
async function download(job, control, fetchImpl) {
  progress(control, 'downloading');
  await scope(job, control, { downloads: true });
  const destination = join(job.target, 'downloads', 'vc_redist.x64.exe');
  const existing = await lstat(destination).catch(error => { if (error.code === 'ENOENT') return null; throw error; });
  if (existing) {
    if (!existing.isFile() || existing.isSymbolicLink() || existing.size <= 0 || existing.size > maxBytes)
      throw fail('managed-install-vc-runtime-integrity', 'The cached Microsoft runtime installer is invalid. Preserve the log and remove only this invalid cached installer before retrying.');
    return { path: destination, bytes: existing.size, cached: true, sourceUrl: MANAGED_VC_RUNTIME_URL };
  }
  const signal = AbortSignal.any([control.signal, AbortSignal.timeout(5 * 60_000)]);
  let response, url = MANAGED_VC_RUNTIME_URL;
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (!officialUrl(url)) throw fail('managed-install-vc-runtime-integrity', 'The Microsoft runtime download redirected outside its approved official HTTPS hosts.');
    response = await fetchImpl(url, { signal, redirect: 'manual' });
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get('location');
      await response.body?.cancel?.();
      if (!location || redirects === 5) throw fail('managed-install-vc-runtime-download', 'The official Microsoft runtime download returned too many redirects.');
      url = new URL(location, url).href;
      continue;
    }
    break;
  }
  if (!response?.ok || !response.body) throw fail('managed-install-vc-runtime-download', 'The official Microsoft runtime installer could not be downloaded. Check the network and retry preparation.');
  const declared = response.headers.get('content-length');
  if (declared !== null && (!/^\d+$/.test(declared) || Number(declared) <= 0 || Number(declared) > maxBytes)) {
    await response.body.cancel?.();
    throw fail('managed-install-vc-runtime-integrity', 'The Microsoft runtime installer exceeded its allowed download size.');
  }
  const temporary = join(job.target, 'downloads', 'vc_redist.x64.' + randomUUID() + '.part');
  let handle, bytes = 0;
  const totalBytes = declared === null ? null : Number(declared);
  progress(control, 'downloading', bytes, totalBytes);
  try {
    handle = await open(temporary, 'wx');
    for await (const chunk of response.body) {
      signal.throwIfAborted(); bytes += chunk.length;
      if (bytes > maxBytes) throw fail('managed-install-vc-runtime-integrity', 'The Microsoft runtime installer exceeded its allowed download size.');
      await handle.writeFile(chunk);
      progress(control, 'downloading', bytes, totalBytes);
    }
    if (!bytes || declared !== null && bytes !== Number(declared))
      throw fail('managed-install-vc-runtime-integrity', 'The Microsoft runtime installer download was incomplete.');
    await handle.close(); handle = null;
    await scope(job, control, { downloads: true });
    if (await lstat(destination).catch(error => { if (error.code === 'ENOENT') return null; throw error; }))
      throw fail('managed-install-vc-runtime-integrity', 'The Microsoft runtime cache changed while downloading. Retry preparation after checking the installation log.');
    await replaceAtomicFile(temporary, destination);
    return { path: destination, bytes, cached: false, sourceUrl: url };
  } finally {
    await handle?.close(); await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
  }
}

export function createManagedVcRuntime({ run, fetchImpl = fetch, platform = process.platform, arch = process.arch, now = Date.now } = {}) {
  if (typeof run !== 'function') throw new TypeError('Provide the managed command runner.');
  const powershell = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  async function invoke(job, control, mode, args = []) {
    await scope(job, control);
    try {
      return result(await run(job, control, powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Mode', mode, ...args],
        job.target, { capture: true, logOutput: false, systemInstaller: mode === 'Install',
          timeout: mode === 'Install' ? 12 * 60_000 : 60_000, failureCode: 'managed-install-vc-runtime-check' }), mode);
    } catch (error) {
      // Retain a bounded category from the captured helper failure, never its
      // command, arbitrary message, local paths or unfiltered stderr.
      const diagnostic = String(error.diagnostic || '');
      const category = /Write-VcState|\[IO\.File\]::Replace/.test(diagnostic) ? 'state-save'
        : /Read-VcState/.test(diagnostic) ? 'state-read'
          : /Test-VcInstaller|Get-AuthenticodeSignature/.test(diagnostic) ? 'installer-verification'
            : /Start-Process/.test(diagnostic) ? 'process-start' : 'unknown';
      const exception = ['ArgumentException', 'IOException', 'UnauthorizedAccessException', 'CommandNotFoundException', 'MethodInvocationException']
        .find(name => diagnostic.includes(name)) || 'unknown';
      error.vcRuntimeHelper = { mode, category, exception };
      control.append(`Microsoft runtime helper failed: mode=${mode}; category=${category}; exception=${exception}. Check the runtime installation state before retrying.\n`);
      throw error;
    }
  }
  return {
    async ensure(job, control) {
      const base = { revision: MANAGED_VC_RUNTIME_REVISION, architecture: 'x64', checkedAt: new Date(now()).toISOString(), scope: 'windows-x64-system-runtime-dll-load',
        installed: false, rebootRequired: false, exitCode: null, sourceUrl: MANAGED_VC_RUNTIME_URL };
      let before = null, installer = null, installStarted = false, pendingWritten = false, execution = null;
      const record = extra => {
        const current = { ...base, before, installer, ...(before ? { availableDlls: before.dlls.filter(dll => dll.loadable).map(dll => dll.name),
          missingDlls: before.dlls.filter(dll => !dll.loadable).map(dll => dll.name) } : {}), ...extra };
        job.vcRuntime = current;
        const phase = { checking: 'checking', downloading: 'downloading', 'verifying-installer': 'verifying', installing: 'installing', ready: 'ready' }[current.status];
        if (phase) progress(control, phase);
        return current;
      };
      record({ status: 'checking' });
      try {
      if (platform !== 'win32' || arch !== 'x64') throw fail('managed-install-vc-runtime-unsupported', 'Automatic Microsoft runtime preparation supports Windows x64 only.');
      await scope(job, control);
      const retained = await installationState(job);
      let uncertainPriorInstallation = false;
      if (retained && ['launch-pending', 'waiting-for-permission', 'still-running'].includes(retained.status)) {
        const observed = await invoke(job, control, 'InspectState', ['-StatePath', join(job.target, stateName)]);
        if (observed.active === true) throw fail('managed-install-vc-runtime-running', 'The prior Microsoft runtime installer or permission request is still active. Wait for it to finish before retrying.', record({ status: 'installation-running' }));
        if (observed.active !== false || observed.knownInstaller !== true)
          throw fail('managed-install-vc-runtime-unknown', 'The previous Microsoft runtime installation outcome is not confirmed. Check Windows installation state before retrying; AWIW will not start a second installer.', record({ status: 'installation-state-unknown' }));
        uncertainPriorInstallation = true;
      }
      before = probeResult(await invoke(job, control, 'Probe'));
      if (retained?.exitCode === 3010 && (!retained.bootId || !before.bootId || Date.parse(before.bootId) <= Date.parse(retained.bootId)))
        throw fail('managed-install-vc-runtime-reboot', 'The Microsoft runtime installer requested a Windows restart. A later Windows boot has not been confirmed. Save your work, restart Windows yourself, then retry preparation.',
          record({ status: 'restart-required', rebootRequired: true, exitCode: 3010 }));
      if (before.ready) {
        control.append('The required Microsoft C++ runtime DLLs already load. No runtime download or administrator action is needed.\n');
        return record({ status: 'ready', after: before });
      }
      if (uncertainPriorInstallation) throw fail('managed-install-vc-runtime-unknown', 'The prior installer has exited but its outcome and DLL readiness are not confirmed. Check Windows installation state before retrying; AWIW will not start a second installer.', record({ status: 'installation-state-unknown' }));
      control.append('Preparing the official Microsoft Visual C++ x64 runtime. Windows may request administrator permission. Automatic restart is disabled.\n');
      record({ status: 'downloading' });
      const artifact = await download(job, control, fetchImpl);
      record({ status: 'verifying-installer' });
      const checked = await invoke(job, control, 'VerifyInstaller', ['-InstallerPath', artifact.path]);
      const actualHash = await digest(artifact.path);
      if (checked.valid !== true || checked.signatureStatus !== 'Valid' || checked.publisher !== 'Microsoft Corporation'
        || !version(checked.version) || checked.sha256 !== actualHash || checked.bytes !== artifact.bytes)
        throw fail('managed-install-vc-runtime-integrity', 'The cached runtime installer did not pass Microsoft signature, identity and integrity checks. It was not executed.');
      installer = { version: checked.version, sha256: checked.sha256, bytes: checked.bytes, signatureVerified: true,
        signatureStatus: checked.signatureStatus, publisher: checked.publisher, sourceUrl: artifact.sourceUrl, cached: artifact.cached };
      if (before.installedVersion && newer(before.installedVersion, installer.version))
        throw fail('managed-install-vc-runtime-newer', 'A newer Microsoft C++ runtime is registered but required DLLs do not load. Keep that version; use Windows Installed apps to repair it, then retry preparation.',
          { ...base, status: 'newer-runtime-unloadable', before, installer });
      await scope(job, control);
      record({ status: 'installing' });
      const pending = { schema: 1, revision: MANAGED_VC_RUNTIME_REVISION, jobId: job.id, installerSha256: installer.sha256,
        status: 'launch-pending', recordedAt: new Date(now()).toISOString(), bootId: before.bootId, helperPid: null, helperStartTimeTicks: null,
        installerPid: null, installerStartTimeTicks: null };
      await writeInstallationState(job, control, pending);
      pendingWritten = true;
      if (typeof control.checkpoint === 'function') await control.checkpoint();
      installStarted = true;
      execution = await invoke(job, control, 'Install', ['-InstallerPath', artifact.path, '-ExpectedSha256', installer.sha256,
        '-InstallerLog', join(job.target, 'vc-runtime-install.log'), '-StatePath', join(job.target, stateName)]);
      if (typeof execution.uacRequested !== 'boolean' || !['finished', 'canceled', 'still-running', 'failed', 'newer-preserved'].includes(execution.status)
        || execution.exitCode !== null && !Number.isSafeInteger(execution.exitCode))
        throw fail('managed-install-vc-runtime-check', 'The Microsoft runtime installation returned an invalid outcome. Check the installation log before retrying.');
      if (['finished', 'failed', 'canceled', 'newer-preserved'].includes(execution.status))
        await writeInstallationState(job, control, { ...(await installationState(job)), status: execution.status,
          exitCode: execution.exitCode, uacRequested: execution.uacRequested, installerPid: execution.installerPid || null });
      progress(control, 'checking-runtime');
      const after = probeResult(await invoke(job, control, 'Probe'));
      const receipt = { ...base, installed: execution.status === 'finished' && [0, 3010].includes(execution.exitCode),
        rebootRequired: execution.exitCode === 3010, exitCode: execution.exitCode, before, after, installer,
        availableDlls: after.dlls.filter(dll => dll.loadable).map(dll => dll.name), missingDlls: after.dlls.filter(dll => !dll.loadable).map(dll => dll.name),
        execution: { status: execution.status, exitCode: execution.exitCode, uacRequested: execution.uacRequested,
          installerPid: Number.isSafeInteger(execution.installerPid) ? execution.installerPid : null } };
      if (execution.status === 'canceled') throw fail('managed-install-vc-runtime-canceled', 'Microsoft runtime installation was canceled at the Windows permission prompt. Retry preparation when ready.', { ...receipt, status: 'canceled' });
      if (execution.status === 'still-running') throw fail('managed-install-vc-runtime-running', 'The Windows runtime installer is still running. Wait for Windows installation to finish, then retry preparation. AWIW did not force-stop it or restart Windows.', { ...receipt, status: 'installation-running' });
      if (execution.exitCode === 3010) throw fail('managed-install-vc-runtime-reboot', 'Microsoft runtime installation requested a Windows restart. Save your work and restart Windows yourself, then retry preparation. AWIW will not restart it automatically.', { ...receipt, status: 'restart-required' });
      if (!['finished', 'newer-preserved'].includes(execution.status) || ![0, 1638].includes(execution.exitCode))
        throw fail('managed-install-vc-runtime-install', 'Microsoft runtime installation failed. Check its installation log before retrying.', { ...receipt, status: 'failed' });
      if (!after.ready) throw fail('managed-install-vc-runtime-check', 'The required Microsoft C++ runtime DLLs still do not load after installation. Check the runtime log before retrying.', { ...receipt, status: 'dll-load-failed' });
      control.append('The Microsoft C++ runtime DLL load check passed. Continuing the ComfyUI installation.\n');
      return record({ ...receipt, status: 'ready' });
      } catch (error) {
        if (pendingWritten && !installStarted) {
          // A failed checkpoint occurred before the command runner was called.
          // Clear that known non-start safely; ownership/cancellation failure
          // must never be bypassed just to rewrite the retained marker.
          try { await writeInstallationState(job, control, { ...(await installationState(job)), status: 'canceled', notStarted: true }); } catch { }
        }
        const unknown = installStarted && (!execution || control.signal.aborted);
        const details = error.vcRuntime || record({ status: unknown || error.code === 'managed-install-vc-runtime-unknown' ? 'installation-state-unknown' : control.signal.aborted ? 'canceled' : 'failed',
          ...(execution ? { exitCode: execution.exitCode, rebootRequired: execution.exitCode === 3010 } : {}) });
        if (error.vcRuntimeHelper) details.helperFailure = error.vcRuntimeHelper;
        job.vcRuntime = details;
        error.vcRuntime = details;
        if (unknown) {
          error.code = 'managed-install-vc-runtime-unknown';
          error.message = 'The Windows runtime installer outcome is not confirmed. Check Windows installation state before retrying. AWIW did not force-stop it or restart Windows.';
        }
        throw error;
      }
    },
  };
}
