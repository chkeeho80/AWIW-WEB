import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';

const maximumBytes = 20 * 1024 * 1024;
const maximumPixels = 64 * 1024 * 1024;
const hash = value => createHash('sha256').update(value).digest('hex');
const samePath = (left, right) => process.platform === 'win32' ? left.toLowerCase() === right.toLowerCase() : left === right;
const invalid = () => Object.assign(new Error('Generated image is unavailable or outside this conversation’s allowed image sources.'), { code: 'SYNAVIQUE_GENERATED_IMAGE_UNAVAILABLE', statusCode: 404 });
const ownerId = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,199}$/.test(value);
const imageId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const inside = (root, file) => {
  const relative = path.relative(root, file);
  return relative !== '' && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep);
};
const cancelled = signal => { if (signal?.aborted) throw Object.assign(new Error('Generated image import cancelled.'), { name: 'AbortError', code: 'CANCELLED' }); };

// Neither model-provided roots nor paths are capabilities. The caller provides
// actual run roots; nativeImageRoot is fixed by the server, never by an event.
async function canonical(file, { directory = false } = {}) {
  if (typeof file !== 'string' || file.length > 4096 || /[\0\r\n]/.test(file) || !path.isAbsolute(file)) throw invalid();
  const resolved = path.resolve(file);
  if (!samePath(resolved, file)) throw invalid();
  const root = path.parse(resolved).root;
  let current = root;
  for (const segment of resolved.slice(root.length).split(path.sep).filter(Boolean)) {
    current = path.join(current, segment);
    const stat = await lstat(current);
    if (stat.isSymbolicLink()) throw invalid();
  }
  const actual = await realpath(resolved), stat = await lstat(resolved);
  if (!samePath(actual, resolved) || stat.isSymbolicLink() || (directory ? !stat.isDirectory() : !stat.isFile() || stat.nlink !== 1)) throw invalid();
  return { path: actual, stat };
}

async function boundedRead(file, { maximum = maximumBytes, expectedSize, expectedHash, signal } = {}) {
  cancelled(signal);
  const before = await canonical(file);
  if (before.stat.size <= 0 || before.stat.size > maximum || expectedSize !== undefined && before.stat.size !== expectedSize) throw invalid();
  const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
  try {
    const stat = await handle.stat();
    if (!stat.isFile() || stat.nlink !== 1 || stat.size !== before.stat.size || stat.ino !== before.stat.ino || stat.dev !== before.stat.dev) throw invalid();
    const buffer = Buffer.alloc(stat.size);
    for (let offset = 0; offset < buffer.length;) {
      cancelled(signal);
      const { bytesRead } = await handle.read(buffer, offset, Math.min(256 * 1024, buffer.length - offset), offset);
      if (!bytesRead) throw invalid();
      offset += bytesRead;
    }
    const after = await handle.stat(), current = await canonical(file);
    if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ino !== stat.ino || after.dev !== stat.dev || after.nlink !== 1
      || current.stat.ino !== stat.ino || current.stat.dev !== stat.dev || current.stat.mtimeMs !== stat.mtimeMs
      || expectedHash && hash(buffer) !== expectedHash) throw invalid();
    return buffer;
  } finally { await handle.close(); }
}

async function inspect(buffer) {
  const image = sharp(buffer, { failOn: 'warning', limitInputPixels: maximumPixels });
  const info = await image.metadata();
  const type = { png: ['image/png', 'png'], jpeg: ['image/jpeg', 'jpg'], webp: ['image/webp', 'webp'], heif: ['image/avif', 'avif'] }[info.format];
  if (!type || info.format === 'heif' && info.compression !== 'av1' || !info.width || !info.height || (info.pages || 1) !== 1 || info.width * info.height > maximumPixels) throw invalid();
  await image.stats(); // Decode pixels; a plausible file extension is insufficient.
  const rotated = [5, 6, 7, 8].includes(info.orientation);
  return { mime: type[0], extension: type[1], width: rotated ? info.height : info.width, height: rotated ? info.width : info.height };
}

function descriptor(metadata) {
  return { generatedImageId: metadata.generatedImageId, mediaType: 'image', source: 'codex-image-generation',
    title: 'Generated image', revision: metadata.revision, width: metadata.width, height: metadata.height };
}

/** Room/message-owned immutable copies of successful native image results. */
export function createSynaviqueGeneratedImages({ directory, nativeImageRoot } = {}) {
  if (typeof directory !== 'string' || !path.isAbsolute(directory)) throw new TypeError('An absolute private image directory is required.');
  const base = path.resolve(directory), pending = new Map();
  const ownerDirectory = (roomId, messageId) => {
    if (!ownerId(roomId) || !ownerId(messageId)) throw invalid();
    return path.join(base, hash(roomId), hash(messageId));
  };
  const prepareDirectory = async folder => {
    let current = path.parse(folder).root;
    for (const segment of folder.slice(current.length).split(path.sep).filter(Boolean)) {
      current = path.join(current, segment);
      try { await mkdir(current, { mode: 0o700 }); } catch (error) { if (error.code !== 'EEXIST') throw error; }
      const stat = await lstat(current);
      if (!stat.isDirectory() || stat.isSymbolicLink()) throw invalid();
    }
    await canonical(folder, { directory: true });
  };
  const load = async request => {
    const item = request.item || request;
    const generatedImageId = item.generatedImageId;
    if (!imageId(generatedImageId)) throw invalid();
    const folder = ownerDirectory(request.roomId, request.messageId);
    const raw = await boundedRead(path.join(folder, generatedImageId + '.json'), { maximum: 2048, signal: request.signal });
    let metadata;
    try { metadata = JSON.parse(raw.toString('utf8')); } catch { throw invalid(); }
    if (metadata.generatedImageId !== generatedImageId || !imageId(metadata.revision)
      || !['png', 'jpg', 'webp', 'avif'].includes(metadata.extension) || !Number.isSafeInteger(metadata.size) || metadata.size <= 0 || metadata.size > maximumBytes
      || !Number.isSafeInteger(metadata.width) || !Number.isSafeInteger(metadata.height) || metadata.width <= 0 || metadata.height <= 0 || metadata.width * metadata.height > maximumPixels
      || metadata.mime !== ({ png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif' })[metadata.extension]
      || item.revision && item.revision !== metadata.revision) throw invalid();
    const buffer = await boundedRead(path.join(folder, generatedImageId + '.' + metadata.extension), { expectedSize: metadata.size, expectedHash: metadata.revision, signal: request.signal });
    return { metadata, buffer };
  };
  const capture = async request => {
    const { roomId, messageId, toolCallId, savedPath, cwd, allowedDirectories = [], signal } = request;
    if (!ownerId(toolCallId) || !Array.isArray(allowedDirectories) || allowedDirectories.length > 40) throw invalid();
    const folder = ownerDirectory(roomId, messageId);
    const source = await canonical(savedPath);
    const roots = [cwd, ...allowedDirectories, nativeImageRoot].filter(Boolean);
    let permitted = false;
    for (const root of roots) {
      try { if (inside((await canonical(root, { directory: true })).path, source.path)) { permitted = true; break; } }
      catch { /* A missing/unavailable optional root grants no access. */ }
    }
    if (!permitted) throw invalid();
    const buffer = await boundedRead(source.path, { signal });
    const media = await inspect(buffer);
    cancelled(signal);
    const revision = hash(buffer), generatedImageId = hash(roomId + '\0' + messageId + '\0' + toolCallId + '\0' + revision);
    const metadata = { generatedImageId, revision, ...media, size: buffer.length };
    await prepareDirectory(folder);
    const target = path.join(folder, generatedImageId + '.' + media.extension), record = path.join(folder, generatedImageId + '.json');
    try { await writeFile(target, buffer, { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; await boundedRead(target, { expectedSize: buffer.length, expectedHash: revision, signal }); }
    try { await writeFile(record, JSON.stringify(metadata), { flag: 'wx', mode: 0o600 }); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    const stored = await load({ roomId, messageId, generatedImageId, signal });
    return descriptor(stored.metadata);
  };
  return async request => {
    try {
      if (!request || typeof request !== 'object') throw invalid();
      if (request.operation === 'generated-image') {
        if (!ownerId(request.roomId) || !ownerId(request.messageId) || !ownerId(request.toolCallId)
          || typeof request.savedPath !== 'string' || request.savedPath.length > 4096 || /[\0\r\n]/.test(request.savedPath)) throw invalid();
        const key = [request.roomId, request.messageId, request.toolCallId, request.savedPath].join('\0');
        if (pending.has(key)) return await pending.get(key);
        const work = capture(request); pending.set(key, work);
        try { return await work; } finally { pending.delete(key); }
      }
      if (!['verify', 'file', 'preview'].includes(request.operation)) throw invalid();
      const { metadata, buffer } = await load(request);
      if (request.operation === 'verify') return descriptor(metadata);
      if (request.operation === 'file') return { buffer, mime: metadata.mime, cacheKey: '', filename: 'generated-image.' + metadata.extension };
      const preview = await sharp(buffer, { failOn: 'warning', limitInputPixels: maximumPixels }).rotate()
        .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer();
      return { buffer: preview, mime: 'image/webp', cacheKey: '' };
    } catch (error) { if (error?.name === 'AbortError') throw error; throw invalid(); }
  };
}
