import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, writeFile } from 'node:fs/promises';
import { extname, isAbsolute, relative, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { createSynaviqueImageDelivery, normalizeSynaviqueMetadataSummary } from './synavique-material-media.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode, ...(statusCode === 404 ? { code: 'ATTACHMENT_NOT_FOUND' } : {}) });
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const asset = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const hash = value => createHash('sha256').update(value).digest('hex');
const samePath = (a, b) => process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const cleanText = (value, max = 200) => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').slice(0, max) : '';
const mimeTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.mp4': 'video/mp4', '.webm': 'video/webm', '.mov': 'video/quicktime', '.m4v': 'video/x-m4v', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo' };
const maxPointerBytes = 128 * 1024, maxPreviewBytes = 2 * 1024 * 1024;
const roomValue = value => { if (typeof value !== 'string' || !uuid.test(value)) throw fail(400, 'Choose the original conversation.'); return value.toLowerCase(); };
const idValue = value => { if (typeof value !== 'string' || !uuid.test(value)) throw fail(400, 'Choose one attached Asset material.'); return value.toLowerCase(); };
const mediaFacts = (details, kind) => Object.fromEntries(Object.entries({
  width: details.width, height: details.height, format: cleanText(details.format, 40),
  ...(kind === 'video' ? { duration: details.duration ?? details.metadata?.video?.duration, frameRate: details.frameRate ?? details.metadata?.video?.frameRate,
    hasAudio: details.hasAudio ?? details.metadata?.video?.hasAudio } : {}),
}).filter(([, value]) => typeof value === 'string' && value || typeof value === 'number' && Number.isFinite(value) && value >= 0 || typeof value === 'boolean'));

// A room stores immutable pointers, not another copy or another Gallery record.
// All original and preview access stays with the existing Gallery file owner.
export async function createSynaviqueAssetMaterials({ directory, gallery } = {}) {
  if (typeof directory !== 'string' || !directory || typeof gallery?.getDeletionAsset !== 'function' || typeof gallery?.detail !== 'function' || typeof gallery?.handle !== 'function') throw new TypeError('Asset materials require the registered Gallery owner.');
  const base = resolve(directory); await mkdir(base, { recursive: true });
  if ((await lstat(base)).isSymbolicLink() || !samePath(await realpath(base), base)) throw fail(409, 'The material pointer directory must not be a linked folder.');
  const pending = new Set(); let closed = false;
  const run = operation => {
    if (closed) return Promise.reject(fail(503, 'Asset materials are shutting down.'));
    const task = Promise.resolve().then(operation); pending.add(task);
    task.then(() => pending.delete(task), () => pending.delete(task)); return task;
  };
  async function safePath(roomId, id) {
    const parts = ['asset-materials', roomValue(roomId), ...(id ? [idValue(id) + '.json'] : [])];
    const target = resolve(base, ...parts), local = relative(base, target);
    if (!local || isAbsolute(local) || local === '..' || local.startsWith('..' + sep)) throw fail(403, 'The material pointer is outside its conversation.');
    let current = base;
    for (const segment of ['', ...local.split(sep)]) {
      if (segment) current = resolve(current, segment);
      try {
        const info = await lstat(current);
        if (info.isSymbolicLink() || !samePath(await realpath(current), current)) throw fail(409, 'Linked material pointers are not supported.');
      } catch (error) { if (error.code === 'ENOENT') break; throw error; }
    }
    return target;
  }
  async function ensureRoom(roomId) {
    const target = await safePath(roomId); await mkdir(target, { recursive: true }); await safePath(roomId); return target;
  }
  async function pointer(roomId, id) {
    const path = await safePath(roomId, id); let handle;
    try { handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW || 0)); }
    catch (error) { if (error.code === 'ENOENT') throw fail(404, 'The attached Asset material was not found in this conversation.'); throw error; }
    try {
      const before = await handle.stat({ bigint: true });
      if (!before.isFile() || before.nlink !== 1n || before.size < 2n || before.size > BigInt(maxPointerBytes)) throw fail(409, 'The saved Asset material pointer is invalid.');
      const bytes = Buffer.alloc(Number(before.size)); let offset = 0;
      while (offset < bytes.length) { const result = await handle.read(bytes, offset, bytes.length - offset, offset); if (!result.bytesRead) throw fail(409, 'The Asset material pointer changed.'); offset += result.bytesRead; }
      if (signature(before) !== signature(await handle.stat({ bigint: true }))) throw fail(409, 'The Asset material pointer changed.');
      let value; try { value = JSON.parse(bytes.toString('utf8')); } catch { throw fail(409, 'The Asset material pointer cannot be read.'); }
      if (value.version !== 1 || value.roomId !== roomValue(roomId) || value.id !== idValue(id) || !asset.test(value.assetId || '') || typeof value.signature !== 'string' || !value.signature || value.signature.length > 1024
        || value.revision !== hash(value.signature) || !['image', 'video'].includes(value.kind) || !Number.isSafeInteger(value.size) || value.size < 1) throw fail(409, 'The Asset material pointer is invalid.');
      return value;
    } finally { await handle.close(); }
  }
  async function current(value) {
    let latest;
    try { latest = await gallery.getDeletionAsset(value.assetId); }
    catch (error) { if (error.statusCode === 404) throw fail(404, 'The original Asset is no longer registered.'); throw error; }
    if (latest.availability === 'missing') throw fail(404, 'The original Asset file is missing.');
    if (latest.availability !== 'available' || latest.signature !== value.signature) throw fail(409, 'The original Asset changed. Attach its current version again.');
    return latest;
  }
  async function openedOriginal(value) {
    await current(value);
    let result;
    try { result = await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(value.assetId)}/file` }); }
    catch (error) { if (error.code === 'ENOENT' || error.statusCode === 404) throw fail(404, 'The original Asset file is missing.'); throw error; }
    const file = result?.file;
    if (!file?.handle || !Number.isSafeInteger(file.size) || file.size < 1) { await file?.handle?.close(); throw fail(502, 'The Gallery could not open this registered Asset.'); }
    try {
      await current(value);
      if (signature(await file.handle.stat({ bigint: true })) !== value.signature) throw fail(409, 'The original Asset changed. Attach its current version again.');
      return file;
    } catch (error) { await file.handle.close(); throw error; }
  }
  async function verified(value) {
    const file = await openedOriginal(value); try { return value; } finally { await file.handle.close(); }
  }
  function descriptor(value) {
    const baseUrl = `/api/synavique/rooms/${encodeURIComponent(value.roomId)}/attachments/${encodeURIComponent(value.id)}`;
    return { id: value.id, name: value.name, origin: 'asset', assetId: value.assetId, revision: value.revision, kind: value.kind, mime: value.mime, size: value.size,
      media: value.media, metadataSummary: value.metadataSummary, previewUrl: baseUrl + '/preview', fileUrl: baseUrl + '/file' };
  }
  async function load(roomId, id) { return verified(await pointer(roomId, id)); }
  async function create(roomId, assetIds) {
    roomId = roomValue(roomId);
    if (!Array.isArray(assetIds) || !assetIds.length || assetIds.length > 6 || new Set(assetIds).size !== assetIds.length || assetIds.some(id => typeof id !== 'string' || !asset.test(id))) throw fail(400, 'Choose one to six different registered image or video Assets.');
    const records = [];
    for (const assetId of assetIds) {
      const snapshot = await gallery.getDeletionAsset(assetId);
      const details = await gallery.detail(assetId);
      if (details.stale === true) throw fail(409, 'The Asset metadata or preview is still being updated. Attach it again when preparation finishes.');
      const name = cleanText(details.file || snapshot.name), mime = mimeTypes[extname(name).toLowerCase()];
      const kind = details.mediaType || (mime?.startsWith('video/') ? 'video' : mime?.startsWith('image/') ? 'image' : '');
      if (!mime || !['image', 'video'].includes(kind)) throw fail(400, 'Choose an image or video Asset for this material.');
      const signature = snapshot.signature;
      if (typeof signature !== 'string' || !signature || signature.length > 1024) throw fail(409, 'The registered Asset identity is unavailable.');
      const value = { version: 1, id: randomUUID(), roomId, assetId, signature, revision: hash(signature), name, mime, kind,
        size: details.size, media: mediaFacts(details, kind), metadataSummary: normalizeSynaviqueMetadataSummary(details.metadataStatus && !['available', 'not_found'].includes(details.metadataStatus)
          ? { status: 'unavailable', source: details.metadata?.source } : details.metadata, { source: 'asset' }), createdAt: new Date().toISOString() };
      const original = await openedOriginal(value);
      try { value.size = original.size; } finally { await original.handle.close(); }
      records.push(value);
    }
    await ensureRoom(roomId);
    for (const value of records) {
      await current(value);
      const encoded = JSON.stringify(value);
      if (Buffer.byteLength(encoded) > maxPointerBytes) throw fail(413, 'The recorded Asset metadata exceeds its material limit.');
      await writeFile(await safePath(roomId, value.id), encoded, { flag: 'wx', mode: 0o400 });
    }
    return records.map(descriptor);
  }
  async function thumbnail(value) {
    await current(value);
    // Gallery can retain an older preview while it prepares a replaced file.
    // Do not hand that older image to an AI as this pointer's current Asset.
    const before = await gallery.detail(value.assetId), expected = hash(value.signature).slice(0, 16);
    if (typeof before.thumbnailUrl === 'string' && !before.thumbnailUrl.endsWith(`?v=${expected}`)) throw fail(409, 'The current Asset preview is still being prepared. Try again shortly.');
    const file = (await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(value.assetId)}/thumbnail` }))?.file;
    if (!file?.handle || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxPreviewBytes) { await file?.handle?.close(); throw fail(413, 'The Asset preview is unavailable or too large.'); }
    try {
      const opened = await file.handle.stat({ bigint: true });
      if (!opened.isFile() || Number(opened.size) !== file.size) throw fail(409, 'The Asset preview changed.');
      const bytes = Buffer.alloc(file.size); let offset = 0;
      while (offset < bytes.length) { const result = await file.handle.read(bytes, offset, bytes.length - offset, offset); if (!result.bytesRead) throw fail(409, 'The Asset preview changed.'); offset += result.bytesRead; }
      if (signature(opened) !== signature(await file.handle.stat({ bigint: true }))) throw fail(409, 'The Asset preview changed.');
      await current(value);
      let webp;
      try { webp = await sharp(bytes, { limitInputPixels: 16 * 1024 * 1024, failOn: 'warning' }).resize({ width: 384, height: 384, fit: 'inside', withoutEnlargement: true }).webp({ quality: 80 }).toBuffer(); }
      catch { throw fail(409, 'The current Asset preview cannot be decoded.'); }
      if (!webp.length || webp.length > maxPreviewBytes) throw fail(413, 'The current Asset preview exceeds its material limit.');
      return { bytes: webp, mime: 'image/webp' };
    } finally { await file.handle.close(); }
  }
  async function get(roomId, id) { return descriptor(await load(roomId, id)); }
  async function preview(roomId, id) { return thumbnail(await load(roomId, id)); }
  async function file(roomId, id) { return openedOriginal(await pointer(roomId, id)); }
  async function read(roomId, id) {
    const value = await load(roomId, id), result = descriptor(value);
    if (value.kind === 'video') { const poster = await thumbnail(value); return { ...result, posterBytes: poster.bytes, posterTime: 0, perception: { frameOnly: true, originalKind: 'video', representation: 'gallery-first-frame-thumbnail' } }; }
    return result;
  }
  async function delivery(roomId, id) {
    const value = await load(roomId, id), original = descriptor(value);
    let bytes, representation, fallbackReason;
    if (value.kind === 'image' && value.size <= 64 * 1024 * 1024 && typeof gallery.readImageForEdit === 'function') {
      try {
        const image = await gallery.readImageForEdit(value.assetId);
        if (!Buffer.isBuffer(image?.buffer) || !image.buffer.length || image.buffer.length > 64 * 1024 * 1024) throw fail(502, 'The registered image could not be prepared for inspection.');
        await current(value); bytes = image.buffer; representation = 'asset-image-preview';
      } catch (error) { if (error.statusCode !== 413) throw error; fallbackReason = 'native-image-size-limit'; }
    }
    if (!bytes) {
      bytes = (await thumbnail(value)).bytes; representation = value.kind === 'video' ? 'video-poster' : 'asset-thumbnail';
      if (value.kind === 'image') fallbackReason ||= value.size > 64 * 1024 * 1024 ? 'native-image-size-limit' : 'original-image-reader-unavailable';
    }
    const result = await createSynaviqueImageDelivery(bytes, { id: value.id, name: value.name, media: value.media, metadataSummary: value.metadataSummary, representation });
    // The asset revision hashes its registered identity, not the original file
    // content. Never label it as an original SHA256 in a native image receipt.
    const { sourceSha256: _derivedHash, ...delivered } = result;
    return { ...delivered, origin: 'asset', assetId: value.assetId, revision: value.revision, originalKind: value.kind,
      perception: { frameOnly: value.kind === 'video', representation: value.kind === 'video' ? 'gallery-first-frame-thumbnail' : representation === 'asset-image-preview' ? 'registered-image-preview' : 'gallery-thumbnail', originalKind: value.kind,
        ...(fallbackReason ? { fallbackReason, detailLimited: true } : {}) },
      sourceMaterial: { id: original.id, assetId: original.assetId, revision: original.revision, kind: original.kind, mime: original.mime, size: original.size } };
  }
  return { create: (room, ids) => run(() => create(room, ids)), bind: (room, ids) => run(() => create(room, ids)),
    get: (room, id) => run(() => get(room, id)), preview: (room, id) => run(() => preview(room, id)), file: (room, id) => run(() => file(room, id)),
    read: (room, id) => run(() => read(room, id)), delivery: (room, id) => run(() => delivery(room, id)),
    async close() { closed = true; await Promise.allSettled([...pending]); } };
}
