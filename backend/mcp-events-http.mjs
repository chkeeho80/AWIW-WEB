const methods = new Set(['events/list', 'events/subscribe', 'events/unsubscribe']);
const reasons = new Set(['invalid_request', 'invalid_arguments', 'unsupported_event', 'unsupported_cursor', 'unauthorized',
  'not_authorized', 'resource_unavailable', 'request_conflict', 'method_not_found',
  'project_unavailable', 'not_ready', 'capacity', 'storage_unavailable', 'invalid_snapshot', 'invalid_url', 'invalid_secret', 'non_public_address',
  'dns_failed', 'timeout', 'redirect', 'response_too_large', 'challenge_failed', 'transport_failed', 'closed']);
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const fields = (value, allowed) => plain(value) && Object.keys(value).every(key => allowed.includes(key));
const failure = statusCode => Object.assign(new Error('Use the authorized AWIW event connection.'), { statusCode, code: 'mcp_events_access_denied' });

// Only the parent-owned STDIO bridge can create callbacks. The general local
// status/resume endpoints never accept a callback, secret or event payload.
export function createMcpEventsHttp({ events, authorizeKey }) {
  return { async handle({ method, path, body = {}, eventsBridgeKey }) {
    if (!path.startsWith('/api/mcp/events')) return null;
    if (path === '/api/mcp/events' && method === 'GET') return { data: await events.snapshot() };
    if (path === '/api/mcp/events/notify' && method === 'POST') {
      if (!fields(body, ['projectId', 'requestId', 'reason'])) throw failure(400);
      return { data: await events.notify(body) };
    }
    if (path !== '/api/mcp/events/protocol' || method !== 'POST') throw failure(405);
    const authorization = authorizeKey(eventsBridgeKey);
    if (!authorization) throw failure(403);
    if (!fields(body, ['method', 'params']) || !methods.has(body.method) || !plain(body.params)) {
      return { data: { protocolError: { code: -32602, reason: 'invalid_request' } } };
    }
    try { return { data: await events.protocol(authorization.principal, body.method, body.params) }; }
    catch (error) {
      // This private envelope preserves bounded protocol guidance through the
      // HTTP client without reflecting a destination, key or provider body.
      const candidateCode = error?.protocolCode ?? error?.code;
      const reason = error?.reason ?? error?.data?.reason;
      const code = [-32602, -32601, -32015, -32001, -32000].includes(candidateCode) ? candidateCode :
        error?.code === 'mcp_events_callback_error' || error?.code === 'mcp_events_callback_invalid' ? -32015 : -32000;
      return { data: { protocolError: { code, reason: reasons.has(reason) ? reason : 'invalid_request' } } };
    }
  } };
}
