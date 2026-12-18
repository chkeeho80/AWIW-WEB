import { randomUUID } from 'node:crypto';
import { lstat, readFile, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { ensureTunnelDirectory, inspectTunnelPath } from './mcp-tunnel-storage.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';

export const REMOTE_CONNECTION_EVENTS = Object.freeze([
  'start', 'ready', 'exit', 'start_failed', 'reconnect_scheduled', 'reconnect_attempt',
  'reconnect_succeeded', 'reconnect_cancelled', 'reconnect_exhausted', 'stop', 'configure', 'shutdown',
]);
export const REMOTE_CONNECTION_REASONS = Object.freeze([
  'unexpected_exit', 'manual_stop', 'settings_changed', 'shutdown', 'connected', 'transient_failure', 'retries_exhausted',
  'remote_tailscale_exited', 'remote_client_exited', 'remote_spawn_failed', 'remote_start_failed',
  'remote_oauth_failed', 'remote_close_failed', 'remote_stop_unconfirmed', 'remote_preparation_timeout',
  'remote_dns_unavailable', 'remote_https_timeout', 'remote_tunnel_timeout', 'remote_tailscale_required',
  'remote_tailscale_login_required', 'remote_tailscale_hostname_required', 'remote_tailscale_status_unavailable',
  'remote_tailscale_unsupported', 'remote_tailscale_permission_required', 'remote_tailscale_target_invalid',
  'remote_tailscale_identity_changed', 'remote_tailscale_configuration_unavailable', 'remote_tailscale_port_in_use',
  'remote_configuration_unavailable', 'remote_client_required', 'remote_restore_failed', 'remote_unsupported',
  'remote_authorization_rejected', 'remote_response_invalid', 'remote_catalog_mismatch',
]);
const events = new Set(REMOTE_CONNECTION_EVENTS), reasons = new Set(REMOTE_CONNECTION_REASONS);
const signals = new Set(['SIGTERM', 'SIGINT', 'SIGKILL', 'SIGHUP', 'SIGBREAK', 'SIGABRT', 'SIGSEGV', 'SIGILL', 'SIGFPE', 'SIGQUIT']);
const causes = new Set(['authorization_required', 'service_unavailable', 'network_error', 'process_terminated', 'unknown']);
const unavailable = 'remote_connection_log_unavailable';
const ownValue = (object, key) => {
  const descriptor = object && typeof object === 'object' && Object.getOwnPropertyDescriptor(object, key);
  return descriptor && Object.hasOwn(descriptor, 'value') ? descriptor.value : undefined;
};
// Classify explicit diagnostics only. The returned enum is the only part of
// relay output permitted in a record; arbitrary output is never persisted.
export function classifyRemoteRelayExit(value) {
  if (typeof value !== 'string') return 'unknown';
  const text = value.slice(-8192);
  if (/funnel (?:is |has )?not (?:been )?enabled|not logged in to tailscale|tailscale[^\r\n]{0,64}(?:login required|logged out)|backendstate["\s:]+needslogin/i.test(text)) return 'authorization_required';
  if (/failed to connect to (?:the )?local (?:tailscaled|tailscale service)|(?:tailscaled|tailscale service) is not running/i.test(text)) return 'service_unavailable';
  if (/network is (?:unreachable|down)|no route to host|connection reset by peer|network connection was aborted/i.test(text)) return 'network_error';
  if (/received (?:signal )?SIG(?:TERM|INT|KILL|BREAK)|terminated by (?:a )?signal|process (?:was )?terminated by (?:the )?user/i.test(text)) return 'process_terminated';
  return 'unknown';
}
function sanitize(event, fields, at) {
  if (!events.has(event)) return null;
  const entry = { at, event };
  const provider = ownValue(fields, 'provider');
  if (provider === 'quick' || provider === 'tailscale') entry.provider = provider;
  const attempt = ownValue(fields, 'attempt');
  if (Number.isSafeInteger(attempt) && attempt >= 0 && attempt <= 1000) entry.attempt = attempt;
  const delayMs = ownValue(fields, 'delayMs');
  if (Number.isSafeInteger(delayMs) && delayMs >= 0 && delayMs <= 3_600_000) entry.delayMs = delayMs;
  const exitCode = ownValue(fields, 'exitCode');
  if (exitCode === null || Number.isSafeInteger(exitCode) && exitCode >= -2_147_483_648 && exitCode <= 4_294_967_295) entry.exitCode = exitCode;
  const signal = ownValue(fields, 'signal');
  if (signal === null || signals.has(signal)) entry.signal = signal;
  const reason = ownValue(fields, 'reason');
  if (reasons.has(reason)) entry.reason = reason;
  const cause = ownValue(fields, 'cause');
  if (causes.has(cause)) entry.cause = cause;
  const expected = ownValue(fields, 'expected');
  if (typeof expected === 'boolean') entry.expected = expected;
  return entry;
}

// Connection lifecycle only: never accept raw process output, error messages,
// URLs, request arguments or OAuth data. A capped atomic JSONL file survives
// restarts without growing indefinitely or blocking connection recovery.
export function createRemoteConnectionLog({ directory, nowImpl = Date.now, maxBytes = 131_072, maxRecords = 1000 } = {}) {
  if (typeof directory !== 'string' || !Number.isSafeInteger(maxBytes) || maxBytes < 1024 || maxBytes > 1_048_576
    || !Number.isSafeInteger(maxRecords) || maxRecords < 1 || maxRecords > 5000) throw new TypeError('Use a bounded connection log.');
  const root = resolve(directory), path = join(root, 'connection-events.jsonl');
  let records = [], storageError = null;
  const encode = () => records.map(entry => JSON.stringify(entry)).join('\n') + (records.length ? '\n' : '');
  function trim() {
    if (records.length > maxRecords) records.splice(0, records.length - maxRecords);
    while (records.length && Buffer.byteLength(encode()) > maxBytes) records.shift();
  }
  let queue = (async () => {
    try {
      await inspectTunnelPath(path, { allowMissing: true });
      const stat = await lstat(path);
      if (!stat.isFile() || stat.size > maxBytes) throw new Error();
      const raw = await readFile(path, 'utf8');
      if (Buffer.byteLength(raw) > maxBytes) throw new Error();
      for (const line of raw.split('\n')) {
        if (!line) continue;
        const value = JSON.parse(line), at = ownValue(value, 'at');
        if (typeof at !== 'string' || at.length !== 24 || !Number.isFinite(Date.parse(at)) || new Date(at).toISOString() !== at) continue;
        const entry = sanitize(ownValue(value, 'event'), value, at);
        if (entry) records.push(entry);
      }
      trim();
    } catch (error) { if (error.code !== 'ENOENT') storageError = unavailable; }
  })();
  async function persist() {
    let temporary;
    try {
      await ensureTunnelDirectory(root);
      await inspectTunnelPath(path, { allowMissing: true });
      temporary = join(root, '.connection-events-' + randomUUID() + '.tmp');
      await inspectTunnelPath(temporary, { allowMissing: true });
      await writeFile(temporary, encode(), { mode: 0o600, flag: 'wx' });
      await inspectTunnelPath(path, { allowMissing: true });
      await replaceAtomicFile(temporary, path); temporary = null;
      storageError = null;
    } catch { storageError = unavailable; }
    finally { if (temporary) await unlink(temporary).catch(() => {}); }
  }
  function record(event, fields = {}) {
    let entry;
    try { entry = sanitize(event, fields, new Date(nowImpl()).toISOString()); }
    catch { return null; }
    if (!entry) return null;
    queue = queue.then(async () => { records.push(entry); trim(); await persist(); });
    return structuredClone(entry);
  }
  return {
    record,
    async snapshot() { await queue; return { records: structuredClone(records.slice(-100)), storageError }; },
    async flush() { await queue; },
  };
}
