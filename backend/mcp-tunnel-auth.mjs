import { request } from 'node:http';

const allowedInput = new Set(['healthUrl', 'signal']);
const unavailable = checkedAt => ({ ok: false, code: 'mcp_control_plane_unavailable', checkedAt });
const statusFields = ['httpStatus', 'http_status', 'statusCode', 'status_code', 'last_http_status'];
const authenticationCodes = new Set(['invalid_api_key', 'authentication_failed', 'authentication_error', 'unauthorized', 'invalid_token']);
const accessCodes = new Set(['permission_denied', 'access_denied', 'forbidden', 'insufficient_permissions']);

function timestamp(value) {
  if (typeof value !== 'string' || value.length > 64
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value)) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function controlPlaneStatus(component) {
  const nodes = [component, component.details, component.error, component.details?.last_error];
  for (const node of nodes) {
    if (!node || typeof node !== 'object' || Array.isArray(node)) continue;
    for (const name of statusFields) {
      const value = node[name];
      if (Number.isSafeInteger(value) && value >= 400 && value <= 599) return value;
    }
    if (Number.isSafeInteger(node.status) && node.status >= 400 && node.status <= 599) return node.status;
    for (const name of ['code', 'error_code']) {
      if (authenticationCodes.has(node[name])) return 401;
      if (accessCodes.has(node[name])) return 403;
    }
  }
  return null;
}

// /readyz describes startup gates. Polling evidence comes from the official
// loopback health snapshot, not from an admin API call requiring another key.
function inspectSnapshot(raw, now) {
  const checkedAt = new Date(now).toISOString(), failure = unavailable(checkedAt);
  let snapshot;
  try { snapshot = JSON.parse(raw); } catch { return failure; }
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot) || snapshot.schema_version !== 1) return failure;
  const component = snapshot.components?.['control-plane'];
  if (!component || typeof component !== 'object' || Array.isArray(component)) return failure;
  const httpStatus = controlPlaneStatus(component);
  if (httpStatus === 401) return { ok: false, code: 'mcp_key_rejected', httpStatus, checkedAt };
  if (httpStatus === 403) return { ok: false, code: 'mcp_access_denied', httpStatus, checkedAt };
  if (httpStatus === 429) return { ok: false, code: 'mcp_control_plane_rate_limited', httpStatus, checkedAt };
  if (httpStatus !== null) return { ...failure, httpStatus };
  if (component.limited === true) return { ok: false, code: 'mcp_control_plane_limited', checkedAt };
  const details = component.details;
  if (snapshot.live !== true || snapshot.ready !== true || component.status !== 'ok' || component.state !== 'polling'
    || component.limited !== false || !details || typeof details !== 'object' || Array.isArray(details)
    || details.consecutive_failures !== 0) return failure;
  const deadline = details.deadline_seconds;
  if (!Number.isFinite(deadline) || deadline <= 0 || deadline > 300) return failure;
  const freshnessMs = Math.min(300, Math.max(60, 2 * deadline)) * 1000;
  const snapshotAt = timestamp(snapshot.snapshot_at), lastSuccess = timestamp(details.last_success);
  const fresh = value => value !== null && now - value >= -5000 && now - value <= freshnessMs;
  if (!fresh(snapshotAt) || !fresh(lastSuccess)) return failure;
  return { ok: true, lastSuccessAt: new Date(lastSuccess).toISOString(), checkedAt };
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(input))
    || Reflect.ownKeys(input).some(key => typeof key !== 'string' || !allowedInput.has(key)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(input, key), 'value'))) throw new TypeError('Use the owned tunnel health check fields.');
  const { healthUrl, signal } = input;
  const match = typeof healthUrl === 'string' && /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/?$/.exec(healthUrl);
  if (!match || Number(match[1]) > 65535) throw new TypeError('Use the numeric loopback health origin of the owned tunnel.');
  if (signal !== undefined && (!signal || typeof signal.aborted !== 'boolean'
    || typeof signal.addEventListener !== 'function' || typeof signal.removeEventListener !== 'function')) throw new TypeError('Use an AbortSignal for cancellation.');
  return `http://127.0.0.1:${match[1]}/health?details=true`;
}

export function createTunnelAuthChecker({ requestImpl = request, timeoutMs = 1500, maxOutputBytes = 64 * 1024, clock = Date.now } = {}) {
  if (typeof requestImpl !== 'function' || typeof clock !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 10_000
    || !Number.isSafeInteger(maxOutputBytes) || maxOutputBytes < 1 || maxOutputBytes > 256 * 1024) throw new TypeError('Use bounded tunnel polling check limits.');
  return async function checkTunnelAuthentication(input) {
    const url = new URL(validateInput(input)), { signal } = input;
    const checkedAt = () => new Date(clock()).toISOString();
    if (signal?.aborted) return unavailable(checkedAt());
    return new Promise(resolve => {
      let req, response, settled = false, size = 0;
      const chunks = [];
      const finish = result => {
        if (settled) return;
        settled = true; clearTimeout(timer); signal?.removeEventListener('abort', abort);
        chunks.length = 0; response?.destroy(); req?.destroy(); resolve(result);
      };
      const abort = () => finish(unavailable(checkedAt()));
      const timer = setTimeout(() => finish({ ok: false, code: 'mcp_control_plane_timeout', checkedAt: checkedAt() }), timeoutMs);
      try {
        // Pin the connection to the loopback interface; no DNS, redirect, key,
        // process execution, arbitrary endpoint, or remote admin surface.
        req = requestImpl(url, { method: 'GET', agent: false, hostname: '127.0.0.1' }, result => {
          response = result;
          const status = result.statusCode;
          if (!Number.isSafeInteger(status) || status < 200 || status >= 300) {
            finish({ ...unavailable(checkedAt()), ...(Number.isSafeInteger(status) && status >= 100 && status <= 599 ? { httpStatus: status } : {}) }); return;
          }
          const length = result.headers['content-length'];
          if (length !== undefined && (!/^\d+$/.test(length) || Number(length) > maxOutputBytes)) { finish(unavailable(checkedAt())); return; }
          result.on('data', chunk => {
            if (settled) return;
            const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); size += bytes.length;
            if (size > maxOutputBytes) { finish(unavailable(checkedAt())); return; }
            chunks.push(bytes);
          });
          result.once('error', () => finish(unavailable(checkedAt())));
          result.once('aborted', () => finish(unavailable(checkedAt())));
          result.once('end', () => { if (!settled) finish(inspectSnapshot(Buffer.concat(chunks).toString('utf8'), clock())); });
        });
        req.once('error', () => finish(unavailable(checkedAt())));
        signal?.addEventListener('abort', abort, { once: true });
        if (signal?.aborted) abort(); else req.end();
      } catch { finish(unavailable(checkedAt())); }
    });
  };
}
