import { createHash, timingSafeEqual } from 'node:crypto';
import { createMcpHandler, isJsonContentType, isLegacyRequest,
  validateHostHeader, validateOriginHeader, WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/server';
import { createAwiwHttpClient } from './awiw-http-client.mjs';
import { createAwiwMcpServer } from './server.mjs';
import { createAwiwTools } from './tools.mjs';
import { APP_GATEWAY_NAMES } from './app-tool-gateway.mjs';
import { PARTNER_PROFILE, normalizeMcpCapabilities, expandMcpCapabilities, CREATIVE_CAPABILITY, APP_CAPABILITY } from './capabilities.mjs';
import { IMAGE_CREATE_PROFILE, PLANNING_READONLY_PROFILE, selectMcpProfileTools } from './profiles.mjs';
import { sanitizeMcpActor } from './actor.mjs';

const MAX_BYTES = 4 * 1024 * 1024;
const DIAGNOSTIC_METHODS = new Set(['initialize', 'notifications/initialized', 'ping', 'tools/list', 'tools/call',
  'resources/list', 'resources/templates/list', 'resources/read', 'prompts/list', 'prompts/get',
  'subscriptions/listen', 'notifications/cancelled']);
const DIAGNOSTIC_VERSIONS = new Set(['2024-11-05', '2025-03-26', '2025-06-18', '2025-11-25', '2026-07-28']);
const bearerToken = /^[A-Za-z0-9._~+/-]+=*$/;
const digest = value => createHash('sha256').update(value).digest();
const evidenceProviders = ['claude', 'grok', 'gemini'];
const emptyEvidence = () => ({ discovery: { confirmed: false, lastSuccessAt: null, toolCount: null }, call: { confirmed: false, lastSuccessAt: null } });
function verifiedReplies(input, output) {
  const requests = Array.isArray(input) ? input : [input], replies = Array.isArray(output) ? output : [output];
  const verified = {};
  for (const request of requests.slice(0, 8)) {
    if (!(typeof request?.id === 'string' || Number.isSafeInteger(request?.id))) continue;
    const matched = replies.filter(reply => reply?.id === request.id);
    if (matched.length !== 1 || matched[0].error || !matched[0].result || typeof matched[0].result !== 'object') continue;
    const result = matched[0].result;
    if (request.method === 'tools/list' && Array.isArray(result.tools) && result.tools.length <= 10000
      && result.tools.every(tool => typeof tool?.name === 'string' && tool.name.length <= 200)) verified.toolCount = result.tools.length;
    if (request.method === 'tools/call' && Array.isArray(result.content) && result.isError !== true
      && (result.resultType === undefined || result.resultType === 'complete')) verified.call = true;
  }
  return verified;
}
const failure = (status, message) => Object.assign(new Error(message), { status });
const answer = (status, message, headers = {}) => Response.json({ jsonrpc: '2.0',
  error: { code: -32000, message }, id: null }, { status,
  headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers } });

function hostnames(values) {
  if (!Array.isArray(values) || values.some(value => typeof value !== 'string' || !value
    || value.includes('*') || !validateHostHeader(value, [value]).ok)) {
    throw new TypeError('Use explicit MCP hostnames.');
  }
  return [...values];
}

function raceAbort(promise, signal) {
  if (signal.aborted) { Promise.resolve(promise).catch(() => {}); return Promise.reject(signal.reason); }
  let abort;
  const cancelled = new Promise((_, reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
  });
  return Promise.race([promise, cancelled]).finally(() => signal.removeEventListener('abort', abort));
}

async function readBytes(body, signal) {
  if (!body) return new Uint8Array();
  const reader = body.getReader(), chunks = [];
  let bytes = 0, complete = false;
  try {
    for (;;) {
      const next = await raceAbort(reader.read(), signal);
      if (next.done) { complete = true; break; }
      if (!(next.value instanceof Uint8Array) || (bytes += next.value.byteLength) > MAX_BYTES) {
        throw failure(413, 'The MCP message exceeds the byte limit.');
      }
      chunks.push(next.value);
    }
    return Buffer.concat(chunks, bytes);
  } finally {
    if (!complete) { try { Promise.resolve(reader.cancel()).catch(() => {}); } catch {} }
    try { reader.releaseLock(); } catch {}
  }
}

// The caller owns the loopback listener and any tunnel. This module never starts
// AWIW, opens application stores, reads credentials, or owns Comfy processes.
// Host/origin allowlists contain hostnames, following the SDK helper contract.
export function createRemotePlanningMcp({ baseUrl, token, authorizeBearer, authenticationChallenge, getResource,
  allowImageGeneration = false, toolCapabilities,
  allowedHosts = ['localhost', '127.0.0.1'], allowedOrigins = [], connectionLabel, onToolCall } = {}) {
  if (typeof token !== 'string' || token.length < 32 || token.length > 512 || !bearerToken.test(token)) {
    throw new TypeError('Use a dedicated MCP bearer token of at least 32 characters.');
  }
  if (authorizeBearer !== undefined && typeof authorizeBearer !== 'function') throw new TypeError('Use a token validator.');
  if (getResource !== undefined && typeof getResource !== 'function') throw new TypeError('Use a resource resolver.');
  if (onToolCall !== undefined && typeof onToolCall !== 'function') throw new TypeError('Use a tool-call observer.');
  if (typeof allowImageGeneration !== 'boolean' || allowImageGeneration && (!authorizeBearer || !getResource)) {
    throw new TypeError('Image creation requires an explicit option and resource-bound OAuth validation.');
  }
  const partnerConfigured = toolCapabilities !== undefined;
  const permittedCapabilities = partnerConfigured ? normalizeMcpCapabilities(toolCapabilities) : [];
  const permittedLegacyCapabilities = expandMcpCapabilities(permittedCapabilities);
  const expected = digest(token), hosts = hostnames(allowedHosts), origins = hostnames(allowedOrigins);
  const http = createAwiwHttpClient({ url: baseUrl, maxResponseBytes: MAX_BYTES });
  const active = new Set(), owners = new WeakMap();
  const recentRequests = [], countsByMethod = {};
  const serviceEvidence = Object.fromEntries(['/mcp', '/mcp-image'].map(path => [path,
    Object.fromEntries(evidenceProviders.map(provider => [provider, emptyEvidence()]))]));
  const requestCounts = { authenticated: 0, claude: 0, gemini: 0, grok: 0, other: 0, observedMessages: 0, toolCalls: 0, errors: 0,
    unauthenticated401: 0, methodRejected405: 0 };
  let auditObserverFailures = 0;
  const increment = (target, name) => { target[name] = Math.min(Number.MAX_SAFE_INTEGER, (target[name] || 0) + 1); };
  const observe = (record, body) => {
    const entries = Array.isArray(body) ? body.slice(0, 8) : [body];
    let knownTools;
    for (const message of entries) {
      const method = DIAGNOSTIC_METHODS.has(message?.method) ? message.method : 'other';
      increment(requestCounts, 'observedMessages'); increment(countsByMethod, method);
      const entry = { provider: record.provider, method, at: new Date().toISOString(), httpStatus: null, error: false,
        acceptsJson: record.acceptsJson, acceptsSse: record.acceptsSse, protocolVersion: record.protocolVersion };
      if (method === 'tools/call') {
        increment(requestCounts, 'toolCalls');
        knownTools ??= record.toolPresentation === 'gateway'
          ? new Set([...Object.values(APP_GATEWAY_NAMES), 'awiw_show_media', 'awiw_media_chunk'])
          : new Set([...selectMcpProfileTools(createAwiwTools(http, { profile: record.profile, capabilities: record.capabilities }),
            record.profile, record.capabilities).map(tool => tool.name),
          ...(record.profile === PARTNER_PROFILE && record.capabilities?.includes(APP_CAPABILITY) ? ['awiw_show_media', 'awiw_media_chunk'] : [])]);
        if (knownTools.has(message?.params?.name)) entry.toolName = message.params.name;
        else entry.unknownTool = true;
      }
      recentRequests.push(entry); if (recentRequests.length > 16) recentRequests.shift();
      record.diagnosticEntries.push(entry);
    }
  };
  let closing, closed = false;
  const factory = ({ requestInfo } = {}) => {
    const owner = owners.get(requestInfo);
    if (!owner || owner.controller.signal.aborted || closed) throw failure(503, 'The MCP request is closing.');
    const product = createAwiwMcpServer({ http, profile: owner.profile, toolPresentation: owner.toolPresentation,
      ...(owner.actor ? { actor: owner.actor } : {}),
      ...(onToolCall ? { onToolCall: async event => { try { await onToolCall(event); } catch { auditObserverFailures++; } } } : {}),
      ...(owner.profile===PARTNER_PROFILE?{capabilities:owner.capabilities}:{}),
      ...(owner.profile === PARTNER_PROFILE && owner.capabilities?.includes(APP_CAPABILITY) ? { executionConfirmation: 'client' } : {}),
      ...(connectionLabel ? { connectionLabel } : {}) });
    owner.resources.add(product);
    return product;
  };
  const modern = createMcpHandler(factory, { legacy: 'reject', responseMode: 'json', maxRequestBodySize: MAX_BYTES });

  async function serve(request, record) {
    const { controller, resources } = record, signal = controller.signal;
    const abort = () => controller.abort(failure(499, 'The MCP request was cancelled.'));
    request.signal.addEventListener('abort', abort, { once: true });
    if (request.signal.aborted) abort();
    const scoped = new Request(request, { signal });
    owners.set(scoped, record);
    try {
      const length = request.headers.get('content-length');
      if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_BYTES)) {
        return answer(413, 'The MCP message exceeds the byte limit.');
      }
      let parsedBody;
      try {
        parsedBody = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBytes(scoped.body, signal)));
      } catch (error) {
        if (signal.aborted || error.status === 413) throw error;
        return answer(400, 'Use a valid JSON MCP message.');
      }
      observe(record, parsedBody);
      // Even JSON response mode serves this modern operation as SSE. A static
      // planning endpoint has no streaming subscriptions or session resources.
      if ((Array.isArray(parsedBody) ? parsedBody : [parsedBody]).some(value => value?.method === 'subscriptions/listen')) {
        return answer(405, 'Streaming subscriptions are not available.');
      }
      let response;
      if (await isLegacyRequest(scoped, parsedBody, { maxRequestBodySize: MAX_BYTES })) {
        const product = factory({ requestInfo: scoped });
        const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined,
          enableJsonResponse: true, maxRequestBodySize: MAX_BYTES });
        resources.add(transport);
        await raceAbort(product.connect(transport), signal);
        // Closing the legacy JSON transport does not settle a pending reply;
        // race the caller/shutdown signal as well as closing its resources.
        response = await raceAbort(transport.handleRequest(scoped, { parsedBody }), signal);
      } else {
        response = await raceAbort(modern.fetch(scoped, { parsedBody }), signal);
      }
      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        await response.body?.cancel();
        return answer(405, 'Streaming subscriptions are not available.');
      }
      // Drain the SDK-owned body before disposing its per-request server, so a
      // slow or absent network reader cannot retain protocol resources.
      const bytes = response.body ? await readBytes(response.body, signal) : null;
      if (bytes) {
        try {
          const body = JSON.parse(new TextDecoder().decode(bytes));
          record.resultError = (Array.isArray(body) ? body : [body]).some(item => Boolean(item?.error) || item?.result?.isError === true);
          record.verified = verifiedReplies(parsedBody, body);
        } catch { /* Response inspection retains only a boolean, never output. */ }
      }
      const headers = new Headers(response.headers);
      headers.set('cache-control', 'no-store'); headers.set('x-content-type-options', 'nosniff');
      return new Response(bytes, { status: response.status, headers });
    } catch (error) {
      return answer(signal.aborted ? signal.reason?.status ?? 499 : error.status === 413 ? 413 : 500,
        signal.aborted ? closed ? 'The MCP endpoint is closing.' : 'The MCP request was cancelled.'
          : error.status === 413 ? 'The MCP message exceeds the byte limit.' : 'The MCP request failed.');
    } finally {
      request.signal.removeEventListener('abort', abort);
      owners.delete(scoped);
      await Promise.allSettled([...resources].map(resource => resource.close()));
      active.delete(record);
    }
  }

  async function handleRequest(request) {
    if (closed) return Promise.resolve(answer(503, 'The MCP endpoint is closing.'));
    let url;
    try { url = new URL(request.url); } catch { return Promise.resolve(answer(400, 'Invalid MCP path.')); }
    const image = url.pathname === '/mcp-image';
    if ((!image && url.pathname !== '/mcp') || image && !allowImageGeneration && !partnerConfigured || url.search) {
      return Promise.resolve(answer(404, 'MCP endpoint not found.'));
    }
    if (request.method !== 'POST') return Promise.resolve(answer(405, 'Use POST for MCP requests.', { allow: 'POST' }));
    if (!validateHostHeader(request.headers.get('host'), hosts).ok
      || !validateOriginHeader(request.headers.get('origin'), origins).ok) {
      return Promise.resolve(answer(403, 'The MCP request origin is not allowed.'));
    }
    const origin = request.headers.get('origin');
    if (origin) {
      const parsed = new URL(origin);
      if (!['http:', 'https:'].includes(parsed.protocol) || parsed.origin !== origin) {
        return Promise.resolve(answer(403, 'The MCP request origin is not allowed.'));
      }
    }
    const match = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/i.exec(request.headers.get('authorization') ?? '');
    let profile = image ? IMAGE_CREATE_PROFILE : PLANNING_READONLY_PROFILE;
    let capabilities, actor, toolPresentation = 'direct', provider = 'other';
    const probe = Boolean(match && match[1].length <= 512 && timingSafeEqual(expected, digest(match[1])));
    // The listener's private readiness credential can only inspect /mcp. It
    // never becomes an image capability, even if the OAuth callback is faulty.
    let authenticated = !image && probe;
    if (!probe && match && match[1].length <= 512 && authorizeBearer) {
      try {
        const resource = getResource?.(url.pathname);
        let validResource = false;
        if (typeof resource === 'string') {
          const parsed = new URL(resource);
          validResource = parsed.protocol === 'https:' && !parsed.username && !parsed.password
            && parsed.pathname === url.pathname && !parsed.search && !parsed.hash && parsed.href === resource;
        }
        const grant = await authorizeBearer(match[1], validResource ? resource : undefined);
        actor = sanitizeMcpActor(grant?.actor);
        // Boolean validators are retained for the existing read-only transport.
        // Image access always needs an exact public resource and named profile;
        // route selection alone or an old read grant must never widen access.
        if(image && partnerConfigured && grant?.profile===PARTNER_PROFILE && validResource && grant.resource===resource) {
          capabilities=normalizeMcpCapabilities(grant.capabilities);
          authenticated=capabilities.includes(APP_CAPABILITY) ? permittedCapabilities.includes(APP_CAPABILITY)
            : capabilities.includes(CREATIVE_CAPABILITY) ? permittedCapabilities.includes(CREATIVE_CAPABILITY) || permittedCapabilities.includes(APP_CAPABILITY)
              : capabilities.every(id=>permittedLegacyCapabilities.includes(id));
          profile=PARTNER_PROFILE;
          // Reuse the complete App gateway for these web clients, using the
          // authenticated OAuth provider rather than an untrusted name/header.
          if (authenticated && capabilities.includes(APP_CAPABILITY) && ['claude', 'gemini', 'grok'].includes(grant.clientProvider)) {
            toolPresentation = 'gateway'; provider = grant.clientProvider;
          }
        } else authenticated = !image && grant === true || validResource && grant?.profile === profile && grant.resource === resource
          && (!image || !partnerConfigured || permittedLegacyCapabilities.includes('image-create'));
      } catch { authenticated = false; }
    }
    if (closed) return answer(503, 'The MCP endpoint is closing.');
    if (!authenticated) {
      const challenge = authenticationChallenge?.(url.pathname) || 'Bearer realm="awiw-planning"';
      return answer(401, 'MCP bearer authentication is required.', { 'www-authenticate': challenge });
    }
    if (actor) provider = actor.provider;
    if (!isJsonContentType(request.headers.get('content-type'))) {
      return Promise.resolve(answer(415, 'Use application/json for MCP requests.'));
    }
    const accept = request.headers.get('accept') || '', version = request.headers.get('MCP-Protocol-Version');
    const record = { controller: new AbortController(), resources: new Set(), done: undefined, profile, capabilities, toolPresentation, endpoint: url.pathname,
      provider, actor, diagnosticEntries: [], resultError: false, acceptsJson: /(?:^|,)\s*application\/json(?:\s*;|\s*,|$)/i.test(accept),
      acceptsSse: /(?:^|,)\s*text\/event-stream(?:\s*;|\s*,|$)/i.test(accept),
      protocolVersion: version === null ? 'unspecified' : DIAGNOSTIC_VERSIONS.has(version) ? version : 'other' };
    increment(requestCounts, 'authenticated'); increment(requestCounts, provider);
    active.add(record);
    record.done = serve(request, record).then(response => {
      const error = response.status >= 400 || record.resultError;
      if (error) increment(requestCounts, 'errors');
      for (const entry of record.diagnosticEntries) { entry.httpStatus = response.status; entry.error = error; }
      const evidence = serviceEvidence[record.endpoint]?.[provider];
      if (evidence && response.status === 200 && !error && record.verified) {
        const at = new Date().toISOString();
        if (Number.isSafeInteger(record.verified.toolCount)) evidence.discovery = { confirmed: true, lastSuccessAt: at, toolCount: record.verified.toolCount };
        if (record.verified.call && !record.diagnosticEntries.some(entry => entry.unknownTool)) evidence.call = { confirmed: true, lastSuccessAt: at };
      }
      return response;
    });
    return record.done;
  }

  async function handler(request) {
    const response = await handleRequest(request);
    // Anonymous aggregate rejection counts never identify a service or retain
    // request headers, URLs, bodies or credentials.
    let path;
    try { path = new URL(request.url).pathname; } catch { /* Preserve the original invalid-URL response. */ }
    if (['/mcp', '/mcp-image'].includes(path)) {
      if (response.status === 401) increment(requestCounts, 'unauthenticated401');
      if (response.status === 405) increment(requestCounts, 'methodRejected405');
    }
    return response;
  }

  function close() {
    if (closing) return closing;
    closed = true;
    recentRequests.length = 0;
    for (const byProvider of Object.values(serviceEvidence)) for (const provider of evidenceProviders) byProvider[provider] = emptyEvidence();
    for (const { controller } of active) controller.abort(failure(503, 'The MCP endpoint is closing.'));
    closing = Promise.allSettled([http.close(), modern.close(), ...[...active].map(record => record.done)]).then(() => undefined);
    return closing;
  }
  return Object.freeze({ handler, close, diagnostic: () => closed ? null
    : structuredClone({ counts: requestCounts, countsByMethod, recent: recentRequests, auditObserverFailures, serviceEvidence }) });
}
