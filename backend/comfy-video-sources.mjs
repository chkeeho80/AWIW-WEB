import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { createVideoReferenceSources, isVideoMediaReference } from './comfy-video-reference-sources.mjs';
import { createImageEditAssets, EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';

export const VIDEO_SOURCE_MAX_BYTES = 16 * 1024 * 1024;
const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

export function decodeVideoSource(value) {
  const match = typeof value === 'string' && value.match(/^data:image\/(?:png|jpeg|webp|avif);base64,([A-Za-z0-9+/]+={0,2})$/);
  if (!match || match[1].length > Math.ceil(VIDEO_SOURCE_MAX_BYTES / 3) * 4) throw fail(400, 'Choose a PNG, JPEG, WebP or AVIF image up to 16 MiB.');
  const buffer = Buffer.from(match[1], 'base64');
  if (!buffer.length || buffer.length > VIDEO_SOURCE_MAX_BYTES || buffer.toString('base64') !== match[1]) throw fail(400, 'The starting image encoding is invalid.');
  return buffer;
}

// The same verified image store backs editing and video, with separate records.
// Only a server-owned source ID crosses the generation service boundary.
export async function createComfyVideoSources({ directory, getEnvironment, request, readGalleryImage, readJobFile, resolveGalleryVideo, resolveGalleryAudio }) {
  const assets = await createImageEditAssets({ directory });
  const media = await createVideoReferenceSources({ directory: join(directory, 'references'), resolveGalleryVideo, resolveGalleryAudio });
  const pending = new Set(), transfers = new Map(); let closed = false, closing;
  function run(fn) {
    if (closed) return Promise.reject(fail(503, 'Video image storage is shutting down.'));
    const operation = Promise.resolve().then(fn); pending.add(operation);
    operation.then(() => pending.delete(operation), () => pending.delete(operation));
    return operation;
  }
  function dto(environmentId, asset) {
    return { id: asset.id, name: asset.name, width: asset.width, height: asset.height, mediaType: 'image',
      url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/sources/${asset.id}/file` };
  }
  function get(environmentId, sourceId) {
    if (isVideoMediaReference(sourceId)) return media.get(environmentId, sourceId).then(value => ({ ...value, url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/sources/${sourceId}/file` }));
    return dto(environmentId, assets.get(environmentId, sourceId, 'source'));
  }
  // Local assistants read only verified, environment-owned starting images.
  function read(environmentId, sourceId) {
    return run(() => isVideoMediaReference(sourceId) ? media.read(environmentId, sourceId) : assets.read(environmentId, sourceId, 'source'));
  }
  async function source(environmentId, body, internal) {
    if (internal !== undefined && (!plain(internal) || Object.keys(internal).some(key => key !== 'artifactKey')
      || !/^director-film-frame-[a-f0-9]{64}$/.test(internal.artifactKey || ''))) throw fail(400, 'Use an exact trusted Director frame cache key.');
    if (!plain(body) || [body.dataUrl, body.assetId, body.promptId, body.sourceId].filter(Boolean).length !== 1
      || Object.keys(body).some(key => !['dataUrl', 'name', 'assetId', 'promptId', 'fileIndex', 'sourceId', 'mediaType', 'trimStart', 'trimEnd', 'purpose', 'maxPixels'].includes(key))) {
      throw fail(400, 'Choose one uploaded image, Gallery image or generated image.');
    }
    // Reopening an immutable owned source must work for older callers that
    // retained only its opaque ID. Explicit media choices stay authoritative.
    const mediaType = body.mediaType ?? (isVideoMediaReference(body.sourceId) ? (await media.get(environmentId, body.sourceId)).mediaType : 'image');
    if (!['image', 'video', 'audio'].includes(mediaType)) throw fail(400, 'Choose image, video or audio reference media.');
    if (mediaType !== 'image') {
      if (internal !== undefined) throw fail(400, 'Director frame cache accepts only images.');
      const value = await media.put(environmentId, { ...body, mediaType });
      return { ...value, url: `/api/comfy/environments/${encodeURIComponent(environmentId)}/video/sources/${value.id}/file` };
    }
    if (body.trimStart !== undefined || body.trimEnd !== undefined) throw fail(400, 'Trimming applies only to video or audio references.');
    if (body.sourceId) {
      // Reading verifies the persisted bytes as well as the environment owner.
      return dto(environmentId, await assets.read(environmentId, body.sourceId, 'source'));
    }
    let buffer, name;
    if (body.dataUrl) { buffer = decodeVideoSource(body.dataUrl); name = body.name || 'Starting image.png'; }
    else if (body.assetId) {
      if (!readGalleryImage) throw fail(409, 'Gallery image access is unavailable.');
      ({ buffer, name } = await readGalleryImage(body.assetId));
    } else {
      if (!readJobFile || typeof body.promptId !== 'string' || !Number.isSafeInteger(body.fileIndex) || body.fileIndex < 0) throw fail(400, 'Choose a recorded generated image.');
      ({ buffer, name } = await readJobFile(environmentId, body.promptId, body.fileIndex));
    }
    const saved = await assets.source(environmentId, buffer, { name, galleryAssetId:body.assetId, ...(internal ? { artifactKey: internal.artifactKey } : {}) });
    return dto(environmentId, saved);
  }
  async function upload(environmentId, sourceId, { beforeMutation } = {}) {
    const environment = getEnvironment(environmentId);
    if (isVideoMediaReference(sourceId)) {
      const original = await media.read(environmentId, sourceId), extension = original.mediaType === 'video' ? '.mp4' : '.wav';
      const name = `awiw-reference-${original.revision}${extension}`, subfolder = 'awiw_video_inputs';
      const formData = new FormData(); formData.set('image', new Blob([original.buffer], { type: original.mimeType }), name);
      formData.set('type', 'input'); formData.set('subfolder', subfolder); formData.set('overwrite', 'false');
      await beforeMutation?.();
      const result = await request(environment, 'upload/image', { method: 'POST', formData });
      if (result?.name !== name || result?.subfolder !== subfolder || result?.type !== 'input') throw fail(502, 'ComfyUI did not confirm the media reference upload.');
      return `${subfolder}/${name}`;
    }
    const original = await assets.read(environmentId, sourceId, 'source');
    if (original.buffer.length > EDIT_MAX_BYTES) throw fail(413, 'The normalized starting image is too large.');
    // Stable, content-addressed inputs let native LoadImage/conditioning caches
    // survive take retries. Always post verified bytes: a restarted engine may
    // have lost its input directory. Comfy deduplicates identical uploads when
    // overwrite is false, without replacing another file.
    const digest = createHash('sha256').update(original.buffer).digest('hex');
    const name = `awiw-video-${digest}.png`, subfolder = 'awiw_video_inputs';
    const formData = new FormData();
    formData.set('image', new Blob([original.buffer], { type: 'image/png' }), name);
    formData.set('type', 'input'); formData.set('subfolder', subfolder); formData.set('overwrite', 'false');
    await beforeMutation?.();
    const result = await request(environment, 'upload/image', { method: 'POST', formData });
    if (result?.name !== name || result?.subfolder !== subfolder || result?.type !== 'input') throw fail(502, 'ComfyUI did not confirm the starting image upload.');
    return `${subfolder}/${name}`;
  }
  async function cloneSource(environmentId, sourceId, targetEnvironmentId) {
    getEnvironment(targetEnvironmentId);
    if (isVideoMediaReference(sourceId)) {
      const key = JSON.stringify(['media', environmentId, sourceId, targetEnvironmentId]);
      if (!transfers.has(key)) { const promise = media.clone(environmentId, sourceId, targetEnvironmentId); transfers.set(key, promise); promise.catch(() => transfers.delete(key)); }
      const value = await transfers.get(key); return { ...value, url: `/api/comfy/environments/${encodeURIComponent(targetEnvironmentId)}/video/sources/${value.id}/file` };
    }
    const original = await assets.read(environmentId, sourceId, 'source');
    if (environmentId === targetEnvironmentId) return dto(environmentId, original);
    // Preserve the authored source and copy only verified AWIW-owned bytes.
    // Uploading into the selected engine remains a separate guarded operation.
    const key = JSON.stringify([environmentId, sourceId, targetEnvironmentId]);
    if (!transfers.has(key)) {
      const transfer = assets.source(targetEnvironmentId, original.buffer, { name: original.name, galleryAssetId:original.metadata?.galleryAssetId });
      transfers.set(key, transfer);
      transfer.catch(() => { if (transfers.get(key) === transfer) transfers.delete(key); });
      // This is an in-memory optimization, not the source of truth.
      if (transfers.size > 1024) transfers.delete(transfers.keys().next().value);
    }
    const copied = await transfers.get(key);
    return dto(targetEnvironmentId, await assets.read(targetEnvironmentId, copied.id, 'source'));
  }
  async function handle({ method, path, body = {} }) {
    const route = path.match(/^\/api\/comfy\/environments\/([^/]+)\/video\/sources(?:\/([^/]+)\/(file))?$/);
    if (!route) return null;
    const [, environmentId, id, file] = route;
    if (method === 'POST' && !id) return { status: 201, data: await run(() => source(environmentId, body)) };
    if (['GET', 'HEAD'].includes(method) && id && file) return run(async () => ({ file: isVideoMediaReference(id) ? await media.open(environmentId, id) : await assets.open(environmentId, id, 'source') }));
    throw fail(405, 'This starting-image action does not support that method.');
  }
  // Read just the record owned by this environment. Never download or
  // decode the underlying reference as part of a memory lookup.
  async function libraryOrigin(environmentId, id) {
    try {
      return isVideoMediaReference(id) ? await media.libraryOrigin(environmentId, id)
        : assets.get(environmentId, id, 'source').metadata?.galleryAssetId;
    } catch (error) {
      if (error.statusCode === 404) return undefined;
      throw error;
    }
  }
  return { get, read, libraryOrigin, clone: (id, sourceId, target) => run(() => cloneSource(id, sourceId, target)), source: (id, body, internal) => run(() => source(id, body, internal)), upload: (id, sourceId, options) => run(() => upload(id, sourceId, options)), handle,
    close() { if (closing) return closing; closed = true; closing = Promise.allSettled([...pending]).then(() => Promise.allSettled([assets.close(), media.close()])); return closing; } };
}
