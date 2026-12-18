import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

// An optional, app-managed component: LatentSync 1.6 redraws the mouth of a video that is already made so it follows a
// vocal track, and Demucs separates that vocal track from a song. Nothing is installed or downloaded until someone asks
// for it (prepare); it lives in runtimes/lipsync, beside ComfyUI and not inside it (its pinned packages would break
// ComfyUI's), and borrows the built-in ComfyUI's torch the way the Voice runtime does.
export const LIPSYNC_SOURCE = 'https://github.com/bytedance/LatentSync.git';
export const LIPSYNC_SOURCE_COMMIT = 'a229c3948406bc2cf6eaf4873e662e70c6a04746';
export const LIPSYNC_VERSION = 'latentsync-1.6+htdemucs_ft-awiw1';
// What a person is told before they say yes: roughly what is downloaded, once.
export const LIPSYNC_DOWNLOAD_GB = 7;
const fail = (message, statusCode = 503, code) => Object.assign(new Error(message), { statusCode, ...(code ? { code } : {}) });
const pythonAt = root => path.join(root, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const absolute = value => typeof value === 'string' && value.length <= 4096 && path.isAbsolute(value);
const exists = async file => { try { await fs.access(file); return true; } catch { return false; } };

// timeoutMs is how long the process may print nothing (pip, model downloads and the lip-sync steps print as they go): a long
// song or a slow download that keeps reporting is not stopped, a process that has gone quiet is.
export function runLipsyncProcess(executable, args, { cwd, env = {}, signal, timeoutMs = 600000, onLine } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fail('Stopped.', 499));
    const child = spawn(executable, args, { cwd, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, PYTHONNOUSERSITE: '1', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1', ...env } });
    let tail = '', stopped, settled = false, buffer = '';
    const keep = text => { still(); tail = (tail + text).slice(-8000); buffer += text; const lines = buffer.split(/\r?\n|\r/); buffer = lines.pop(); for (const line of lines) if (line.trim()) try { onLine?.(line); } catch { /* progress only */ } };
    const stop = error => { stopped ??= error; child.kill(); };
    const abort = () => stop(fail('Stopped.', 499));
    let timer; const still = () => { clearTimeout(timer); if (settled) return; timer = setTimeout(() => stop(fail(`The lip-sync runtime printed nothing for ${Math.max(1, Math.round(timeoutMs / 60000))} minutes, so it was stopped.`, 408)), timeoutMs); };
    still();
    signal?.addEventListener('abort', abort, { once: true });
    const finish = error => { if (settled) return; settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); error ? reject(error) : resolve(tail); };
    child.stdout.on('data', bytes => keep(bytes.toString('utf8')));
    child.stderr.on('data', bytes => keep(bytes.toString('utf8')));
    child.on('error', () => finish(fail('The lip-sync runtime could not start. Prepare it again.')));
    child.on('close', code => finish(stopped || (code === 0 ? null : Object.assign(fail('The lip-sync runtime failed: ' + tail.trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ').slice(-600), 502), { log: tail }))));
  });
}

export function createLipsyncRuntime({ appRoot, getBasePython = async () => '', ffmpegPath = '', git: gitCommand = 'git', runProcess = runLipsyncProcess } = {}) {
  if (!absolute(appRoot)) throw new TypeError('The lip-sync runtime needs the application folder.');
  const app = path.resolve(appRoot), resources = path.join(app, 'resources/awiw-lipsync-runtime'), root = path.join(app, 'runtimes/lipsync');
  const venv = path.join(root, 'venv'), python = pythonAt(venv), source = path.join(root, 'source'), receipt = path.join(root, 'ready.json'), temp = path.join(root, 'temp');
  const env = { HF_HOME: path.join(root, 'hf'), TORCH_HOME: path.join(root, 'torch'), PATH: [ffmpegPath ? path.dirname(ffmpegPath) : '', process.env.PATH || ''].filter(Boolean).join(path.delimiter) };
  let preparation = null, phase = '', detail = '', lastError = '', closed = false, tail = Promise.resolve();
  const controllers = new Set();
  async function ready() {
    try { const value = JSON.parse(await fs.readFile(receipt, 'utf8')); return value.version === LIPSYNC_VERSION && value.sourceCommit === LIPSYNC_SOURCE_COMMIT && await exists(python) && await exists(path.join(source, 'checkpoints/latentsync_unet.pt')); }
    catch { return false; }
  }
  async function base() { let value; try { value = await getBasePython(); } catch { return ''; } return absolute(value) && await exists(value) ? value : ''; }
  async function status() {
    const done = !preparation && await ready(), canPrepare = done || Boolean(await base());
    const state = preparation ? 'preparing' : done ? 'ready' : lastError ? 'failed' : 'not-prepared';
    return { state, ready: done, phase: preparation ? phase : '', detail: preparation ? detail : '', error: preparation ? '' : lastError, canPrepare, downloadGB: LIPSYNC_DOWNLOAD_GB,
      reason: canPrepare ? '' : 'Prepare the built-in ComfyUI first: lip sync uses its Python and GPU libraries.', version: LIPSYNC_VERSION };
  }
  // Explicit only: someone pressed "prepare" (or said yes to it). Steps that are already done are skipped, so a
  // preparation that failed half way goes on from where it stopped.
  async function prepare() {
    if (closed) throw fail('The app is closing.');
    if (preparation || await ready()) return status();
    const basePython = await base(); if (!basePython) throw fail('Prepare the built-in ComfyUI first: lip sync uses its Python and GPU libraries.', 409, 'lipsync_base_missing');
    const controller = new AbortController(); controllers.add(controller); lastError = '';
    const step = (name, text = '') => { phase = name; detail = text; };
    preparation = (async () => {
      const signal = controller.signal; await fs.mkdir(root, { recursive: true });
      step('source');
      const managedGit = path.join(app, 'runtimes/native/tools/git/cmd/git.exe'), git = process.platform === 'win32' && await exists(managedGit) ? managedGit : gitCommand;
      if (!await exists(path.join(source, '.git'))) await runProcess(git, ['clone', '--filter=blob:none', '--no-checkout', LIPSYNC_SOURCE, source], { signal, timeoutMs: 600000 });
      await runProcess(git, ['-C', source, 'fetch', '--depth', '1', 'origin', LIPSYNC_SOURCE_COMMIT], { signal, timeoutMs: 600000 }).catch(() => {});
      await runProcess(git, ['-C', source, 'checkout', '--detach', LIPSYNC_SOURCE_COMMIT], { signal, timeoutMs: 120000 });
      step('python');
      if (!await exists(python)) await runProcess(basePython, ['-m', 'venv', venv], { signal, timeoutMs: 180000 });
      const site = process.platform === 'win32' ? path.join(venv, 'Lib/site-packages') : path.join(venv, 'lib', (await fs.readdir(path.join(venv, 'lib'))).find(name => /^python3/.test(name)) || 'python3', 'site-packages');
      const baseSite = process.platform === 'win32' ? path.join(path.dirname(path.dirname(basePython)), 'Lib/site-packages') : path.join(path.dirname(path.dirname(basePython)), 'lib', (await fs.readdir(path.join(path.dirname(path.dirname(basePython)), 'lib'))).find(name => /^python3/.test(name)) || 'python3', 'site-packages');
      await fs.writeFile(path.join(site, 'awiw_gpu_runtime.pth'), baseSite + '\n', 'utf8');
      step('packages');
      await runProcess(python, ['-m', 'pip', 'install', '--disable-pip-version-check', '--no-input', '-r', path.join(resources, 'requirements.txt')], { signal, timeoutMs: 30 * 60000, env, onLine: line => { if (/^(Collecting|Downloading|Installing|Successfully)/.test(line.trim())) detail = line.trim().slice(0, 160); } });
      step('models');
      await runProcess(python, [path.join(resources, 'prepare.py')], { cwd: source, signal, timeoutMs: 90 * 60000, env, onLine: line => { if (/^(model|READY)|%\|/.test(line.trim())) detail = line.trim().slice(-160); } });
      const temporary = `${receipt}.${randomUUID()}.part`;
      await fs.writeFile(temporary, JSON.stringify({ version: LIPSYNC_VERSION, sourceCommit: LIPSYNC_SOURCE_COMMIT, preparedAt: new Date().toISOString() }) + '\n', { flag: 'wx' }); await replaceAtomicFile(temporary, receipt);
    })().catch(error => { lastError = error?.statusCode === 499 ? 'Preparation was stopped.' : 'Lip sync could not be prepared: ' + (error?.message || 'unknown error').slice(0, 500); })
      .finally(() => { preparation = null; phase = ''; detail = ''; controllers.delete(controller); });
    return status();
  }
  // One at a time: both use most of the GPU.
  const queued = work => { const pending = tail.then(work); tail = pending.catch(() => {}); return pending; };
  const usable = async () => { if (closed) throw fail('The app is closing.'); if (!await ready()) throw fail(`Lip sync is not prepared yet. Prepare it once (about ${LIPSYNC_DOWNLOAD_GB} GB is downloaded).`, 409, 'lipsync_not_prepared'); };
  // The voice of a song without the band: Demucs htdemucs_ft, written as a WAV beside the request.
  function separate({ input, output, signal }) {
    if (!absolute(input) || !absolute(output)) throw fail('Use absolute paths.', 400);
    return queued(async () => {
      await usable(); const work = path.join(temp, 'separate-' + randomUUID()); await fs.mkdir(work, { recursive: true });
      try { const stem = path.join(work, 'vocals.wav'); await runProcess(python, [path.join(resources, 'separate.py'), input, stem], { cwd: work, signal, timeoutMs: 20 * 60000, env });
        if (!await exists(stem)) throw fail('The vocal track was not written.', 502);
        await fs.copyFile(stem, output); return output; }
      finally { await fs.rm(work, { recursive: true, force: true }).catch(() => {}); }
    });
  }
  // The mouth of `video` redrawn to follow `audio` (a voice alone, as long as the video or a little shorter).
  function lipsync({ video, audio, output, guidance = 1.5, steps = 20, seed = 1247, signal }) {
    if (![video, audio, output].every(absolute)) throw fail('Use absolute paths.', 400);
    return queued(async () => {
      await usable(); await fs.mkdir(temp, { recursive: true }); const work = path.join(temp, 'run-' + randomUUID());
      try { await runProcess(python, [path.join(resources, 'lipsync.py'), '--unet_config_path', 'configs/unet/stage2_512.yaml', '--inference_ckpt_path', 'checkpoints/latentsync_unet.pt',
        '--inference_steps', String(Math.round(Math.min(50, Math.max(10, steps)))), '--guidance_scale', String(Math.min(4, Math.max(1, guidance))), '--enable_deepcache', '--seed', String(seed),
        '--video_path', video, '--audio_path', audio, '--video_out_path', output, '--temp_dir', work], { cwd: source, signal, timeoutMs: 30 * 60000, env: { ...env, HF_HUB_OFFLINE: '1' } }); }
      finally { await fs.rm(work, { recursive: true, force: true }).catch(() => {}); }
      if (!await exists(output)) throw fail('The lip-synced video was not written.', 502);
      return output;
    });
  }
  async function close() { closed = true; for (const controller of controllers) controller.abort(); await Promise.allSettled([preparation, tail]); }
  return { status, prepare, separate, lipsync, close };
}
