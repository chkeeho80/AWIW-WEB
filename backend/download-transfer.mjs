import { promises as fs } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { normalizeDownloadTransfer } from './download-transfer-settings.mjs';
import { findAria2, downloadAria2, recoverAria2Control } from './download-aria2.mjs';
import { fileIdentity, identityMatches, recoverDownloadStage, writeAll } from './civitai-download.mjs';
import { fail as appFail } from './app-error.mjs';

const fail = (code, message) => appFail(409, message, code);
const sameFile = (info, identity) => info?.isFile() && !info.isSymbolicLink() && Number(info.nlink) === 1 && identityMatches(info, identity);
const sourceKey = ({ target, sizeBytes, sha256 }) => [target, sizeBytes, sha256.toLowerCase()].join('\0');

async function captureControlTemporary(stage) {
  const info = await fs.lstat(stage.path + '.aria2__temp', { bigint: true }).catch(() => null);
  if (info?.isFile() && !info.isSymbolicLink() && Number(info.nlink) === 1) stage.controlTemporaryIdentity = fileIdentity(info);
}

export async function recoverAria2Resume(job) {
  const stage = job.staging, ownerId = stage?.ownerId || job.id;
  if (stage?.engine !== 'aria2' || typeof stage.root !== 'string' || !/^job_[a-f0-9-]{36}$/.test(ownerId) || stage.path !== path.join(stage.root, '.awiw-' + ownerId + '.part')) return false;
  try {
    if (await fs.realpath(stage.root) !== stage.root || !identityMatches(await fs.stat(stage.root, { bigint: true }), stage.rootIdentity) || !sameFile(await fs.lstat(stage.path, { bigint: true }), stage.fileIdentity)) return false;
    const result = await recoverAria2Control(stage.path, stage.sizeBytes, { expectedTempIdentity: stage.controlTemporaryIdentity, expectedControlIdentity: stage.controlIdentity });
    if (result.recovered) stage.controlIdentity = result.controlIdentity;
    return captureDownloadResume(job);
  } catch { return false; }
}

export async function selectDownloadTransfer(settings, sizeBytes, options = {}) {
  const config = normalizeDownloadTransfer(settings);
  const requested = config.engine === 'aria2' || config.engine === 'auto' && sizeBytes >= config.thresholdMiB * 1024 ** 2;
  if (!requested) return { engine: 'builtin' };
  const aria2 = await findAria2(config.aria2Path, options);
  if (!aria2 && config.engine === 'aria2') throw fail('aria2-unavailable', 'aria2 is unavailable. Check its executable path in Download settings.');
  return aria2 ? { engine: 'aria2', executable: aria2.path, version: aria2.version, connections: config.connections } : { engine: 'builtin', warning: 'aria2 is unavailable; this download uses the built-in downloader. Install aria2 or set its executable path in Download settings to resume large downloads.' };
}

export async function captureDownloadResume(job, { activeTransfer = false } = {}) {
  const stage = job.staging;
  if (stage?.engine !== 'aria2' || typeof stage.root !== 'string') return false;
  const ownerId = stage.ownerId || job.id;
  if (!/^job_[a-f0-9-]{36}$/.test(ownerId) || stage.path !== path.join(stage.root, '.awiw-' + ownerId + '.part')) return false;
  try {
    if (await fs.realpath(stage.root) !== stage.root) return false;
    const root = await fs.stat(stage.root, { bigint: true }), info = await fs.lstat(stage.path, { bigint: true }), control = await fs.lstat(stage.path + '.aria2', { bigint: true }).catch(() => null);
    if (!identityMatches(root, stage.rootIdentity) || !sameFile(info, stage.fileIdentity)) return false;
    if (activeTransfer) await captureControlTemporary(stage);
    const controlValid = control?.isFile() && !control.isSymbolicLink() && Number(control.nlink) === 1 && control.size > 0n && (activeTransfer || sameFile(control, stage.controlIdentity));
    if (!controlValid && !(activeTransfer && stage.controlTemporaryIdentity)) return false;
    if (controlValid) stage.controlIdentity = fileIdentity(control);
    stage.fileIdentity = fileIdentity(info); stage.resumable = true;
    job.resumeAvailable = true;
    return true;
  } catch { return false; }
}

// Only the previous job's exact stage and aria2 control receipt may be adopted.
// A sparse stage's length is never treated as its downloaded byte count.
export async function downloadVerifiedAria2({ job, root, target, sizeBytes, sha256, transfer, openResponse, signal, assertDirectory, save, onProgress, onTransferComplete, aria2Options = {} }) {
  const key = sourceKey({ target, sizeBytes, sha256 });
  let stage = job.staging, handle, timer, capturing = Promise.resolve(), verified = false;
  if (stage) {
    await recoverAria2Resume(job);
    const recovery = await recoverDownloadStage(job);
    if (!recovery.retained || stage.sourceKey !== key || stage.engine !== 'aria2') {
      await recoverDownloadStage(job, { discard: true }); job.staging = null; job.resumeAvailable = false; stage = null;
    }
  }
  await assertDirectory(); signal?.throwIfAborted();
  if (!stage) {
    const temporary = path.join(root, '.awiw-' + job.id + '.part');
    for (const sidecar of [temporary + '.aria2', temporary + '.aria2__temp']) if (await fs.lstat(sidecar).catch(error => { if (error.code === 'ENOENT') return null; throw error; })) throw fail('download-stage-conflict', 'A progress file already exists at this download stage. It was not overwritten.');
    handle = await fs.open(temporary, 'wx', 0o600);
    stage = { root, path: temporary, ownerId: job.id, engine: 'aria2', sourceKey: key, sizeBytes, rootIdentity: fileIdentity(await fs.stat(root, { bigint: true })), fileIdentity: fileIdentity(await handle.stat({ bigint: true })), resumable: false };
    job.staging = stage; await handle.close(); handle = null;
  }
  job.transfer = { engine: 'aria2', version: transfer.version, resumed: stage.resumable === true }; save(job);
  // A record of the progress that could not be written is written again a second later; it must not end the app.
  const capture = () => { capturing = capturing.then(async () => { if (await captureDownloadResume(job, { activeTransfer: true })) save(job); }).catch(() => {}); };
  timer = setInterval(capture, 1000);
  try {
    await assertDirectory();
    await downloadAria2({ ...aria2Options, executable: transfer.executable, openResponse, targetPath: stage.path, sizeBytes, connections: transfer.connections, signal, onProgress });
    onTransferComplete?.(); job.stage = 'verifying'; save(job);
    clearInterval(timer); await capturing; await captureControlTemporary(stage);
    signal?.throwIfAborted(); await assertDirectory();
    handle = await fs.open(stage.path, 'r+');
    const before = await handle.stat({ bigint: true }), hash = createHash('sha256'), buffer = Buffer.alloc(1024 * 1024); let bytes = 0;
    if (!sameFile(before, stage.fileIdentity) || Number(before.size) !== sizeBytes) throw fail('download-integrity', 'The downloaded file did not match its verified size.');
    while (true) {
      signal?.throwIfAborted(); const { bytesRead } = await handle.read(buffer, 0, buffer.length, null);
      if (!bytesRead) break; bytes += bytesRead; hash.update(buffer.subarray(0, bytesRead));
    }
    const after = await handle.stat({ bigint: true }), named = await fs.lstat(stage.path, { bigint: true });
    if (!sameFile(named, stage.fileIdentity) || before.size !== after.size || before.mtimeNs !== after.mtimeNs || named.size !== after.size || named.mtimeNs !== after.mtimeNs || bytes !== sizeBytes || hash.digest('hex') !== sha256.toLowerCase()) throw fail('download-integrity', 'The downloaded file did not match its SHA256.');
    await handle.sync(); const verifiedStat = await handle.stat({ bigint: true });
    stage.verifiedIdentity = fileIdentity(verifiedStat); stage.resumable = false; job.resumeAvailable = false; verified = true; save(job);
    return { temporary: stage.path, verifiedStat };
  } catch (error) {
    await capturing; await captureControlTemporary(stage);
    if (error.code !== 'download-integrity') await captureDownloadResume(job, { activeTransfer: true });
    else { stage.resumable = false; job.resumeAvailable = false; await captureDownloadResume(job, { activeTransfer: true }); stage.resumable = false; job.resumeAvailable = false; await handle?.close(); handle = null; await recoverDownloadStage(job, { discard: true }); job.staging = null; }
    throw error;
  } finally {
    clearInterval(timer); await capturing; await handle?.close().catch(() => {});
    if (!verified) save(job);
  }
}

/** Said before a download begins, not after it filled the drive. */
export async function assertDownloadRoom(root, sizeBytes, { statfs = fs.statfs } = {}) {
  const disk = await statfs(root, { bigint: true }).catch(() => null); if (!disk || !(sizeBytes > 0)) return;
  const free = Number(disk.bavail * disk.bsize), gb = bytes => (bytes / 1024 ** 3).toFixed(1);
  if (free < sizeBytes) throw fail('download-disk-space', `This file needs ${gb(sizeBytes)} GB and the drive has ${gb(free)} GB free. Make room or choose another folder.`);
}

/**
 * The built-in downloader: one stream into `.awiw-<job>.part`, checked by size and SHA256. What a longer cut or a closed app
 * left there is read again (its hash is needed) and the download goes on from its end; `stage.safeBytes` is how much of it
 * was surely on the drive. Answers like downloadVerifiedAria2. `sizeBytes` 0: the server's own number is taken, and `about`
 * is only what the drive must have room for. `refusal(kind)` words what is wrong with the bytes: 'declared', 'size' or 'hash'.
 */
export async function downloadVerifiedBuiltin({ job, root, target, sizeBytes, about = sizeBytes, sha256, openResponse, signal, assertDirectory, save, onProgress, onTransferComplete, refusal, limit = 100 * 1024 ** 3 }) {
  const key = sourceKey({ target, sizeBytes, sha256 }), wrong = kind => Object.assign(refusal(kind), { integrity: true });
  let stage = job.staging, handle, reader, response, received = 0, safeAt = Date.now(), done = false;
  if (stage && (stage.engine !== 'builtin' || stage.sourceKey !== key || !(await recoverDownloadStage(job)).retained)) {
    await recoverDownloadStage(job, { discard: true }); job.staging = stage = null; job.resumeAvailable = false;
  }
  await assertDirectory(); signal?.throwIfAborted();
  const hash = createHash('sha256'), temporary = stage?.path ?? path.join(root, '.awiw-' + job.id + '.part');
  const stop = () => { void reader?.cancel().catch(() => {}); };
  signal?.addEventListener('abort', stop, { once: true });
  const safe = async () => { await handle.sync(); stage.safeBytes = received; safeAt = Date.now(); };
  try {
    if (stage) {
      handle = await fs.open(temporary, 'r+');
      if (!sameFile(await handle.stat({ bigint: true }), stage.fileIdentity)) throw fail('download-stage-changed', 'The saved part of the download changed.');
      const buffer = Buffer.alloc(4 * 1024 * 1024);
      while (received < stage.safeBytes) {
        signal?.throwIfAborted();
        const { bytesRead } = await handle.read(buffer, 0, Math.min(buffer.length, stage.safeBytes - received), received);
        if (!bytesRead) break;
        hash.update(buffer.subarray(0, bytesRead)); received += bytesRead; onProgress(received);
      }
      await handle.truncate(received);
    }
    let digest = hash, total = sizeBytes || stage?.total || 0;
    if (!total || received < total) {
      await assertDownloadRoom(root, about - received);
      response = await openResponse(received ? { range: `bytes=${received}-` } : {});
      await assertDirectory(); signal?.throwIfAborted();
      const goesOn = response.status === 206 && String(response.headers.get('content-range')).startsWith(`bytes ${received}-`);
      if (received && !goesOn) {
        // This server cannot go on from the middle: it sent the whole file, or it is asked for it.
        if (response.status === 206) { await response.body?.cancel().catch(() => {}); response = await openResponse(); }
        await handle.truncate(0); received = 0; digest = createHash('sha256'); stage.safeBytes = 0; onProgress(0);
      }
      const plain = response.headers.has('content-length') && !response.headers.get('content-encoding'), declared = Number(response.headers.get('content-length')) + received;
      if (plain && (!Number.isSafeInteger(declared) || declared < 0 || declared > limit)) throw appFail(413, 'The model download size is invalid or exceeds the limit.');
      if (plain && sizeBytes && declared !== sizeBytes) throw wrong('declared');
      total = sizeBytes || (plain ? declared : 0);
      if (!stage) {
        handle = await fs.open(temporary, 'wx', 0o600);
        job.staging = stage = { root, path: temporary, ownerId: job.id, engine: 'builtin', sourceKey: key, safeBytes: 0, rootIdentity: fileIdentity(await fs.stat(root, { bigint: true })), fileIdentity: fileIdentity(await handle.stat({ bigint: true })) };
      }
      stage.total = total; job.transfer = { engine: 'builtin', resumed: received > 0 }; onProgress(received, total); save(job); await assertDirectory();
      reader = continuedReader(response, { open: range => openResponse({ range }), sizeBytes: total, from: received, signal });
      for (;;) {
        signal?.throwIfAborted(); const part = await reader.read(); signal?.throwIfAborted();
        if (part.done) break;
        if (received + part.value.byteLength > (total || limit)) throw wrong('size');
        await writeAll(handle, part.value, signal, received); digest.update(part.value); received += part.value.byteLength; onProgress(received);
        if (Date.now() - safeAt > 10000) { await safe(); save(job); }
      }
      if (total && received !== total) throw wrong('size');
    }
    onTransferComplete?.();
    if (digest.digest('hex') !== sha256.toLowerCase()) throw wrong('hash');
    await safe();
    const verifiedStat = await handle.stat({ bigint: true });
    stage.verifiedIdentity = fileIdentity(verifiedStat); job.resumeAvailable = false; done = true; save(job);
    return { temporary, verifiedStat };
  } catch (error) {
    // Bytes that turned out wrong are not gone on from; of a cut, everything that arrived is kept.
    if (stage && handle) { if (error.integrity) stage.safeBytes = 0; else await safe().catch(() => {}); }
    throw error;
  } finally {
    signal?.removeEventListener('abort', stop);
    if (!done) await reader?.cancel().catch(() => {});
    if (!reader) await response?.body?.cancel().catch(() => {});
    await handle?.close().catch(() => {});
  }
}

// The built-in downloader reads one stream. When the line drops it is opened again from where it stood (up to eight times
// without a byte), so a short cut does not lose a large file. Reads like the response's own reader; `from` is where the response begins.
export function continuedReader(response, { open, sizeBytes, from = 0, signal, wait = ms => pause(ms, undefined, { signal }) }) {
  let reader = response.body.getReader(), received = from, tries = 0;
  async function again(cause) {
    for (;;) {
      if (signal?.aborted || ++tries > 8) throw cause;
      await wait(Math.min(1000 * 2 ** (tries - 1), 15000));
      let next; try { next = await open(`bytes=${received}-`); } catch (error) { signal?.throwIfAborted(); if (error.statusCode && error.statusCode < 500 && error.statusCode !== 429) throw error; cause = error; continue; }
      // A server that cannot go on from the middle begins anew: that is not what stands on the disk.
      if (next.status !== 206 || !String(next.headers.get('content-range')).startsWith(`bytes ${received}-`)) { await next.body?.cancel().catch(() => {}); throw cause; }
      reader = next.body.getReader(); return;
    }
  }
  return {
    async read() {
      for (;;) {
        let part, cause;
        try { part = await reader.read(); } catch (error) { if (signal?.aborted || !(sizeBytes > 0)) throw error; cause = error; }
        // The line dropped after the last byte: nothing is missing (the caller checks the hash).
        if (cause && received >= sizeBytes) return { done: true, value: undefined };
        if (part && !part.done) { received += part.value.byteLength; tries = 0; return part; }
        if (part && (!(sizeBytes > 0) || received >= sizeBytes)) return part;
        await again(cause || fail('download-interrupted', 'The connection was lost before the whole file arrived.'));
      }
    },
    cancel: reason => reader.cancel(reason),
  };
}
