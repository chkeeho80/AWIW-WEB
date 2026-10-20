import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const FORMATS = Object.freeze({ webm: 'video/webm', avi: 'video/x-msvideo', webp: 'image/webp' });
const identity = value => typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\x00-\x1f/\\]/.test(value);
const keyFor = (environmentId, promptId) => createHash('sha256').update(JSON.stringify([environmentId, promptId])).digest('hex');
const MAX_BYTES = 8 * 1024 ** 3;
const MAX_RECORD_BYTES = 64 * 1024;
const stamp = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const message = error => String(error?.message || 'The selected video format could not be saved.').slice(0, 2000);
function safeFile(filename) {
  if (typeof filename !== 'string' || filename.length < 1 || filename.length > 240 || filename !== path.basename(filename)
    || /[<>:"/\\|?*\x00-\x1f]/.test(filename) || /[. ]$/.test(filename)) throw fail(400, 'The recorded output filename is not safe for local delivery.');
  return filename;
}
function subfolders(value) {
  if (typeof value !== 'string' || value.length > 1600 || /^[\/\\]|^[A-Za-z]:/.test(value)) throw fail(400, 'The recorded output subfolder is invalid.');
  const parts = value.split(/[\/\\]/).filter(Boolean);
  if (parts.some(part => part === '.' || part === '..' || /[<>:"|?*\x00-\x1f]/.test(part) || /[. ]$/.test(part))) throw fail(400, 'The recorded output subfolder is invalid.');
  return parts;
}

// Generation always retains its original MP4. A selected delivery format is a
// separate CPU conversion; interrupted delivery never resubmits a Comfy graph.
export async function createComfyVideoDelivery({ directory, media, getJob, getOutputLocation }) {
  if (!directory || !media?.export || !media?.open || typeof getJob !== 'function' || typeof getOutputLocation !== 'function') throw fail(500, 'Video delivery requires storage, media and output-location services.');
  await fs.mkdir(directory, { recursive: true });
  const root = await fs.realpath(directory), records = new Map(), active = new Map(); let closed = false, closing;
  async function guard() {
    const info = await fs.lstat(directory);
    if (!info.isDirectory() || info.isSymbolicLink() || await fs.realpath(directory) !== root) throw fail(403, 'Video delivery storage moved.');
  }
  await guard();
  async function save(record) {
    await guard(); const key = keyFor(record.environmentId, record.promptId), destination = path.join(root, `${key}.json`), temporary = path.join(root, `${key}.${randomUUID()}.tmp`);
    try { await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 }); await guard(); await fs.rename(temporary, destination); }
    finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  }
  for (const filename of await fs.readdir(root)) {
    if (!/^[a-f0-9]{64}\.json$/.test(filename)) continue;
    try {
      const full = path.join(root, filename), info = await fs.lstat(full);
      if (!info.isFile() || info.isSymbolicLink() || info.size > MAX_RECORD_BYTES) continue;
      const record = JSON.parse(await fs.readFile(full, 'utf8'));
      if (record.version !== 1 || !identity(record.environmentId) || !identity(record.promptId) || !Object.hasOwn(FORMATS, record.format)
        || filename !== `${keyFor(record.environmentId, record.promptId)}.json` || !['processing', 'interrupted', 'complete', 'failed'].includes(record.status)) continue;
      if (record.status === 'processing') record.status = 'interrupted';
      records.set(filename.slice(0, -5), record);
    } catch { /* A damaged delivery record cannot expose an arbitrary file. */ }
  }
  function check(signal) { if (closed || signal?.aborted) throw fail(503, 'Video delivery was interrupted while AWIW was closing.'); }
  async function destination(environmentId, file) {
    const location = await getOutputLocation(environmentId);
    if (!location?.browseable || !location.root) return null;
    if (!path.isAbsolute(location.root)) throw fail(403, 'The ComfyUI output location is not an absolute local folder.');
    safeFile(file.filename); const parts = subfolders(file.subfolder || ''), configured = path.resolve(location.root);
    let info;
    try { info = await fs.lstat(configured); } catch (error) { if (['ENOENT', 'EACCES', 'EPERM'].includes(error.code)) return null; throw error; }
    if (!info.isDirectory() || info.isSymbolicLink()) throw fail(403, 'The ComfyUI output root must be a real directory.');
    const base = await fs.realpath(configured); let folder = base;
    const guardPath = async () => {
      const current = await fs.lstat(configured);
      if (!current.isDirectory() || current.isSymbolicLink() || await fs.realpath(configured) !== base) throw fail(403, 'The ComfyUI output root moved during delivery.');
      let at = base;
      for (const part of parts) {
        at = path.join(at, part); const entry = await fs.lstat(at);
        if (!entry.isDirectory() || entry.isSymbolicLink() || await fs.realpath(at) !== at) throw fail(403, 'The output subfolder must not contain linked folders.');
      }
    };
    for (const part of parts) {
      folder = path.join(folder, part);
      const relative = path.relative(base, folder);
      if (relative.startsWith('..') || path.isAbsolute(relative)) throw fail(403, 'The output subfolder escaped its configured root.');
      await fs.mkdir(folder).catch(error => { if (error.code !== 'EEXIST') throw error; });
      const entry = await fs.lstat(folder);
      if (!entry.isDirectory() || entry.isSymbolicLink() || await fs.realpath(folder) !== folder) throw fail(403, 'The output subfolder must not contain linked folders.');
    }
    await guardPath(); return { folder, guardPath, subfolder: parts.join('/') };
  }
  async function copyLocal(record, original, signal) {
    const dest = await destination(record.environmentId, original);
    if (!dest) return { localSaved: false, localSaveMessage: 'The selected format is available in AWIW; this ComfyUI output folder is not accessible locally.' };
    check(signal); const source = await media.open(record.environmentId, record.exportId), temporary = path.join(dest.folder, `.awiw-delivery-${randomUUID()}.tmp`);
    let output, madeTemporary = false;
    try {
      const before = await source.handle.stat();
      if (!before.isFile() || !before.size || before.size > MAX_BYTES) throw fail(413, 'The converted video is empty or exceeds the local delivery limit.');
      await dest.guardPath(); output = await fs.open(temporary, 'wx', 0o600); madeTemporary = true;
      const buffer = Buffer.allocUnsafe(Math.min(1024 * 1024, before.size)); let position = 0;
      while (position < before.size) {
        check(signal); const { bytesRead } = await source.handle.read(buffer, 0, Math.min(buffer.length, before.size - position), position);
        if (!bytesRead) throw fail(409, 'The converted video changed during delivery.');
        let offset = 0;
        while (offset < bytesRead) { const { bytesWritten } = await output.write(buffer, offset, bytesRead - offset, position + offset); if (!bytesWritten) throw fail(500, 'The output folder could not save the selected video format.'); offset += bytesWritten; }
        position += bytesRead;
      }
      if (stamp(await source.handle.stat()) !== stamp(before)) throw fail(409, 'The converted video changed during delivery.');
      await output.sync(); await output.close(); output = null; check(signal); await dest.guardPath();
      const basename = path.parse(original.filename).name;
      for (let counter = 0; counter < 1000; counter++) {
        const filename = safeFile(`${basename}${counter ? `_${counter}` : ''}.${record.format}`), target = path.join(dest.folder, filename);
        try {
          try { await fs.link(temporary, target); }
          catch (error) {
            if (!['ENOTSUP', 'EOPNOTSUPP', 'EPERM', 'EXDEV'].includes(error.code)) throw error;
            // Some removable output drives do not support hard links. The
            // exclusive OS copy still never replaces an existing user file.
            await fs.copyFile(temporary, target, constants.COPYFILE_EXCL);
          }
          return { localSaved: true, localPath: target, filename, subfolder: dest.subfolder };
        } catch (error) { if (error.code !== 'EEXIST') throw error; }
      }
      throw fail(409, 'Too many files share the same output name. The selected format remains available in AWIW.');
    } finally {
      await output?.close(); await source.handle.close();
      if (madeTemporary) { await dest.guardPath(); await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    }
  }
  function deliveryView(job, record) {
    if (!record) return job;
    const delivery = { status: record.status, format: record.format, ...(record.error ? { error: record.error } : {}), ...(record.warning ? { warning: record.warning } : {}), ...(record.localSaved !== undefined ? { localSaved: record.localSaved } : {}), ...(record.localPath ? { localPath: record.localPath } : {}) };
    if (record.status === 'processing' || record.status === 'interrupted') return {
      ...job, status: 'running', phase: 'saving', stage: { id: 'saving', nodeId: null, nodeType: null },
      progress: { status: 'running', promptId: job.promptId, startedAt: job.progress?.startedAt ?? null, endedAt: null, completed: null, total: null, percent: null, node: null, queueRemaining: null }, delivery,
    };
    if (record.status !== 'complete') return { ...job, delivery };
    const converted = record.export;
    if (!converted?.url) return { ...job, delivery: { ...delivery, status: 'failed', error: 'The converted video record is unavailable; the original MP4 is preserved.' } };
    const file = { filename: record.filename || converted.filename, subfolder: record.subfolder || '', type: 'output', url: converted.url,
      mimeType: FORMATS[record.format], mediaType: record.format === 'webp' ? 'image' : 'video', format: record.format, role: 'download',
      ...(typeof converted.hasAudio === 'boolean' ? { hasAudio: converted.hasAudio } : {}),
      ...(converted.previewUrl ? { previewUrl: converted.previewUrl } : {}), ...(record.localPath ? { localPath: record.localPath } : {}) };
    return { ...job, delivery, files: [...(job.files || []).map((file, index) => index === record.fileIndex ? { ...file, role: 'preview' } : file), file] };
  }
  async function work(record, signal) {
    try {
      record.status = 'processing'; delete record.error; await save(record); check(signal);
      const job = await getJob(record.environmentId, record.promptId); check(signal);
      if (job.status !== 'complete' || job.environmentId !== record.environmentId || job.promptId !== record.promptId) throw fail(409, 'The completed source video is no longer available.');
      const original = job.files?.[record.fileIndex];
      if (!original || !/\.mp4$/i.test(original.filename || '')) throw fail(409, 'The original MP4 is no longer recorded for this result.');
      let converted = record.export;
      if (!converted && media.get) {
        try { converted = await media.get(record.environmentId, record.exportId); }
        catch (error) { if (error.statusCode !== 404) throw error; }
      }
      if (!converted) converted = await media.export(record.environmentId, { projectId: `delivery-${record.promptId}`.slice(0, 160), exportId: record.exportId,
        name: path.parse(original.filename).name, format: record.format, clips: [{ promptId: record.promptId, fileIndex: record.fileIndex }], signal });
      if (converted.status !== 'complete' || converted.format !== record.format || converted.mimeType !== FORMATS[record.format]) throw fail(502, 'The selected video format was not confirmed after conversion.');
      const available = await media.open(record.environmentId, record.exportId); await available.handle.close();
      record.export = converted; record.phase = 'copy'; await save(record); check(signal);
      try { Object.assign(record, await copyLocal(record, original, signal)); if (!record.localSaved) record.warning = record.localSaveMessage; }
      catch (error) { check(signal); record.localSaved = false; record.warning = `The ${record.format.toUpperCase()} is available in AWIW, but its copy to the ComfyUI output folder failed. ${message(error)}`; }
      record.status = 'complete'; record.phase = 'complete'; record.finishedAt = new Date().toISOString(); await save(record);
    } catch (error) {
      record.status = closed || signal.aborted ? 'interrupted' : 'failed'; record.error = message(error); record.finishedAt = new Date().toISOString(); await save(record).catch(() => {});
    }
  }
  function launch(record) {
    const key = keyFor(record.environmentId, record.promptId);
    if (active.has(key)) return;
    const controller = new AbortController(), promise = Promise.resolve().then(() => work(record, controller.signal));
    active.set(key, { promise, controller }); promise.finally(() => active.delete(key));
  }
  async function apply(job) {
    if (closed) throw fail(503, 'Video delivery is shutting down.');
    const format = job?.settings?.output?.format || 'mp4';
    if (job?.status !== 'complete' || format === 'mp4' || !Object.hasOwn(FORMATS, format) || job.origin && job.origin !== 'composer-video') return job;
    if (!identity(job.environmentId) || !identity(job.promptId)) return job;
    const key = keyFor(job.environmentId, job.promptId); let record = records.get(key);
    if (!record) {
      const fileIndex = job.files?.findIndex(file => /\.mp4$/i.test(file.filename || '') && (!file.type || file.type === 'output')) ?? -1;
      if (fileIndex < 0) return job;
      record = { version: 1, environmentId: job.environmentId, promptId: job.promptId, format, fileIndex, exportId: randomUUID(), status: 'processing', phase: 'conversion', createdAt: new Date().toISOString() };
      records.set(key, record);
    }
    if (record.status === 'processing' || record.status === 'interrupted') { record.status = 'processing'; launch(record); }
    return deliveryView(job, record);
  }
  function close() {
    if (closing) return closing; closed = true;
    for (const item of active.values()) item.controller.abort();
    closing = Promise.allSettled([...active.values()].map(item => item.promise)).then(() => undefined); return closing;
  }
  // Asset registration reads completed delivery records without starting a
  // missing conversion or resuming an interrupted copy.
  return { apply, view: job => deliveryView(job, records.get(keyFor(job.environmentId, job.promptId))), close };
}
