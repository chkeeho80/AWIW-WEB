import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';

const MAX_BYTES = 64 * 1024 * 1024, MAX_PIXELS = 40_000_000;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const identifier = value => typeof value === 'string' && id.test(value);
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const key = value => process.platform === 'win32' ? path.resolve(value).toLowerCase() : path.resolve(value);
const signature = value => [value.dev, value.ino, value.size, value.mtimeNs, value.ctimeNs].map(String).join(':');
const identity = value => [value.dev, value.ino].map(String).join(':');
const digest = value => createHash('sha256').update(value).digest('hex');

// Only this fixed, owner-provided output directory is writable. Every existing
// ancestor is inspected, so a redirected parent is not silently followed.
async function directory(target, create = false) {
  const root = path.parse(target).root; let current = root;
  for (const part of path.relative(root, target).split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    let info;
    try { info = await fs.lstat(current, { bigint: true }); }
    catch (error) { if (!create || error.code !== 'ENOENT') throw error; try { await fs.mkdir(current); } catch (cause) { if (cause.code !== 'EEXIST') throw cause; } info = await fs.lstat(current, { bigint: true }); }
    if (!info.isDirectory() || info.isSymbolicLink() || key(await fs.realpath(current)) !== key(current)) throw fail(403, 'The image-edit output directory was redirected.');
  }
  return fs.lstat(target, { bigint: true });
}

// Image-edit native output can precede mask/alpha composition. Export the exact
// existing materialized result instead; preserving its bytes also preserves its
// alpha and embedded generation text. Admission belongs to MCP Composer owner.
export async function createMcpImageEditSave({ outputDirectory, imageEdits, indexImageAsset } = {}) {
  if (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory) || outputDirectory.includes('\0')
    || typeof imageEdits?.getJob !== 'function' || typeof imageEdits?.readSourceImage !== 'function' || typeof indexImageAsset !== 'function') throw new TypeError('Use a fixed image-edit output owner and Gallery indexer.');
  const output = path.resolve(outputDirectory), initial = await directory(output, true), outputIdentity = identity(initial), pending = new Map();
  let closed = false;
  const checkDirectory = async () => { if (identity(await directory(output)) !== outputIdentity) throw fail(409, 'The image-edit output directory changed.'); };
  async function checkedFile(filename, expectedDigest, expectedSize) {
    await checkDirectory();
    const before = await fs.lstat(filename, { bigint: true });
    if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size > BigInt(MAX_BYTES) || before.size !== BigInt(expectedSize)
      || key(await fs.realpath(filename)) !== key(filename)) throw fail(409, 'The saved image-edit result changed or is not a regular file.');
    const opened = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try {
      const info = await opened.stat({ bigint: true });
      if (signature(info) !== signature(before)) throw fail(409, 'The saved image-edit result changed.');
      const buffer = await opened.readFile();
      if (buffer.length !== expectedSize || digest(buffer) !== expectedDigest || signature(await opened.stat({ bigint: true })) !== signature(info)
        || signature(await fs.lstat(filename, { bigint: true })) !== signature(info)) throw fail(409, 'This request ID already has a different or changed saved image.');
      await checkDirectory(); return signature(info);
    } finally { await opened.close(); }
  }
  async function save(environmentId, promptId, value = {}) {
    if (closed) throw fail(503, 'Image-edit saving is closed.');
    if (!identifier(environmentId) || !identifier(promptId) || !value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !['requestId', 'name'].includes(key)) || !uuid.test(value.requestId)
      || value.name !== undefined && (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 160 || /[\0\r\n]/.test(value.name))) throw fail(400, 'Choose an admitted image-edit job and a stable request ID.');
    const existing = pending.get(value.requestId);
    if (existing) { if (existing.environmentId !== environmentId || existing.promptId !== promptId) throw fail(409, 'This save request is already attached to another image-edit job.'); return existing.promise; }
    const operation = (async () => {
      const job = await imageEdits.getJob(environmentId, promptId);
      if (job?.promptId !== undefined && job.promptId !== promptId || job?.status !== 'complete' || job?.outputsFinalized !== true
        || typeof job?.result?.id !== 'string' || !/^edit_[a-f0-9-]{36}$/.test(job.result.id)) throw fail(409, 'Complete and materialize this exact image-edit result before saving.');
      const image = await imageEdits.readSourceImage(environmentId, job.result.id);
      if (!Buffer.isBuffer(image?.buffer) || image.buffer.length < PNG.length || image.buffer.length > MAX_BYTES || !image.buffer.subarray(0, 8).equals(PNG)) throw fail(413, 'The materialized PNG result is unavailable or exceeds 64 MiB.');
      const buffer = Buffer.from(image.buffer);
      const metadata = await sharp(buffer, { limitInputPixels: MAX_PIXELS, animated: false, failOn: 'error' }).metadata();
      if (metadata.format !== 'png' || (metadata.pages || 1) !== 1 || !metadata.width || !metadata.height || metadata.width * metadata.height > MAX_PIXELS
        || image.width !== undefined && image.width !== metadata.width || image.height !== undefined && image.height !== metadata.height) throw fail(409, 'The materialized image dimensions do not match their saved result.');
      const hash = digest(buffer), filename = path.join(output, value.requestId + '.png');
      await checkDirectory();
      let target;
      try { target = await fs.open(filename, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      if (target) { try { await target.writeFile(buffer); await target.sync(); } finally { await target.close(); } }
      // Both new files and repeats use the same byte+identity verification. A
      // partial crash write or external replacement is never overwritten.
      const expectedSignature = await checkedFile(filename, hash, buffer.length);
      const indexed = await indexImageAsset(filename, { outputRoot: output, expectedSignature });
      if (!identifier(indexed?.assetId) || !identifier(indexed?.sourceId)) throw fail(502, 'The saved image-edit asset receipt could not be confirmed.');
      if (await checkedFile(filename, hash, buffer.length) !== expectedSignature) throw fail(409, 'The saved image-edit file changed while its asset was registered.');
      return { assetId: indexed.assetId, sourceId: indexed.sourceId };
    })();
    const entry = { environmentId, promptId, promise: operation }; pending.set(value.requestId, entry);
    try { return await operation; } finally { if (pending.get(value.requestId) === entry) pending.delete(value.requestId); }
  }
  return { save, async close() { closed = true; await Promise.allSettled([...pending.values()].map(entry => entry.promise)); } };
}
