import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server.mjs';
import { createAiConnections } from '../backend/ai-connections.mjs';
import { createRemoteAiConnections } from '../backend/remote-ai-connections.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const post = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
test('managed connection routes retain HTTP protections, sanitize secrets and use the actual listener', async t => {
  const parent = await ensureDevelopmentDirectory(undefined, 'managed-mcp-connections-2026-10-19', 'http-tests');
  const dataDir = await mkdtemp(join(parent, 'data-'));
  let key = '', storage = 'none', starts = 0;
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: () => { throw new Error('No remote services in this test.'); } },
    serviceFactories: { aiConnections: options => createAiConnections({ ...options, platform: 'win32', arch: 'x64',
      clientFactory: () => ({ status: async () => ({ installed: false, version: '0.0.16' }), executablePath: 'unused', install: async () => {} }),
      credentialsFactory: async () => ({ status: () => ({ configured: !!key, storage: key ? storage : 'none' }), set: async value => { key = value; storage = 'session'; }, setStorage: async remember => { storage = remember ? 'windows-dpapi' : 'session'; }, get: async () => key, remove: async () => { key = ''; }, close: async () => { key = ''; } }),
      listClients: async () => [], spawnImpl: () => { starts++; throw new Error('Must not run in this test.'); } }),
      remoteAiConnections: options => createRemoteAiConnections({ ...options, tailscaleFactory: () => ({
        status: async () => ({ installed: false, loggedIn: false, hostname: null, ready: false, checkedAt: null,
          lastError: { code: 'remote_tailscale_required', message: 'Synthetic fixture: not installed' } }),
        launch: async () => { starts++; throw new Error('Must not run in this test.'); },
      }) }) } });
  await listenForFetch(app.server); const url = 'http://127.0.0.1:' + app.server.address().port;
  t.after(async () => { await app.close(); assert.ok(resolve(dataDir).startsWith(resolve(parent) + sep)); await rm(dataDir, { recursive: true, force: true }); });
  const status = await fetch(url + '/api/ai-connections'); assert.equal(status.status, 200);
  const local = (await status.json()).local; assert.equal(local.baseUrl, url); assert.ok(local.config.mcpServers['awiw-local'].args.includes(url));
  const remote = await fetch(url + '/api/ai-connections/remote'); assert.equal(remote.status, 200);
  const remoteState = await remote.json(); assert.equal(remoteState.profile, 'planning-readonly'); assert.equal(remoteState.toolCount, 7);
  assert.equal(remoteState.runtime.state, 'stopped'); assert.equal(remoteState.credential.available, false);
  const remoteMissing = post({ allowPublicAccess: true }); delete remoteMissing.headers['X-AWIW-Request'];
  assert.equal((await fetch(url + '/api/ai-connections/remote/start', remoteMissing)).status, 403);
  assert.equal((await fetch(url + '/api/ai-connections/remote/start', { ...post({ allowPublicAccess: true }), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(url + '/api/ai-connections/remote/start', post({ allowPublicAccess: false }))).status, 400);
  assert.equal((await fetch(url + '/api/ai-connections/remote/credential/copy')).status, 405);
  assert.equal((await fetch(url + '/api/ai-connections/remote/credential/copy', post({}))).status, 409);
  for (const action of ['approve', 'deny']) {
    const route = url + '/api/ai-connections/remote/oauth/' + action;
    const approval = post({ id: 'fixture-request-123' });
    const unmarked = post({ id: 'fixture-request-123' }); delete unmarked.headers['X-AWIW-Request'];
    assert.equal((await fetch(route, unmarked)).status, 403);
    assert.equal((await fetch(route, { ...approval, headers: { ...approval.headers, Origin: 'https://other.example' } })).status, 403);
    assert.equal((await fetch(route, approval)).status, 409);
    assert.equal((await fetch(route)).status, 405);
  }
  for (const action of ['configure', 'oauth/forget']) {
    const body = action === 'configure' ? { provider: 'tailscale', rememberApproval: true, autoStart: false } : {};
    const unmarked = post(body); delete unmarked.headers['X-AWIW-Request'];
    const route = url + '/api/ai-connections/remote/' + action;
    assert.equal((await fetch(route, unmarked)).status, 403);
    assert.equal((await fetch(route, { ...post(body), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
    assert.equal((await fetch(route)).status, 405);
  }
  const missing = post({}); delete missing.headers['X-AWIW-Request'];
  assert.equal((await fetch(url + '/api/ai-connections/openai/start', missing)).status, 403);
  const startupRoute = url + '/api/ai-connections/openai/startup';
  const startupMissing = post({ autoStart: false }); delete startupMissing.headers['X-AWIW-Request'];
  assert.equal((await fetch(startupRoute, startupMissing)).status, 403);
  assert.equal((await fetch(startupRoute, { ...post({ autoStart: false }), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(startupRoute)).status, 405);
  const startupSaved = await fetch(startupRoute, post({ autoStart: false }));
  assert.equal(startupSaved.status, 200);
  assert.equal((await startupSaved.json()).openai.configuration.autoStart, false);
  const permissionRoute = url + '/api/ai-connections/openai/image-permission';
  const permissionMissing = post({ allowImageGeneration: true }); delete permissionMissing.headers['X-AWIW-Request'];
  assert.equal((await fetch(permissionRoute, permissionMissing)).status, 403);
  assert.equal((await fetch(permissionRoute, { ...post({ allowImageGeneration: true }), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
  assert.equal((await fetch(permissionRoute)).status, 405);
  assert.equal((await fetch(permissionRoute, post({ allowImageGeneration: 'true' }))).status, 400);
  const permissionSaved = await fetch(permissionRoute, post({ allowImageGeneration: true }));
  assert.equal(permissionSaved.status, 200);
  const permissionState = await permissionSaved.json();
  assert.equal(permissionState.openai.configuration.allowImageGeneration, true);
  assert.equal(permissionState.openai.profile, 'image-create'); assert.equal(permissionState.openai.toolCount, 11);
  assert.equal(permissionState.local.profile, 'planning-readonly'); assert.equal(permissionState.local.toolCount, 7);
  const unchangedClaude = await (await fetch(url + '/api/ai-connections/remote')).json();
  assert.equal(unchangedClaude.profile, 'planning-readonly'); assert.equal(unchangedClaude.toolCount, 7);
  assert.equal((await fetch(url + '/api/ai-connections/openai/config', { ...post({}), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
  const wrongHost = await new Promise((resolveResponse, reject) => { const request = httpRequest(url + '/api/ai-connections', { headers: { Host: 'other.example' } }, response => { response.resume(); resolveResponse(response.statusCode); }); request.once('error', reject); request.end(); });
  assert.equal(wrongHost, 403);
  const secret = 'not-a-real-key-only-http-fixture-123456';
  const saved = await fetch(url + '/api/ai-connections/openai/config', post({ tunnelId: 'tunnel_0123456789abcdef0123456789abcdef', apiKey: secret }));
  assert.equal(saved.status, 200); assert.equal((await saved.text()).includes(secret), false);
  assert.equal((await readFile(join(dataDir, 'ai-connections/openai/settings.json'), 'utf8')).includes(secret), false);
  const storageMissingHeader = post({ rememberKey: true }); delete storageMissingHeader.headers['X-AWIW-Request'];
  assert.equal((await fetch(url + '/api/ai-connections/openai/credential/storage', storageMissingHeader)).status, 403);
  assert.equal((await fetch(url + '/api/ai-connections/openai/credential/storage', { ...post({ rememberKey: true }), headers: { ...post({}).headers, Origin: 'https://other.example' } })).status, 403);
  const storageSaved = await fetch(url + '/api/ai-connections/openai/credential/storage', post({ rememberKey: true }));
  assert.equal(storageSaved.status, 200);
  const storageResult = await storageSaved.json(); assert.equal(storageResult.openai.configuration.credential.storage, 'windows-dpapi');
  assert.equal(JSON.stringify(storageResult).includes(secret), false);
  assert.equal((await fetch(url + '/api/ai-connections/openai/credential/storage', post({ rememberKey: false, apiKey: 'another-key' }))).status, 400);
  assert.equal((await fetch(url + '/api/ai-connections/openai/start', post({ command: 'arbitrary' }))).status, 400);
  assert.equal(starts, 0);
  assert.equal((await fetch(url + '/backend/mcp-tunnel-dpapi.ps1')).status, 404);
  assert.equal((await fetch(url + '/api/health')).status, 200);
});
