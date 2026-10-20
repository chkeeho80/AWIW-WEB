import { request } from 'node:http';

const failure = code => Object.assign(new Error('The owned tunnel health response could not be confirmed.'), { code });

// This is deliberately not a general HTTP client. The official tunnel binds a
// random local health port, which may be forbidden by Fetch's browser-oriented
// bad-port list (for example 6697) despite being a valid owned local endpoint.
export function createTunnelHealthReader({ requestImpl = request, timeoutMs = 1500, maxBodyBytes = 4096 } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10000
    || !Number.isSafeInteger(maxBodyBytes) || maxBodyBytes < 1 || maxBodyBytes > 65536) throw new TypeError('Use bounded tunnel health limits.');
  return async function readTunnelHealth(value, { signal, redirect = 'error' } = {}) {
    let url;
    try { url = new URL(value); } catch { throw failure('MCP_HEALTH_URL_INVALID'); }
    if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
      || !url.port || Number(url.port) < 1 || url.username || url.password || url.search || url.hash
      || !['/healthz', '/readyz'].includes(url.pathname) || redirect !== 'error') throw failure('MCP_HEALTH_URL_INVALID');
    signal?.throwIfAborted();
    return new Promise((resolve, reject) => {
      let req, response, settled = false, size = 0;
      const finish = (error, result) => {
        if (settled) return;
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
        if (error) { response?.destroy(); req?.destroy(); reject(error); } else resolve(result);
      };
      const abort = () => finish(failure('MCP_HEALTH_ABORTED'));
      const timer = setTimeout(() => finish(failure('MCP_HEALTH_TIMEOUT')), timeoutMs);
      timer.unref?.();
      try {
        // Pin localhost to the loopback interface rather than relying on DNS.
        req = requestImpl(url, { method: 'GET', agent: false, hostname: '127.0.0.1' }, result => {
          response = result;
          if (result.statusCode >= 300 && result.statusCode < 400) return finish(failure('MCP_HEALTH_REDIRECT'));
          const length = result.headers['content-length'];
          if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxBodyBytes)) return finish(failure('MCP_HEALTH_BODY_TOO_LARGE'));
          result.on('data', chunk => { size += chunk.length; if (size > maxBodyBytes) finish(failure('MCP_HEALTH_BODY_TOO_LARGE')); });
          result.once('error', () => finish(failure('MCP_HEALTH_RESPONSE_FAILED')));
          result.once('aborted', () => finish(failure('MCP_HEALTH_RESPONSE_FAILED')));
          result.once('end', () => finish(null, { ok: result.statusCode >= 200 && result.statusCode < 300, status: result.statusCode }));
        });
        req.once('error', () => finish(failure('MCP_HEALTH_REQUEST_FAILED')));
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort(); else req.end();
      } catch { finish(failure('MCP_HEALTH_REQUEST_FAILED')); }
    });
  };
}

export const readTunnelHealth = createTunnelHealthReader();
