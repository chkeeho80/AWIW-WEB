import { promises as fs, constants } from 'node:fs';
import { join, resolve } from 'node:path';
import { randomUUID, createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';

export const EDIT_MAX_BYTES = 64 * 1024 * 1024;
export const EDIT_MAX_PIXELS = 40_000_000;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const hash = buffer => createHash('sha256').update(buffer).digest('hex');
const idPattern = /^edit_[a-f0-9-]{36}$/;
const imageOptions = { limitInputPixels: EDIT_MAX_PIXELS, animated: false, failOn: 'error' };
const cleanName = name => String(name || 'Image.png').split(/[\\/]/).at(-1).replace(/[\x00-\x1f]/g, '').slice(0, 200) || 'Image.png';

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
export async function createImageEditAssets({ directory }) {
  const dir = resolve(directory); await fs.mkdir(dir, { recursive: true });
  const anchor = await fs.lstat(dir, { bigint: true }), real = await fs.realpath(dir);
  if (!anchor.isDirectory() || anchor.isSymbolicLink() || real !== dir) throw fail(409, 'Image editing storage must be a regular local directory.');
  const db = new DatabaseSync(join(dir, 'assets.sqlite3'));
  db.exec(`PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY,environment_id TEXT NOT NULL,kind TEXT NOT NULL,source_id TEXT NOT NULL DEFAULT '',artifact_key TEXT UNIQUE,data TEXT NOT NULL);`);
  async function checkDirectory() {
    const current = await fs.lstat(dir, { bigint: true });
    if (!current.isDirectory() || current.isSymbolicLink() || current.dev !== anchor.dev || current.ino !== anchor.ino || await fs.realpath(dir) !== real) throw fail(409, 'Image editing storage changed. Restart after restoring its folder.');
  }
  function get(environmentId, id, kind) {
    if (!idPattern.test(String(id))) throw fail(404, 'This editing image is not available.');
    const row = db.prepare('SELECT * FROM assets WHERE id=? AND environment_id=?').get(id, environmentId);
    if (!row || kind && row.kind !== kind) throw fail(404, 'This editing image does not belong to the selected environment.');
    return { ...JSON.parse(row.data), id: row.id, kind: row.kind, sourceId: row.source_id };
  }
  function dto(environmentId, asset) {
    return { id: asset.id, url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/image/edit/${asset.kind === 'mask' ? 'masks' : 'sources'}/${asset.id}/file`,
      width: asset.width, height: asset.height, name: asset.name };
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
  async function save(environmentId, value, { kind = 'source', sourceId = '', artifactKey = '' } = {}) {
    const existing = artifactKey && artifact(environmentId, artifactKey); if (existing) return dto(environmentId, existing);
    bounded(value.buffer); await checkDirectory();
    const id = 'edit_' + randomUUID(), data = { name: cleanName(value.name), width: value.width, height: value.height, size: value.buffer.length, digest: hash(value.buffer), createdAt: new Date().toISOString() };
    await fs.writeFile(join(dir, id + '.png'), value.buffer, { flag: 'wx' }); await checkDirectory();
    db.prepare('INSERT INTO assets(id,environment_id,kind,source_id,artifact_key,data) VALUES(?,?,?,?,?,?)').run(id, environmentId, kind, sourceId, artifactKey ? `${environmentId}:${artifactKey}` : null, JSON.stringify(data));
    return dto(environmentId, { ...data, id, kind });
  }
  async function source(environmentId, buffer, { name = 'Image.png', artifactKey = '', expectedDimensions, preserveAlphaFrom } = {}) {
    const value = await sourcePng(buffer);
    if (expectedDimensions && (value.width !== expectedDimensions.width || value.height !== expectedDimensions.height)) throw fail(502, 'The edited result does not preserve the source dimensions.');
    if (preserveAlphaFrom) {
      const original = await read(environmentId, preserveAlphaFrom, 'source');
      if (original.width !== value.width || original.height !== value.height) throw fail(502, 'The edited result does not preserve the source dimensions.');
      if ((await sharp(original.buffer, imageOptions).metadata()).hasAlpha) {
        const alpha = await sharp(original.buffer, imageOptions).extractChannel('alpha').raw().toBuffer();
        // Sharp removes alpha after channel joins within one pipeline. Finish
        // the RGB conversion first so the restored channel cannot be discarded.
        const rgb = await sharp(value.buffer, imageOptions).removeAlpha().raw().toBuffer();
        value.buffer = await sharp(rgb, { raw: { width: original.width, height: original.height, channels: 3 } })
          .joinChannel(alpha, { raw: { width: original.width, height: original.height, channels: 1 } }).png().toBuffer();
      }
    }
    return save(environmentId, { ...value, name }, { artifactKey });
  }
  async function mask(environmentId, sourceId, buffer, { artifactKey = '' } = {}) {
    const original = get(environmentId, sourceId, 'source'), { pixels } = await maskPixels(buffer, original);
    const normalized = await sharp(pixels, { raw: { width: original.width, height: original.height, channels: 1 } }).png().toBuffer();
    return save(environmentId, { buffer: normalized, width: original.width, height: original.height, name: 'Selection.png' }, { kind: 'mask', sourceId, artifactKey });
  }
  async function region(environmentId, sourceId, maskId, { operation = 'replace' } = {}) {
    const original = await read(environmentId, sourceId, 'source'), selected = await read(environmentId, maskId, 'mask');
    if (selected.sourceId !== sourceId) throw fail(409, 'This selection belongs to another image. Select the area again.');
    const { pixels, bbox } = await maskPixels(selected.buffer, original);
    const remove = operation === 'remove', fullScene = remove && Math.max(original.width, original.height) <= 1024;
    const padding = remove ? Math.max(128, Math.min(512, Math.ceil(Math.max(bbox.width, bbox.height) * .5)))
      : Math.max(32, Math.min(192, Math.ceil(Math.max(bbox.width, bbox.height) * .2)));
    const x = fullScene ? 0 : Math.max(0, bbox.x - padding), y = fullScene ? 0 : Math.max(0, bbox.y - padding);
    const width = fullScene ? original.width : Math.min(original.width, bbox.x + bbox.width + padding) - x;
    const height = fullScene ? original.height : Math.min(original.height, bbox.y + bbox.height + padding) - y;
    // Removal benefits from more surrounding scene to reconstruct a continuous
    // background. Only context expands; the exact editable mask stays the same.
    // Small growth covers boundary remnants; a short feather blends the edge.
    // Padding exceeds both, so every affected pixel stays inside the crop.
    // Sharp's morphology treats black as foreground: erode grows our white
    // edit area. Dilate shrinks it and leaves the original object's outline.
    const blend = await sharp(pixels, { raw: { width: original.width, height: original.height, channels: 1 } }).erode(3).blur(1).extract({ left: x, top: y, width, height }).png().toBuffer();
    const crop = await sharp(original.buffer, imageOptions).extract({ left: x, top: y, width, height }).png().toBuffer();
    return { source: original, crop: { x, y, width, height }, cropBuffer: crop, maskBuffer: blend };
  }
  return { get, dto, open, read, source, mask, region, artifact, close: () => db.close() };
}
