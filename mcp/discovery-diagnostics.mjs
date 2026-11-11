import { readFile, writeFile, rename } from 'node:fs/promises';
import { basename, dirname, isAbsolute } from 'node:path';
import { inspectTunnelPath } from '../backend/mcp-tunnel-storage.mjs';

const methods = new Set(['initialize', 'server/discover', 'tools/list', 'resources/list', 'resources/read', 'tools/call',
  'events/list', 'events/subscribe', 'events/unsubscribe']);
const kinds = new Set(['request', 'response', 'send-failed']);
const timestamp = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value);
const number = value => Number.isSafeInteger(value) && value >= 0;
const plain = value => value && typeof value === 'object' && !Array.isArray(value);
const successTime = value => typeof value === 'string' && value.length === 24 && Number.isFinite(Date.parse(value)) && new Date(value).toISOString() === value;
export const pendingMcpHostEvidence = () => ({ discovery: { confirmed: false, lastSuccessAt: null, toolCount: null },
  call: { confirmed: false, lastSuccessAt: null } });

function publicHostEvidence(value) {
  if (!plain(value) || !plain(value.discovery) || !plain(value.call)) return null;
  const { discovery, call } = value;
  if (typeof discovery.confirmed !== 'boolean' || typeof call.confirmed !== 'boolean'
    || (discovery.confirmed ? !successTime(discovery.lastSuccessAt) || !number(discovery.toolCount) || discovery.toolCount > 10000
      : discovery.lastSuccessAt !== null || discovery.toolCount !== null)
    || (call.confirmed ? !successTime(call.lastSuccessAt) : call.lastSuccessAt !== null)) return null;
  return { discovery: { confirmed: discovery.confirmed, lastSuccessAt: discovery.lastSuccessAt, toolCount: discovery.toolCount },
    call: { confirmed: call.confirmed, lastSuccessAt: call.lastSuccessAt } };
}

// Discovery diagnostics contain only protocol stages, counts and byte lengths.
// No request IDs, client identity, arguments, tool text, URLs or credentials.
export function publicMcpDiscovery(value) {
  if (!value || value.version !== 1 || !Array.isArray(value.events) || value.events.length > 24) return null;
  const hostEvidence = publicHostEvidence(value.hostEvidence);
  return { version: 1, events: value.events.flatMap(item => {
    if (!item || !methods.has(item.method) || !kinds.has(item.kind) || !timestamp(item.at)) return [];
    return [{ at: item.at, kind: item.kind, method: item.method,
      ...(number(item.bytes) ? { bytes: item.bytes } : {}),
      ...(number(item.elapsedMs) ? { elapsedMs: item.elapsedMs } : {}),
      ...(number(item.toolCount) ? { toolCount: item.toolCount } : {}),
      ...(typeof item.hasNextCursor === 'boolean' ? { hasNextCursor: item.hasNextCursor } : {}),
      ...(Number.isSafeInteger(item.errorCode) ? { errorCode: item.errorCode } : {}) }];
  }), ...(hostEvidence ? { hostEvidence } : {}) };
}

export async function readMcpDiscovery(path) {
  if (!path) return null;
  try {
    await inspectTunnelPath(path);
    const body = await readFile(path, 'utf8');
    return body.length <= 16000 ? publicMcpDiscovery(JSON.parse(body)) : null;
  } catch { return null; }
}

export async function createMcpDiscoveryReporter(path) {
  if (!path) return null;
  // Only the managed tunnel sets this private environment field. Refuse any
  // redirected storage or an arbitrary filename passed to a local CLI child.
  if (!isAbsolute(path) || basename(path) !== 'discovery.json'
    || !/^[a-f0-9-]{36}$/i.test(basename(dirname(path)))) throw new Error('Invalid discovery storage.');
  await inspectTunnelPath(path, { allowMissing: true });
  const events = [], inflight = new Map(), hostEvidence = pendingMcpHostEvidence();
  let writes = Promise.resolve();
  function record(item) {
    events.push({ at: new Date().toISOString(), ...item });
    if (events.length > 24) events.shift();
    const body = JSON.stringify({ version: 1, events, hostEvidence });
    writes = writes.catch(() => {}).then(async () => {
      await inspectTunnelPath(path, { allowMissing: true });
      await inspectTunnelPath(path + '.tmp', { allowMissing: true });
      await writeFile(path + '.tmp', body, { mode: 0o600 });
      await rename(path + '.tmp', path);
    });
    // Diagnostic failure must never interrupt a working MCP connection.
    void writes.catch(() => {});
  }
  return {
    received(message) {
      if (message?.id === undefined || !['string', 'number'].includes(typeof message.id)
        || typeof message.id === 'string' && message.id.length > 512 || typeof message.id === 'number' && !Number.isFinite(message.id)) return;
      if (!methods.has(message.method)) { if (typeof message.method === 'string') inflight.delete(message.id); return; }
      // A duplicate in-flight ID cannot prove which request a reply belongs to.
      if (inflight.has(message.id)) { inflight.set(message.id, null); return; }
      if (inflight.size >= 100) inflight.delete(inflight.keys().next().value);
      inflight.set(message.id, { method: message.method, startedAt: performance.now() });
      record({ kind: 'request', method: message.method });
    },
    sent(message, failed = false) {
      const request = inflight.get(message?.id);
      if (!request) return;
      const { method, startedAt } = request;
      inflight.delete(message.id);
      // These are facts about this managed pipe, not a plugin installation or
      // execution claim supplied by a model. Only a correlated, successfully
      // written final result can advance them. Failed/input-required replies
      // and catalog/health probes never count as an actual tool completion.
      const result = message.result, complete = plain(result) && !Object.hasOwn(message, 'error')
        && (result.resultType === undefined || result.resultType === 'complete');
      if (!failed && complete) {
        if (method === 'tools/list' && Array.isArray(result.tools) && result.tools.length <= 10000) {
          Object.assign(hostEvidence.discovery, { confirmed: true, lastSuccessAt: new Date().toISOString(), toolCount: result.tools.length });
        }
        if (method === 'tools/call' && Array.isArray(result.content) && (result.isError === undefined || result.isError === false)) {
          Object.assign(hostEvidence.call, { confirmed: true, lastSuccessAt: new Date().toISOString() });
        }
      }
      record({ kind: failed ? 'send-failed' : 'response', method,
        bytes: Buffer.byteLength(JSON.stringify(message)),
        elapsedMs: Math.round(Math.max(0, performance.now() - startedAt)),
        ...(method === 'tools/list' && Array.isArray(message.result?.tools)
          ? { toolCount: message.result.tools.length, hasNextCursor: Boolean(message.result.nextCursor) } : {}),
        ...(Number.isSafeInteger(message.error?.code) ? { errorCode: message.error.code } : {}) });
    },
    async close() { await writes.catch(() => {}); },
  };
}

// Decorate documented Transport methods only; messages and SDK handlers stay
// unchanged. In particular this does not filter tools or alter schemas.
export function observeMcpDiscovery(transport, reporter) {
  if (!reporter) return transport;
  const start = transport.start.bind(transport), send = transport.send.bind(transport);
  transport.start = async () => {
    const receive = transport.onmessage;
    transport.onmessage = (message, ...rest) => { reporter.received(message); return receive?.(message, ...rest); };
    return start();
  };
  transport.send = async (...args) => {
    try { const value = await send(...args); reporter.sent(args[0]); return value; }
    catch (error) { reporter.sent(args[0], true); throw error; }
  };
  return transport;
}
