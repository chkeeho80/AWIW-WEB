import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { resolve, join, sep } from 'node:path';
import { createAiConnections, tunnelEnvironment, acquireWindowsTunnelLease } from '../backend/ai-connections.mjs';
import { createTunnelCredentials } from '../backend/mcp-tunnel-credentials.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { partnerToolCount } from '../mcp/permission-catalog.mjs';

const id = 'tunnel_0123456789abcdef0123456789abcdef';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check) { for (let i = 0; i < 100; i++) { if (await check()) return; await pause(5); } throw new Error('State did not settle.'); }
async function fixture(t, options = {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'managed-mcp-connections-2026-10-19', 'unit-tests');
  const dataDir = await mkdtemp(join(parent, 'data-'));
  const { storedSettings, ...overrides } = options;
  if (storedSettings) {
    await mkdir(join(dataDir, 'ai-connections/openai'), { recursive: true });
    await writeFile(join(dataDir, 'ai-connections/openai/settings.json'), JSON.stringify(storedSettings));
  }
  const calls = [], stops = [];
  let key = '', storage = 'none', installed = true;
  const credentials = { status: () => ({ configured: !!key, storage: key ? storage : 'none' }),
    set: async (value, { remember = false } = {}) => { key = value; storage = remember ? 'windows-dpapi' : 'session'; },
    setStorage: async remember => { storage = remember ? 'windows-dpapi' : 'session'; },
    get: async () => key, remove: async () => { key = ''; storage = 'none'; }, close: async () => { key = ''; storage = 'none'; } };
  const client = { executablePath: join(dataDir, 'official.exe'), status: async () => ({ installed, supported: true, version: '0.0.16', downloadBytes: 28122468 }), install: async () => { installed = true; } };
  const spawnImpl = (executable, args, spawnOptions) => {
    const child = new EventEmitter(); child.pid = 998877; child.exitCode = null; child.signalCode = null;
    child.stdout = new PassThrough(); child.stderr = new PassThrough();
    calls.push({ executable, args, options: spawnOptions, child });
    const at = args.indexOf('--health.url-file');
    if (at >= 0) void writeFile(args[at + 1], 'http://127.0.0.1:47531');
    if (args[0] === 'doctor') setTimeout(() => { child.exitCode = 0; child.emit('close', 0); }, 5);
    return child;
  };
  const serviceOptions = { dataDir, appRoot: resolve('.'), getBaseUrl: () => 'http://127.0.0.1:4173', platform: 'win32', arch: 'x64',
    clientFactory: () => client, credentialsFactory: async () => credentials,
    listClients: async () => [], acquireRuntimeLease: async () => async () => {}, spawnImpl, stopChild: async child => { stops.push(child); child.exitCode = 0; child.emit('close', 0); },
    fetchImpl: async () => new Response('ready'), authChecker: async () => ({ ok: true }), authCheckIntervalMs: 120000,
    pollMs: 100_000, stopTimeoutMs: 25, ...overrides };
  const service = await createAiConnections(serviceOptions), services = [service];
  const reopen = async () => { const next = await createAiConnections(serviceOptions); services.push(next); return next; };
  t.after(async () => { for (const item of services.toReversed()) await item.close(); assert.ok(resolve(dataDir).startsWith(resolve(parent) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  const post = (action, body = {}) => service.handle({ method: 'POST', path: '/api/ai-connections/openai/' + action, body });
  return { service, post, calls, stops, dataDir, credentials, client, reopen, setInstalled: value => { installed = value; } };
}

test('common local config uses the actual AWIW port and exposes no remote URL fiction', async t => {
  const { service } = await fixture(t, { getBaseUrl: () => 'http://127.0.0.1:49233' });
  const status = await service.snapshot();
  assert.equal(status.local.transport, 'stdio'); assert.equal(status.local.toolCount, 7);
  assert.ok(status.local.config.mcpServers['awiw-local'].args.includes('http://127.0.0.1:49233'));
  assert.ok(status.local.codexToml.includes('planning-readonly'));
  const app = status.local.app, plain = status.local.config.mcpServers['awiw-local'], full = app.config.mcpServers['awiw-local'];
  assert.equal(app.profile, 'partner'); assert.equal(app.toolCount, partnerToolCount(['app-use']));
  assert.deepEqual(full.args, [status.local.entryPoint, '--url', 'http://127.0.0.1:49233', '--profile', 'partner', '--capabilities', 'app-use']);
  assert.equal(full.command, plain.command); assert.equal(full.cwd, plain.cwd);
  assert.ok(!plain.args.includes('app-use')); assert.match(app.codexToml, /"--capabilities","app-use"/);
  assert.equal(status.openai.runtime.state, 'stopped'); assert.equal(status.openai.configuration.credential.configured, false);
  assert.equal(status.openai.configuration.allowImageGeneration, false);
  assert.equal(status.openai.profile, 'planning-readonly'); assert.equal(status.openai.toolCount, 7);
  assert.equal(status.openai.capabilities.imageGenerationUpdate, true);
});

test('configuration rejects arbitrary endpoints, commands, keys and wrong methods', async t => {
  const { post, service, calls } = await fixture(t);
  for (const body of [{ tunnelId: id, command: 'whoami' }, { tunnelId: 'https://other.example/' }, { tunnelId: id, apiKey: 'bad\nkeyxxxxxxxx' }, { tunnelId: id, rememberKey: 'yes' }]) {
    await assert.rejects(post('config', body), { statusCode: 400 });
  }
  await assert.rejects(post('start', { force: true }), { statusCode: 400 });
  await assert.rejects(service.handle({ method: 'GET', path: '/api/ai-connections/openai/start' }), { statusCode: 405 });
  await assert.rejects(post('arbitrary'), { statusCode: 404 }); assert.equal(calls.length, 0);
});

test('key is absent from persisted settings, profile, argv, responses and unrelated child env', async t => {
  const { post, service, dataDir, calls } = await fixture(t);
  const key = 'test-private-key-never-echoed-123456';
  await post('config', { tunnelId: id, apiKey: key }); await post('start');
  await until(() => calls.length === 1);
  const call = calls[0], profile = await readFile(call.args[call.args.indexOf('--profile-file') + 1], 'utf8');
  assert.equal(call.options.env.CONTROL_PLANE_API_KEY, key); assert.equal(call.options.windowsHide, true); assert.equal(call.options.shell, false);
  assert.equal(call.options.env.AWIW_TUNNEL_AWIW_URL, 'http://127.0.0.1:4173');
  assert.equal(call.options.env.AWIW_TUNNEL_PROFILE, 'planning-readonly');
  assert.equal(call.options.env.AWIW_TUNNEL_TOOL_PRESENTATION, undefined);
  for (const value of [profile, JSON.stringify(call.args), JSON.stringify(await service.snapshot()), await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')]) assert.equal(value.includes(key), false);
  assert.ok(profile.includes('env:CONTROL_PLANE_API_KEY')); assert.ok(profile.includes('tunnel-stdio.mjs'));
  const env = tunnelEnvironment(key, 'http://127.0.0.1:4173', { PATH: 'safe', OPENAI_API_KEY: 'other', NODE_OPTIONS: '--inspect', CIVITAI_TOKEN: 'secret', AWIW_TUNNEL_PROFILE: 'image-create' });
  assert.deepEqual(Object.keys(env).sort(), ['AWIW_TUNNEL_AWIW_URL', 'AWIW_TUNNEL_PROFILE', 'CONTROL_PLANE_API_KEY', 'PATH']);
  assert.equal(env.AWIW_TUNNEL_PROFILE, 'planning-readonly');
  assert.equal(tunnelEnvironment(key, 'http://127.0.0.1:4173', {}, 'image-create').AWIW_TUNNEL_PROFILE, 'image-create');
  assert.throws(() => tunnelEnvironment(key, 'http://127.0.0.1:4173', {}, 'all-tools'), TypeError);
});

test('process presence, liveness and readiness are distinct; stop only targets the owned child', async t => {
  let ready = false;
  const { post, service, calls, stops } = await fixture(t, { fetchImpl: async url => new Response('status', { status: url.endsWith('/readyz') && !ready ? 503 : 200 }) });
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' }); await post('start'); await until(() => calls.length === 1);
  await until(async () => { await service.refresh(); return (await service.snapshot()).openai.runtime.health; });
  assert.equal((await service.snapshot()).openai.runtime.state, 'running');
  ready = true; await service.refresh(); assert.equal((await service.snapshot()).openai.runtime.state, 'ready');
  await assert.rejects(post('start'), { statusCode: 409 });
  await assert.rejects(post('config', { tunnelId: id }), { statusCode: 409 });
  await post('check'); assert.equal((await service.snapshot()).diagnostic.ok, true);
  await post('stop'); assert.deepEqual(stops, [calls[0].child]); assert.equal((await service.snapshot()).openai.runtime.state, 'stopped');
});

test('local health cannot override a rejected runtime key; running Check revalidates the same saved connection', async t => {
  let authentication = { ok: false, code: 'mcp_key_rejected', httpStatus: 401 }, attempts = 0;
  const f = await fixture(t, { authChecker: async () => { attempts++; return authentication; } });
  await f.post('config', { tunnelId: id, apiKey: 'synthetic-private-key-123456', rememberKey: true });
  const saved = await readFile(join(f.dataDir, 'ai-connections/openai/settings.json'), 'utf8');
  await f.post('start');
  await until(async () => (await f.service.snapshot()).openai.runtime.controlPlane.state === 'rejected');
  let current = (await f.service.snapshot()).openai;
  assert.equal(current.runtime.localReady, true); assert.equal(current.runtime.health, true);
  assert.equal(current.runtime.ready, false); assert.equal(current.runtime.state, 'error');
  assert.equal(current.runtime.controlPlane.httpStatus, 401);
  assert.equal(current.runtime.lastError.code, 'mcp_key_rejected');
  assert.equal(current.configuration.credential.storage, 'windows-dpapi');
  await f.service.refresh(); assert.equal(attempts, 1, 'Regular refresh uses the bounded auth cache');
  authentication = { ok: true };
  const checked = await f.post('check');
  assert.equal(attempts, 2, 'Check probes remote authentication even while the same process is running');
  assert.equal(checked.data.diagnostic.ok, true);
  current = (await f.service.snapshot()).openai;
  assert.equal(current.runtime.ready, true); assert.equal(current.runtime.lastError, null);
  assert.equal(current.runtime.controlPlane.state, 'accepted');
  assert.equal(f.calls.length, 1, 'No daemon restart, new plugin or OAuth approval');
  assert.equal(await readFile(join(f.dataDir, 'ai-connections/openai/settings.json'), 'utf8'), saved);
});

test('a key that stops working during the same process lifetime loses Ready after the bounded auth interval', async t => {
  let clock = 1000, attempts = 0, authentication = { ok: true };
  const f = await fixture(t, { nowImpl: () => clock, authCheckIntervalMs: 120000,
    authChecker: async () => { attempts++; return authentication; } });
  await f.post('config', { tunnelId: id, apiKey: 'synthetic-key-123456' }); await f.post('start');
  await until(async () => (await f.service.snapshot()).openai.runtime.ready);
  authentication = { ok: false, code: 'mcp_access_denied', httpStatus: 403 };
  clock = 120999; await f.service.refresh(); assert.equal(attempts, 1);
  clock = 121000; await f.service.refresh();
  const runtime = (await f.service.snapshot()).openai.runtime;
  assert.equal(attempts, 2); assert.equal(runtime.ready, false);
  assert.equal(runtime.controlPlane.code, 'mcp_access_denied'); assert.equal(runtime.controlPlane.httpStatus, 403);
  assert.equal(f.calls.length, 1);
});

test('stopped doctor validates configuration without claiming runtime authentication or polling succeeded', async t => {
  let pollChecks = 0;
  const f = await fixture(t, { authChecker: async () => { pollChecks++; return { ok: true }; } });
  await f.post('config', { tunnelId: id, apiKey: 'synthetic-key-123456' });
  const checked = await f.post('check');
  assert.equal(checked.data.diagnostic.ok, true);
  assert.equal(checked.data.openai.runtime.controlPlane.state, 'unknown');
  assert.equal(checked.data.openai.runtime.ready, false);
  assert.equal(checked.data.openai.runtime.pid, null); assert.equal(f.calls.length, 1);
  assert.equal(pollChecks, 0); assert.match(checked.data.diagnostic.message, /configuration check/);
});

test('stopping during remote authentication aborts the check and a late success cannot resurrect Ready', async t => {
  let arrived, finish;
  const waiting = new Promise(resolve => { arrived = resolve; });
  const f = await fixture(t, { authChecker: ({ signal }) => new Promise(resolve => {
    finish = resolve; arrived(); signal.addEventListener('abort', () => resolve({ ok: false, code: 'mcp_control_plane_unavailable' }), { once: true });
  }) });
  await f.post('config', { tunnelId: id, apiKey: 'synthetic-key-123456' }); await f.post('start');
  await waiting; await f.post('stop'); finish({ ok: true });
  const runtime = (await f.service.snapshot()).openai.runtime;
  assert.equal(runtime.ready, false); assert.equal(runtime.pid, null); assert.equal(runtime.state, 'stopped');
});

test('remote diagnostic exceptions are unavailable, never a locally healthy Ready or a raw error leak', async t => {
  const secret = 'private-upstream-error';
  const f = await fixture(t, { authChecker: async () => { throw new Error(secret); } });
  await f.post('config', { tunnelId: id, apiKey: 'synthetic-key-123456' }); await f.post('start');
  await until(async () => (await f.service.snapshot()).openai.runtime.controlPlane.state === 'unavailable');
  const current = await f.service.snapshot();
  assert.equal(current.openai.runtime.localReady, true); assert.equal(current.openai.runtime.ready, false);
  assert.equal(current.openai.runtime.state, 'running'); assert.equal(JSON.stringify(current).includes(secret), false);
});

test('missing client/key and external process conflicts never spawn or terminate another process', async t => {
  const external = [778899];
  const { post, service, calls, stops, setInstalled } = await fixture(t, { listClients: async () => external });
  await post('config', { tunnelId: id }); await post('start');
  await until(async () => (await service.snapshot()).openai.runtime.state === 'error');
  assert.equal((await service.snapshot()).openai.runtime.lastError.code, 'mcp_key_required');
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' }); setInstalled(false); await post('start');
  await until(async () => (await service.snapshot()).openai.runtime.state === 'error');
  assert.equal((await service.snapshot()).openai.runtime.lastError.code, 'mcp_client_required');
  setInstalled(true); await post('start'); await until(async () => (await service.snapshot()).openai.runtime.state === 'error');
  assert.equal((await service.snapshot()).openai.runtime.lastError.code, 'mcp_external_running');
  assert.equal(calls.length, 0); assert.equal(stops.length, 0);
});

test('stop during preparation cancels spawning and does not leave a stale owner', async t => {
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  const { post, service, calls } = await fixture(t, { listClients: async () => { await waiting; return []; } });
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' }); await post('start');
  const stop = post('stop'); release(); await stop;
  assert.equal(calls.length, 0); assert.equal((await service.snapshot()).openai.runtime.state, 'stopped');
});

test('error without close retains ownership; unconfirmed stop blocks a second process', async t => {
  const { post, service, calls } = await fixture(t, { stopChild: async () => {} });
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' }); await post('start'); await until(() => calls.length === 1);
  calls[0].child.emit('error', new Error('key material should never be logged'));
  await assert.rejects(post('stop'), { code: 'mcp_stop_unconfirmed' });
  await assert.rejects(post('start'), { statusCode: 409 }); assert.equal(calls.length, 1);
  calls[0].child.exitCode = 1; calls[0].child.emit('close', 1);
  await until(async () => (await service.snapshot()).openai.runtime.pid === null);
});

test('an OS ownership conflict never adopts or kills an existing process', async t => {
  const { post, service, calls, stops } = await fixture(t, { acquireRuntimeLease: async () => { throw Object.assign(new Error('Another instance owns this tunnel.'), { statusCode: 409, code: 'mcp_external_running' }); } });
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' });
  await post('start');
  await until(async () => (await service.snapshot()).openai.runtime.state === 'error');
  assert.equal((await service.snapshot()).openai.runtime.lastError.code, 'mcp_external_running'); assert.equal(calls.length, 0); assert.equal(stops.length, 0);
});

test('official doctor is a bounded non-logging operation, and key removal preserves tunnel ID', async t => {
  const { post, service, calls } = await fixture(t);
  await post('config', { tunnelId: id, apiKey: 'private-test-key-123456' });
  const result = await post('check'); assert.equal(result.data.diagnostic.ok, true); assert.equal(calls[0].args[0], 'doctor');
  await post('credential/remove'); const state = await service.snapshot();
  assert.equal(state.openai.configuration.tunnelId, id); assert.equal(state.openai.configuration.credential.configured, false);
});

test('unsupported managed platforms still provide common local MCP settings', async t => {
  const { post, service } = await fixture(t, { platform: 'linux' });
  assert.equal((await service.snapshot()).openai.supported, false);
  await assert.rejects(post('start'), { code: 'mcp_platform_unsupported' });
});

test('storage-only changes retain the exact running process, key and diagnostics without leaking the key', async t => {
  const { post, service, calls, stops, credentials } = await fixture(t);
  const key = 'storage-mode-test-key-123456';
  await post('config', { tunnelId: id, apiKey: key }); await post('start');
  await until(async () => { await service.refresh(); return (await service.snapshot()).openai.runtime.ready; });
  await post('check'); const before = await service.snapshot();
  assert.equal(before.openai.capabilities.credentialStorageUpdate, true);
  const saved = await post('credential/storage', { rememberKey: true });
  assert.equal(saved.data.openai.configuration.credential.storage, 'windows-dpapi');
  assert.equal(saved.data.openai.runtime.pid, before.openai.runtime.pid);
  assert.equal(saved.data.openai.runtime.state, 'ready'); assert.equal(saved.data.openai.runtime.ready, true);
  assert.deepEqual(saved.data.diagnostic, before.diagnostic);
  assert.equal(JSON.stringify(saved).includes(key), false); assert.equal(await credentials.get(), key);
  const session = await post('credential/storage', { rememberKey: false });
  assert.equal(session.data.openai.configuration.credential.storage, 'session'); assert.equal(session.data.openai.configuration.credential.configured, true);
  assert.equal(await credentials.get(), key); assert.equal(calls.length, 1); assert.equal(stops.length, 0);
  await assert.rejects(post('config', { tunnelId: id, apiKey: 'replacement-key-1234' }), { statusCode: 409 });
  await assert.rejects(post('credential/remove'), { statusCode: 409 });
});

test('storage endpoint rejects missing keys, non-boolean flags and hidden credential replacement fields', async t => {
  const { post, calls } = await fixture(t);
  await assert.rejects(post('credential/storage', { rememberKey: true }), { code: 'mcp_key_required' });
  for (const body of [{}, { rememberKey: 'true' }, { rememberKey: true, apiKey: 'replacement-key-1234' }, { rememberKey: false, tunnelId: id }]) {
    await assert.rejects(post('credential/storage', body), { statusCode: 400 });
  }
  assert.equal(calls.length, 0);
});

test('storage write failure preserves a ready connection and its prior storage mode', async t => {
  const { post, service, credentials, calls, stops } = await fixture(t);
  await post('config', { tunnelId: id, apiKey: 'storage-mode-test-key-123456' }); await post('start');
  await until(async () => { await service.refresh(); return (await service.snapshot()).openai.runtime.ready; });
  const pid = (await service.snapshot()).openai.runtime.pid;
  credentials.setStorage = async () => { throw new Error('Raw fixture error must stay private'); };
  await assert.rejects(post('credential/storage', { rememberKey: true }), error => error.code === 'mcp_storage_save_failed' && !error.message.includes('Raw fixture'));
  const state = await service.snapshot(); assert.equal(state.openai.configuration.credential.storage, 'session');
  assert.equal(state.openai.runtime.pid, pid); assert.equal(state.openai.runtime.ready, true);
  assert.equal(calls.length, 1); assert.equal(stops.length, 0);
});

test('a pending storage change blocks conflicting writes, allows Stop, and settles before credential shutdown', async t => {
  const { post, service, credentials, stops } = await fixture(t);
  await post('config', { tunnelId: id, apiKey: 'storage-mode-test-key-123456' }); await post('start');
  await until(async () => (await service.snapshot()).openai.runtime.pid !== null);
  let release, completed = false, credentialClosed = false;
  const original = credentials.setStorage;
  credentials.setStorage = async remember => { await new Promise(resolve => { release = resolve; }); await original(remember); completed = true; };
  credentials.close = async () => { assert.equal(completed, true); credentialClosed = true; };
  const update = post('credential/storage', { rememberKey: true }); await until(() => Boolean(release));
  await assert.rejects(post('credential/storage', { rememberKey: false }), { statusCode: 409 });
  await assert.rejects(post('start'), { statusCode: 409 });
  await assert.rejects(post('config', { tunnelId: id }), { statusCode: 409 });
  await assert.rejects(post('credential/remove'), { statusCode: 409 });
  await post('stop'); assert.equal(stops.length, 1);
  const close = service.close(); await pause(10); assert.equal(credentialClosed, false);
  release(); await update; await close; assert.equal(credentialClosed, true);
});

test('legacy connection settings stay manual and construction never starts the saved tunnel', async t => {
  const { service, calls } = await fixture(t, { storedSettings: { version: 1, tunnelId: id, autoStart: true } });
  const state = await service.snapshot();
  assert.equal(state.openai.configuration.tunnelId, id);
  assert.equal(state.openai.configuration.autoStart, false);
  assert.equal(state.openai.capabilities.startupUpdate, true);
  assert.equal(await service.restore(), false); assert.equal(calls.length, 0);
});

test('image generation permission is an explicit stopped-tunnel change without key reads or replacement', async t => {
  const { service, post, dataDir, credentials, calls } = await fixture(t);
  const key = 'preserved-image-permission-key-123456';
  await post('config', { tunnelId: id, apiKey: key, rememberKey: true });
  await post('startup', { autoStart: true });
  credentials.get = async () => { throw new Error('A permission change must not read the key.'); };
  credentials.set = async () => { throw new Error('A permission change must not replace the key.'); };
  const enabled = (await post('image-permission', { allowImageGeneration: true })).data;
  assert.equal(enabled.openai.configuration.tunnelId, id); assert.equal(enabled.openai.configuration.autoStart, true);
  assert.equal(enabled.openai.configuration.credential.storage, 'windows-dpapi');
  assert.equal(enabled.openai.configuration.allowImageGeneration, true);
  assert.equal(enabled.openai.profile, 'image-create'); assert.equal(enabled.openai.toolCount, 11);
  assert.equal(enabled.local.profile, 'planning-readonly'); assert.equal(enabled.local.toolCount, 7);
  assert.ok(enabled.local.config.mcpServers['awiw-local'].args.includes('planning-readonly'));
  assert.equal(JSON.stringify(enabled).includes(key), false);
  assert.deepEqual(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')),
    { version: 3, tunnelId: id, autoStart: true, allowImageGeneration: true });
  await post('config', { tunnelId: id });
  await post('startup', { autoStart: false });
  await post('credential/storage', { rememberKey: false });
  assert.equal((await service.snapshot()).openai.configuration.allowImageGeneration, true);
  assert.equal(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).allowImageGeneration, true);
  assert.equal(calls.length, 0);
});

test('image permission rejects implicit grants, extra fields and active or preparing connections', async t => {
  const { service, post, calls, stops } = await fixture(t);
  for (const body of [{}, { allowImageGeneration: 'true' }, { allowImageGeneration: 1 },
    { allowImageGeneration: true, apiKey: 'replacement-key-1234' }, { allowImageGeneration: true, tunnelId: id }]) {
    await assert.rejects(post('image-permission', body), { statusCode: 400 });
  }
  await assert.rejects(post('config', { tunnelId: id, allowImageGeneration: true }), { statusCode: 400 });
  await post('config', { tunnelId: id, apiKey: 'active-image-permission-key-123456' });
  await post('start');
  await assert.rejects(post('image-permission', { allowImageGeneration: true }), { statusCode: 409 });
  await until(async () => { await service.refresh(); return (await service.snapshot()).openai.runtime.ready; });
  const before = await service.snapshot();
  await assert.rejects(post('image-permission', { allowImageGeneration: true }), { statusCode: 409 });
  const after = await service.snapshot();
  assert.equal(after.openai.configuration.allowImageGeneration, false);
  assert.equal(after.openai.runtime.pid, before.openai.runtime.pid);
  assert.equal(after.openai.runtime.ready, true); assert.equal(calls.length, 1); assert.equal(stops.length, 0);
  await post('stop');
  await post('image-permission', { allowImageGeneration: true });
  await post('start'); await until(() => calls.length === 2);
  assert.equal(calls[1].options.env.AWIW_TUNNEL_PROFILE, 'image-create');
  await post('stop');
  await post('image-permission', { allowImageGeneration: false });
  await post('start'); await until(() => calls.length === 3);
  assert.equal(calls[2].options.env.AWIW_TUNNEL_PROFILE, 'planning-readonly');
  assert.equal((await service.snapshot()).openai.toolCount, 7);
});

test('old settings preserve automatic startup without granting new image permission', async t => {
  for (const version of [1, 2, 3, 99]) {
    const { service, calls } = await fixture(t, { storedSettings: { version, tunnelId: id, autoStart: true, allowImageGeneration: true } });
    const state = await service.snapshot();
    assert.equal(state.openai.configuration.tunnelId, id);
    assert.equal(state.openai.configuration.autoStart, [2, 3].includes(version));
    assert.equal(state.openai.configuration.allowImageGeneration, version === 3);
    assert.equal(calls.length, 0);
  }
  const invalid = await fixture(t, { storedSettings: { version: 3, tunnelId: id, autoStart: 'true', allowImageGeneration: 'true' } });
  assert.equal((await invalid.service.snapshot()).openai.configuration.autoStart, false);
  assert.equal((await invalid.service.snapshot()).openai.configuration.allowImageGeneration, false);
});

test('an idle failed connection permits image preference recovery without starting or reading a key', async t => {
  const { service, post, calls, stops, credentials } = await fixture(t);
  await post('config', { tunnelId: id }); await post('start');
  await until(async () => (await service.snapshot()).openai.runtime.state === 'error');
  const before = (await service.snapshot()).openai.runtime;
  assert.equal(before.pid, null); assert.equal(before.lastError.code, 'mcp_key_required');
  credentials.get = async () => { throw new Error('An idle error preference update must not read a key.'); };
  const updated = (await post('image-permission', { allowImageGeneration: true })).data;
  assert.equal(updated.openai.configuration.allowImageGeneration, true);
  assert.equal(updated.openai.configuration.credential.configured, false);
  assert.deepEqual(updated.openai.runtime, before);
  assert.equal(updated.openai.profile, 'image-create');
  assert.equal(calls.length, 0); assert.equal(stops.length, 0);
});

test('failed image permission persistence does not grant or revoke access or touch saved credentials', async t => {
  for (const initial of [false, true]) {
    const { service, post, dataDir, credentials, calls } = await fixture(t,
      { storedSettings: { version: 3, tunnelId: id, autoStart: true, allowImageGeneration: initial } });
    await credentials.set('unchanged-image-permission-key-123456', { remember: true });
    await mkdir(join(dataDir, 'ai-connections/openai/settings.json.tmp'));
    await assert.rejects(post('image-permission', { allowImageGeneration: !initial }));
    const state = await service.snapshot();
    assert.equal(state.openai.configuration.allowImageGeneration, initial);
    assert.equal(state.openai.configuration.autoStart, true);
    assert.equal(state.openai.configuration.credential.storage, 'windows-dpapi');
    assert.equal(await credentials.get(), 'unchanged-image-permission-key-123456');
    assert.equal(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).allowImageGeneration, initial);
    assert.equal(calls.length, 0);
  }
});

test('automatic connection requires a saved DPAPI key, installed client and supported platform', async t => {
  const { post, service, calls, dataDir, setInstalled } = await fixture(t);
  await assert.rejects(post('startup', { autoStart: true }), { code: 'mcp_tunnel_required' });
  await post('config', { tunnelId: id });
  await assert.rejects(post('startup', { autoStart: true }), { code: 'mcp_saved_key_required' });
  await post('config', { tunnelId: id, apiKey: 'session-only-test-key-123456' });
  await assert.rejects(post('startup', { autoStart: true }), { code: 'mcp_saved_key_required' });
  assert.equal((await service.snapshot()).openai.configuration.credential.storage, 'session');
  assert.equal((await service.snapshot()).openai.configuration.autoStart, false);
  await assert.rejects(readFile(join(dataDir, 'ai-connections/openai/credentials.dpapi.json')), { code: 'ENOENT' });
  await post('credential/storage', { rememberKey: true });
  setInstalled(false);
  await assert.rejects(post('startup', { autoStart: true }), { code: 'mcp_client_required' });
  assert.equal(calls.length, 0);
  const unsupported = await fixture(t, { platform: 'linux' });
  await assert.rejects(unsupported.post('startup', { autoStart: true }), { code: 'mcp_platform_unsupported' });
  await unsupported.post('startup', { autoStart: false });
});

test('startup changes accept only the explicit boolean preference and retain the running process', async t => {
  const { post, service, calls, stops, dataDir } = await fixture(t);
  for (const body of [{}, { autoStart: 'true' }, { autoStart: 1 }, { autoStart: true, apiKey: 'new-key-1234' }, { autoStart: true, tunnelId: id }]) {
    await assert.rejects(post('startup', body), { statusCode: 400 });
  }
  await post('config', { tunnelId: id, apiKey: 'saved-running-key-123456', rememberKey: true });
  await post('start');
  await until(async () => { await service.refresh(); return (await service.snapshot()).openai.runtime.ready; });
  await post('check'); const before = await service.snapshot();
  const enabled = await post('startup', { autoStart: true });
  assert.equal(enabled.data.openai.configuration.autoStart, true);
  assert.deepEqual(enabled.data.openai.runtime, before.openai.runtime);
  assert.deepEqual(enabled.data.diagnostic, before.diagnostic);
  assert.deepEqual(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')), { version: 3, tunnelId: id, autoStart: true, allowImageGeneration: false });
  await post('startup', { autoStart: false });
  assert.equal((await service.snapshot()).openai.configuration.autoStart, false);
  assert.equal((await service.snapshot()).openai.runtime.pid, before.openai.runtime.pid);
  assert.equal(calls.length, 1); assert.equal(stops.length, 0);
});

test('saved automatic connection restores the exact identity after recreation without exposing the key', async t => {
  const protectedKeys = new Map(); let sequence = 0, unprotectCount = 0;
  const credentialsFactory = args => createTunnelCredentials({ ...args,
    protect: async value => { const ciphertext = Buffer.from('fake-DPAPI-record-' + ++sequence).toString('base64'); protectedKeys.set(ciphertext, value); return ciphertext; },
    unprotect: async ciphertext => { unprotectCount++; if (!protectedKeys.has(ciphertext)) throw new Error('Synthetic decryption failure'); return protectedKeys.get(ciphertext); } });
  const { service, post, reopen, calls, dataDir } = await fixture(t, { credentialsFactory });
  const key = 'persisted-fake-dpapi-test-key-123456';
  await post('config', { tunnelId: id, apiKey: key, rememberKey: true });
  await post('startup', { autoStart: true });
  await post('image-permission', { allowImageGeneration: true });
  // Saving an ID or replacing an already saved key preserves the opt-in.
  await post('config', { tunnelId: id });
  await post('config', { tunnelId: id, apiKey: key, rememberKey: true });
  await service.close(); const reopened = await reopen();
  assert.equal(calls.length, 0); assert.equal(unprotectCount, 0);
  assert.equal((await reopened.snapshot()).openai.configuration.autoStart, true);
  assert.equal((await reopened.snapshot()).openai.configuration.allowImageGeneration, true);
  assert.equal((await reopened.snapshot()).openai.profile, 'image-create');
  assert.equal(await reopened.restore(), true); await until(() => calls.length === 1);
  const call = calls[0], profile = await readFile(call.args[call.args.indexOf('--profile-file') + 1], 'utf8');
  assert.equal(JSON.parse(profile).control_plane.tunnel_id, id);
  assert.equal(call.options.env.CONTROL_PLANE_API_KEY, key); assert.equal(unprotectCount, 1);
  assert.equal(call.options.env.AWIW_TUNNEL_PROFILE, 'image-create');
  assert.equal(await reopened.restore(), true); assert.equal(calls.length, 1);
  for (const value of [profile, JSON.stringify(call.args), JSON.stringify(await reopened.snapshot()),
    await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8'), await readFile(join(dataDir, 'ai-connections/openai/credentials.dpapi.json'), 'utf8')]) assert.equal(value.includes(key), false);
});

test('key downgrade, key replacement with session storage and removal persist automatic connection off', async t => {
  for (const action of ['downgrade', 'replace', 'remove']) {
    const { service, post, dataDir, credentials } = await fixture(t);
    await post('config', { tunnelId: id, apiKey: 'saved-lifecycle-test-key-123456', rememberKey: true });
    await post('startup', { autoStart: true });
    const method = action === 'downgrade' ? 'setStorage' : action === 'replace' ? 'set' : 'remove';
    const original = credentials[method];
    credentials[method] = async (...args) => {
      assert.equal(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).autoStart, false);
      return original(...args);
    };
    if (action === 'downgrade') await post('credential/storage', { rememberKey: false });
    if (action === 'replace') await post('config', { tunnelId: id, apiKey: 'replacement-session-key-123456' });
    if (action === 'remove') await post('credential/remove');
    assert.equal((await service.snapshot()).openai.configuration.autoStart, false);
    assert.equal(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).autoStart, false);
  }
});

test('failed preference persistence cannot downgrade or remove a key needed for automatic connection', async t => {
  const { service, post, credentials, dataDir } = await fixture(t);
  await post('config', { tunnelId: id, apiKey: 'saved-failclosed-test-key-123456', rememberKey: true });
  await post('startup', { autoStart: true });
  await mkdir(join(dataDir, 'ai-connections/openai/settings.json.tmp'));
  for (const attempt of [() => post('credential/storage', { rememberKey: false }), () => post('credential/remove'),
    () => post('config', { tunnelId: id, apiKey: 'session-replacement-key-123456' })]) await assert.rejects(attempt());
  const state = await service.snapshot();
  assert.equal(state.openai.configuration.autoStart, true);
  assert.equal(state.openai.configuration.credential.storage, 'windows-dpapi');
  assert.equal(await credentials.get(), 'saved-failclosed-test-key-123456');
});

test('a key downgrade failure keeps automatic connection safely disabled and reports accurate saved state', async t => {
  const { service, post, credentials, dataDir } = await fixture(t);
  await post('config', { tunnelId: id, apiKey: 'saved-downgrade-failure-key-123456', rememberKey: true });
  await post('startup', { autoStart: true });
  credentials.setStorage = async () => { throw new Error('Synthetic private storage failure'); };
  await assert.rejects(post('credential/storage', { rememberKey: false }), error => error.code === 'mcp_storage_save_failed'
    && error.message.includes('Refresh') && !error.message.includes('unchanged') && !error.message.includes('private'));
  const state = await service.snapshot();
  assert.equal(state.openai.configuration.autoStart, false);
  assert.equal(state.openai.configuration.credential.storage, 'windows-dpapi');
  assert.equal(await credentials.get(), 'saved-downgrade-failure-key-123456');
  assert.equal(JSON.parse(await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).autoStart, false);
});

test('restore errors remain visible without throwing or altering an external process', async t => {
  const { service, calls, stops } = await fixture(t, { storedSettings: { version: 2, tunnelId: id, autoStart: true } });
  assert.equal(await service.restore(), false);
  const missing = await service.snapshot();
  assert.equal(missing.openai.runtime.state, 'error'); assert.equal(missing.openai.runtime.lastError.code, 'mcp_saved_key_required');
  assert.equal(calls.length, 0); assert.equal(stops.length, 0);
  const external = await fixture(t, { listClients: async () => [123456] });
  await external.post('config', { tunnelId: id, apiKey: 'external-conflict-test-key-123456', rememberKey: true });
  await external.post('startup', { autoStart: true });
  assert.equal(await external.service.restore(), false);
  assert.equal((await external.service.snapshot()).openai.runtime.lastError.code, 'mcp_external_running');
  assert.equal(external.calls.length, 0); assert.equal(external.stops.length, 0);
});

test('Windows OS lease rejects a second owner and permits reuse after close without a PID file', { skip: process.platform !== 'win32' }, async () => {
  const testId = 'test-tunnel-' + process.pid + '-' + Date.now();
  const release = await acquireWindowsTunnelLease(testId);
  try { await assert.rejects(acquireWindowsTunnelLease(testId), { code: 'mcp_external_running' }); }
  finally { await release(); }
  const releaseAgain = await acquireWindowsTunnelLease(testId); await releaseAgain();
});

test('Partner permissions preserve the existing ChatGPT identity and key, restore and reach only the selected managed child', async t => {
  const f=await fixture(t,{storedSettings:{version:3,tunnelId:id,autoStart:true,allowImageGeneration:true}});
  await f.credentials.set('synthetic-saved-partner-key-123456',{remember:true});
  assert.equal((await f.service.snapshot()).openai.profile,'image-create');
  await f.post('tool-permissions',{capabilities:['image-create','assets-content','assets-read']});
  let state=await f.service.snapshot();
  assert.equal(state.openai.profile,'partner'); assert.equal(state.openai.toolCount,15);
  assert.deepEqual(state.openai.toolPermissions.selected,['assets-read','assets-content','image-create']);
  assert.equal(state.openai.configuration.tunnelId,id); assert.equal(state.openai.configuration.autoStart,true);
  assert.equal(state.openai.configuration.credential.storage,'windows-dpapi');
  assert.equal(await f.credentials.get(),'synthetic-saved-partner-key-123456'); assert.equal(f.calls.length,0);
  const reopened=await f.reopen(); state=await reopened.snapshot();
  assert.equal(state.openai.profile,'partner'); assert.equal(state.openai.toolCount,15);
  await reopened.start(); await until(async()=>(await reopened.snapshot()).openai.runtime.ready);
  const child=f.calls.find(item=>item.args.includes('run'));
  assert.ok(child); assert.equal(child.options.env.AWIW_TUNNEL_PROFILE,'partner');
  assert.deepEqual(JSON.parse(child.options.env.AWIW_TUNNEL_CAPABILITIES),['assets-read','assets-content','image-create']);
});

test('Partner capabilities require an explicit supported selection and legacy image toggle preserves other permissions',async t=>{
  const f=await fixture(t);
  for(const capabilities of [undefined,null,true,['unknown'],['image-create','image-create']])await assert.rejects(f.post('tool-permissions',{capabilities}),{statusCode:400});
  await f.post('tool-permissions',{capabilities:['assets-read','image-create']});
  await f.post('image-permission',{allowImageGeneration:false});
  assert.deepEqual((await f.service.snapshot()).openai.toolPermissions.selected,['assets-read']);
  await f.post('tool-permissions',{capabilities:[]});
  assert.equal((await f.service.snapshot()).openai.toolCount,7);
  assert.equal((await f.service.snapshot()).openai.profile,'partner');
});

test('creative permission persists without changing the tunnel, saved key or startup choice', async t => {
  const legacy = ['assets-read', 'assets-content', 'image-create', 'image-edit', 'video-create', 'music-create', 'voice-use'];
  const f = await fixture(t, { storedSettings: { version: 4, tunnelId: id, autoStart: true, allowImageGeneration: true, toolCapabilities: legacy } });
  await f.credentials.set('synthetic-creative-owner-key-123456', { remember: true });
  assert.deepEqual((await f.service.snapshot()).openai.toolPermissions.selected, legacy, 'Loading never silently converts a legacy permission');
  await f.post('tool-permissions', { capabilities: ['creative-use'] });
  let state = await f.service.snapshot();
  assert.deepEqual(state.openai.toolPermissions.selected, ['creative-use']);
  assert.equal(state.openai.toolCount, 31);
  assert.equal(state.openai.configuration.allowImageGeneration, true);
  assert.equal(state.openai.configuration.tunnelId, id);
  assert.equal(state.openai.configuration.autoStart, true);
  assert.equal(await f.credentials.get(), 'synthetic-creative-owner-key-123456');
  await assert.rejects(f.post('image-permission', { allowImageGeneration: false }), { code: 'mcp_creative_permission_required' });
  await assert.rejects(f.post('tool-permissions', { capabilities: ['creative-use', 'image-create'] }), { statusCode: 400 });
  const reopened = await f.reopen(); state = await reopened.snapshot();
  assert.deepEqual(state.openai.toolPermissions.selected, ['creative-use']);
  assert.equal(state.openai.configuration.allowImageGeneration, true);
  await reopened.start(); await until(async () => (await reopened.snapshot()).openai.runtime.ready);
  assert.deepEqual(JSON.parse(f.calls.find(value => value.args.includes('run')).options.env.AWIW_TUNNEL_CAPABILITIES), ['creative-use']);
});

test('invalid explicit saved permissions never fall back to a legacy automatic image connection', async t => {
  for (const toolCapabilities of [undefined, ['unknown'], ['creative-use', 'image-create']]) {
    const f = await fixture(t, { storedSettings: { version: 4, tunnelId: id, autoStart: true, allowImageGeneration: true, toolCapabilities } });
    await f.credentials.set('synthetic-invalid-explicit-key-123456', { remember: true });
    const state = await f.service.snapshot();
    assert.equal(state.openai.runtime.lastError.code, 'mcp_settings_invalid');
    assert.equal(state.openai.configuration.autoStart, false);
    assert.equal(state.openai.configuration.allowImageGeneration, false);
    assert.equal(await f.service.restore(), false);
    assert.equal(f.calls.length, 0);
  }
});

test('full app transition preserves saved creative selection until explicit save and restores the same tunnel/key/autostart', async t => {
  const f = await fixture(t, { storedSettings: { version: 4, tunnelId: id, autoStart: true, allowImageGeneration: true, toolCapabilities: ['creative-use'] } });
  await f.credentials.set('synthetic-app-owner-key-123456', { remember: true });
  assert.deepEqual((await f.service.snapshot()).openai.toolPermissions.selected, ['creative-use']);
  await f.post('tool-permissions', { capabilities: ['app-use'] });
  let state = await f.service.snapshot();
  assert.deepEqual(state.openai.toolPermissions.selected, ['app-use']);
  assert.equal(state.openai.toolCount, partnerToolCount(['app-use']));
  assert.equal(state.openai.configuration.tunnelId, id); assert.equal(state.openai.configuration.autoStart, true);
  assert.equal(await f.credentials.get(), 'synthetic-app-owner-key-123456');
  await assert.rejects(f.post('tool-permissions', { capabilities: ['app-use', 'creative-use'] }), { statusCode: 400 });
  const reopened = await f.reopen(); state = await reopened.snapshot();
  assert.deepEqual(state.openai.toolPermissions.selected, ['app-use']);
  await reopened.start(); await until(async () => (await reopened.snapshot()).openai.runtime.ready);
  const managedEnvironment = f.calls.find(value => value.args.includes('run')).options.env;
  assert.deepEqual(JSON.parse(managedEnvironment.AWIW_TUNNEL_CAPABILITIES), ['app-use']);
  assert.equal(managedEnvironment.AWIW_TUNNEL_TOOL_PRESENTATION, 'gateway');
});
