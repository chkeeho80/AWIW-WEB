import { execFile, spawn } from 'node:child_process';
import { lstat } from 'node:fs/promises';
import { win32 } from 'node:path';
import { promisify } from 'node:util';
import { fail as appFail } from './app-error.mjs';

const execute = promisify(execFile);
const fail = (code, message) => appFail(409, message, code);
const missing = () => fail('remote_tailscale_required', 'Install the official Tailscale Windows application, then refresh this connection.');
const safeEnvironment = parent => Object.fromEntries(Object.entries(parent).filter(([name]) =>
  new Set(['SYSTEMROOT', 'WINDIR', 'PATH', 'PATHEXT', 'TEMP', 'TMP', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'PROGRAMDATA', 'COMSPEC']).has(name.toUpperCase())));

export function tailscaleHostname(value) {
  if (typeof value !== 'string' || value.length > 253) return null;
  const hostname = value.toLowerCase().replace(/\.$/, '');
  return /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.){2,}ts\.net$/.test(hostname) ? hostname : null;
}

export function tailscaleSetupUrl(text) {
  if (typeof text !== 'string') return null;
  const value = text.match(/https:\/\/login\.tailscale\.com\/f\/(?:funnel|serve)\?node=[A-Za-z0-9_-]{1,128}(?=[\s"'<>]|$)/)?.[0];
  return value || null;
}

// Launcher-owned relay (backend/remote-relay.mjs). Installed only by the
// managed app worker; direct server runs and tests spawn Tailscale themselves.
let installedRelay = null;
export function setRemoteRelay(value) { installedRelay = value || null; }

// The one Funnel command line, shared with the launcher-owned relay.
export function tailscaleLaunchCommand(port, { programFiles = process.env.ProgramFiles || 'C:\\Program Files' } = {}) {
  if (!Number.isSafeInteger(port) || port < 1024 || port > 65535 || port === 4173) throw fail('remote_tailscale_target_invalid', 'The dedicated MCP listener is unavailable.');
  return { executable: win32.join(programFiles, 'Tailscale', 'tailscale.exe'), args: ['funnel', '--https=443', 'http://127.0.0.1:' + port],
    options: { windowsHide: true, shell: false, env: safeEnvironment(process.env), stdio: ['ignore', 'pipe', 'pipe'] } };
}

// No PATH lookup or user-supplied executable/target is accepted by the API.
// Tailscale's machine status is projected immediately; AuthURL, addresses,
// peers, user identity and all other fields never leave this helper.
export function createTailscaleFunnel({ platform = process.platform, programFiles = process.env.ProgramFiles || 'C:\\Program Files',
  executeImpl = execute, spawnImpl = spawn, lstatImpl = lstat, cacheMs = 2000, nowImpl = Date.now, relay = installedRelay } = {}) {
  const executable = win32.join(programFiles, 'Tailscale', 'tailscale.exe');
  let cached = null, checking = null;
  async function run(args) {
    return executeImpl(executable, args, { windowsHide: true, shell: false, timeout: 15000, maxBuffer: 2_000_000,
      env: safeEnvironment(process.env) });
  }
  async function status({ fresh = false } = {}) {
    if (!fresh && cached && nowImpl() - cached.time < cacheMs) return structuredClone(cached.value);
    if (checking) return checking;
    checking = (async () => {
      const value = { installed: false, loggedIn: false, hostname: null, ready: false, checkedAt: new Date(nowImpl()).toISOString(), lastError: null };
      if (platform !== 'win32' || !win32.isAbsolute(programFiles)) {
        value.lastError = { code: 'remote_tailscale_unsupported', message: 'Managed Tailscale connections currently support Windows.' }; return value;
      }
      try { const info = await lstatImpl(executable); if (!info.isFile() || info.isSymbolicLink()) throw missing(); }
      catch { value.lastError = { code: 'remote_tailscale_required', message: missing().message }; return value; }
      value.installed = true;
      try {
        const { stdout } = await run(['status', '--json', '--peers=false']);
        const raw = JSON.parse(stdout);
        value.loggedIn = raw?.BackendState === 'Running';
        value.hostname = value.loggedIn ? tailscaleHostname(raw?.Self?.DNSName) : null;
        value.ready = value.loggedIn && Boolean(value.hostname);
        if (!value.loggedIn) value.lastError = { code: 'remote_tailscale_login_required', message: 'Open Tailscale and sign in before starting this connection.' };
        else if (!value.hostname) value.lastError = { code: 'remote_tailscale_hostname_required', message: 'Tailscale has not provided a valid device HTTPS hostname yet.' };
      } catch { value.lastError = { code: 'remote_tailscale_status_unavailable', message: 'The Tailscale service did not return its status. Open Tailscale and retry.' }; }
      return value;
    })().then(value => { cached = { time: nowImpl(), value }; return structuredClone(value); }).finally(() => { checking = null; });
    return checking;
  }
  async function launch({ port, hostname }) {
    if (!Number.isSafeInteger(port) || port < 1024 || port > 65535 || port === 4173) throw fail('remote_tailscale_target_invalid', 'The dedicated MCP listener is unavailable.');
    const current = await status({ fresh: true });
    if (!current.ready) throw fail(current.lastError.code, current.lastError.message);
    if (current.hostname !== hostname || !tailscaleHostname(hostname)) throw fail('remote_tailscale_identity_changed', 'The Tailscale device address changed. Refresh and start the connection again.');
    // After an app restart the launcher still holds this device's Funnel
    // session; take it over instead of refusing our own 443 listener.
    if (relay) { const adopted = await relay.adopt({ hostname, targetPort: port }); if (adopted) return adopted; }
    let configuration;
    try { configuration = JSON.parse((await run(['funnel', 'status', '--json'])).stdout); }
    catch { throw fail('remote_tailscale_configuration_unavailable', 'Could not check existing Tailscale sharing. No sharing settings were changed.'); }
    // A foreground session is owned by its CLI process and disappears when it
    // exits. Refuse an existing 443 listener rather than replacing a user's
    // Serve/Funnel route; never use the global reset/off commands.
    const occupied = item => item && typeof item === 'object' && (
      Object.hasOwn(item.TCP || {}, '443') || Object.keys(item.Web || {}).some(key => key.endsWith(':443'))
      || Object.keys(item.AllowFunnel || {}).some(key => key.endsWith(':443'))
      || Object.values(item.Foreground || {}).some(child => occupied(child)));
    if (occupied(configuration)) throw fail('remote_tailscale_port_in_use', 'Tailscale HTTPS port 443 is already used by another sharing configuration. Stop that sharing before starting AWIW.');
    if (relay) return relay.spawn({ hostname, targetPort: port });
    const command = tailscaleLaunchCommand(port, { programFiles });
    return spawnImpl(command.executable, command.args, command.options);
  }
  return { status, launch };
}
