import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { mkdtemp, rm, readFile, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { createRemoteAiConnections, remoteTunnelEnvironment } from '../backend/remote-ai-connections.mjs';
import { PLANNING_READONLY_TOOLS } from '../mcp/profiles.mjs';
import { partnerToolCount } from '../mcp/permission-catalog.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const key = 'synthetic_fixture_key_for_remote_1234567890';
const pause = ms => new Promise(resolveDone => setTimeout(resolveDone, ms));
async function until(check) { for (let i = 0; i < 200; i++) { if (await check()) return; await pause(5); } throw new Error('State did not settle'); }
async function fixture(t, overrides = {}, setupChild = () => {}) {
  const parent = await ensureDevelopmentDirectory(undefined, 'remote-mcp-2026-10-19', 'unit-tests');
  const dataDir = await mkdtemp(join(parent, 'data-'));
  const spawns = [], probes = [], lookups = [], closedProtocols = [], protocols = [], approvals = [], denials = [], closedOAuth = [];
  const client = { status: async () => ({ installed: true, supported: true, version: 'fixture', downloadBytes: 0 }),
    executablePath: join(dataDir, 'client', 'tunnel-client.exe'), install: async () => {} };
  const createOptions = { dataDir, getBaseUrl: () => 'http://127.0.0.1:4173', platform: 'win32', arch: 'x64',
    tailscaleFactory: () => ({ status: async () => ({ installed: false, loggedIn: false, hostname: null, ready: false, lastError: { code: 'remote_tailscale_required', message: 'Synthetic fixture: not installed' } }) }),
    clientFactory: () => client, createToken: () => key, probeDelayMs: 5, startTimeoutMs: 1000, stopTimeoutMs: 40,
    oauthFactory: async options => ({ handle: async () => false, validateBearer: async () => false,
      pending: () => [{ id: 'fixture-request-123', clientName: 'Fixture client', redirectOrigin: 'https://claude.ai', scope: 'awiw:planning:read' }],
      approvedCount: () => approvals.length, approve: async id => { approvals.push(id); }, deny: async id => { denials.push(id); },
      close: async () => { closedOAuth.push(options); } }),
    transportFactory: options => {
      protocols.push(options);
      return { handler: async () => Response.json({ result: { tools: [] } }), close: async () => { closedProtocols.push(options); } };
    },
    spawnImpl: (executable, args, options) => {
      const child = new EventEmitter(); child.pid = 45678; child.exitCode = null; child.signalCode = null;
      child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.kill = () => { child.killedByOwner = true; setImmediate(() => { child.exitCode = 0; child.emit('close', 0); }); return true; };
      setupChild(child);
      spawns.push({ executable, args, options, child });
      setImmediate(() => child.stderr.write('https://synthetic-test-relay.trycloudflare.com\nRegistered tunnel connection\n'));
      return child;
    },
    fetchImpl: async (url, options) => { probes.push({ url, options }); return Response.json({ jsonrpc: '2.0', id: 'awiw-remote-check', result: { tools: PLANNING_READONLY_TOOLS.map(name => ({ name })) } }); },
    lookupImpl: async (hostname, options) => { lookups.push({ hostname, options }); return [{ address: '104.16.230.132', family: 4 }]; },
    ...overrides };
  const service = createRemoteAiConnections(createOptions);
  const post = (action, body = {}) => service.handle({ method: 'POST', path: '/api/ai-connections/remote/' + action, body });
  t.after(async () => { await service.close(); assert.ok(resolve(dataDir).startsWith(resolve(parent) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  return { service, post, client, spawns, probes, lookups, protocols, closedProtocols, dataDir, approvals, denials, closedOAuth, createOptions };
}

test('remote relay is opt-in, strict and independent of the existing OpenAI connection', async t => {
  const f = await fixture(t);
  const state = await f.service.snapshot(); assert.equal(state.runtime.state, 'stopped'); assert.equal(state.credential.available, false);
  assert.equal(state.toolCount, 7); assert.equal(f.spawns.length, 0);
  assert.equal(state.configuration.allowImageGeneration, false); assert.equal(state.configuration.imageUrl, null);
  assert.deepEqual(state.imageGeneration, { enabled: false, profile: 'image-create', toolCount: 11, url: null });
  for (const body of [{}, { allowPublicAccess: false }, { allowPublicAccess: true, url: 'https://other.example' }, { allowPublicAccess: true, token: key }]) {
    await assert.rejects(f.post('start', body), { statusCode: 400 });
  }
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/ai-connections' }), null);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/ai-connections/openai/start' }), null);
  await assert.rejects(f.service.handle({ method: 'GET', path: '/api/ai-connections/remote/credential/copy' }), { statusCode: 405 });
  await assert.rejects(f.post('credential/copy'), { statusCode: 409 });
  assert.equal(f.spawns.length, 0);
});

test('bounded MCP request diagnostics are available only in the local owner connection snapshot while active', async t => {
  const safeDiagnostic = { counts: { authenticated: 1, gemini: 1, toolCalls: 0 }, countsByMethod: { 'tools/list': 1 },
    recent: [{ provider: 'gemini', method: 'tools/list', at: '2026-10-20T00:00:00.000Z', httpStatus: 200, error: false }] };
  const f = await fixture(t, { transportFactory: () => ({ handler: async () => Response.json({ result: { tools: [] } }),
    diagnostic: () => structuredClone(safeDiagnostic), close: async () => {} }) });
  assert.equal((await f.service.snapshot()).requestDiagnostics, undefined);
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  const state = await f.service.handle({ method: 'GET', path: '/api/ai-connections/remote' });
  assert.deepEqual(state.data.requestDiagnostics, safeDiagnostic);
  await f.post('stop'); assert.equal((await f.service.snapshot()).requestDiagnostics, undefined);
});

test('the tunnel publishes only a separate loopback MCP listener and keeps its key out of snapshots, argv, environment and disk config', async t => {
  const onToolCall = () => {};
  const f = await fixture(t, { onToolCall });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  const state = await f.service.snapshot(), call = f.spawns[0];
  assert.equal(state.runtime.url, 'https://synthetic-test-relay.trycloudflare.com/mcp');
  assert.equal(state.runtime.pid, call.child.pid); assert.equal(f.spawns.length, 1);
  const origin = call.args[call.args.indexOf('--url') + 1];
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/); assert.notEqual(origin, 'http://127.0.0.1:4173');
  assert.equal(call.args[call.args.indexOf('--http-host-header') + 1], 'localhost');
  assert.equal(call.args[call.args.indexOf('--protocol') + 1], 'http2');
  assert.equal(call.options.windowsHide, true); assert.equal(call.options.shell, false);
  assert.equal(f.protocols[0].baseUrl, 'http://127.0.0.1:4173'); assert.equal(f.protocols[0].token, key);
  assert.equal(f.protocols[0].connectionLabel, undefined, 'One shared OAuth transport must not label every provider Claude');
  assert.equal(f.protocols[0].onToolCall, onToolCall);
  assert.deepEqual(f.protocols[0].allowedHosts, ['localhost', '127.0.0.1']); assert.deepEqual(f.protocols[0].allowedOrigins, []);
  assert.equal(typeof f.protocols[0].authorizeBearer, 'function');
  assert.match(f.protocols[0].authenticationChallenge(), /resource_metadata="https:\/\/synthetic-test-relay.trycloudflare.com\/.well-known\/oauth-protected-resource\/mcp"/);
  const config = await readFile(call.args[call.args.indexOf('--config') + 1], 'utf8'); assert.equal(config, '{}\n');
  for (const value of [JSON.stringify(state), JSON.stringify(call.args), JSON.stringify(call.options.env), config]) assert.equal(value.includes(key), false);
  assert.equal(f.probes[0].options.headers.Authorization, 'Bearer ' + key);
  assert.equal(state.authentication, 'oauth'); assert.equal(state.credential.available, false);
  await assert.rejects(f.post('credential/copy'), { statusCode: 409 });
  assert.equal(f.approvals.length, 0, 'OAuth readiness never grants access');
  await f.post('oauth/approve', { id: 'fixture-request-123' });
  await f.post('oauth/deny', { id: 'fixture-request-456' });
  assert.deepEqual(f.approvals, ['fixture-request-123']); assert.deepEqual(f.denials, ['fixture-request-456']);
  await assert.rejects(f.post('oauth/approve', { id: '../bad' }), { statusCode: 400 });
  await assert.rejects(f.post('oauth/approve', { id: 'fixture-request-123', scope: 'everything' }), { statusCode: 400 });
  await assert.rejects(f.post('start', { allowPublicAccess: true }), { statusCode: 409 });
  await f.post('stop');
  assert.equal(call.child.killedByOwner, true); assert.equal(f.closedProtocols.length, 1);
  assert.equal(f.closedOAuth.length, 1);
  const stopped = await f.service.snapshot(); assert.equal(stopped.runtime.state, 'stopped'); assert.equal(stopped.runtime.pid, null); assert.equal(stopped.runtime.url, null); assert.equal(stopped.credential.available, false);
  await assert.rejects(fetch(origin + '/mcp'));
  await assert.rejects(f.post('credential/copy'), { statusCode: 409 });
  await assert.rejects(f.post('oauth/approve', { id: 'fixture-request-123' }), { statusCode: 409 });
});

test('tunnel child inherits no OpenAI/provider keys, cloudflared overrides or Node injection settings', () => {
  assert.deepEqual(remoteTunnelEnvironment({ PATH: 'safe', SystemRoot: 'C:/Windows', OPENAI_API_KEY: 'private', CONTROL_PLANE_API_KEY: 'private', TUNNEL_TOKEN: 'private', TUNNEL_LOGLEVEL: 'debug', NODE_OPTIONS: '--inspect' }), { PATH: 'safe', SystemRoot: 'C:/Windows' });
});

test('an unavailable runtime or unsupported platform never opens a tunnel', async t => {
  const f = await fixture(t); f.client.status = async () => ({ installed: false });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'error');
  assert.equal(f.spawns.length, 0); assert.equal((await f.service.snapshot()).runtime.lastError.code, 'remote_client_required');
  const unsupported = await fixture(t, { platform: 'linux' });
  await assert.rejects(unsupported.post('start', { allowPublicAccess: true }), { statusCode: 409 });
  assert.equal(unsupported.spawns.length, 0);
});

test('a catalog mismatch is never reported ready and a failed check closes only the owned relay', async t => {
  const f = await fixture(t, { startTimeoutMs: 70, fetchImpl: async () => Response.json({ result: { tools: [{ name: 'awiw_workflow_submit' }] } }) });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'error');
  const state = await f.service.snapshot();
  // Under parallel test load the overall deadline or the HTTPS stage deadline
  // can win. Both must fail closed on the mismatched tool catalog.
  assert.ok(['remote_preparation_timeout', 'remote_https_timeout'].includes(state.runtime.lastError.code), state.runtime.lastError.code);
  assert.equal(state.credential.available, false); assert.equal(f.spawns[0].child.killedByOwner, true);
  assert.equal(f.closedProtocols.length, 1);
});

test('stop and shutdown cancel a preparation before it can spawn', async t => {
  let release, calls = 0;
  const f = await fixture(t, { clientFactory: () => ({ executablePath: 'unused', status: async () => {
    if (++calls === 1) await new Promise(resolveStatus => { release = resolveStatus; });
    return { installed: true };
  } }) });
  const starting = f.post('start', { allowPublicAccess: true });
  await until(() => Boolean(release));
  const stopped = f.service.stop(); release(); await starting; await stopped;
  assert.equal(f.spawns.length, 0); assert.equal((await f.service.snapshot()).runtime.state, 'stopped');
  assert.equal(f.closedProtocols.length, 1);
});

test('an automatic stop that cannot confirm exit reports an error without an unhandled rejection and can be retried', async t => {
  let clock = Date.parse('2026-10-20T00:00:00Z');
  const f = await fixture(t, { nowImpl: () => clock, startTimeoutMs: 35, stopTimeoutMs: 15,
    fetchImpl: async () => { throw new Error('Synthetic unavailable relay'); } }, child => {
    // Preparation may exhaust its deadline before Start returns to the test.
    // Establish the stuck child at spawn, then deterministically take that path.
    child.kill = () => true;
    clock += 36;
  });
  await f.post('start', { allowPublicAccess: true });
  await until(() => f.spawns.length === 1);
  const child = f.spawns[0].child;
  await until(async () => (await f.service.snapshot()).runtime.lastError?.code === 'remote_stop_unconfirmed');
  const state = await f.service.snapshot(); assert.equal(state.runtime.state, 'error'); assert.equal(state.runtime.pid, child.pid);
  assert.equal(f.closedProtocols.length, 1, 'The public MCP endpoint closes even if its relay process is stuck');
  const origin = f.spawns[0].args[f.spawns[0].args.indexOf('--url') + 1];
  await assert.rejects(fetch(origin + '/mcp'));
  await assert.rejects(f.post('credential/copy'), { statusCode: 409 });
  await assert.rejects(f.post('start', { allowPublicAccess: true }), { statusCode: 409 });
  child.kill = () => { setImmediate(() => { child.exitCode = 0; child.emit('close', 0); }); return true; };
  await f.post('stop'); assert.equal((await f.service.snapshot()).runtime.state, 'stopped');
});

test('OAuth artifacts and the socket are revoked even if MCP protocol cleanup fails', async t => {
  let oauthClosed = 0;
  const f = await fixture(t, {
    transportFactory: () => ({ handler: () => Response.json({}), close: async () => { throw new Error('Synthetic protocol close failure'); } }),
    oauthFactory: async () => ({ handle: async () => false, validateBearer: async () => false, pending: () => [], approvedCount: () => 1,
      close: async () => { oauthClosed++; } }),
  });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  const origin = f.spawns[0].args[f.spawns[0].args.indexOf('--url') + 1];
  await assert.rejects(f.service.stop(), { code: 'remote_close_failed' });
  assert.equal(oauthClosed, 1); assert.equal((await f.service.snapshot()).oauth.approvedCount, 0);
  await assert.rejects(fetch(origin + '/mcp'));
  await f.service.stop();
  assert.equal((await f.service.snapshot()).runtime.state, 'stopped');
});

test('publishing a hostname never probes DNS until the relay edge is registered', async t => {
  let relay;
  const f = await fixture(t, { spawnImpl: () => {
    relay = new EventEmitter(); relay.pid = 45679; relay.stdout = new PassThrough(); relay.stderr = new PassThrough();
    relay.kill = () => { setImmediate(() => relay.emit('close', 0)); return true; };
    setImmediate(() => relay.stderr.write('https://synthetic-test-relay.trycloudflare.com\n'));
    return relay;
  } });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.url !== null);
  await pause(15); assert.equal(f.probes.length, 0); assert.equal(f.lookups.length, 0);
  assert.equal((await f.service.snapshot()).runtime.preparation.stage, 'tunnel');
  relay.stderr.write('Registered tunnel connection\n');
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  assert.ok(f.probes.length >= 1); assert.equal((await f.service.snapshot()).runtime.relayConnected, true);
});

test('unresolved public DNS is identified and the failed connection is revoked', async t => {
  const f = await fixture(t, { stageTimeouts: { dns: 35 }, lookupImpl: async () => { throw Object.assign(new Error('Synthetic DNS failure'), { code: 'ENOTFOUND' }); } });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'error');
  const state = await f.service.snapshot();
  assert.equal(state.runtime.lastError.code, 'remote_dns_unavailable'); assert.equal(state.runtime.pid, null);
  assert.equal(state.runtime.url, null); assert.equal(state.runtime.relayConnected, false); assert.deepEqual(state.oauth.pending, []);
  assert.equal(state.runtime.preparation.stage, 'error'); assert.equal(state.runtime.preparation.failedStage, 'dns');
  assert.equal(f.probes.length, 0);
});

test('DNS can become ready after a simulated 90 seconds without HTTPS probing early', async t => {
  let clock = Date.parse('2026-10-19T00:00:00Z'), dnsReady = false, checks = 0;
  const f = await fixture(t, { startTimeoutMs: 420000, nowImpl: () => clock,
    lookupImpl: async (hostname, options) => {
      checks++; assert.equal(hostname, 'synthetic-test-relay.trycloudflare.com'); assert.deepEqual(options, { all: true });
      if (!dnsReady) throw Object.assign(new Error('Synthetic pending DNS'), { code: 'ENOTFOUND' });
      return [{ address: '104.16.230.132', family: 4 }];
    } });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.preparation.dnsReason === 'not_found');
  const waiting = (await f.service.snapshot()).runtime;
  assert.equal(waiting.state, 'starting'); assert.equal(waiting.preparation.stage, 'dns'); assert.equal(f.probes.length, 0);
  assert.equal(waiting.preparation.startedAt, '2026-10-19T00:00:00.000Z');
  assert.ok(waiting.preparation.tunnelConnectedAt); assert.equal(waiting.preparation.dnsReadyAt, null);
  clock += 90000; dnsReady = true;
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  const ready = (await f.service.snapshot()).runtime.preparation;
  assert.equal(ready.startedAt, waiting.preparation.startedAt);
  assert.equal(ready.stage, 'ready'); assert.equal(ready.elapsedMs, 90000); assert.equal(f.probes.length, 1); assert.ok(checks >= 2);
  assert.equal(ready.dnsReason, 'resolved'); assert.equal(ready.httpsReason, 'ready');
  assert.ok(ready.dnsReadyAt); assert.ok(ready.httpsReadyAt); assert.equal(ready.deadlineAt, null);
  clock += 10000; assert.equal((await f.service.snapshot()).runtime.preparation.elapsedMs, 90000);
});

test('Stop cancels a pending native DNS lookup and late results cannot restart readiness', async t => {
  let releaseLookup;
  const f = await fixture(t, { lookupImpl: () => new Promise(resolveLookup => { releaseLookup = resolveLookup; }) });
  await f.post('start', { allowPublicAccess: true });
  await until(() => Boolean(releaseLookup));
  assert.equal((await f.service.snapshot()).runtime.preparation.stage, 'dns');
  await f.post('stop');
  releaseLookup([{ address: '104.16.230.132', family: 4 }]); await pause(15);
  const state = await f.service.snapshot();
  assert.equal(state.runtime.state, 'stopped'); assert.equal(state.runtime.preparation.stage, 'idle'); assert.equal(state.runtime.preparation.elapsedMs, 0);
  assert.equal(f.probes.length, 0); assert.equal(state.runtime.url, null); assert.equal(f.closedOAuth.length, 1);
});

test('Stop cancels HTTPS preparation even if an injected request ignores its abort signal', async t => {
  let releaseHttps;
  const f = await fixture(t, { fetchImpl: () => new Promise(resolveHttps => { releaseHttps = resolveHttps; }) });
  await f.post('start', { allowPublicAccess: true });
  await until(() => Boolean(releaseHttps));
  assert.equal((await f.service.snapshot()).runtime.preparation.stage, 'https');
  await f.post('stop');
  releaseHttps(Response.json({ result: { tools: PLANNING_READONLY_TOOLS.map(name => ({ name })) } })); await pause(15);
  const state = await f.service.snapshot();
  assert.equal(state.runtime.state, 'stopped'); assert.equal(state.runtime.preparation.stage, 'idle'); assert.equal(state.runtime.checkedAt, null);
});

test('an individual DNS lookup is bounded and can recover on the next lookup', async t => {
  // The native lookup deadline and the scheduled retry have separate owners.
  // Freeze only retry timers so async snapshot I/O cannot miss a short timeout
  // state; AbortSignal.timeout remains the actual native implementation.
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const nativeTimeout = AbortSignal.timeout, deadlines = [];
  let reachedTimeout, checks = 0;
  const firstTimeout = new Promise(resolveTimeout => { reachedTimeout = resolveTimeout; });
  t.mock.method(AbortSignal, 'timeout', milliseconds => {
    const signal = nativeTimeout(milliseconds); deadlines.push({ milliseconds, signal });
    if (deadlines.length === 1) signal.addEventListener('abort', () => reachedTimeout(signal), { once: true });
    return signal;
  });
  const f = await fixture(t, { dnsLookupTimeoutMs: 15, probeDelayMs: 15, nowImpl: () => Date.parse('2026-10-21T00:00:00Z'), lookupImpl: async () => {
    checks++; if (checks === 1) return new Promise(() => {});
    return [{ address: '104.16.230.132', family: 4 }];
  } });
  t.after(() => t.mock.timers.reset());
  const settle = async check => {
    for (let count = 0; count < 200; count++) { await nextTurn(); if (await check()) return; }
    assert.fail('Controlled DNS preparation did not settle');
  };
  await f.post('start', { allowPublicAccess: true });
  const signal = await firstTimeout;
  assert.equal(deadlines[0].milliseconds, 15); assert.equal(signal.aborted, true); assert.equal(signal.reason.name, 'TimeoutError');
  await settle(async () => (await f.service.snapshot()).runtime.preparation.dnsReason === 'timeout');
  assert.equal(checks, 1); assert.equal(f.probes.length, 0);
  t.mock.timers.tick(14); await nextTurn();
  assert.equal(checks, 1, 'A timed-out lookup does not retry before its configured retry delay.');
  assert.equal((await f.service.snapshot()).runtime.preparation.dnsReason, 'timeout');
  t.mock.timers.tick(1);
  await settle(async () => (await f.service.snapshot()).runtime.preparation.stage === 'https');
  assert.equal(checks, 2); assert.equal(f.probes.length, 0, 'HTTPS is still a separate scheduled readiness check.');
  assert.equal(deadlines[1].milliseconds, 15, 'The next lookup retains the same bounded native deadline.');
  t.mock.timers.tick(0);
  await settle(async () => (await f.service.snapshot()).runtime.state === 'ready');
  const ready = (await f.service.snapshot()).runtime;
  assert.equal(checks, 2); assert.equal(f.probes.length, 1); assert.equal(ready.preparation.dnsReason, 'resolved'); assert.equal(ready.lastError, null);
});

test('tunnel, HTTPS and overall preparation have distinct finite deadlines', async t => {
  let relay;
  const tunnel = await fixture(t, { stageTimeouts: { tunnel: 35 }, spawnImpl: () => {
    relay = new EventEmitter(); relay.pid = 45680; relay.stdout = new PassThrough(); relay.stderr = new PassThrough();
    relay.kill = () => { setImmediate(() => relay.emit('close', 0)); return true; };
    setImmediate(() => relay.stderr.write('https://synthetic-test-relay.trycloudflare.com\n')); return relay;
  } });
  await tunnel.post('start', { allowPublicAccess: true });
  await until(async () => (await tunnel.service.snapshot()).runtime.state === 'error');
  const tunnelState = (await tunnel.service.snapshot()).runtime;
  assert.equal(tunnelState.lastError.code, 'remote_tunnel_timeout'); assert.equal(tunnelState.preparation.failedStage, 'tunnel');
  assert.equal(tunnel.lookups.length, 0); assert.equal(tunnel.probes.length, 0);
  const https = await fixture(t, { stageTimeouts: { https: 35 }, fetchImpl: async () => new Response('', { status: 503 }) });
  await https.post('start', { allowPublicAccess: true });
  await until(async () => (await https.service.snapshot()).runtime.state === 'error');
  const httpsState = (await https.service.snapshot()).runtime;
  assert.equal(httpsState.lastError.code, 'remote_https_timeout'); assert.equal(httpsState.preparation.failedStage, 'https');
  assert.ok(httpsState.preparation.dnsReadyAt); assert.equal(httpsState.preparation.httpsReadyAt, null);
  assert.equal(httpsState.preparation.httpsReason, 'unavailable');
  const elapsed = httpsState.preparation.elapsedMs; await pause(15);
  assert.equal((await https.service.snapshot()).runtime.preparation.elapsedMs, elapsed);
  let overallClock = Date.parse('2026-10-20T00:00:00Z'), overallLookups = 0;
  const overall = await fixture(t, { startTimeoutMs: 35, nowImpl: () => overallClock, spawnImpl: () => {
    const child = new EventEmitter(); child.pid = 45682; child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { setImmediate(() => child.emit('close', 0)); return true; };
    // Enter DNS before the real deadline timer can race the fixture banner.
    queueMicrotask(() => child.stderr.write('https://synthetic-test-relay.trycloudflare.com\nRegistered tunnel connection\n'));
    return child;
  }, lookupImpl: async () => {
    overallLookups++; overallClock += 36;
    throw Object.assign(new Error('Synthetic pending DNS'), { code: 'EAI_AGAIN' });
  } });
  await overall.post('start', { allowPublicAccess: true });
  await until(async () => (await overall.service.snapshot()).runtime.state === 'error');
  const overallState = (await overall.service.snapshot()).runtime;
  assert.equal(overallState.lastError.code, 'remote_preparation_timeout'); assert.equal(overallState.preparation.failedStage, 'dns');
  assert.equal(overallState.preparation.dnsReason, 'temporary');
  assert.equal(overallLookups, 1); assert.equal(overallState.preparation.elapsedMs, 36);
});

test('a DNS error during HTTPS returns to DNS waiting and only then retries authenticated HTTPS', async t => {
  let checks = 0, httpsCalls = 0, recover = false;
  const f = await fixture(t, { lookupImpl: async () => {
    checks++;
    if (checks > 1 && !recover) throw Object.assign(new Error('Synthetic DNS regression'), { code: 'ENOTFOUND' });
    return [{ address: '104.16.230.132', family: 4 }];
  }, fetchImpl: async () => {
    httpsCalls++;
    if (httpsCalls === 1) throw new TypeError('Synthetic DNS regression', { cause: { code: 'ENOTFOUND' } });
    return Response.json({ result: { tools: PLANNING_READONLY_TOOLS.map(name => ({ name })) } });
  } });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.preparation.stage === 'dns' && checks >= 2);
  const waiting = (await f.service.snapshot()).runtime.preparation;
  assert.equal(waiting.httpsReason, 'dns_not_found'); assert.equal(waiting.dnsReadyAt, null); assert.equal(waiting.httpsReadyAt, null);
  assert.equal(httpsCalls, 1);
  recover = true;
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  assert.equal(httpsCalls, 2); assert.ok((await f.service.snapshot()).runtime.preparation.httpsReadyAt);
});

const fixedHostname = 'awiw-fixture.tail1234.ts.net';
function fixedRelay({ banner = 'Available on the internet:\nhttps://' + fixedHostname + '\n' } = {}) {
  const launches = [];
  const helper = { status: async () => ({ installed: true, loggedIn: true, hostname: fixedHostname, ready: true, checkedAt: new Date().toISOString(), lastError: null }),
    launch: async options => {
      const child = new EventEmitter(); child.pid = 45681; child.stdout = new PassThrough(); child.stderr = new PassThrough();
      child.kill = () => { child.killedByOwner = true; setImmediate(() => child.emit('close', 0)); return true; };
      launches.push({ options, child });
      setImmediate(() => child.stdout.write(banner));
      return child;
    } };
  return { helper, launches };
}

test('fixed Tailscale mode uses the device identity, dedicated listener, same seven-tool readiness and durable OAuth opt-in', async t => {
  const fixed = fixedRelay();
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper });
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true });
  let state = await f.service.snapshot();
  assert.equal(state.configuration.publicUrl, 'https://' + fixedHostname + '/mcp');
  assert.equal(state.limitations.temporaryUrl, false); assert.equal(state.limitations.reauthorizeAfterRestart, false);
  assert.equal(fixed.launches.length, 0, 'saving is not a start action');
  assert.equal(await f.service.restore(), true);
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  state = await f.service.snapshot();
  assert.equal(state.runtime.url, 'https://' + fixedHostname + '/mcp'); assert.equal(state.toolCount, 7);
  assert.equal(f.spawns.length, 0, 'Cloudflare and OpenAI runtime are untouched');
  assert.ok(fixed.launches[0].options.port !== 4173); assert.deepEqual(f.protocols[0].allowedHosts, ['localhost', '127.0.0.1', fixedHostname]);
  assert.equal(f.probes[0].url, state.runtime.url);
  await f.post('stop');
  assert.equal(fixed.launches[0].child.killedByOwner, true);
  assert.equal(f.closedOAuth[0].persistence.enabled, true); assert.equal(f.closedOAuth[0].persistence.directory, join(f.dataDir, 'ai-connections', 'remote', 'oauth'));
  assert.equal((await f.service.snapshot()).configuration.publicUrl, state.runtime.url);
});

test('saved automatic start restores only a fixed provider after server restart; quick mode never autostarts', async t => {
  const fixed = fixedRelay(); const f = await fixture(t, { tailscaleFactory: () => fixed.helper });
  assert.equal(await f.service.restore(), false);
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true });
  await f.service.close();
  const reopened = createRemoteAiConnections(f.createOptions); t.after(() => reopened.close());
  assert.equal(await reopened.restore(), true);
  await until(async () => (await reopened.snapshot()).runtime.state === 'ready');
  assert.equal((await reopened.snapshot()).runtime.url, 'https://' + fixedHostname + '/mcp');
  assert.equal(fixed.launches.length, 1);
  await reopened.stop();
  await reopened.handle({ method: 'POST', path: '/api/ai-connections/remote/configure', body: { provider: 'quick', rememberApproval: false, autoStart: false } });
  assert.equal(await reopened.restore(), false); assert.equal(f.spawns.length, 0);
});

test('provider configuration is strict, idle-only, non-secret and explicit Forget is separate from Stop', async t => {
  const fixed = fixedRelay(); const forgotten = [];
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper, forgetOAuthPersistence: async options => { forgotten.push(options); } });
  for (const body of [{ provider: 'unknown', rememberApproval: false, autoStart: false }, { provider: 'quick', rememberApproval: true, autoStart: false },
    { provider: 'tailscale', rememberApproval: false, autoStart: true }, { provider: 'tailscale', rememberApproval: true, autoStart: true, hostname: 'attacker.example' },
    { provider: 'tailscale', rememberApproval: true, autoStart: true, executable: 'other.exe' }]) await assert.rejects(f.post('configure', body), { statusCode: 400 });
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: false });
  const stored = JSON.parse(await readFile(join(f.dataDir, 'ai-connections', 'remote', 'config.json'), 'utf8'));
  assert.deepEqual(stored, { version: 1, provider: 'tailscale', rememberApproval: true, autoStart: false, allowImageGeneration: false });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  await assert.rejects(f.post('configure', { provider: 'quick', rememberApproval: false, autoStart: false }), { statusCode: 409 });
  await assert.rejects(f.post('oauth/forget'), { statusCode: 409 });
  await f.post('stop'); assert.equal(forgotten.length, 0, 'Stop preserves approval');
  await f.post('oauth/forget'); assert.equal(forgotten.length, 1); assert.equal(forgotten[0].directory, join(f.dataDir, 'ai-connections', 'remote', 'oauth'));
});

test('a fixed provider without saved-approval opt-in remains ephemeral and unavailable Tailscale never opens a relay', async t => {
  const fixed = fixedRelay(); const f = await fixture(t, { tailscaleFactory: () => fixed.helper });
  await f.post('configure', { provider: 'tailscale', rememberApproval: false, autoStart: false });
  await f.post('start', { allowPublicAccess: true }); await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  await f.post('stop'); assert.equal(f.closedOAuth[0].persistence, undefined);
  const missing = await fixture(t);
  await missing.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true });
  await missing.service.restore(); await until(async () => (await missing.service.snapshot()).runtime.state === 'error');
  assert.equal(missing.spawns.length, 0); assert.equal((await missing.service.snapshot()).runtime.lastError.code, 'remote_tailscale_required');
});

test('first-time Tailscale permission pauses only the owned attempt and retains a safe setup link for a later retry', async t => {
  const fixed = fixedRelay({ banner: 'Funnel is not enabled. Enable it here:\nhttps://login.tailscale.com/f/funnel?node=n1234\n' });
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper });
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: false });
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'error');
  const state = await f.service.snapshot();
  assert.equal(state.runtime.lastError.code, 'remote_tailscale_permission_required');
  assert.equal(state.tailscale.setupUrl, 'https://login.tailscale.com/f/funnel?node=n1234');
  assert.equal(fixed.launches[0].child.killedByOwner, true); assert.equal(f.probes.length, 0); assert.equal(f.spawns.length, 0);
  assert.equal(state.configuration.publicUrl, 'https://' + fixedHostname + '/mcp');
});

test('optional image creation is persisted separately without changing the existing read endpoint, relay or saved approvals', async t => {
  const fixed = fixedRelay(), oauthOptions = [], grants = [], forgotten = [];
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper,
    forgetOAuthPersistence: async options => forgotten.push(options),
    oauthFactory: async options => {
      oauthOptions.push(options);
      return { handle: async () => false, pending: () => [], approvedCount: () => 1,
        authorizeBearer: async (value, resource) => { grants.push({ value, resource }); return { profile: 'planning-readonly', resource, scope: 'awiw:planning:read' }; },
        close: async () => {} };
    } });
  const readUrl = 'https://' + fixedHostname + '/mcp', imageUrl = 'https://' + fixedHostname + '/mcp-image';
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true, allowImageGeneration: true });
  let state = await f.service.snapshot();
  assert.equal(state.configuration.publicUrl, readUrl); assert.equal(state.configuration.imageUrl, imageUrl);
  assert.deepEqual(state.imageGeneration, { enabled: true, profile: 'image-create', toolCount: 11, url: imageUrl });
  assert.equal(state.profile, 'planning-readonly'); assert.equal(state.toolCount, 7);
  assert.equal(fixed.launches.length, 0, 'Opt-in saves settings and never starts or authorizes by itself');
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true });
  assert.equal((await f.service.snapshot()).configuration.allowImageGeneration, true, 'Older control payloads do not silently reset the opt-in');
  assert.equal(await f.service.restore(), true);
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  state = await f.service.snapshot();
  assert.equal(fixed.launches.length, 1); assert.equal(f.spawns.length, 0);
  assert.equal(state.runtime.url, readUrl); assert.equal(state.oauth.approvedCount, 1);
  assert.equal(f.probes.length, 1); assert.equal(f.probes[0].url, readUrl, 'The readiness probe keeps the read-only seven-tool contract');
  assert.equal(oauthOptions[0].resource, readUrl); assert.equal(oauthOptions[0].allowImageGeneration, true);
  assert.equal(oauthOptions[0].persistence.enabled, true);
  const transport = f.protocols[0]; assert.equal(transport.allowImageGeneration, true);
  assert.equal(transport.getResource('/mcp'), readUrl); assert.equal(transport.getResource('/mcp-image'), imageUrl);
  const grant = await transport.authorizeBearer('synthetic-read-grant', readUrl);
  assert.equal(grant.profile, 'planning-readonly'); assert.equal(grant.resource, readUrl);
  assert.deepEqual(grants, [{ value: 'synthetic-read-grant', resource: readUrl }]);
  assert.match(transport.authenticationChallenge('/mcp-image'), /oauth-protected-resource\/mcp-image/);
  assert.match(transport.authenticationChallenge('/mcp-image'), /scope="awiw:planning:read awiw:image:create"/);
  assert.match(transport.authenticationChallenge('/mcp'), /scope="awiw:planning:read"/);
  await assert.rejects(f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true, allowImageGeneration: false }), { statusCode: 409 });
  await f.post('stop'); assert.equal(forgotten.length, 0, 'Permission changes and Stop never forget an existing read approval');
  await f.service.close();
  const reopened = createRemoteAiConnections(f.createOptions); t.after(() => reopened.close());
  state = await reopened.snapshot();
  assert.equal(state.configuration.allowImageGeneration, true); assert.equal(state.configuration.imageUrl, imageUrl);
  assert.equal(state.configuration.publicUrl, readUrl); assert.equal(state.configuration.rememberApproval, true); assert.equal(state.configuration.autoStart, true);
  await reopened.handle({ method: 'POST', path: '/api/ai-connections/remote/configure', body: { provider: 'tailscale', rememberApproval: true, autoStart: true, allowImageGeneration: false } });
  state = await reopened.snapshot();
  assert.equal(state.configuration.allowImageGeneration, false); assert.equal(state.configuration.imageUrl, null);
  assert.equal(state.configuration.publicUrl, readUrl); assert.equal(forgotten.length, 0);
});

test('old saved remote configuration stays valid and does not grant image access', async t => {
  const fixed = fixedRelay(), f = await fixture(t, { tailscaleFactory: () => fixed.helper });
  await f.post('configure', { provider: 'tailscale', rememberApproval: true, autoStart: true });
  await f.service.close();
  const path = join(f.dataDir, 'ai-connections', 'remote', 'config.json');
  await writeFile(path, JSON.stringify({ version: 1, provider: 'tailscale', rememberApproval: true, autoStart: true }) + '\n');
  const reopened = createRemoteAiConnections(f.createOptions); t.after(() => reopened.close());
  const state = await reopened.snapshot();
  assert.equal(state.runtime.lastError, null); assert.equal(state.configuration.allowImageGeneration, false);
  assert.equal(state.configuration.publicUrl, 'https://' + fixedHostname + '/mcp'); assert.equal(state.configuration.imageUrl, null);
  assert.equal(state.imageGeneration.enabled, false); assert.equal(state.profile, 'planning-readonly'); assert.equal(state.toolCount, 7);
});

test('image permission accepts only explicit booleans and never broadens a legacy authorization callback', async t => {
  const f = await fixture(t);
  for (const allowImageGeneration of ['true', 1, null, {}, [], undefined]) {
    await assert.rejects(f.post('configure', { provider: 'quick', rememberApproval: false, autoStart: false, allowImageGeneration }), { statusCode: 400 });
  }
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  assert.equal(f.protocols[0].allowImageGeneration, false);
  const resource = (await f.service.snapshot()).runtime.url;
  assert.equal(await f.protocols[0].authorizeBearer('fixture-read-token', new URL('/mcp-image', resource).href), false);
  await f.post('stop'); assert.equal(f.closedOAuth[0].allowImageGeneration, false);
});

test('Partner permissions keep one Claude resource, retained grants and the same saved provider across reopen',async t=>{
  const fixed=fixedRelay(),opts=[],forgotten=[];
  const f=await fixture(t,{tailscaleFactory:()=>fixed.helper,forgetOAuthPersistence:async()=>forgotten.push(true),oauthFactory:async options=>{opts.push(options);return{handle:async()=>false,pending:()=>[],approvedCount:()=>1,partnerApprovedCount:()=>0,authorizeBearer:async()=>null,close:async()=>{}};}});
  await f.post('configure',{provider:'tailscale',rememberApproval:true,autoStart:true,allowImageGeneration:true});
  await f.post('configure',{provider:'tailscale',rememberApproval:true,autoStart:true,toolCapabilities:['image-create','assets-read','assets-content']});
  let state=await f.service.snapshot();
  assert.deepEqual(state.toolPermissions.selected,['assets-read','assets-content','image-create']);assert.equal(state.toolPermissions.toolCount,15);
  assert.equal(state.configuration.imageUrl,'https://'+fixedHostname+'/mcp-image');assert.equal(state.configuration.publicUrl,'https://'+fixedHostname+'/mcp');
  assert.equal(state.profile,'planning-readonly');assert.equal(state.toolCount,7);assert.equal(state.oauth.partnerApprovedCount,0);
  await f.post('start',{allowPublicAccess:true}); await until(async()=>(await f.service.snapshot()).runtime.state==='ready');
  assert.deepEqual(opts[0].toolCapabilities,['assets-read','assets-content','image-create']);
  assert.deepEqual(f.protocols[0].toolCapabilities,opts[0].toolCapabilities);
  assert.match(f.protocols[0].authenticationChallenge('/mcp-image'),/awiw:assets:read awiw:assets:content awiw:image:create/);
  await f.post('stop');assert.equal(forgotten.length,0);await f.service.close();
  const reopened=createRemoteAiConnections(f.createOptions);t.after(()=>reopened.close());state=await reopened.snapshot();
  assert.deepEqual(state.configuration.toolCapabilities,['assets-read','assets-content','image-create']);
  assert.equal(state.configuration.autoStart,true);assert.equal(state.configuration.rememberApproval,true);
  await reopened.handle({method:'POST',path:'/api/ai-connections/remote/configure',body:{provider:'tailscale',rememberApproval:true,autoStart:true,toolCapabilities:[]}});
  state=await reopened.snapshot();assert.equal(state.toolPermissions.toolCount,7);assert.equal(state.configuration.imageUrl,'https://'+fixedHostname+'/mcp-image');
});

test('creative permission keeps the same Claude resource and stored grants across configuration and reopen', async t => {
  const fixed = fixedRelay(), forgotten = [], oauthOptions = [];
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper, forgetOAuthPersistence: async () => forgotten.push(true),
    oauthFactory: async options => { oauthOptions.push(options); return { handle: async () => false, pending: () => [], approvedCount: () => 3, partnerApprovedCount: () => 0, authorizeBearer: async () => null, close: async () => {} }; } });
  const basic = { provider: 'tailscale', rememberApproval: true, autoStart: true };
  await f.post('configure', { ...basic, toolCapabilities: ['image-create'] });
  assert.deepEqual((await f.service.snapshot()).toolPermissions.selected, ['image-create']);
  await f.post('configure', { ...basic, toolCapabilities: ['creative-use'] });
  await f.post('configure', { ...basic, allowImageGeneration: true });
  let state = await f.service.snapshot();
  assert.deepEqual(state.toolPermissions.selected, ['creative-use']);
  assert.equal(state.toolPermissions.toolCount, 31);
  assert.equal(state.configuration.allowImageGeneration, true);
  assert.equal(state.configuration.imageUrl, 'https://' + fixedHostname + '/mcp-image');
  await assert.rejects(f.post('configure', { ...basic, allowImageGeneration: false }), { code: 'remote_creative_permission_required' });
  assert.deepEqual((await f.service.snapshot()).toolPermissions.selected, ['creative-use']);
  await f.post('start', { allowPublicAccess: true });
  await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  assert.deepEqual(oauthOptions[0].toolCapabilities, ['creative-use']);
  assert.match(f.protocols[0].authenticationChallenge('/mcp-image'), /scope="awiw:planning:read awiw:creative:use"/);
  assert.equal((await f.service.snapshot()).oauth.approvedCount, 3, 'An owner setting never changes or removes old grants');
  await f.post('stop'); await f.service.close();
  const reopened = createRemoteAiConnections(f.createOptions); t.after(() => reopened.close());
  state = await reopened.snapshot();
  assert.deepEqual(state.toolPermissions.selected, ['creative-use']);
  assert.equal(state.configuration.allowImageGeneration, true);
  assert.equal(state.configuration.rememberApproval, true); assert.equal(state.configuration.autoStart, true);
  assert.equal(forgotten.length, 0);
});

test('full app transition preserves Claude URL and stored approvals and restores only the explicit selection', async t => {
  const fixed = fixedRelay(), forgotten = [], oauthOptions = [];
  const f = await fixture(t, { tailscaleFactory: () => fixed.helper, forgetOAuthPersistence: async () => forgotten.push(true),
    oauthFactory: async options => { oauthOptions.push(options); return { handle: async () => false, pending: () => [], approvedCount: () => 4,
      partnerApprovedCount: () => 0, authorizeBearer: async () => null, close: async () => {} }; } });
  const basic = { provider: 'tailscale', rememberApproval: true, autoStart: true };
  await f.post('configure', { ...basic, toolCapabilities: ['creative-use'] });
  assert.deepEqual((await f.service.snapshot()).toolPermissions.selected, ['creative-use']);
  await f.post('configure', { ...basic, toolCapabilities: ['app-use'] });
  let state = await f.service.snapshot();
  assert.equal(state.toolPermissions.toolCount, partnerToolCount(['app-use']));
  assert.equal(state.configuration.imageUrl, 'https://' + fixedHostname + '/mcp-image');
  assert.equal(state.configuration.rememberApproval, true); assert.equal(state.configuration.autoStart, true);
  await f.post('start', { allowPublicAccess: true }); await until(async () => (await f.service.snapshot()).runtime.state === 'ready');
  assert.deepEqual(oauthOptions[0].toolCapabilities, ['app-use']);
  assert.match(f.protocols[0].authenticationChallenge('/mcp-image'), /scope="awiw:planning:read awiw:app:use"/);
  assert.equal((await f.service.snapshot()).oauth.approvedCount, 4);
  await f.post('stop'); await f.service.close();
  const reopened = createRemoteAiConnections(f.createOptions); t.after(() => reopened.close()); state = await reopened.snapshot();
  assert.deepEqual(state.toolPermissions.selected, ['app-use']); assert.equal(forgotten.length, 0);
});
