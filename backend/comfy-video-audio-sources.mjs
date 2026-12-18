import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { AUDIO_MIME } from './media-types.mjs';
import { fail } from './app-error.mjs';
import { fileSignatureMs as signature } from './file-paths.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
import { isObject as plain } from './plain-values.mjs';

export const VIDEO_AUDIO_UPLOAD_LIMIT = 32 * 1024 ** 2;
export const VIDEO_AUDIO_UPLOAD_JSON_LIMIT = Math.ceil(VIDEO_AUDIO_UPLOAD_LIMIT / 3) * 4 + 8192;
// Voice (transcription, a voice to copy) takes a whole song or a long talk: 128 MiB is about thirteen minutes of CD-quality
// WAV or two hours of MP3. The file arrives and is checked as base64 in memory, so the size stays bounded (32 MiB stopped a
// four-minute WAV).
export const VOICE_AUDIO_UPLOAD_LIMIT = 128 * 1024 ** 2;
export const VOICE_AUDIO_UPLOAD_JSON_LIMIT = Math.ceil(VOICE_AUDIO_UPLOAD_LIMIT / 3) * 4 + 8192;
const mib = bytes => Math.round(bytes / 1024 ** 2);
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value);

// External soundtracks are copied into private AWIW storage. Neither the saved
// source reference nor a user filename can become an arbitrary filesystem path.
export async function createVideoAudioSources({ directory, maxBytes = VIDEO_AUDIO_UPLOAD_LIMIT } = {}) {
  const maxJson = Math.ceil(maxBytes / 3) * 4 + 8192;
  await fs.mkdir(directory, { recursive: true });
  const initial = await fs.lstat(directory);
  if (!initial.isDirectory() || initial.isSymbolicLink()) throw fail(403, 'Audio input storage must be a private directory.');
  const root = await fs.realpath(directory), records = new Map(), pending = new Set();
  let closed = false, closing, prepared = false, preparing;
  const check = async () => {
    if (closed) throw fail(503, 'Audio inputs are shutting down.');
    const stat = await fs.lstat(directory);
    if (!stat.isDirectory() || stat.isSymbolicLink() || await fs.realpath(directory) !== root) throw fail(403, 'Audio input storage moved.');
  };
  const owned = name => {
    const file = path.resolve(root, name);
    if (path.dirname(file) !== root || path.basename(name) !== name) throw fail(403, 'Invalid audio input path.');
    return file;
  };
  // Keep saved upload metadata on disk until an audio operation needs it.
  // Concurrent consumers share restoration and cannot see a partial scan.
  function prepare() {
    if (prepared) return Promise.resolve();
    if (!preparing) preparing = (async () => {
      await check(); const restored = new Map();
      for (const name of await fs.readdir(root)) {
        if (!name.endsWith('.json') || !UUID.test(name.slice(0, -5))) continue;
        try {
          const stat = await fs.lstat(owned(name));
          if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 8192) continue;
          const value = JSON.parse(await fs.readFile(owned(name), 'utf8'));
          if (value.version === 1 && value.id === name.slice(0, -5) && identity(value.environmentId)
            && Object.hasOwn(AUDIO_MIME, value.extension) && AUDIO_MIME[value.extension] === value.mimeType && typeof value.filename === 'string'
            && value.filename.length <= 255 && !/[\\/\x00-\x1f]/.test(value.filename)
            && /^[a-f0-9]{64}$/.test(value.revision) && typeof value.signature === 'string'
            && Number.isSafeInteger(value.size) && value.size > 0 && value.size <= maxBytes) restored.set(value.id, value);
        } catch { /* An unfinished or damaged upload is never exposed. */ }
      }
      await check();
      for (const [id, record] of restored) records.set(id, record);
      prepared = true;
    })().finally(() => { preparing = null; });
    return preparing;
  }
  function run(operation) {
    if (closed) return Promise.reject(fail(503, 'Audio inputs are shutting down.'));
    const promise = Promise.resolve().then(prepare).then(operation); pending.add(promise);
    promise.then(() => pending.delete(promise), () => pending.delete(promise)); return promise;
  }
  const dto = record => ({ source: { kind: 'upload', uploadId: record.id }, filename: record.filename,
    mimeType: record.mimeType, revision: record.revision, size: record.size });
  function get(environmentId, uploadId) {
    const record = UUID.test(uploadId) && records.get(uploadId);
    if (!identity(environmentId) || !record || record.environmentId !== environmentId) throw fail(404, 'Uploaded audio was not found in this environment.');
    return record;
  }
  function put(environmentId, body) {
    return run(async () => {
      await check();
      if (!identity(environmentId) || !plain(body) || Object.keys(body).some(key => !['name', 'dataUrl'].includes(key))) throw fail(400, 'Choose an audio file to upload.');
      const name = body.name;
      if (typeof name !== 'string' || !name.trim() || name.length > 255 || /[\\/\x00-\x1f]/.test(name)) throw fail(400, 'Choose an audio filename without a path.');
      const extension = path.extname(name.trim()).toLowerCase(), mimeType = AUDIO_MIME[extension];
      if (!mimeType) throw fail(400, 'Choose WAV, MP3, FLAC, Ogg, Opus, M4A or AAC audio.');
      const value = body.dataUrl;
      if (typeof value !== 'string' || value.length > maxJson) throw fail(413, `Use an external audio file up to ${mib(maxBytes)} MiB.`);
      const comma = value.indexOf(','), header = value.slice(0, comma), base64 = value.slice(comma + 1);
      if (comma < 0 || !/^data:(?:audio\/[\w.+-]+|application\/(?:octet-stream|ogg))?;base64$/i.test(header)
        || !base64 || base64.length % 4 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw fail(400, 'Provide a base64 encoded audio file.');
      const bytes = Buffer.from(base64, 'base64');
      if (!bytes.length || bytes.length > maxBytes) throw fail(413, `Use an external audio file up to ${mib(maxBytes)} MiB.`);
      if (bytes.toString('base64') !== base64) throw fail(400, 'The encoded audio file is invalid.');
      const id = randomUUID(), file = owned(id + extension), json = owned(id + '.json'), temporary = owned(id + '.json.tmp');
      let written = false, committed = false;
      try {
        await fs.writeFile(file, bytes, { flag: 'wx', mode: 0o600 }); written = true;
        const record = { version: 1, id, environmentId, filename: name.trim(), extension, mimeType, size: bytes.length,
          revision: createHash('sha256').update(bytes).digest('hex'), signature: signature(await fs.lstat(file)) };
        await fs.writeFile(temporary, JSON.stringify(record), { flag: 'wx', mode: 0o600 });
        await check(); await replaceAtomicFile(temporary, json); committed = true; records.set(id, record); return dto(record);
      } finally {
        await fs.unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; });
        if (!committed && written) await fs.unlink(file).catch(error => { if (error.code !== 'ENOENT') throw error; });
      }
    });
  }
  function resolve(environmentId, uploadId) {
    return run(async () => {
      await check(); const record = get(environmentId, uploadId), file = owned(record.id + record.extension);
      const assertCurrent = async () => {
        await check();
        let stat; try { stat = await fs.lstat(file); }
        catch (error) { if (['ENOENT', 'ENOTDIR'].includes(error.code)) throw fail(409, 'The uploaded audio is missing. Import it again.'); throw error; }
        if (!stat.isFile() || stat.isSymbolicLink() || await fs.realpath(file) !== file || signature(stat) !== record.signature) throw fail(409, 'The uploaded audio changed. Import its current version again.');
      };
      await assertCurrent(); return { path: file, filename: record.filename, mimeType: record.mimeType, revision: record.revision, assertCurrent };
    });
  }
  // Discarded: a failed, newly accepted upload, or a Voice sample no run or work names any more (its work was deleted
  // for good). Clearing a project soundtrack never deletes a library asset or an existing uploaded source.
  function discard(environmentId, uploadId) {
    return run(async () => {
      await check(); const record = get(environmentId, uploadId);
      const file = owned(record.id + record.extension), info = await fs.lstat(file);
      if (info.isSymbolicLink() || signature(info) !== record.signature) throw fail(409, 'The failed audio upload changed.');
      await fs.unlink(owned(record.id + '.json')); records.delete(record.id); await fs.unlink(file);
    });
  }
  return { put, resolve, discard, close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => undefined); return closing; } };
}
