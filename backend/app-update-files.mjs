import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { lstat, mkdir, open, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { promisify } from 'node:util';
import { compareUpdateVersions, parseUpdateVersion } from './app-update-releases.mjs';

const executeFile = promisify(execFile);
const sourceManifest = 'resources/app-update-source-files.json';
const contractPath = 'resources/app-update-contract.json';
const roots = new Set(['backend', 'src', 'public', 'resources', 'mcp', 'scripts', 'docs']);
const rootFiles = new Set(['package.json', 'package-lock.json', 'LICENSE', 'README.md', 'README.ko.md', 'index.html', 'server.mjs', 'start.cmd', '.gitignore', '.gitattributes']);
const excludedDirectories = new Set(['.development', '.git', '.awiw-data', 'runtimes', 'output', 'tests', 'test', 'tools', 'node_modules', '__tests__', '__pycache__', 'fixtures', 'benchmarks', '.venv', 'venv', 'logs']);
const allowedExtensions = new Set(['.mjs', '.js', '.json', '.css', '.svg', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ico', '.woff', '.woff2', '.ttf', '.otf', '.md', '.txt', '.ps1', '.py', '.wav', '.html', '.cs', '.cmd']);
const maxFile = 256 * 1024 * 1024, maxTotal = 2 * 1024 * 1024 * 1024, maxArchive = 512 * 1024 * 1024, maxFiles = 20000;
const pinnedBinary = 'resources/awiw-ace-edit-nodes/data/silence_latent.pt';
const fail = (code, message, statusCode = 409) => Object.assign(new Error(message), { code, statusCode });
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const normalized = bytes => {
  try { return Buffer.from(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes).replace(/\r\n/g, '\n'), 'utf8'); }
  catch { throw fail('update_source_file_invalid', 'A declared text source file is not valid UTF-8.'); }
};
const byPath = (a, b) => a.path.localeCompare(b.path, 'en');
const absent = async path => { try { await lstat(path); return false; } catch (error) { if (error.code === 'ENOENT') return true; throw error; } };

export function isUpdateProductPath(path) {
  if (typeof path !== 'string' || !path || path.length > 400 || path !== path.normalize('NFC') || path.includes('\\') || path.startsWith('/')
    || /[\u0000-\u001f\u007f:<>"|?*]/.test(path)) return false;
  const segments = path.split('/');
  if (segments.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part)
    || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)
    || excludedDirectories.has(part.toLowerCase()) || /^\.env(?:\.|$)/i.test(part))) return false;
  if (segments.length === 1) return rootFiles.has(path);
  if (!roots.has(segments[0])) return false;
  if (/\.(?:safetensors|gguf|ckpt|pt|pth|onnx|sqlite\d*|db|pem|key|p12|pfx|zip|7z|rar|tar|gz|exe|dll|log|pyc|pyo)$/i.test(path)) return path === pinnedBinary;
  const name = segments.at(-1);
  if (/^(?:credentials?|tokens?|secrets?|passwords?)(?:\.|$)/i.test(name)) return false;
  const dot = name.lastIndexOf('.'), extension = dot < 0 ? '' : name.slice(dot).toLowerCase();
  if (extension === '.blend') return path === 'resources/blender-sets/west-atelier.blend' || path === 'resources/blender-sets/performer.blend';
  if (extension === '.glb') return /^public\/media\/location-tour\/props\/[a-z0-9_]+\.glb$/.test(path);
  return path === 'resources/fonts/mv-subtitles/Kimjungchul-LICENSE.pdf'
    || allowedExtensions.has(extension) || /^(?:LICENSE(?:-[\w.-]+)?|NOTICE|COPYING|AUTHORS)$/i.test(name);
}

async function ensureUnlinked(path, { create = false } = {}) {
  const target = resolve(path), root = parse(target).root;
  let current = root;
  for (const part of relative(root, target).split(sep).filter(Boolean)) {
    current = join(current, part);
    let info;
    try { info = await lstat(current); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      if (!create) return target;
      await mkdir(current); info = await lstat(current);
    }
    if (info.isSymbolicLink()) throw fail('update_linked_path', 'Linked update or installation paths are not supported.');
  }
  return target;
}

async function inside(root, path) {
  if (!isUpdateProductPath(path)) throw fail('update_file_path_invalid', 'An update contains an unsupported product path.');
  const target = resolve(root, ...path.split('/')), local = relative(resolve(root), target);
  if (!local || isAbsolute(local) || local.startsWith('..' + sep) || local === '..') throw fail('update_file_path_invalid', 'An update path escapes the installation.');
  await ensureUnlinked(target);
  return target;
}

async function readJson(path, limit = 4 * 1024 * 1024) {
  const info = await lstat(path);
  if (!info.isFile() || info.isSymbolicLink() || info.size > limit) throw fail('update_source_manifest_invalid', 'The update source catalog is invalid.');
  try { return JSON.parse(await readFile(path, 'utf8')); }
  catch { throw fail('update_source_manifest_invalid', 'The update source catalog is not readable JSON.'); }
}

async function fileSnapshot(root, path, text = false) {
  const target = await inside(root, path), info = await lstat(target);
  if (!info.isFile() || info.isSymbolicLink() || info.size > maxFile) throw fail('update_source_file_invalid', 'An owned product file is not a supported regular file.');
  const bytes = await readFile(target);
  return { path, size: bytes.byteLength, sha256: digest(bytes), text, canonical: text ? normalized(bytes) : bytes };
}

async function sourceFiles(root) {
  let catalog;
  try { catalog = await readJson(await inside(root, sourceManifest)); }
  catch (error) {
    if (error.code === 'ENOENT') throw fail('update_source_manifest_missing', 'This source installation needs the AWIW update file catalog before in-app updates can be used.');
    throw error;
  }
  if (catalog?.protocol !== 1 || !Array.isArray(catalog.files) || catalog.files.length < 1 || catalog.files.length >= maxFiles)
    throw fail('update_source_manifest_invalid', 'The update source catalog has an unsupported format.');
  const seen = new Set(), result = []; let total = 0;
  for (const record of catalog.files) {
    const path = record?.path, folded = typeof path === 'string' ? path.toLowerCase() : '';
    if (!isUpdateProductPath(path) || path === sourceManifest || seen.has(folded) || typeof record.text !== 'boolean'
      || !/^[a-f0-9]{64}$/.test(record.sha256 || '') || !Number.isSafeInteger(record.size) || record.size < 0 || record.size > maxFile)
      throw fail('update_source_manifest_invalid', 'The update source catalog contains invalid or duplicate file records.');
    if (path === pinnedBinary && (record.text || record.size !== 3841215 || record.sha256 !== 'a778e9dd942f5e8b2c09c55370782d318834432b03dabbcdf70e6ed49ad6358b'))
      throw fail('update_source_manifest_invalid', 'The bundled calibration resource differs from the reviewed product file.');
    seen.add(folded); total += record.size;
    if (total > maxTotal) throw fail('update_source_manifest_invalid', 'The update source catalog exceeds its size limit.');
    let snapshot;
    try { snapshot = await fileSnapshot(root, path, record.text); }
    catch (error) { if (error.code === 'ENOENT') throw fail('update_source_changed', 'An owned product file is missing. Restore the installed version before updating.'); throw error; }
    if (snapshot.canonical.byteLength !== record.size || digest(snapshot.canonical) !== record.sha256)
      throw fail('update_source_changed', 'An owned product file has changed. Preserve local changes before updating.');
    delete snapshot.canonical; result.push(snapshot);
  }
  for (const path of ['package.json', 'package-lock.json', 'LICENSE', 'index.html', 'server.mjs', 'start.cmd', contractPath, 'scripts/run-awiw.mjs', 'scripts/start-awiw.ps1'])
    if (!seen.has(path.toLowerCase())) throw fail('update_source_manifest_invalid', 'The update source catalog is missing a required application file.');
  const own = await fileSnapshot(root, sourceManifest); delete own.canonical; result.push(own);
  return result.sort(byPath);
}

const runCommand = async (command, args, options = {}) => {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', ...options.env };
  if (process.platform === 'win32' && /(?:^|[\\/])powershell\.exe$/i.test(command))
    env.PSModulePath = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'Modules');
  const pending = executeFile(command, args, { timeout: 300000, maxBuffer: 8 * 1024 * 1024, ...options, windowsHide: true, env });
  pending.child?.stdin?.end();
  const result = await pending;
  return { stdout: result.stdout || '', stderr: result.stderr || '', code: 0 };
};

async function command(run, executable, args, cwd, code = 'update_git_unavailable') {
  try {
    const result = await run(executable, args, { cwd, windowsHide: true });
    if (result?.code && result.code !== 0) throw new Error('Command failed');
    return String(result?.stdout || '');
  } catch { throw fail(code, code === 'update_source_changed' ? 'The Git source changed or is not clean. Save local changes before updating.' : 'The required Git operation could not be completed safely.'); }
}

async function gitExecutable(appRoot) {
  const owned = join(appRoot, 'runtimes', 'native', 'tools', 'git', 'cmd', 'git.exe');
  return await absent(owned) ? 'git' : await ensureUnlinked(owned);
}

export async function inspectInstall({ appRoot, version, run = runCommand } = {}) {
  if (!isAbsolute(appRoot || '')) throw fail('update_install_invalid', 'Use an absolute AWIW installation directory.');
  const root = await ensureUnlinked(appRoot);
  if (!await absent(join(root, 'release-manifest.json'))) return { kind: 'unsupported', files: [], reason: 'update_packaged_install_unsupported', message: 'This bundled installation requires a compatible packaged update. Source updates cannot replace its bundled runtime.' };
  let contract;
  try { contract = await readJson(await inside(root, contractPath), 4096); }
  catch (error) {
    if (error.code === 'ENOENT') return { kind: 'unsupported', files: [], reason: 'update_contract_missing', message: 'This installation does not declare the AWIW source update contract.' };
    throw error;
  }
  if (contract?.protocol !== 1 || contract.dataEpoch !== 1 || contract.nodeMajor !== 24)
    return { kind: 'unsupported', files: [], reason: 'update_contract_unsupported', message: 'This installation requires a different update protocol or runtime.' };
  const files = await sourceFiles(root), packageJson = await readJson(join(root, 'package.json'), 1024 * 1024);
  if (packageJson.name !== 'awiw-web' || !parseUpdateVersion(packageJson.version) || (version && packageJson.version !== version))
    throw fail('update_version_mismatch', 'The installed AWIW version does not match the running version. Restart and check updates again.');
  if (await absent(join(root, '.git'))) return { kind: 'zip-source', files };
  const git = await gitExecutable(root);
  const top = (await command(run, git, ['rev-parse', '--show-toplevel'], root)).trim();
  if (resolve(top).toLowerCase() !== (await realpath(root)).toLowerCase()) throw fail('update_git_root_mismatch', 'This Git checkout belongs to a different installation.');
  const origin = (await command(run, git, ['remote', 'get-url', 'origin'], root)).trim();
  if (!['https://github.com/chkeeho80/AWIW-WEB.git', 'https://github.com/chkeeho80/AWIW-WEB'].includes(origin))
    return { kind: 'unsupported', files: [], reason: 'update_git_origin_unsupported', message: 'In-app updates require the official AWIW Git origin over HTTPS.' };
  const branch = (await command(run, git, ['symbolic-ref', '--quiet', '--short', 'HEAD'], root, 'update_source_changed')).trim();
  const head = (await command(run, git, ['rev-parse', '--verify', 'HEAD'], root)).trim();
  if (!branch || !/^[a-f0-9]{40}$/.test(head)) throw fail('update_source_changed', 'This Git source does not have an attached, valid branch.');
  if ((await command(run, git, ['status', '--porcelain=v1', '--untracked-files=no', '-z'], root, 'update_source_changed')).length)
    throw fail('update_source_changed', 'This Git source has local changes. Preserve them before updating.');
  const tracked = (await command(run, git, ['ls-files', '-z'], root)).split('\0').filter(Boolean).sort();
  const declared = files.map(item => item.path).sort();
  if (tracked.length !== declared.length || tracked.some((path, index) => path !== declared[index]))
    throw fail('update_source_manifest_invalid', 'The Git source file list differs from the declared product source catalog.');
  return { kind: 'git-source', files, head, branch, gitExecutable: git };
}

export function validateUpdateArchiveEntries(entries) {
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > maxFiles * 2) throw fail('update_archive_invalid', 'The update archive contains an unsupported number of entries.');
  const names = new Set(), files = []; let wrapper = null, total = 0;
  for (const entry of entries) {
    const full = entry?.name;
    if (typeof full !== 'string' || full.length > 500 || full.includes('\\') || full.startsWith('/') || /[\u0000-\u001f\u007f:<>"|?*]/.test(full))
      throw fail('update_archive_path_invalid', 'The update archive contains an unsafe path.');
    const parts = full.replace(/\/$/, '').split('/');
    if (parts.some(part => !part || part === '.' || part === '..' || /[. ]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part)))
      throw fail('update_archive_path_invalid', 'The update archive contains an unsafe path.');
    if (wrapper === null) wrapper = parts[0];
    if (wrapper !== parts[0]) throw fail('update_archive_path_invalid', 'The update archive must contain one source root.');
    const folded = full.replace(/\/$/, '').normalize('NFC').toLowerCase();
    if (names.has(folded)) throw fail('update_archive_path_invalid', 'The update archive contains colliding paths.');
    names.add(folded);
    if (entry.link === true || !Number.isSafeInteger(entry.size) || entry.size < 0 || entry.size > maxFile)
      throw fail('update_archive_invalid', 'The update archive contains a linked or oversized entry.');
    if (entry.directory === true) {
      if (!full.endsWith('/') || entry.size !== 0) throw fail('update_archive_invalid', 'The update archive contains an invalid directory entry.');
      if (parts.length > 1) {
        const path = parts.slice(1).join('/');
        if (!roots.has(parts[1]) || parts.slice(1).some(part => excludedDirectories.has(part.toLowerCase()) || /^\.env(?:\.|$)/i.test(part)) || !isUpdateProductPath(path + '/__directory__.js'))
          throw fail('update_archive_path_invalid', 'The update archive contains an unsupported product directory.');
      }
      continue;
    }
    const path = parts.slice(1).join('/');
    if (!isUpdateProductPath(path)) throw fail('update_archive_path_invalid', 'The update archive contains an unsupported product file.');
    total += entry.size;
    if (total > maxTotal || files.length >= maxFiles) throw fail('update_archive_invalid', 'The expanded update archive exceeds its size limit.');
    files.push({ name: full, path, size: entry.size });
  }
  const filePaths = new Set(files.map(item => item.path.toLowerCase()));
  for (const file of files) {
    const parts = file.path.split('/');
    for (let index = 1; index < parts.length; index++) if (filePaths.has(parts.slice(0, index).join('/').toLowerCase()))
      throw fail('update_archive_path_invalid', 'The update archive contains conflicting file and directory paths.');
  }
  return files;
}

const extractionScript = `param([string]$Mode,[string]$Archive,[string]$Output,[string]$Metadata,[string]$Approved,[string]$ExpectedHash)
$ErrorActionPreference='Stop'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$hashInput=[IO.File]::OpenRead($Archive); $hasher=[Security.Cryptography.SHA256]::Create()
try {$actualHash=[BitConverter]::ToString($hasher.ComputeHash($hashInput)).Replace('-','').ToLowerInvariant()} finally {$hasher.Dispose();$hashInput.Dispose()}
if ($actualHash -ne $ExpectedHash) { throw 'Archive changed' }
$zip=[IO.Compression.ZipFile]::OpenRead($Archive)
try {
  if ($zip.Entries.Count -gt 40000) { throw 'Too many entries' }
  if ($Mode -eq 'Inspect') {
    $rows=@($zip.Entries | ForEach-Object {
      $attributes=[BitConverter]::ToUInt32([BitConverter]::GetBytes([int]$_.ExternalAttributes),0)
      $kind=($attributes -shr 16) -band 61440
      [ordered]@{name=$_.FullName;size=$_.Length;directory=$_.FullName.EndsWith('/');link=(($kind -ne 0 -and $kind -ne 32768 -and $kind -ne 16384) -or (($attributes -band 1024) -ne 0))}
    })
    [IO.File]::WriteAllText($Metadata,(ConvertTo-Json -InputObject $rows -Compress -Depth 4),[Text.UTF8Encoding]::new($false))
  } elseif ($Mode -eq 'Extract') {
    $rows=Get-Content -LiteralPath $Approved -Raw | ConvertFrom-Json
    $byName=@{}; foreach($entry in $zip.Entries) { $byName[$entry.FullName]=$entry }
    foreach($row in $rows) {
      $entry=$byName[$row.name]; if ($null -eq $entry -or $entry.Length -ne $row.size) { throw 'Archive changed' }
      $target=[IO.Path]::GetFullPath([IO.Path]::Combine($Output,$row.path.Replace('/',[IO.Path]::DirectorySeparatorChar)))
      $prefix=[IO.Path]::GetFullPath($Output).TrimEnd([IO.Path]::DirectorySeparatorChar)+[IO.Path]::DirectorySeparatorChar
      if (-not $target.StartsWith($prefix,[StringComparison]::OrdinalIgnoreCase)) { throw 'Path escaped' }
      [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($target)) | Out-Null
      $input=$entry.Open(); $file=[IO.File]::Open($target,[IO.FileMode]::CreateNew,[IO.FileAccess]::Write,[IO.FileShare]::None)
      try {
        $buffer=New-Object byte[] 65536; $total=[long]0
        while (($count=$input.Read($buffer,0,$buffer.Length)) -gt 0) {
          $total+=$count; if ($total -gt $row.size -or $total -gt 268435456) { throw 'Expanded file exceeded size limit' }
          $file.Write($buffer,0,$count)
        }
        if ($total -ne $row.size) { throw 'Expanded file length mismatch' }
      } finally {$file.Dispose();$input.Dispose()}
    }
  } else { throw 'Invalid extraction mode' }
} finally {$zip.Dispose()}
`;

async function downloadArchive(path, url, fetchImpl, onPhase) {
  let response;
  try { response = await fetchImpl(url, { redirect: 'error', signal: AbortSignal.timeout(300000), headers: { Accept: 'application/zip', 'User-Agent': 'AWIW-updater' } }); }
  catch { throw fail('update_download_failed', 'The pinned AWIW source archive could not be downloaded.', 503); }
  const length = Number(response.headers.get('content-length'));
  if (!response.ok || !response.body || (Number.isFinite(length) && length > maxArchive)) {
    await response.body?.cancel().catch(() => {});
    throw fail('update_download_failed', 'The pinned AWIW source archive was unavailable or exceeded its size limit.', 503);
  }
  const handle = await open(path, 'wx'), reader = response.body.getReader(), hash = createHash('sha256');
  let size = 0, lastReportAt = -Infinity, lastReportedSize = -1;
  try {
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > maxArchive) throw fail('update_archive_too_large', 'The AWIW source archive exceeds its download limit.');
      let written = 0;
      while (written < value.byteLength) {
        const result = await handle.write(value, written, value.byteLength - written);
        if (!result.bytesWritten) throw fail('update_download_failed', 'The AWIW source archive could not be saved completely.', 503);
        written += result.bytesWritten;
      }
      hash.update(value);
      const now = Date.now();
      // Progress persistence is best-effort and bounded to four updates per
      // second. Always deliver the final known byte count, even within that gap.
      if (now - lastReportAt >= 250 || (length > 0 && size === length)) {
        await onPhase({ phase: 'downloading', progress: length > 0 ? { completed: size, total: length } : null });
        lastReportAt = now; lastReportedSize = size;
      }
    }
    if (!size || (length > 0 && size !== length)) throw fail('update_download_failed', 'The AWIW source archive download was incomplete.', 503);
    if (length > 0 && lastReportedSize !== size) await onPhase({ phase: 'downloading', progress: { completed: size, total: length } });
    await handle.sync(); return hash.digest('hex');
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error.code?.startsWith('update_')) throw error;
    throw fail('update_download_failed', 'The AWIW source archive download could not finish.', 503);
  } finally { reader.releaseLock(); await handle.close(); }
}

async function stagedFiles(root) {
  const result = [];
  async function visit(directory, prefix = '') {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = prefix + entry.name;
      if (path === 'node_modules') continue;
      if (entry.isSymbolicLink()) throw fail('update_linked_path', 'The staged update contains a linked path.');
      if (entry.isDirectory()) await visit(join(directory, entry.name), path + '/');
      else if (entry.isFile()) result.push(path);
      else throw fail('update_source_file_invalid', 'The staged update contains an unsupported file.');
    }
  }
  await visit(root); return result.sort();
}

async function prepareDependencies({ stageRoot, nodeExecutable, run }) {
  const npmCli = join(dirname(nodeExecutable), 'node_modules', 'npm', 'bin', 'npm-cli.js');
  if (await absent(npmCli)) throw fail('update_npm_unavailable', 'The AWIW-owned Node installation needs its matching npm before updating.');
  await ensureUnlinked(npmCli);
  try {
    const result = await run(nodeExecutable, [npmCli, 'ci', '--include=prod', '--include=optional', '--omit=dev', '--no-audit', '--no-fund'], { cwd: stageRoot, windowsHide: true, timeout: 600000 });
    if (result?.code && result.code !== 0) throw new Error('Dependency installation failed');
  } catch { throw fail('update_dependencies_failed', 'The new AWIW dependencies could not be prepared. The current installation has not been replaced.'); }
}

export async function revalidateInstall({ appRoot, plan, run = runCommand } = {}) {
  if (!plan?.install || !Array.isArray(plan.oldFiles) || !Array.isArray(plan.files)) throw fail('update_plan_invalid', 'The prepared update has no valid source snapshot.');
  const current = await inspectInstall({ appRoot, run });
  if (current.kind !== plan.install.kind || (current.kind === 'git-source' && (current.head !== plan.install.head || current.branch !== plan.install.branch)))
    throw fail('update_source_changed', 'The installed source changed while the update was being prepared. Check updates again.');
  const previous = [...plan.oldFiles].sort(byPath);
  if (previous.length !== current.files.length || previous.some((file, index) => file.path !== current.files[index].path || file.sha256 !== current.files[index].sha256 || file.size !== current.files[index].size))
    throw fail('update_source_changed', 'The installed product files changed while the update was being prepared. Check updates again.');
  const owned = new Set(previous.map(file => file.path.toLowerCase()));
  for (const file of plan.files) {
    const target = await inside(appRoot, file.path);
    if (!owned.has(file.path.toLowerCase()) && !await absent(target)) throw fail('update_local_file_collision', 'A new update file conflicts with an unowned local file. Preserve that file before updating.');
  }
  return current;
}

export async function prepareRelease({ appRoot, operationDir, release, nodeExecutable = process.execPath, onPhase = () => {},
  fetchImpl = fetch, run = runCommand, installDependencies = prepareDependencies } = {}) {
  if (!isAbsolute(operationDir || '') || !/^[a-f0-9]{40}$/.test(release?.commitSha || '') || !parseUpdateVersion(release?.version))
    throw fail('update_release_identity_invalid', 'The prepared release does not identify a valid official AWIW commit.');
  const archiveUrl = 'https://codeload.github.com/chkeeho80/AWIW-WEB/zip/' + release.commitSha;
  if (release.archiveUrl !== archiveUrl) throw fail('update_release_identity_invalid', 'The update archive does not belong to the pinned official AWIW release.');
  const report = async value => { try { await onPhase(value); } catch { /* Progress must not fail source preparation. */ } };
  const install = await inspectInstall({ appRoot, run });
  if (install.kind === 'unsupported') throw fail(install.reason, install.message);
  const installedPackage = await readJson(join(appRoot, 'package.json'), 1024 * 1024);
  if (compareUpdateVersions(release.version, installedPackage.version) <= 0)
    throw fail('update_version_not_newer', 'The selected release is not newer than the installed AWIW version. Check updates again.');
  if (install.kind === 'git-source') {
    await report({ phase: 'checking-source', progress: null });
    await command(run, install.gitExecutable, ['fetch', '--no-tags', 'origin', release.commitSha], appRoot);
    await command(run, install.gitExecutable, ['merge-base', '--is-ancestor', install.head, release.commitSha], appRoot, 'update_git_not_fast_forward');
  }
  const directory = await ensureUnlinked(operationDir, { create: true }), stageRoot = join(directory, 'stage');
  if (!await absent(stageRoot)) throw fail('update_stage_exists', 'This update already has prepared files. Recover the original update instead of preparing it again.');
  await mkdir(stageRoot);
  const archive = join(directory, 'source.zip'), script = join(directory, 'expand-source.ps1'), metadata = join(directory, 'archive-entries.json'), approved = join(directory, 'approved-entries.json');
  await report({ phase: 'downloading', progress: null });
  const archiveHash = await downloadArchive(archive, archiveUrl, fetchImpl, report);
  await writeFile(script, extractionScript, { flag: 'wx' });
  const powershell = process.platform === 'win32' ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe') : 'powershell';
  const expand = async mode => {
    try {
      const result = await run(powershell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script,
        '-Mode', mode, '-Archive', archive, '-Output', stageRoot, '-Metadata', metadata, '-Approved', approved, '-ExpectedHash', archiveHash], { cwd: directory, windowsHide: true });
      if (result?.code && result.code !== 0) throw new Error('Archive operation failed');
    } catch { throw fail('update_archive_invalid', 'The pinned AWIW source archive could not be validated and expanded safely.'); }
  };
  await report({ phase: 'validating-archive', progress: null });
  await expand('Inspect');
  const entries = validateUpdateArchiveEntries(await readJson(metadata, 12 * 1024 * 1024));
  await writeFile(approved, JSON.stringify(entries), { flag: 'wx' });
  await expand('Extract');
  const files = await sourceFiles(stageRoot), extracted = await stagedFiles(stageRoot);
  if (extracted.length !== files.length || extracted.some((path, index) => path !== files.map(item => item.path).sort()[index]))
    throw fail('update_source_manifest_invalid', 'The archive product files differ from its exact source file catalog.');
  const contract = await readJson(join(stageRoot, contractPath), 4096), oldContract = await readJson(join(appRoot, contractPath), 4096);
  if (contract.protocol !== 1 || contract.dataEpoch !== oldContract.dataEpoch || contract.nodeMajor !== oldContract.nodeMajor || contract.nodeMajor !== Number(process.versions.node.split('.')[0]))
    throw fail('update_contract_unsupported', 'This release changes the data format or Node runtime and requires a compatible installer.');
  const pkg = await readJson(join(stageRoot, 'package.json'), 1024 * 1024), lock = await readJson(join(stageRoot, 'package-lock.json'), 8 * 1024 * 1024);
  if (pkg.name !== 'awiw-web' || pkg.version !== release.version || lock.name !== pkg.name || lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version || ![2, 3].includes(lock.lockfileVersion))
    throw fail('update_version_mismatch', 'The pinned release version does not match its package and lock file.');
  const plan = { files, oldFiles: install.files, install: { kind: install.kind, ...(install.head ? { head: install.head, branch: install.branch, gitExecutable: install.gitExecutable } : {}) },
    stageRoot, lockDigest: digest(await readFile(join(stageRoot, 'package-lock.json'))), contract };
  await revalidateInstall({ appRoot, plan, run });
  await report({ phase: 'preparing-dependencies', progress: null });
  await installDependencies({ stageRoot, nodeExecutable, run });
  // npm must not rewrite the selected source or cause untracked product files.
  const after = await sourceFiles(stageRoot), afterPaths = await stagedFiles(stageRoot);
  if (JSON.stringify(after) !== JSON.stringify(files) || JSON.stringify(afterPaths) !== JSON.stringify(extracted))
    throw fail('update_stage_changed', 'The prepared source files changed while dependencies were being installed.');
  await revalidateInstall({ appRoot, plan, run });
  await report({ phase: 'ready', progress: { percent: 100 } });
  return plan;
}
