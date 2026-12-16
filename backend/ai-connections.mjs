import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { randomUUID, randomBytes, createHash, timingSafeEqual } from 'node:crypto';
import { createServer as createIpcServer } from 'node:net';
import { createMcpTunnelClient } from './mcp-tunnel-client.mjs';
import { createTunnelCredentials, normalizeTunnelKeyExpiry } from './mcp-tunnel-credentials.mjs';
import { ensureTunnelDirectory, inspectTunnelPath } from './mcp-tunnel-storage.mjs';
import { readTunnelHealth } from './mcp-tunnel-health.mjs';
import { createTunnelAuthChecker } from './mcp-tunnel-auth.mjs';
import { pendingMcpHostEvidence, readMcpDiscovery } from '../mcp/discovery-diagnostics.mjs';
import { PLANNING_READONLY_PROFILE, PLANNING_READONLY_TOOLS, IMAGE_CREATE_PROFILE, IMAGE_CREATE_TOOLS } from '../mcp/profiles.mjs';

import { CREATIVE_CAPABILITY, APP_CAPABILITY, expandMcpCapabilities, normalizeMcpCapabilities } from '../mcp/capabilities.mjs';
import { partnerToolCount, capabilityCatalog } from '../mcp/permission-catalog.mjs';
import { PARTNER_PROFILE } from '../mcp/profiles.mjs';
import { localAppMcpConfiguration } from '../mcp/local-app-connection.mjs';
import { fail as appFail } from './app-error.mjs';

const execute = promisify(execFile);
const fail = (statusCode, code, message) => appFail(statusCode, message, code);
const tunnelIdPattern = /^tunnel_[a-f0-9]{32}$/;
const osEnvironment = new Set(['SYSTEMROOT', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'HOME', 'LOCALAPPDATA', 'APPDATA', 'PROGRAMDATA', 'COMSPEC', 'LANG', 'LC_ALL']);

export function tunnelEnvironment(key, baseUrl, parent = process.env, profile = PLANNING_READONLY_PROFILE, capabilities = []) {
  if (![PLANNING_READONLY_PROFILE, IMAGE_CREATE_PROFILE, PARTNER_PROFILE].includes(profile)) throw new TypeError('Use a supported managed MCP profile.');
  const env = Object.fromEntries(Object.entries(parent).filter(([name]) => osEnvironment.has(name.toUpperCase())));
  return { ...env, CONTROL_PLANE_API_KEY: key, AWIW_TUNNEL_AWIW_URL: baseUrl, AWIW_TUNNEL_PROFILE: profile, ...(profile === PARTNER_PROFILE ? { AWIW_TUNNEL_CAPABILITIES: JSON.stringify(normalizeMcpCapabilities(capabilities)) } : {}) };
}

function localUrl(value) {
  let url;
  try { url = new URL(value); } catch {}
  if (!url || url.protocol !== 'http:' || !['127.0.0.1', 'localhost'].includes(url.hostname)
    || url.username || url.password || url.pathname !== '/' || url.search || url.hash || !url.port) {
    throw fail(503, 'mcp_app_unavailable', 'Start the AWIW local server before connecting.');
  }
  return url.origin;
}

function validBody(body, allowed = []) {
  if (!body || typeof body !== 'object' || Array.isArray(body)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(body))
    || Reflect.ownKeys(body).some(name => typeof name !== 'string' || !allowed.includes(name)
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(body, name), 'value'))) {
    throw fail(400, 'mcp_invalid_body', 'Use the connection fields shown in AWIW.');
  }
}

// Enumerate names/IDs only. Never inspect another process's arguments or keys.
export async function listWindowsTunnelClients() {
  try {
    const { stdout } = await execute(join(process.env.SystemRoot || 'C:/Windows', 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', "@(Get-Process -Name tunnel-client -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id) | ConvertTo-Json -Compress"],
      { windowsHide: true, shell: false, timeout: 10_000, maxBuffer: 8192 });
    const ids = stdout.trim() ? JSON.parse(stdout) : [];
    return (Array.isArray(ids) ? ids : [ids]).filter(id => Number.isSafeInteger(id) && id > 0);
  } catch { throw fail(503, 'mcp_process_check_failed', 'Could not check for an existing tunnel. Try again before starting.'); }
}

async function terminateOwned(child, platform) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (platform === 'win32') {
    // The ChildProcess handle is retained until close. No saved/arbitrary PID
    // is accepted here; /T also closes its fixed MCP child on Windows.
    if (!Number.isSafeInteger(child.pid) || child.pid <= 0) throw fail(503, 'mcp_stop_failed', 'The owned tunnel process could not be identified.');
    try { await execute(join(process.env.SystemRoot || 'C:/Windows', 'System32/taskkill.exe'), ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, shell: false, timeout: 10_000, maxBuffer: 8192 }); }
    catch { if (child.exitCode === null && child.signalCode === null) throw fail(503, 'mcp_stop_failed', 'The owned tunnel could not be stopped. Retry Stop.'); }
  } else child.kill('SIGTERM');
}

// The OS owns this local mutex. A crash/reboot releases it without stale PID
// files or attempts to adopt/kill a process from a previous AWIW instance.
export async function acquireWindowsTunnelLease(tunnelId) {
  const name = '\\\\.\\pipe\\awiw-openai-' + createHash('sha256').update(tunnelId).digest('hex').slice(0, 32);
  const server = createIpcServer(socket => socket.destroy());
  await new Promise((resolveLease, reject) => {
    server.once('error', () => reject(fail(409, 'mcp_external_running', 'Another AWIW instance is managing this tunnel. Stop it there first.')));
    server.listen(name, resolveLease);
  });
  let closing;
  return () => closing ||= new Promise((resolveClose, reject) => server.close(error => error ? reject(fail(503, 'mcp_lease_close_failed', 'The tunnel ownership could not be released.')) : resolveClose()));
}

export async function createAiConnections({ dataDir, appRoot, getBaseUrl, platform = process.platform, arch = process.arch,
  spawnImpl = spawn, fetchImpl = readTunnelHealth, listClients = listWindowsTunnelClients, stopChild = terminateOwned,
  acquireRuntimeLease = acquireWindowsTunnelLease,
  clientFactory = createMcpTunnelClient, credentialsFactory = createTunnelCredentials, pollMs = 2000, stopTimeoutMs = 10_000,
  authChecker = createTunnelAuthChecker(), authCheckIntervalMs = 2000, nowImpl = Date.now } = {}) {
  if (typeof authChecker !== 'function' || !Number.isSafeInteger(authCheckIntervalMs) || authCheckIntervalMs < 1
    || authCheckIntervalMs > 600_000) throw new TypeError('Use a bounded tunnel authentication checker.');
  const directory = resolve(dataDir, 'ai-connections', 'openai');
  // Private boot bridge authority is never persisted, returned in snapshots or
  // shared with the provider. Only our full-App managed STDIO child receives it.
  const eventsBridgeKey = randomBytes(32).toString('hex');
  let initializationError = null;
  try { await ensureTunnelDirectory(directory); }
  catch { initializationError = { code: 'mcp_storage_unavailable', message: 'The AI connection folder is unavailable or redirected. Other AWIW features remain available.' }; }
  const settingsPath = join(directory, 'settings.json');
  const client = clientFactory({ directory, platform, arch });
  let credentials;
  try { if (initializationError) throw new Error(); credentials = await credentialsFactory({ directory, platform }); }
  catch {
    initializationError ||= { code: 'mcp_credentials_unavailable', message: 'The saved connection key could not be loaded. Other AWIW features remain available.' };
    const unavailable = () => { throw fail(503, initializationError.code, initializationError.message); };
    credentials = { status: () => ({ configured: false, storage: 'none', errorCode: initializationError.code }), get: unavailable, set: unavailable, setStorage: unavailable, remove: unavailable, close: async () => {} };
  }
  let toolCapabilities = null;
  const selectedCapabilities = () => toolCapabilities ?? (allowImageGeneration ? ['image-create'] : []);
  let tunnelId = '', autoStart = false, allowImageGeneration = false, closed = false, installing = null, installProgress = null, diagnostic = null;
  let owned = null, preparing = null, stopping = null, checking = null, saving = false, storageChange = null, startupChange = null, imagePermissionChange = null, timer = null, probe = null;
  let keyExpiryRevision = randomUUID();
  const runtime = { state: 'stopped', pid: null, health: false, localReady: false, ready: false,
    controlPlane: { state: 'unknown', checkedAt: null }, lastError: initializationError, lastExit: null, checkedAt: null };
  function eventPrincipal() {
    try {
      if (closed || initializationError || !owned || !runtime.ready || runtime.state !== 'ready'
        || !tunnelIdPattern.test(tunnelId) || !selectedCapabilities().includes(APP_CAPABILITY)
        || !credentials.status().configured) return null;
      return 'managed:' + createHash('sha256').update(tunnelId).digest('hex');
    } catch { return null; }
  }
  function eventAuthorization(key) {
    if (typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)
      || !timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(eventsBridgeKey, 'hex'))) return null;
    const principal = eventPrincipal();
    return principal ? { principal } : null;
  }
  function approvalCardPrincipal() {
    if (!eventPrincipal() || !owned?.approvalCardSession) return null;
    return 'managed-card:' + createHash('sha256').update(tunnelId + ':' + owned.approvalCardSession).digest('hex');
  }
  function approvalCardAuthorization(key) {
    // This authority belongs to one currently running managed child, never to
    // model arguments, initialize.clientInfo, or a previously stopped tunnel.
    if (!eventPrincipal() || typeof key !== 'string' || !/^[a-f0-9]{64}$/.test(key)
      || typeof owned?.approvalCardKey !== 'string'
      || !timingSafeEqual(Buffer.from(key, 'hex'), Buffer.from(owned.approvalCardKey, 'hex'))) return null;
    return { principal: approvalCardPrincipal(), connectionPrincipal: eventPrincipal() };
  }
  try {
    await inspectTunnelPath(settingsPath, { allowMissing: true });
    const raw = await readFile(settingsPath, 'utf8');
    if (raw.length > 1024) throw new Error('Invalid settings.');
    const stored = JSON.parse(raw);
    if (tunnelIdPattern.test(stored.tunnelId)) {
      let restoredCapabilities = null;
      if (stored.version === 4) {
        if (!Array.isArray(stored.toolCapabilities)) throw new Error('Missing explicit tool permissions.');
        restoredCapabilities = normalizeMcpCapabilities(stored.toolCapabilities);
      }
      // Commit only after the complete permission selection validates. A bad
      // explicit selection must never fall back to the legacy image boolean.
      tunnelId = stored.tunnelId; toolCapabilities = restoredCapabilities;
      // Existing installations remain manual until the user explicitly opts in.
      autoStart = [2, 3, 4].includes(stored.version) && stored.autoStart === true;
      allowImageGeneration = [3, 4].includes(stored.version) && stored.allowImageGeneration === true;
      if (restoredCapabilities !== null) allowImageGeneration = expandMcpCapabilities(restoredCapabilities).includes('image-create');
    }
  } catch (error) {
    if (error.code !== 'ENOENT') runtime.lastError = { code: 'mcp_settings_invalid', message: 'Connection settings could not be read. Save the tunnel ID again.' };
  }
  const supported = platform === 'win32' && arch === 'x64';
  const baseUrl = () => localUrl(getBaseUrl());
  const entryPoint = resolve(appRoot, 'mcp', 'stdio.mjs');
  const managedEntry = resolve(appRoot, 'mcp', 'tunnel-stdio.mjs');
  const assertOpen = () => { if (closed) throw fail(503, 'mcp_closed', 'AWIW is shutting down.'); if (initializationError) throw fail(503, initializationError.code, initializationError.message); };
  const assertIdle = () => { if (owned || preparing || checking || saving || installing) throw fail(409, 'mcp_busy', 'Stop the tunnel and finish the current operation first.'); };
  const assertSupported = () => { if (!supported) throw fail(409, 'mcp_platform_unsupported', 'Managed OpenAI Tunnel currently supports Windows x64. Local MCP settings remain available.'); };

  async function snapshot() {
    const url = baseUrl();
    // Only the currently owned run's private pipe report is evidence of a
    // ChatGPT exchange. Doctor, generic local MCP and audit actor labels are
    // deliberately excluded; a new run starts with fresh pending evidence.
    const target = owned, discovery = await readMcpDiscovery(target?.discoveryFile), clientStatus = await client.status();
    const hostEvidence = target && owned === target && runtime.ready && runtime.state === 'ready'
      && target.child.exitCode === null && target.child.signalCode === null && discovery?.hostEvidence
      ? discovery.hostEvidence : pendingMcpHostEvidence();
    const localConfiguration = (profile, capabilities = []) => {
      const configuration = profile === PARTNER_PROFILE && capabilities.length === 1 && capabilities[0] === APP_CAPABILITY
        ? localAppMcpConfiguration({ appRoot: resolve(appRoot), baseUrl: url })
        : { command: process.execPath, args: [entryPoint, '--url', url, '--profile', profile, ...(capabilities.length ? ['--capabilities', capabilities.join(',')] : [])], cwd: resolve(appRoot) };
      const args = configuration.args;
      return { transport: 'stdio', profile, toolCount: capabilities.length ? partnerToolCount(capabilities) : 7,
        baseUrl: url, nodeExecutable: process.execPath, entryPoint,
        config: { mcpServers: { 'awiw-local': configuration } },
        codexToml: '[mcp_servers.awiw-local]\ncommand = ' + JSON.stringify(process.execPath.replaceAll('\\', '/')) + '\nargs = ' + JSON.stringify(args.map(arg => arg.replaceAll('\\', '/'))) + '\ncwd = ' + JSON.stringify(resolve(appRoot).replaceAll('\\', '/')) + '\nenabled = true\n' };
    };
    const profile = toolCapabilities !== null ? PARTNER_PROFILE : allowImageGeneration ? IMAGE_CREATE_PROFILE : PLANNING_READONLY_PROFILE;
    return {
      local: { ...localConfiguration(PLANNING_READONLY_PROFILE), app: localConfiguration(PARTNER_PROFILE, [APP_CAPABILITY]) },
      openai: { supported, profile, toolCount: toolCapabilities !== null ? partnerToolCount(toolCapabilities) : (allowImageGeneration ? IMAGE_CREATE_TOOLS : PLANNING_READONLY_TOOLS).length,
        toolDiscovery: selectedCapabilities().includes(APP_CAPABILITY)
          ? { presentation: 'gateway', entryToolCount: 5, functionCount: partnerToolCount(selectedCapabilities()) }
          : { presentation: 'direct' },
        toolPermissions: { configured: toolCapabilities !== null, profile: PARTNER_PROFILE, toolCount: partnerToolCount(selectedCapabilities()),
          selected: selectedCapabilities(), available: capabilityCatalog() },
        capabilities: { credentialStorageUpdate: true, credentialExpiryUpdate: typeof credentials.setExpiry === 'function', startupUpdate: true, imageGenerationUpdate: true, toolPermissionsUpdate: true }, client: { ...clientStatus, installing: Boolean(installing), progress: installProgress },
        configuration: { tunnelId, autoStart, allowImageGeneration, credential: credentials.status(), keyExpiryRevision },
        hostEvidence,
        runtime: { ...structuredClone(runtime), discovery } },
      ...(diagnostic ? { diagnostic } : {}) };
  }

  async function persistSettings(nextTunnelId = tunnelId, nextAutoStart = autoStart, nextAllowImageGeneration = allowImageGeneration, nextCapabilities = toolCapabilities) {
    try {
      await inspectTunnelPath(settingsPath, { allowMissing: true });
      await inspectTunnelPath(settingsPath + '.tmp', { allowMissing: true });
      await writeFile(settingsPath + '.tmp', JSON.stringify({ version: nextCapabilities === null ? 3 : 4, tunnelId: nextTunnelId, autoStart: nextAutoStart, allowImageGeneration: nextAllowImageGeneration, ...(nextCapabilities === null ? {} : {toolCapabilities:nextCapabilities}) }), { mode: 0o600 });
      await rename(settingsPath + '.tmp', settingsPath);
      tunnelId = nextTunnelId; autoStart = nextAutoStart; allowImageGeneration = nextAllowImageGeneration; toolCapabilities = nextCapabilities;
    } catch (error) {
      if (error.statusCode) throw error;
      throw fail(503, 'mcp_save_failed', 'Connection settings could not be saved.');
    }
  }

  async function disableStartup() {
    // Publish the disabled preference before deleting or downgrading its key.
    // If publication fails, leave the saved key intact rather than persisting
    // an automatic start that no longer has restorable credentials.
    if (autoStart) await persistSettings(tunnelId, false);
  }

  async function save(body) {
    validBody(body, ['tunnelId', 'apiKey', 'rememberKey', 'keyExpiry']); assertOpen(); assertIdle();
    if (typeof body.tunnelId !== 'string' || !tunnelIdPattern.test(body.tunnelId.trim())) throw fail(400, 'mcp_invalid_tunnel_id', 'Enter tunnel_ followed by 32 lowercase hexadecimal characters.');
    if (body.apiKey !== undefined && (typeof body.apiKey !== 'string' || body.apiKey.length < 10 || body.apiKey.length > 4096 || /[\s\x00-\x1f\x7f]/.test(body.apiKey))) throw fail(400, 'mcp_invalid_key', 'Enter the restricted runtime key without spaces.');
    if (body.rememberKey !== undefined && typeof body.rememberKey !== 'boolean') throw fail(400, 'mcp_invalid_storage', 'Choose whether to remember the key on this Windows account.');
    if (body.rememberKey && !body.apiKey) throw fail(400, 'mcp_key_required', 'Enter the key to change its storage setting.');
    if (body.keyExpiry !== undefined && !body.apiKey) throw fail(400, 'mcp_invalid_expiry', 'Use the expiry control to update an existing key.');
    const keyExpiry = normalizeTunnelKeyExpiry(body.keyExpiry);
    saving = true;
    try {
      if (body.apiKey !== undefined && body.rememberKey !== true) await disableStartup();
      if (body.apiKey !== undefined) { await credentials.set(body.apiKey, { remember: body.rememberKey === true, expiry: keyExpiry }); keyExpiryRevision = randomUUID(); }
      const next = body.tunnelId.trim();
      const resetConnectionEvidence = body.apiKey !== undefined || next !== tunnelId;
      await persistSettings(next, autoStart);
      runtime.lastError = null; diagnostic = null;
      if (resetConnectionEvidence) runtime.controlPlane = { state: 'unknown', checkedAt: null };
    } catch (error) {
      if (error.statusCode) throw error;
      throw fail(503, 'mcp_save_failed', 'Connection settings could not be saved.');
    } finally { saving = false; }
  }

  async function install() {
    assertOpen(); assertIdle(); assertSupported();
    runtime.lastError = null;
    const controller = new AbortController();
    const task = { controller, promise: null }; installing = task; installProgress = { receivedBytes: 0, totalBytes: 28122468 };
    task.promise = Promise.resolve().then(() => client.install({ signal: controller.signal, onProgress: progress => { installProgress = { receivedBytes: progress.receivedBytes || 0, totalBytes: progress.totalBytes || progress.downloadBytes || 28122468 }; } }))
      .catch(() => { runtime.lastError = { code: 'mcp_install_failed', message: 'The official tunnel client could not be installed. Check the connection and retry.' }; })
      .finally(() => { if (installing === task) { installing = null; installProgress = null; } });
  }

  async function changeStorage(body) {
    validBody(body, ['rememberKey']); assertOpen(); assertSupported();
    if (typeof body.rememberKey !== 'boolean') throw fail(400, 'mcp_invalid_storage', 'Choose whether to save the connection key on this PC.');
    if (preparing || checking || installing || stopping || saving || runtime.state === 'stopping') throw fail(409, 'mcp_busy', 'Finish the current connection operation before changing key storage.');
    if (!credentials.status().configured) throw fail(409, 'mcp_key_required', 'Enter and save a runtime key first.');
    // Retention changes reuse the credential internally. They never replace
    // the live key, touch the owned process, or return the credential to UI.
    saving = true;
    const operation = { promise: null }; storageChange = operation;
    operation.promise = Promise.resolve().then(async () => {
      if (!body.rememberKey) await disableStartup();
      await credentials.setStorage(body.rememberKey);
    }).catch(error => {
      if (error.statusCode) throw error;
      throw fail(503, 'mcp_storage_save_failed', 'The key storage setting could not be saved. Refresh to check the saved connection settings.');
    }).finally(() => {
      if (storageChange === operation) storageChange = null;
      saving = false;
    });
    await operation.promise;
  }

  async function changeKeyExpiry(body) {
    validBody(body, ['keyExpiry', 'keyRevision']); assertOpen(); assertSupported();
    if (!Object.hasOwn(body, 'keyExpiry')) throw fail(400, 'mcp_invalid_expiry', 'Choose an expiry record.');
    const expiry = normalizeTunnelKeyExpiry(body.keyExpiry);
    if (typeof body.keyRevision !== 'string') throw fail(400, 'mcp_invalid_expiry', 'Refresh the current key before recording its expiry.');
    if (body.keyRevision !== keyExpiryRevision) throw fail(409, 'mcp_key_changed', 'The tunnel key changed. Refresh before recording its expiry.');
    if (preparing || checking || installing || stopping || saving || runtime.state === 'stopping') throw fail(409, 'mcp_busy', 'Finish the current connection operation before recording key expiry.');
    if (!credentials.status().configured) throw fail(409, 'mcp_key_required', 'Save a tunnel key before recording its expiry.');
    if (typeof credentials.setExpiry !== 'function') throw fail(409, 'mcp_expiry_unavailable', 'Restart the updated AWIW server to record key expiry.');
    saving = true;
    const operation = { promise: null }; storageChange = operation;
    operation.promise = Promise.resolve().then(() => credentials.setExpiry(expiry)).catch(error => {
      if (error.statusCode) throw error;
      throw fail(503, 'mcp_expiry_save_failed', 'The expiry record could not be saved. Refresh before trying again.');
    }).finally(() => { if (storageChange === operation) storageChange = null; saving = false; });
    await operation.promise;
  }

  async function assertRestorable() {
    assertSupported();
    if (!tunnelIdPattern.test(tunnelId)) throw fail(409, 'mcp_tunnel_required', 'Save the OpenAI tunnel ID first.');
    const credential = credentials.status();
    if (!credential.configured || credential.storage !== 'windows-dpapi') throw fail(409, 'mcp_saved_key_required', 'Save the connection key on this PC before enabling automatic connection.');
    if (!(await client.status()).installed) throw fail(409, 'mcp_client_required', 'Install the official tunnel client first.');
  }

  async function changeStartup(body) {
    validBody(body, ['autoStart']); assertOpen();
    if (typeof body.autoStart !== 'boolean') throw fail(400, 'mcp_invalid_startup', 'Choose whether to connect when AWIW starts.');
    if (preparing || checking || installing || stopping || saving || runtime.state === 'stopping') throw fail(409, 'mcp_busy', 'Finish the current connection operation before changing automatic connection.');
    saving = true;
    const operation = { promise: null }; startupChange = operation;
    operation.promise = Promise.resolve().then(async () => {
      if (body.autoStart) await assertRestorable();
      await persistSettings(tunnelId, body.autoStart);
    }).catch(error => {
      if (error.statusCode) throw error;
      throw fail(503, 'mcp_startup_save_failed', 'The automatic connection setting could not be saved. Refresh and try again.');
    }).finally(() => {
      if (startupChange === operation) startupChange = null;
      saving = false;
    });
    await operation.promise;
  }

  async function changeImagePermission(body) {
    validBody(body, ['allowImageGeneration']); assertOpen();
    if (typeof body.allowImageGeneration !== 'boolean') throw fail(400, 'mcp_invalid_image_permission', 'Choose whether ChatGPT may generate and save images.');
    assertIdle();
    if (stopping || !['stopped', 'error'].includes(runtime.state)) throw fail(409, 'mcp_busy', 'Stop the tunnel before changing image generation permission.');
    if (toolCapabilities?.some(id => [APP_CAPABILITY, CREATIVE_CAPABILITY].includes(id))) throw fail(409, 'mcp_creative_permission_required', 'Use the saved AWIW tool permission to change this connection.');
    // This explicit owner preference changes only the next managed child.
    // The saved key and tunnel identity are retained without being read.
    saving = true;
    const operation = { promise: null }; imagePermissionChange = operation;
    operation.promise = Promise.resolve().then(async () => {
      const nextCapabilities = toolCapabilities === null ? null : normalizeMcpCapabilities([...toolCapabilities.filter(id=>id!=='image-create'), ...(body.allowImageGeneration ? ['image-create'] : [])]);
      await persistSettings(tunnelId, autoStart, body.allowImageGeneration, nextCapabilities);
      diagnostic = null;
    }).finally(() => {
      if (imagePermissionChange === operation) imagePermissionChange = null;
      saving = false;
    });
    await operation.promise;
  }

  async function changeToolPermissions(body) {
    validBody(body, ['capabilities']); assertOpen(); assertIdle();
    if (stopping || !['stopped','error'].includes(runtime.state)) throw fail(409,'mcp_busy','Stop the tunnel before changing tool permissions.');
    let next; try { next=normalizeMcpCapabilities(body.capabilities); } catch { throw fail(400,'mcp_invalid_permissions','Choose supported tool permissions.'); }
    if (!Array.isArray(body.capabilities)) throw fail(400,'mcp_invalid_permissions','Choose tool permissions explicitly.');
    saving=true; const operation={promise:null}; imagePermissionChange=operation;
    operation.promise=persistSettings(tunnelId,autoStart,expandMcpCapabilities(next).includes('image-create'),next).finally(()=>{if(imagePermissionChange===operation)imagePermissionChange=null;saving=false;});
    await operation.promise;
  }

  function armProbe() {
    clearInterval(timer);
    timer = setInterval(() => { void refresh().catch(() => {}); }, pollMs); timer.unref?.();
    void refresh().catch(() => {});
  }

  const authFailure = code => ({
    code,
    message: code === 'mcp_key_rejected'
      ? 'OpenAI rejected the saved runtime key (401). It may have expired or been revoked. Stop the tunnel, enter a valid Tunnels Read/Use key and save. Keep the existing tunnel ID and plugin registration.'
      : code === 'mcp_access_denied'
      ? 'OpenAI denied access to this tunnel (403). Check the saved key’s Tunnels Read/Use permission and organization access. Keep the existing tunnel ID and plugin registration.'
      : code === 'mcp_control_plane_rate_limited'
      ? 'The relay reported a request limit (429). Wait before checking again; no retry delay was provided. Previously accepted work may still be running. Check its status before resubmitting it.'
      : code === 'mcp_control_plane_limited'
      ? 'The relay reported limited availability. Wait before checking again; no retry delay was provided. Previously accepted work may still be running. Check its status before resubmitting it.'
      : 'OpenAI tunnel authentication could not be confirmed. Check network access and run Check again. Local process readiness alone does not confirm the relay connection.',
  });
  function retainAuthResult(result) {
    const allowedCodes = new Set(['mcp_key_rejected', 'mcp_access_denied', 'mcp_control_plane_unavailable', 'mcp_control_plane_timeout', 'mcp_control_plane_rate_limited', 'mcp_control_plane_limited']);
    const code = allowedCodes.has(result?.code) ? result.code : 'mcp_control_plane_unavailable';
    runtime.controlPlane = { state: result?.ok === true ? 'accepted' : ['mcp_key_rejected', 'mcp_access_denied'].includes(code) ? 'rejected'
      : ['mcp_control_plane_rate_limited', 'mcp_control_plane_limited'].includes(code) ? 'limited' : 'unavailable',
      checkedAt: new Date(nowImpl()).toISOString(), ...(result?.ok === true ? {} : { code }),
      ...(result?.ok === true && typeof result.lastSuccessAt === 'string' && result.lastSuccessAt.length <= 32
        && Number.isFinite(Date.parse(result.lastSuccessAt)) ? { lastSuccessAt: new Date(result.lastSuccessAt).toISOString() } : {}),
      ...([401, 403, 404, 408, 429, 500, 502, 503, 504].includes(result?.httpStatus) ? { httpStatus: result.httpStatus } : {}) };
    if (result?.ok === true) {
      if (runtime.lastError?.code?.startsWith('mcp_control_plane_') || ['mcp_key_rejected', 'mcp_access_denied'].includes(runtime.lastError?.code)) runtime.lastError = null;
    } else runtime.lastError = authFailure(code);
  }
  async function refresh({ forceAuth = false } = {}) {
    if (probe) { if (!forceAuth) return probe; await probe; }
    if (probe) return probe;
    const target = owned;
    if (!target || runtime.state === 'stopping') return;
    probe = (async () => {
      try {
        if (!target.healthUrl) {
          await inspectTunnelPath(target.healthFile);
          const raw = await readFile(target.healthFile, 'utf8');
          if (raw.length > 512) throw new Error();
          target.healthUrl = localUrl(raw.trim());
        }
        const statuses = await Promise.all(['/healthz', '/readyz'].map(async suffix => {
          const response = await fetchImpl(target.healthUrl + suffix, { redirect: 'error', signal: AbortSignal.timeout(1500) });
          const ok = response.ok; await response.body?.cancel(); return ok;
        }));
        if (owned !== target || runtime.state === 'stopping') return;
        runtime.health = statuses[0]; runtime.localReady = statuses[0] && statuses[1];
        if (runtime.health && (forceAuth || target.authCheckedMs === null || nowImpl() - target.authCheckedMs >= authCheckIntervalMs)) {
          runtime.ready = false;
          runtime.controlPlane = { ...runtime.controlPlane, state: 'checking' };
          let result;
          try {
            target.authController.signal.throwIfAborted();
            result = await authChecker({ healthUrl: target.healthUrl, signal: target.authController.signal });
          } catch { result = { ok: false, code: 'mcp_control_plane_unavailable' }; }
          if (owned !== target || runtime.state === 'stopping' || target.authController.signal.aborted) return;
          target.authCheckedMs = nowImpl();
          retainAuthResult(result);
        }
        runtime.ready = runtime.localReady && runtime.controlPlane.state === 'accepted';
        runtime.state = runtime.controlPlane.state === 'rejected' ? 'error' : runtime.ready ? 'ready' : runtime.health ? 'running' : 'starting';
        runtime.checkedAt = new Date().toISOString();
      } catch {
        if (owned === target && runtime.state !== 'stopping') {
          runtime.health = false; runtime.localReady = false; runtime.ready = false;
          runtime.state = runtime.controlPlane.state === 'rejected' ? 'error' : 'starting'; runtime.checkedAt = new Date().toISOString();
        }
      }
    })().finally(() => { probe = null; });
    return probe;
  }

  async function prepare() {
    if (!tunnelId) throw fail(409, 'mcp_tunnel_required', 'Save the OpenAI tunnel ID first.');
    if (!(await client.status()).installed) throw fail(409, 'mcp_client_required', 'Install the official tunnel client first.');
    const key = await credentials.get();
    if (!key) throw fail(409, 'mcp_key_required', 'Enter the restricted runtime key in AWIW.');
    if ((await listClients()).length) throw fail(409, 'mcp_external_running', 'A tunnel client is already running outside this AWIW connection. Stop it there first.');
    const runDirectory = join(directory, 'runs', randomUUID());
    await ensureTunnelDirectory(runDirectory);
    const profilePath = join(runDirectory, 'profile.yaml'), healthFile = join(runDirectory, 'health.url');
    const quote = value => '"' + value.replaceAll('\\', '/') + '"';
    const profile = { config_version: 1, control_plane: { base_url: 'https://api.openai.com', tunnel_id: tunnelId, api_key: 'env:CONTROL_PLANE_API_KEY' },
      health: { listen_addr: '127.0.0.1:0' }, admin_ui: { open_browser: false }, log: { level: 'info', format: 'json' },
      mcp: { commands: [{ channel: 'main', command: quote(process.execPath) + ' ' + quote(managedEntry) }] } };
    await writeFile(profilePath, JSON.stringify(profile, null, 2), { mode: 0o600 });
    const discoveryFile = join(runDirectory, 'discovery.json');
    const approvalCardKey = randomBytes(32).toString('hex'), approvalCardSession = randomUUID();
    return { profilePath, healthFile, discoveryFile, approvalCardKey, approvalCardSession, env: { ...tunnelEnvironment(key, baseUrl(), process.env, toolCapabilities !== null ? PARTNER_PROFILE : allowImageGeneration ? IMAGE_CREATE_PROFILE : PLANNING_READONLY_PROFILE, selectedCapabilities()),
      AWIW_TUNNEL_DISCOVERY_FILE: discoveryFile,
      ...(selectedCapabilities().includes(APP_CAPABILITY) ? { AWIW_TUNNEL_EVENTS_BRIDGE: eventsBridgeKey } : {}),
      ...(selectedCapabilities().includes(APP_CAPABILITY) ? { AWIW_TUNNEL_APPROVAL_CARD_BRIDGE: approvalCardKey } : {}),
      ...(selectedCapabilities().includes('app-use') ? { AWIW_TUNNEL_TOOL_PRESENTATION: 'gateway' } : {}) } };
  }

  async function start() {
    assertOpen(); assertIdle(); assertSupported(); runtime.lastError = null;
    runtime.localReady = false; runtime.ready = false; runtime.controlPlane = { state: 'unknown', checkedAt: null };
    const operation = { cancelled: false, promise: null }; preparing = operation; runtime.state = 'starting';
    operation.promise = (async () => {
      let releaseLease = null;
      try {
        const prepared = await prepare();
        if (closed || operation.cancelled) return;
        releaseLease = await acquireRuntimeLease(tunnelId);
        if (closed || operation.cancelled) return;
        const child = spawnImpl(client.executablePath, ['run', '--profile-file', prepared.profilePath, '--health.url-file', prepared.healthFile,
          '--log.http-raw-unsafe=false', '--allow-remote-ui=false'], { cwd: resolve(appRoot), env: prepared.env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
        const target = { child, healthFile: prepared.healthFile, discoveryFile: prepared.discoveryFile, healthUrl: null, closePromise: null,
          approvalCardKey: prepared.approvalCardKey, approvalCardSession: prepared.approvalCardSession,
          authController: new AbortController(), authCheckedMs: null };
        owned = target;
        target.closePromise = new Promise(resolveClose => {
          child.once('close', code => {
            target.authController.abort();
            void releaseLease().catch(() => {}).finally(() => {
              if (owned === target) {
              clearInterval(timer); timer = null; owned = null;
              runtime.lastExit = { code, at: new Date().toISOString() }; runtime.pid = null; runtime.health = false; runtime.localReady = false; runtime.ready = false;
              const expected = runtime.state === 'stopping' || closed;
              runtime.state = expected || code === 0 ? 'stopped' : 'error';
              if (!expected && code !== 0) runtime.lastError = { code: 'mcp_client_exited', message: 'The tunnel stopped. Check the tunnel ID, runtime key permissions and expiry, then run Check.' };
              }
              resolveClose();
            });
          });
        });
        child.on('error', () => { runtime.lastError = { code: 'mcp_spawn_failed', message: 'The official tunnel client could not be started.' }; });
        // Runtime output can contain provider diagnostics. Drain without storing,
        // returning or forwarding any raw text into Activity/server logs.
        child.stdout?.on('data', () => {}); child.stderr?.on('data', () => {});
        runtime.pid = child.pid || null;
        if (owned === target) armProbe();
      } catch (error) {
        runtime.lastError = { code: error.statusCode ? error.code : 'mcp_start_failed', message: error.statusCode ? error.message : 'The tunnel could not be started.' };
        runtime.state = owned ? runtime.state : 'error';
      } finally {
        if (releaseLease && !owned) await releaseLease().catch(() => {});
        if (preparing === operation) preparing = null;
        if (operation.cancelled && !owned) runtime.state = 'stopped';
      }
    })();
  }

  async function stop() {
    if (stopping) return stopping;
    if (preparing) preparing.cancelled = true;
    if (checking) { checking.cancelled = true; checking.authController?.abort(); }
    runtime.state = 'stopping'; clearInterval(timer); timer = null;
    stopping = (async () => {
      if (preparing) await preparing.promise;
      if (checking) {
        const checkTarget = checking;
        if (checkTarget.child) {
          await stopChild(checkTarget.child, platform);
          await waitForExit(checkTarget.closePromise);
        }
        await checkTarget.promise.catch(() => {});
      }
      const target = owned;
      if (target) {
        target.authController.abort();
        if (probe) await probe;
        await stopChild(target.child, platform);
        await waitForExit(target.closePromise);
      }
      if (!owned) { runtime.state = 'stopped'; runtime.pid = null; runtime.health = false; runtime.localReady = false; runtime.ready = false; }
    })().catch(error => { runtime.lastError = { code: error.code || 'mcp_stop_failed', message: error.message }; throw error; }).finally(() => { stopping = null; });
    return stopping;
  }

  async function waitForExit(promise) {
    let deadline;
    try { await Promise.race([promise, new Promise((_, reject) => { deadline = setTimeout(() => reject(fail(503, 'mcp_stop_unconfirmed', 'The tunnel has not confirmed exit. Retry Stop before starting again.')), stopTimeoutMs); })]); }
    finally { clearTimeout(deadline); }
  }

  async function check() {
    assertOpen(); assertSupported();
    if (owned) {
      await refresh({ forceAuth: true });
      diagnostic = { ok: runtime.ready, checkedAt: new Date().toISOString(), message: runtime.ready
        ? 'Local MCP readiness and recent OpenAI relay polling passed. Verify an actual tool call in ChatGPT to complete setup.'
        : runtime.lastError?.message || 'The process is running but readiness is not confirmed yet.' };
      return;
    }
    assertIdle();
    const operation = { promise: null, child: null, finished: false, cancelled: false, closePromise: null, releaseLease: null }; checking = operation;
    operation.promise = (async () => {
      const prepared = await prepare();
      if (closed || operation.cancelled) return;
      operation.releaseLease = await acquireRuntimeLease(tunnelId);
      if (closed || operation.cancelled) return;
      const child = spawnImpl(client.executablePath, ['doctor', '--profile-file', prepared.profilePath, '--json', '--log.http-raw-unsafe=false', '--allow-remote-ui=false'],
        { cwd: resolve(appRoot), env: prepared.env, shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
      operation.child = child;
      operation.closePromise = new Promise(resolveClose => child.once('close', () => {
        operation.finished = true;
        void operation.releaseLease().catch(() => {}).finally(() => { resolveClose(); if (checking === operation) checking = null; });
      }));
      child.stdout?.on('data', () => {}); child.stderr?.on('data', () => {});
      let deadline;
      const code = await new Promise((resolveCode, reject) => {
        child.once('error', () => reject(fail(503, 'mcp_check_failed', 'The official connection check could not run.')));
        child.once('close', code => resolveCode(code));
        deadline = setTimeout(() => { void stopChild(child, platform).catch(() => {}); reject(fail(504, 'mcp_check_timeout', 'The official connection check timed out. Check network access and try again.')); }, 30_000);
      }).finally(() => clearTimeout(deadline));
      diagnostic = { ok: code === 0, checkedAt: new Date().toISOString(), message: code === 0 ? 'The official configuration check passed. Start the tunnel to verify recent OpenAI relay polling, then test a tool call in ChatGPT.' : 'The official configuration check failed. Check the tunnel ID, workspace association, and runtime key Read/Use permissions and expiry.' };
    })().finally(async () => {
      if (!operation.child && operation.releaseLease) await operation.releaseLease();
      if (operation.finished) await operation.closePromise;
      if (checking === operation && (!operation.child || operation.finished)) checking = null;
    });
    await operation.promise;
  }

  async function handle({ method, path = '', body = {} } = {}) {
    if (path !== '/api/ai-connections' && !path.startsWith('/api/ai-connections/')) return null;
    if (path === '/api/ai-connections') {
      if (!['GET', 'HEAD'].includes(method)) throw fail(405, 'mcp_method_not_allowed', 'Use GET to read connection status.');
      return { data: await snapshot() };
    }
    if (method !== 'POST') throw fail(405, 'mcp_method_not_allowed', 'Use POST for connection controls.');
    const action = path.slice('/api/ai-connections/openai/'.length);
    if (path !== '/api/ai-connections/openai/' + action || !['config', 'install', 'start', 'stop', 'check', 'startup', 'image-permission', 'tool-permissions', 'credential/remove', 'credential/storage', 'credential/expiry'].includes(action)) throw fail(404, 'mcp_not_found', 'Connection control not found.');
    if (!['config', 'credential/storage', 'credential/expiry', 'startup', 'image-permission', 'tool-permissions'].includes(action)) validBody(body);
    assertOpen();
    if (action === 'config') await save(body);
    if (action === 'install') await install();
    if (action === 'start') await start();
    if (action === 'stop') await stop();
    if (action === 'check') await check();
    if (action === 'startup') await changeStartup(body);
    if (action === 'image-permission') await changeImagePermission(body);
    if (action === 'tool-permissions') await changeToolPermissions(body);
    if (action === 'credential/storage') await changeStorage(body);
    if (action === 'credential/expiry') await changeKeyExpiry(body);
    if (action === 'credential/remove') { assertIdle(); saving = true; try { await disableStartup(); await credentials.remove(); keyExpiryRevision = randomUUID(); } finally { saving = false; } }
    return { status: ['start', 'install'].includes(action) ? 202 : 200, data: await snapshot() };
  }

  async function restore() {
    // The launcher calls this only after its loopback server is listening.
    // Loading settings never starts a process, installs a client or checks
    // connectivity, and an absent/session-only key is never saved implicitly.
    if (closed || !autoStart) return false;
    if (owned) return true;
    try {
      assertOpen();
      await assertRestorable();
      await start();
      if (preparing) await preparing.promise;
      return Boolean(owned);
    } catch (error) {
      runtime.lastError = { code: error.statusCode ? error.code : 'mcp_restore_failed', message: error.statusCode ? error.message : 'The saved ChatGPT connection could not resume. Open External AI connections and retry Start.' };
      if (!owned) runtime.state = 'error';
      return false;
    }
  }

  async function close() {
    closed = true;
    if (installing) { installing.controller.abort(); await installing.promise; }
    try { await stop(); } finally {
      // An already accepted DPAPI operation must settle even when process
      // termination fails. Only then may shutdown forget the session key.
      if (storageChange) await storageChange.promise.catch(() => {});
      if (startupChange) await startupChange.promise.catch(() => {});
      if (imagePermissionChange) await imagePermissionChange.promise.catch(() => {});
      await credentials.close();
    }
  }
  return { handle, snapshot, close, start, stop, check, refresh, restore, eventPrincipal, eventAuthorization, approvalCardPrincipal, approvalCardAuthorization };
}
