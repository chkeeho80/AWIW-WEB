import { promises as fs, constants } from 'node:fs';
import path from 'node:path';
import {
  MiB, UUID, BUCKETS, fail, hash, stamp, validateStudioUploadUrl, attachmentLocation,
} from './civitai-studio-validation.mjs';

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
      throw error;
    }
  }

  async function uploadImage(draft, image, expectedDigest, options = {}) {
    const signal = signalFor(options);
    const file = await readGallery(image, { signal });
    if (file.digest !== expectedDigest) throw fail(409, 'The selected image changed after review.');
    if (image.upload?.digest === file.digest && UUID.test(image.upload.uuid)) return;
    assertActive(signal);
    const presign = await request('/api/v1/image-upload', { method: 'POST', body: {}, expectedCredentialHash: options.expectedCredentialHash }, signal);
    if (!presign || !UUID.test(presign.id || '')) throw fail(502, 'Civitai returned an invalid image upload identity.');
    const upload = validateStudioUploadUrl(presign.uploadURL);
    await put(upload, file.bytes, file.mime, { signal });
    assertActive(signal);
    image.upload = { uuid: presign.id.toLowerCase(), digest: file.digest, uploadedAt: stamp() };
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
    if (existing?.digest === asset.digest && existing.completing) return finishAttachment(draft, asset, existing, { signal, expectedCredentialHash: options.expectedCredentialHash });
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

  return { readGallery, readAttachment, openAttachment, put, uploadImage, finishAttachment, uploadAttachment };
}
