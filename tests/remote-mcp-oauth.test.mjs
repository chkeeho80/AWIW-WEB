import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, writeFile, lstat, symlink, mkdir, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { createRemoteMcpOAuth, REMOTE_MCP_SCOPE, REMOTE_MCP_IMAGE_SCOPE } from '../backend/remote-mcp-oauth.mjs';
import { createDurableRemoteOAuthStore, forgetRemoteMcpOAuthPersistence, remoteMcpOAuthPersistenceStatus } from '../backend/remote-mcp-oauth-storage.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';
import { APP_CAPABILITY, APP_SCOPE } from '../mcp/capabilities.mjs';
import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';
import { createRemotePlanningMcp } from '../mcp/remote-http.mjs';

const ISSUER = 'https://awiw-oauth.example';
const RESOURCE = `${ISSUER}/mcp`;
const IMAGE_RESOURCE = `${ISSUER}/mcp-image`;
const IMAGE_SCOPES = `${REMOTE_MCP_SCOPE} ${REMOTE_MCP_IMAGE_SCOPE}`;
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback';
const GROK_REDIRECTS = ['https://grok.com/connectors-oauth-exchange-code/', 'https://console.x.ai/connectors-oauth-exchange-code/'];
async function fixture(t, options = {}) {
  const oauth = await createRemoteMcpOAuth({ issuer: ISSUER, resource: RESOURCE, ownerBaseUrl: 'http://127.0.0.1:4173', ...options });
  const server = createServer(async (req, res) => {
    if (!await oauth.handle(req, res)) { res.writeHead(404); res.end(); }
  });
  await listenForFetch(server);
  const base = `http://127.0.0.1:${server.address().port}`;
  let stopped = false;
  async function stop() { if (stopped) return; stopped = true; await oauth.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
  t.after(stop);
  const cookies = new Map();
  async function request(path, options = {}, jar = cookies) {
    const target = new URL(path, ISSUER);
    assert.equal(target.origin, ISSUER, 'tests must not call an external callback');
    const headers = new Headers(options.headers);
    if (jar.size) headers.set('cookie', [...jar].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await fetch(`${base}${target.pathname}${target.search}`, { ...options, headers, redirect: 'manual' });
    for (const line of response.headers.getSetCookie()) {
      const [cookie] = line.split(';');
      const split = cookie.indexOf('=');
      const name = cookie.slice(0, split), value = cookie.slice(split + 1);
      if (!value) jar.delete(name); else jar.set(name, value);
    }
    return response;
  }
  async function register(overrides = {}) {
    const response = await request('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Claude Test', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: `${REMOTE_MCP_SCOPE} offline_access`, ...overrides }) });
    return { response, body: await response.json() };
  }
  async function begin(client, overrides = {}) {
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({ client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', scope: `${REMOTE_MCP_SCOPE} offline_access`, state: 'test-state', resource: RESOURCE, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'consent', ...overrides });
    let response = await request(`/oauth/authorize?${query}`);
    for (let step = 0; step < 5 && [302, 303].includes(response.status); step++) {
      const location = new URL(response.headers.get('location'), ISSUER);
      if (location.origin !== ISSUER) return { response, verifier, location };
      if (location.pathname.startsWith('/interaction/')) {
        const page = await request(location.href);
        return { response: page, verifier, interaction: location.href };
      }
      response = await request(location.href);
    }
    return { response, verifier };
  }
  async function finish(start) {
    let response = await request(start.interaction);
    for (let step = 0; step < 6 && [302, 303].includes(response.status); step++) {
      const location = new URL(response.headers.get('location'), ISSUER);
      if (location.origin !== ISSUER) return { response, location };
      response = await request(location.href);
    }
    return { response };
  }
  async function token(body) {
    const response = await request('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    return { response, body: await response.json() };
  }
  return { oauth, request, register, begin, finish, token, stop };
}

async function persistenceFixture(task = 'tailscale-oauth-persistence-2026-10-19') {
  const parent = await ensureDevelopmentDirectory(undefined, task, 'fixtures');
  const directory = await mkdtemp(join(parent, 'oauth-'));
  const counts = { protect: 0, unprotect: 0 };
  return {
    directory, enabled: true, platform: 'win32', counts,
    protect: async value => { counts.protect++; return Buffer.from(`test-only:${value}`).toString('base64'); },
    unprotect: async value => { counts.unprotect++; const decoded = Buffer.from(value, 'base64').toString(); assert.ok(decoded.startsWith('test-only:')); return decoded.slice(10); },
  };
}

async function approvedToken(f, { image = false, scope: selectedScope, resource: selectedResource, redirectUris = [REDIRECT], clientName } = {}) {
  const scope = `${selectedScope || (image ? IMAGE_SCOPES : REMOTE_MCP_SCOPE)} offline_access`;
  const resource = selectedResource || (image ? IMAGE_RESOURCE : RESOURCE);
  const registered = await f.register({ scope, redirect_uris: redirectUris, ...(clientName ? { client_name: clientName } : {}) });
  assert.equal(registered.response.status, 201);
  const start = await f.begin(registered.body, { scope, resource, redirect_uri: redirectUris[0] });
  assert.equal(f.oauth.approve(f.oauth.pending()[0].id), true);
  const finished = await f.finish(start);
  const issued = await f.token({ grant_type: 'authorization_code', client_id: registered.body.client_id, redirect_uri: redirectUris[0], code: finished.location.searchParams.get('code'), code_verifier: start.verifier, resource });
  assert.equal(issued.response.status, 200, JSON.stringify(issued.body));
  return { client: registered.body, token: issued.body };
}

test('authenticated actor identifies the approved Grant and callback provider across restart and refresh, not client_name', async t => {
  const persistence = await persistenceFixture('stabilization-2026-10-20');
  const first = await fixture(t, { persistence });
  const { client, token } = await approvedToken(first, { redirectUris: GROK_REDIRECTS, clientName: 'ChatGPT web' });
  const authorized = await first.oauth.authorizeBearer(token.access_token, RESOURCE), actor = authorized.actor;
  assert.equal(actor.kind, 'oauth'); assert.equal(actor.provider, 'grok'); assert.equal(authorized.clientProvider, 'grok');
  assert.equal(actor.clientId, client.client_id); assert.ok(actor.grantId); assert.equal(actor.approvalMetadata, 'recorded');
  assert.ok(Number.isFinite(Date.parse(actor.approvedAt))); assert.ok(Number.isFinite(Date.parse(actor.grantIssuedAt)));
  assert.equal(actor.redirectOrigin, 'https://grok.com');
  assert.deepEqual(actor.registeredRedirectOrigins, ['https://grok.com', 'https://console.x.ai']);
  assert.equal(actor.clientNameSelfReported, 'ChatGPT web'); assert.equal(actor.humanConfirmationVerified, false);
  assert.ok(!JSON.stringify(actor).includes(token.access_token)); assert.ok(!JSON.stringify(actor).includes(token.refresh_token));
  await first.stop();
  const second = await fixture(t, { persistence });
  assert.deepEqual((await second.oauth.authorizeBearer(token.access_token, RESOURCE)).actor, actor);
  const refreshed = await second.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: token.refresh_token, resource: RESOURCE });
  assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
  assert.deepEqual((await second.oauth.authorizeBearer(refreshed.body.access_token, RESOURCE)).actor, actor);
  assert.equal(second.oauth.approvedCount(), 1); assert.equal(second.oauth.pending().length, 0);
});

test('legacy approved grants stay usable without fabricating an exact approval time or selected redirect', async t => {
  const persistence = await persistenceFixture('stabilization-2026-10-20');
  const first = await fixture(t, { persistence }), issued = await approvedToken(first);
  const before = (await first.oauth.authorizeBearer(issued.token.access_token, RESOURCE)).actor;
  await first.stop();
  // Remove only new provenance from an isolated encrypted fixture to reproduce
  // a real pre-upgrade Grant. Its identity, issue time, TTL and scopes remain.
  const store = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity: () => assert.fail('Existing identity must be reused') });
  const adapter = new store.Adapter('Grant'), raw = await adapter.find(before.grantId);
  const { awiwApproval: _newMetadata, ...legacy } = raw;
  await adapter.upsert(before.grantId, legacy, raw.exp - Math.floor(Date.now() / 1000)); await store.close();
  const second = await fixture(t, { persistence });
  const restored = await second.oauth.authorizeBearer(issued.token.access_token, RESOURCE);
  assert.equal(restored.actor.approvalMetadata, 'legacy'); assert.equal(restored.actor.clientId, before.clientId);
  assert.equal(restored.actor.grantId, before.grantId); assert.equal(restored.actor.grantIssuedAt, before.grantIssuedAt);
  assert.equal(restored.actor.approvedAt, undefined); assert.equal(restored.actor.redirectOrigin, undefined);
  assert.deepEqual(restored.actor.registeredRedirectOrigins, ['https://claude.ai']);
  assert.equal(second.oauth.approvedCount(), 1); assert.equal(second.oauth.pending().length, 0);
});

test('fixed-origin approvals, client registration, access and rotated refresh survive shutdown without repeated DPAPI calls', async t => {
  const persistence = await persistenceFixture();
  const first = await fixture(t, { persistence });
  const beforeJwks = await (await first.request('/oauth/jwks')).json();
  const { client, token } = await approvedToken(first);
  assert.equal(first.oauth.approvedCount(), 1);
  assert.equal(persistence.counts.protect, 1);
  assert.equal(persistence.counts.unprotect, 0);
  const file = join(persistence.directory, 'remote-oauth.dpapi.json');
  const ciphertext = await readFile(file, 'utf8');
  for (const secret of [token.access_token, token.refresh_token, client.client_id]) assert.equal(ciphertext.includes(secret), false);
  await first.stop();
  assert.equal(await first.oauth.validateBearer(token.access_token), false);
  assert.deepEqual(await remoteMcpOAuthPersistenceStatus({ directory: persistence.directory, issuer: ISSUER }), { saved: true, storage: 'windows-dpapi' });
  const second = await fixture(t, { persistence });
  assert.deepEqual(await (await second.request('/oauth/jwks')).json(), beforeJwks);
  assert.equal(second.oauth.approvedCount(), 1);
  assert.equal(await second.oauth.validateBearer(token.access_token), true);
  const refreshed = await second.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: token.refresh_token, resource: RESOURCE });
  assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
  assert.equal(refreshed.body.expires_in, 600);
  assert.notEqual(refreshed.body.refresh_token, token.refresh_token);
  assert.equal(await second.oauth.validateBearer(refreshed.body.access_token), true);
  assert.equal(persistence.counts.protect, 1);
  assert.equal(persistence.counts.unprotect, 1);
  await second.stop();
  const third = await fixture(t, { persistence });
  assert.equal(await third.oauth.validateBearer(refreshed.body.access_token), true);
  await third.oauth.revokeAll();
  assert.equal(third.oauth.approvedCount(), 0);
  assert.equal(await third.oauth.validateBearer(refreshed.body.access_token), false);
  await third.stop();
  const fourth = await fixture(t, { persistence });
  assert.equal(fourth.oauth.approvedCount(), 0);
  assert.equal(await fourth.oauth.validateBearer(refreshed.body.access_token), false);
  const denied = await fourth.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: refreshed.body.refresh_token, resource: RESOURCE });
  assert.ok(denied.response.status >= 400);
  await fourth.stop();
  await forgetRemoteMcpOAuthPersistence({ directory: persistence.directory, issuer: ISSUER });
  await assert.rejects(lstat(file), { code: 'ENOENT' });
  assert.deepEqual(await remoteMcpOAuthPersistenceStatus({ directory: persistence.directory }), { saved: false, storage: 'none' });
});

test('saved approval is issuer-bound and corrupt or unprotectable state fails closed without overwriting it', async t => {
  const persistence = await persistenceFixture();
  const first = await fixture(t, { persistence });
  await first.stop();
  const file = join(persistence.directory, 'remote-oauth.dpapi.json');
  const original = await readFile(file, 'utf8');
  await assert.rejects(createRemoteMcpOAuth({ issuer: 'https://changed.example', resource: 'https://changed.example/mcp', ownerBaseUrl: 'http://127.0.0.1:4173', persistence }), { code: 'REMOTE_OAUTH_STORAGE_UNAVAILABLE' });
  await assert.rejects(createRemoteMcpOAuth({ issuer: ISSUER, resource: RESOURCE, ownerBaseUrl: 'http://127.0.0.1:4173', persistence: { ...persistence, unprotect: async () => { throw new Error('private diagnostic'); } } }), error => error.code === 'REMOTE_OAUTH_STORAGE_UNAVAILABLE' && !error.message.includes('private diagnostic'));
  assert.equal(await readFile(file, 'utf8'), original);
  const envelope = JSON.parse(original); envelope.tag = Buffer.alloc(16, 8).toString('base64');
  const corrupted = JSON.stringify(envelope);
  await writeFile(file, corrupted);
  await assert.rejects(createRemoteMcpOAuth({ issuer: ISSUER, resource: RESOURCE, ownerBaseUrl: 'http://127.0.0.1:4173', persistence }), { code: 'REMOTE_OAUTH_STORAGE_UNAVAILABLE' });
  assert.equal(await readFile(file, 'utf8'), corrupted);
  await forgetRemoteMcpOAuthPersistence({ directory: persistence.directory, issuer: ISSUER });
});

test('durable refresh rotation retains the original 30-day expiry instead of extending approval', async t => {
  const persistence = await persistenceFixture();
  const first = await fixture(t, { persistence });
  const { client, token } = await approvedToken(first);
  await first.stop();
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 29 * 24 * 60 * 60 * 1000;
    const second = await fixture(t, { persistence });
    const refreshed = await second.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: token.refresh_token, resource: RESOURCE });
    assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
    assert.equal(await second.oauth.validateBearer(refreshed.body.access_token), true);
    await second.stop();
    Date.now = () => originalNow() + 31 * 24 * 60 * 60 * 1000;
    const expired = await fixture(t, { persistence });
    const retry = await expired.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: refreshed.body.refresh_token, resource: RESOURCE });
    assert.equal(retry.response.status, 400);
    assert.equal(retry.body.error, 'invalid_grant');
    assert.equal(expired.oauth.approvedCount(), 0);
    await expired.stop();
  } finally { Date.now = originalNow; }
});

test('durable adapter retains clients without TTL and bounds grants to 30 days', async () => {
  const persistence = await persistenceFixture();
  const createIdentity = async () => ({ jwk: { kty: 'RSA', d: 'test-only' }, cookieKeys: ['test-cookie-key-with-more-than-thirty-two-characters'] });
  const store = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity });
  await new store.Adapter('Client').upsert('client', { client_id: 'client' }, undefined);
  await new store.Adapter('Grant').upsert('grant', { accountId: 'local-owner', clientId: 'client' }, 100 * 24 * 60 * 60);
  await new store.Adapter('Interaction').upsert('pending', { uid: 'pending' }, 600);
  await store.close();
  const originalNow = Date.now;
  try {
    Date.now = () => originalNow() + 9 * 60 * 60 * 1000;
    const restored = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity });
    assert.equal((await new restored.Adapter('Client').find('client')).client_id, 'client');
    assert.ok(await new restored.Adapter('Grant').find('grant'));
    assert.equal(await new restored.Adapter('Interaction').find('pending'), undefined);
    await restored.close();
    Date.now = () => originalNow() + 31 * 24 * 60 * 60 * 1000;
    const expired = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity });
    assert.ok(await new expired.Adapter('Client').find('client'));
    assert.equal(await new expired.Adapter('Grant').find('grant'), undefined);
    await expired.close();
  } finally { Date.now = originalNow; }
});

test('durable storage rejects redirected directories and explicit Forget can clear a corrupt owned file', async () => {
  const persistence = await persistenceFixture();
  const createIdentity = async () => ({ jwk: { kty: 'RSA', d: 'test-only' }, cookieKeys: ['test-cookie-key-with-more-than-thirty-two-characters'] });
  const redirected = join(persistence.directory, 'redirected');
  const target = join(persistence.directory, 'actual-target');
  await mkdir(target);
  await symlink(target, redirected, process.platform === 'win32' ? 'junction' : 'dir');
  try { await assert.rejects(createDurableRemoteOAuthStore({ issuer: ISSUER, persistence: { ...persistence, directory: redirected }, createIdentity }), { code: 'REMOTE_OAUTH_STORAGE_UNAVAILABLE' }); }
  finally { await unlink(redirected); }
  const store = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence, createIdentity });
  await store.close();
  const file = join(persistence.directory, 'remote-oauth.dpapi.json');
  await writeFile(file, '{unreadable-json');
  await assert.rejects(remoteMcpOAuthPersistenceStatus({ directory: persistence.directory }), { code: 'REMOTE_OAUTH_STORAGE_UNAVAILABLE' });
  await forgetRemoteMcpOAuthPersistence({ directory: persistence.directory });
  await assert.rejects(lstat(file), { code: 'ENOENT' });
});

test('Windows user protection restores the test store without a plaintext wrapping key', { skip: process.platform !== 'win32' }, async () => {
  const parent = await ensureDevelopmentDirectory(undefined, 'tailscale-oauth-persistence-2026-10-19', 'fixtures');
  const directory = await mkdtemp(join(parent, 'real-dpapi-'));
  const createIdentity = async () => ({ jwk: { kty: 'RSA', d: 'test-only' }, cookieKeys: ['test-cookie-key-with-more-than-thirty-two-characters'] });
  const first = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence: { directory }, createIdentity });
  await new first.Adapter('Client').upsert('test-client', { client_id: 'test-client' }, null);
  await first.close();
  const envelope = JSON.parse(await readFile(join(directory, 'remote-oauth.dpapi.json'), 'utf8'));
  assert.equal(envelope.protection, 'windows-dpapi-aes-256-gcm');
  assert.equal(envelope.wrappedKey.startsWith('AQAAANCM'), true);
  const second = await createDurableRemoteOAuthStore({ issuer: ISSUER, persistence: { directory }, createIdentity });
  assert.equal((await new second.Adapter('Client').find('test-client')).client_id, 'test-client');
  await second.close();
  await forgetRemoteMcpOAuthPersistence({ directory });
});

test('discovery advertises read-only OAuth with S256 and protected MCP resource', async t => {
  const f = await fixture(t);
  const resource = await (await f.request('/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(resource.resource, RESOURCE);
  assert.deepEqual(resource.authorization_servers, [ISSUER]);
  assert.deepEqual(resource.bearer_methods_supported, ['header']);
  const metadata = await (await f.request('/.well-known/oauth-authorization-server')).json();
  assert.equal(metadata.issuer, ISSUER);
  assert.equal(metadata.authorization_endpoint, `${ISSUER}/oauth/authorize`);
  assert.equal(metadata.registration_endpoint, `${ISSUER}/oauth/register`);
  assert.deepEqual(metadata.code_challenge_methods_supported, ['S256']);
  assert.equal(await f.oauth.validateBearer('not-a-valid-token-but-long-enough'), false);
  const invalidOrigin = { issuer: 'http://awiw-oauth.example', resource: RESOURCE, ownerBaseUrl: 'http://127.0.0.1:4173' };
  await assert.rejects(createRemoteMcpOAuth(invalidOrigin));
});

test('owner approval and matching browser cookie are required before library issues a code', async t => {
  const f = await fixture(t);
  const registered = await f.register();
  assert.equal(registered.response.status, 201, JSON.stringify(registered.body));
  const start = await f.begin(registered.body);
  assert.equal(start.response.status, 200, await start.response.text());
  assert.equal(f.oauth.pending().length, 1);
  const pending = f.oauth.pending()[0];
  assert.equal(pending.clientName, 'Claude Test');
  assert.equal(pending.redirectUri, REDIRECT);
  assert.equal(pending.scope, `${REMOTE_MCP_SCOPE} offline_access`);
  const stillWaiting = await f.request(start.interaction);
  assert.equal(stillWaiting.status, 200);
  assert.match(await stillWaiting.text(), /Approve this connection in AWIW/);
  assert.equal(f.oauth.approve(pending.id), true);
  const wrongBrowser = await f.request(start.interaction, {}, new Map());
  assert.equal(wrongBrowser.status, 400);
  const finished = await f.finish(start);
  assert.equal(finished.location?.origin, 'https://claude.ai', await finished.response.text());
  assert.equal(finished.location.searchParams.get('state'), 'test-state');
  assert.ok(finished.location.searchParams.get('code'));
  assert.equal(f.oauth.pending().length, 0);
  assert.equal(f.oauth.approvedCount(), 1);
  const issued = await f.token({ grant_type: 'authorization_code', client_id: registered.body.client_id, redirect_uri: REDIRECT, code: finished.location.searchParams.get('code'), code_verifier: start.verifier, resource: RESOURCE });
  assert.equal(issued.response.status, 200, JSON.stringify(issued.body));
  assert.equal(issued.body.token_type, 'Bearer');
  assert.equal(issued.body.expires_in, 600);
  assert.equal(issued.body.scope, REMOTE_MCP_SCOPE);
  assert.ok(issued.body.refresh_token);
  assert.equal(await f.oauth.validateBearer(issued.body.access_token), true);
  const refreshed = await f.token({ grant_type: 'refresh_token', client_id: registered.body.client_id, refresh_token: issued.body.refresh_token, resource: RESOURCE });
  assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
  assert.notEqual(refreshed.body.refresh_token, issued.body.refresh_token);
  assert.equal(await f.oauth.validateBearer(refreshed.body.access_token), true);
  const expanded = await f.token({ grant_type: 'refresh_token', client_id: registered.body.client_id, refresh_token: refreshed.body.refresh_token, scope: `${REMOTE_MCP_SCOPE} write`, resource: RESOURCE });
  assert.equal(expanded.response.status, 400);
  assert.equal(expanded.body.error, 'invalid_scope');
  const revoke = await f.request('/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: registered.body.client_id, token: issued.body.access_token, token_type_hint: 'access_token' }) });
  assert.equal(revoke.status, 200);
  assert.equal(await f.oauth.validateBearer(issued.body.access_token), false);
  const replay = await f.token({ grant_type: 'refresh_token', client_id: registered.body.client_id, refresh_token: issued.body.refresh_token, resource: RESOURCE });
  assert.equal(replay.response.status, 400);
  assert.equal(replay.body.error, 'invalid_grant');
  assert.equal(await f.oauth.validateBearer(refreshed.body.access_token), false);
  f.oauth.close();
  assert.equal(await f.oauth.validateBearer(issued.body.access_token), false);
  assert.equal(await f.oauth.validateBearer(refreshed.body.access_token), false);
  assert.equal(f.oauth.approvedCount(), 0);
});

test('DCR rejects unsupported callbacks, metadata fetches, expanded grants and unknown scopes', async t => {
  const f = await fixture(t);
  for (const input of [
    { redirect_uris: ['https://evil.example/callback'] },
    { redirect_uris: ['https://claude.ai/other'] },
    { redirect_uris: ['https://claude.ai.evil.example/api/mcp/auth_callback'] },
    { jwks_uri: 'http://127.0.0.1/private' },
    { sector_identifier_uri: 'http://127.0.0.1/private' },
    { request_uris: ['http://127.0.0.1/private'] },
    { grant_types: ['client_credentials'] },
    { response_types: ['token'] },
    { scope: `${REMOTE_MCP_SCOPE} write` },
  ]) {
    const registered = await f.register(input);
    assert.equal(registered.response.status, 400, JSON.stringify({ input, body: registered.body }));
    assert.ok(['invalid_client_metadata', 'invalid_scope'].includes(registered.body.error));
  }
});

test('Google relay registrations preserve exact redirects, PKCE, owner approval and durable Claude and Google refresh', async t => {
  const persistence = await persistenceFixture(), first = await fixture(t, { persistence });
  const claude = await approvedToken(first);
  const relayHosts = ['oauth-redirect.googleusercontent.com', 'oauth-redirect-sandbox.googleusercontent.com',
    'oauth-redirect-test.googleusercontent.com'];
  const redirects = relayHosts.flatMap(host => ['r/user_bound_custom-mcp-123456789-fixture_example', 'custom-mcp-fixture.example']
    .map(path => `https://${host}/${path}`));
  const registration = await first.register({ client_name: 'Gemini fixture', redirect_uris: redirects });
  assert.equal(registration.response.status, 201, JSON.stringify(registration.body));
  assert.deepEqual(registration.body.redirect_uris, redirects);
  const client = registration.body, redirect = redirects[0];
  for (const overrides of [
    { code_challenge: '', code_challenge_method: '' },
    { code_challenge_method: 'plain' },
    { redirect_uri: `https://${relayHosts[0]}/r/custom-mcp-unregistered` },
  ]) {
    const denied = await first.begin(client, { redirect_uri: redirect, ...overrides });
    assert.equal(denied.interaction, undefined);
    assert.ok(denied.response.status >= 400 || denied.location?.searchParams.has('error'));
    assert.equal(first.oauth.pending().length, 0);
  }
  const start = await first.begin(client, { redirect_uri: redirect });
  assert.ok(start.interaction);
  assert.equal(first.oauth.approvedCount(), 1, 'registering Gemini does not grant it the existing Claude approval');
  const pending = first.oauth.pending()[0];
  assert.equal(pending.clientName, 'Gemini fixture');
  assert.equal(pending.redirectUri, redirect);
  const page = await start.response.text();
  assert.ok(page.includes('External AI connections'));
  assert.ok(!page.includes('choose Claude web'));
  assert.equal(first.oauth.approve(pending.id), true);
  const finished = await first.finish(start);
  assert.equal(finished.location.origin + finished.location.pathname, redirect);
  const code = finished.location.searchParams.get('code');
  const wrongVerifier = await first.token({ grant_type: 'authorization_code', client_id: client.client_id,
    redirect_uri: redirect, code, code_verifier: randomBytes(32).toString('base64url'), resource: RESOURCE });
  assert.equal(wrongVerifier.response.status, 400);
  // A failed verifier can consume its code; use a new exact-scope approval.
  const retry = await first.begin(client, { redirect_uri: redirects[3] });
  assert.ok(retry.interaction);
  assert.equal(first.oauth.approve(first.oauth.pending()[0].id), true);
  const allowed = await first.finish(retry);
  const issued = await first.token({ grant_type: 'authorization_code', client_id: client.client_id,
    redirect_uri: redirects[3], code: allowed.location.searchParams.get('code'), code_verifier: retry.verifier, resource: RESOURCE });
  assert.equal(issued.response.status, 200, JSON.stringify(issued.body));
  assert.equal(first.oauth.approvedCount(), 2);
  assert.equal(await first.oauth.validateBearer(claude.token.access_token), true);
  assert.equal(await first.oauth.validateBearer(issued.body.access_token), true);
  await first.stop();

  const restored = await fixture(t, { persistence });
  assert.equal(restored.oauth.approvedCount(), 2);
  for (const saved of [{ client: claude.client, token: claude.token }, { client, token: issued.body }]) {
    assert.equal(await restored.oauth.validateBearer(saved.token.access_token), true);
    const refreshed = await restored.token({ grant_type: 'refresh_token', client_id: saved.client.client_id,
      refresh_token: saved.token.refresh_token, resource: RESOURCE });
    assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
    assert.equal(await restored.oauth.validateBearer(refreshed.body.access_token), true);
  }
});

test('Google relay DCR rejects spoofed endpoints, mixed providers, unsafe URL forms and excessive callback lists', async t => {
  const f = await fixture(t), google = 'https://oauth-redirect.googleusercontent.com/r/custom-mcp-fixture';
  for (const redirects of [
    [google, REDIRECT],
    Array.from({ length: 9 }, (_, index) => google + '-' + index),
    [google.replace('.com/', '.com.evil.example/')],
    [google.replace('oauth-redirect.', 'oauth-redirect-unknown.')],
    [google.replace('https:', 'http:')],
    [google.replace('.com/', '.com:443/')],
    [google.replace('.com/', '.com:444/')],
    [google.replace('https://', 'https://user:secret@')],
    [google.replace('/r/', '/r/../r/')],
    [google + '?code=secret'], [google + '#secret'],
    [google + '%2Fother'], [google + ':other'],
    [google + '/' + 'x'.repeat(400)],
  ]) {
    const rejected = await f.register({ redirect_uris: redirects });
    assert.equal(rejected.response.status, 400, JSON.stringify(redirects));
    assert.equal(rejected.body.error, 'invalid_client_metadata');
  }
  assert.equal(f.oauth.approvedCount(), 0);
  assert.deepEqual(f.oauth.pending(), []);
});

test('authenticated full App Claude, Google and Grok retain presentation hints and existing Claude tokens reach the gateway across durable refresh', async t => {
  const persistence = await persistenceFixture(), options = { persistence, toolCapabilities: [APP_CAPABILITY] };
  const first = await fixture(t, options), appScope = `${REMOTE_MCP_SCOPE} ${APP_SCOPE}`;
  const googleRedirects = ['https://oauth-redirect.googleusercontent.com/r/custom-mcp-fixture_example',
    'https://oauth-redirect-test.googleusercontent.com/r/user_bound_custom-mcp-123-fixture_example'];
  const google = await approvedToken(first, { scope: appScope, resource: IMAGE_RESOURCE, redirectUris: googleRedirects });
  const claude = await approvedToken(first, { scope: appScope, resource: IMAGE_RESOURCE });
  const grok = await approvedToken(first, { scope: appScope, resource: IMAGE_RESOURCE, redirectUris: GROK_REDIRECTS });
  const read = await approvedToken(first, { redirectUris: googleRedirects });
  assert.equal((await first.oauth.authorizeBearer(google.token.access_token, IMAGE_RESOURCE)).clientProvider, 'gemini');
  assert.equal((await first.oauth.authorizeBearer(claude.token.access_token, IMAGE_RESOURCE)).clientProvider, 'claude');
  assert.equal((await first.oauth.authorizeBearer(grok.token.access_token, IMAGE_RESOURCE)).clientProvider, 'grok');
  assert.equal((await first.oauth.authorizeBearer(read.token.access_token, RESOURCE)).clientProvider, 'gemini');
  await first.stop();
  const restored = await fixture(t, options);
  const verifyClaudeGateway = async token => {
    const endpoint = createRemotePlanningMcp({ baseUrl: 'http://127.0.0.1:9', token: 'readonly-local-readiness-probe-fixture', toolCapabilities: [APP_CAPABILITY],
      getResource: pathname => ISSUER + pathname, authorizeBearer: (value, resource) => restored.oauth.authorizeBearer(value, resource) });
    try {
      const invoke = async (method, params = {}) => {
        const response = await endpoint.handler(new Request('http://localhost:54321/mcp-image', { method: 'POST', headers: {
          host: 'localhost:54321', authorization: 'Bearer ' + token, 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'MCP-Protocol-Version': '2025-11-25' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) }));
        assert.equal(response.status, 200); return (await response.json()).result;
      };
      const catalog = await invoke('tools/list');
      assert.deepEqual(new Set(catalog.tools.map(tool => tool.name)), new Set([...Object.values(APP_GATEWAY_NAMES), 'awiw_show_media', 'awiw_media_chunk']));
      const music = await invoke('tools/call', { name: APP_GATEWAY_NAMES.describe, arguments: { toolName: 'awiw_music_generate' } });
      assert.notEqual(music.isError, true);
      assert.ok(music.structuredContent.data.tool.inputSchema.properties.settings.properties.repaintingStart);
      assert.ok(endpoint.diagnostic().recent.every(entry => entry.provider === 'claude'));
      assert.deepEqual(restored.oauth.pending(), [], 'Existing token presentation never starts another consent flow');
    } finally { await endpoint.close(); }
  };
  await verifyClaudeGateway(claude.token.access_token);
  for (const [saved, resource, expected] of [[google, IMAGE_RESOURCE, 'gemini'], [claude, IMAGE_RESOURCE, 'claude'],
    [grok, IMAGE_RESOURCE, 'grok'], [read, RESOURCE, 'gemini']]) {
    assert.equal((await restored.oauth.authorizeBearer(saved.token.access_token, resource)).clientProvider, expected);
    const refresh = await restored.token({ grant_type: 'refresh_token', client_id: saved.client.client_id,
      refresh_token: saved.token.refresh_token, resource });
    assert.equal(refresh.response.status, 200, JSON.stringify(refresh.body));
    assert.equal((await restored.oauth.authorizeBearer(refresh.body.access_token, resource)).clientProvider, expected);
    if (expected === 'claude') await verifyClaudeGateway(refresh.body.access_token);
  }
  assert.equal(restored.oauth.approvedCount(), 4);
});

test('Grok DCR accepts only its two exact official callbacks and still requires PKCE and separate owner approval', async t => {
  const f = await fixture(t), registered = await f.register({ client_name: 'Grok fixture', redirect_uris: GROK_REDIRECTS });
  assert.equal(registered.response.status, 201);
  for (const redirect_uris of [[GROK_REDIRECTS[0], REDIRECT],
    [GROK_REDIRECTS[0], 'https://oauth-redirect.googleusercontent.com/r/fixture'],
    [GROK_REDIRECTS[0] + '?secret=canary'], [GROK_REDIRECTS[0] + '#canary'],
    [GROK_REDIRECTS[0].replace('grok.com/', 'grok.com.evil.example/')],
    [GROK_REDIRECTS[0].replace('grok.com/', 'grok.com:444/')],
    [GROK_REDIRECTS[0].replace('https://', 'https://user@')],
    [GROK_REDIRECTS[0].slice(0, -1)], ['https://grok.com/another-callback/']]) {
    const rejected = await f.register({ redirect_uris });
    assert.equal(rejected.response.status, 400); assert.equal(rejected.body.error, 'invalid_client_metadata');
  }
  const missingPkce = await f.begin(registered.body, { redirect_uri: GROK_REDIRECTS[0], code_challenge: '', code_challenge_method: '' });
  assert.equal(missingPkce.interaction, undefined); assert.equal(f.oauth.pending().length, 0);
  const start = await f.begin(registered.body, { redirect_uri: GROK_REDIRECTS[0] });
  assert.ok(start.interaction); assert.equal(f.oauth.approvedCount(), 0);
  assert.equal(f.oauth.pending()[0].clientName, 'Grok fixture');
  assert.equal(f.oauth.deny(f.oauth.pending()[0].id), true);
  const denied = await f.finish(start); assert.equal(denied.location.searchParams.get('error'), 'access_denied');
  assert.equal(f.oauth.approvedCount(), 0);
});

test('successful Grok DCR scope provenance distinguishes current requestable defaults from explicit narrower scope without retaining secrets', async t => {
  const f = await fixture(t, { toolCapabilities: [APP_CAPABILITY] }), canary = 'sensitive-dcr-scope-canary';
  assert.equal(f.oauth.registrationDiagnostic(), null);
  const omitted = await f.register({ client_name: canary, client_secret: canary, state: canary,
    redirect_uris: GROK_REDIRECTS, scope: undefined });
  assert.equal(omitted.response.status, 201);
  assert.equal(omitted.body.scope, `${REMOTE_MCP_SCOPE} ${APP_SCOPE} offline_access`, 'omitted DCR scope advertises current requestable scopes, not an access grant');
  let value = f.oauth.registrationDiagnostic();
  assert.deepEqual(Object.keys(value).sort(), ['provider', 'scopeProvided', 'requestedScopes', 'registeredScopes', 'returnedScopes', 'at'].sort());
  assert.equal(value.provider, 'grok'); assert.equal(value.scopeProvided, false);
  assert.deepEqual(value.requestedScopes, []);
  assert.deepEqual(value.registeredScopes, [REMOTE_MCP_SCOPE, APP_SCOPE, 'offline_access']);
  assert.deepEqual(value.returnedScopes, [REMOTE_MCP_SCOPE, APP_SCOPE, 'offline_access']);
  assert.ok(Number.isFinite(Date.parse(value.at)));
  assert.ok(!JSON.stringify(value).includes(canary)); assert.ok(!JSON.stringify(value).includes(omitted.body.client_id));
  value.requestedScopes.push(canary); assert.ok(!JSON.stringify(f.oauth.registrationDiagnostic()).includes(canary));
  const explicit = await f.register({ client_name: canary, redirect_uris: GROK_REDIRECTS, scope: REMOTE_MCP_SCOPE });
  assert.equal(explicit.response.status, 201);
  value = f.oauth.registrationDiagnostic();
  assert.equal(value.scopeProvided, true);
  assert.deepEqual(value.requestedScopes, [REMOTE_MCP_SCOPE]);
  assert.deepEqual(value.registeredScopes, [REMOTE_MCP_SCOPE]);
  assert.deepEqual(value.returnedScopes, [REMOTE_MCP_SCOPE]);
  assert.ok(!JSON.stringify(explicit.body).includes('scopeProvided'), 'the owner diagnostic is not added to public DCR output');
  const rejected = await f.register({ redirect_uris: GROK_REDIRECTS, scope: `${REMOTE_MCP_SCOPE} ${canary}` });
  assert.equal(rejected.response.status, 400);
  assert.deepEqual(f.oauth.registrationDiagnostic(), value, 'failed registration does not replace the last successful summary');
  assert.ok(!JSON.stringify(f.oauth.registrationDiagnostic()).includes(canary));
  assert.equal(f.oauth.approvedCount(), 0, 'registering and diagnosing never grant access');
  await f.stop(); assert.equal(f.oauth.registrationDiagnostic(), null);
});

test('current DCR defaults require matching resource and separate App consent while explicit read registration stays narrow', async t => {
  const f = await fixture(t, { toolCapabilities: [APP_CAPABILITY] });
  const registration = await f.register({ client_name: 'Grok default-scope fixture', redirect_uris: GROK_REDIRECTS, scope: undefined });
  assert.equal(registration.response.status, 201);
  const scope = `${REMOTE_MCP_SCOPE} ${APP_SCOPE} offline_access`, redirect = GROK_REDIRECTS[0];
  assert.equal(registration.body.scope, scope);
  assert.equal(f.oauth.approvedCount(), 0);
  assert.equal(f.oauth.partnerApprovedCount(), 0);
  const wrongResource = await f.begin(registration.body, { redirect_uri: redirect, scope, resource: RESOURCE });
  assert.equal(wrongResource.interaction, undefined);
  assert.equal(wrongResource.response.status, 400, 'App scopes cannot be silently downgraded onto the read-only resource');
  const omittedAppScope = await f.begin(registration.body, { redirect_uri: redirect, scope: `${REMOTE_MCP_SCOPE} offline_access`, resource: IMAGE_RESOURCE });
  assert.equal(omittedAppScope.interaction, undefined);
  assert.equal(omittedAppScope.response.status, 400, 'a client must actually request App scope at the App resource');
  const start = await f.begin(registration.body, { redirect_uri: redirect, scope, resource: IMAGE_RESOURCE });
  assert.ok(start.interaction);
  assert.equal(f.oauth.approvedCount(), 0, 'requestable DCR metadata cannot replace owner approval');
  const pending = f.oauth.pending()[0]; assert.equal(pending.scope, scope);
  assert.equal(f.oauth.approve(pending.id), true);
  const finished = await f.finish(start);
  const issued = await f.token({ grant_type: 'authorization_code', client_id: registration.body.client_id,
    redirect_uri: redirect, code: finished.location.searchParams.get('code'), code_verifier: start.verifier, resource: IMAGE_RESOURCE });
  assert.equal(issued.response.status, 200);
  assert.equal(issued.body.scope, `${REMOTE_MCP_SCOPE} ${APP_SCOPE}`);
  assert.equal((await f.oauth.authorizeBearer(issued.body.access_token, IMAGE_RESOURCE)).clientProvider, 'grok');
  assert.equal(await f.oauth.authorizeBearer(issued.body.access_token, RESOURCE), null);
  const read = await f.register({ redirect_uris: GROK_REDIRECTS, scope: `${REMOTE_MCP_SCOPE} offline_access` });
  assert.equal(read.response.status, 201);
  assert.equal(read.body.scope, `${REMOTE_MCP_SCOPE} offline_access`, 'explicit narrower DCR scope must not be expanded');
  const readStart = await f.begin(read.body, { redirect_uri: redirect });
  assert.ok(readStart.interaction, 'explicit read-only registration still reaches its own read-only consent');
  assert.equal(f.oauth.pending()[0].resource, RESOURCE);
  assert.equal(f.oauth.pending()[0].scope, `${REMOTE_MCP_SCOPE} offline_access`);
  assert.equal(f.oauth.partnerApprovedCount(), 1, 'starting a read-only consent cannot widen or revoke App grants');
  const readOnlyOwner = await fixture(t);
  const readDefault = await readOnlyOwner.register({ redirect_uris: GROK_REDIRECTS, scope: undefined });
  assert.equal(readDefault.response.status, 201);
  assert.equal(readDefault.body.scope, `${REMOTE_MCP_SCOPE} offline_access`, 'a read-only server never advertises an App default');
});

test('rejected DCR exposes only bounded recognized Google relay callback locations to the local owner', async t => {
  const f = await fixture(t);
  const issued = await approvedToken(f), canary = 'synthetic-sensitive-canary';
  const google = 'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fixture-awiw_example';
  const relay = 'https://oauth-redirect-sandbox.googleusercontent.com/r/user_bound_custom-mcp-fixture2-awiw_example';
  const rejected = await f.register({ client_name: canary, client_id: canary, client_secret: canary,
    state: canary, redirect_uris: [google, relay, REDIRECT, 'https://unknown.example/' + canary,
      google + '?token=' + canary, google + '#' + canary,
      'https://' + canary + '@oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fixture',
      'https://oauth-redirect.googleusercontent.com.evil.example/r/user_bound_custom-mcp-' + canary,
      ...Array.from({ length: 30 }, () => google + '-' + canary)] });
  assert.equal(rejected.response.status, 400, 'diagnostics must not accept unsupported or mixed callbacks');
  assert.equal(rejected.body.error, 'invalid_client_metadata');
  const diagnostic = f.oauth.diagnostic();
  assert.equal(diagnostic.stage, 'registration_create.error');
  const { rejectedGoogleCallbacks, rejectedCallbacks, ...summary } = diagnostic.registration;
  assert.deepEqual(summary, { redirectCount: 16, inspectedCount: 8, truncated: true,
    callbackKinds: { claude: 1, grok: 0, googleRelay: 2, other: 5 }, googleCallbacks: [
      { origin: 'https://oauth-redirect.googleusercontent.com', pathname: '/r/user_bound_custom-mcp-fixture-awiw_example' },
      { origin: 'https://oauth-redirect-sandbox.googleusercontent.com', pathname: '/r/user_bound_custom-mcp-fixture2-awiw_example' },
    ] });
  assert.equal(rejectedCallbacks.length, 5);
  assert.equal(rejectedCallbacks[0].domainFamily, 'other');
  assert.ok(!Object.hasOwn(rejectedCallbacks[0], 'hostname'));
  assert.deepEqual(rejectedGoogleCallbacks, [
    { origin: 'https://oauth-redirect.googleusercontent.com', pathname: new URL(google).pathname, hasQuery: true, hasHash: false },
    { origin: 'https://oauth-redirect.googleusercontent.com', pathname: new URL(google).pathname, hasQuery: false, hasHash: true },
  ]);
  assert.ok(!JSON.stringify(diagnostic).includes(canary));
  assert.ok(!JSON.stringify(diagnostic).includes(issued.client.client_id));
  assert.ok(!JSON.stringify(diagnostic).includes(issued.token.access_token));
  assert.ok(!JSON.stringify(rejected.body).includes('registration'), 'public errors must not disclose owner diagnostics');
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp']) {
    assert.ok(!JSON.stringify(await (await f.request(path)).json()).includes('googleCallbacks'));
  }
  diagnostic.registration.googleCallbacks[0].pathname = canary;
  assert.ok(!JSON.stringify(f.oauth.diagnostic()).includes(canary), 'callers cannot mutate the retained summary');
  assert.equal(await f.oauth.validateBearer(issued.token.access_token), true, 'existing Claude approval is unchanged');
  const refreshed = await f.token({ grant_type: 'refresh_token', client_id: issued.client.client_id,
    refresh_token: issued.token.refresh_token, resource: RESOURCE });
  assert.equal(refreshed.response.status, 200);
  assert.equal(f.oauth.approvedCount(), 1);
  await f.stop(); assert.equal(f.oauth.diagnostic(), null);
});

test('rejected DCR keeps arbitrary URLs private while reporting Google relay structure separately from acceptance', async t => {
  const f = await fixture(t), canary = 'synthetic-sensitive-canary';
  for (const callback of [
    'https://oauth-redirect.googleusercontent.com.evil.example/other/' + canary,
    'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-' + 'x'.repeat(400),
    'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fixture%2Ftoken',
    'http://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-' + canary,
    'https://oauth-redirect.googleusercontent.com:444/r/user_bound_custom-mcp-' + canary,
    'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fixture?',
    'https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-fixture#',
    'https://oauth-redirect-test.googleusercontent.com/r/custom-mcp-fixture.example/part:one',
  ]) {
    const rejected = await f.register({ redirect_uris: [callback] });
    assert.equal(rejected.response.status, 400);
    const value = f.oauth.diagnostic();
    const { rejectedGoogleCallbacks, rejectedCallbacks, ...summary } = value.registration;
    assert.deepEqual(summary, { redirectCount: 1, inspectedCount: 1, truncated: false,
      callbackKinds: { claude: 0, grok: 0, googleRelay: 0, other: 1 }, googleCallbacks: [] });
    assert.equal(rejectedCallbacks.length, 1);
    const parsed = new URL(callback);
    if (rejectedGoogleCallbacks) {
      assert.equal(rejectedGoogleCallbacks.length, 1);
      assert.equal(rejectedGoogleCallbacks[0].origin, parsed.origin);
      assert.equal(rejectedGoogleCallbacks[0].pathname, parsed.pathname);
      assert.equal(rejectedGoogleCallbacks[0].hasQuery, callback.includes('?'));
      assert.equal(rejectedGoogleCallbacks[0].hasHash, callback.includes('#'));
    }
    assert.ok(!JSON.stringify(value).includes(canary));
  }
});

test('provider rejects missing PKCE, mismatched redirect, invalid resource and unknown request scope', async t => {
  const f = await fixture(t);
  const { body: client } = await f.register();
  for (const overrides of [
    { code_challenge: '', code_challenge_method: '' },
    { code_challenge_method: 'plain' },
    { redirect_uri: `${REDIRECT}?unexpected=1` },
    { resource: 'https://evil.example/mcp' },
    { scope: `${REMOTE_MCP_SCOPE} write` },
  ]) {
    const started = await f.begin(client, overrides);
    assert.equal(started.interaction, undefined, JSON.stringify(overrides));
    assert.ok(started.response.status >= 400 || started.location?.searchParams.has('error'), JSON.stringify({ overrides, status: started.response.status }));
  }
  assert.deepEqual(f.oauth.pending(), []);
});

test('denial returns access_denied and invalid code verifier cannot obtain a token', async t => {
  const f = await fixture(t);
  const { body: client } = await f.register();
  const deniedStart = await f.begin(client);
  assert.equal(f.oauth.deny(f.oauth.pending()[0].id), true);
  const denied = await f.finish(deniedStart);
  assert.equal(denied.location.searchParams.get('error'), 'access_denied');
  assert.equal(f.oauth.approvedCount(), 0);
  const start = await f.begin(client);
  assert.equal(f.oauth.approve(f.oauth.pending()[0].id), true);
  const finished = await f.finish(start);
  const issued = await f.token({ grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: REDIRECT, code: finished.location.searchParams.get('code'), code_verifier: randomBytes(32).toString('base64url'), resource: RESOURCE });
  assert.equal(issued.response.status, 400);
  assert.equal(issued.body.error, 'invalid_grant');
});

test('codes are single-use and bound to the client/resource; approval APIs are never public', async t => {
  const f = await fixture(t);
  for (const path of ['/oauth/approve', '/api/ai-connections/remote/oauth/approve', '/api/ai-connections/remote/oauth/deny']) {
    const response = await f.request(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: 'an-untrusted-request' }) });
    assert.equal(response.status, 404);
  }
  const { body: client } = await f.register();
  const { body: secondClient } = await f.register({ client_name: 'Second test client' });
  async function authorization() {
    const start = await f.begin(client);
    assert.ok(start.interaction);
    assert.equal(f.oauth.approve(f.oauth.pending()[0].id), true);
    const finished = await f.finish(start);
    const code = finished.location?.searchParams.get('code');
    assert.ok(code);
    return { grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: REDIRECT, code, code_verifier: start.verifier, resource: RESOURCE };
  }
  const crossClient = await f.token({ ...await authorization(), client_id: secondClient.client_id });
  assert.equal(crossClient.response.status, 400);
  assert.equal(crossClient.body.error, 'invalid_grant');
  const crossResource = await f.token({ ...await authorization(), resource: 'https://different.example/mcp' });
  assert.equal(crossResource.response.status, 400);
  assert.ok(['invalid_target', 'invalid_grant'].includes(crossResource.body.error));
  const parameters = await authorization();
  const issued = await f.token(parameters);
  assert.equal(issued.response.status, 200);
  assert.equal(await f.oauth.validateBearer(issued.body.access_token), true);
  const replay = await f.token(parameters);
  assert.equal(replay.response.status, 400);
  assert.equal(replay.body.error, 'invalid_grant');
});

test('image OAuth is opt-in and discovery keeps the read-only resource unchanged', async t => {
  const disabled = await fixture(t);
  assert.equal((await disabled.request('/.well-known/oauth-protected-resource/mcp-image')).status, 404);
  const rejected = await disabled.register({ scope: `${IMAGE_SCOPES} offline_access` });
  assert.equal(rejected.response.status, 400);
  const enabled = await fixture(t, { allowImageGeneration: true });
  const read = await (await enabled.request('/.well-known/oauth-protected-resource/mcp')).json();
  assert.deepEqual(read.scopes_supported, [REMOTE_MCP_SCOPE, 'offline_access']);
  assert.equal(read.resource, RESOURCE);
  const image = await (await enabled.request('/.well-known/oauth-protected-resource/mcp-image')).json();
  assert.equal(image.resource, IMAGE_RESOURCE);
  assert.deepEqual(image.authorization_servers, [ISSUER]);
  assert.deepEqual(image.scopes_supported, [REMOTE_MCP_SCOPE, REMOTE_MCP_IMAGE_SCOPE, 'offline_access']);
  const discovery = await (await enabled.request('/.well-known/oauth-authorization-server')).json();
  assert.equal(discovery.issuer, ISSUER);
  assert.ok(discovery.scopes_supported.includes(REMOTE_MCP_IMAGE_SCOPE));
});

test('separate image approval binds audience, scope, capability profile and pending permission copy', async t => {
  const f = await fixture(t, { allowImageGeneration: true });
  const existing = await approvedToken(f);
  const { actor: readActor, clientProvider: readProvider, ...readPolicy } = await f.oauth.authorizeBearer(existing.token.access_token, RESOURCE);
  assert.deepEqual(readPolicy, { profile: 'planning-readonly', resource: RESOURCE, scope: REMOTE_MCP_SCOPE });
  assert.equal(readActor.clientId, existing.client.client_id); assert.equal(readProvider, 'claude');
  assert.equal(await f.oauth.authorizeBearer(existing.token.access_token, IMAGE_RESOURCE), null);
  assert.equal(f.oauth.imageApprovedCount(), 0);
  const registration = await f.register({ scope: `${IMAGE_SCOPES} offline_access`, client_name: 'Claude Image Test' });
  assert.equal(registration.response.status, 201);
  const start = await f.begin(registration.body, { scope: `${IMAGE_SCOPES} offline_access`, resource: IMAGE_RESOURCE });
  assert.equal(start.response.status, 200);
  const page = await start.response.text();
  assert.match(page, /one-image generation/);
  assert.match(page, /saving that result to Assets/);
  assert.match(page, /Director are not provided/);
  const pending = f.oauth.pending()[0];
  assert.equal(pending.resource, IMAGE_RESOURCE);
  assert.equal(pending.scope, `${IMAGE_SCOPES} offline_access`);
  assert.equal(f.oauth.imageApprovedCount(), 0, 'displaying the request must not approve it');
  assert.equal(f.oauth.approve(pending.id), true);
  const finished = await f.finish(start);
  const issued = await f.token({ grant_type: 'authorization_code', client_id: registration.body.client_id, redirect_uri: REDIRECT, code: finished.location.searchParams.get('code'), code_verifier: start.verifier, resource: IMAGE_RESOURCE });
  assert.equal(issued.response.status, 200, JSON.stringify(issued.body));
  assert.equal(issued.body.scope, IMAGE_SCOPES);
  const { actor: imageActor, clientProvider: imageProvider, ...imagePolicy } = await f.oauth.authorizeBearer(issued.body.access_token, IMAGE_RESOURCE);
  assert.deepEqual(imagePolicy, { profile: 'image-create', resource: IMAGE_RESOURCE, scope: IMAGE_SCOPES });
  assert.equal(imageActor.clientId, registration.body.client_id); assert.equal(imageProvider, 'claude');
  assert.equal(await f.oauth.authorizeBearer(issued.body.access_token, RESOURCE), null);
  assert.equal(await f.oauth.validateBearer(issued.body.access_token), false);
  assert.equal(await f.oauth.validateBearer(existing.token.access_token), true);
  assert.equal(f.oauth.imageApprovedCount(), 1);
  assert.equal(f.oauth.approvedCount(), 2);
  const refreshed = await f.token({ grant_type: 'refresh_token', client_id: registration.body.client_id, refresh_token: issued.body.refresh_token, resource: IMAGE_RESOURCE });
  assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
  assert.equal(refreshed.body.scope, IMAGE_SCOPES);
  assert.equal((await f.oauth.authorizeBearer(refreshed.body.access_token, IMAGE_RESOURCE)).profile, 'image-create');
  const revoked = await f.request('/oauth/revoke', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: registration.body.client_id, token: refreshed.body.refresh_token, token_type_hint: 'refresh_token' }) });
  assert.equal(revoked.status, 200);
  assert.equal(await f.oauth.authorizeBearer(refreshed.body.access_token, IMAGE_RESOURCE), null);
  assert.equal(f.oauth.imageApprovedCount(), 0, 'revoked grants must not remain displayed as usable image approval');
  assert.equal(f.oauth.approvedCount(), 1);
  assert.equal(await f.oauth.validateBearer(existing.token.access_token), true);
});

test('authorization rejects scope/resource mismatches and cannot expand a registered read-only client', async t => {
  const f = await fixture(t, { allowImageGeneration: true });
  const { body: readClient } = await f.register();
  const { body: imageClient } = await f.register({ scope: `${IMAGE_SCOPES} offline_access` });
  for (const [client, overrides] of [
    [readClient, { scope: `${IMAGE_SCOPES} offline_access`, resource: IMAGE_RESOURCE }],
    [imageClient, { scope: `${IMAGE_SCOPES} offline_access`, resource: RESOURCE }],
    [imageClient, { scope: `${REMOTE_MCP_SCOPE} offline_access`, resource: IMAGE_RESOURCE }],
    [imageClient, { scope: `${IMAGE_SCOPES} offline_access`, resource: 'https://other.example/mcp-image' }],
    [imageClient, { scope: `${IMAGE_SCOPES} offline_access`, resource: '' }],
  ]) {
    const start = await f.begin(client, overrides);
    assert.equal(start.interaction, undefined, JSON.stringify(overrides));
    assert.ok(start.response.status >= 400 || start.location?.searchParams.has('error'), JSON.stringify(overrides));
  }
  assert.deepEqual(f.oauth.pending(), []);
  const { client, token } = await approvedToken(f);
  const expanded = await f.token({ grant_type: 'refresh_token', client_id: client.client_id, refresh_token: token.refresh_token, scope: IMAGE_SCOPES, resource: IMAGE_RESOURCE });
  assert.equal(expanded.response.status, 400);
  assert.equal(expanded.body.error, 'invalid_scope');
  assert.equal(await f.oauth.authorizeBearer(token.access_token, IMAGE_RESOURCE), null);
  assert.equal(await f.oauth.validateBearer(token.access_token), true);
});

test('authorization refuses multiple resources, missing image audience and image-only scope before creating an approval', async t => {
  const f = await fixture(t, { allowImageGeneration: true });
  const { body: client } = await f.register({ scope: `${IMAGE_SCOPES} offline_access` });
  const verifier = randomBytes(32).toString('base64url');
  const base = { client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', scope: `${IMAGE_SCOPES} offline_access`, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'consent' };
  const multiple = new URLSearchParams({ ...base, resource: RESOURCE });
  multiple.append('resource', IMAGE_RESOURCE);
  for (const query of [multiple, new URLSearchParams(base), new URLSearchParams({ ...base, scope: REMOTE_MCP_IMAGE_SCOPE, resource: IMAGE_RESOURCE })]) {
    const response = await f.request(`/oauth/authorize?${query}`);
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('location'), null);
  }
  assert.deepEqual(f.oauth.pending(), []);
  assert.equal(f.oauth.approvedCount(), 0);
  assert.equal(f.oauth.imageApprovedCount(), 0);
});

test('image approvals survive restart separately and disabling the option preserves the existing read grant', async t => {
  const persistence = await persistenceFixture();
  const first = await fixture(t, { persistence, allowImageGeneration: true });
  const read = await approvedToken(first);
  const image = await approvedToken(first, { image: true });
  assert.equal(first.oauth.imageApprovedCount(), 1);
  await first.stop();
  const disabled = await fixture(t, { persistence });
  assert.equal(disabled.oauth.approvedCount(), 2);
  assert.equal(disabled.oauth.imageApprovedCount(), 0);
  assert.equal(await disabled.oauth.validateBearer(read.token.access_token), true);
  assert.equal(await disabled.oauth.authorizeBearer(image.token.access_token, IMAGE_RESOURCE), null);
  assert.equal((await disabled.request('/.well-known/oauth-protected-resource/mcp-image')).status, 404);
  const refreshed = await disabled.token({ grant_type: 'refresh_token', client_id: read.client.client_id, refresh_token: read.token.refresh_token, resource: RESOURCE });
  assert.equal(refreshed.response.status, 200, JSON.stringify(refreshed.body));
  assert.equal(await disabled.oauth.validateBearer(refreshed.body.access_token), true);
  await disabled.stop();
  const enabled = await fixture(t, { persistence, allowImageGeneration: true });
  assert.equal(enabled.oauth.approvedCount(), 2);
  assert.equal(enabled.oauth.imageApprovedCount(), 1);
  assert.equal(await enabled.oauth.validateBearer(refreshed.body.access_token), true);
  assert.equal((await enabled.oauth.authorizeBearer(image.token.access_token, IMAGE_RESOURCE)).profile, 'image-create');
  await enabled.stop();
  await forgetRemoteMcpOAuthPersistence({ directory: persistence.directory, issuer: ISSUER });
});
