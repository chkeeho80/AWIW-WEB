import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import {
  MiB, UUID, BUCKETS, fail, hash, stamp, validateStudioUploadUrl, attachmentLocation, VIDEO_LIMITS,
} from './civitai-studio-validation.mjs';
import { createHash } from 'node:crypto';
import { comfyGraph, pictureToSend, sentForm } from './civitai-studio-picture.mjs';
import { networkFailure } from './civitai-client.mjs';

// Storage closed or does not know this upload session (it may have been completed, with the answer lost): it is no use any more.
const sessionRefused = error => [400, 404, 502].includes(error.statusCode);

function assertActive(signal) {
  if (signal?.aborted) throw Object.assign(fail(499, 'The Studio operation was cancelled.'), { cause: signal.reason });
}

function combinedSignal(lifecycle, request) {
  const signals = [lifecycle, request].filter(Boolean);
  return signals.length > 1 ? AbortSignal.any(signals) : signals[0];
}

/** Read reviewed local bytes and upload only to validated provider storage. */
export function createStudioMedia({ mediaDir, galleryProvider, client, fetchImpl = fetch, save, signal: lifecycleSignal } = {}) {
  const signalFor = options => combinedSignal(lifecycleSignal, options?.signal);

  async function request(route, options, signal) {
    assertActive(signal);
    try {
      const response = await client.request(route, { ...options, signal });
      assertActive(signal);
      return response;
    } catch (error) {
      assertActive(signal);
      throw error;
    }
  }

  async function readGallery(image, options = {}) {
    const signal = signalFor(options);
    assertActive(signal);
    const gallery = galleryProvider();
    if (!gallery) throw fail(503, 'Gallery is unavailable.');
    const result = await gallery.handle({
      method: 'GET', path: `/api/gallery/images/${encodeURIComponent(image.galleryId)}/file`, signal,
    });
    const file = result?.file;
    if (!file?.handle) throw fail(503, 'The Gallery image file is unavailable.');
    try {
      // A cancellation may arrive while Gallery acquires the handle. It still
      // belongs to this reader and must be closed before rejecting the read.
      assertActive(signal);
      const before = await file.handle.stat();
      if (!before.size || before.size > 50 * MiB) throw fail(400, 'Studio images must be between 1 byte and 50 MiB.');
      const bytes = Buffer.alloc(before.size);
      let offset = 0;
      while (offset < bytes.length) {
        assertActive(signal);
        const { bytesRead } = await file.handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await file.handle.stat();
      assertActive(signal);
      if (offset !== bytes.length || after.size !== before.size || after.mtimeMs !== before.mtimeMs || after.ctimeMs !== before.ctimeMs) {
        throw fail(409, 'The Gallery image changed while reading.');
      }
      return { bytes, mime: file.mime, digest: hash(bytes) };
    } finally {
      await file.handle.close();
    }
  }

  // A video can be up to 2 GiB: it is never held whole. It is read in pieces from the same Gallery handle,
  // both to fingerprint it for review and while its parts are sent.
  async function openGalleryVideo(image, signal) {
    assertActive(signal);
    const gallery = galleryProvider();
    if (!gallery) throw fail(503, 'Gallery is unavailable.');
    const result = await gallery.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(image.galleryId)}/file`, signal });
    const file = result?.file;
    if (!file?.handle) throw fail(503, 'The Gallery video file is unavailable.');
    try {
      assertActive(signal);
      const info = await file.handle.stat();
      if (!info.size || info.size > VIDEO_LIMITS.bytes) throw fail(400, 'Studio videos must be between 1 byte and 2047 MiB.');
      return { handle: file.handle, size: info.size, mtimeMs: info.mtimeMs, ctimeMs: info.ctimeMs };
    } catch (error) { await file.handle.close(); throw error; }
  }
  async function readPiece(file, offset, length, signal) {
    const bytes = Buffer.alloc(length); let done = 0;
    while (done < length) {
      assertActive(signal);
      const { bytesRead } = await file.handle.read(bytes, done, length - done, offset + done);
      if (!bytesRead) throw fail(409, 'The Gallery video changed while reading.');
      done += bytesRead;
    }
    return bytes;
  }
  async function unchanged(file) {
    const after = await file.handle.stat();
    if (after.size !== file.size || after.mtimeMs !== file.mtimeMs || after.ctimeMs !== file.ctimeMs) throw fail(409, 'The Gallery video changed while reading.');
  }
  async function digestGalleryVideo(image, options = {}) {
    const signal = signalFor(options), file = await openGalleryVideo(image, signal);
    try {
      const sum = createHash('sha256'), piece = 8 * MiB;
      for (let offset = 0; offset < file.size; offset += piece) sum.update(await readPiece(file, offset, Math.min(piece, file.size - offset), signal));
      await unchanged(file);
      return { digest: sum.digest('hex'), size: file.size, mime: image.mime };
    } finally { await file.handle.close(); }
  }

  async function uploadVideo(draft, image, expectedDigest, options = {}) {
    const signal = signalFor(options), slot = 'video:' + image.galleryId;
    if (image.upload?.digest === expectedDigest && UUID.test(image.upload.uuid || '')) return;
    draft.uploads ||= {};
    let checkpoint = draft.uploads[slot];
    const resumed = checkpoint?.digest === expectedDigest && checkpoint.completing;
    if (!resumed) {
      const file = await openGalleryVideo(image, signal);
      try {
        // The same start Civitai's post editor uses for every picture and video it uploads (useMediaUpload → useS3Upload).
        const raw = await request('/api/v1/image-upload/multipart', {
          method: 'POST', body: { filename: encodeURIComponent(image.name), type: 'image', size: file.size, mimeType: image.mime }, expectedCredentialHash: options.expectedCredentialHash,
        }, signal);
        if (!raw || !UUID.test(raw.key || '') || typeof raw.uploadId !== 'string' || !raw.uploadId || typeof raw.bucket !== 'string' || !raw.bucket) {
          throw fail(502, 'Civitai returned an invalid video upload session.');
        }
        const chunk = raw.chunkSize || 25 * MiB, count = Math.ceil(file.size / chunk);
        if (!Number.isInteger(chunk) || chunk < 5 * MiB || chunk > 512 * MiB || !Array.isArray(raw.urls) || raw.urls.length !== count) throw fail(502, 'Invalid video upload parts.');
        const sum = createHash('sha256'), parts = [];
        for (let index = 0; index < count; index++) {
          assertActive(signal);
          const entry = raw.urls[index];
          if (entry?.partNumber !== index + 1) throw fail(502, 'Invalid video part order.');
          const url = validateStudioUploadUrl(entry.url);
          if (url.searchParams.get('uploadId') !== raw.uploadId || url.searchParams.get('partNumber') !== String(index + 1)) throw fail(502, 'Video storage identity does not match its session.');
          const bytes = await readPiece(file, index * chunk, Math.min(chunk, file.size - index * chunk), signal);
          sum.update(bytes);
          const headers = await put(url, bytes, 'application/octet-stream', { signal });
          const etag = headers.get('etag');
          if (!etag || etag.length > 256 || /[\r\n]/.test(etag)) throw fail(502, 'Storage did not confirm the video part.');
          parts.push({ ETag: etag, PartNumber: index + 1 });
        }
        await unchanged(file);
        if (sum.digest('hex') !== expectedDigest) throw fail(409, 'The selected video changed after review.');
        checkpoint = draft.uploads[slot] = {
          digest: expectedDigest, completing: true, parts,
          session: { bucket: raw.bucket, key: raw.key, uploadId: raw.uploadId, type: 'image', ...(raw.backend ? { backend: raw.backend } : {}) },
        };
        await save(draft);
      } finally { await file.handle.close(); }
    }
    assertActive(signal);
    try {
      await request('/api/upload/complete', {
        method: 'POST', body: { ...checkpoint.session, parts: checkpoint.parts }, expectedCredentialHash: options.expectedCredentialHash,
      }, signal);
    } catch (error) {
      if (!sessionRefused(error)) throw error;
      delete draft.uploads[slot]; await save(draft);
      if (!resumed) throw error;
      return uploadVideo(draft, image, expectedDigest, options);
    }
    assertActive(signal);
    image.upload = { uuid: checkpoint.session.key.toLowerCase(), digest: expectedDigest, uploadedAt: stamp() };
    delete draft.uploads[slot];
    await save(draft);
  }

  async function verifiedAttachment(asset, options = {}) {
    const signal = signalFor(options);
    assertActive(signal);
    if (!/^attachment_[\da-f-]+$/.test(asset.id) || asset.filename !== asset.id) throw fail(403, 'Invalid staged attachment identity.');
    const full = path.join(mediaDir, asset.filename);
    const before = await fs.lstat(full);
    if (before.isSymbolicLink() || !before.isFile() || before.size !== asset.size) throw fail(409, 'The staged attachment changed.');
    assertActive(signal);
    const handle = await fs.open(full, constants.O_RDONLY | (constants.O_NOFOLLOW || 0));
    let accepted = false;
    try {
      assertActive(signal);
      const opened = await handle.stat();
      if (!opened.isFile() || opened.size !== before.size || opened.dev !== before.dev || opened.ino !== before.ino) {
        throw fail(409, 'The staged attachment changed.');
      }
      const bytes = Buffer.alloc(opened.size);
      let offset = 0;
      while (offset < bytes.length) {
        assertActive(signal);
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, offset);
        if (!bytesRead) break;
        offset += bytesRead;
      }
      const after = await handle.stat();
      assertActive(signal);
      if (offset !== asset.size || hash(bytes) !== asset.digest || after.size !== opened.size
        || after.mtimeMs !== opened.mtimeMs || after.ctimeMs !== opened.ctimeMs) {
        throw fail(409, 'The staged attachment changed.');
      }
      accepted = true;
      return { handle, bytes, mime: asset.mime, size: asset.size };
    } finally {
      if (!accepted) await handle.close();
    }
  }

  async function readAttachment(asset, options = {}) {
    const file = await verifiedAttachment(asset, options);
    try { return file.bytes; } finally { await file.handle.close(); }
  }

  async function openAttachment(asset, options = {}) {
    const { handle, mime, size } = await verifiedAttachment(asset, options);
    // The caller streams this exact verified handle and owns closing it. Reads
    // used explicit offsets so the stream still starts at byte zero.
    return { handle, mime, size };
  }

  async function put(url, bytes, mime, options = {}) {
    const operationSignal = signalFor(options);
    assertActive(operationSignal);
    const signals = [operationSignal, AbortSignal.timeout(120000)].filter(Boolean);
    const signal = AbortSignal.any(signals);
    try {
      const response = await fetchImpl(url.href, {
        method: 'PUT', body: bytes,
        headers: { 'Content-Type': mime, 'Content-Length': String(bytes.length) },
        redirect: 'error', signal,
      });
      await response.body?.cancel();
      assertActive(operationSignal);
      if (!response.ok) throw fail(502, 'Civitai storage rejected the upload.');
      return response.headers;
    } catch (error) {
      assertActive(operationSignal);
      throw error.statusCode ? error : networkFailure(error);
    }
  }

  /** The size a picture has when it goes, and the ComfyUI graph written in it (null when there is none). */
  async function aboutSending(draft, image, options = {}) {
    const file = await readGallery(image, options);
    return { size: (await pictureToSend(file, sentForm(draft, image))).bytes.length, graph: await graphOf(image) };
  }
  const graphOf = async image => comfyGraph((await galleryProvider().detail(image.galleryId)).originalMetadata?.raw);

  async function uploadImage(draft, image, expectedDigest, options = {}) {
    const signal = signalFor(options);
    const file = await readGallery(image, { signal });
    if (file.digest !== expectedDigest) throw fail(409, 'The selected image changed after review.');
    // What went up another way before goes up again, but not once its post is there: that post holds the first one.
    const form = sentForm(draft, image);
    if (image.upload?.digest === file.digest && UUID.test(image.upload.uuid) && ((image.upload.form || 'original') === form || draft.kind === 'images' && draft.remote?.id)) return;
    const sent = await pictureToSend(file, form);
    assertActive(signal);
    const presign = await request('/api/v1/image-upload', { method: 'POST', body: {}, expectedCredentialHash: options.expectedCredentialHash }, signal);
    if (!presign || !UUID.test(presign.id || '')) throw fail(502, 'Civitai returned an invalid image upload identity.');
    const upload = validateStudioUploadUrl(presign.uploadURL);
    await put(upload, sent.bytes, sent.mime, { signal });
    assertActive(signal);
    image.upload = { uuid: presign.id.toLowerCase(), digest: file.digest, form, uploadedAt: stamp() };
    await save(draft);
  }

  async function finishAttachment(draft, asset, checkpoint, options = {}) {
    const signal = signalFor(options);
    assertActive(signal);
    const complete = await request('/api/upload/complete', {
      method: 'POST', body: { ...checkpoint.session, parts: checkpoint.parts }, expectedCredentialHash: options.expectedCredentialHash,
    }, signal);
    if (complete !== null && (typeof complete !== 'string' || attachmentLocation(complete).location !== checkpoint.location)) {
      throw fail(502, 'Civitai did not confirm attachment completion.');
    }
    const result = { name: asset.name, url: checkpoint.location, sizeKB: asset.size / 1024 };
    draft.uploads[asset.id] = { digest: asset.digest, result };
    await save(draft);
    return result;
  }

  async function uploadAttachment(draft, asset, options = {}) {
    const signal = signalFor(options);
    assertActive(signal);
    const existing = draft.uploads[asset.id];
    if (existing?.digest === asset.digest && existing.result) return existing.result;
    if (existing?.digest === asset.digest && existing.completing) {
      try { return await finishAttachment(draft, asset, existing, { signal, expectedCredentialHash: options.expectedCredentialHash }); }
      catch (error) { if (!sessionRefused(error)) throw error; delete draft.uploads[asset.id]; await save(draft); }
    }
    const bytes = await readAttachment(asset, { signal });
    const raw = await request('/api/upload', {
      method: 'POST', body: { filename: encodeURIComponent(asset.name), type: 'default', size: bytes.length, mimeType: asset.mime }, expectedCredentialHash: options.expectedCredentialHash,
    }, signal);
    if (!raw || !BUCKETS.has(raw.bucket) || raw.backend !== 'default' || typeof raw.key !== 'string' || typeof raw.uploadId !== 'string') {
      throw fail(502, 'Civitai returned an invalid attachment session.');
    }
    const chunk = raw.chunkSize || 25 * MiB;
    const count = Math.ceil(bytes.length / chunk);
    if (!Number.isInteger(chunk) || chunk < 5 * MiB || chunk > 30 * MiB || !Array.isArray(raw.urls) || raw.urls.length !== count) {
      throw fail(502, 'Invalid attachment upload parts.');
    }
    const parts = [];
    let location = '';
    for (let index = 0; index < count; index++) {
      assertActive(signal);
      const entry = raw.urls[index];
      if (entry?.partNumber !== index + 1) throw fail(502, 'Invalid attachment part order.');
      const info = attachmentLocation(entry.url, true);
      const url = validateStudioUploadUrl(entry.url, { attachment: true });
      if (info.bucket !== raw.bucket || info.key !== raw.key || url.searchParams.get('uploadId') !== raw.uploadId
        || url.searchParams.get('partNumber') !== String(index + 1) || url.searchParams.get('X-Amz-Algorithm') !== 'AWS4-HMAC-SHA256'
        || !/^\w{64}$/.test(url.searchParams.get('X-Amz-Signature') || '')) {
        throw fail(502, 'Attachment storage identity does not match its session.');
      }
      if (location && location !== info.location) throw fail(502, 'Attachment part locations disagree.');
      location = info.location;
      const headers = await put(url, bytes.subarray(index * chunk, (index + 1) * chunk), 'application/octet-stream', { signal });
      const etag = headers.get('etag');
      if (!etag || etag.length > 256 || /[\r\n]/.test(etag)) throw fail(502, 'Storage did not confirm the attachment part.');
      parts.push({ ETag: etag, PartNumber: index + 1 });
    }
    assertActive(signal);
    draft.uploads[asset.id] = {
      digest: asset.digest, completing: true,
      session: { bucket: raw.bucket, key: raw.key, uploadId: raw.uploadId, backend: 'default', type: 'default' },
      parts, location,
    };
    await save(draft);
    return finishAttachment(draft, asset, draft.uploads[asset.id], { signal, expectedCredentialHash: options.expectedCredentialHash });
  }

  return { readGallery, digestGalleryVideo, readAttachment, openAttachment, put, aboutSending, graphOf, uploadImage, uploadVideo, uploadAttachment };
}
