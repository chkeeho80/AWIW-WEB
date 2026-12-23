import { promises as fs, constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { openAppDatabase } from './app-database.mjs';
import sharp from 'sharp';
import { crc32 } from 'node:zlib';
import { normalizeEditRegionOptions } from './comfy-image-edit-region-options.mjs';
import { fail } from './app-error.mjs';
import { writeSharedFile } from './shared-files.mjs';
export { normalizeEditRegionOptions } from './comfy-image-edit-region-options.mjs';

export const EDIT_MAX_BYTES = 64 * 1024 * 1024;
export const EDIT_UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const EDIT_MAX_PIXELS = 40_000_000;
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const idPattern = /^edit_[a-f0-9-]{36}$/;
const imageOptions = { limitInputPixels: EDIT_MAX_PIXELS, animated: false, failOn: 'error' };
const cleanName = name => String(name || 'Image.png').split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200) || 'Image.png';

// Re-encoding the protected RGB must not discard the native generation recipe.
// Copy only bounded, valid PNG text chunks; pixel/color chunks belong to the new PNG.
function preservePngText(encoded, original) {
  if (original.length < 8 || !original.subarray(0, 8).equals(encoded.subarray(0, 8))) return encoded;
  const chunks = []; let total = 0;
  for (let offset = 8, count = 0; offset + 12 <= original.length && count < 10000; count++) {
    const length = original.readUInt32BE(offset), end = offset + length + 12;
    if (end > original.length) break;
    const type = original.toString('ascii', offset + 4, offset + 8);
    if (['tEXt', 'iTXt', 'zTXt'].includes(type) && length <= 4 * 1024 * 1024 && total + length <= 8 * 1024 * 1024
        && crc32(original.subarray(offset + 4, end - 4)) === original.readUInt32BE(end - 4)) {
      chunks.push(original.subarray(offset, end)); total += length;
    }
    offset = end; if (type === 'IEND') break;
  }
  return chunks.length ? Buffer.concat([encoded.subarray(0, -12), ...chunks, encoded.subarray(-12)]) : encoded;
}

function bounded(buffer) {
  if (!Buffer.isBuffer(buffer) || !buffer.length || buffer.length > EDIT_MAX_BYTES) throw fail(413, 'Use an image smaller than 64 MiB.');
}
export function decodeEditMaskData(value) {
  const match = typeof value === 'string' && value.match(/^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[1].length > 14 * 1024 * 1024) throw fail(400, 'Provide a PNG selection mask smaller than 10 MiB.');
  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length || buffer.length > 10 * 1024 * 1024 || buffer.toString('base64') !== match[1]) throw fail(400, 'The selection mask encoding is invalid.');
  return buffer;
}
export function decodeEditImageData(value) {
  const match = typeof value === 'string' && value.match(/^data:image\/(?:png|jpeg|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[1].length > Math.ceil(EDIT_UPLOAD_MAX_BYTES / 3) * 4) throw fail(400, 'Use a PNG, JPEG, WebP or AVIF reference image smaller than 10 MiB.');
  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length || buffer.length > EDIT_UPLOAD_MAX_BYTES || buffer.toString('base64') !== match[1]) throw fail(400, 'The reference image encoding is invalid.');
  return buffer;
}
async function sourcePng(buffer) {
  bounded(buffer);
  try {
    const metadata = await sharp(buffer, imageOptions).metadata();
    if (!(['png', 'jpeg', 'webp', 'avif'].includes(metadata.format) || metadata.format === 'heif' && metadata.compression === 'av1') || (metadata.pages || 1) !== 1) throw Error();
    const { data, info } = await sharp(buffer, imageOptions).rotate().toColourspace('srgb').png().toBuffer({ resolveWithObject: true });
    bounded(data);
    return { buffer: data, width: info.width, height: info.height };
  } catch (error) { if (error.statusCode) throw error; throw fail(400, 'Use a readable still PNG, JPEG, WebP or AVIF image up to 40 megapixels.'); }
}
async function maskPixels(buffer, source) {
  bounded(buffer);
  try {
    const metadata = await sharp(buffer, imageOptions).metadata();
    if (metadata.format !== 'png' || (metadata.pages || 1) !== 1 || metadata.width !== source.width || metadata.height !== source.height) throw Error();
    const pixels = await sharp(buffer, imageOptions).flatten({ background: '#000000' }).toColourspace('srgb').extractChannel(0).raw().toBuffer();
    let left = source.width, top = source.height, right = 0, bottom = 0;
    for (let y = 0; y < source.height; y++) for (let x = 0; x < source.width; x++) if (pixels[y * source.width + x] > 8) {
      left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1);
    }
    if (!right || !bottom) throw fail(400, 'Select an object or paint an area before editing.');
    return { pixels, bbox: { x: left, y: top, width: right - left, height: bottom - top } };
  } catch (error) { if (error.statusCode) throw error; throw fail(400, 'The PNG selection mask must match the source image dimensions.'); }
}

// Opaque, environment-scoped records are the only source of paths. Original
// Gallery files and Comfy outputs are read once, never changed by this store.
export async function createImageEditAssets({ directory, sharedDirectory }) {
  const dir = resolve(directory); await fs.mkdir(dir, { recursive: true });
  const anchor = await fs.lstat(dir, { bigint: true }), real = await fs.realpath(dir);
  if (!anchor.isDirectory() || anchor.isSymbolicLink() || real !== dir) throw fail(409, 'Image editing storage must be a regular local directory.');
  const db = openAppDatabase(join(dir, 'assets.sqlite3'));
  db.exec(`CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,environment_id TEXT NOT NULL,kind TEXT NOT NULL,source_id TEXT NOT NULL DEFAULT '',artifact_key TEXT UNIQUE,data TEXT NOT NULL);`);
  async function checkDirectory() {
    const current = await fs.lstat(dir, { bigint: true });
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== anchor.dev || current.ino !== anchor.ino || await fs.realpath(dir) !== real) throw fail(409, 'Image editing storage changed. Restart after restoring its folder.');
  }
  function get(environmentId, id, kind) {
    const missing = message => Object.assign(fail(404, message), kind === 'source' ? { code: 'IMAGE_EDIT_SOURCE_NOT_FOUND' } : {});
    if (typeof id !== 'string' || !idPattern.test(id)) throw missing('This editing image is not available.');
    const row = db.prepare('SELECT * FROM assets WHERE id=? AND environment_id=?').get(id, environmentId);
    if (!row || kind && row.kind !== kind) throw missing('This editing image does not belong to the selected environment.');
    return { ...JSON.parse(row.data), id: row.id, kind: row.kind, sourceId: row.source_id };
  }
  function dto(environmentId, asset) {
    const route = asset.kind === 'mask' ? 'masks' : asset.kind === 'guide' ? 'guides' : 'sources';
    return { id: asset.id, url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/image/edit/${route}/${asset.id}/file`,
      width: asset.width, height: asset.height, name: asset.name,
      ...(asset.kind === 'source' && asset.metadata?.characterOutput ? { characterOutputAvailable: true } : {}),
      ...(asset.kind === 'guide' ? { sourceId: asset.sourceId, ...asset.metadata } : {}) };
  }
  async function open(environmentId, id, kind) {
    const asset = get(environmentId, id, kind); await checkDirectory();
    const file = join(dir, id + '.png'), before = await fs.lstat(file).catch(() => null);
    if (!before?.isFile() || before.isSymbolicLink() || before.size !== asset.size) throw fail(409, 'The saved editing image is unavailable or changed.');
    const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    try { const current = await handle.stat(); await checkDirectory(); if (current.dev !== before.dev || current.ino !== before.ino || current.size !== before.size) throw fail(409, 'The saved editing image changed.'); return { handle, mime: 'image/png', size: before.size, asset }; }
    catch (error) { await handle.close(); throw error; }
  }
  async function read(environmentId, id, kind) {
    const opened = await open(environmentId, id, kind);
    try { const buffer = await opened.handle.readFile(); if (buffer.length > EDIT_MAX_BYTES || hash(buffer) !== opened.asset.digest) throw fail(409, 'The saved editing image changed.'); return { ...opened.asset, buffer }; }
    finally { await opened.handle.close(); }
  }
  function artifact(environmentId, key) {
    const row = db.prepare('SELECT id FROM assets WHERE environment_id=? AND artifact_key=?').get(environmentId, `${environmentId}:${key}`);
    return row ? get(environmentId, row.id) : null;
  }
  async function save(environmentId, value, { kind = 'source', sourceId = '', artifactKey = '', metadata } = {}) {
    const existing = artifactKey && artifact(environmentId, artifactKey); if (existing) return dto(environmentId, existing);
    bounded(value.buffer); await checkDirectory();
    const id = 'edit_' + randomUUID(), data = { name: cleanName(value.name), width: value.width, height: value.height, size: value.buffer.length, digest: hash(value.buffer), createdAt: new Date().toISOString(), ...(metadata ? { metadata } : {}) };
    await writeSharedFile(sharedDirectory, join(dir, id + '.png'), value.buffer, data.digest); await checkDirectory();
    db.prepare('INSERT INTO assets(id,environment_id,kind,source_id,artifact_key,data) VALUES(?,?,?,?,?,?)').run(id, environmentId, kind, sourceId, artifactKey ? `${environmentId}:${artifactKey}` : null, JSON.stringify(data));
    return dto(environmentId, { ...data, id, kind, sourceId });
  }
  async function source(environmentId, buffer, { name = 'Image.png', artifactKey = '', expectedDimensions, preserveAlphaFrom, preserveOutsideMaskId, preserveGenerationText = false, galleryAssetId, characterOutput, sourceAssetId } = {}) {
    if (galleryAssetId !== undefined && (typeof galleryAssetId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(galleryAssetId))) throw fail(400, 'Choose an exact Gallery source image.');
    const value = await sourcePng(buffer);
    if (expectedDimensions && (value.width !== expectedDimensions.width || value.height !== expectedDimensions.height)) throw fail(502, 'The edited result does not preserve the source dimensions.');
    if (preserveAlphaFrom) {
      const original = await read(environmentId, preserveAlphaFrom, 'source');
      if (original.width !== value.width || original.height !== value.height) throw fail(502, 'The edited result does not preserve the source dimensions.');
      const hasAlpha = (await sharp(original.buffer, imageOptions).metadata()).hasAlpha;
      if (hasAlpha || preserveOutsideMaskId) {
        const rgb = await sharp(value.buffer, imageOptions).removeAlpha().raw().toBuffer();
        if (preserveOutsideMaskId) {
          const mask = await read(environmentId, preserveOutsideMaskId, 'mask');
          if (mask.sourceId !== original.id) throw fail(409, 'This editing boundary belongs to another image.');
          const protectedPixels = await sharp(mask.buffer, imageOptions).extractChannel(0).raw().toBuffer();
          const sourceRgb = await sharp(original.buffer, imageOptions).removeAlpha().raw().toBuffer();
          for (let pixel = 0; pixel < protectedPixels.length; pixel++) if (protectedPixels[pixel] === 0) {
            const offset = pixel * 3; rgb[offset] = sourceRgb[offset]; rgb[offset + 1] = sourceRgb[offset + 1]; rgb[offset + 2] = sourceRgb[offset + 2];
          }
        }
        let encoded = sharp(rgb, { raw: { width: original.width, height: original.height, channels: 3 } });
        if (hasAlpha) encoded = encoded.joinChannel(await sharp(original.buffer, imageOptions).extractChannel('alpha').raw().toBuffer(),
          { raw: { width: original.width, height: original.height, channels: 1 } });
        value.buffer = await encoded.png().toBuffer();
      }
    }
    if (preserveGenerationText) value.buffer = preservePngText(value.buffer, buffer);
    return save(environmentId, { ...value, name }, { artifactKey, ...(galleryAssetId || characterOutput || sourceAssetId ? { metadata: { ...(galleryAssetId ? { galleryAssetId } : {}), ...(characterOutput ? { characterOutput } : {}), ...(sourceAssetId ? { sourceAssetId } : {}) } } : {}) });
  }
  async function guide(environmentId, sourceId, buffer, { mode = 'canny', lowThreshold, highThreshold, importedGuideSourceId,
    importedGuideDigest, extractor, extractorModel, extractorVae, artifactKey = '' } = {}) {
    const original = get(environmentId, sourceId, 'source'), value = await sourcePng(buffer);
    if (value.width !== original.width || value.height !== original.height) throw fail(502, 'The structure guide does not match its source dimensions.');
    return save(environmentId, { ...value, name: `${mode} guide.png` }, { kind: 'guide', sourceId, artifactKey,
      metadata: { mode, ...(mode === 'canny' ? { lowThreshold, highThreshold } : {}), sourceDigest: original.digest,
        ...(importedGuideSourceId ? { importedGuideSourceId, importedGuideDigest } : {}), ...(extractor ? { extractor } : {}),
        ...(extractorModel ? { extractorModel } : {}), ...(extractorVae ? { extractorVae } : {}) } });
  }
  async function mask(environmentId, sourceId, buffer, { artifactKey = '' } = {}) {
    const original = get(environmentId, sourceId, 'source'), { pixels } = await maskPixels(buffer, original);
    const normalized = await sharp(pixels, { raw: { width: original.width, height: original.height, channels: 1 } }).png().toBuffer();
    return save(environmentId, { buffer: normalized, width: original.width, height: original.height, name: 'Selection.png' }, { kind: 'mask', sourceId, artifactKey });
  }
  async function clone(fromEnvironmentId, environmentId, id, { kind = 'source', sourceId = '' } = {}) {
    const original = await read(fromEnvironmentId, id, kind);
    if (fromEnvironmentId === environmentId && (!sourceId || sourceId === original.sourceId)) return dto(environmentId, original);
    if (kind !== 'source') {
      const target = get(environmentId, sourceId, 'source');
      if (!original.sourceId || target.width !== original.width || target.height !== original.height) throw fail(409, 'This selection or guide belongs to another image.');
      const owner = get(fromEnvironmentId, original.sourceId, 'source');
      if (owner.digest !== target.digest) throw fail(409, 'This selection or guide belongs to another image.');
    }
    // Only bytes verified against an opaque AWIW record are copied. There is no
    // caller-provided path or native upload, and historical records stay intact.
    return save(environmentId, original, { kind, sourceId,
      artifactKey: `transfer:${fromEnvironmentId}:${id}:${sourceId}`,
      ...(original.metadata ? { metadata: { ...original.metadata,
        ...(kind === 'guide' ? { sourceDigest: get(environmentId, sourceId, 'source').digest } : {}) } } : {}) });
  }
  async function regionFromMaskBuffer(environmentId, sourceId, maskBuffer, { operation = 'replace', ...requested } = {}) {
    const controls = normalizeEditRegionOptions(requested);
    const original = await read(environmentId, sourceId, 'source');
    const { pixels, bbox } = await maskPixels(maskBuffer, original);
    const remove = operation === 'remove', fullScene = controls.contextPadding === null && remove && Math.max(original.width, original.height) <= 1024;
    const padding = controls.contextPadding ?? (remove ? Math.max(128, Math.min(512, Math.ceil(Math.max(bbox.width, bbox.height) * .5)))
      : Math.max(32, Math.min(192, Math.ceil(Math.max(bbox.width, bbox.height) * .2))));
    let processed = sharp(pixels, { raw: { width: original.width, height: original.height, channels: 1 } });
    if (controls.maskExpansion) processed = processed.erode(controls.maskExpansion);
    if (controls.feather) processed = processed.blur(controls.feather);
    const effective = await processed.extractChannel(0).raw().toBuffer();
    let left = original.width, top = original.height, right = 0, bottom = 0;
    for (let i = 0; i < effective.length; i++) {
      // Feather only the outer boundary. The user's selected core stays editable.
      effective[i] = Math.max(effective[i], pixels[i]);
      if (effective[i]) { const x = i % original.width, y = Math.floor(i / original.width); left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x + 1); bottom = Math.max(bottom, y + 1); }
    }
    const x = fullScene ? 0 : Math.max(0, Math.min(bbox.x - padding, left)), y = fullScene ? 0 : Math.max(0, Math.min(bbox.y - padding, top));
    const width = fullScene ? original.width : Math.min(original.width, Math.max(bbox.x + bbox.width + padding, right)) - x;
    const height = fullScene ? original.height : Math.min(original.height, Math.max(bbox.y + bbox.height + padding, bottom)) - y;
    // Removal benefits from more surrounding scene to reconstruct a continuous
    // background. Only context expands; the exact editable mask stays the same.
    // Small growth covers boundary remnants; a short feather blends the edge.
    // Include the effective bounds, so even a wide feather stays inside the crop.
    // Sharp's morphology treats black as foreground: erode grows our white
    // edit area. Dilate shrinks it and leaves the original object's outline.
    const fullMaskBuffer = await sharp(effective, { raw: { width: original.width, height: original.height, channels: 1 } }).png().toBuffer();
    const blend = await sharp(fullMaskBuffer, imageOptions).extract({ left: x, top: y, width, height }).png().toBuffer();
    const crop = await sharp(original.buffer, imageOptions).extract({ left: x, top: y, width, height }).png().toBuffer();
    return { source: original, crop: { x, y, width, height }, controls,
      effectiveBounds: { x: left, y: top, width: right - left, height: bottom - top },
      selectionBounds: { x: bbox.x - x, y: bbox.y - y, width: bbox.width, height: bbox.height }, cropBuffer: crop, maskBuffer: blend, fullMaskBuffer };
  }
  async function region(environmentId, sourceId, maskId, options = {}) {
    const selected = await read(environmentId, maskId, 'mask');
    if (selected.sourceId !== sourceId) throw fail(409, 'This selection belongs to another image. Select the area again.');
    return regionFromMaskBuffer(environmentId, sourceId, selected.buffer, options);
  }
  return { get, dto, open, read, source, guide, mask, clone, region, regionFromMaskBuffer, artifact, close: () => db.close() };
}
