import { assetSummary, assetSearch, assetDetail, assetReuse, assetSettings, recordedImageEditSettings, voiceReferenceInput, voiceReferenceRequired } from '../mcp/asset-projections.mjs';
import { imageGenerationSettings } from '../src/image-generation-settings.js';
import { imagePreviewGeneration } from '../mcp/media-projections.mjs';
import { createHash } from 'node:crypto';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const allowed = (value, names) => { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some(key => !names.includes(key))) throw fail(400, 'Use supported asset read fields.'); };
const int = (value, fallback, min, max) => { if (value === undefined) return fallback; const n = Number(value); if (!Number.isSafeInteger(n) || n < min || n > max) throw fail(400, 'Use supported asset paging limits.'); return n; };
const check = signal => { if (signal?.aborted) throw fail(499, 'The asset read was cancelled.'); };
export const MCP_ASSET_MEDIA_CHUNK_BYTES = 1024 * 1024;
export const MCP_ASSET_MEDIA_MAX_BYTES = 128 * 1024 * 1024;
const MEDIA_MIME = new Set(['video/mp4', 'video/webm', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/flac', 'audio/mp4', 'audio/aac']);
const mediaInteger = (value, fallback, min, max) => {
  if (value === undefined && fallback !== undefined) return fallback;
  if (!(typeof value === 'number' && Number.isSafeInteger(value)
    || typeof value === 'string' && /^(?:0|[1-9][0-9]*)$/.test(value))) throw fail(400, 'Choose a whole-number media byte offset and bounded chunk length.');
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < min || number > max) throw fail(400, 'Choose a whole-number media byte offset and bounded chunk length.');
  return number;
};
const mediaRevision = (assetId, mimeType, stat) => createHash('sha256').update(JSON.stringify([
  assetId, mimeType, ...['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map(key => String(stat[key])),
])).digest('hex');

// This read-only adapter delegates catalog and registered-file authorization to
// Gallery. It does not register sources, scan folders, edit originals or infer
// recipes from a graph. External transport capability policy owns access.
export function createMcpAssets({ gallery, readRecordedComposerAsset, loadSharp = () => import('sharp').then(module => module.default) } = {}) {
  if (!gallery?.listImages || !gallery?.detail || !gallery?.handle || !gallery?.readImageForEdit) throw new Error('The Gallery asset read owner is required.');
  let sharpPromise;
  const get = async (assetId, signal) => { if (!identifier(assetId)) throw fail(400, 'Choose an exact asset ID.'); check(signal); const detail = await gallery.detail(assetId, { remote: false }); check(signal); if (!assetSummary(detail)) throw fail(404, 'The supported media asset was not found.'); return detail; };
  async function recorded(detail) {
    const metadata = detail.metadata || {}, archived = metadata.workflow?.extra?.awiw_composer;
    if (detail.mediaType === 'image') {
      const settings = imageGenerationSettings(archived);
      if (settings) return { kind: 'image', settings };
      const edit = archived?.version === 1 && archived.kind === 'image-edit' ? recordedImageEditSettings(archived.settings) : null;
      if (edit) return { kind: 'image-edit', settings: edit };
      const receipt = typeof readRecordedComposerAsset === 'function' ? await readRecordedComposerAsset(detail.id) : null;
      const fromReceipt = receipt?.kind === 'image-edit' ? recordedImageEditSettings(receipt.settings) : null;
      return fromReceipt ? { kind: 'image-edit', settings: fromReceipt, settingsEvidence: 'retained-composer-save-receipt' } : null;
    }
    if (detail.mediaType === 'video' && detail.videoGeneration?.kind !== 'video-edit' && detail.videoGeneration?.settings && typeof detail.videoGeneration.settings === 'object' && !Array.isArray(detail.videoGeneration.settings)
      && Object.keys(detail.videoGeneration.settings).length) return { kind: 'video', settings: detail.videoGeneration.settings };
    if (detail.mediaType === 'audio' && detail.voiceGeneration?.kind === 'voice' && detail.voiceGeneration.settings) {
      const generation = detail.voiceGeneration, settings = generation.settings, source = generation.referenceSource ?? generation.source;
      let referenceInput;
      if (voiceReferenceRequired(settings) && source && typeof source === 'object' && !Array.isArray(source)
        && (settings.referenceSourceId === undefined || settings.referenceSourceId === source.id)) {
        referenceInput = voiceReferenceInput(source.presetId !== undefined ? { kind: 'preset', presetId: source.presetId }
          : source.id !== undefined ? { kind: 'cached-source', sourceId: source.id, revision: source.revision }
          : { kind: 'asset', assetId: source.assetId, revision: source.revision });
      }
      return { kind: 'voice', settings, ...(referenceInput ? { referenceInput } : {}) };
    }
    if (detail.mediaType === 'audio' && detail.musicGeneration?.settings) return { kind: 'music', settings: detail.musicGeneration.settings };
    if (detail.mediaType === 'audio' && metadata.music?.settings) return { kind: 'music', settings: metadata.music.settings };
    return null;
  }
  const text = detail => ({ prompt: detail.metadata?.positive, negativePrompt: detail.metadata?.negative,
    lyrics: detail.metadata?.music?.settings?.lyrics, style: detail.metadata?.music?.settings?.style,
    speech: detail.metadata?.voice?.settings?.text });
  async function verifyFile(assetId, signal) {
    check(signal); const result = await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(assetId)}/file` });
    if (!result?.file?.handle) throw fail(409, 'The selected asset file could not be verified.');
    try { check(signal); } finally { await result.file.handle.close(); }
  }
  async function readMedia(assetId, operation, query, signal) {
    allowed(query, operation === 'media-info' ? [] : ['revision', 'offset', 'length']);
    let offset, length;
    if (operation === 'media-chunk') {
      if (typeof query.revision !== 'string' || !/^[a-f0-9]{64}$/.test(query.revision)) throw fail(400, 'Pin this media read to the exact returned revision.');
      offset = mediaInteger(query.offset, undefined, 0, MCP_ASSET_MEDIA_MAX_BYTES - 1);
      length = mediaInteger(query.length, MCP_ASSET_MEDIA_CHUNK_BYTES, 1, MCP_ASSET_MEDIA_CHUNK_BYTES);
    }
    const detail = await get(assetId, signal), summary = assetSummary(detail);
    if (summary.assetId !== assetId) throw fail(409, 'The selected registered media identity changed.');
    if (!['video', 'audio'].includes(summary.mediaType)) throw fail(400, 'Use the bounded image preview for still images.');
    const response = await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(assetId)}/file` });
    const file = response?.file, handle = file?.handle;
    if (!handle) throw fail(409, 'The selected registered media file is unavailable.');
    try {
      check(signal);
      if (!MEDIA_MIME.has(file.mime) || !file.mime.startsWith(summary.mediaType + '/')) throw fail(400, 'This registered media format is not supported for browser playback.');
      const before = await handle.stat({ bigint: true }), bytes = Number(before.size);
      if (!before.isFile() || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > MCP_ASSET_MEDIA_MAX_BYTES) {
        throw fail(413, 'Inline audio/video preview supports registered files up to 128 MiB to bound browser memory. Open larger files in AWIW.');
      }
      const revision = mediaRevision(assetId, file.mime, before);
      if (query.revision !== undefined && query.revision !== revision) throw fail(409, 'The registered media changed. Read its current information before loading it again.');
      const info = { assetId, mediaType: summary.mediaType, ...(summary.title ? { title: summary.title } : {}), mimeType: file.mime, bytes, revision, chunkBytes: MCP_ASSET_MEDIA_CHUNK_BYTES };
      if (operation === 'media-info') return info;
      if (offset >= bytes) throw fail(416, 'The requested media chunk starts beyond this file.');
      const buffer = Buffer.alloc(Math.min(length, bytes - offset));
      let read = 0;
      while (read < buffer.length) {
        check(signal);
        const part = await handle.read(buffer, read, buffer.length - read, offset + read);
        if (!Number.isSafeInteger(part.bytesRead) || part.bytesRead < 1 || part.bytesRead > buffer.length - read) throw fail(409, 'The registered media changed while reading its preview.');
        read += part.bytesRead;
      }
      check(signal);
      const after = await handle.stat({ bigint: true });
      if (!after.isFile() || mediaRevision(assetId, file.mime, after) !== revision) throw fail(409, 'The registered media changed while reading its preview.');
      return { ...info, offset, length: read, nextOffset: offset + read < bytes ? offset + read : null, data: buffer.toString('base64') };
    } finally { await handle.close(); }
  }
  return {
    // HTTP lifecycle drains accepted reads before this stateless adapter closes.
    close() {},
    async handle({ method, path, query = {}, signal } = {}) {
      if (path !== '/api/mcp/assets' && !path?.startsWith('/api/mcp/assets/')) return null;
      if (method !== 'GET') throw fail(405, 'Asset MCP operations are read-only.');
      const q = query instanceof URLSearchParams ? Object.fromEntries(query) : query;
      check(signal);
      const media = /^\/api\/mcp\/assets\/(media-info|media-chunk)\/([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/.exec(path);
      if (media) {
        if (query instanceof URLSearchParams && [...query.keys()].some((key, index, keys) => keys.indexOf(key) !== index)) throw fail(400, 'Use each media read field exactly once.');
        return { data: await readMedia(media[2], media[1], q, signal) };
      }
      if (path === '/api/mcp/assets/search') {
        allowed(q, ['query', 'mediaType', 'sourceId', 'offset', 'limit', 'availability', 'productionScope', 'origin', 'workId', 'originState']);
        if (q.origin !== undefined && !['library', 'canvas', 'set-studio', 'film', 'internal', 'test', 'legacy'].includes(q.origin)) throw fail(400, 'Choose a section of the library.');
        if (q.originState !== undefined && !['used', 'discarded', 'all'].includes(q.originState)) throw fail(400, 'Choose used, discarded or all.');
        if (q.workId !== undefined && !identifier(q.workId)) throw fail(400, 'Choose a canvas.');
        if (q.query !== undefined && (typeof q.query !== 'string' || q.query.length > 1000 || q.query.includes('\0'))) throw fail(400, 'Use a bounded asset search.');
        if (q.sourceId !== undefined && !identifier(q.sourceId)) throw fail(400, 'Choose a registered source ID.');
        if (q.mediaType !== undefined && !['all', 'image', 'video', 'audio'].includes(q.mediaType)) throw fail(400, 'Choose images, videos, audio or all.');
        if (q.availability !== undefined && !['all', 'available', 'missing'].includes(q.availability)) throw fail(400, 'Choose a saved asset file state.');
        if (q.productionScope !== undefined && !['library', 'production', 'all'].includes(q.productionScope)) throw fail(400, 'Choose library, production or all production scopes.');
        const productionLinks = await gallery.refreshProductionLinks?.();
        await gallery.refreshCharacterLinks?.();
        check(signal);
        const result = gallery.listImages({ q: q.query || '', mediaType: q.mediaType || 'all', sourceId: q.sourceId,
          offset: int(q.offset, 0, 0, 1000000), limit: int(q.limit, 20, 1, 50), availability: q.availability || 'all', ...(q.productionScope ? { productionScope: q.productionScope } : {}), ...(q.origin ? { origin: q.origin } : {}), ...(q.workId ? { workId: q.workId } : {}), ...(q.originState ? { originState: q.originState } : {}) });
        check(signal); return { data: assetSearch({ ...result, ...(productionLinks && productionLinks.status !== 'not-configured' && (productionLinks.status !== 'ready' || productionLinks.count > 0) ? { productionLinks } : {}) }) };
      }
      const match = /^\/api\/mcp\/assets\/(get|reuse|preview)\/([A-Za-z0-9][A-Za-z0-9_-]{0,199})$/.exec(path);
      if (!match) throw fail(404, 'This asset read operation was not found.');
      const [, operation, assetId] = match;
      allowed(q, operation === 'get' ? ['includeText'] : []);
      if (operation === 'get' && q.includeText !== undefined && ![true, false, 'true', 'false'].includes(q.includeText)) throw fail(400, 'Choose whether to read asset text.');
      const detail = await get(assetId, signal), record = await recorded(detail); check(signal);
      if (operation === 'get') return { data: assetDetail({ ...detail, reusableSettings: Boolean(record)
        && !(record.kind === 'voice' && voiceReferenceRequired(record.settings) && !record.referenceInput), text: text(detail) }, { includeText: q.includeText === true || q.includeText === 'true' }) };
      if (operation === 'reuse') {
        // Do not turn a root permission/identity error into a missing-file fact.
        await verifyFile(assetId, signal);
        return { data: assetReuse({ ...detail, fileVerified: true, kind: record?.kind, reusable: Boolean(record),
          ...(record ? { settings: assetSettings(record.settings, record.kind), referenceInput: record.referenceInput, settingsEvidence: record.settingsEvidence } : { reasonCode: 'no-recorded-authoring-settings' }) }) };
      }
      if (detail.mediaType !== 'image') throw fail(400, 'Image preview supports still images only.');
      const input = await gallery.readImageForEdit(assetId); check(signal);
      if (!Buffer.isBuffer(input?.buffer) || input.buffer.length > 64 * 1024 * 1024) throw fail(413, 'The selected image exceeds the preview input limit.');
      sharpPromise ??= loadSharp(); const sharp = await sharpPromise;
      const options = { limitInputPixels: 100000000, animated: false, failOn: 'error', sequentialRead: true };
      const metadata = await sharp(input.buffer, options).metadata();
      if (!['png', 'jpeg', 'webp', 'avif', 'heif'].includes(metadata.format)) throw fail(400, 'The selected file is not a supported raster image.');
      const { data, info } = await sharp(input.buffer, options).rotate().resize({ width: 768, height: 768, fit: 'inside', withoutEnlargement: true }).webp({ quality: 75, effort: 2 }).toBuffer({ resolveWithObject: true });
      if (data.length > 256 * 1024) throw fail(413, 'This image exceeds the bounded preview output limit.');
      check(signal);
      const generation = detail.stale === true || detail.cacheState === 'stale' ? undefined : imagePreviewGeneration(record);
      return { data: { assetId, mediaType: 'image', fileVerified: true, ...(generation ? { generation } : {}),
        preview: { mimeType: 'image/webp', data: data.toString('base64'), width: info.width, height: info.height, bytes: data.length } } };
    },
  };
}
