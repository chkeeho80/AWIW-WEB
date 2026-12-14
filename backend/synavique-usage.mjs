import { spawn } from 'node:child_process';
import { StringDecoder } from 'node:string_decoder';
import {
  inspectProvider, resolveProviderCommand, subscriptionEnvironment,
  terminateProviderProcess, ProviderError,
} from './synavique-providers.mjs';

const MAX_BYTES = 512 * 1024;
const LOOKUP_TIMEOUT = 20000;
const SOURCE = 'codex-app-server';
const CLAUDE_SOURCE = 'claude-control-get-usage';
const safeId = value => typeof value === 'string' && /^[A-Za-z0-9_.:-]{1,120}$/.test(value) ? value : null;
const safeLabel = value => typeof value === 'string' ? value.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 120) : '';

function periodLabel(minutes, which) {
  if (minutes === 10080) return '주간';
  if (minutes === 1440) return '일간';
  if (minutes > 0 && minutes % 1440 === 0) return `${minutes / 1440}일`;
  if (minutes > 0 && minutes % 60 === 0) return `${minutes / 60}시간`;
  if (minutes > 0) return `${minutes}분`;
  return which === 'primary' ? '기본 창' : '추가 창';
}

function bucketLabel(id, name) {
  const label = safeLabel(name);
  if (label && label !== id) return label;
  if (id === 'codex') return 'Codex';
  return id.replace(/^codex(?=[_.:-]|$)/i, 'Codex').replace(/[_.:]+/g, ' ');
}

function normalizeRateLimits(result) {
  const nowSeconds = Date.now() / 1000;
  const map = result?.rateLimitsByLimitId;
  const hasMap = map && typeof map === 'object' && !Array.isArray(map) && Object.keys(map).length > 0;
  const snapshots = hasMap ? Object.entries(map) : result?.rateLimits && typeof result.rateLimits === 'object'
    ? [[result.rateLimits.limitId || 'codex', result.rateLimits]] : [];
  const windows = [], buckets = [], seen = new Set();
  for (const [key, snapshot] of snapshots.slice(0, 100)) {
    if (!snapshot || typeof snapshot !== 'object') continue;
    const id = safeId(snapshot.limitId) || safeId(key);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const label = bucketLabel(id, snapshot.limitName);
    const windowIds = [];
    for (const which of ['primary', 'secondary']) {
      const window = snapshot[which];
      // Absence/null is unknown, never a fabricated 0% used quota.
      if (!window || typeof window.usedPercent !== 'number' || !Number.isFinite(window.usedPercent) || window.usedPercent < 0) continue;
      const minutes = typeof window.windowDurationMins === 'number' && Number.isFinite(window.windowDurationMins) && window.windowDurationMins > 0 ? window.windowDurationMins : null;
      const resetsAt = typeof window.resetsAt === 'number' && Number.isFinite(window.resetsAt) && window.resetsAt > 0 ? window.resetsAt : null;
      // A native snapshot can outlive its quota window. Do not present that
      // expired snapshot as the account's current percentage after reset.
      if (resetsAt !== null && resetsAt <= nowSeconds) continue;
      const windowId = `${id}:${which}`;
      windows.push({
        id: windowId, label: `${label} · ${periodLabel(minutes, which)}`,
        usedPercent: window.usedPercent,
        remainingPercent: Math.max(0, Math.min(100, 100 - window.usedPercent)),
        windowMinutes: minutes, resetsAt,
      });
      windowIds.push(windowId);
    }
    buckets.push({ id, label, windowIds });
  }
  return { windows, buckets };
}

function normalizeClaudeUsage(result) {
  const nowSeconds = Date.now() / 1000;
  const rates = result?.rate_limits;
  const windows = [], buckets = [];
  if (!rates || typeof rates !== 'object' || Array.isArray(rates)) return { windows, buckets };
  const known = {
    five_hour: { label: 'Claude', minutes: 300 },
    seven_day: { label: 'Claude 전체', minutes: 10080 },
    seven_day_opus: { label: 'Claude Opus', minutes: 10080 },
    seven_day_sonnet: { label: 'Claude Sonnet', minutes: 10080 },
  };
  for (const [key, window] of Object.entries(rates).slice(0, 100)) {
    if (!safeId(key) || !window || typeof window !== 'object') continue;
    const percent = window.utilization;
    if (typeof percent !== 'number' || !Number.isFinite(percent) || percent < 0) continue;
    const info = known[key] || { label: `Claude ${key.replace(/_/g, ' ')}`, minutes: null };
    const timestamp = typeof window.resets_at === 'string' ? Date.parse(window.resets_at) : NaN;
    if (Number.isFinite(timestamp) && timestamp / 1000 <= nowSeconds) continue;
    const id = `claude:${key}`;
    windows.push({ id, label: `${info.label} · ${periodLabel(info.minutes, 'primary')}`, usedPercent: percent,
      remainingPercent: Math.max(0, Math.min(100, 100 - percent)), windowMinutes: info.minutes,
      resetsAt: Number.isFinite(timestamp) ? timestamp / 1000 : null });
    buckets.push({ id: key, label: info.label, windowIds: [id] });
  }
  return { windows, buckets };
}

/** Read-only account metadata. This protocol never sends a thread or turn. */
function readRateLimits(provider, spec, { cwd, signal }) {
  if (signal?.aborted) return Promise.reject(new ProviderError('CANCELLED', 'Usage lookup was cancelled.'));
  return new Promise((resolve, reject) => {
    let child;
    try {
      const args = provider === 'codex'
        ? ['-c', 'model_provider="openai"', '-c', 'forced_login_method="chatgpt"', 'app-server', '--listen', 'stdio://']
        : ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose',
          '--permission-mode', 'plan', '--tools', '', '--strict-mcp-config', '--mcp-config', '{"mcpServers":{}}',
          '--settings', '{"disableAllHooks":true}', '--no-session-persistence'];
      child = spawn(spec.executable, [...spec.prefix, ...args], {
        cwd, env: subscriptionEnvironment(), shell: false, windowsHide: true,
        detached: process.platform !== 'win32', stdio: ['pipe', 'pipe', 'pipe'],
      });
    } catch { reject(new ProviderError('USAGE_START_FAILED', 'Could not start the native CLI usage lookup.')); return; }
    const decoder = new StringDecoder('utf8');
    let pending = '', bytes = 0, result, failure, completed = false, closed = false, shutdownTimer;
    const finish = err => {
      if (completed) return;
      completed = true; failure = err;
      child.stdin.end();
      if (err) terminateProviderProcess(child);
      else shutdownTimer = setTimeout(() => terminateProviderProcess(child), 100);
    };
    const abort = () => finish(new ProviderError('CANCELLED', 'Usage lookup was cancelled.'));
    const timer = setTimeout(() => finish(new ProviderError('USAGE_TIMEOUT', 'The native CLI usage lookup did not respond in time.')), LOOKUP_TIMEOUT);
    const send = message => { if (!completed && !child.stdin.destroyed) child.stdin.write(JSON.stringify(message) + '\n'); };
    const message = data => {
      if (completed || !data || typeof data !== 'object') return;
      if (provider === 'claude') {
        if (data.type !== 'control_response') return;
        const response = data.response;
        if (response?.request_id === 'synavique-usage-initialize') {
          if (response.subtype !== 'success') { finish(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI could not initialize usage lookup.')); return; }
          send({ type: 'control_request', request_id: 'synavique-rate-limits', request: { subtype: 'get_usage', skip_behaviors: true } });
        }
        if (response?.request_id === 'synavique-rate-limits') {
          if (response.subtype !== 'success') { finish(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI could not read subscription usage.')); return; }
          result = normalizeClaudeUsage(response.response);
          finish();
        }
        return;
      }
      if (data.id === 'synavique-usage-initialize') {
        if (data.error) { finish(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI could not initialize usage lookup.')); return; }
        send({ method: 'initialized' });
        send({ id: 'synavique-rate-limits', method: 'account/rateLimits/read' });
      }
      if (data.id === 'synavique-rate-limits') {
        if (data.error) {
          finish(new ProviderError(data.error.code === 401 ? 'USAGE_AUTH_REQUIRED' : 'USAGE_UNAVAILABLE', 'The native CLI could not read subscription usage.'));
          return;
        }
        result = normalizeRateLimits(data.result);
        finish();
      }
    };
    child.stdout.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) { finish(new ProviderError('USAGE_OUTPUT_LIMIT', 'The native CLI usage response exceeded the allowed size.')); return; }
      pending += decoder.write(chunk);
      let end;
      while ((end = pending.indexOf('\n')) >= 0) {
        const line = pending.slice(0, end); pending = pending.slice(end + 1);
        let data; try { data = JSON.parse(line); } catch { continue; }
        message(data);
      }
    });
    child.stderr.on('data', chunk => {
      bytes += chunk.length;
      if (bytes > MAX_BYTES) finish(new ProviderError('USAGE_OUTPUT_LIMIT', 'The native CLI usage response exceeded the allowed size.'));
      // Do not retain or expose native CLI diagnostics/account information.
    });
    child.stdin.on('error', () => {});
    const cleanup = () => { clearTimeout(timer); clearTimeout(shutdownTimer); signal?.removeEventListener('abort', abort); };
    child.on('error', () => { if (closed) return; closed = true; cleanup(); reject(new ProviderError('USAGE_START_FAILED', 'Could not start the native CLI usage lookup.')); });
    child.on('close', () => {
      if (closed) return; closed = true; cleanup();
      if (failure) reject(failure);
      else if (result) resolve(result);
      else reject(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI returned no subscription usage data.'));
    });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) { abort(); return; }
    if (provider === 'codex') send({ id: 'synavique-usage-initialize', method: 'initialize', params: { clientInfo: { name: 'synavique_usage', title: 'Synavique usage lookup', version: '1.0.0' } } });
    else send({ type: 'control_request', request_id: 'synavique-usage-initialize', request: { subtype: 'initialize', hooks: {}, sdkMcpServers: [] } });
  });
}

export async function inspectProviderUsage(provider, { command, cwd, signal } = {}) {
  const checkedAt = new Date().toISOString();
  const base = { provider, status: 'unavailable', windows: [], checkedAt, message: '', source: provider === 'codex' ? SOURCE : provider === 'claude' ? CLAUDE_SOURCE : 'unavailable' };
  if (!['codex', 'claude', 'grok', 'gemini'].includes(provider)) return { ...base, message: 'Subscription usage lookup is not supported for this provider.' };
  if (signal?.aborted) return { ...base, status: 'error', message: 'Usage lookup was cancelled.' };
  const auth = await inspectProvider(provider, { command, cwd, signal });
  if (signal?.aborted) return { ...base, status: 'error', message: 'Usage lookup was cancelled.' };
  if (!auth.installed) return { ...base, message: 'The native AI CLI is not installed.' };
  if (!auth.authenticated || auth.authMode !== 'subscription') return { ...base, status: 'auth_required', message: 'A native CLI subscription login is required to read usage. API authentication is not used.' };
  // Antigravity 1.1.11+ answers read-only slash commands in print mode
  // without an agent turn. Older builds would send "/usage" to the model as a
  // prompt and spend quota, so they keep the "check in the CLI" note.
  if (provider === 'gemini') {
    if (!versionAtLeast(auth.version, [1, 1, 11])) return { ...base, source: 'antigravity-print-usage', reason: 'interactive_only',
      message: 'This Antigravity CLI is too old to report usage outside its /usage panel. Update the CLI; no remaining percentage was returned.' };
    try {
      const result = normalizeGeminiUsage(await readGeminiUsage(resolveProviderCommand(provider, command), { cwd, signal }));
      if (!result.windows.length) return { ...base, source: 'antigravity-print-usage', buckets: result.buckets, checkedAt: new Date().toISOString(), message: 'The native CLI usage lookup succeeded, but the service did not return percentage-based quota windows at this time.' };
      return { ...base, ...result, source: 'antigravity-print-usage', checkedAt: new Date().toISOString(), status: 'ready', message: 'Current account-wide subscription usage reported by the native CLI; it includes usage from other provider surfaces.' };
    } catch (err) {
      return { ...base, source: 'antigravity-print-usage', status: 'error', message: err instanceof ProviderError ? err.message : 'The native CLI usage lookup failed.' };
    }
  }
  if (provider === 'grok') {
    try {
      const interactive = await grokUsageIsInteractive(resolveProviderCommand(provider, command), { cwd, signal });
      return { ...base, source: 'grok-cli-usage', reason: interactive ? 'interactive_only' : 'unrecognized_response',
        message: interactive ? 'The installed Grok CLI says this plan is not supported by usage --json. Use /usage inside the official CLI; no remaining percentage was returned.' : 'The native Grok usage response did not provide a supported quota export. No percentage is inferred.' };
    } catch {
      return { ...base, source: 'grok-cli-usage', status: 'error', message: 'The native Grok usage lookup could not complete. No account usage is inferred.' };
    }
  }
  try {
    const spec = resolveProviderCommand(provider, command);
    const result = await readRateLimits(provider, spec, { cwd, signal });
    if (!result.windows.length) return { ...base, checkedAt: new Date().toISOString(), buckets: result.buckets, message: 'The native CLI usage lookup succeeded, but the service did not return percentage-based quota windows at this time.' };
    return { ...base, ...result, checkedAt: new Date().toISOString(), status: 'ready', message: 'Current account-wide subscription usage reported by the native CLI; it includes usage from other provider surfaces.' };
  } catch (err) {
    return { ...base, status: err?.code === 'USAGE_AUTH_REQUIRED' ? 'auth_required' : 'error', message: err instanceof ProviderError ? err.message : 'The native CLI usage lookup failed.' };
  }
}

export function versionAtLeast(version, minimum) {
  const parts = String(version || '').match(/^(\d+)\.(\d+)\.(\d+)/)?.slice(1).map(Number);
  if (!parts) return false;
  for (let i = 0; i < 3; i++) if (parts[i] !== minimum[i]) return parts[i] > minimum[i];
  return true;
}

const GEMINI_WINDOWS = { weekly: { label: '주간', minutes: 10080 }, '5h': { label: '5시간', minutes: 300 } };
function geminiGroupLabel(name) {
  const label = safeLabel(name);
  if (/^gemini models?$/i.test(label)) return 'Gemini';
  if (/^claude and gpt models?$/i.test(label)) return 'Claude·GPT';
  return label.replace(/\s+models?$/i, '') || 'Gemini';
}

/** `agy -p /usage --output-format json`: groups of models sharing a weekly and a 5-hour limit. */
export function normalizeGeminiUsage(payload) {
  const nowSeconds = Date.now() / 1000;
  const groups = payload?.command?.name === 'usage' && Array.isArray(payload.command.data?.groups) ? payload.command.data.groups : [];
  const windows = [], buckets = [], seen = new Set();
  for (const group of groups.slice(0, 20)) {
    if (!group || typeof group !== 'object' || !Array.isArray(group.buckets)) continue;
    const label = geminiGroupLabel(group.name);
    const groupId = safeId(label.toLowerCase().replace(/[^a-z0-9]+/g, '-')) || 'gemini';
    const windowIds = [];
    for (const bucket of group.buckets.slice(0, 20)) {
      const fraction = bucket?.remaining_fraction;
      if (typeof fraction !== 'number' || !Number.isFinite(fraction) || fraction < 0) continue;
      const id = safeId(bucket.id) || `${groupId}:${safeId(bucket.window) || windowIds.length}`;
      if (seen.has(id)) continue;
      const info = GEMINI_WINDOWS[bucket.window] || { label: safeLabel(bucket.name) || '기본 창', minutes: null };
      const timestamp = typeof bucket.reset_time === 'string' ? Date.parse(bucket.reset_time) : NaN;
      if (Number.isFinite(timestamp) && timestamp / 1000 <= nowSeconds) continue;
      seen.add(id);
      const remaining = Math.max(0, Math.min(100, fraction * 100));
      windows.push({ id, label: `${label} · ${info.label}`, usedPercent: 100 - remaining, remainingPercent: remaining,
        windowMinutes: info.minutes, resetsAt: Number.isFinite(timestamp) ? timestamp / 1000 : null });
      windowIds.push(id);
    }
    if (windowIds.length) buckets.push({ id: groupId, label, windowIds });
  }
  return { windows, buckets };
}

function readGeminiUsage(spec, { cwd, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new ProviderError('CANCELLED', 'Usage lookup was cancelled.')); return; }
    let child;
    try {
      child = spawn(spec.executable, [...spec.prefix, '-p', '/usage', '--output-format', 'json'], { cwd, env: subscriptionEnvironment(), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch { reject(new ProviderError('USAGE_START_FAILED', 'Could not start the native CLI usage lookup.')); return; }
    let output = '', bytes = 0, finished = false;
    const finish = (error, value) => { if (finished) return; finished = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); terminateProviderProcess(child); if (error) reject(error); else resolve(value); };
    const abort = () => finish(new ProviderError('CANCELLED', 'Usage lookup was cancelled.'));
    const timer = setTimeout(() => finish(new ProviderError('USAGE_TIMEOUT', 'The native CLI usage lookup did not respond in time.')), LOOKUP_TIMEOUT); timer.unref?.();
    child.stdout.on('data', data => { bytes += data.length; if (bytes > MAX_BYTES) finish(new ProviderError('USAGE_OUTPUT_LIMIT', 'The native CLI usage response exceeded the allowed size.')); else output += data.toString('utf8'); });
    child.stderr.on('data', data => { bytes += data.length; if (bytes > MAX_BYTES) finish(new ProviderError('USAGE_OUTPUT_LIMIT', 'The native CLI usage response exceeded the allowed size.')); });
    child.once('error', () => finish(new ProviderError('USAGE_START_FAILED', 'Could not start the native CLI usage lookup.')));
    child.once('close', () => {
      let payload; try { payload = JSON.parse(output.trim()); } catch { finish(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI returned no subscription usage data.')); return; }
      // A slash command answered by the CLI itself: no agent turn was spent.
      if (payload?.status !== 'SUCCESS' || payload.command?.name !== 'usage' || payload.num_turns) finish(new ProviderError('USAGE_UNAVAILABLE', 'The native CLI did not answer /usage as a usage report.'));
      else finish(null, payload);
    });
    signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
  });
}

function grokUsageIsInteractive(spec, { cwd, signal }) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) { reject(new Error('Cancelled')); return; }
    const child = spawn(spec.executable, [...spec.prefix, 'usage', '--json'], { cwd, env: subscriptionEnvironment(), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '', bytes = 0, finished = false;
    const finish = (error, value) => { if (finished) return; finished = true; clearTimeout(timer); signal?.removeEventListener('abort', abort); terminateProviderProcess(child); if (error) reject(error); else resolve(value); };
    const abort = () => finish(new Error('Cancelled'));
    const timer = setTimeout(() => finish(new Error('Timeout')), LOOKUP_TIMEOUT); timer.unref?.();
    const read = data => { bytes += data.length; if (bytes > MAX_BYTES) finish(new Error('Output limit')); else output += data.toString('utf8'); };
    child.stdout.on('data', read); child.stderr.on('data', read);
    child.once('error', () => finish(new Error('CLI unavailable')));
    child.once('close', code => {
      if (/can't show your plan.s usage here yet|run \/usage inside grok instead/i.test(output)) finish(null, true);
      else if (code === 0) finish(null, false);
      else finish(new Error('Usage unavailable'));
    });
    signal?.addEventListener('abort', abort, { once: true }); if (signal?.aborted) abort();
  });
}
