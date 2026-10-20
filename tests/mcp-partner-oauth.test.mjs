import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { join, resolve, sep } from 'node:path';
import { createRemoteMcpOAuth, REMOTE_MCP_SCOPE as READ, REMOTE_MCP_IMAGE_SCOPE as IMAGE } from '../backend/remote-mcp-oauth.mjs';
import { createRemotePlanningMcp } from '../mcp/remote-http.mjs';
import { partnerToolNames, CREATIVE_CAPABILITY, CREATIVE_SCOPE, APP_CAPABILITY, APP_SCOPE, LEGACY_MCP_CAPABILITY_IDS, scopesForCapabilities } from '../mcp/capabilities.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';
import { IMAGE_CREATE_TOOLS, PLANNING_READONLY_TOOLS } from '../mcp/profiles.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const ISSUER = 'https://partner-oauth.example', RESOURCE = ISSUER + '/mcp', PARTNER = ISSUER + '/mcp-image';
const REDIRECT = 'https://claude.ai/api/mcp/auth_callback', ASSETS = 'awiw:assets:read', CONTENT = 'awiw:assets:content';
const selected = ['assets-read', 'assets-content', 'image-create'];
const scopes = `${READ} ${ASSETS} ${CONTENT} ${IMAGE}`;
const privateProbe = 'test-only-private-readiness-key-at-least-thirtytwo';

async function fixture(t, options = {}) {
  const oauth = await createRemoteMcpOAuth({ issuer: ISSUER, resource: RESOURCE, ownerBaseUrl: 'http://127.0.0.1:4173', ...options });
  const server = createServer(async (req, res) => { if (!await oauth.handle(req, res)) { res.writeHead(404); res.end(); } });
  await listenForFetch(server); const base = `http://127.0.0.1:${server.address().port}`, cookies = new Map(); let stopped = false;
  const stop = async () => { if (stopped) return; stopped = true; await oauth.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); };
  t.after(stop);
  async function request(path, options = {}) {
    const target = new URL(path, ISSUER); assert.equal(target.origin, ISSUER, 'never fetch a real external callback');
    const headers = new Headers(options.headers); if (cookies.size) headers.set('cookie', [...cookies].map(([name, value]) => `${name}=${value}`).join('; '));
    const response = await fetch(base + target.pathname + target.search, { ...options, headers, redirect: 'manual' });
    for (const value of response.headers.getSetCookie()) { const [cookie] = value.split(';'), n = cookie.indexOf('='), name = cookie.slice(0, n), text = cookie.slice(n + 1); if (text) cookies.set(name, text); else cookies.delete(name); }
    return response;
  }
  async function register(scope) {
    const response = await request('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Partner fixture', redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: scope + ' offline_access' }) });
    const value = await response.json(); assert.equal(response.status, 201, JSON.stringify(value)); return value;
  }
  async function begin(client, scope, resource = PARTNER) {
    const verifier = randomBytes(32).toString('base64url'), query = new URLSearchParams({ client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code', scope: scope + ' offline_access', state: 'fixture', resource,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'consent' });
    let response = await request('/oauth/authorize?' + query);
    for (let i = 0; i < 8 && [302, 303].includes(response.status); i++) {
      const location = new URL(response.headers.get('location'), ISSUER);
      if (location.origin !== ISSUER) return { response, location, verifier };
      if (location.pathname.startsWith('/interaction/')) return { response: await request(location.href), interaction: location.href, verifier };
      response = await request(location.href);
    }
    return { response, verifier };
  }
  async function token(body) {
    const response = await request('/oauth/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(body) });
    return { status: response.status, body: await response.json() };
  }
  async function finish(client, start, resource = PARTNER, { approved = true } = {}) {
    const pending = oauth.pending().find(item => item.resource === resource); assert.ok(pending);
    assert.equal(approved ? oauth.approve(pending.id) : oauth.deny(pending.id), true);
    let response = await request(start.interaction), location;
    for (let i = 0; i < 8 && [302, 303].includes(response.status); i++) {
      location = new URL(response.headers.get('location'), ISSUER); if (location.origin !== ISSUER) break; response = await request(location.href);
    }
    assert.ok(location && location.origin === new URL(REDIRECT).origin);
    if (!approved) return { denied: location.searchParams.get('error') };
    const issued = await token({ grant_type: 'authorization_code', client_id: client.client_id, redirect_uri: REDIRECT, code: location.searchParams.get('code'), code_verifier: start.verifier, resource });
    assert.equal(issued.status, 200, JSON.stringify(issued.body)); return issued.body;
  }
  async function issue(scope, resource = PARTNER, existingClient) { const client = existingClient || await register(scope), start = await begin(client, scope, resource); assert.ok(start.interaction, await start.response.text()); return { client, token: await finish(client, start, resource) }; }
  return { oauth, request, begin, finish, register, issue, token, stop };
}
async function persistence(t, task = 'partner-assets-2026-10-19') {
  const base = await ensureDevelopmentDirectory(process.cwd(), task, 'oauth-fixtures'), directory = await mkdtemp(join(base, 'fixture-'));
  t.after(async () => { assert.ok(resolve(directory).startsWith(resolve(base) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { enabled: true, directory, platform: 'win32', protect: async value => Buffer.from('synthetic:' + value).toString('base64'), unprotect: async value => { const decoded = Buffer.from(value, 'base64').toString(); assert.ok(decoded.startsWith('synthetic:')); return decoded.slice(10); } };
}
async function listTools(t, oauth, bearer, toolCapabilities, path = '/mcp-image', extra = {}) {
  const endpoint = createRemotePlanningMcp({ baseUrl: 'http://127.0.0.1:4173', token: privateProbe, toolCapabilities,
    getResource: pathname => ISSUER + pathname, authorizeBearer: (token, resource) => oauth.authorizeBearer(token, resource), ...extra });
  t.after(() => endpoint.close());
  let cursor,first,status,pageCount=0;const tools=[];
  do{
    const response = await endpoint.handler(new Request('http://localhost:54321' + path, { method: 'POST', headers: { host: 'localhost:54321', authorization: 'Bearer ' + bearer,
      accept: 'application/json, text/event-stream', 'content-type': 'application/json', 'MCP-Protocol-Version': '2025-11-25' }, body: JSON.stringify({ jsonrpc: '2.0', method: 'tools/list', params: cursor?{cursor}:{}, id: ++pageCount }) }));
    const body=await response.json();if(!first){first=body;status=response.status;}
    if(response.status!==200||!Array.isArray(body.result?.tools))return {status:response.status,body};
    tools.push(...body.result.tools);cursor=body.result.nextCursor;assert.ok(pageCount<1000,'Tool catalog must finish its bounded page sequence.');
  }while(cursor);
  const {nextCursor:_cursor,...result}=first.result;
  return {status,body:{...first,result:{...result,tools}},async callTool(name,args){
    const response=await endpoint.handler(new Request('http://localhost:54321'+path,{method:'POST',headers:{host:'localhost:54321',authorization:'Bearer '+bearer,
      accept:'application/json, text/event-stream','content-type':'application/json','MCP-Protocol-Version':'2025-11-25'},body:JSON.stringify({jsonrpc:'2.0',method:'tools/call',params:{name,arguments:args},id:++pageCount})}));
    assert.equal(response.status,200);return (await response.json()).result;
  }};
}

test('saved legacy read and image grants keep exact tools while a known Claude client requests separate Partner approval', async t => {
  const saved = await persistence(t), original = await fixture(t, { persistence: saved, allowImageGeneration: true });
  const read = await original.issue(READ, RESOURCE), image = await original.issue(`${READ} ${IMAGE}`);
  assert.equal(original.oauth.approvedCount(), 2); await original.stop();
  const expanded = await fixture(t, { persistence: saved, allowImageGeneration: true, toolCapabilities: selected });
  assert.equal(expanded.oauth.approvedCount(), 2); assert.equal(expanded.oauth.partnerApprovedCount(), 0);
  const oldRead = await listTools(t, expanded.oauth, read.token.access_token, selected, '/mcp');
  assert.equal(oldRead.status, 200); assert.deepEqual(oldRead.body.result.tools.map(value => value.name).sort(), [...PLANNING_READONLY_TOOLS].sort());
  const oldImage = await listTools(t, expanded.oauth, image.token.access_token, selected);
  assert.equal(oldImage.status, 200); assert.deepEqual(oldImage.body.result.tools.map(value => value.name).sort(), [...IMAGE_CREATE_TOOLS].sort());
  const discovery = await (await expanded.request('/.well-known/oauth-protected-resource/mcp-image')).json();
  assert.ok(discovery.scopes_supported.includes(ASSETS)); assert.ok(discovery.scopes_supported.includes(CONTENT));
  const start = await expanded.begin(image.client, scopes); assert.ok(start.interaction, await start.response.text());
  const pending = expanded.oauth.pending()[0]; assert.equal(pending.scope, scopes + ' offline_access'); assert.equal(pending.resource, PARTNER);
  assert.equal(expanded.oauth.partnerApprovedCount(), 0, 'displaying a capability request cannot change the grant');
  const granted = await expanded.finish(image.client, start);
  assert.equal(expanded.oauth.partnerApprovedCount(), 1); assert.equal(expanded.oauth.approvedCount(), 2, 'same registered client can own two independent grants');
  const next = await listTools(t, expanded.oauth, granted.access_token, selected);
  assert.equal(next.status, 200); assert.deepEqual(next.body.result.tools.map(value => value.name).sort(), partnerToolNames(selected).sort());
  const unchanged = await listTools(t, expanded.oauth, image.token.access_token, selected);
  assert.deepEqual(unchanged.body.result.tools.map(value => value.name).sort(), [...IMAGE_CREATE_TOOLS].sort(), 'old token must not inherit the new grant');
  assert.equal(await expanded.oauth.authorizeBearer(granted.access_token, RESOURCE), null);
  await expanded.stop();
  const restored = await fixture(t, { persistence: saved, allowImageGeneration: true, toolCapabilities: selected });
  assert.equal(restored.oauth.partnerApprovedCount(), 1); assert.equal(await restored.oauth.validateBearer(read.token.access_token), true);
  const refresh = await restored.token({ grant_type: 'refresh_token', client_id: image.client.client_id, refresh_token: granted.refresh_token, resource: PARTNER });
  assert.equal(refresh.status, 200, JSON.stringify(refresh.body));
  assert.deepEqual((await restored.oauth.authorizeBearer(refresh.body.access_token, PARTNER)).capabilities, selected);
  const stillImage = await restored.token({ grant_type: 'refresh_token', client_id: image.client.client_id, refresh_token: image.token.refresh_token, resource: PARTNER });
  assert.equal(stillImage.status, 200, JSON.stringify(stillImage.body));
  assert.deepEqual((await restored.oauth.authorizeBearer(stillImage.body.access_token, PARTNER)).capabilities, ['image-create']);
  await restored.stop();
});

test('refresh cannot expand token scope, denials keep prior grant and disabled capabilities fail closed without deleting it', async t => {
  const saved = await persistence(t), first = await fixture(t, { persistence: saved, toolCapabilities: selected });
  const image = await first.issue(`${READ} ${IMAGE}`);
  const escalation = await first.token({ grant_type: 'refresh_token', client_id: image.client.client_id, refresh_token: image.token.refresh_token, scope: scopes, resource: PARTNER });
  assert.equal(escalation.status, 400); assert.equal(escalation.body.error, 'invalid_scope');
  const start = await first.begin(image.client, scopes); assert.ok(start.interaction);
  assert.equal((await first.finish(image.client, start, PARTNER, { approved: false })).denied, 'access_denied');
  assert.deepEqual((await first.oauth.authorizeBearer(image.token.access_token, PARTNER)).capabilities, ['image-create']);
  const full = await first.issue(scopes, PARTNER, image.client); await first.stop();
  const disabled = await fixture(t, { persistence: saved, toolCapabilities: ['image-create'] });
  assert.equal(disabled.oauth.approvedCount(), 1); assert.equal(await disabled.oauth.authorizeBearer(full.token.access_token, PARTNER), null);
  assert.deepEqual((await disabled.oauth.authorizeBearer(image.token.access_token, PARTNER)).capabilities, ['image-create']);
  await disabled.stop();
  const restored = await fixture(t, { persistence: saved, toolCapabilities: selected });
  assert.deepEqual((await restored.oauth.authorizeBearer(full.token.access_token, PARTNER)).capabilities, selected); await restored.stop();
});

test('asset-content grants do not implicitly grant search, generation or arbitrary resources', async t => {
  const f = await fixture(t, { toolCapabilities: selected }), content = await f.issue(`${READ} ${CONTENT}`);
  const viewed = await listTools(t, f.oauth, content.token.access_token, selected);
  assert.equal(viewed.status, 200); assert.deepEqual(viewed.body.result.tools.map(value => value.name).sort(), partnerToolNames(['assets-content']).sort());
  for (const [scope, target] of [[scopes + ' awiw:delete', PARTNER], [`${READ} ${ASSETS}`, RESOURCE], [scopes, 'https://other.example/mcp-image'], [CONTENT, PARTNER]]) {
    const start = await f.begin(content.client, scope, target); assert.equal(start.interaction, undefined); assert.ok(start.response.status >= 400 || start.location?.searchParams.has('error'));
  }
  assert.equal((await listTools(t, f.oauth, privateProbe, selected)).status, 401);
  assert.equal((await listTools(t, f.oauth, privateProbe, selected, '/mcp')).status, 200);
});

test('transport independently rejects stale, expanded or legacy image capabilities absent from owner choices', async t => {
  const fake = grant => ({ authorizeBearer: async () => grant });
  for (const grant of [{ profile: 'partner', resource: PARTNER, capabilities: ['assets-content', 'image-create'] }, { profile: 'image-create', resource: PARTNER }]) {
    const result = await listTools(t, {}, 'fixture-access', ['assets-read'], '/mcp-image', fake(grant)); assert.equal(result.status, 401);
  }
  const wrongAudience = await listTools(t, {}, 'fixture-access', selected, '/mcp-image', fake({ profile: 'partner', resource: RESOURCE, capabilities: ['assets-read'] }));
  assert.equal(wrongAudience.status, 401);
});

test('one stable Creative consent preserves all legacy grants, clients and refresh scopes without widening old tokens', async t => {
  const saved = await persistence(t, 'creative-mcp-permission-2026-10-19');
  const legacy = await fixture(t, { persistence: saved, allowImageGeneration: true });
  const read = await legacy.issue(READ, RESOURCE), image = await legacy.issue(`${READ} ${IMAGE}`); await legacy.stop();
  const priorPartner = await fixture(t, { persistence: saved, allowImageGeneration: true, toolCapabilities: [...LEGACY_MCP_CAPABILITY_IDS] });
  const oldScope = [READ, ...scopesForCapabilities([...LEGACY_MCP_CAPABILITY_IDS])].join(' ');
  const oldFull = await priorPartner.issue(oldScope); await priorPartner.stop();
  const creative = await fixture(t, { persistence: saved, allowImageGeneration: true, toolCapabilities: [CREATIVE_CAPABILITY] });
  assert.equal(creative.oauth.approvedCount(), 3); assert.equal(creative.oauth.partnerApprovedCount(), 0, 'old per-domain consent is not new broad consent');
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/openid-configuration', '/.well-known/oauth-protected-resource/mcp-image']) {
    const metadata = await (await creative.request(path)).json();
    assert.deepEqual(metadata.scopes_supported, [READ, CREATIVE_SCOPE, 'offline_access']);
  }
  const readTools = await listTools(t, creative.oauth, read.token.access_token, [CREATIVE_CAPABILITY], '/mcp');
  assert.deepEqual(readTools.body.result.tools.map(tool => tool.name).sort(), [...PLANNING_READONLY_TOOLS].sort());
  const imageTools = await listTools(t, creative.oauth, image.token.access_token, [CREATIVE_CAPABILITY]);
  assert.deepEqual(imageTools.body.result.tools.map(tool => tool.name).sort(), [...IMAGE_CREATE_TOOLS].sort());
  const oldTools = await listTools(t, creative.oauth, oldFull.token.access_token, [CREATIVE_CAPABILITY]);
  assert.deepEqual(oldTools.body.result.tools.map(tool => tool.name).sort(), partnerToolNames([...LEGACY_MCP_CAPABILITY_IDS]).sort());
  const refreshedOld = await creative.token({ grant_type: 'refresh_token', client_id: oldFull.client.client_id, refresh_token: oldFull.token.refresh_token, resource: PARTNER });
  assert.equal(refreshedOld.status, 200, JSON.stringify(refreshedOld.body));
  assert.equal(refreshedOld.body.scope, oldScope, 'provider retains internal legacy scopes without advertising or expanding them');
  assert.deepEqual((await creative.oauth.authorizeBearer(refreshedOld.body.access_token, PARTNER)).capabilities, [...LEGACY_MCP_CAPABILITY_IDS]);
  const escalation = await creative.token({ grant_type: 'refresh_token', client_id: oldFull.client.client_id, refresh_token: refreshedOld.body.refresh_token, resource: PARTNER, scope: `${READ} ${CREATIVE_SCOPE}` });
  assert.equal(escalation.status, 400); assert.equal(escalation.body.error, 'invalid_scope');
  const start = await creative.begin(oldFull.client, `${READ} ${CREATIVE_SCOPE}`); assert.ok(start.interaction, await start.response.text());
  const pending = creative.oauth.pending()[0]; assert.equal(pending.scope, `${READ} ${CREATIVE_SCOPE} offline_access`); assert.equal(creative.oauth.partnerApprovedCount(), 0);
  const granted = await creative.finish(oldFull.client, start);
  assert.equal(granted.scope, `${READ} ${CREATIVE_SCOPE}`); assert.equal(creative.oauth.partnerApprovedCount(), 1);
  assert.equal(creative.oauth.approvedCount(), 3, 'same client registration retains old grants and obtains one separate consent');
  const actual = await creative.oauth.authorizeBearer(granted.access_token, PARTNER);
  assert.deepEqual(actual.capabilities, [CREATIVE_CAPABILITY]); assert.equal(actual.scope, `${READ} ${CREATIVE_SCOPE}`);
  const newTools = await listTools(t, creative.oauth, granted.access_token, [CREATIVE_CAPABILITY]);
  assert.deepEqual(newTools.body.result.tools.map(tool => tool.name).sort(), partnerToolNames([CREATIVE_CAPABILITY]).sort());
  assert.deepEqual((await creative.oauth.authorizeBearer(refreshedOld.body.access_token, PARTNER)).capabilities, [...LEGACY_MCP_CAPABILITY_IDS]);
  await creative.stop();
  const restored = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  assert.equal(restored.oauth.approvedCount(), 3); assert.equal(restored.oauth.partnerApprovedCount(), 1);
  assert.equal(await restored.oauth.validateBearer(read.token.access_token), true);
  assert.deepEqual((await restored.oauth.authorizeBearer(image.token.access_token, PARTNER)).capabilities, ['image-create']);
  const refreshedCreative = await restored.token({ grant_type: 'refresh_token', client_id: oldFull.client.client_id, refresh_token: granted.refresh_token, resource: PARTNER });
  assert.equal(refreshedCreative.status, 200); assert.equal(refreshedCreative.body.scope, `${READ} ${CREATIVE_SCOPE}`);
  assert.deepEqual((await restored.oauth.authorizeBearer(refreshedCreative.body.access_token, PARTNER)).capabilities, [CREATIVE_CAPABILITY]);
  await restored.stop();
  const disabled = await fixture(t, { persistence: saved, toolCapabilities: [] });
  assert.equal(disabled.oauth.approvedCount(), 3); assert.equal(await disabled.oauth.authorizeBearer(refreshedCreative.body.access_token, PARTNER), null);
  assert.equal(await disabled.oauth.authorizeBearer(refreshedOld.body.access_token, PARTNER), null); assert.equal(await disabled.oauth.validateBearer(read.token.access_token), true);
  await disabled.stop();
  const again = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  assert.deepEqual((await again.oauth.authorizeBearer(refreshedCreative.body.access_token, PARTNER)).capabilities, [CREATIVE_CAPABILITY]); await again.stop();
});

test('Creative discovery accepts one new consent scope and rejects legacy/mixed/admin scope requests without deleting prior access', async t => {
  const f = await fixture(t, { toolCapabilities: [CREATIVE_CAPABILITY] }), client = await f.register(`${READ} ${CREATIVE_SCOPE}`);
  const staleRegistration = await f.request('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: 'Old scoped new client',
    redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: `${READ} ${IMAGE} offline_access` }) });
  assert.equal(staleRegistration.status, 400, 'new DCR cannot bypass the new advertised policy by requesting a historic scope');
  for (const scope of [READ, `${READ} ${IMAGE}`, `${READ} ${ASSETS}`, `${READ} ${CREATIVE_SCOPE} ${ASSETS}`, `${READ} ${CREATIVE_SCOPE} awiw:admin`, `${READ} ${CREATIVE_SCOPE} awiw:delete`, `${READ} ${CREATIVE_SCOPE} awiw:install`, `${READ} ${CREATIVE_SCOPE} awiw:publish`]) {
    const start = await f.begin(client, scope); assert.equal(start.interaction, undefined, scope); assert.ok(start.response.status >= 400 || start.location?.searchParams.has('error'), scope);
  }
  const wrongAudience = await f.begin(client, `${READ} ${CREATIVE_SCOPE}`, RESOURCE); assert.equal(wrongAudience.interaction, undefined);
  assert.equal(f.oauth.pending().length, 0); assert.equal(f.oauth.approvedCount(), 0);
  const issued = await f.issue(`${READ} ${CREATIVE_SCOPE}`, PARTNER, client);
  const denied = await f.begin(client, `${READ} ${CREATIVE_SCOPE}`); assert.equal((await f.finish(client, denied, PARTNER, { approved: false })).denied, 'access_denied');
  assert.deepEqual((await f.oauth.authorizeBearer(issued.token.access_token, PARTNER)).capabilities, [CREATIVE_CAPABILITY]);
});

test('transport admits legacy token subsets under Creative owner but never broad Creative tokens under legacy-only ownership', async t => {
  const fake = grant => ({ authorizeBearer: async () => grant });
  const creativeGrant = { profile: 'partner', resource: PARTNER, capabilities: [CREATIVE_CAPABILITY] };
  assert.equal((await listTools(t, {}, 'fixture-access', [...LEGACY_MCP_CAPABILITY_IDS], '/mcp-image', fake(creativeGrant))).status, 401);
  assert.equal((await listTools(t, {}, 'fixture-access', [], '/mcp-image', fake(creativeGrant))).status, 401);
  const allowed = await listTools(t, {}, 'fixture-access', [CREATIVE_CAPABILITY], '/mcp-image', fake(creativeGrant));
  assert.equal(allowed.status, 200); assert.deepEqual(allowed.body.result.tools.map(tool => tool.name).sort(), partnerToolNames([CREATIVE_CAPABILITY]).sort());
  for (const capabilities of [['assets-content'], ['image-create'], [...LEGACY_MCP_CAPABILITY_IDS]]) {
    const legacy = await listTools(t, {}, 'fixture-access', [CREATIVE_CAPABILITY], '/mcp-image', fake({ profile: 'partner', resource: PARTNER, capabilities }));
    assert.equal(legacy.status, 200); assert.deepEqual(legacy.body.result.tools.map(tool => tool.name).sort(), partnerToolNames(capabilities).sort());
  }
  assert.equal((await listTools(t, {}, 'fixture-access', [CREATIVE_CAPABILITY], '/mcp-image', fake({ profile: 'image-create', resource: PARTNER }))).status, 200);
});

test('a future creative operation is discoverable and callable through the real SDK with the same OAuth bearer and grant, without a new approval', { timeout: 30000 }, async t => {
  const task = 'creative-mcp-permission-2026-10-19', saved = await persistence(t, task);
  const legacyScope = [READ, ...scopesForCapabilities([...LEGACY_MCP_CAPABILITY_IDS])].join(' ');
  const old = await fixture(t, { persistence: saved, toolCapabilities: [...LEGACY_MCP_CAPABILITY_IDS] });
  const legacy = await old.issue(legacyScope); await old.stop();
  const current = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  const creative = await current.issue(`${READ} ${CREATIVE_SCOPE}`);
  const initialTools = await listTools(t, current.oauth, creative.token.access_token, [CREATIVE_CAPABILITY]);
  assert.equal(initialTools.status, 200); assert.equal(initialTools.body.result.tools.length, 31);
  assert.ok(!initialTools.body.result.tools.some(value => value.name === 'awiw_image_variation_generate'));
  assert.equal(current.oauth.approvedCount(), 2); assert.equal(current.oauth.partnerApprovedCount(), 1);
  await current.stop();

  // Inspect only this test's synthetic, task-owned encrypted store. Assertions
  // compare the actual grant IDs and token scopes; no tokens/keys are written
  // into the verification report or read from operating application storage.
  const storeFile = join(saved.directory, 'remote-oauth.dpapi.json');
  async function authorizations() {
    const bytes = await readFile(storeFile), envelope = JSON.parse(bytes);
    const key = Buffer.from(await saved.unprotect(envelope.wrappedKey), 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
    decipher.setAAD(Buffer.from('AWIW.RemoteOAuth.v1:' + envelope.issuerHash));
    decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(envelope.ciphertext, 'base64')), decipher.final()]);
    try {
      return { hash: createHash('sha256').update(bytes).digest('hex'), records: JSON.parse(plaintext).records
        .filter(item => ['Grant', 'AccessToken', 'RefreshToken'].includes(item.model)) };
    } finally { plaintext.fill(0); key.fill(0); }
  }
  const before = await authorizations();
  const grantIds = before.records.filter(value => value.model === 'Grant').map(value => value.id).sort();
  assert.equal(grantIds.length, 2);
  const sourceFiles = ['mcp/capabilities.mjs', 'mcp/tools.mjs', 'mcp/server.mjs', 'mcp/remote-http.mjs'];
  const sourceHashes = await Promise.all(sourceFiles.map(async file => createHash('sha256').update(await readFile(file)).digest('hex')));
  const result = await new Promise((done, reject) => {
    const child = spawn(process.execPath, ['tests/helpers/creative-upgrade-fixture.mjs'], {
      cwd: process.cwd(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, AWIW_DATA_DIR: saved.directory },
    });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('Isolated creative upgrade fixture timed out.')); }, 20000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', code => {
      clearTimeout(timer);
      if (code !== 0) return reject(new Error('Creative upgrade fixture failed: ' + stderr));
      try { done(JSON.parse(stdout)); } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify({ directory: saved.directory, issuer: ISSUER, privateProbe,
      creativeBearer: creative.token.access_token, creativeScope: creative.token.scope,
      legacyBearer: legacy.token.access_token, legacyScope: legacy.token.scope }));
  });
  const after = await authorizations();
  assert.deepEqual(after.records, before.records, 'actual grant IDs, scopes and access/refresh token records must be byte-for-byte unchanged');
  assert.equal(after.hash, before.hash, 'the simulated release never rewrites the protected approval store');
  assert.deepEqual(await Promise.all(sourceFiles.map(async file => createHash('sha256').update(await readFile(file)).digest('hex'))), sourceHashes,
    'fixture registry and tool implementation must exist only in the child module loader, never production files');
  assert.equal(result.newApprovals, 0); assert.equal(result.pendingApprovals, 0);
  assert.equal(result.approvedBefore, 2); assert.equal(result.approvedAfter, 2);
  assert.equal(result.creativeApprovedBefore, 1); assert.equal(result.creativeApprovedAfter, 1);
  assert.deepEqual(result.results.map(value => [value.era, value.kind, value.toolCount, value.exposed, value.called]), [
    ['legacy', 'creative', 32, true, true], ['legacy', 'legacy', 31, false, false],
    ['modern', 'creative', 32, true, true], ['modern', 'legacy', 31, false, false],
  ]);
  assert.equal(result.unexpectedFetches, 0);
  const directory = await ensureDevelopmentDirectory(process.cwd(), task);
  await writeFile(join(directory, 'oauth-future-tool-verification.json'), JSON.stringify({
    ...result, sameBearer: true, sameGrantIds: true, sameTokenScopes: true, protectedStoreUnchanged: true,
    productionSourceUnchanged: true, productionToolsAdded: 0, actualMediaGenerated: 0,
    evidence: 'Real DCR/PKCE issued tokens, persisted OAuth restore, production transport/server, SDK initialize/tools/list/tools/call; fixture-only future declaration.',
  }, null, 2) + '\n');
});

test('Claude reconnect diagnostics distinguish restored client metadata from stale DCR and stale authorization scope requests', async t => {
  const task = 'creative-mcp-permission-2026-10-19', saved = await persistence(t, task);
  const oldScope = [READ, ...scopesForCapabilities([...LEGACY_MCP_CAPABILITY_IDS])].join(' ');
  const old = await fixture(t, { persistence: saved, toolCapabilities: [...LEGACY_MCP_CAPABILITY_IDS] });
  const prior = await old.issue(oldScope); await old.stop();
  const f = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  const observations = [], currentScope = `${READ} ${CREATIVE_SCOPE}`;
  const responseBody = async response => { const text = await response.text(); try { return JSON.parse(text); } catch { return { error: text }; } };
  assert.equal(f.oauth.approvedCount(), 1); assert.equal(f.oauth.partnerApprovedCount(), 0);
  assert.deepEqual((await f.oauth.authorizeBearer(prior.token.access_token, PARTNER)).capabilities, [...LEGACY_MCP_CAPABILITY_IDS]);

  // Restore adds requestable scopes in memory only. A valid Creative-only
  // request with this exact legacy client_id must reach separate consent.
  const restored = await f.begin(prior.client, currentScope);
  assert.ok(restored.interaction, await restored.response.text());
  assert.equal(f.oauth.pending().length, 1);
  observations.push({ stage: 'authorize-existing-client', requestedScope: currentScope,
    status: restored.response.status, consentReached: true, pending: 1 });
  assert.equal((await f.finish(prior.client, restored, PARTNER, { approved: false })).denied, 'access_denied');
  assert.equal(f.oauth.partnerApprovedCount(), 0, 'requestable client metadata is never an approval');

  const registration = { client_name: 'Claude synthetic reconnect', redirect_uris: [REDIRECT],
    token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
  for (const [label, scope, accepted] of [
    ['cached-old-domain-scopes', oldScope + ' offline_access', false],
    ['cached-old-plus-new-scope', oldScope + ' ' + CREATIVE_SCOPE + ' offline_access', false],
    ['current-discovery-scopes', currentScope + ' offline_access', true],
    ['scope-not-specified', undefined, true],
  ]) {
    const response = await f.request('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ...registration, ...(scope === undefined ? {} : { scope }) }) });
    const body = await responseBody(response);
    assert.equal(response.status, accepted ? 201 : 400, label);
    assert.equal(f.oauth.pending().length, 0);
    observations.push({ stage: 'dynamic-registration', input: label, status: response.status, contentType: response.headers.get('content-type'),
      ...(body.error ? { error: body.error, description: body.error_description } : {}), pending: 0 });
    if (accepted) {
      // Even a default read-only registration can later REQUEST Creative
      // permission explicitly, through the normal separate consent screen.
      const start = await f.begin(body, currentScope); assert.ok(start.interaction, label);
      assert.equal((await f.finish(body, start, PARTNER, { approved: false })).denied, 'access_denied');
    }
  }
  for (const [label, scope] of [['cached-old-domain-scopes', oldScope], ['mixed-old-plus-new-scope', oldScope + ' ' + CREATIVE_SCOPE]]) {
    const start = await f.begin(prior.client, scope);
    assert.equal(start.interaction, undefined); assert.equal(start.response.status, 400);
    const body = await responseBody(start.response);
    assert.equal(f.oauth.pending().length, 0);
    observations.push({ stage: 'authorize-existing-client', input: label, status: start.response.status,
      error: body.error, description: body.error_description, pending: 0 });
  }
  const verifier = randomBytes(32).toString('base64url');
  const query = new URLSearchParams({ client_id: prior.client.client_id, redirect_uri: REDIRECT, response_type: 'code',
    scope: currentScope + ' offline_access', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256' });
  const missingResource = await f.request('/oauth/authorize?' + query);
  assert.equal(missingResource.status, 400); assert.equal(f.oauth.pending().length, 0);
  observations.push({ stage: 'authorize-existing-client', input: 'current-scope-with-resource-omitted',
    status: 400, error: (await responseBody(missingResource)).error, pending: 0 });
  assert.equal(f.oauth.approvedCount(), 1); assert.equal(f.oauth.partnerApprovedCount(), 0);
  assert.deepEqual((await f.oauth.authorizeBearer(prior.token.access_token, PARTNER)).capabilities, [...LEGACY_MCP_CAPABILITY_IDS]);
  const directory = await ensureDevelopmentDirectory(process.cwd(), task);
  await writeFile(join(directory, 'claude-reconnect-scope-diagnostic.json'), JSON.stringify({
    testOnly: true, observations, originalApprovalPreserved: true, newCreativeApprovals: 0,
    conclusion: 'Restored client metadata scope union is accepted. Stale DCR or authorization scope inputs, and an omitted resource, fail before local consent. This does not identify which input Claude actually sent.',
    operatingKeysOrTokensRead: false, operatingConnectionsChanged: false,
  }, null, 2) + '\n');
});

test('owner-only OAuth diagnostic retains one bounded failure and distinguishes DCR, policy, authorization and token stages', async t => {
  const f = await fixture(t, { toolCapabilities: [CREATIVE_CAPABILITY] });
  assert.equal(f.oauth.diagnostic(), null);
  const scope = `${READ} ${CREATIVE_SCOPE}`, client = await f.register(scope);
  const canary = 'synthetic-secret-canary-never-retain';
  const assertSafe = (stage, code, resourcePath) => {
    const value = f.oauth.diagnostic();
    assert.deepEqual(Object.keys(value).sort(), ['stage', 'errorCode', 'scopes', 'resourcePath', 'at',
      ...(stage === 'registration_create.error' ? ['registration'] : [])].sort());
    assert.equal(value.stage, stage); assert.equal(value.errorCode, code); assert.equal(value.resourcePath, resourcePath);
    assert.ok(value.scopes.every(scope => [READ, IMAGE, CREATIVE_SCOPE, 'offline_access'].includes(scope)));
    assert.ok(Number.isFinite(Date.parse(value.at)));
    const text = JSON.stringify(value);
    for (const secret of [canary, client.client_id, REDIRECT, ISSUER]) assert.ok(!text.includes(secret));
    value.scopes.push('caller-mutated'); assert.ok(!f.oauth.diagnostic().scopes.includes('caller-mutated'));
    return value;
  };
  const registration = await f.request('/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ client_name: canary, redirect_uris: [REDIRECT], token_endpoint_auth_method: 'none',
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'], scope: `${scope} ${canary}`,
      client_id: canary, client_secret: canary }) });
  assert.equal(registration.status, 400);
  assertSafe('registration_create.error', 'invalid_scope', null);
  const policy = await f.begin(client, scope + ' ' + canary);
  assert.equal(policy.response.status, 400); assert.equal(f.oauth.pending().length, 0);
  assertSafe('authorization-policy', 'invalid_scope', '/mcp-image');

  const query = new URLSearchParams({ client_id: client.client_id, redirect_uri: REDIRECT, response_type: 'code',
    scope, state: canary, resource: PARTNER });
  await f.request('/oauth/authorize?' + query);
  assertSafe('authorization.error', 'invalid_request', '/mcp-image');
  assert.equal(f.oauth.pending().length, 0, 'missing PKCE must fail before owner consent');

  const invalidToken = await f.token({ grant_type: 'refresh_token', client_id: client.client_id,
    refresh_token: canary, resource: PARTNER, scope });
  assert.equal(invalidToken.status, 400);
  const last = assertSafe('grant.error', 'invalid_grant', '/mcp-image');
  const publicMetadata = await (await f.request('/.well-known/oauth-authorization-server')).json();
  assert.ok(!Object.hasOwn(publicMetadata, 'diagnostic'));
  assert.deepEqual(f.oauth.diagnostic().scopes, last.scopes.filter(scope => scope !== 'caller-mutated'));
  assert.equal(f.oauth.diagnostic().stage, 'grant.error', 'later metadata reads retain the last failure for owner inspection');
  assert.equal(f.oauth.approvedCount(), 0); assert.equal(f.oauth.partnerApprovedCount(), 0);
  await f.stop(); assert.equal(f.oauth.diagnostic(), null);
});

test('full app permission requires a separate consent and preserves Creative scopes, refresh, owner settings and legacy discovery', async t => {
  const saved = await persistence(t, 'app-wide-mcp-2026-10-19');
  const old = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  const creative = await old.issue(`${READ} ${CREATIVE_SCOPE}`); await old.stop();
  const full = await fixture(t, { persistence: saved, toolCapabilities: [APP_CAPABILITY] });
  for (const path of ['/.well-known/oauth-authorization-server', '/.well-known/oauth-protected-resource/mcp-image']) {
    assert.deepEqual((await (await full.request(path)).json()).scopes_supported, [READ, APP_SCOPE, 'offline_access']);
  }
  assert.equal(full.oauth.approvedCount(), 1); assert.equal(full.oauth.partnerApprovedCount(), 0);
  assert.deepEqual((await full.oauth.authorizeBearer(creative.token.access_token, PARTNER)).capabilities, [CREATIVE_CAPABILITY]);
  const unchanged = await listTools(t, full.oauth, creative.token.access_token, [APP_CAPABILITY]);
  assert.equal(unchanged.status, 200); assert.equal(unchanged.body.result.tools.length, partnerToolNames([CREATIVE_CAPABILITY]).length);
  const illegalRefresh = await full.token({ grant_type: 'refresh_token', client_id: creative.client.client_id,
    refresh_token: creative.token.refresh_token, resource: PARTNER, scope: `${READ} ${APP_SCOPE}` });
  assert.equal(illegalRefresh.status, 400); assert.equal(illegalRefresh.body.error, 'invalid_scope');
  for (const scope of [`${READ} ${CREATIVE_SCOPE}`, `${READ} ${APP_SCOPE} ${CREATIVE_SCOPE}`, `${READ} ${APP_SCOPE} ${IMAGE}`]) {
    const rejected = await full.begin(creative.client, scope); assert.equal(rejected.interaction, undefined); assert.equal(rejected.response.status, 400);
  }
  const start = await full.begin(creative.client, `${READ} ${APP_SCOPE}`); assert.ok(start.interaction);
  assert.match(await start.response.text(), /All implemented AWIW features.*separate approval for the exact operation/);
  assert.equal(full.oauth.partnerApprovedCount(), 0);
  const granted = await full.finish(creative.client, start);
  assert.equal(granted.scope, `${READ} ${APP_SCOPE}`); assert.equal(full.oauth.partnerApprovedCount(), 1);
  assert.deepEqual((await full.oauth.authorizeBearer(granted.access_token, PARTNER)).capabilities, [APP_CAPABILITY]);
  const tools = await listTools(t, full.oauth, granted.access_token, [APP_CAPABILITY]);
  assert.equal(tools.status, 200);
  const factoryNames = createAwiwTools({}, { profile: 'partner', capabilities: [APP_CAPABILITY] }).map(value => value.name);
  assert.deepEqual(tools.body.result.tools.map(value => value.name).sort(), [...Object.values(APP_GATEWAY_NAMES), 'awiw_show_media', 'awiw_media_chunk'].sort());
  const discovered=[];let cursor;
  do{
    const page=await tools.callTool(APP_GATEWAY_NAMES.list,{includeDetails:false,limit:50,...(cursor?{cursor}:{})});
    assert.notEqual(page.isError,true);assert.equal(page.structuredContent.data.authorizedToolCount,factoryNames.length);
    discovered.push(...page.structuredContent.data.items.map(item=>item.name));cursor=page.structuredContent.data.nextCursor;
  }while(cursor);
  assert.deepEqual(discovered.sort(),factoryNames.sort(),'The stable entry catalog exposes every authorized native function through discovery');
  assert.ok(factoryNames.includes('awiw_civitai_studio_draft_submit')); assert.ok(factoryNames.includes('awiw_settings_civitai_update'));
  const preserved = await full.token({ grant_type: 'refresh_token', client_id: creative.client.client_id,
    refresh_token: creative.token.refresh_token, resource: PARTNER });
  assert.equal(preserved.status, 200); assert.equal(preserved.body.scope, `${READ} ${CREATIVE_SCOPE}`);
  await full.stop();
  const restored = await fixture(t, { persistence: saved, toolCapabilities: [APP_CAPABILITY] });
  assert.equal(restored.oauth.partnerApprovedCount(), 1);
  const refresh = await restored.token({ grant_type: 'refresh_token', client_id: creative.client.client_id,
    refresh_token: granted.refresh_token, resource: PARTNER });
  assert.equal(refresh.status, 200); assert.equal(refresh.body.scope, `${READ} ${APP_SCOPE}`);
  assert.deepEqual((await restored.oauth.authorizeBearer(refresh.body.access_token, PARTNER)).capabilities, [APP_CAPABILITY]);
  assert.equal((await listTools(t, restored.oauth, refresh.body.access_token, [CREATIVE_CAPABILITY])).status, 401);
  await restored.stop();
  const narrowed = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  assert.equal(await narrowed.oauth.authorizeBearer(refresh.body.access_token, PARTNER), null);
  assert.deepEqual((await narrowed.oauth.authorizeBearer(preserved.body.access_token, PARTNER)).capabilities, [CREATIVE_CAPABILITY]);
});

test('future implemented factory tools use the same app bearer and grant through both SDK eras without widening prior Creative tokens', { timeout: 30000 }, async t => {
  const saved = await persistence(t, 'app-wide-mcp-2026-10-19');
  const prior = await fixture(t, { persistence: saved, toolCapabilities: [CREATIVE_CAPABILITY] });
  const creative = await prior.issue(`${READ} ${CREATIVE_SCOPE}`); await prior.stop();
  const app = await fixture(t, { persistence: saved, toolCapabilities: [APP_CAPABILITY] });
  const full = await app.issue(`${READ} ${APP_SCOPE}`, PARTNER, creative.client);
  const baseline = await listTools(t, app.oauth, full.token.access_token, [APP_CAPABILITY]);
  assert.equal(baseline.status, 200); assert.ok(!baseline.body.result.tools.some(value => value.name === 'awiw_future_app_status'));
  await app.stop();
  const storeFile = join(saved.directory, 'remote-oauth.dpapi.json');
  const before = createHash('sha256').update(await readFile(storeFile)).digest('hex');
  const sourceHash = createHash('sha256').update(await readFile('mcp/tools.mjs')).digest('hex');
  const result = await new Promise((done, reject) => {
    const child = spawn(process.execPath, ['tests/helpers/creative-upgrade-fixture.mjs'], { cwd: process.cwd(), windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, AWIW_DATA_DIR: saved.directory } });
    let stdout = '', stderr = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error('App future fixture timed out.')); }, 20000);
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.stdout.on('data', chunk => { stdout += chunk; }); child.stderr.on('data', chunk => { stderr += chunk; });
    child.on('close', code => { clearTimeout(timer); if (code !== 0) return reject(new Error(stderr));
      try { done(JSON.parse(stdout)); } catch (error) { reject(error); } });
    child.stdin.end(JSON.stringify({ capability: APP_CAPABILITY, directory: saved.directory, issuer: ISSUER, privateProbe,
      creativeBearer: full.token.access_token, creativeScope: full.token.scope,
      legacyBearer: creative.token.access_token, legacyScope: creative.token.scope }));
  });
  assert.equal(createHash('sha256').update(await readFile(storeFile)).digest('hex'), before,
    'same protected approval bytes prove grant IDs and access/refresh scope records are unchanged');
  assert.equal(createHash('sha256').update(await readFile('mcp/tools.mjs')).digest('hex'), sourceHash);
  assert.equal(result.newApprovals, 0); assert.equal(result.unexpectedFetches, 0);
  for (const value of result.results) {
    assert.equal(value.exposed, value.kind === 'creative'); assert.equal(value.called, value.kind === 'creative');
    if (value.kind === 'creative') {
      assert.equal(value.toolCount,baseline.body.result.tools.length,'A future function must not change the imported gateway catalog');
      assert.equal(value.authorizedToolCount,createAwiwTools({}, {profile:'partner',capabilities:[APP_CAPABILITY]}).length+1);
    }
    else assert.equal(value.toolCount, partnerToolNames([CREATIVE_CAPABILITY]).length);
  }
  const directory = await ensureDevelopmentDirectory(process.cwd(), 'app-wide-mcp-2026-10-19');
  await writeFile(join(directory, 'app-future-tool-verification.json'), JSON.stringify({ testOnly: true,
    sameBearer: true, sameGrantIdsAndScopes: true, protectedStoreUnchanged: true, newApprovals: result.newApprovals,
    operatingHttpCalls: result.unexpectedFetches, productionToolsAdded: 0, generatedMedia: 0,
    results: result.results.map(value => ({ ...value, kind: value.kind === 'creative' ? 'app' : 'prior-creative' })) }, null, 2) + '\n');
});
