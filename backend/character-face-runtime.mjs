import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { spawn } from 'node:child_process';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const CHARACTER_FACE_MODEL_VERSION = 'yunet-2023mar+sface-2021dec-opencv4.14-v1';
const fail = (message, statusCode = 503) => appFail(statusCode, message);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const pythonAt = root => path.join(root, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const imagePath = value => typeof value === 'string' && value.length <= 4096 && path.isAbsolute(value);

// No shell and no inherited Python import directories. Each inference releases
// its CPU model state when the worker exits, leaving GPU runtimes untouched.
export function runCharacterFaceProcess(executable, args, {input = '', signal, timeoutMs = 120000, maxOutputBytes = 256 * 1024} = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(fail('Face comparison was cancelled.', 499));
    const child = spawn(executable, args, {windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: {
      ...process.env, PYTHONNOUSERSITE: '1', PYTHONUTF8: '1', PYTHONUNBUFFERED: '1',
      PYTHONDONTWRITEBYTECODE: '1', PYTHONPATH: '', CUDA_VISIBLE_DEVICES: '', OPENCV_LOG_LEVEL: 'ERROR',
    }});
    let output = '', outputSize = 0, errorSize = 0, stopped, settled = false;
    const stop = error => { stopped ??= error; child.kill(); };
    const abort = () => stop(fail('Face comparison was cancelled.', 499));
    const timer = setTimeout(() => stop(fail('The local face comparison timed out.', 408)), timeoutMs);
    signal?.addEventListener('abort', abort, {once: true});
    const finish = error => {
      if (settled) return;
      settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
      error ? reject(error) : resolve(output);
    };
    child.stdout.on('data', bytes => {
      outputSize += bytes.length;
      if (outputSize > maxOutputBytes) return stop(fail('The face worker response was too large.', 502));
      output += bytes.toString('utf8');
    });
    child.stderr.on('data', bytes => {
      errorSize += bytes.length;
      if (errorSize > 1024 * 1024) stop(fail('The face worker output exceeded its limit.', 502));
    });
    child.stdin.on('error', () => {});
    child.on('error', () => finish(fail('The managed face runtime could not start. Prepare it again.')));
    child.on('close', code => finish(stopped || (code === 0 ? null : fail('The managed face runtime failed. Prepare it again.'))));
    child.stdin.end(input);
    if (signal?.aborted) abort();
  });
}

/** Explicit preparation only. Reads never download or install dependencies. */
export function createCharacterFaceRuntime({appRoot, dataDir, getBasePython = async () => '', runProcess = runCharacterFaceProcess, fetchImpl = globalThis.fetch} = {}) {
  if (!imagePath(appRoot) || !imagePath(dataDir) || typeof getBasePython !== 'function') throw new TypeError('Use managed application paths and a local Python provider.');
  const app = path.resolve(appRoot), source = path.join(app, 'resources/awiw-face-runtime');
  const runtimeRoot = path.join(app, 'runtimes/face-similarity'), venvRoot = path.join(runtimeRoot, 'venv');
  const modelsRoot = path.join(runtimeRoot, 'models'), python = pythonAt(venvRoot), receiptPath = path.join(runtimeRoot, 'ready.json');
  const worker = path.join(source, 'worker.py');
  let closed = false, preparation = null, prepareAdmission = null, verification = null, phase = '', lastError = '', verifiedFingerprint = '', readyCache = false, compareTail = Promise.resolve();
  const controllers = new Set();
  const open = () => { if (closed) throw fail('Face comparison is closing.'); };
  let manifestPromise;
  function manifest() {
    return manifestPromise ??= fs.readFile(path.join(source, 'models.json'), 'utf8').then(raw => {
      const value = JSON.parse(raw);
      if (value.modelVersion !== CHARACTER_FACE_MODEL_VERSION || value.models?.length !== 2
        || !value.models.every(model => /^[a-z0-9_]+\.onnx$/.test(model.name) && /^[a-f0-9]{64}$/.test(model.sha256)
          && Number.isSafeInteger(model.bytes) && model.bytes > 0 && model.bytes < 64 * 1024 * 1024
          && new URL(model.url).origin === 'https://media.githubusercontent.com')) throw fail('The face runtime model manifest is invalid.');
      return value;
    });
  }
  // Never create or replace files through a user junction/symlink.
  async function ownedDirectory(target, create = false) {
    const local = path.relative(app, target);
    if (!local || local.startsWith('..') || path.isAbsolute(local)) throw fail('Invalid managed face runtime path.');
    let cursor = app;
    for (const segment of local.split(path.sep)) {
      cursor = path.join(cursor, segment);
      try { const stat = await fs.lstat(cursor); if (!stat.isDirectory() || stat.isSymbolicLink()) throw fail('The face runtime directory must be a local managed folder.'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; if (!create) return false; await fs.mkdir(cursor); }
    }
    return true;
  }
  async function plainFile(filename, maxBytes) {
    try { const stat = await fs.lstat(filename); return stat.isFile() && !stat.isSymbolicLink() && stat.size > 0 && stat.size <= maxBytes ? stat : null; }
    catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) return null; throw error; }
  }
  async function basePython() {
    let supplied; try { supplied = await getBasePython(); } catch { return ''; }
    return imagePath(supplied) && await plainFile(supplied, 100 * 1024 * 1024) ? supplied : '';
  }
  async function inspect() {
    if (!await ownedDirectory(runtimeRoot) || !await ownedDirectory(path.dirname(python)) || !await ownedDirectory(modelsRoot) || !await plainFile(python, 100 * 1024 * 1024) || !await plainFile(receiptPath, 32768)) return false;
    const config = await manifest(), signatures = [];
    for (const filename of [python, receiptPath, worker, ...config.models.map(model => path.join(modelsRoot, model.name))]) {
      const stat = await plainFile(filename, 100 * 1024 * 1024);
      if (!stat) return false;
      signatures.push([filename, stat.size, stat.mtimeMs, stat.ctimeMs]);
    }
    const fingerprint = JSON.stringify(signatures);
    if (fingerprint === verifiedFingerprint) return readyCache;
    if (verification?.fingerprint === fingerprint) return verification.promise;
    const pending = (async () => {
      const receipt = JSON.parse(await fs.readFile(receiptPath, 'utf8'));
      if (receipt.modelVersion !== CHARACTER_FACE_MODEL_VERSION || receipt.workerSha256 !== digest(await fs.readFile(worker))) return false;
      for (const model of config.models) {
        const bytes = await fs.readFile(path.join(modelsRoot, model.name));
        if (bytes.length !== model.bytes || digest(bytes) !== model.sha256) return false;
      }
      open(); const controller = new AbortController(); controllers.add(controller);
      try {
        const probe = JSON.parse(await runProcess(python, ['-I', worker, '--probe'], {signal:controller.signal, timeoutMs: 30000}));
        if (probe.ready !== true || probe.modelVersion !== CHARACTER_FACE_MODEL_VERSION || probe.opencv !== '4.14.0' || probe.numpy !== '2.5.2') return false;
      } finally { controllers.delete(controller); }
      verifiedFingerprint = fingerprint; readyCache = true; return true;
    })();
    verification = {fingerprint, promise:pending};
    try { return await pending; } finally { if (verification?.promise === pending) verification = null; }
  }
  async function status() {
    open();
    let ready = false;
    if (!preparation) { try { ready = await inspect(); } catch { ready = false; } }
    const canPrepare = ready || Boolean(await basePython());
    const state = preparation ? 'preparing' : ready ? 'ready' : lastError ? 'failed' : 'not-prepared';
    return {state, status: state, ready, phase: preparation ? phase : '', error: lastError, canPrepare,
      reason: !canPrepare ? 'Prepare the built-in ComfyUI Python environment first.' : '', modelVersion: CHARACTER_FACE_MODEL_VERSION, modelRevision: CHARACTER_FACE_MODEL_VERSION};
  }
  async function download(model, signal) {
    const target = path.join(modelsRoot, model.name);
    if (await plainFile(target, model.bytes)) {
      const bytes = await fs.readFile(target);
      if (bytes.length === model.bytes && digest(bytes) === model.sha256) return;
    }
    const temporary = path.join(modelsRoot, `${model.name}.${randomUUID()}.part`);
    let file;
    try {
      const response = await fetchImpl(model.url, {redirect: 'error', signal});
      if (!response.ok || !response.body) throw fail('A face comparison model could not be downloaded. Retry preparation.');
      file = await fs.open(temporary, 'wx');
      const hash = createHash('sha256'); let total = 0;
      for await (const chunk of response.body) {
        total += chunk.length;
        if (total > model.bytes) throw fail('The face comparison model size did not match.');
        hash.update(chunk); await file.writeFile(chunk);
      }
      await file.close(); file = null;
      if (total !== model.bytes || hash.digest('hex') !== model.sha256) throw fail('The face comparison model checksum did not match.');
      // Preserve a damaged prior installation rather than silently deleting it.
      try { await fs.lstat(target); await fs.rename(target, `${target}.previous-${randomUUID()}`); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      await replaceAtomicFile(temporary, target);
    } finally { await file?.close(); try { await fs.unlink(temporary); } catch (error) { if (error.code !== 'ENOENT') throw error; } }
  }
  async function beginPreparation() {
    open(); if (preparation) return status();
    if (await inspect().catch(() => false)) return status();
    const base = await basePython();
    if (!base) throw fail('Prepare the built-in ComfyUI Python environment first.', 409);
    open();
    const controller = new AbortController(); controllers.add(controller);
    lastError = ''; phase = 'python';
    preparation = (async () => {
      await ownedDirectory(runtimeRoot, true); await ownedDirectory(venvRoot, true); await ownedDirectory(modelsRoot, true);
      // Also over a folder that is there: one that was cut off while it was made has its Python and lacks the rest.
      await runProcess(base, ['-m', 'venv', venvRoot], {signal: controller.signal, timeoutMs: 120000});
      phase = 'packages';
      await runProcess(python, ['-I', '-m', 'pip', '--isolated', '--disable-pip-version-check', 'install', '--no-input', '--no-cache-dir', '--only-binary=:all:', '--index-url', 'https://pypi.org/simple', '-r', path.join(source, 'requirements.txt')], {signal: controller.signal, timeoutMs: 10 * 60 * 1000});
      const config = await manifest(); phase = 'models';
      const timeout = setTimeout(() => controller.abort(), 5 * 60 * 1000);
      try { for (const model of config.models) await download(model, controller.signal); } finally { clearTimeout(timeout); }
      phase = 'checking';
      const probe = JSON.parse(await runProcess(python, ['-I', worker, '--probe'], {signal: controller.signal, timeoutMs: 30000}));
      if (probe.ready !== true || probe.modelVersion !== CHARACTER_FACE_MODEL_VERSION) throw fail('The prepared face runtime could not be verified.');
      const receipt = {modelVersion: CHARACTER_FACE_MODEL_VERSION, workerSha256: digest(await fs.readFile(worker)), preparedAt: new Date().toISOString()};
      const temporary = `${receiptPath}.${randomUUID()}.part`;
      await fs.writeFile(temporary, JSON.stringify(receipt) + '\n', {flag: 'wx'}); await replaceAtomicFile(temporary, receiptPath);
      verifiedFingerprint = ''; readyCache = false;
    })().catch(() => { lastError = 'Face comparison preparation failed. Check the local Python environment and network, then retry.'; })
      .finally(() => { preparation = null; phase = ''; controllers.delete(controller); });
    return status();
  }
  async function prepare() {
    open(); if (prepareAdmission) return prepareAdmission;
    const pending = beginPreparation(); prepareAdmission = pending;
    try { return await pending; } finally { if (prepareAdmission === pending) prepareAdmission = null; }
  }
  async function compare({anchorPath, images} = {}) {
    open();
    if (!imagePath(anchorPath) || !Array.isArray(images) || !images.length || images.length > 64 || images.some(row => !safeId(row?.id) || !imagePath(row.path)) || new Set(images.map(row => row.id)).size !== images.length) throw fail('Use bounded owner-resolved image paths.', 400);
    const input = JSON.stringify({anchorPath, images});
    if (Buffer.byteLength(input) > 65536) throw fail('The face comparison request is too large.', 400);
    const execute = async () => {
      open(); if (!(await status()).ready) throw fail('Prepare face comparison before comparing references.', 409);
      const controller = new AbortController(); controllers.add(controller);
      try {
        const response = JSON.parse(await runProcess(python, ['-I', worker, modelsRoot], {input, signal: controller.signal, timeoutMs: 120000}));
        if (response.modelVersion !== CHARACTER_FACE_MODEL_VERSION || !Array.isArray(response.items) || response.items.length !== images.length || !response.anchor) throw fail('The face worker returned an invalid response.', 502);
        return response;
      } catch (error) { readyCache = false; verifiedFingerprint = ''; throw error; }
      finally { controllers.delete(controller); }
    };
    const pending = compareTail.then(execute); compareTail = pending.catch(() => {}); return pending;
  }
  async function close() {
    closed = true; for (const controller of controllers) controller.abort();
    await Promise.allSettled([prepareAdmission, preparation, compareTail, verification?.promise]);
  }
  return {status, prepare, compare, close};
}
