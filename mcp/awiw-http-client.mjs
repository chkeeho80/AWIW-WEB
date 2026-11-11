import { normalizeCivitaiVisitDomain } from '../src/civitai-visit-links.js';
import { sanitizeMcpActor } from './actor.mjs';
import { randomUUID } from 'node:crypto';
import { directorMcpPublicError, isDirectorMcpErrorPath, DIRECTOR_MCP_ERROR_MAX_BYTES } from '../backend/director-mcp-errors.mjs';
import { directorTimingContext } from '../backend/director-timing.mjs';
import { youtubeMcpPublicError, isYouTubeMcpErrorPath, YOUTUBE_MCP_ERROR_MAX_BYTES } from './youtube-public-errors.mjs';
const internalErrors = new WeakSet();
const timingUuid = '[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}';
const timingCallId = new RegExp('^' + timingUuid + '$');
const timingOperationPath = new RegExp('^/api/mcp/operations/(?:request|host-request|' + timingUuid + ')$');
function directorTimingHeaders(path) {
  // Correlation only, minted inside an existing Director callback context.
  // No caller option, body, query, raw SDK session or arbitrary header is read.
  try {
    const context = directorTimingContext();
    if (!timingCallId.test(context.callId || '') || !isDirectorMcpErrorPath(path) && !timingOperationPath.test(path)) return {};
    return { 'x-awiw-timing-call': context.callId, 'x-awiw-timing-request': randomUUID(),
      ...(/^[a-f0-9]{64}$/.test(context.transportId || '') ? { 'x-awiw-timing-transport': context.transportId } : {}) };
  } catch { return {}; } // Diagnostic failure must not change the original call.
}
// Public validation guidance is authored here, never copied from provider text.
export const composerValidationHint = code => code === 'invalid_video_prompt' ? {
  code,
  message: 'Use a non-empty video prompt of at most 16,000 characters. Check the selected recipe supportsNegativePrompt: when false, omit negativePrompt or leave it empty. Read the current video catalog before correcting the request.',
} : undefined;
export const directorValidationHint = code => {
  const messages = {
    director_mcp_input_invalid: 'Read awiw_app_describe for the exact Director create or plan-save schema and correct only the invalid authored fields. Story endingPrompt must be an English visual ending prompt; use the typed shot camera fields and enum values from that schema, not framing. Empty character and location arrays are valid when the story needs none. Keep the current project revision and original request identity; read the project and request receipt before recovering an uncertain write.',
    director_mcp_ending_prompt_english_required: 'Set story.endingPrompt to an English visual description of the ending, even when the story and dialogue use Korean. Read the exact Director plan-save schema; do not translate the user request or other authored fields automatically. Keep the current project revision and request identity.',
    director_mcp_camera_invalid: 'Read the exact Director plan-save camera schema and its enum choices. Use shotSize, angle, movement, focusEntityId and optional frameCast; framing is not supported. Camera entity IDs must belong to the authored story. Omit camera to use the existing defaults when no camera direction is needed. Keep the current project revision and request identity.',
  };
  return typeof code === 'string' && Object.hasOwn(messages, code) ? { code, message: messages[code] } : undefined;
};
const fail = (statusCode, message) => { const error = Object.assign(new Error(message), { statusCode }); internalErrors.add(error); return error; };
/** Normalize only a real Retry-After header; never retain provider prose.
 * @param {unknown} value
 * @param {number} [now]
 * @returns {number | undefined}
 */
export function mcpRetryAfterMs(value, now = Date.now()) {
  if (typeof value !== 'string' || value.length > 128 || /[\u0000-\u001f\u007f]/.test(value)
    || !Number.isSafeInteger(now)) return undefined;
  const header = value.trim(), maximum = 24 * 60 * 60 * 1000;
  if (/^\d+$/.test(header)) {
    const seconds = Number(header);
    return Number.isSafeInteger(seconds) && seconds <= maximum / 1000 ? seconds * 1000 : undefined;
  }
  if (!/^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/.test(header)) return undefined;
  const at = Date.parse(header);
  if (!Number.isFinite(at) || new Date(at).toUTCString() !== header) return undefined;
  const delay = Math.max(0, at - now);
  return Number.isSafeInteger(delay) && delay <= maximum ? delay : undefined;
}
const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value)
  && !types.isProxy(value) && [Object.prototype, null].includes(Object.getPrototypeOf(value));
const fields = value => {
  if (!plain(value)) throw fail(400, 'Use plain request objects.');
  const descriptors = Object.getOwnPropertyDescriptors(value);
  if (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string')
    || Object.values(descriptors).some(field => field.get || field.set || !field.enumerable)) throw fail(400, 'Use plain JSON fields.');
  return descriptors;
};

function jsonBody(body) {
  let bytes = 0, values = 0;
  const ancestors = new Set(), limit = 3_500_000;
  const string = value => {
    if (value.length > limit - bytes) throw fail(413, 'The request body exceeds the byte limit.');
    const encoded = JSON.stringify(value); bytes += Buffer.byteLength(encoded); return encoded;
  };
  const visit = (value, depth = 0) => {
    if (depth > 64 || ++values > 200_000) throw fail(400, 'The JSON request structure is too large.');
    let text;
    if (value === null || typeof value === 'boolean' || typeof value === 'number') {
      if (typeof value === 'number' && !Number.isFinite(value)) throw fail(400, 'Use finite JSON numbers.');
      text = JSON.stringify(value); bytes += text.length;
    } else if (typeof value === 'string') text = string(value);
    else {
      if (types.isProxy(value)) throw fail(400, 'Use plain JSON values.');
      if (ancestors.has(value)) throw fail(400, 'Circular JSON values are not supported.');
      const array = Array.isArray(value), descriptors = array ? Object.getOwnPropertyDescriptors(value) : fields(value);
      if (array && (Reflect.ownKeys(descriptors).some(key => typeof key !== 'string' || key !== 'length' && !/^(0|[1-9]\d*)$/.test(key))
        || Object.keys(descriptors).length !== value.length + 1 || Object.values(descriptors).some(field => field.get || field.set))) throw fail(400, 'Use dense JSON arrays.');
      ancestors.add(value); bytes += 2;
      const entries = Object.entries(descriptors).filter(([key]) => !array || key !== 'length'), output = [];
      for (const [key, field] of entries) {
        if (!field.enumerable) throw fail(400, 'Use plain JSON fields.');
        if (output.length) bytes++;
        const prefix = array ? '' : string(key) + ':';
        if (!array) bytes++;
        output.push(prefix + visit(field.value, depth + 1));
      }
      ancestors.delete(value); text = (array ? '[' : '{') + output.join(',') + (array ? ']' : '}');
    }
    if (bytes > limit) throw fail(413, 'The request body exceeds the byte limit.');
    return text;
  };
  return visit(body);
}

function safePath(value) {
  if (typeof value !== 'string' || value.length > 8192 || /[?#\s]/.test(value) || /%(?![\da-f]{2})/i.test(value)
    || value.includes(':') && /[a-z][a-z\d+.-]*:/i.test(value)) throw fail(400, 'Use a supported API request path.');
  let decoded = value;
  const check = text => {
    if (/[\\\u0000-\u001f\u007f]/.test(text) || /[a-z][a-z\d+.-]*:/i.test(text)
      && /:\/\//.test(text) || /(?:^|\/)\.{1,2}(?:\/|$)/.test(text) || /%(?:2f|5c)/i.test(text)) throw fail(400, 'Use a supported API request path.');
  };
  for (let index = 0; index < 4; index++) {
    check(decoded);
    if (!/%[\da-f]{2}/i.test(decoded)) break;
    try { const next = decodeURIComponent(decoded); if (next === decoded) break; decoded = next; }
    catch { throw fail(400, 'Use valid API path encoding.'); }
    if (index === 3 && /%[\da-f]{2}/i.test(decoded)) throw fail(400, 'Use simple API path encoding.');
  }
  check(decoded);
}

export function createAwiwHttpClient({ url = 'http://127.0.0.1:4173', fetchImpl = fetch, timeoutMs = 30000, maxResponseBytes = 1_000_000, eventsKey, approvalCardKey, influencerRunLease } = {}) {
  if (eventsKey !== undefined && (typeof eventsKey !== 'string' || !/^[a-f0-9]{64}$/.test(eventsKey))) throw fail(400, 'Use a managed Events bridge.');
  if (approvalCardKey !== undefined && (typeof approvalCardKey !== 'string' || !/^[a-f0-9]{64}$/.test(approvalCardKey))) throw fail(400, 'Use a managed approval card bridge.');
  if (influencerRunLease !== undefined && (typeof influencerRunLease !== 'string' || !/^[a-f0-9]{64}$/.test(influencerRunLease))) throw fail(400, 'Use a server-issued AI creation run lease.');
  if (typeof url !== 'string' || !/^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?\/?$/i.test(url)) throw fail(400, 'Use an HTTP loopback AWIW server address.');
  let base;
  try { base = new URL(url); } catch { throw fail(400, 'Use an HTTP loopback AWIW server address.'); }
  if (base.hostname === 'localhost') base.hostname = '127.0.0.1';
  if (base.port === '0' || typeof fetchImpl !== 'function' || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 300_000
    || !Number.isSafeInteger(maxResponseBytes) || maxResponseBytes < 1 || maxResponseBytes > 32_000_000) throw fail(400, 'Use supported HTTP client limits.');
  const controllers = new Set(), pending = new Set();
  let closed = false, closePromise, civitaiVisitDomain = 'civitai.com';
  const run = async (request, options) => {
    if (closed) throw fail(503, 'The AWIW client is closed.');
    const requestFields = fields(request), optionFields = fields(options);
    if (Object.keys(requestFields).some(key => !['method', 'path', 'query', 'body'].includes(key))
      || Object.keys(optionFields).some(key => !['signal', 'actor', 'operationExecution'].includes(key))) throw fail(400, 'Use supported API request fields.');
    const signal = optionFields.signal?.value;
    const suppliedActor = optionFields.actor?.value, actor = sanitizeMcpActor(suppliedActor);
    const execution = optionFields.operationExecution?.value;
    if (execution !== undefined && (!plain(execution) || Object.keys(execution).sort().join(',') !== 'operationId,toolName'
      || !/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(execution.operationId)
      || typeof execution.toolName !== 'string' || !/^[A-Za-z0-9_]{1,256}$/.test(execution.toolName))) throw fail(400, 'Use execution-owner operation provenance.');
    if (suppliedActor !== undefined && !actor) throw fail(400, 'Use transport-owned MCP actor metadata.');
    if (signal !== undefined && !(signal instanceof AbortSignal)) throw fail(400, 'Use a valid cancellation signal.');
    if (signal?.aborted) throw fail(499, 'The AWIW request was cancelled.');
    const method = requestFields.method?.value ?? 'GET', path = requestFields.path?.value;
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) || typeof path !== 'string' || !path.startsWith('/api/')) throw fail(400, 'Use a supported API request.');
    safePath(path);
    // One already revision-pinned native evidence part may contain up to
    // 2.5 MB of media plus base64/receipt overhead. Other reads keep their cap.
    const nativeDirectorPart = method === 'GET' && /^\/api\/director\/mcp\/projects\/[A-Za-z0-9][A-Za-z0-9_-]{0,199}\/evidence\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\/parts\/(?:0|[1-9]\d*)$/.test(path);
    const responseLimit = nativeDirectorPart ? 4_000_000 : maxResponseBytes;
    const target = new URL(path, base);
    if (target.origin !== base.origin || !target.pathname.startsWith('/api/')) throw fail(400, 'Use a supported API request.');
    if (requestFields.query?.value !== undefined) for (const [key, field] of Object.entries(fields(requestFields.query.value))) {
      const value = field.value;
      if (typeof value !== 'string' && typeof value !== 'boolean' && (typeof value !== 'number' || !Number.isFinite(value))) throw fail(400, 'Use primitive API query values.');
      if (key.length > 8192 || String(value).length > 8192 || /[\u0000-\u001f\u007f]/.test(key + String(value))) throw fail(400, 'Use a supported API query.');
      target.searchParams.set(key, String(value));
      if (target.href.length > 8192) throw fail(400, 'The API request URL is too long.');
    }
    if (target.href.length > 8192) throw fail(400, 'The API request URL is too long.');
    const body = requestFields.body?.value === undefined ? undefined : jsonBody(requestFields.body.value);
    if (body !== undefined && method === 'GET') throw fail(400, 'GET requests cannot contain a body.');
    const timingHeaders = directorTimingHeaders(path);
    const controller = new AbortController(); controllers.add(controller);
    const abort = (status, message) => { if (!controller.signal.aborted) controller.abort(fail(status, message)); };
    const callerAbort = () => abort(499, 'The AWIW request was cancelled.');
    signal?.addEventListener('abort', callerAbort, { once: true });
    const timer = setTimeout(() => abort(504, 'The AWIW request timed out.'), timeoutMs);
    let rejectAbort;
    const cancelled = new Promise((_, reject) => { rejectAbort = () => reject(controller.signal.reason); controller.signal.addEventListener('abort', rejectAbort, { once: true }); });
    const race = promise => Promise.race([promise, cancelled]);
    const discard = stream => { try { Promise.resolve(stream?.cancel()).catch(() => {}); } catch {} };
    let response, reader;
    try {
      if (signal?.aborted) callerAbort();
      const fetching = Promise.resolve().then(() => {
        if (controller.signal.aborted) throw controller.signal.reason;
        return fetchImpl(target.href, { method, redirect: 'manual', signal: controller.signal,
          headers: { Accept: 'application/json', 'x-awiw-request': '1',
            ...(influencerRunLease !== undefined ? { 'x-awiw-influencer-run-lease': influencerRunLease } : {}),
            ...(eventsKey !== undefined && method === 'POST' && path === '/api/mcp/events/protocol'
              ? { 'x-awiw-events-bridge': eventsKey } : {}),
            ...(approvalCardKey !== undefined && method === 'POST' && /^\/api\/youtube\/(?:approval-probe|private-upload-card|action-card)\/(?:prepare|status|decide)$/.test(path)
              ? { 'x-awiw-approval-card-bridge': approvalCardKey } : {}),
            ...timingHeaders,
            ...(actor ? { 'x-awiw-mcp-actor': Buffer.from(JSON.stringify(actor)).toString('base64url') } : {}),
            ...(execution ? { 'x-awiw-mcp-operation': Buffer.from(JSON.stringify(execution)).toString('base64url') } : {}),
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) }, ...(body === undefined ? {} : { body }) });
      }).then(value => { if (controller.signal.aborted) discard(value?.body); return value; });
      response = await race(fetching);
      if (response.redirected || response.status >= 300 && response.status < 400) throw fail(502, 'AWIW redirects are not supported.');
      if (!response.ok) {
        const error = fail(Number.isInteger(response.status) && response.status >= 400 && response.status <= 599 ? response.status : 502, 'The AWIW API request failed.');
        if (response.status === 429) {
          const retryAfterMs = mcpRetryAfterMs(response.headers.get('retry-after'));
          if (retryAfterMs !== undefined) Object.assign(error, { retryAfterMs });
        }
        // Only explicit local domain codes and typed identifiers may cross.
        // Provider prose, paths and unknown error details remain opaque.
        const directorWrite = path === '/api/director/mcp/projects' || /^\/api\/director\/mcp\/projects\/[A-Za-z0-9][A-Za-z0-9_-]{0,199}\/plan$/.test(path);
        const directorEndpoint = isDirectorMcpErrorPath(path);
        const youtubeEndpoint = isYouTubeMcpErrorPath(path);
        const validationHint = path === '/api/mcp-composers/video/generate' ? composerValidationHint : directorWrite ? directorValidationHint : null;
        if ((directorEndpoint || youtubeEndpoint || response.status === 400 && method === 'POST' && validationHint)
          && /^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')
          && response.body?.getReader) {
          const length = response.headers.get('content-length');
          const errorLimit = directorEndpoint ? DIRECTOR_MCP_ERROR_MAX_BYTES : youtubeEndpoint ? YOUTUBE_MCP_ERROR_MAX_BYTES : 8192;
          const boundedError = directorEndpoint || directorWrite || youtubeEndpoint ? length === null || /^\d+$/.test(length) && Number(length) <= errorLimit : Number(length ?? 0) <= errorLimit;
          if (boundedError) try {
            reader = response.body.getReader();
            const chunks = []; let bytes = 0, complete = false;
            for (;;) {
              const item = await race(reader.read()); if (item.done) { complete = true; break; }
              if (!(item.value instanceof Uint8Array) || (bytes += item.value.byteLength) > errorLimit) break;
              chunks.push(item.value);
            }
            if (complete && bytes <= errorLimit) {
              const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
              const legacyLength = length === null || /^\d+$/.test(length) && Number(length) <= 8192;
              const hint = legacyLength && bytes <= 8192 && response.status === 400 && method === 'POST' ? validationHint?.(value?.error?.code) : undefined;
              if (hint) error.validation = hint;
              const projected = directorMcpPublicError(value?.error, { path, status: response.status });
              if (projected) error.director = projected;
              const youtube = youtubeMcpPublicError(value?.error, { path, status: response.status });
              if (youtube) error.youtube = youtube;
            }
          } catch { /* Malformed or untrusted errors keep the generic status. */ }
        }
        throw error;
      }
      if (!/^application\/(?:[a-z\d.+-]+\+)?json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) throw fail(502, 'The AWIW API did not return JSON.');
      const length = response.headers.get('content-length');
      if (length !== null && (!/^\d+$/.test(length) || Number(length) > responseLimit)) throw fail(502, 'The AWIW JSON response exceeds the byte limit.');
      if (!response.body?.getReader) throw fail(502, 'The AWIW API returned an empty JSON response.');
      reader = response.body.getReader();
      const chunks = []; let bytes = 0;
      for (;;) {
        const item = await race(reader.read()); if (item.done) break;
        if (!(item.value instanceof Uint8Array) || (bytes += item.value.byteLength) > responseLimit) throw fail(502, 'The AWIW JSON response exceeds the byte limit.');
        chunks.push(item.value);
      }
      try {
        const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, bytes)));
        // Keep response bodies canonical until each tool has validated and
        // projected them. The safe header is a final presentation preference.
        civitaiVisitDomain = normalizeCivitaiVisitDomain(response.headers.get('x-awiw-civitai-visit-domain'));
        return value;
      }
      catch { throw fail(502, 'The AWIW API returned invalid JSON.'); }
    } catch (error) {
      if (controller.signal.aborted) throw controller.signal.reason;
      if (internalErrors.has(error)) throw error;
      throw fail(502, 'The AWIW server could not be reached.');
    } finally {
      if (reader) { discard(reader); try { reader.releaseLock(); } catch {} }
      else discard(response?.body);
      clearTimeout(timer); signal?.removeEventListener('abort', callerAbort);
      controller.signal.removeEventListener('abort', rejectAbort); controllers.delete(controller);
    }
  };
  return Object.freeze({
    getLocalAppUrl: () => base.origin,
    getCivitaiVisitDomain: () => civitaiVisitDomain,
    request(request, options = {}) {
      const call = run(request, options); pending.add(call);
      call.finally(() => pending.delete(call)).catch(() => {}); return call;
    },
    close() {
      if (closePromise) return closePromise;
      closed = true; for (const controller of controllers) controller.abort(fail(503, 'The AWIW client is closed.'));
      closePromise = Promise.allSettled([...pending]).then(() => undefined); return closePromise;
    },
  });
}
import { types } from 'node:util';
