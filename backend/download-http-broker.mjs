import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';

const brokerError = Symbol('aria2 broker error');
const failure = (code, message, statusCode = 409) => Object.assign(new Error(message), { code, statusCode, [brokerError]: true });
const invalidResponse = () => failure('ARIA2_INVALID_RESPONSE', 'The download server returned an invalid file response.');
const integer = value => /^\d{1,16}$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : null;

function requestedRange(value) {
  if (value === undefined) return null;
  const match = /^bytes=(\d{1,16})-(\d{0,16})$/.exec(value);
  if (!match) throw failure('ARIA2_INVALID_RANGE', 'The download range is invalid.');
  const start = integer(match[1]), end = match[2] ? integer(match[2]) : null;
  if (start === null || (match[2] && end === null) || (end !== null && end < start)) throw failure('ARIA2_INVALID_RANGE', 'The download range is invalid.');
  return { start, end };
}

function contentRange(value) {
  const match = /^bytes (\d{1,16})-(\d{1,16})\/(\d{1,16})$/.exec(value || '');
  if (!match) return null;
  const [start, end, total] = match.slice(1).map(integer);
  return [start, end, total].some(value => value === null) || start > end || end >= total ? null : { start, end, total };
}

function writeChunk(response, chunk) {
  if (response.destroyed) return Promise.reject(failure('ARIA2_BROKER_CLOSED', 'The download connection closed.'));
  if (response.write(chunk)) return Promise.resolve();
  return new Promise((resolve, reject) => {
    const cleanup = () => { response.off('drain', drain); response.off('close', closed); response.off('error', closed); };
    const drain = () => { cleanup(); resolve(); };
    const closed = () => { cleanup(); reject(failure('ARIA2_BROKER_CLOSED', 'The download connection closed.')); };
    response.once('drain', drain); response.once('close', closed); response.once('error', closed);
  });
}

// aria2 sees only a nonce URL on loopback. The caller owns provider credentials
// and validates every redirect inside openResponse, including range requests.
export async function createAria2Broker({ openResponse, sizeBytes = 0, signal, onFailure, maxConnections = 18 } = {}) {
  if (typeof openResponse !== 'function') throw failure('ARIA2_INVALID_INPUT', 'A download response adapter is required.', 400);
  if (!Number.isSafeInteger(sizeBytes) || sizeBytes < 0) throw failure('ARIA2_INVALID_INPUT', 'The download size is invalid.', 400);
  if (signal?.aborted) throw failure('DOWNLOAD_CANCELED', 'The download was canceled.');
  let totalBytes = sizeBytes, firstFailure, closing = false, closePromise;
  const active = new Map(), sockets = new Set(), requestPath = '/' + randomBytes(24).toString('hex') + '/file';
  const noteFailure = error => {
    if (firstFailure || closing || signal?.aborted) return;
    firstFailure = error?.[brokerError] ? error : failure('ARIA2_UPSTREAM_FAILED', 'The download server could not provide the file.');
    try { onFailure?.(firstFailure); } catch { /* Diagnostics must not affect cleanup. */ }
  };
  const server = createServer(async (request, response) => {
    const address = server.address();
    if (closing || request.url !== requestPath || request.headers.host !== `127.0.0.1:${address?.port}`) { response.writeHead(404); response.end(); return; }
    if (!['GET', 'HEAD'].includes(request.method)) { response.writeHead(405, { Allow: 'GET, HEAD' }); response.end(); return; }
    if (active.size >= maxConnections) { response.writeHead(503); response.end(); return; }
    let range;
    try { range = requestedRange(request.headers.range); }
    catch { response.writeHead(416); response.end(); return; }
    if (range && totalBytes && range.start >= totalBytes) { response.writeHead(416, { 'Content-Range': `bytes */${totalBytes}` }); response.end(); return; }
    if (request.method === 'HEAD') {
      if (!totalBytes) { response.writeHead(503); response.end(); return; }
      response.writeHead(200, { 'Content-Length': totalBytes, 'Accept-Ranges': 'bytes', 'Content-Type': 'application/octet-stream' }); response.end(); return;
    }
    const controller = new AbortController();
    let finishRequest;
    active.set(controller, new Promise(resolve => { finishRequest = resolve; }));
    const abort = () => controller.abort();
    const disconnected = () => { if (!response.writableFinished) abort(); };
    signal?.addEventListener('abort', abort, { once: true });
    request.once('aborted', abort); response.once('close', disconnected);
    let upstream, reader;
    const cancelReader = () => { void reader?.cancel().catch(() => {}); };
    controller.signal.addEventListener('abort', cancelReader, { once: true });
    try {
      upstream = await openResponse({ method: 'GET', range: request.headers.range, signal: controller.signal });
      if (controller.signal.aborted) throw failure('ARIA2_BROKER_CLOSED', 'The download connection closed.');
      const encoding = upstream?.headers?.get('content-encoding');
      if (encoding && encoding.toLowerCase() !== 'identity') throw invalidResponse();
      const lengthHeader = upstream?.headers?.get('content-length');
      const responseLength = lengthHeader === null || lengthHeader === undefined ? null : integer(lengthHeader);
      if (lengthHeader !== null && lengthHeader !== undefined && responseLength === null) throw invalidResponse();
      let expectedBytes, status = 200, rangeHeader;
      if (range) {
        const receivedRange = contentRange(upstream?.headers?.get('content-range'));
        if (upstream?.status !== 206 || !receivedRange || (totalBytes && receivedRange.total !== totalBytes) || receivedRange.start !== range.start || receivedRange.end !== Math.min(range.end ?? receivedRange.total - 1, receivedRange.total - 1)) throw invalidResponse();
        totalBytes = receivedRange.total; expectedBytes = receivedRange.end - receivedRange.start + 1;
        status = 206; rangeHeader = `bytes ${receivedRange.start}-${receivedRange.end}/${receivedRange.total}`;
      } else {
        if (upstream?.status !== 200 || upstream?.headers?.get('content-range')) throw invalidResponse();
        if (totalBytes && responseLength !== null && responseLength !== totalBytes) throw invalidResponse();
        if (!totalBytes) totalBytes = responseLength || 0;
        if (!totalBytes) throw failure('ARIA2_LENGTH_REQUIRED', 'The download server did not provide a file length.');
        expectedBytes = totalBytes;
      }
      if (responseLength !== null && responseLength !== expectedBytes) throw invalidResponse();
      if (!upstream.body?.getReader) throw invalidResponse();
      const headers = { 'Content-Length': expectedBytes, 'Accept-Ranges': 'bytes', 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' };
      if (rangeHeader) headers['Content-Range'] = rangeHeader;
      response.writeHead(status, headers); reader = upstream.body.getReader();
      let received = 0;
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > expectedBytes) throw invalidResponse();
        await writeChunk(response, value);
      }
      if (received !== expectedBytes) throw invalidResponse();
      response.end();
    } catch (error) {
      if (!controller.signal.aborted && !closing) noteFailure(error);
      if (!response.headersSent && !response.destroyed) { response.writeHead(502); response.end(); }
      else response.destroy();
    } finally {
      controller.abort();
      signal?.removeEventListener('abort', abort); request.off('aborted', abort); response.off('close', disconnected);
      try { if (reader) await reader.cancel(); else await upstream?.body?.cancel(); } catch { /* Provider streams can already be closed. */ }
      controller.signal.removeEventListener('abort', cancelReader);
      active.delete(controller); finishRequest();
    }
  });
  server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)); });
  server.on('clientError', (_error, socket) => socket.destroy());
  await new Promise((resolve, reject) => {
    const error = () => reject(failure('ARIA2_BROKER_FAILED', 'The local download connection could not be opened.', 500));
    server.once('error', error);
    server.listen(0, '127.0.0.1', () => { server.off('error', error); resolve(); });
  });
  server.on('error', () => noteFailure(failure('ARIA2_BROKER_FAILED', 'The local download connection failed.', 500)));
  const close = () => closePromise ||= (async () => {
    closing = true; signal?.removeEventListener('abort', close);
    const pending = [...active.values()];
    for (const controller of active.keys()) controller.abort();
    for (const socket of sockets) socket.destroy();
    await new Promise(resolve => server.close(resolve));
    server.closeAllConnections();
    await Promise.allSettled(pending);
  })();
  signal?.addEventListener('abort', close, { once: true });
  if (signal?.aborted) { await close(); throw failure('DOWNLOAD_CANCELED', 'The download was canceled.'); }
  return { url: `http://127.0.0.1:${server.address().port}${requestPath}`, close, get failure() { return firstFailure; }, get totalBytes() { return totalBytes; } };
}
