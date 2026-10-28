import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { AUDIO_MIME } from './gallery-audio.mjs';

const require = createRequire(import.meta.url), execute = promisify(execFile);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const identity = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const uuid = value => typeof value === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(value);
const revision = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,200}$/.test(value);
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const signature = stat => [stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':');
const MAX_BYTES = 128 * 1024 ** 2, MAX_SECONDS = 600, MAX_DECODED_BYTES = 256 * 1024 ** 2;

async function directoryAnchor(directory, create = false) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw fail(500, 'Music input storage needs an absolute directory.');
  const root = path.resolve(directory); let current = path.parse(root).root;
  for (const part of path.relative(current, root).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    if (create) await fs.mkdir(current).catch(error => { if (error.code !== 'EEXIST') throw error; });
    const info = await fs.lstat(current);
    if (!info.isDirectory() || info.isSymbolicLink() || key(await fs.realpath(current)) !== key(current)) throw fail(403, 'Music input storage cannot use linked folders.');
  }
  const initial = await fs.lstat(root);
  const check = async () => {
    const info = await fs.lstat(root);
    if (!info.isDirectory() || info.isSymbolicLink() || info.dev !== initial.dev || info.ino !== initial.ino || key(await fs.realpath(root)) !== key(root)) throw fail(403, 'Music input storage moved. Reopen the source before continuing.');
  };
  return { root, check };
}

async function probeAudio(filename) {
  const { path: ffprobe } = require('@ffprobe-installer/ffprobe');
  const { stdout } = await execute(ffprobe, ['-v', 'error', '-max_alloc', '268435456', '-protocol_whitelist', 'file,pipe',
    '-format_whitelist', 'flac,mp3,wav,ogg,mov,aac', '-show_entries', 'stream=codec_type,sample_rate,channels,duration:format=duration', '-of', 'json', filename],
  { encoding: 'utf8', maxBuffer: 256 * 1024, timeout: 15000, windowsHide: true });
  let value; try { value = JSON.parse(stdout); } catch { throw fail(422, 'The Music source audio could not be read.'); }
  const audio = value.streams?.find(stream => stream.codec_type === 'audio');
  return { duration: Number(value.format?.duration || audio?.duration), sampleRate: Number(audio?.sample_rate), channels: Number(audio?.channels) };
}

function validDuration(value) {
  return Number.isFinite(value?.duration) && value.duration > 0 && value.duration <= MAX_SECONDS
    && Number.isFinite(value.sampleRate) && value.sampleRate > 0 && Number.isSafeInteger(value.channels) && value.channels > 0
    && value.duration * value.sampleRate * value.channels * 4 <= MAX_DECODED_BYTES;
}

async function comfyInput(environment, connection) {
  let host; try { host = new URL(environment.url).hostname.replace(/^\[|\]$/g, ''); } catch { throw fail(409, 'Choose a registered local ComfyUI environment for Music editing.'); }
  if (!['localhost', '::1'].includes(host) && !/^127\./.test(host) || !path.isAbsolute(environment.root || '') || connection?.system?.system?.os !== process.platform) throw fail(409, 'Music editing currently requires a registered local ComfyUI environment.');
  const root = await directoryAnchor(environment.root), argv = connection.system.system.argv;
  if (!Array.isArray(argv) || typeof argv[0] !== 'string' || key(path.dirname(argv[0])) !== key(root.root)) throw fail(409, 'Verify the registered ComfyUI folder before preparing Music input.');
  let input = path.join(root.root, 'input');
  for (let i = 1; i < argv.length; i++) {
    if (argv[i] === '--input-directory') input = argv[++i]; else if (argv[i].startsWith('--input-directory=')) input = argv[i].slice(18);
    else if (argv[i] === '--base-directory' || argv[i].startsWith('--base-directory=')) throw fail(409, 'Music editing needs the registered ComfyUI input directory.');
  }
  return directoryAnchor(input);
}

// A source is a verified copy of one registered original. The source ID and
// revision survive app restarts; neither browser nor MCP supplies a disk path.
export async function createComfyMusicSources({ directory, resolveAsset, inspectAudio = probeAudio } = {}) {
  const storage = await directoryAnchor(directory, true), records = new Map(), pending = new Set(), imports = new Map();
  let closed = false, closing, prepared = false, preparing;
  const owned = name => { const file = path.resolve(storage.root, name); if (path.dirname(file) !== storage.root || path.basename(name) !== name) throw fail(403, 'Invalid Music source path.'); return file; };
  // Source details are unnecessary for app startup. The first real consumer
  // restores one validated snapshot; a failed scan never publishes a partial map.
  function prepare() {
    if (prepared) return Promise.resolve();
    if (!preparing) preparing = (async () => {
      await storage.check(); const restored = new Map();
      for (const name of await fs.readdir(storage.root)) {
        if (!name.endsWith('.json') || !uuid(name.slice(0, -5))) continue;
        try {
          const info = await fs.lstat(owned(name)); if (!info.isFile() || info.isSymbolicLink() || info.size > 8192) continue;
          const row = JSON.parse(await fs.readFile(owned(name), 'utf8'));
          if (row.version === 1 && row.id === name.slice(0, -5) && identity(row.environmentId) && identity(row.assetId)
            && revision(row.revision) && /^[a-f0-9]{64}$/.test(row.sha256) && Object.hasOwn(AUDIO_MIME, row.extension)
            && row.mimeType === AUDIO_MIME[row.extension] && typeof row.name === 'string' && row.name.length <= 255 && !/[\\/\x00-\x1f]/.test(row.name)
            && Number.isSafeInteger(row.size) && row.size > 0 && row.size <= MAX_BYTES && validDuration(row) && typeof row.signature === 'string') restored.set(row.id, row);
        } catch { /* An incomplete source is never exposed as reusable audio. */ }
      }
      await storage.check();
      for (const [id, row] of restored) records.set(id, row);
      prepared = true;
    })().finally(() => { preparing = null; });
    return preparing;
  }
  const run = operation => {
    if (closed) return Promise.reject(fail(503, 'Music sources are shutting down.'));
    const promise = Promise.resolve().then(prepare).then(operation); pending.add(promise); promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  };
  const dto = row => ({ id: row.id, assetId: row.assetId, revision: row.revision, name: row.name, duration: row.duration,
    mimeType: row.mimeType, size: row.size, sampleRate: row.sampleRate, channels: row.channels,
    url: `/api/comfy/environments/${encodeURIComponent(row.environmentId)}/music/sources/${encodeURIComponent(row.id)}/file` });
  const find = (environmentId, sourceId) => { const row = uuid(sourceId) && records.get(sourceId); if (!row || row.environmentId !== environmentId) throw fail(404, 'This Music source was not found in the selected environment.'); return row; };
  async function cached(row) {
    await storage.check(); const file = owned(row.id + row.extension);
    try {
      const info = await fs.lstat(file);
      if (!info.isFile() || info.isSymbolicLink() || key(await fs.realpath(file)) !== key(file) || signature(info) !== row.signature) throw fail(409, 'The cached Music source changed. Import the registered audio again.');
      return file;
    } catch (error) { if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw fail(409, 'The cached Music source is unavailable. Import the registered audio again.'); throw error; }
  }
  async function registered(assetId, expectedRevision) {
    if (!identity(assetId) || typeof resolveAsset !== 'function') throw fail(409, 'Choose an available registered audio asset for Music editing.');
    const source = await resolveAsset(assetId); await source.assertCurrent();
    if (!revision(source.revision) || expectedRevision !== undefined && source.revision !== expectedRevision) throw fail(409, 'The original Music audio changed. Select its current version before editing.');
    const extension = path.extname(source.filename || '').toLowerCase();
    if (!path.isAbsolute(source.path || '') || !Object.hasOwn(AUDIO_MIME, extension) || AUDIO_MIME[extension] !== source.mimeType
      || typeof source.filename !== 'string' || path.basename(source.filename) !== source.filename || source.filename.length > 255 || /[\x00-\x1f]/.test(source.filename)) throw fail(400, 'Choose a registered audio file, not a path or URL.');
    return { ...source, extension };
  }
  async function put(environmentId, body) {
    if (!identity(environmentId) || !plain(body) || Object.keys(body).some(name => name !== 'assetId') || !identity(body.assetId)) throw fail(400, 'Choose one registered audio asset for Music editing.');
    const source = await registered(body.assetId), operationKey = JSON.stringify([environmentId, body.assetId, source.revision]);
    const previous = [...records.values()].find(row => row.environmentId === environmentId && row.assetId === body.assetId && row.revision === source.revision);
    if (previous) { await cached(previous); return dto(previous); }
    if (imports.has(operationKey)) return imports.get(operationKey);
    const operation = (async () => {
      await storage.check(); const id = randomUUID(), output = owned(id + source.extension), infoPath = owned(id + '.json'); let input, target, committed = false;
      try {
        await source.assertCurrent(); input = await fs.open(source.path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); const before = await input.stat();
        if (!before.isFile() || before.size < 1 || before.size > MAX_BYTES) throw fail(413, 'Choose a Music source up to 128 MiB.');
        target = await fs.open(output, 'wx', 0o600); const hash = createHash('sha256'), buffer = Buffer.allocUnsafe(1024 * 1024); let offset = 0;
        while (offset < before.size) {
          const { bytesRead } = await input.read(buffer, 0, Math.min(buffer.length, before.size - offset), offset);
          if (!bytesRead) throw fail(409, 'The Music source changed while copying.'); hash.update(buffer.subarray(0, bytesRead));
          let written = 0; while (written < bytesRead) { const next = await target.write(buffer, written, bytesRead - written, offset + written); if (!next.bytesWritten) throw fail(500, 'The Music source cache could not be written.'); written += next.bytesWritten; } offset += bytesRead;
        }
        await target.sync(); await target.close(); target = null;
        if (signature(await input.stat()) !== signature(before)) throw fail(409, 'The Music source changed while copying.'); await source.assertCurrent();
        const audio = await inspectAudio(output); if (!validDuration(audio)) throw fail(413, 'Choose readable Music source audio up to 10 minutes and 256 MiB when decoded.');
        await storage.check(); const row = { version: 1, id, environmentId, assetId: body.assetId, revision: source.revision, name: source.filename,
          extension: source.extension, mimeType: source.mimeType, size: before.size, ...audio, sha256: hash.digest('hex'), signature: signature(await fs.lstat(output)) };
        await fs.writeFile(infoPath, JSON.stringify(row), { flag: 'wx', mode: 0o600 }); records.set(id, row); committed = true; return dto(row);
      } finally { await input?.close(); await target?.close(); if (!committed) { await fs.unlink(output).catch(() => {}); await fs.unlink(infoPath).catch(() => {}); } }
    })(); imports.set(operationKey, operation);
    try { return await operation; } finally { imports.delete(operationKey); }
  }
  async function current(environmentId, assetId, expectedRevision) {
    if (expectedRevision !== undefined && !revision(expectedRevision)) throw fail(400, 'Choose the recorded Music source revision.');
    const original = await registered(assetId, expectedRevision), row = [...records.values()].find(item => item.environmentId === environmentId && item.assetId === assetId && item.revision === original.revision);
    const source = row ? dto(row) : await put(environmentId, { assetId });
    const selected = find(environmentId, source.id); await cached(selected); return selected;
  }
  async function stage(environmentId, assetId, environment, connection, { expectedRevision, beforeMutation } = {}) {
    const row = await current(environmentId, assetId, expectedRevision), file = await cached(row);
    const parent = await comfyInput(environment, connection); await beforeMutation?.(); const destination = parent;
    // Native LoadAudio lists os.listdir(input_dir), so subfolders cannot be
    // selected. A content-addressed prefix keeps our copy distinct and flat.
    const name = 'awiw_music_' + row.sha256 + row.extension, target = path.join(destination.root, name);
    const verify = async () => {
      await parent.check(); await destination.check(); const info = await fs.lstat(target);
      if (!info.isFile() || info.isSymbolicLink() || key(await fs.realpath(target)) !== key(target) || info.size !== row.size) throw fail(409, 'The prepared Comfy Music input changed.');
      const hash = createHash('sha256'), input = await fs.open(target, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try { if (signature(await input.stat()) !== signature(info)) throw fail(409, 'The prepared Comfy Music input changed.'); for await (const chunk of input.createReadStream({ autoClose: false })) hash.update(chunk); if (signature(await input.stat()) !== signature(info)) throw fail(409, 'The prepared Comfy Music input changed.'); }
      finally { await input.close(); }
      if (hash.digest('hex') !== row.sha256) throw fail(409, 'The prepared Comfy Music input changed.'); await parent.check(); await destination.check();
    };
    const temporary = path.join(destination.root, '.music-copy-' + randomUUID());
    try {
      await beforeMutation?.(); await fs.copyFile(file, temporary, constants.COPYFILE_EXCL); await parent.check(); await destination.check();
      await beforeMutation?.(); await fs.link(temporary, target).catch(error => { if (error.code !== 'EEXIST') throw error; }); await verify();
    } finally { await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    await registered(assetId, row.revision); await cached(row);
    return { ...dto(row), file: name };
  }
  return {
    available: typeof resolveAsset === 'function',
    readiness: (environment, connection) => run(async () => { if (typeof resolveAsset !== 'function') return { ready: false, reason: 'Registered Music source access is unavailable.' }; try { await storage.check(); await comfyInput(environment, connection); return { ready: true }; } catch (error) { return { ready: false, reason: error.statusCode ? error.message : 'The registered local Music input folder is unavailable.' }; } }),
    source: (environmentId, body) => run(() => put(environmentId, body)),
    get: (environmentId, sourceId) => run(async () => { const row = find(environmentId, sourceId); await cached(row); return dto(row); }),
    inspect: (environmentId, assetId, expectedRevision) => run(async () => dto(await current(environmentId, assetId, expectedRevision))),
    stage: (...args) => run(() => stage(...args)),
    open: (environmentId, sourceId) => run(async () => { const row = find(environmentId, sourceId), filename = await cached(row); const handle = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); try { if (signature(await handle.stat()) !== row.signature) throw fail(409, 'The cached Music source changed.'); return { handle, mime: row.mimeType, cacheKey: row.revision }; } catch (error) { await handle.close(); throw error; } }),
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => undefined); return closing; },
  };
}
