import { lookup } from 'node:dns/promises';
import { EDIT_MAX_BYTES } from './comfy-image-edit-assets.mjs';

const fail = (statusCode, message, details) => Object.assign(new Error(message), { statusCode, details });
const loopback = host => host === 'localhost' || host === '::1' || /^127\./.test(host);
const forbidden = host => /^(169\.254\.|0\.|224\.|ff|fe[89ab]|::ffff:)/i.test(host) || ['169.254.169.254', 'metadata.google.internal', '0.0.0.0', '::'].includes(host);

export async function validateComfyUrl(value, { resolveDns = true } = {}) {
  let url; try { url = new URL(value); } catch { throw fail(400, 'Enter a valid ComfyUI HTTP or HTTPS address.'); }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw fail(400, 'Use an HTTP(S) address without embedded credentials, a query, or a fragment.');
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (forbidden(host)) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  if (resolveDns && !loopback(host)) {
    const addresses = await lookup(host, { all: true }).catch(() => { throw fail(400, 'The ComfyUI host could not be resolved.'); });
    if (addresses.some(({ address }) => forbidden(address))) throw fail(400, 'This network address cannot be used for a ComfyUI connection.');
  }
  url.pathname = url.pathname.replace(/\/+$/, '') + '/'; return url;
}

// The owning service supplies its lifecycle guard and environment-scoped log.
// Timeout overrides are only dependency seams; production keeps the old limits.
export function createComfyTransport({ isClosing = () => false, log = () => {}, fetchImpl = (...args) => fetch(...args),
  requestTimeoutMs = 15_000, transferTimeoutMs = 60_000 } = {}) {
  const controllers = new Set();
  let closed = false;
  const closing = () => closed || isClosing();

  async function request(item, path, { method = 'GET', body, binary = false, formData, maxBytes, reportErrors = true } = {}) {
    if (closing()) throw fail(503, 'ComfyUI services are shutting down.');
    if (formData) {
      if (!(formData instanceof FormData) || path !== 'upload/image' || method !== 'POST' || body) throw fail(400, 'Only editing image uploads can use multipart requests.');
      let bytes = 0;
      for (const [key, value] of formData) { if (!['image', 'type', 'subfolder', 'overwrite'].includes(key)) throw fail(400, 'Unexpected editing upload field.'); bytes += typeof value === 'string' ? Buffer.byteLength(value) : value.size; }
      if (bytes > EDIT_MAX_BYTES + 1024 || !(formData.get('image') instanceof Blob)) throw fail(413, 'The editing image is too large to upload.');
    }
    const base = await validateComfyUrl(item.url);
    if (closing()) throw fail(503, 'ComfyUI services are shutting down.');
    const url = new URL(path.replace(/^\//, ''), base);
    const controller = new AbortController(); controllers.add(controller);
    const timer = setTimeout(() => controller.abort(), binary || formData ? transferTimeoutMs : requestTimeoutMs);
    try {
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
        if (reportErrors) log(item.id, 'error', error.message, payload?.node_errors);
        throw error;
      }
      return binary ? { buffer, type: response.headers.get('content-type') } : payload;
    } catch (error) { if (error.statusCode) throw error; throw fail(502, error.name === 'AbortError' ? 'The ComfyUI request timed out.' : 'ComfyUI could not be reached at its configured address.'); }
    finally { clearTimeout(timer); controllers.delete(controller); }
  }

  function close() {
    closed = true;
    for (const controller of controllers) controller.abort();
  }

  return { request, close };
}
