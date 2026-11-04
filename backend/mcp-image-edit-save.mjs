import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { recordedImagePath } from './comfy-image-mcp.mjs';
import { managedOutputDirectory, verifiedCharacterOutput } from './generation-output-folders.mjs';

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

// Ordinary native output can precede mask/alpha composition, so export the
// materialized result. Explicit whole-frame reference output is already final
// and can register its verified original without a second Gallery-visible file.
// Admission belongs to the MCP Composer owner.
export async function createMcpImageEditSave({ outputDirectory, managedOutputRoot, imageEdits, indexImageAsset } = {}) {
  if (typeof outputDirectory !== 'string' || !path.isAbsolute(outputDirectory) || outputDirectory.includes('\0')
    || typeof imageEdits?.getJob !== 'function' || typeof imageEdits?.readSourceImage !== 'function' || typeof indexImageAsset !== 'function') throw new TypeError('Use a fixed image-edit output owner and Gallery indexer.');
  const output = path.resolve(outputDirectory), initial = await directory(output, true), outputIdentity = identity(initial), pending = new Map();
  let closed = false;
  const checkDirectory = async (target = output, expected = outputIdentity) => { if (identity(await directory(target)) !== expected) throw fail(409, 'The image-edit output directory changed.'); };
  async function checkedFile(filename, expectedDigest, expectedSize, target = output, expected = outputIdentity) {
    await checkDirectory(target, expected);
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
      await checkDirectory(target, expected); return signature(info);
    } finally { await opened.close(); }
  }
  async function registerNativeOutput(native, materialized, metadata) {
    if (native?.supported !== true || native.location?.browseable !== true || typeof native.location.root !== 'string'
      || !path.isAbsolute(native.location.root) || native.location.root.includes('\0') || native.file?.kind !== 'images' || native.file.type !== 'output'
      || !/\.png$/i.test(native.file.filename || '') || !Buffer.isBuffer(native.buffer) || native.buffer.length < PNG.length || native.buffer.length > MAX_BYTES
      || !native.buffer.subarray(0, 8).equals(PNG) || native.width !== metadata.width || native.height !== metadata.height) throw fail(409, 'The native reference output could not be verified.');
    const root = path.resolve(native.location.root), rootIdentity = identity(await directory(root)), filename = recordedImagePath(root, native.file);
    const sourceMetadata = await sharp(native.buffer, { limitInputPixels: MAX_PIXELS, animated: false, failOn: 'error' }).metadata();
    if (sourceMetadata.format !== 'png' || (sourceMetadata.pages || 1) !== 1 || sourceMetadata.width !== metadata.width || sourceMetadata.height !== metadata.height) throw fail(409, 'The native and materialized reference dimensions do not match.');
    const pixels = buffer => sharp(buffer, { limitInputPixels: MAX_PIXELS, animated: false, failOn: 'error' }).toColourspace('srgb').ensureAlpha().raw().toBuffer();
    const [nativePixels, resultPixels] = await Promise.all([pixels(native.buffer), pixels(materialized)]);
    if (!nativePixels.equals(resultPixels)) throw fail(409, 'The native reference is not the final materialized picture.');
    const expectedDigest = digest(native.buffer), expectedSize = native.buffer.length;
    const inspect = async () => {
      if (identity(await directory(root)) !== rootIdentity) throw fail(409, 'The native image output folder changed.');
      await directory(path.dirname(filename));
      const before = await fs.lstat(filename, { bigint: true });
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1n || before.size !== BigInt(expectedSize) || key(await fs.realpath(filename)) !== key(filename)) throw fail(409, 'The original native reference changed or is not a regular file.');
      const opened = await fs.open(filename, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
      try {
        const info = await opened.stat({ bigint: true });
        if (signature(info) !== signature(before)) throw fail(409, 'The original native reference changed.');
        const buffer = await opened.readFile();
        if (buffer.length !== expectedSize || digest(buffer) !== expectedDigest || signature(await opened.stat({ bigint: true })) !== signature(info)
          || signature(await fs.lstat(filename, { bigint: true })) !== signature(info)) throw fail(409, 'The original native reference does not match its retained job output.');
        if (identity(await directory(root)) !== rootIdentity) throw fail(409, 'The native image output folder changed.');
        await directory(path.dirname(filename));
        return signature(info);
      } finally { await opened.close(); }
    };
    const expectedSignature = await inspect();
    const indexed = await indexImageAsset(filename, { outputRoot: root, expectedSignature });
    if (!identifier(indexed?.assetId) || !identifier(indexed?.sourceId)) throw fail(502, 'The native image asset receipt could not be confirmed.');
    if (await inspect() !== expectedSignature) throw fail(409, 'The native reference changed while its asset was registered.');
    return { assetId: indexed.assetId, sourceId: indexed.sourceId };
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
      const characterOutput = job.edit?.characterOutput || job.settings?.characterOutput;
      const ownedOutput = characterOutput ? verifiedCharacterOutput(characterOutput) : null;
      // Admission pinned this category. Saving/recovery does not revalidate a
      // newer Character revision or lose an accepted output after Trash.
      if (ownedOutput && !managedOutputRoot) throw fail(503, 'The managed Character output root is unavailable.');
      const targetOutput = ownedOutput ? await managedOutputDirectory(managedOutputRoot, ownedOutput.folder) : output;
      const targetIdentity = targetOutput === output ? outputIdentity : identity(await directory(targetOutput));
      const hash = digest(buffer), filename = path.join(targetOutput, value.requestId + '.png');
      await checkDirectory(targetOutput, targetIdentity);
      const existingCopy = await fs.lstat(filename).then(() => true).catch(error => { if (error.code === 'ENOENT') return false; throw error; });
      if (!existingCopy && (job.edit?.outputSize !== undefined || job.settings?.outputSize !== undefined)) {
        if (typeof imageEdits.readNativeOutput !== 'function') throw fail(503, 'The native reference output owner is unavailable.');
        const native = await imageEdits.readNativeOutput(environmentId, promptId);
        if (native?.supported === true) { if (ownedOutput && String(native.file?.subfolder || '').replaceAll('\\', '/') !== ownedOutput.folder) throw fail(409, 'The native Character reference has a different output folder.'); return registerNativeOutput(native, buffer, metadata); }
        // Remote/unresolvable output paths need one local materialized export.
        // Security, identity and pixel mismatches must never take this fallback.
        if (native?.supported !== false || native.reason !== 'output-path-unavailable') throw fail(409, 'The native reference output could not be verified.');
      }
      let target;
      try { target = await fs.open(filename, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | (constants.O_NOFOLLOW || 0), 0o600); }
      catch (error) { if (error.code !== 'EEXIST') throw error; }
      if (target) { try { await target.writeFile(buffer); await target.sync(); } finally { await target.close(); } }
      // Both new files and repeats use the same byte+identity verification. A
      // partial crash write or external replacement is never overwritten.
      const expectedSignature = await checkedFile(filename, hash, buffer.length, targetOutput, targetIdentity);
      const indexed = await indexImageAsset(filename, { outputRoot: targetOutput, expectedSignature });
      if (!identifier(indexed?.assetId) || !identifier(indexed?.sourceId)) throw fail(502, 'The saved image-edit asset receipt could not be confirmed.');
      if (await checkedFile(filename, hash, buffer.length, targetOutput, targetIdentity) !== expectedSignature) throw fail(409, 'The saved image-edit file changed while its asset was registered.');
      return { assetId: indexed.assetId, sourceId: indexed.sourceId };
    })();
    const entry = { environmentId, promptId, promise: operation }; pending.set(value.requestId, entry);
    try { return await operation; } finally { if (pending.get(value.requestId) === entry) pending.delete(value.requestId); }
  }
  return { save, async close() { closed = true; await Promise.allSettled([...pending.values()].map(entry => entry.promise)); } };
}
