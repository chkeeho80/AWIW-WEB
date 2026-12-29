import { lookup } from 'node:dns/promises';
import { EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';
import { engineOffline } from './comfy-engine-state.mjs';

const fail = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, details });
const loopback = host => host === 'localhost' || host === '::1' || /^127\./.test(host);
const forbidden = host => /^(169\.254\.|0\.|224\.|ff|fe[89ab]|::ffff:)/i.test(host) || ['169.254.169.254', 'metadata.google.internal', '0.0.0.0', '::'].includes(host);
const RELAY_VIDEO_MAX_BYTES = 512 * 1024 ** 2;
const UPSCALE_VIDEO_MAX_BYTES = 2 * 1024 ** 3;
// Only the transport can establish that the native prompt endpoint refused a
// workflow before queue admission. Caller-shaped errors and lost replies are
// deliberately not evidence that a GPU reservation can be released.
const promptRejections = new WeakSet();
const promptRejectionTypes = new Set(['invalid_prompt_id', 'no_prompt', 'missing_node_type', 'prompt_no_outputs', 'prompt_outputs_failed_validation']);
export const isComfyPromptRejection = error => error instanceof Error && promptRejections.has(error);

/** Where ComfyUI answers a call. Its addresses without /api are deprecated since 0.50.0; only the socket (/ws) stays without it. */
export const comfyApiUrl = (path, base) => new URL('api/' + path.replace(/^\//, ''), base);

export async function validateComfyUrl(value, { resolveDns = true, lookupImpl = lookup } = {}) {
  let url; try { url = new URL(value); } catch { throw fail(400, 'Enter a valid ComfyUI HTTP or HTTPS address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw fail(400, 'Use an HTTP(S) address without embedded credentials, a query, or a fragment.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (forbidden(host)) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  if (resolveDns && !loopback(host)) {
    const addresses = await lookupImpl(host, { all: true }).catch(() => { throw fail(400, 'The ComfyUI host could not be resolved.'); });
    if (addresses.some(({ address }) => forbidden(address))) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'; return url;
}

// The owning service supplies its lifecycle guard and environment-scoped log.
// Timeout overrides are only dependency seams; production keeps the old limits.
export function createComfyTransport({ isClosing = () => false, log = () => {}, fetchImpl = (...args) => fetch(...args),
  lookupImpl = lookup, requestTimeoutMs = 15_000, transferTimeoutMs = 60_000 } = {}) {
  const controllers = new Set(), sharedReads = new Map();
  let closed = false;
  const closing = () => closed || isClosing();

  async function request(item, path, { method = 'GET', body, binary = false, formData, maxBytes, reportErrors = true, uploadKind, signal } = {}) {
    if (closing()) throw fail(503, 'ComfyUI services are shutting down.');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw fail(400, 'Provide a valid ComfyUI request cancellation signal.');
    signal?.throwIfAborted();
    if (uploadKind !== undefined && (!['relay-video', 'video-upscale'].includes(uploadKind) || !formData)) throw fail(400, 'Choose the supported internal ComfyUI upload kind.');
    if (formData) {
      if (!(formData instanceof FormData) || path !== 'upload/image' || method !== 'POST' || body) throw fail(400, 'Only editing image uploads can use multipart requests.');
      let bytes = 0;
      for (const [key, value] of formData) { if (!['image', 'type', 'subfolder', 'overwrite'].includes(key)) throw fail(400, 'Unexpected editing upload field.'); bytes += typeof value === 'string' ? Buffer.byteLength(value) : value.size; }
      if (uploadKind === 'relay-video') {
        const video = formData.get('image');
        const overwrite = formData.get('overwrite');
        if (['image', 'type', 'subfolder', 'overwrite'].some(key => formData.getAll(key).length !== 1)
          || formData.get('subfolder') !== 'awiw_relay_history' || formData.get('type') !== 'input'
          || !['false', 'true'].includes(overwrite)
          || !(video instanceof Blob) || !['video/mp4', 'video/webm', 'video/quicktime'].includes(video.type)
          || !/^[a-zA-Z0-9_-]{1,128}\.(mp4|webm|mov)$/i.test(video.name || '')
          || overwrite === 'true' && !/^accepted_[a-f0-9]{64}\.(mp4|webm|mov)$/.test(video.name || '')) throw fail(400, 'Upload one accepted video into the internal Relay history folder.');
        if (video.size < 1 || video.size > RELAY_VIDEO_MAX_BYTES || bytes > RELAY_VIDEO_MAX_BYTES + 1024) throw fail(413, 'The Relay history video is too large to upload.');
      } else if (uploadKind === 'video-upscale') {
        const video = formData.get('image');
        if (['image', 'type', 'subfolder', 'overwrite'].some(key => formData.getAll(key).length !== 1)
          || formData.get('subfolder') !== 'awiw_video_upscale_inputs' || formData.get('type') !== 'input' || formData.get('overwrite') !== 'true'
          || !(video instanceof Blob) || !['video/mp4', 'video/x-matroska'].includes(video.type)
          || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}\.(mp4|mkv)$/.test(video.name || '')
          || video.type !== (video.name.endsWith('.mp4') ? 'video/mp4' : 'video/x-matroska')) throw fail(400, 'Upload one owned video into the internal upscale folder.');
        if (video.size < 1 || video.size > UPSCALE_VIDEO_MAX_BYTES || bytes > UPSCALE_VIDEO_MAX_BYTES + 1024) throw fail(413, 'The upscale input exceeds its 2 GiB compressed-file limit.');
      } else if (bytes > EDIT_MAX_BYTES + 1024 || !(formData.get('image') instanceof Blob)) throw fail(413, 'The editing image is too large to upload.');
    }
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), uploadKind === 'video-upscale' ? Math.max(transferTimeoutMs, 600000) : binary || formData ? transferTimeoutMs : requestTimeoutMs);
    let onValidationAbort;
    const validationAborted = new Promise((_, reject) => {
      onValidationAbort = () => reject(signal?.aborted ? signal.reason : closing() ? fail(503, 'ComfyUI services are shutting down.') : new DOMException('ComfyUI URL validation timed out.', 'AbortError'));
      controller.signal.addEventListener('abort', onValidationAbort, { once: true });
    });
    const onCallerAbort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', onCallerAbort, { once: true });
    // A caller can stop between the early check and registering this listener.
    if (signal?.aborted) onCallerAbort();
    try {
      // DNS is part of a health request's short deadline. A stalled remote
      // registration must not prevent discovery of another live local server.
      const base = await Promise.race([validateComfyUrl(item.url, { lookupImpl }), validationAborted]);
      if (closing()) throw fail(503, 'ComfyUI services are shutting down.');
      controller.signal.throwIfAborted();
      const url = comfyApiUrl(path, base);
      const response = await fetchImpl(url, { method, redirect: 'manual', signal: controller.signal,
        headers: { ...(item.token ? { Authorization: `Bearer ${item.token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}), 'Comfy-Usage-Source': 'AWIW-WEB' },
        ...(formData ? { body: formData } : body ? { body: JSON.stringify(body) } : {}) });
      if (response.status >= 300 && response.status < 400) throw fail(502, 'ComfyUI redirected this request. Configure its final address directly.');
      const limit = binary ? Math.min(maxBytes || 256 * 1024 * 1024, 256 * 1024 * 1024) : 20 * 1024 * 1024;
      if (Number(response.headers.get('content-length')) > limit) throw fail(502, 'The ComfyUI response is too large.');
      const chunks = []; let total = 0;
      for await (const chunk of response.body || []) { total += chunk.length; if (total > limit) { controller.abort(); throw fail(502, 'The ComfyUI response is too large.'); } chunks.push(chunk); }
      const buffer = Buffer.concat(chunks);
      let payload; if (!binary || !response.ok) { try { payload = buffer.length ? JSON.parse(buffer.toString()) : {}; } catch { if (!binary && response.ok) throw fail(502, 'ComfyUI returned an invalid response.'); } }
      if (!response.ok) {
        const message = payload?.error?.message || payload?.error || `ComfyUI returned HTTP ${response.status}.`;
        const error = fail(response.status === 400 ? 400 : 502, typeof message === 'string' ? message : JSON.stringify(message), payload?.node_errors);
        error.upstreamStatus = response.status;
        if (method === 'POST' && path === 'prompt' && response.status === 400
          && promptRejectionTypes.has(payload?.error?.type)
          && payload?.node_errors && typeof payload.node_errors === 'object' && !Array.isArray(payload.node_errors)
          && !Object.hasOwn(payload, 'prompt_id')) promptRejections.add(error);
        if (reportErrors) log(item.id, 'error', error.message);
        throw error;
      }
      return binary ? { buffer, type: response.headers.get('content-type') } : payload;
    } catch (error) { if (signal?.aborted) throw signal.reason; if (error.statusCode) throw error; if (error.name === 'AbortError') throw fail(502, 'The ComfyUI request timed out.');
      // It went away after the check: the same answer as a stopped ComfyUI.
      throw Object.assign(engineOffline('offline'), { statusCode: 502, message: 'ComfyUI could not be reached at its configured address.' }); }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', onCallerAbort); controller.signal.removeEventListener('abort', onValidationAbort); controllers.delete(controller); }
  }

  // ComfyUI answers one call at a time and its node list is megabytes, so lists read for looking at (never for making)
  // that ask for it at the same moment get one reading. It is one object for all of them: read it, do not change it.
  function shared(item, path) {
    const key = JSON.stringify([item.id, item.url, item.token || '', path]);
    let reading = sharedReads.get(key);
    if (!reading) {
      reading = request(item, path).finally(() => { if (sharedReads.get(key) === reading) sharedReads.delete(key); });
      sharedReads.set(key, reading);
    }
    return reading;
  }

  function close() {
    closed = true;
    for (const controller of controllers) controller.abort();
  }

  return { request, shared, close };
}
