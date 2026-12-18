import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { createServer } from 'node:http';
import { isIP } from 'node:net';
import { dirname, join, resolve } from 'node:path';
import { readFile, writeFile } from 'node:fs/promises';
import { toNodeHandler } from '@modelcontextprotocol/node';
import { validateHostHeader } from '@modelcontextprotocol/server';
import { createRemotePlanningMcp } from '../mcp/remote-http.mjs';
import { createRemoteMcpOAuth, forgetRemoteMcpOAuthPersistence, remoteMcpOAuthPersistenceStatus } from './remote-mcp-oauth.mjs';
import { createTailscaleFunnel, tailscaleSetupUrl } from './tailscale-funnel.mjs';
import { IMAGE_CREATE_PROFILE, IMAGE_CREATE_TOOLS, PLANNING_READONLY_PROFILE, PLANNING_READONLY_TOOLS } from '../mcp/profiles.mjs';
import { createMcpTunnelClient } from './mcp-tunnel-client.mjs';
import { ensureTunnelDirectory, inspectTunnelPath } from './mcp-tunnel-storage.mjs';
import { classifyRemoteRelayExit, createRemoteConnectionLog } from './remote-connection-log.mjs';

import { CREATIVE_CAPABILITY, APP_CAPABILITY, expandMcpCapabilities, normalizeMcpCapabilities, scopesForCapabilities } from '../mcp/capabilities.mjs';
import { partnerToolCount, capabilityCatalog } from '../mcp/permission-catalog.mjs';
import { fail as appFail } from './app-error.mjs';
import { replaceAtomicFile } from './atomic-file-replace.mjs';
const fail = (statusCode, code, message) => appFail(statusCode, message, code);
const PREFIX = '/api/ai-connections/remote';
const quickUrl = /https:\/\/[a-z0-9]+(?:-[a-z0-9]+)*\.trycloudflare\.com(?=[\s/"']|$)/;
const osKeys = new Set(['SYSTEMROOT', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PROGRAMDATA', 'COMSPEC']);
const retryableFailures = new Set(['remote_tailscale_exited', 'remote_spawn_failed', 'remote_tailscale_status_unavailable',
  'remote_tunnel_timeout', 'remote_dns_unavailable', 'remote_https_timeout', 'remote_preparation_timeout']);
const emptyPreparation = () => ({ stage: 'idle', startedAt: null, stageStartedAt: null, deadlineAt: null,
  tunnelConnectedAt: null, dnsReadyAt: null, httpsReadyAt: null, dnsCheckedAt: null, dnsReason: null,
  httpsCheckedAt: null, httpsReason: null, failedStage: null });
function abortable(operation, signal) {
  return new Promise((resolveCall, reject) => {
    const abort = () => reject(signal.reason || new Error('Readiness check cancelled'));
    if (signal.aborted) { abort(); return; }
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve().then(operation).then(resolveCall, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
export function remoteTunnelEnvironment(parent = process.env) {
  return Object.fromEntries(Object.entries(parent).filter(([name]) => osKeys.has(name.toUpperCase())));
}
function bodyFields(body, allowed = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).some(name => typeof name !== 'string' || !allowed.includes(name)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(body, name), 'value'))) throw fail(400, 'remote_invalid_body', 'Use the remote connection controls in AWIW.');
}

// This is a separate, opt-in MCP listener. AWIW's app/REST port is never
// published. The verified shared runtime supplies cloudflared, not OpenAI keys.
export function createRemoteAiConnections({ dataDir, getBaseUrl, platform = process.platform, arch = process.arch,
  clientFactory = createMcpTunnelClient, transportFactory = createRemotePlanningMcp, oauthFactory = createRemoteMcpOAuth, spawnImpl = spawn,
  tailscaleFactory = createTailscaleFunnel, forgetOAuthPersistence = forgetRemoteMcpOAuthPersistence,
  oauthPersistenceStatus = remoteMcpOAuthPersistenceStatus,
  onToolCall,
  fetchImpl = fetch, lookupImpl = lookup, createToken = () => randomBytes(32).toString('base64url'), probeDelayMs = 2000,
  stageTimeouts = {}, startTimeoutMs, dnsLookupTimeoutMs = 8000, nowImpl = Date.now, stopTimeoutMs = 10000,
  reconnectDelaysMs = [5000, 15000, 30000, 60000, 120000], reconnectStableMs = 60000 } = {}) {
  if (!Array.isArray(reconnectDelaysMs) || reconnectDelaysMs.length > 10
    || reconnectDelaysMs.some(value => !Number.isSafeInteger(value) || value < 1 || value > 300000)
    || !Number.isSafeInteger(reconnectStableMs) || reconnectStableMs < 1) throw new TypeError('Use bounded reconnect timing.');
  const directory = resolve(dataDir, 'ai-connections', 'remote');
  const eventLog = createRemoteConnectionLog({ directory, nowImpl });
  const client = clientFactory({ directory: resolve(dataDir, 'ai-connections', 'openai'), platform, arch });
  const tailscale = tailscaleFactory({ platform, spawnImpl });
  const settingsPath = join(directory, 'config.json'), oauthDirectory = join(directory, 'oauth');
  let configuration = { provider: 'quick', rememberApproval: false, autoStart: false, allowImageGeneration: false }, configurationError = null, configuring = false;
  let lastTailscale = { installed: false, loggedIn: false, hostname: null, ready: false, checkedAt: null, lastError: null }, setupUrl = null;
  const loading = (async () => {
    try {
      await inspectTunnelPath(settingsPath, { allowMissing: true });
      const raw = await readFile(settingsPath, 'utf8');
      if (raw.length > 2048) throw new Error();
      const stored = JSON.parse(raw);
      if (stored.version !== 1 || !['quick', 'tailscale'].includes(stored.provider)
        || typeof stored.rememberApproval !== 'boolean' || typeof stored.autoStart !== 'boolean'
        || stored.provider === 'quick' && (stored.rememberApproval || stored.autoStart)
        || stored.autoStart && !stored.rememberApproval
        || Object.hasOwn(stored, 'allowImageGeneration') && typeof stored.allowImageGeneration !== 'boolean'
        || Object.keys(stored).some(key => !['version', 'provider', 'rememberApproval', 'autoStart', 'allowImageGeneration', 'toolCapabilities'].includes(key))) throw new Error();
      configuration = { provider: stored.provider, rememberApproval: stored.rememberApproval, autoStart: stored.autoStart,
        allowImageGeneration: stored.allowImageGeneration === true, ...(Object.hasOwn(stored,'toolCapabilities') ? {toolCapabilities:normalizeMcpCapabilities(stored.toolCapabilities)} : {}) };
      if (configuration.toolCapabilities) configuration.allowImageGeneration=expandMcpCapabilities(configuration.toolCapabilities).includes('image-create');
    } catch (error) {
      if (error.code !== 'ENOENT') configurationError = { code: 'remote_configuration_unavailable', message: 'The saved remote connection settings are unavailable or invalid. Other connections are unchanged.' };
    }
  })();
  const supported = platform === 'win32' && arch === 'x64';
  let closed = false, installing = null, progress = null, preparing = null, stopping = null, owned = null, token = '', listener = null, protocol = null;
  let timer = null, deadline = null, probeController = null, probePromise = null, listenerClosing = null;
  let oauth = null, oauthPreparing = null;
  let desiredRunning = false, recoveryEpoch = 0, recoveryTimer = null, recoveryTask = null;
  let recoveryAttempt = 0, recoveryOrigin = null, nextAttemptAt = null, exhausted = false, readySince = null;
  let stopReason = null;
  const runtime = { state: 'stopped', pid: null, url: null, lastError: null, checkedAt: null, relayConnected: false, preparation: emptyPreparation() };
  const budgets = { tunnel: 60000, dns: 300000, https: 60000, ...stageTimeouts };
  const overallBudget = startTimeoutMs ?? 420000;
  const stageDeadlines = new Map();
  let startedMs = null, finishedMs = null;
  const isoNow = () => new Date(nowImpl()).toISOString();
  const isStarting = child => owned === child && runtime.state === 'starting' && !closed;
  const assertOpen = () => { if (closed) throw fail(503, 'remote_closed', 'The connection service is closing.'); };
  const assertIdle = () => { if (owned || preparing || stopping || installing || listenerClosing || configuring) throw fail(409, 'remote_busy', 'Finish or stop the current remote connection first.'); };
  const selectedCapabilities = () => configuration.toolCapabilities ?? (configuration.allowImageGeneration ? ['image-create'] : []);
  const partnerConfigured = () => Array.isArray(configuration.toolCapabilities);
  const creationEndpointEnabled = () => partnerConfigured() || configuration.allowImageGeneration;
  const canRecover = () => !closed && desiredRunning && !configurationError && configuration.provider === 'tailscale'
    && configuration.rememberApproval && configuration.autoStart;
  function cancelRecovery(reason, disable = true) {
    const pending = Boolean(recoveryTimer || recoveryTask || nextAttemptAt);
    recoveryEpoch++; clearTimeout(recoveryTimer); recoveryTimer = null; nextAttemptAt = null;
    if (disable) desiredRunning = false;
    if (pending) eventLog.record('reconnect_cancelled', { provider: configuration.provider, attempt: recoveryAttempt, reason });
    recoveryAttempt = 0; recoveryOrigin = null; exhausted = false;
  }
  function scheduleRecovery(reason, epoch) {
    if (epoch !== recoveryEpoch || !canRecover() || !recoveryOrigin || !retryableFailures.has(reason)
      || recoveryTimer || runtime.preparation.httpsReason === 'catalog_mismatch') return;
    if (recoveryAttempt >= reconnectDelaysMs.length) {
      exhausted = true;
      eventLog.record('reconnect_exhausted', { provider: 'tailscale', attempt: recoveryAttempt, reason: 'retries_exhausted' });
      return;
    }
    const delayMs = reconnectDelaysMs[recoveryAttempt++];
    nextAttemptAt = new Date(nowImpl() + delayMs).toISOString();
    eventLog.record('reconnect_scheduled', { provider: 'tailscale', attempt: recoveryAttempt, reason, delayMs });
    recoveryTimer = setTimeout(() => {
      recoveryTimer = null; nextAttemptAt = null;
      const task = (async () => {
        // Never overlap listeners, OAuth storage writers or a still-opening child.
        await preparing?.promise;
        await listenerClosing;
        if (epoch !== recoveryEpoch || !canRecover()) return;
        eventLog.record('reconnect_attempt', { provider: 'tailscale', attempt: recoveryAttempt });
        await start({ allowPublicAccess: true }, { epoch });
      })().catch(() => {
        if (epoch !== recoveryEpoch || !canRecover()) return;
        eventLog.record('start_failed', { provider: 'tailscale', attempt: recoveryAttempt, reason: 'remote_close_failed' });
      }).finally(() => { if (recoveryTask === task) recoveryTask = null; });
      recoveryTask = task;
    }, delayMs);
    recoveryTimer.unref?.();
  }
  async function snapshot() {
    await loading;
    lastTailscale = await tailscale.status();
    const publicUrl = configuration.provider === 'tailscale' && lastTailscale.hostname ? 'https://' + lastTailscale.hostname + '/mcp' : null;
    const imageUrl = creationEndpointEnabled() && (publicUrl || runtime.url)
      ? new URL('/mcp-image', publicUrl || runtime.url).href : null;
    let storage = { saved: false, storage: 'none' };
    try { storage = oauth?.storageStatus ? await oauth.storageStatus() : await oauthPersistenceStatus({ directory: oauthDirectory }); }
    catch { storage = { saved: false, storage: 'none', error: 'remote_oauth_storage_unavailable' }; }
    const clientStatus = await client.status();
    const pending = oauth ? await oauth.pending() : [];
    const diagnostics = await eventLog.snapshot();
    // All asynchronous reads finish before projecting live authorization and
    // call evidence, so Stop cannot leave an old confirmation in a late reply.
    const requestError = oauth?.diagnostic?.();
    const lastRegistration = oauth?.registrationDiagnostic?.();
    const requestDiagnostics = protocol?.diagnostic?.();
    const approvals = oauth?.approvalStatus?.();
    const approval = creationEndpointEnabled() ? approvals?.app : approvals?.planning;
    const observed = requestDiagnostics?.serviceEvidence?.[creationEndpointEnabled() ? '/mcp-image' : '/mcp'];
    const serviceEvidence = Object.fromEntries(['claude', 'grok', 'gemini'].map(provider => [provider, {
      approval: { confirmed: runtime.state === 'ready' && (approval?.byProvider?.[provider] || 0) > 0,
        checkedAt: isoNow(), pendingCount: approval?.pendingByProvider?.[provider] || 0 },
      discovery: runtime.state === 'ready' && observed?.[provider]?.discovery || { confirmed: false, lastSuccessAt: null, toolCount: null },
      call: runtime.state === 'ready' && observed?.[provider]?.call || { confirmed: false, lastSuccessAt: null },
    }]));
    return { supported, profile: PLANNING_READONLY_PROFILE, toolCount: PLANNING_READONLY_TOOLS.length,
      configuration: { ...configuration, publicUrl, imageUrl },
      toolPermissions: { configured: partnerConfigured(), selected: selectedCapabilities(), available: capabilityCatalog(), profile:'partner',toolCount:partnerToolCount(selectedCapabilities()),url:imageUrl }, tailscale: { ...lastTailscale, setupUrl },
      imageGeneration: { enabled: configuration.allowImageGeneration, profile: IMAGE_CREATE_PROFILE,
        toolCount: IMAGE_CREATE_TOOLS.length, url: imageUrl },
      client: { ...clientStatus, installing: Boolean(installing), progress },
      runtime: { ...runtime, recovery: { enabled: canRecover(), pending: Boolean(recoveryTimer || recoveryTask),
        attempt: recoveryAttempt, maxAttempts: reconnectDelaysMs.length, nextAttemptAt, exhausted },
      lastError: runtime.lastError || configurationError, preparation: { ...runtime.preparation,
        elapsedMs: startedMs === null ? runtime.preparation.elapsedMs || 0 : Math.max(0, (finishedMs ?? nowImpl()) - startedMs) } }, authentication: 'oauth', credential: { available: false },
      oauth: { pending: runtime.state === 'ready' ? pending : [], approvedCount: oauth?.approvedCount() || 0,
        imageApprovedCount: oauth?.imageApprovedCount?.() || 0, partnerApprovedCount: oauth?.partnerApprovedCount?.() || 0,
        ...(requestError ? { lastRequestError: requestError } : {}),
        ...(lastRegistration ? { lastRegistration } : {}),
        storage },
      ...(requestDiagnostics ? { requestDiagnostics } : {}),
      diagnostics,
      serviceEvidence,
      limitations: { temporaryUrl: configuration.provider === 'quick', headerAuthRequired: false,
        reauthorizeAfterRestart: configuration.provider !== 'tailscale' || !configuration.rememberApproval } };
  }
  function cancelProbe() {
    clearTimeout(timer); clearTimeout(deadline); timer = null; deadline = null;
    probeController?.abort();
  }
  function setStage(stage) {
    if (runtime.preparation.stage === stage) return;
    runtime.preparation.stage = stage; runtime.preparation.stageStartedAt = isoNow();
    if (Object.hasOwn(budgets, stage)) {
      if (!stageDeadlines.has(stage)) stageDeadlines.set(stage, nowImpl() + budgets[stage]);
      runtime.preparation.deadlineAt = new Date(Math.min(stageDeadlines.get(stage), startedMs + overallBudget)).toISOString();
    } else runtime.preparation.deadlineAt = null;
  }
  function markError() {
    if (['tunnel', 'dns', 'https'].includes(runtime.preparation.stage)) runtime.preparation.failedStage = runtime.preparation.stage;
    finishedMs = nowImpl();
    setStage('error');
  }
  function armDeadline(child) {
    clearTimeout(deadline); deadline = null;
    if (!isStarting(child)) return;
    const expires = Math.min(stageDeadlines.get(runtime.preparation.stage) ?? Infinity, startedMs + overallBudget);
    const expire = () => {
      if (!isStarting(child)) return;
      const stage = runtime.preparation.stage;
      const overallExpired = nowImpl() >= startedMs + overallBudget;
      runtime.lastError = overallExpired
        ? { code: 'remote_preparation_timeout', message: 'The remote connection did not finish preparing within its time limit. The failed connection has been stopped.' }
        : stage === 'dns'
          ? { code: 'remote_dns_unavailable', message: 'The temporary hostname did not become available through this PC\'s DNS within the waiting period. The failed connection has been stopped.' }
          : stage === 'https'
            ? { code: 'remote_https_timeout', message: 'The authenticated HTTPS check did not finish within the waiting period. The failed connection has been stopped.' }
            : { code: 'remote_tunnel_timeout', message: 'The relay did not confirm its connection within the waiting period. The failed connection has been stopped.' };
      stopAfterFailure();
    };
    if (expires <= nowImpl()) { expire(); return; }
    deadline = setTimeout(expire, expires - nowImpl()); deadline.unref?.();
  }
  function scheduleProbe(child, delay = probeDelayMs) {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void probe(child); }, delay);
  }
  function closeListener() {
    if (listenerClosing) return listenerClosing;
    const current = listener, currentProtocol = protocol; listener = null; protocol = null;
    const operation = (async () => {
      try {
        // Each boundary must be revoked even if a different cleanup rejects.
        const results = await Promise.allSettled([
          Promise.resolve().then(() => currentProtocol?.close()),
          (async () => {
            await oauthPreparing?.catch(() => {});
            const currentOAuth = oauth; oauth = null;
            await currentOAuth?.close();
          })(),
        ]);
        if (results.some(result => result.status === 'rejected')) throw fail(503, 'remote_close_failed', 'The MCP connection could not be fully closed. Retry Stop.');
      }
      finally { if (current) { const done = new Promise(resolveDone => current.close(resolveDone)); current.closeAllConnections(); await done; } }
    })().finally(() => { if (listenerClosing === operation) listenerClosing = null; });
    listenerClosing = operation; return operation;
  }
  function stopAfterFailure() {
    const epoch = recoveryEpoch, automatic = preparing?.automatic === true || recoveryAttempt > 0;
    const failure = runtime.lastError;
    const failed = { ...runtime.preparation, failedStage: runtime.preparation.failedStage || runtime.preparation.stage,
      elapsedMs: startedMs === null ? 0 : Math.max(0, nowImpl() - startedMs) };
    eventLog.record('start_failed', { provider: configuration.provider, attempt: recoveryAttempt, reason: failure?.code });
    void stop({ preserveRecovery: true }).then(() => {
      if (epoch !== recoveryEpoch || closed || !desiredRunning) return;
      runtime.state = 'error'; runtime.preparation = { ...failed, stage: 'error', stageStartedAt: isoNow(), deadlineAt: null };
      runtime.lastError = failure;
      if (automatic) scheduleRecovery(failure?.code, epoch);
    }).catch(() => {
      if (epoch !== recoveryEpoch || closed || !desiredRunning) return;
      runtime.state = 'error'; runtime.preparation = { ...failed, stage: 'error', stageStartedAt: isoNow(), deadlineAt: null };
      runtime.lastError = { code: 'remote_stop_unconfirmed', message: 'The remote relay has not confirmed exit. Retry Stop.' };
    });
  }
  async function probe(child) {
    if (!isStarting(child) || !runtime.url || !runtime.relayConnected || !oauth || probePromise) return;
    if (runtime.preparation.stage === 'tunnel') setStage('dns');
    armDeadline(child);
    if (!isStarting(child)) return;
    const controller = new AbortController(); probeController = controller;
    const run = (async () => {
      if (runtime.preparation.stage === 'dns') {
        runtime.preparation.dnsReason = 'checking';
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(dnsLookupTimeoutMs)]);
        const addresses = await abortable(() => lookupImpl(new URL(runtime.url).hostname, { all: true }), signal);
        if (!isStarting(child) || controller.signal.aborted) return;
        runtime.preparation.dnsCheckedAt = isoNow();
        if (!Array.isArray(addresses) || !addresses.some(item => isIP(item?.address))) throw new Error('DNS unavailable');
        runtime.preparation.dnsReason = 'resolved'; runtime.preparation.dnsReadyAt = isoNow();
        setStage('https'); armDeadline(child); scheduleProbe(child, 0);
        return;
      }
      runtime.preparation.httpsReason = 'checking';
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(8000)]);
      await abortable(async () => {
        const response = await fetchImpl(runtime.url, { method: 'POST', redirect: 'error', signal,
          headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token, 'MCP-Protocol-Version': '2025-11-25' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 'awiw-remote-check', method: 'tools/list', params: {} }) });
        if ([401, 403].includes(response.status)) throw Object.assign(new Error('Authorization rejected'), { code: 'REMOTE_AUTHORIZATION_REJECTED' });
        if (!response.ok) {
          if (response.status < 500 && ![408, 429].includes(response.status)) throw Object.assign(new Error('Invalid response'), { code: 'REMOTE_RESPONSE_INVALID' });
          throw new Error('Unavailable');
        }
        if (!response.headers.get('content-type')?.includes('application/json')) throw Object.assign(new Error('Invalid response'), { code: 'REMOTE_RESPONSE_INVALID' });
        let raw = '', bytes = 0;
        for await (const chunk of response.body) {
          bytes += chunk.length; if (bytes > 1_000_000) throw Object.assign(new Error('Oversized'), { code: 'REMOTE_RESPONSE_INVALID' });
          raw += Buffer.from(chunk).toString('utf8');
        }
        let result;
        try { result = JSON.parse(raw); } catch { throw Object.assign(new Error('Invalid response'), { code: 'REMOTE_RESPONSE_INVALID' }); }
        const names = Array.isArray(result?.result?.tools) ? result.result.tools.map(tool => tool?.name).sort() : null;
        if (JSON.stringify(names) !== JSON.stringify([...PLANNING_READONLY_TOOLS].sort())) throw Object.assign(new Error('Catalog mismatch'), { code: 'REMOTE_CATALOG_MISMATCH' });
      }, signal);
      if (!isStarting(child) || controller.signal.aborted) return;
      clearTimeout(deadline); deadline = null; clearTimeout(timer); timer = null;
      runtime.preparation.httpsCheckedAt = isoNow(); runtime.preparation.httpsReadyAt = isoNow(); runtime.preparation.httpsReason = 'ready';
      finishedMs = nowImpl(); runtime.state = 'ready'; setStage('ready'); runtime.checkedAt = isoNow(); runtime.lastError = null;
      readySince = nowImpl();
      eventLog.record(recoveryAttempt > 0 ? 'reconnect_succeeded' : 'ready', { provider: configuration.provider, attempt: recoveryAttempt, reason: 'connected' });
      setupUrl = null;
    })().catch(error => {
      if (!isStarting(child) || controller.signal.aborted) return;
      const code = error?.cause?.code || error?.code;
      const permanent = { REMOTE_AUTHORIZATION_REJECTED: 'remote_authorization_rejected',
        REMOTE_RESPONSE_INVALID: 'remote_response_invalid', REMOTE_CATALOG_MISMATCH: 'remote_catalog_mismatch' }[code];
      if (permanent) {
        runtime.preparation.httpsCheckedAt = isoNow();
        runtime.preparation.httpsReason = permanent.slice('remote_'.length);
        runtime.lastError = { code: permanent, message: 'The MCP HTTPS response did not pass authorization or protocol validation. Check this connection before restarting.' };
        stopAfterFailure(); return;
      }
      const dnsReason = code === 'ENOTFOUND' ? 'not_found' : code === 'EAI_AGAIN' ? 'temporary' : null;
      const timeout = error?.name === 'TimeoutError';
      if (runtime.preparation.stage === 'dns') {
        runtime.preparation.dnsCheckedAt = isoNow(); runtime.preparation.dnsReason = dnsReason || (timeout ? 'timeout' : 'unavailable');
      } else {
        runtime.preparation.httpsCheckedAt = isoNow();
        runtime.preparation.httpsReason = dnsReason ? `dns_${dnsReason}` : timeout ? 'timeout' : code === 'REMOTE_CATALOG_MISMATCH' ? 'catalog_mismatch' : 'unavailable';
        if (dnsReason) { runtime.preparation.dnsReadyAt = null; runtime.preparation.dnsReason = dnsReason; setStage('dns'); armDeadline(child); }
      }
      if (isStarting(child)) scheduleProbe(child);
    }).finally(() => { if (probeController === controller) probeController = null; if (probePromise === run) probePromise = null; });
    probePromise = run; await run;
  }
  async function install() {
    assertOpen(); assertIdle();
    if (!supported) throw fail(409, 'remote_unsupported', 'The managed remote relay currently supports Windows x64.');
    const controller = new AbortController(), operation = { controller, promise: null }; installing = operation;
    operation.promise = client.install({ signal: controller.signal, onProgress: value => { progress = value; } })
      .catch(() => { runtime.lastError = { code: 'remote_install_failed', message: 'The shared connection runtime could not be installed. Retry installation.' }; })
      .finally(() => { if (installing === operation) { installing = null; progress = null; } });
  }
  async function configure(body) {
    bodyFields(body, ['provider', 'rememberApproval', 'autoStart', 'allowImageGeneration', 'toolCapabilities']); assertOpen(); await loading; assertIdle();
    if (!['quick', 'tailscale'].includes(body.provider) || typeof body.rememberApproval !== 'boolean' || typeof body.autoStart !== 'boolean'
      || Object.hasOwn(body, 'allowImageGeneration') && typeof body.allowImageGeneration !== 'boolean'
      || body.provider === 'quick' && (body.rememberApproval || body.autoStart) || body.autoStart && !body.rememberApproval) {
      throw fail(400, 'remote_configuration_invalid', 'Choose a connection provider. Automatic start requires saved Tailscale approval.');
    }
    cancelRecovery('settings_changed'); configuring = true;
    try {
      let nextCaps=configuration.toolCapabilities;
      if(Object.hasOwn(body,'toolCapabilities')) { try { if(!Array.isArray(body.toolCapabilities))throw new Error(); nextCaps=normalizeMcpCapabilities(body.toolCapabilities); } catch { throw fail(400,'remote_configuration_invalid','Choose supported tool permissions.'); } }
      else if(nextCaps && Object.hasOwn(body,'allowImageGeneration')) {
        if (nextCaps.some(id => [CREATIVE_CAPABILITY, APP_CAPABILITY].includes(id))) {
          if (!body.allowImageGeneration) throw fail(409, 'remote_creative_permission_required', 'Use the saved AWIW tool permission to change this connection.');
        } else nextCaps=normalizeMcpCapabilities([...nextCaps.filter(id=>id!=='image-create'),...(body.allowImageGeneration?['image-create']:[])]);
      }
      const nextConfiguration = { provider:body.provider, rememberApproval:body.rememberApproval, autoStart:body.autoStart, allowImageGeneration:nextCaps ? expandMcpCapabilities(nextCaps).includes('image-create') : body.allowImageGeneration ?? configuration.allowImageGeneration, ...(nextCaps ? {toolCapabilities:nextCaps} : {}) };
      await ensureTunnelDirectory(directory);
      await inspectTunnelPath(settingsPath, { allowMissing: true });
      const temporary = join(directory, 'config-' + randomBytes(12).toString('hex') + '.tmp');
      await inspectTunnelPath(temporary, { allowMissing: true });
      await writeFile(temporary, JSON.stringify({ version: 1, ...nextConfiguration }) + '\n', { mode: 0o600, flag: 'wx' });
      await replaceAtomicFile(temporary, settingsPath);
      configuration = nextConfiguration; configurationError = null;
      eventLog.record('configure', { provider: configuration.provider, reason: 'settings_changed' });
    } finally { configuring = false; }
  }
  async function forget() {
    assertOpen(); await loading; assertIdle();
    cancelRecovery('settings_changed');
    configuring = true;
    try { await forgetOAuthPersistence({ directory: oauthDirectory }); }
    finally { configuring = false; }
  }
  async function start(body, recovery = null) {
    bodyFields(body, ['allowPublicAccess']); assertOpen(); await loading; assertIdle();
    if (recovery && (recovery.epoch !== recoveryEpoch || !canRecover())) return;
    if (configurationError) throw fail(503, configurationError.code, configurationError.message);
    if (body.allowPublicAccess !== true) throw fail(400, 'remote_consent_required', 'Confirm the read-only external connection before starting.');
    if (!supported) throw fail(409, 'remote_unsupported', 'The managed remote relay currently supports Windows x64.');
    if (!recovery) { cancelRecovery('manual_stop', false); desiredRunning = true; }
    const epoch = recoveryEpoch;
    eventLog.record('start', { provider: configuration.provider, attempt: recoveryAttempt });
    runtime.state = 'starting'; runtime.lastError = null; runtime.url = null; runtime.checkedAt = null; runtime.relayConnected = false;
    runtime.preparation = emptyPreparation(); startedMs = nowImpl(); runtime.preparation.startedAt = new Date(startedMs).toISOString();
    finishedMs = null; stageDeadlines.clear(); setStage('tunnel');
    const operation = { cancelled: false, automatic: Boolean(recovery), promise: null }; preparing = operation;
    operation.promise = Promise.resolve().then(async () => {
      const persistent = configuration.provider === 'tailscale';
      let hostname = null;
      if (persistent) {
        lastTailscale = await tailscale.status({ fresh: true });
        if (!lastTailscale.ready) throw fail(409, lastTailscale.lastError.code, lastTailscale.lastError.message);
        hostname = lastTailscale.hostname;
        if (recovery && new URL(recoveryOrigin).hostname !== hostname) throw fail(409, 'remote_tailscale_identity_changed', 'The Tailscale device address changed. Refresh and start the connection again.');
      } else if (!(await client.status()).installed) throw fail(409, 'remote_client_required', 'Install the shared connection runtime first.');
      if (operation.cancelled || closed || epoch !== recoveryEpoch) return;
      await ensureTunnelDirectory(directory);
      const config = join(directory, 'cloudflared-config.json');
      await inspectTunnelPath(config, { allowMissing: true }); await writeFile(config, '{}\n', { mode: 0o600 });
      const baseUrl = getBaseUrl();
      const allowedHosts = persistent ? ['localhost', '127.0.0.1', hostname] : ['localhost', '127.0.0.1'];
      token = createToken();
      if (typeof token !== 'string' || !/^[A-Za-z0-9_-]{32,128}$/.test(token)) throw new Error('Invalid generated key');
      // The private readiness token is never offered to users. External clients
      // obtain resource-bound tokens only through the OAuth approval flow.
      protocol = transportFactory({ baseUrl, token, ...(onToolCall ? { onToolCall } : {}), allowImageGeneration: configuration.allowImageGeneration, ...(partnerConfigured() ? {toolCapabilities:configuration.toolCapabilities} : {}),
        getResource: pathname => runtime.url ? new URL(pathname, runtime.url).href : null,
        authorizeBearer: (value, resource) => oauth?.authorizeBearer
          ? oauth.authorizeBearer(value, resource) : resource === runtime.url && (oauth?.validateBearer(value) || false),
        authenticationChallenge: (pathname = '/mcp') => runtime.url
          ? `Bearer resource_metadata="${new URL(runtime.url).origin}/.well-known/oauth-protected-resource${pathname === '/mcp-image' && creationEndpointEnabled() ? '/mcp-image' : '/mcp'}", scope="${pathname === '/mcp-image' && creationEndpointEnabled() ? ['awiw:planning:read',...scopesForCapabilities(selectedCapabilities())].join(' ') : 'awiw:planning:read'}"`
          : 'Bearer realm="awiw-planning"', allowedHosts, allowedOrigins: [] });
      const nodeHandler = toNodeHandler({ fetch: protocol.handler }, { maxRequestBodySize: 4_000_000, onerror: () => {} });
      listener = createServer((request, response) => {
        void (async () => {
          // Funnel preserves the public Host. It is accepted only when it is
          // the exact hostname obtained from this device's Tailscale service.
          // Forwarded/X-Forwarded-Host never selects an issuer or a route.
          if (!validateHostHeader(request.headers.host, allowedHosts).ok) { response.writeHead(403); response.end(); return; }
          if (oauth && await oauth.handle(request, response)) return;
          await nodeHandler(request, response);
        })().catch(() => { if (!response.headersSent) response.writeHead(500); response.end(); });
      });
      listener.requestTimeout = 35000; listener.headersTimeout = 10000; listener.maxHeadersCount = 64; listener.maxConnections = 32;
      await new Promise((resolveListen, reject) => { listener.once('error', reject); listener.listen(0, '127.0.0.1', resolveListen); });
      if (operation.cancelled || closed) return;
      const localPort = listener.address().port;
      const openOAuth = origin => {
        runtime.url = origin + '/mcp';
        const opening = Promise.resolve().then(() => oauthFactory({ issuer: origin, resource: origin + '/mcp', ownerBaseUrl: baseUrl,
          allowImageGeneration: configuration.allowImageGeneration, ...(partnerConfigured() ? {toolCapabilities:configuration.toolCapabilities} : {}),
          ...(persistent && configuration.rememberApproval ? { persistence: { directory: oauthDirectory, enabled: true } } : {}) }))
          .then(async value => {
            if (owned !== child || runtime.state !== 'starting' || closed) { await value.close(); return; }
            oauth = value;
          }).finally(() => { if (oauthPreparing === opening) oauthPreparing = null; });
        oauthPreparing = opening;
        void opening.then(() => { if (oauth && owned === child && runtime.relayConnected) return probe(child); }).catch(() => {
          runtime.lastError = { code: 'remote_oauth_failed', message: 'OAuth could not be prepared. Stop and retry the connection.' };
          stopAfterFailure();
        });
      };
      const executable = join(dirname(client.executablePath), 'cloudflared.exe');
      // No inherited cloudflared config, tokens or debug logging. The origin
      // Host is fixed to localhost; the remote Host header is never trusted.
      // Quick Tunnel otherwise forces QUIC. MCP's short JSON exchanges use the
      // documented HTTP/2 alternative to work on networks that block UDP.
      const child = persistent ? await tailscale.launch({ port: localPort, hostname }) : spawnImpl(executable, ['tunnel', '--config', config, '--no-autoupdate', '--protocol', 'http2', '--metrics', '127.0.0.1:0',
        '--url', 'http://127.0.0.1:' + localPort, '--http-host-header', 'localhost', '--loglevel', 'info'],
      { cwd: directory, env: remoteTunnelEnvironment(), windowsHide: true, shell: false, stdio: ['ignore', 'pipe', 'pipe'] });
      owned = child; runtime.pid = child.pid || null;
      if (persistent) openOAuth('https://' + hostname);
      let fragment = '';
      const observe = chunk => {
        if (owned !== child) return;
        fragment = (fragment + chunk.toString('utf8')).slice(-8192);
        if (persistent && runtime.state === 'starting') {
          const permissionUrl = tailscaleSetupUrl(fragment);
          if (permissionUrl) {
            setupUrl = permissionUrl;
            runtime.lastError = { code: 'remote_tailscale_permission_required', message: 'Tailscale needs first-time HTTPS/Funnel permission. Open the Tailscale permission page, approve it, then start this connection again.' };
            stopAfterFailure(); return;
          }
        }
        if ((persistent ? fragment.includes('Available on the internet:') && fragment.includes('https://' + hostname) : fragment.includes('Registered tunnel connection')) && !runtime.relayConnected) {
          runtime.relayConnected = true; runtime.preparation.tunnelConnectedAt = isoNow();
        }
        if (runtime.state !== 'starting') return;
        if (runtime.url) { if (runtime.relayConnected && oauth) void probe(child); return; }
        const found = !persistent && fragment.match(quickUrl)?.[0];
        if (found) {
          fragment = ''; openOAuth(found);
          // Do not look up the hostname before cloudflared has registered its
          // edge connection; early NXDOMAIN answers can be negatively cached.
        }
      };
      child.stdout.on('data', observe); child.stderr.on('data', observe);
      child.once('error', () => { if (owned === child) runtime.lastError = { code: 'remote_spawn_failed', message: 'The remote relay could not be started.' }; if (!child.pid) stopAfterFailure(); });
      child.once('close', (exitCode, signal) => {
        if (owned !== child) return;
        const expected = runtime.state === 'stopping';
        const wasReady = runtime.state === 'ready';
        const cause = classifyRemoteRelayExit(fragment);
        const reason = expected ? stopReason || 'manual_stop' : persistent
          ? cause === 'authorization_required' ? 'remote_tailscale_permission_required' : 'remote_tailscale_exited'
          : 'remote_client_exited';
        const exit = eventLog.record('exit', { provider: configuration.provider, exitCode: exitCode ?? child.exitCode ?? null,
          signal: signal ?? child.signalCode ?? null, expected, reason, cause });
        if (!expected) runtime.lastExit = exit;
        if (wasReady && readySince !== null && nowImpl() - readySince >= reconnectStableMs) recoveryAttempt = 0;
        if (!expected && wasReady && persistent) recoveryOrigin = new URL(runtime.url).origin;
        cancelProbe(); owned = null; runtime.pid = null; runtime.url = null; token = ''; runtime.relayConnected = false;
        runtime.state = expected ? 'stopped' : 'error';
        if (!expected) { markError(); runtime.lastError = persistent
          ? { code: reason, message: 'Tailscale sharing stopped. Check Tailscale sign-in and HTTPS/Funnel permission, then start this connection again.' }
          : { code: 'remote_client_exited', message: 'The remote relay stopped. Start it again, register the new URL and approve the connection again.' }; }
        void closeListener().then(async () => {
          await operation.promise;
          if (!expected && (wasReady || operation.automatic)) scheduleRecovery(reason, epoch);
        }).catch(() => {
          if (epoch !== recoveryEpoch) return;
          runtime.lastError = { code: 'remote_close_failed', message: 'The MCP listener could not be fully closed. Stop the connection before restarting.' };
          eventLog.record('start_failed', { provider: configuration.provider, reason: 'remote_close_failed' });
        });
      });
      armDeadline(child);
    }).catch(async error => {
      if (!operation.cancelled) { runtime.state = 'error'; markError(); runtime.lastError = { code: error.code || 'remote_start_failed', message: error.statusCode ? error.message : 'The remote connection could not be started.' }; }
      token = ''; await closeListener();
      if (!operation.cancelled && epoch === recoveryEpoch) {
        eventLog.record('start_failed', { provider: configuration.provider, attempt: recoveryAttempt, reason: runtime.lastError?.code });
        if (operation.automatic) scheduleRecovery(runtime.lastError?.code, epoch);
      }
    }).finally(async () => { if (operation.cancelled || closed) { token = ''; await closeListener(); } if (preparing === operation) preparing = null; });
  }
  async function stop({ preserveRecovery = false } = {}) {
    if (!preserveRecovery) cancelRecovery(closed ? 'shutdown' : 'manual_stop');
    const reason = closed ? 'shutdown' : preserveRecovery ? runtime.lastError?.code || 'transient_failure' : 'manual_stop';
    stopReason = reason;
    if (stopping) return stopping;
    stopping = (async () => {
      cancelProbe();
      if (preparing || owned || listener) setStage('stopping');
      if (preparing) { preparing.cancelled = true; runtime.state = 'stopping'; await preparing.promise; }
      const child = owned;
      if (child) runtime.state = 'stopping';
      // Revoke access even if a stuck cloudflared process cannot confirm exit.
      // Keep its process handle/PID until Stop really observes its close event.
      token = ''; await closeListener();
      if (child) {
        const done = new Promise(resolveClose => child.once('close', resolveClose));
        child.kill();
        let timeout;
        try { await Promise.race([done, new Promise((_, reject) => { timeout = setTimeout(() => reject(fail(503, 'remote_stop_unconfirmed', 'The remote relay has not confirmed exit. Retry Stop.')), stopTimeoutMs); })]); }
        finally { clearTimeout(timeout); }
      }
      await probePromise; await closeListener(); token = ''; runtime.pid = null; runtime.url = null; runtime.state = 'stopped'; runtime.relayConnected = false;
      runtime.preparation = emptyPreparation(); startedMs = null; finishedMs = null; stageDeadlines.clear();
      readySince = null;
      eventLog.record('stop', { provider: configuration.provider, reason });
    })().finally(() => { stopping = null; stopReason = null; });
    return stopping;
  }
  async function handle({ method, path, body }) {
    if (path !== PREFIX && !path.startsWith(PREFIX + '/')) return null;
    if (path === PREFIX) { if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'remote_method', 'Use GET to read connection status.'); return { data: await snapshot() }; }
    if (method !== 'POST') throw fail(405, 'remote_method', 'Use POST for connection controls.');
    const action = path.slice(PREFIX.length + 1); assertOpen();
    if (!['start', 'stop', 'install', 'configure', 'credential/copy', 'oauth/approve', 'oauth/deny', 'oauth/forget'].includes(action)) throw fail(404, 'remote_not_found', 'Connection control not found.');
    bodyFields(body, action === 'configure' ? ['provider', 'rememberApproval', 'autoStart', 'allowImageGeneration', 'toolCapabilities'] : action === 'start' ? ['allowPublicAccess'] : ['oauth/approve', 'oauth/deny'].includes(action) ? ['id'] : []);
    if (action === 'start') await start(body);
    if (action === 'stop') await stop();
    if (action === 'install') await install();
    if (action === 'configure') await configure(body);
    if (action === 'oauth/forget') await forget();
    if (action === 'credential/copy') {
      throw fail(409, 'remote_oauth_required', 'Use OAuth approval in AWIW. Connection keys are not copied.');
    }
    if (['oauth/approve', 'oauth/deny'].includes(action)) {
      if (!oauth || runtime.state !== 'ready' || !owned) throw fail(409, 'remote_not_ready', 'Start and confirm the remote relay first.');
      if (typeof body.id !== 'string' || !/^[A-Za-z0-9_-]{8,128}$/.test(body.id)) throw fail(400, 'remote_oauth_request_invalid', 'Select a current OAuth request in AWIW.');
      const accepted = action === 'oauth/approve' ? await oauth.approve(body.id) : await oauth.deny(body.id);
      if (accepted === false) throw fail(409, 'remote_oauth_request_stale', 'This OAuth request expired or was already handled. Refresh the list.');
    }
    return { status: ['start', 'install'].includes(action) ? 202 : 200, data: await snapshot() };
  }
  async function restore() {
    await loading;
    if (closed || configurationError || configuration.provider !== 'tailscale' || !configuration.autoStart) return false;
    // Only the saved, explicit automatic-start opt-in resumes public sharing.
    // getBaseUrl is not called until the app server has finished listening.
    try { await start({ allowPublicAccess: true }); return true; }
    catch { runtime.lastError = { code: 'remote_restore_failed', message: 'The saved remote connection could not resume. Open External AI connections and retry Start.' }; return false; }
  }
  async function close() { closed = true; if (installing) { installing.controller.abort(); await installing.promise; } await stop(); await recoveryTask; await eventLog.flush(); }
  return { handle, snapshot, close, stop, restore };
}
