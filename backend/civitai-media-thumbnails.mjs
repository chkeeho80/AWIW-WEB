import { fail, allowedMedia } from './civitai-client.mjs';
import { IMAGE_RESPONSE_BYTES, verifyMedia } from './civitai-media.mjs';

export const CIVITAI_THUMBNAIL_SIDE = 768;
export const CIVITAI_HOME_THUMBNAIL_SIDE = 320;
export const CIVITAI_THUMBNAIL_BYTES = 512 * 1024;
const sameFile = (before, after) => after.isFile() && ['dev', 'ino', 'size', 'mtimeNs'].every(key => before[key] === after[key]);

// A saved media ID remains the source identity. The original cache and full
// preview route never receive resized bytes. Only a bounded static derivative
// enters this small LRU. Source reads use the same registered media service as
// full previews; this owner never constructs or probes another provider URL.
export function createCivitaiMediaThumbnails({ source, readCached, isEnabled,
  loadSharp = () => import('sharp').then(module => module.default), concurrency = 2,
  maxQueued = 128, maxEntries = 128, maxBytes = 32 * 1024 * 1024 } = {}) {
  let sharpPromise, running = 0, cachedBytes = 0, closed = false, closePromise;
  const cache = new Map(), jobs = new Map(), queue = [];
  const check = signal => {
    signal?.throwIfAborted();
    if (closed) throw fail(503, 'Civitai thumbnails are stopping.');
    if (isEnabled() !== true) throw fail(403, 'Online Civitai previews are disabled.');
  };
  function admit(signal) {
    check(signal);
    if (running < concurrency) { running++; return Promise.resolve(release); }
    if (queue.length >= maxQueued) throw fail(429, 'Civitai thumbnail preparation is busy. Retry later.');
    return new Promise((resolve, reject) => {
      const entry = { signal, resolve, reject, abort: null };
      entry.abort = () => { const index = queue.indexOf(entry); if (index >= 0) queue.splice(index, 1); reject(signal.reason); };
      signal.addEventListener('abort', entry.abort, { once: true }); queue.push(entry);
      if (signal.aborted) entry.abort();
    });
  }
  function release() {
    running--;
    while (queue.length) {
      const next = queue.shift(); next.signal.removeEventListener('abort', next.abort);
      if (next.signal.aborted) { next.reject(next.signal.reason); continue; }
      running++; next.resolve(release); break;
    }
  }
  async function cachedInput(id, signal) {
    const file = await readCached(id, { signal });
    try {
      check(signal);
      const before = await file.handle.stat({ bigint: true });
      if (!before.isFile() || before.size < 1n || before.size > BigInt(IMAGE_RESPONSE_BYTES)) throw fail(413, 'The thumbnail source exceeds the byte limit.');
      const bytes = Buffer.alloc(Number(before.size)); let offset = 0;
      while (offset < bytes.length) {
        check(signal);
        const part = await file.handle.read(bytes, offset, bytes.length - offset, offset);
        if (!Number.isSafeInteger(part.bytesRead) || part.bytesRead < 1 || part.bytesRead > bytes.length - offset) throw fail(409, 'The thumbnail source changed.');
        offset += part.bytesRead;
      }
      if (!sameFile(before, await file.handle.stat({ bigint: true }))) throw fail(409, 'The thumbnail source changed.');
      return { bytes, mime: file.mime };
    } finally { await file?.handle?.close?.(); }
  }
  async function prepare(id, signal, side) {
    const done = await admit(signal);
    try {
      check(signal);
      const input = await cachedInput(id, signal);
      check(signal);
      if (!Buffer.isBuffer(input.bytes) || !input.bytes.length || input.bytes.length > IMAGE_RESPONSE_BYTES) throw fail(413, 'The thumbnail source exceeds the byte limit.');
      verifyMedia(input.bytes, 'image', input.mime || '');
      sharpPromise ??= loadSharp(); const sharp = await sharpPromise;
      const options = { limitInputPixels: 100000000, animated: false, pages: 1, failOn: 'error', sequentialRead: true };
      const { data, info } = await sharp(input.bytes, options).rotate()
        .resize({ width: side, height: side, fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 80, mozjpeg: false }).toBuffer({ resolveWithObject: true });
      check(signal);
      if (!data.length || data.length > CIVITAI_THUMBNAIL_BYTES || !Number.isInteger(info.width) || info.width < 1 || info.width > CIVITAI_THUMBNAIL_SIDE
        || !Number.isInteger(info.height) || info.height < 1 || info.height > CIVITAI_THUMBNAIL_SIDE) throw fail(413, 'The thumbnail exceeds its image budget.');
      verifyMedia(data, 'image', 'image/jpeg');
      return { buffer: data, mime: 'image/jpeg' };
    } catch (error) {
      if (signal.aborted || error.statusCode) throw error;
      throw fail(502, 'The Civitai thumbnail could not be prepared.');
    } finally { done(); }
  }
  function remember(id, value) {
    if (value.buffer.length > maxBytes || maxEntries < 1) return;
    if (cache.has(id)) { cachedBytes -= cache.get(id).buffer.length; cache.delete(id); }
    cache.set(id, value); cachedBytes += value.buffer.length;
    while (cache.size > maxEntries || cachedBytes > maxBytes) { const oldest = cache.keys().next().value; cachedBytes -= cache.get(oldest).buffer.length; cache.delete(oldest); }
  }
  async function get(id, { signal, side=CIVITAI_THUMBNAIL_SIDE } = {}) {
    check(signal);
    if(![CIVITAI_HOME_THUMBNAIL_SIDE,CIVITAI_THUMBNAIL_SIDE].includes(side))throw fail(400,'Choose a supported Civitai thumbnail size.');
    if (typeof id !== 'string' || !/^[a-f\d]{64}$/.test(id)) throw fail(400, 'Choose a registered Civitai preview.');
    const row = source(id);
    if (!row || row.type !== 'image' || !allowedMedia(row.url)) throw fail(404, 'The Civitai image preview is not registered.');
    const key=id+':'+side,hit = cache.get(key);
    if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
    let job = jobs.get(key);
    if (job?.controller.signal.aborted) { await job.promise.catch(() => {}); return get(id, { signal,side }); }
    if (!job) {
      job = { controller: new AbortController(), waiters: new Set(), promise: null }; const current = job;
      jobs.set(key, current);
      current.promise = prepare(id, current.controller.signal,side).then(value => { remember(key, value); return value; })
        .finally(() => { if (jobs.get(key) === current) jobs.delete(key); });
    }
    const waiter = {}; job.waiters.add(waiter);
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return; settled = true; signal?.removeEventListener('abort', abort); job.waiters.delete(waiter);
        if (!job.waiters.size) job.controller.abort(); error ? reject(error) : resolve(value);
      };
      const abort = () => finish(signal.reason);
      signal?.addEventListener('abort', abort, { once: true });
      job.promise.then(value => finish(null, value), error => finish(error)); if (signal?.aborted) abort();
    });
  }
  function invalidate() {
    cache.clear(); cachedBytes = 0;
    for (const job of jobs.values()) job.controller.abort();
  }
  function close() {
    if (!closePromise) { closed = true; invalidate(); closePromise = Promise.allSettled([...jobs.values()].map(job => job.promise)).then(() => {}); }
    return closePromise;
  }
  return { get, invalidate, close };
}
