import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const VIDEO = { '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo' };
const identity = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,160}$/.test(value);
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');

// getDeletionAsset is Gallery's read-only registered-original snapshot. Opening
// through Gallery retains its source identity, link and indexed-revision checks.
export function createRegisteredGalleryMediaResolver({ gallery, mediaTypes = VIDEO, mediaLabel = 'video', maxBytes = 32 * 1024 ** 3 } = {}) {
  if (!gallery?.getDeletionAsset || !gallery?.handle) throw fail(500, `A registered Gallery ${mediaLabel} resolver is required.`);
  async function resolve(assetId) {
    if (!identity(assetId)) throw fail(400, `Choose a registered Gallery ${mediaLabel}. Paths and URLs are not accepted.`);
    const asset = await gallery.getDeletionAsset(assetId);
    if (asset?.id !== assetId || typeof asset.path !== 'string' || !path.isAbsolute(asset.path) || typeof asset.root !== 'string' || !path.isAbsolute(asset.root)) throw fail(409, `The registered Gallery ${mediaLabel} is unavailable.`);
    if (asset.availability !== 'available') throw fail(409, `The Gallery ${mediaLabel} is missing or unavailable. Refresh its folder before using it.`);
    const filename = path.basename(asset.name || asset.path), mimeType = mediaTypes[path.extname(filename).toLowerCase()];
    if (!mimeType || path.extname(asset.path).toLowerCase() !== path.extname(filename).toLowerCase()) throw fail(400, `Choose a registered ${mediaLabel} file from Gallery.`);
    const relative = path.relative(key(asset.root), key(asset.path));
    if (!relative || relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) throw fail(403, `The ${mediaLabel} is outside its registered Gallery folder.`);
    const revision = createHash('sha256').update(JSON.stringify([asset.id, key(asset.path), asset.signature])).digest('hex');
    async function assertCurrent() {
      const current = await gallery.getDeletionAsset(assetId);
      if (current.availability !== 'available' || current.signature !== asset.signature || key(current.path) !== key(asset.path)
        || key(current.root) !== key(asset.root) || current.rootIdentity !== asset.rootIdentity) throw fail(409, `The Gallery ${mediaLabel} changed or moved. Add its current version to the timeline again.`);
      let opened;
      try {
        const info = await fs.lstat(asset.path, { bigint: true });
        if (info.isSymbolicLink() || !info.isFile() || key(await fs.realpath(asset.path)) !== key(asset.path)) throw fail(403, `Linked Gallery ${mediaLabel} files are not accepted.`);
        if (signature(info) !== asset.signature) throw fail(409, `The Gallery ${mediaLabel} changed. Refresh its folder before using it.`);
        if (info.size < 1n || info.size > BigInt(maxBytes)) throw fail(413, `The Gallery ${mediaLabel} is empty or exceeds the ${maxBytes / 1024 ** 2} MiB input limit.`);
        const response = await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(assetId)}/file` });
        opened = response?.file;
        if (!opened?.handle || opened.mime !== mimeType || signature(await opened.handle.stat({ bigint: true })) !== asset.signature) throw fail(409, `The Gallery ${mediaLabel} changed before it could be opened.`);
        const after = await gallery.getDeletionAsset(assetId);
        if (after.signature !== asset.signature || key(after.path) !== key(asset.path) || after.availability !== 'available') throw fail(409, `The Gallery ${mediaLabel} changed while it was being opened.`);
      } catch (error) {
        if (['ENOENT', 'ENOTDIR', 'EACCES', 'EPERM'].includes(error.code)) throw fail(409, `The Gallery ${mediaLabel} is missing or unavailable. Refresh its folder before using it.`);
        throw error;
      } finally { await opened?.handle?.close(); }
    }
    await assertCurrent();
    return { path: asset.path, filename, mimeType, revision, assertCurrent };
  }
  return { resolve };
}

export const createComfyVideoAssetResolver = options => createRegisteredGalleryMediaResolver(options);
