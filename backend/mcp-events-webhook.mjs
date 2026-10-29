import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { request as httpsRequest } from 'node:https';
import { isIP } from 'node:net';

const PAYLOAD_LIMIT = 256 * 1024;
const fail = (reason, code = 'mcp_events_callback_error', statusCode = 502) =>
  Object.assign(new Error('The MCP event callback could not be verified or reached.'), { code, reason, statusCode });
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,200}$/.test(value);

export function validateMcpEventsCallbackUrl(value) {
  try {
    if (typeof value !== 'string' || value.length > 4096 || /[\s\x00-\x1f\x7f]/.test(value)) throw new Error();
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.hash || !url.hostname) throw new Error();
    return url;
  } catch { throw fail('invalid_url', 'mcp_events_callback_invalid', 400); }
}

// Conservative global-unicast policy. Special-use, documentation, transition,
// IPv4-mapped, local and multicast addresses are never webhook destinations.
export function isPublicMcpEventsAddress(address) {
  const family = typeof address === 'string' && isIP(address);
  if (family === 4) {
    const [a, b, c] = address.split('.').map(Number);
    return !(a === 0 || a === 10 || a === 127 || a >= 224
      || a === 100 && b >= 64 && b <= 127 || a === 169 && b === 254
      || a === 172 && b >= 16 && b <= 31 || a === 192 && (b === 168 || b === 0 && (c === 0 || c === 2) || b === 88 && c === 99)
      || a === 198 && (b === 18 || b === 19 || b === 51 && c === 100)
      || a === 203 && b === 0 && c === 113);
  }
  if (family !== 6 || address.includes('.') || address.includes('%')) return false;
  const first = parseInt(address.split(':')[0] || '0', 16);
  if (first < 0x2000 || first > 0x3fff) return false;
  const second = parseInt(address.split(':')[1] || '0', 16);
  return !(first === 0x2001 && (second < 0x200 || second === 0xdb8)
    || first === 0x2002 || first === 0x3ffe || first === 0x3fff && second < 0x1000);
}

function signingKey(value) {
  if (typeof value !== 'string' || !/^whsec_[A-Za-z0-9+/]{32,86}={0,2}$/.test(value)) throw fail('invalid_secret', 'mcp_events_callback_invalid', 400);
  const text = value.slice(6), bytes = Buffer.from(text, 'base64');
  if (bytes.length < 24 || bytes.length > 64 || bytes.toString('base64').replace(/=+$/, '') !== text.replace(/=+$/, '')) {
    throw fail('invalid_secret', 'mcp_events_callback_invalid', 400);
  }
  return bytes;
}

function signedHeaders(subscription, id, body, now) {
  if (!identifier(subscription?.id) || !identifier(id)) throw fail('invalid_identity', 'mcp_events_callback_invalid', 400);
  const timestamp = String(Math.floor(now / 1000));
  const keys = [signingKey(subscription.secret), ...(subscription.previousSecret ? [signingKey(subscription.previousSecret)] : [])];
  const signatures = keys.map(key => 'v1,' + createHmac('sha256', key).update(`${id}.${timestamp}.${body}`).digest('base64'));
  return { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(body)),
    'webhook-id': id, 'webhook-timestamp': timestamp, 'webhook-signature': [...new Set(signatures)].join(' '),
    'X-MCP-Subscription-Id': subscription.id };
}

export function createMcpEventsWebhook({ lookupImpl = lookup, requestImpl = httpsRequest, nowImpl = Date.now,
  timeoutMs = 10_000, maxResponseBytes = 4096 } = {}) {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000
    || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 4096) throw new TypeError('Use bounded webhook limits.');

  async function post(subscription, id, value) {
    const url = validateMcpEventsCallbackUrl(subscription?.url);
    let body;
    try { body = JSON.stringify(value); } catch { throw fail('invalid_payload', 'mcp_events_payload_invalid', 400); }
    if (typeof body !== 'string' || Buffer.byteLength(body) > PAYLOAD_LIMIT) throw fail('payload_too_large', 'mcp_events_payload_invalid', 413);
    const headers = signedHeaders(subscription, id, body, nowImpl());
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    return new Promise((resolve, reject) => {
      let settled = false, req;
      const finish = (error, result) => {
        if (settled) return;
        settled = true; clearTimeout(timer);
        if (error) { try { req?.destroy(); } catch {} reject(error); }
        else resolve(result);
      };
      const timer = setTimeout(() => finish(fail('timeout')), timeoutMs);
      void (async () => {
        let addresses;
        try { addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }] : await lookupImpl(hostname, { all: true, verbatim: true }); }
        catch { finish(fail('dns_failed')); return; }
        if (settled) return;
        if (!Array.isArray(addresses) || !addresses.length || addresses.some(row => !isPublicMcpEventsAddress(row?.address)
          || row.family !== isIP(row.address))) { finish(fail('non_public_address', 'mcp_events_callback_invalid', 400)); return; }
        const pinned = addresses[0];
        // Resolve once for this connection, reject mixed public/private answers,
        // then pin the socket lookup. TLS still verifies the original hostname.
        const connectionLookup = (_host, options, callback) => {
          if (typeof options === 'function') { callback = options; options = {}; }
          if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
          else callback(null, pinned.address, pinned.family);
        };
        try {
          req = requestImpl({ protocol: 'https:', hostname, port: url.port || 443,
            path: url.pathname + url.search, method: 'POST', headers, agent: false,
            ...(isIP(hostname) ? {} : { servername: hostname }), rejectUnauthorized: true,
            lookup: connectionLookup }, response => {
            let bytes = 0, chunks = [];
            response.on('data', chunk => {
              if (settled) return;
              bytes += Buffer.byteLength(chunk);
              if (bytes > maxResponseBytes) { chunks = []; finish(fail('response_too_large')); response.destroy(); }
              else chunks.push(Buffer.from(chunk));
            });
            response.once('error', () => finish(fail('transport_failed')));
            response.once('aborted', () => finish(fail('transport_failed')));
            response.once('end', () => finish(null, { status: response.statusCode || 0, body: Buffer.concat(chunks).toString('utf8') }));
          });
          req.once('error', () => finish(fail('transport_failed')));
          req.end(body);
        } catch { finish(fail('transport_failed')); }
      })();
    });
  }

  async function verify(subscription) {
    const challenge = randomBytes(32).toString('base64url');
    const response = await post(subscription, 'msg_verification_' + randomUUID(), { type: 'verification', challenge });
    let echoed;
    try { echoed = JSON.parse(response.body)?.challenge; } catch { /* Return only a categorized verification error. */ }
    const expected = Buffer.from(challenge), actual = typeof echoed === 'string' ? Buffer.from(echoed) : Buffer.alloc(0);
    if (response.status < 200 || response.status >= 300 || actual.length !== expected.length || !timingSafeEqual(expected, actual)) {
      throw fail(response.status >= 300 && response.status < 400 ? 'redirect' : 'challenge_failed');
    }
    return { verified: true };
  }

  async function send(subscription, event) {
    if (!event || !identifier(event.eventId) || typeof event.name !== 'string' || event.name.length > 200
      || typeof event.timestamp !== 'string' || !Number.isFinite(Date.parse(event.timestamp))) {
      throw fail('invalid_payload', 'mcp_events_payload_invalid', 400);
    }
    const { status } = await post(subscription, event.eventId, event);
    return { accepted: status >= 200 && status < 300, status,
      ...(status >= 300 && status < 400 ? { reason: 'redirect' } : {}) };
  }
  return Object.freeze({ verify, send });
}
