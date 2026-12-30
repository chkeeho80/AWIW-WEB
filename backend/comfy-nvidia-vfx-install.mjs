import { createHash, randomUUID } from 'node:crypto';
import { promises as fs, createWriteStream } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import { Readable, Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { strictlyInsidePath } from './file-paths.mjs';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const commit = '38d790ded00650681fa3645362efe28c8560cf40';
const files = [
  ['README.md', 10395, '27a55a163cd5596f0d0e21673148f422b45d71e57fc87fa4a456ac98477421e3'],
  ['LICENSE', 11357, 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4'],
  ['requirements.txt', 16, '4459452b3177872cfb5fe49351702d29572379fd0b7c23274ef16ea8dac3f223'],
  ['pyproject.toml', 588, '6f04272768147c6cf075df2496ce21999ed65bb2739da9bc642a992d3c9b3fda'],
  ['__init__.py', 17513, '06a883d3c48f560503b7fc1b70c9f926d65037526f330f06078fa475b5f895e0'],
  ['example_workflows/rtx_video_upscale.json', 6800, 'c67bdd52cf7381637a93519ab81529fd7e1492344c88512168f5ff69009d009a'],
].map(([path, bytes, sha256]) => ({ path, bytes, sha256,
  url: `https://raw.githubusercontent.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes/${commit}/${path}` }));
export const NVIDIA_VFX_PROFILE = Object.freeze({ id: 'official-vfx-38d790de-sdk0200-win64-v1', commit, version: '0.2.1',
  extension: 'ComfyUI_Nvidia_VFX_Nodes', sdkVersion: '0.2.0.0',
  wheel: { filename: 'nvidia_vfx-0.2.0.0-cp312-abi3-win_amd64.whl', bytes: 435807359,
    sha256: 'cebaa12411f7e22b39293205c5c4d07b8073d14ca1e0e7727ee4375207a36445',
    url: 'https://pypi.nvidia.com/nvidia-vfx/nvidia_vfx-0.2.0.0-cp312-abi3-win_amd64.whl' }, files,
  documentation: 'https://github.com/Comfy-Org/ComfyUI_Nvidia_VFX_Nodes',
  licenseUrl: 'https://pypi.org/project/nvidia-vfx/0.2.0.0/' });
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const failure = message => appFail(409, message);
const within = (root, value) => { const result = resolve(root, value);
  if (!strictlyInsidePath(root, result)) throw failure('RTX VSR installation path escapes its owner.'); return result; };
async function unlinked(root, target) {
  let current = root;
  for (const part of relative(root, target).split(sep)) { current = join(current, part);
    try { if ((await fs.lstat(current)).isSymbolicLink()) throw failure('Linked RTX VSR installation paths are not supported.'); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
  }
}
export function runNvidiaPython(python, args, { signal, timeoutMs = 180000 } = {}) {
  return new Promise((resolveRun, reject) => {
    let child, length = 0, output = '', errors = '', settled = false, pendingError;
    const finish = (error, result) => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolveRun(result); };
    const stop = error => { pendingError ||= error; if (child) child.kill(); else finish(pendingError); };
    const abort = () => stop(failure('RTX VSR preparation was stopped.'));
    const timer = setTimeout(() => stop(failure('RTX VSR preparation exceeded its time limit.')), timeoutMs);
    if (signal?.aborted) { abort(); return; } signal?.addEventListener('abort', abort, { once: true });
    try { child = spawn(python, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PYTHONUTF8: '1', PYTHONDONTWRITEBYTECODE: '1', PIP_DISABLE_PIP_VERSION_CHECK: '1' } }); }
    catch (error) { finish(error); return; }
    const collect = (data, error) => { length += data.length; if (length > 2 * 1024 ** 2) { stop(failure('RTX VSR preparation output exceeded its limit.')); return; }
      if (error) errors = (errors + data.toString()).slice(-8192); else output += data.toString(); };
    child.stdout.on('data', data => collect(data, false)); child.stderr.on('data', data => collect(data, true));
    child.once('error', error => finish(error)); child.once('close', code => pendingError ? finish(pendingError) : code === 0 ? finish(null, output) : finish(failure(`RTX VSR Python preparation failed: ${errors.slice(-2000) || output.slice(-2000)}`)));
  });
}
const probeCode = `import importlib.metadata as m,json,sys,struct,platform
def version(name):
 try:return m.version(name)
 except m.PackageNotFoundError:return None
print(json.dumps({'python':list(sys.version_info[:3]),'bits':struct.calcsize('P')*8,'platform':sys.platform,'machine':platform.machine(),'torch':version('torch'),'sdk':version('nvidia-vfx')}))`;
export async function inspectNvidiaVfxInstall({ comfyRoot, python, runPython = runNvidiaPython, signal } = {}) {
  if (process.platform !== 'win32') throw failure('Automatic RTX VSR preparation supports local Windows x64 installations. Use the official extension instructions for this environment.');
  const root = await fs.realpath(resolve(comfyRoot));
  if (!(await fs.lstat(join(root, 'main.py'))).isFile()) throw failure('Choose a local ComfyUI installation.');
  const expected = join(root, 'venv', 'Scripts', 'python.exe');
  if (resolve(python).toLowerCase() !== expected.toLowerCase()) throw failure('Automatic RTX VSR preparation requires this ComfyUI folder’s own venv Python.');
  await unlinked(root, expected); await unlinked(root, join(root, 'custom_nodes', NVIDIA_VFX_PROFILE.extension));
  const runtime = JSON.parse(await runPython(python, ['-c', probeCode], { signal }));
  if (runtime.platform !== 'win32' || runtime.bits !== 64 || runtime.machine?.toLowerCase() !== 'amd64'
    || runtime.python[0] !== 3 || runtime.python[1] < 12) throw failure('This RTX VSR package requires Windows x64 and Python 3.12 or later.');
  if (!/\+cu(?:13\d|[2-9]\d\d)/.test(runtime.torch || '')) throw failure('RTX VSR requires CUDA 13 or newer PyTorch. Existing Torch was preserved.');
  if (runtime.sdk && runtime.sdk !== NVIDIA_VFX_PROFILE.sdkVersion) throw failure('A different NVIDIA VFX SDK is already installed. It was preserved; review that installation before changing it.');
  const target = within(root, `custom_nodes/${NVIDIA_VFX_PROFILE.extension}`);
  let receipt = null;
  try { receipt = JSON.parse(await fs.readFile(join(target, '.awiw-vfx-install.json'), 'utf8')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  let complete = true;
  for (const item of files) {
    const filename = within(target, item.path); await unlinked(root, filename);
    let bytes; try { bytes = await fs.readFile(filename); } catch (error) { if (error.code !== 'ENOENT') throw error; complete = false; continue; }
    if (bytes.length === item.bytes && hash(bytes) === item.sha256) continue;
    complete = false;
    if (!receipt?.files?.some(previous => previous.path === item.path && previous.sha256 === hash(bytes))) throw failure(`The existing ${NVIDIA_VFX_PROFILE.extension}/${item.path} was modified. It was preserved.`);
  }
  return { root, target, python, runtime, sourceInstalled: complete, installed: complete && runtime.sdk === NVIDIA_VFX_PROFILE.sdkVersion };
}
export async function downloadVerified(item, target, { fetcher, signal, onProgress }) {
  try { const existing = await fs.readFile(target); if (existing.length === item.bytes && hash(existing) === item.sha256) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  // Given up when nothing arrives for a minute, not when it takes long.
  const quiet = new AbortController(); let timer; const heard = () => { clearTimeout(timer); timer = setTimeout(() => quiet.abort(failure('The official RTX VSR download stopped responding. Try again.')), 60000); }; heard();
  signal = AbortSignal.any([signal || new AbortController().signal, quiet.signal]);
  const response = await fetcher(item.url, { redirect: 'error', signal }).catch(error => { clearTimeout(timer); throw error; });
  if (!response.ok || !response.body) { clearTimeout(timer); throw failure(`The official RTX VSR download failed (${response.status}).`); }
  let size = 0, lastReport = 0; const digest = createHash('sha256'), temporary = target + '.' + randomUUID() + '.part';
  try {
    await pipeline(Readable.fromWeb(response.body), new Transform({ transform(chunk, _, callback) {
      heard(); size += chunk.length; if (size > item.bytes) { callback(failure('The official RTX VSR download exceeded its expected size.')); return; }
      digest.update(chunk); if (size - lastReport > 4 * 1024 ** 2) { lastReport = size; onProgress({ stage: 'downloading', downloadedBytes: size, downloadBytes: item.bytes }); } callback(null, chunk);
    } }), createWriteStream(temporary, { flags: 'wx' }), { signal });
    if (size !== item.bytes || digest.digest('hex') !== item.sha256) throw failure('The official RTX VSR download did not match its pinned SHA256. Nothing was installed.');
    await replaceAtomicFile(temporary, target);
  } finally { clearTimeout(timer); await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
}
export async function installNvidiaVfx({ comfyRoot, python, cacheDir, signal, beforeMutate = async () => {},
  onProgress = () => {}, fetcher = fetch, runPython = runNvidiaPython, download = downloadVerified } = {}) {
  onProgress({ stage: 'checking' });
  const current = await inspectNvidiaVfxInstall({ comfyRoot, python, runPython, signal });
  await fs.mkdir(cacheDir, { recursive: true }); const cache = await fs.realpath(cacheDir);
  const staged = [];
  for (const item of [...files, NVIDIA_VFX_PROFILE.wheel]) {
    const target = within(cache, item.filename || item.path.replaceAll('/', '-')); await unlinked(cache, target);
    await download(item, target, { fetcher, signal, onProgress }); staged.push({ item, target });
  }
  await beforeMutate(); await unlinked(current.root, current.target);
  const latest = await inspectNvidiaVfxInstall({ comfyRoot, python, runPython, signal });
  if (JSON.stringify(latest.runtime) !== JSON.stringify(current.runtime)) throw failure('The ComfyUI Python environment changed during preparation. Nothing was replaced.');
  onProgress({ stage: 'installing' });
  await beforeMutate();
  if (!current.runtime.sdk) await runPython(python, ['-m', 'pip', 'install', '--no-deps', '--no-index', '--disable-pip-version-check', join(cache, NVIDIA_VFX_PROFILE.wheel.filename)], { signal });
  const after = JSON.parse(await runPython(python, ['-c', probeCode], { signal }));
  if (after.torch !== current.runtime.torch || after.sdk !== NVIDIA_VFX_PROFILE.sdkVersion) throw failure('RTX VSR package verification failed. Existing model files were not changed.');
  await runPython(python, ['-c', 'import torch; import nvvfx; print("NVIDIA VFX import verified")'], { signal });
  await beforeMutate(); await fs.mkdir(current.target, { recursive: true });
  for (const { item, target } of staged.filter(entry => entry.item.path)) {
    const destination = within(current.target, item.path); await unlinked(current.root, destination); await beforeMutate();
    await fs.mkdir(dirname(destination), { recursive: true });
    const bytes = await fs.readFile(target); if (bytes.length !== item.bytes || hash(bytes) !== item.sha256) throw failure('RTX VSR staged source changed.');
    await fs.writeFile(destination, bytes);
  }
  const receipt = { profile: NVIDIA_VFX_PROFILE.id, commit, sdkVersion: after.sdk, torchBefore: current.runtime.torch,
    torchAfter: after.torch, installedAt: new Date().toISOString(), files: files.map(({ path, bytes, sha256 }) => ({ path, bytes, sha256 })) };
  await beforeMutate(); await unlinked(current.root, join(current.target, '.awiw-vfx-install.json'));
  const receiptTemporary = join(current.target, '.awiw-vfx-install-' + randomUUID() + '.tmp');
  await fs.writeFile(receiptTemporary, JSON.stringify(receipt, null, 2), { flag: 'wx' });
  await replaceAtomicFile(receiptTemporary, join(current.target, '.awiw-vfx-install.json'));
  onProgress({ stage: 'installed' }); return receipt;
}
