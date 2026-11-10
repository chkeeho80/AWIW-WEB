import { createHash } from 'node:crypto';
import { readMediaResults } from '../mcp/media-results.mjs';
import { readCivitaiMediaResults } from '../mcp/civitai-media-results.mjs';

const fail = (statusCode, message) => Object.assign(new Error(message), { statusCode });
const cancelled = signal => { if (signal?.aborted) throw fail(499, 'The preview read was cancelled.'); };
const mediaRevision = (assetId, mimeType, stat) => createHash('sha256').update(JSON.stringify([
  assetId, mimeType, ...['dev', 'ino', 'size', 'mtimeNs', 'ctimeNs'].map(key => String(stat[key])),
])).digest('hex');

// Presentation remains read-only. The same selected-media owners used by MCP
// verify the identity/revision on every request, including Civitai rating policy.
// No model-authored path, URL, HTML or image payload is served by this adapter.
export function createSynaviqueMediaOwner({ mcpAssets, curateImagePreview, gallery, generatedImages } = {}) {
  const http = { async request(request, { signal } = {}) {
    cancelled(signal);
    const owner = request.path.startsWith('/api/mcp/assets/') ? mcpAssets : curateImagePreview;
    const response = await owner?.handle({ ...request, method: 'GET', query: new URLSearchParams(request.query || {}), signal });
    if (!response || response.status >= 400 || !response.data) throw fail(response?.status || 503, 'The selected media owner is unavailable.');
    return response.data;
  } };
  async function current(item, signal) {
    const result = item.source === 'asset'
      ? await readMediaResults(http, [item.assetId], { signal })
      : await readCivitaiMediaResults(http, [item.civitaiImageId], { signal });
    const actual = result.items[0];
    if (!actual || actual.error || actual.mediaType !== item.mediaType) throw fail(404, 'The selected media is no longer available.');
    if (actual.revision !== item.revision) throw fail(409, 'The selected media changed. Request a new preview.');
    return { result, actual };
  }
  return async function mediaOwner(request) {
    const { operation, item, signal } = request;
    cancelled(signal);
    if (operation === 'generated-image' || item?.source === 'codex-image-generation') {
      if (typeof generatedImages !== 'function') throw fail(503, 'Generated image storage is unavailable.');
      return generatedImages(request);
    }
    if (!item || !['asset', 'civitai'].includes(item.source) || !['verify', 'file', 'preview'].includes(operation)) throw fail(400, 'Choose one recorded media preview.');
    const { result, actual } = await current(item, signal);
    if (operation === 'verify') return { ...item, title: actual.title, mediaType: actual.mediaType, revision: actual.revision };
    if (actual.mediaType === 'image') {
      const block = result.content.filter(block => block.type === 'image')[actual.imageIndex];
      if (!block || !['image/png', 'image/jpeg', 'image/webp'].includes(block.mimeType) || typeof block.data !== 'string' || block.data.length > 2 * 1024 * 1024) throw fail(502, 'The image preview is unavailable.');
      return { buffer: Buffer.from(block.data, 'base64'), mime: block.mimeType, cacheKey: '' };
    }
    // Return the Gallery-owned handle so the existing HTTP range transport can
    // play a video/audio file without buffering its complete contents in RAM.
    const response = await gallery?.handle({ method: 'GET', path: `/api/gallery/images/${encodeURIComponent(item.assetId)}/file`, signal });
    const file = response?.file;
    try {
      if (!file?.handle) throw fail(404, 'The selected media file is unavailable.');
      cancelled(signal);
      const stat = await file.handle.stat({ bigint: true });
      if (!stat.isFile() || stat.size < 1n || stat.size > 128n * 1024n * 1024n || file.mime !== actual.mimeType
        || mediaRevision(item.assetId, file.mime, stat) !== item.revision) throw fail(409, 'The selected media changed. Request a new preview.');
      return { file };
    } catch (error) { await file?.handle?.close(); throw error; }
  };
}
