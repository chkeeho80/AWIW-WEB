import { PREVIEW_MAX_BYTES, BASE_PREVIEW_MAX_BYTES, validComfyPreviewImage } from './comfy-preview.mjs';

// Native previews are small, temporary HTTP images. Slow consumers must not
// retain an unbounded history of old frame buffers while generation continues.
export function createComfyPreviewResponder({ maxResponses = 8, timeoutMs = 10_000 } = {}) {
  let pending = 0;
  return function respond(request, response, result, headers) {
    if (!validComfyPreviewImage(result.buffer, result.mime, result.kind === 'base' ? BASE_PREVIEW_MAX_BYTES : PREVIEW_MAX_BYTES))
      throw Object.assign(new Error('The preview response is invalid.'), { statusCode: 502 });
    if (pending >= maxResponses) throw Object.assign(new Error('Preview delivery is busy. Try again.'), { statusCode: 429 });
    if (request.aborted || response.destroyed || response.writableEnded) return;
    pending++;
    const timeout = setTimeout(() => response.destroy(), timeoutMs); timeout.unref?.();
    let done = false;
    const release = () => {
      if (done) return; done = true; pending--; clearTimeout(timeout);
      response.removeListener('finish', release); response.removeListener('close', release);
    };
    response.once('finish', release); response.once('close', release);
    try {
      response.writeHead(200, { ...headers, 'Cache-Control': 'no-store', 'Content-Type': result.mime, 'Content-Length': result.buffer.length });
      response.end(request.method === 'HEAD' ? undefined : result.buffer);
    } catch (error) { release(); throw error; }
  };
}
