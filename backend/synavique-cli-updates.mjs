import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

// Synavique uses the AI CLIs installed on this computer. They do not update
// with their desktop apps, and their own "new version" notice only shows in a
// terminal, so a CLI can stay months behind (for example a Codex model list
// that stops at an older model). This checks each CLI against the source it
// was installed from and updates it only when the owner asks.

const NPM_PACKAGE = { codex: '@openai/codex', claude: '@anthropic-ai/claude-code' };
const CHECK_TTL = 12 * 3600_000;
const UPDATE_TIMEOUT = 10 * 60_000;
const VERSION = /\b\d+\.\d+\.\d+(?:[-.][0-9A-Za-z.-]+)?\b/;

export function installMethod(provider, commandPath = '') {
  const lower = String(commandPath).toLowerCase();
  if (lower.includes('\\appdata\\roaming\\npm\\') && NPM_PACKAGE[provider]) return 'npm';
  if (/\\winget\\packages\\[^\\]+_/i.test(commandPath)) return 'winget';
  return 'self';
}
export function wingetId(commandPath = '') {
  const id = /\\WinGet\\Packages\\([A-Za-z0-9.-]+)_/i.exec(commandPath)?.[1];
  return id && /^[A-Za-z0-9][A-Za-z0-9.-]{1,80}$/.test(id) ? id : null;
}
// Numeric comparison of dotted versions; a pre-release suffix sorts lower.
export function newerVersion(latest, current) {
  if (!latest || !current) return false;
  const parts = value => String(value).split(/[-+]/)[0].split('.').map(n => Number.parseInt(n, 10) || 0);
  const a = parts(latest), b = parts(current);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
  }
  return false;
}
// One readable line of an updater's output: the first line naming an error,
// not the end of a stack trace. Home folders are shortened to ~.
export function tidy(text, home = process.env.USERPROFILE || '') {
  const lines = String(text || '').split(home || '\0').join('~').split(/\r?\n/).map(line => line.trim()).filter(line => line && !/^at\s/.test(line));
  const line = lines.find(item => /error|err!|failed|cannot|not found|denied|EBUSY|EPERM|오류|실패/i.test(item)) || lines.at(-1) || '';
  return line.replace(/\s+/g, ' ').slice(0, 240);
}

function run(file, args, { timeout, cwd } = {}) {
  return new Promise(resolve => execFile(file, args, { windowsHide: true, shell: false, timeout, cwd, maxBuffer: 8_000_000 },
    (error, stdout, stderr) => resolve({ code: error ? (typeof error.code === 'number' ? error.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), timedOut: Boolean(error?.killed) })));
}

export function createCliUpdates({ inspect, isBusy = () => false, fetchImpl = fetch, runImpl = run, nowImpl = Date.now,
  nodePath = process.execPath, localAppData = process.env.LOCALAPPDATA || '', appData = process.env.APPDATA || '',
  programFiles = process.env.ProgramFiles || 'C:\\Program Files', exists = existsSync } = {}) {
  const cache = new Map();
  let updating = null;
  // AWIW runs on its own copy of Node (.awiw-data/runtime/AWIW.exe), which has
  // no npm beside it: use the npm of the regular Node installation.
  const npmCli = () => [path.dirname(nodePath), path.join(programFiles, 'nodejs'), appData && path.join(appData, 'npm')]
    .filter(Boolean).map(dir => path.join(dir, 'node_modules', 'npm', 'bin', 'npm-cli.js')).find(file => exists(file)) || null;
  const winget = localAppData ? path.join(localAppData, 'Microsoft', 'WindowsApps', 'winget.exe') : 'winget.exe';

  async function npmLatest(name) {
    const response = await fetchImpl(`https://registry.npmjs.org/${name.replace('/', '%2F')}/latest`, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('registry');
    const version = (await response.json())?.version;
    return VERSION.test(String(version)) ? String(version) : null;
  }
  async function wingetLatest(id) {
    const result = await runImpl(winget, ['list', '--id', id, '--exact', '--source', 'winget', '--disable-interactivity', '--accept-source-agreements'], { timeout: 60000 });
    // The header is localised; the row is "<name> <id> <installed> [<available>]".
    const row = result.stdout.split(/\r?\n/).find(line => line.split(/\s+/).includes(id));
    if (!row) return null;
    const tokens = row.trim().split(/\s+/), at = tokens.indexOf(id);
    const installed = tokens[at + 1], available = tokens[at + 2];
    return VERSION.test(available || '') ? available : VERSION.test(installed || '') ? installed : null;
  }
  async function selfLatest(provider, commandPath) {
    if (provider !== 'grok') return null;
    const result = await runImpl(commandPath, ['update', '--check', '--json'], { timeout: 30000 });
    try { const value = JSON.parse(result.stdout).latestVersion; return VERSION.test(String(value)) ? String(value) : null; } catch { return null; }
  }

  async function checkOne(provider, info, force) {
    const key = provider + '|' + (info.commandPath || '');
    const cached = cache.get(key);
    if (!force && cached && nowImpl() - cached.at < CHECK_TTL && cached.value.current === info.version) return cached.value;
    const method = installMethod(provider, info.commandPath);
    const value = { provider, current: info.version || null, latest: null, updateAvailable: false, method, canUpdate: Boolean(info.installed && info.commandPath), checkedAt: new Date(nowImpl()).toISOString() };
    try {
      value.latest = method === 'npm' ? await npmLatest(NPM_PACKAGE[provider])
        : method === 'winget' ? (wingetId(info.commandPath) ? await wingetLatest(wingetId(info.commandPath)) : null)
          : await selfLatest(provider, info.commandPath);
    } catch { value.error = 'latest_unavailable'; }
    value.updateAvailable = newerVersion(value.latest, value.current);
    // Where the newest version is unknown, the CLI's own update still checks.
    if (!value.latest && !value.error) value.unknownLatest = true;
    cache.set(key, { at: nowImpl(), value });
    return value;
  }

  async function check({ providers, force = false }) {
    const rows = await inspect(force);
    const wanted = rows.filter(row => !providers || providers.includes(row.id) || providers.includes(row.provider));
    return { providers: await Promise.all(wanted.map(row => checkOne(row.id || row.provider, row, force))) };
  }

  async function update(provider) {
    if (updating) { const error = new Error('Another CLI update is running. Wait until it ends.'); error.statusCode = 409; error.code = 'CLI_UPDATE_RUNNING'; throw error; }
    if (isBusy()) { const error = new Error('An AI is answering in Synavique. Update after the answer ends.'); error.statusCode = 409; error.code = 'SYNAVIQUE_BUSY'; throw error; }
    updating = (async () => {
      const info = (await inspect(true)).find(row => (row.id || row.provider) === provider);
      if (!info?.installed || !info.commandPath) { const error = new Error('This CLI is not installed.'); error.statusCode = 409; error.code = 'CLI_NOT_INSTALLED'; throw error; }
      const before = info.version || null, method = installMethod(provider, info.commandPath);
      let result;
      if (method === 'npm') {
        const cli = npmCli();
        result = cli ? await runImpl(nodePath, [cli, 'install', '--global', NPM_PACKAGE[provider] + '@latest', '--no-fund', '--no-audit'], { timeout: UPDATE_TIMEOUT })
          : { code: 1, stdout: '', stderr: 'npm was not found. Install Node.js (with npm) or update the CLI from a terminal.' };
      }
      else if (method === 'winget') {
        const id = wingetId(info.commandPath);
        result = id ? await runImpl(winget, ['upgrade', '--id', id, '--exact', '--source', 'winget', '--silent', '--disable-interactivity', '--accept-package-agreements', '--accept-source-agreements'], { timeout: UPDATE_TIMEOUT })
          : { code: 1, stdout: '', stderr: 'unknown winget package' };
      } else result = await runImpl(info.commandPath, ['update'], { timeout: UPDATE_TIMEOUT });
      const now = (await inspect(true)).find(row => (row.id || row.provider) === provider);
      const after = now?.version || null;
      for (const key of cache.keys()) if (key.startsWith(provider + '|')) cache.delete(key);
      const changed = Boolean(after && after !== before);
      // Updaters report "nothing to upgrade" as a failure (winget does), or end well without having changed anything: a
      // fresh check that knows the newest version decides. Where none can be known, the program's own exit code counts.
      const fresh = changed || !now ? null : await checkOne(provider, now, true);
      const latest = fresh && !fresh.error && !fresh.unknownLatest ? !fresh.updateAvailable : result.code === 0;
      const status = changed ? 'updated' : result.timedOut ? 'timeout' : latest ? 'already_latest' : 'failed';
      return { provider, method, before, after, updated: changed, status, ...(status === 'failed' || status === 'timeout' ? { detail: tidy(result.stderr || result.stdout) } : {}) };
    })();
    try { return await updating; } finally { updating = null; }
  }
  return { check, update, running: () => Boolean(updating) };
}
