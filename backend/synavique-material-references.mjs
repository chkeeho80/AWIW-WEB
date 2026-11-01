import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { normalizeSynaviqueMetadataSummary } from './synavique-material-media.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const identifier = /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const maxBytes = 10 * 1024 * 1024;
const maxPixels = 40_000_000;
const text = (value, limit = 500) => typeof value === 'string' ? value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, limit) : undefined;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const integer = value => Number.isSafeInteger(value) && value >= 0 ? value : undefined;
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const choose = (value, keys, limit = 500) => Object.fromEntries(keys.flatMap(key => {
  const item = value?.[key];
  return typeof item === 'string' ? [[key, text(item, limit)]] : typeof item === 'number' && Number.isFinite(item) || typeof item === 'boolean' ? [[key, item]] : [];
}));

// This is a capability ceiling, not a declaration that an engine is installed.
// Read the live native editor catalog before choosing an engine or generating.
export const SYNAVIQUE_REFERENCE_CAPABILITIES = Object.freeze({
  target: 'image-edit', catalogTool: 'awiw_image_edit_native_catalog', generationTool: 'awiw_image_edit_native_generate',
  engines: Object.freeze([
    Object.freeze({ engine: 'moss-reference-edit', generationMode: 'whole-image', maxImages: 1, maskRequired: false, extraReferenceSupported: false }),
    Object.freeze({ engine: 'reference-edit', generationMode: 'masked', maxImages: 2, maskRequired: true, extraReferenceSupported: true }),
    Object.freeze({ engine: 'flux3-reference-edit', generationMode: 'masked', maxImages: 2, maskRequired: true, extraReferenceSupported: true }),
  ]),
  guidance: 'Use sourceId as the base image and, for a supported two-image editor, one other prepared sourceId as referenceSourceId. Use the base fullMaskId only when intentionally replacing the whole canvas. MOSS takes one source with no mask or extra reference. More attached images do not automatically become generation inputs. Read the live catalog; unavailable engines must not be claimed as supported locally.',
});

function identities(input) {
  if (!plain(input) || !uuid.test(input.roomId || '') || !uuid.test(input.attachmentId || '')) throw fail(400, 'Choose one attached material in its original conversation.');
  return { roomId: input.roomId.toLowerCase(), attachmentId: input.attachmentId.toLowerCase() };
}

function materialSummary(material, identity) {
  const media = plain(material.media) ? material.media : {};
  const kind = material.kind || media.kind || (String(material.mime || '').startsWith('video/') ? 'video' : String(material.mime || '').startsWith('image/') ? 'image' : 'text');
  const result = { ...identity, ...choose(material, ['name', 'mime', 'size', 'sha256', 'assetId', 'revision']), kind,
    origin: material.assetId ? 'asset' : 'upload',
    metadata: normalizeSynaviqueMetadataSummary(material.metadataSummary || material.metadata || media.metadata, { source: material.assetId ? 'asset' : 'upload' }),
    ...(integer(material.width ?? media.width) !== undefined ? { width: integer(material.width ?? media.width) } : {}),
    ...(integer(material.height ?? media.height) !== undefined ? { height: integer(material.height ?? media.height) } : {}) };
  const duration = material.duration ?? media.duration;
  if (typeof duration === 'number' && Number.isFinite(duration) && duration >= 0) result.duration = duration;
  if (plain(material.perception)) result.perception = choose(material.perception, ['frameOnly', 'originalKind', 'representation', 'detailLimited', 'fallbackReason']);
  if (material.metadataSummary?.truncated) result.metadata.truncated = true;
  return result;
}

async function imageRepresentation(material) {
  const video = material.kind === 'video' || String(material.mime || '').startsWith('video/') || material.media?.kind === 'video';
  const bytes = video ? material.posterBytes : material.bytes ?? material.buffer;
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw fail(409, video ? 'Prepare an explicit still frame from this video before using it as an image reference. A clip is not a still image.' : 'The immutable attached image bytes are unavailable.');
  if (!video && typeof material.sha256 === 'string' && /^[a-f0-9]{64}$/i.test(material.sha256) && hash(bytes) !== material.sha256.toLowerCase()) throw fail(409, 'The attached image changed. Attach the original again.');
  const image = sharp(bytes, { limitInputPixels: maxPixels, failOn: 'warning', animated: false });
  let info;
  try { info = await image.metadata(); } catch { throw fail(400, 'The attached image cannot be decoded safely.'); }
  if (!(['png', 'jpeg', 'webp', 'avif'].includes(info.format) || info.format === 'heif' && info.compression === 'av1') || !info.width || !info.height || (info.pages || 1) > 1 || info.width * info.height > maxPixels) throw fail(400, 'Choose a single PNG, JPEG, WebP or AVIF image reference.');
  let output, format;
  // Small originals keep their exact pixels. Larger references get an explicit
  // bounded representation; the uploaded original and its metadata stay intact.
  if (bytes.length <= maxBytes && Math.max(info.width, info.height) <= 2048) { output = bytes; format = info.format === 'heif' ? 'avif' : info.format; }
  else {
    try { output = await sharp(bytes, { limitInputPixels: maxPixels, failOn: 'warning' }).rotate().resize({ width: 2048, height: 2048, fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 92, mozjpeg: true }).toBuffer(); }
    catch { throw fail(400, 'The attached image reference could not be prepared.'); }
    format = 'jpeg';
  }
  if (output.length > maxBytes) throw fail(413, 'The prepared image reference exceeds the native editor upload limit.');
  const prepared = await sharp(output, { limitInputPixels: maxPixels }).metadata();
  return { imageDataUrl: `data:image/${format};base64,${output.toString('base64')}`,
    representation: { role: video ? 'video-still-frame' : 'still-image', originalSha256: material.sha256 || hash(bytes), sha256: hash(output),
      width: prepared.width, height: prepared.height, mime: `image/${format}`, size: output.length,
      transformed: !output.equals(bytes), ...(video && Number.isFinite(material.posterTime) ? { frameTime: material.posterTime } : {}) } };
}

// Preparation is an adapter to the existing editor owner. It cannot generate,
// register an Asset, change a setting, or accept a caller-provided disk path.
export function createSynaviqueMaterialReferences({ readMaterial, prepareImageSource, prepareImageMask, isRoomMaterialSent,
  maxCached = 128 } = {}) {
  if (typeof readMaterial !== 'function' || typeof prepareImageSource !== 'function' || typeof isRoomMaterialSent !== 'function') throw new TypeError('Material references require the existing material and image source owners.');
  if (!Number.isSafeInteger(maxCached) || maxCached < 1 || maxCached > 512) throw new TypeError('Choose a bounded material reference cache size.');
  const cache = new Map(), pending = new Map();
  async function read(input) {
    const identity = identities(input);
    if (!await isRoomMaterialSent(identity.roomId, identity.attachmentId)) throw fail(404, 'This material is not attached to a sent message in this conversation.');
    const material = await readMaterial(identity.roomId, identity.attachmentId);
    if (!plain(material)) throw fail(404, 'The attached material is unavailable.');
    return { identity, material, summary: materialSummary(material, identity) };
  }
  async function get(input) { return (await read(input)).summary; }
  async function prepare(input) {
    const current = await read(input);
    if (!identifier.test(input.environmentId || '') || input.target !== 'image-edit') throw fail(400, 'Choose the target native image editor environment.');
    if (!['image', 'video'].includes(current.summary.kind)) throw fail(400, 'Choose an image or explicit video still for image editing.');
    const { identity, material, summary } = current;
    const assertAssetCurrent = async () => {
      if (!material.assetId) return;
      const after = await readMaterial(identity.roomId, identity.attachmentId);
      if (after?.assetId !== material.assetId || after?.revision !== material.revision || after?.kind !== material.kind) throw fail(409, 'The original Asset changed while preparing its reference. Attach the current version again.');
    };
    const fingerprint = material.assetId ? `asset:${material.assetId}:${material.revision || material.sha256 || ''}` : `upload:${material.sha256 || hash(material.bytes || material.buffer || Buffer.alloc(0))}`;
    // Room identity remains part of the key: no other room can receive a cache
    // ID merely by guessing an attachment name or matching its digest.
    const key = `${identity.roomId}:${fingerprint}:${input.environmentId}:image-edit`;
    if (pending.has(key)) {
      const retained = structuredClone(await pending.get(key)); await assertAssetCurrent();
      return { ...retained, ...identity, metadata: summary.metadata, reused: true };
    }
    if (pending.size >= 16) throw fail(429, 'Image reference preparation is busy. Try again shortly.');
    const task = (async () => {
      const cached = cache.get(key);
      if (cached) {
        let reusable = false;
        try {
          const verified = await prepareImageSource(input.environmentId, { sourceId: cached.sourceId });
          if (verified?.id !== cached.sourceId) throw fail(409, 'The cached reference identity changed.');
          reusable = true;
        } catch (error) {
          if (![404, 409, 410].includes(error?.statusCode)) throw error;
          cache.delete(key); // One bounded rebuild, never a retry loop.
        }
        if (reusable) {
          await assertAssetCurrent();
          cache.delete(key); cache.set(key, cached);
          return { ...cached, ...identity, metadata: summary.metadata, reused: true };
        }
      }
      let representation, source;
      if (material.assetId && summary.kind === 'image') {
        source = await prepareImageSource(input.environmentId, { assetId: material.assetId });
        await assertAssetCurrent();
        representation = { role: 'registered-image', assetId: material.assetId, ...(material.revision ? { revision: material.revision } : {}), transformed: false };
      } else {
        const prepared = await imageRepresentation(material); representation = prepared.representation;
        source = await prepareImageSource(input.environmentId, { imageDataUrl: prepared.imageDataUrl, name: text(material.name, 200) || 'Attached reference' });
      }
      if (!identifier.test(source?.id || '') || !Number.isSafeInteger(source.width) || !Number.isSafeInteger(source.height) || source.width < 1 || source.height < 1 || source.width * source.height > maxPixels) throw fail(502, 'The native editor did not return a valid prepared reference.');
      representation = { ...representation, width: source.width, height: source.height };
      let fullMaskId;
      if (typeof prepareImageMask === 'function') {
        const mask = await sharp({ create: { width: source.width, height: source.height, channels: 3, background: '#ffffff' } }).png().toBuffer();
        const prepared = await prepareImageMask(input.environmentId, { sourceId: source.id, operation: 'modify', maskDataUrl: `data:image/png;base64,${mask.toString('base64')}`, maskExpansion: 0, feather: 0, contextPadding: 32 });
        fullMaskId = prepared?.mask?.id || prepared?.id;
        if (!identifier.test(fullMaskId || '')) throw fail(502, 'The native editor did not return a valid full-canvas selection.');
      }
      await assertAssetCurrent();
      const receipt = { ...identity, target: 'image-edit', sourceId: source.id, environmentId: input.environmentId, sourceEnvironmentId: input.environmentId,
        width: source.width, height: source.height, ...(fullMaskId ? { fullMaskId } : {}),
        ...(summary.assetId ? { assetId: summary.assetId } : {}), ...(summary.sha256 ? { sha256: summary.sha256 } : {}),
        preparedRepresentation: representation, metadata: summary.metadata,
        capabilities: SYNAVIQUE_REFERENCE_CAPABILITIES, reused: false };
      cache.set(key, receipt);
      while (cache.size > maxCached) cache.delete(cache.keys().next().value);
      return receipt;
    })();
    pending.set(key, task);
    try { return structuredClone(await task); } finally { pending.delete(key); }
  }
  return { get, prepare };
}
