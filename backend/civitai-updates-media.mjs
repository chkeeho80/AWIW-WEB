import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { allowedMedia, fail } from './civitai-client.mjs';
import { assertUpdatesActive, updateResponse, updateBytes, waitForUpdate } from './civitai-updates-provider.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

const MAXIMUM = 16 * 1024 * 1024;
const mimeOf = bytes => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ? 'image/png'
  : bytes[0] === 255 && bytes[1] === 216 ? 'image/jpeg'
  : bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp'
  : /^GIF8[79]a$/.test(bytes.toString('ascii', 0, 6)) ? 'image/gif'
  : bytes.toString('ascii', 4, 12) === 'ftypavif' ? 'image/avif' : null;

export async function createUpdatesMedia({ db, mediaDir, fetchImpl, signal }) {
  const anchor = await fs.lstat(mediaDir, { bigint: true }), cacheRoot = await fs.realpath(mediaDir), tasks = new Map();
  if (anchor.isSymbolicLink() || !anchor.isDirectory()) throw fail(409, 'The Updates image cache must be a real directory.');
  async function checkCache() {
    const current = await fs.lstat(mediaDir, { bigint: true });
    if (current.isSymbolicLink() || !current.isDirectory() || current.dev !== anchor.dev || current.ino !== anchor.ino || await fs.realpath(mediaDir) !== cacheRoot)
      throw fail(409, 'The Updates image cache directory changed. Restore it before restarting.');
  }
  async function openCached(id, mime) {
    await checkCache(); const file = path.join(mediaDir, id), before = await fs.lstat(file, { bigint: true });
    if (before.isSymbolicLink() || !before.isFile()) throw fail(409, 'The cached update image is not a regular file.');
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const opened = await handle.stat({ bigint: true }); await checkCache(); assertUpdatesActive(signal);
      if (opened.dev !== before.dev || opened.ino !== before.ino || opened.size !== before.size || opened.mtimeNs !== before.mtimeNs)
        throw fail(409, 'The cached update image changed while opening.');
      if (!opened.size || opened.size > BigInt(MAXIMUM)) throw fail(502, 'The cached update image exceeds the byte limit.');
      const bytes = Buffer.alloc(Number(opened.size < 16n ? opened.size : 16n));
      let read = 0;
      while (read < bytes.length) {
        const result = await handle.read(bytes, read, bytes.length - read, read);
        if (!result.bytesRead) throw fail(502, 'The cached update image ended while reading.');
        read += result.bytesRead; assertUpdatesActive(signal);
      }
      const actualMime = mimeOf(bytes);
      if (!actualMime || mime && actualMime !== mime) throw fail(502, 'The cached update image no longer matches its stored format.');
      return { handle, mime: actualMime };
    } catch (error) { await handle.close(); throw error; }
  }
  async function download(id, row) {
    const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    let url = row.url, response;
    for (let redirects = 0; redirects < 5; redirects++) {
      if (!allowedMedia(url)) throw fail(502, 'The update image redirected outside the supported public image hosts.');
      response = await updateResponse(fetchImpl, url, { headers: { Accept: 'image/*' }, redirect: 'manual' }, requestSignal);
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const target = response.headers.get('location'); await waitForUpdate(response.body?.cancel(), requestSignal);
        if (!target) throw fail(502, 'The update image redirect is invalid.');
        try { url = new URL(target, url).href; } catch { throw fail(502, 'The update image redirect is invalid.'); }
        continue;
      }
      break;
    }
    if (!response.ok) { await waitForUpdate(response.body?.cancel(), requestSignal); throw fail(502, 'The update image is unavailable.'); }
    const bytes = await updateBytes(response, MAXIMUM, requestSignal), mime = mimeOf(bytes);
    if (!mime) throw fail(502, 'The provider did not return a supported update image.');
    const temporary = path.join(mediaDir, id + '.' + randomUUID() + '.tmp'); let owned = false;
    try {
      await checkCache(); assertUpdatesActive(signal);
      const handle = await fs.open(temporary, 'wx'); owned = true;
      try { await handle.writeFile(bytes); } finally { await handle.close(); }
      await checkCache(); assertUpdatesActive(signal);
      await replaceAtomicFile(temporary, path.join(mediaDir, id)); assertUpdatesActive(signal);
      db.prepare('UPDATE media SET mime=? WHERE id=?').run(mime, id);
    } finally { if (owned) await fs.rm(temporary, { force: true }); }
    return mime;
  }
  async function open(id) {
    assertUpdatesActive(signal);
    if (typeof id !== 'string' || !/^[a-f\d]{64}$/.test(id)) throw fail(400, 'Choose a registered update image.');
    const row = db.prepare('SELECT * FROM media WHERE id=?').get(id);
    if (!row) throw fail(404, 'The update image is not registered.');
    try {
      const cached = await openCached(id, row.mime);
      try {
        // A file published before a failed MIME checkpoint is recoverable from
        // its validated, already opened bytes without another remote download.
        if (!row.mime) db.prepare('UPDATE media SET mime=? WHERE id=?').run(cached.mime, id);
        return cached;
      } catch (error) { await cached.handle.close(); throw error; }
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (!tasks.has(id)) {
      const task = Promise.resolve().then(() => download(id, row)).finally(() => tasks.delete(id));
      tasks.set(id, task); void task.catch(() => {});
    }
    const mime = await tasks.get(id); assertUpdatesActive(signal); return openCached(id, mime);
  }
  return { open, drain: () => Promise.allSettled([...tasks.values()]) };
}
