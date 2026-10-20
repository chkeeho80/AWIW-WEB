import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { createRemotePlanningMcp } from '../mcp/remote-http.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { APP_GATEWAY_NAMES } from '../mcp/app-tool-gateway.mjs';
import { PLANNING_READONLY_TOOLS as names, PLANNING_READONLY_PROFILE,
  IMAGE_CREATE_PROFILE, IMAGE_CREATE_TOOLS } from '../mcp/profiles.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { sanitizeMcpActor } from '../mcp/actor.mjs';

const token = 'fixture-only-remote-planning-token-0123456789';
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };
const message = (method, params = {}, id = 1) => ({ jsonrpc: '2.0', method, params, id });
const request = (body = message('tools/list'), { path = '/mcp', method = 'POST', headers = {}, signal } = {}) =>
  new Request(`http://localhost:54321${path}`, { method, headers: { host: 'localhost:54321',
    authorization: `Bearer ${token}`, accept: 'application/json, text/event-stream', 'content-type': 'application/json', ...headers },
    ...(method === 'POST' ? { body: typeof body === 'string' ? body : JSON.stringify(body) } : {}), signal });

async function fixture(t, { respond, auth = {} } = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push({ method: req.method, path });
    const json = data => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (respond && await respond({ req, res, path, json })) return;
    if (path === '/api/comfy/environments') return json({ items: [{ id: 'env', name: 'Fixture', connection: 'ready' }] });
    if (path.endsWith('/runtime')) return json({ runtime: { environmentId: 'env', state: 'ready', owned: true } });
    if (path === '/api/comfy/model-hub/catalog') return json({ items: [{ id: 'fixture', name: 'Fixture model', purposes: ['image'], availabilityStatus: 'ready' }] });
    if (path === '/api/comfy/model-hub/bundles/fixture') return json({ id: 'fixture', name: 'Fixture model', purposes: ['image'], components: [] });
    if (path.endsWith('/nodes')) return json({ items: [{ classType: 'FixtureNode', name: 'Fixture' }], total: 1 });
    if (path.endsWith('/nodes/FixtureNode')) return json({ classType: 'FixtureNode', input: { required: { text: ['STRING', { default: '' }] } }, output: ['IMAGE'] });
    if (path.endsWith('/validate-workflow')) return json({ valid: true, nativeValidation: 'not-run', queued: false });
    res.writeHead(404); res.end();
  });
  await listenForFetch(server);
  const endpoint = createRemotePlanningMcp({ baseUrl: `http://127.0.0.1:${server.address().port}`, token, ...auth });
  t.after(async () => { await endpoint.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { ...endpoint, requests };
}

function sdkClient(t, endpoint, mode, { path = '/mcp', bearer = token } = {}) {
  const responses = [];
  const transport = new StreamableHTTPClientTransport(new URL(`http://localhost:54321${path}`), {
    requestInit: { headers: { authorization: `Bearer ${bearer}` } },
    fetch: async (input, init) => {
      const wire = new Request(input, init);
      wire.headers.set('host', new URL(wire.url).host);
      const response = await endpoint.handler(wire);
      responses.push({ status: response.status, type: response.headers.get('content-type'), session: response.headers.get('mcp-session-id') });
      return response;
    },
  });
  const client = new Client({ name: 'remote-fixture', version: '1' }, { versionNegotiation: { mode } });
  t.after(() => client.close());
  return { client, transport, responses };
}

test('remote dispatch forwards authenticated actor to the audit observer and preserves results after observer failure', async t => {
  const bearer = 'fixture-actor-access-token', events = [];
  const actor = sanitizeMcpActor({ version: 1, kind: 'oauth', provider: 'grok', clientId: 'client-fixture', grantId: 'grant-fixture',
    grantIssuedAt: '2026-10-20T00:00:00Z', approvalMetadata: 'legacy', registeredRedirectOrigins: ['https://grok.com'],
    clientNameSelfReported: 'Claude web' });
  const endpoint = await fixture(t, { auth: { toolCapabilities: ['app-use'], getResource: path => 'https://fixture.example' + path,
    authorizeBearer: (value, resource) => value === bearer ? { profile: 'partner', resource, capabilities: ['app-use'], clientProvider: 'grok', actor } : null,
    onToolCall: event => { events.push(event); throw new Error('private-observer-output'); } } });
  const { client, transport } = sdkClient(t, endpoint, 'legacy', { path: '/mcp-image', bearer });
  await client.connect(transport);
  const result = await client.callTool({ name: 'awiw_app_read', arguments: { toolName: 'awiw_environments_list', argumentsJson: '{}' } });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  assert.deepEqual(events.map(event => [event.toolName, event.phase]), [
    ['awiw_environments_list', 'started'], ['awiw_environments_list', 'completed'],
  ]);
  assert.deepEqual(events[0].actor, actor); assert.equal(endpoint.diagnostic().auditObserverFailures, 2);
  assert.ok(endpoint.diagnostic().recent.every(entry => entry.provider === 'grok'));
  assert.doesNotMatch(JSON.stringify(events), /fixture-actor-access-token|argumentsJson|private-observer-output/);
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`remote ${era} SDK serves exactly seven tools as stateless JSON`, { timeout: 15000 }, async t => {
    const endpoint = await fixture(t), { client, transport, responses } = sdkClient(t, endpoint, mode);
    await client.connect(transport);
    assert.equal(client.getProtocolEra(), era);
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), [...names].sort());
    assert.equal(endpoint.requests.length, 0, 'discovery never calls AWIW');
    for (const [name, args] of [
      ['awiw_environments_list', {}], ['awiw_runtime_read', { environmentId: 'env' }],
      ['awiw_model_hub_list', { environmentId: 'env' }],
      ['awiw_model_hub_bundle_get', { environmentId: 'env', bundleId: 'fixture' }],
      ['awiw_nodes_search', { environmentId: 'env', query: 'Fixture' }],
      ['awiw_node_describe', { environmentId: 'env', classType: 'FixtureNode' }],
      ['awiw_workflow_validate', { environmentId: 'env', workflow: { '1': { class_type: 'FixtureNode', inputs: { text: 'Hello' } } } }],
    ]) {
      const result = await client.callTool({ name, arguments: args });
      assert.notEqual(result.isError, true, `${name}: ${JSON.stringify(result)}; requests=${JSON.stringify(endpoint.requests)}`);
    }
    const before = endpoint.requests.length;
    for (const name of ['awiw_settings_read', 'awiw_activity_log_read', 'awiw_workflow_submit', 'awiw_model_hub_download_start']) {
      const result = await client.callTool({ name, arguments: {} }).catch(() => ({ isError: true }));
      assert.equal(result.isError, true);
    }
    assert.equal(endpoint.requests.length, before, 'excluded tools never reach AWIW');
    assert.ok(endpoint.requests.filter(value => value.method !== 'GET').every(value => value.path.endsWith('/validate-workflow')));
    assert.ok(responses.every(value => value.type === null || value.type.startsWith('application/json')), JSON.stringify(responses));
    assert.ok(responses.every(value => value.session === null));
    assert.equal(createAwiwTools({}).length, 81, 'normal MCP catalog remains unchanged');
    await client.close();
  });
}

test('route, bearer, Host and Origin gates fail before AWIW and never trust proxy headers', async t => {
  const endpoint = await fixture(t);
  for (const options of [
    { path: '/' }, { path: '/api/settings' }, { path: '/mcp/' }, { path: `/mcp?token=${token}` },
    { method: 'GET' }, { method: 'DELETE' }, { method: 'OPTIONS' },
    { headers: { host: 'evil.invalid', 'x-forwarded-host': 'localhost', forwarded: 'host=localhost' } },
    { headers: { host: '' } }, { headers: { origin: 'https://evil.invalid' } }, { headers: { origin: 'null' } },
    { headers: { authorization: '' } }, { headers: { authorization: 'Bearer wrong' } },
    { headers: { authorization: `Bearer ${token}, Bearer ${token}` } },
    { headers: { 'content-type': 'text/plain' } },
  ]) {
    const response = await endpoint.handler(request(undefined, options));
    assert.ok([401, 403, 404, 405, 415].includes(response.status));
    if (response.status === 401) assert.match(response.headers.get('www-authenticate'), /^Bearer /);
    assert.ok(!(await response.text()).includes(token));
  }
  assert.equal(endpoint.requests.length, 0);
  const response = await endpoint.handler(request());
  assert.equal(response.status, 200);
});

test('OAuth validation uses the exact read-only server and advertises discovery without exposing the private probe token', async t => {
  const validated = [], endpoint = await fixture(t, { auth: {
    authorizeBearer: async value => { validated.push(value); return value === 'oauth-synthetic-access-token'; },
    authenticationChallenge: () => 'Bearer resource_metadata="https://fixture.example/.well-known/oauth-protected-resource/mcp", scope="awiw:planning:read"',
  } });
  const denied = await endpoint.handler(request(undefined, { headers: { authorization: 'Bearer invalid-token' } }));
  assert.equal(denied.status, 401); assert.match(denied.headers.get('www-authenticate'), /resource_metadata=/);
  assert.equal(endpoint.requests.length, 0);
  const granted = await endpoint.handler(request(undefined, { headers: { authorization: 'Bearer oauth-synthetic-access-token', 'MCP-Protocol-Version': '2025-11-25' } }));
  assert.equal(granted.status, 200);
  assert.deepEqual((await granted.json()).result.tools.map(tool => tool.name).sort(), [...names].sort());
  assert.deepEqual(validated, ['invalid-token', 'oauth-synthetic-access-token']);
  assert.equal(endpoint.requests.length, 0);
});

for (const provider of ['claude', 'gemini', 'grok']) for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`${provider} ${era} full App returns the complete compact gateway on the first page and dispatches original reads`, { timeout: 20000 }, async t => {
    const bearer = `fixture-${provider}-full-app-token`;
    const endpoint = await fixture(t, { auth: { toolCapabilities: ['app-use'],
      getResource: pathname => 'https://fixture.example' + pathname,
      authorizeBearer: (value, resource) => value === bearer && resource === 'https://fixture.example/mcp-image'
        ? { profile: 'partner', resource, capabilities: ['app-use'], clientProvider: provider } : null } });
    const { client, transport } = sdkClient(t, endpoint, mode, { path: '/mcp-image', bearer });
    await client.connect(transport);
    const catalog = await client.listTools();
    assert.deepEqual(new Set(catalog.tools.map(tool => tool.name)),
      new Set([...Object.values(APP_GATEWAY_NAMES), 'awiw_show_media', 'awiw_media_chunk']));
    assert.equal(catalog.nextCursor, undefined);
    assert.match(client.getInstructions(), /five stable entry tools/);
    const discovered = [], expected = createAwiwTools({}, { profile: 'partner', capabilities: ['app-use'] }).map(tool => tool.name);
    let cursor;
    do {
      const result = await client.callTool({ name: APP_GATEWAY_NAMES.list, arguments: { limit: 50, ...(cursor ? { cursor } : {}) } });
      assert.notEqual(result.isError, true, JSON.stringify(result));
      const page = result.structuredContent.data;
      assert.equal(page.authorizedToolCount, expected.length);
      discovered.push(...page.items.map(tool => tool.name)); cursor = page.nextCursor;
    } while (cursor);
    assert.ok(discovered.length > 55);
    assert.deepEqual(discovered.sort(), expected.sort(), 'every original function remains reachable despite the host first-page import limit');
    if (provider === 'claude') {
      for (const name of ['awiw_music_source_prepare', 'awiw_music_source_get']) assert.ok(discovered.includes(name));
      const music = await client.callTool({ name: APP_GATEWAY_NAMES.describe, arguments: { toolName: 'awiw_music_generate' } });
      const settings = music.structuredContent.data.tool.inputSchema.properties.settings.properties;
      for (const name of ['taskType', 'sourceAssetId', 'sourceRevision', 'repaintingStart', 'repaintingEnd']) assert.ok(settings[name]);
      assert.equal(music.structuredContent.data.invocation.gatewayName, APP_GATEWAY_NAMES.action);
    }
    const description = await client.callTool({ name: APP_GATEWAY_NAMES.describe, arguments: { toolName: 'awiw_environments_list' } });
    assert.equal(description.structuredContent.data.invocation.gatewayName, APP_GATEWAY_NAMES.read);
    assert.equal(endpoint.requests.length, 0, 'discovery and description never execute application work');
    const result = await client.callTool({ name: APP_GATEWAY_NAMES.read,
      arguments: { toolName: 'awiw_environments_list', argumentsJson: '{}' } });
    assert.notEqual(result.isError, true, JSON.stringify(result));
    assert.deepEqual(endpoint.requests, [{ method: 'GET', path: '/api/comfy/environments' }]);
    const diagnostic = endpoint.diagnostic();
    assert.ok(diagnostic.counts[provider] > 0);
    assert.ok(diagnostic.recent.every(entry => entry.provider === provider));
  });
}

test('unknown clients retain direct pagination and web provider hints cannot widen narrower scopes', async t => {
  for (const [capabilities, clientProvider] of [[['app-use'], undefined], [['creative-use'], 'claude'], [['creative-use'], 'gemini'], [['creative-use'], 'grok']]) {
    const bearer = 'fixture-presentation-test-token';
    const endpoint = await fixture(t, { auth: { toolCapabilities: ['app-use'],
      getResource: pathname => 'https://fixture.example' + pathname,
      authorizeBearer: (value, resource) => value === bearer ? { profile: 'partner', resource, capabilities, clientProvider } : null } });
    const response = await endpoint.handler(request(undefined, { path: '/mcp-image', headers: {
      authorization: 'Bearer ' + bearer, 'MCP-Protocol-Version': '2025-11-25', 'user-agent': 'Google Gemini' } }));
    assert.equal(response.status, 200);
    const catalog = (await response.json()).result;
    assert.ok(!catalog.tools.some(tool => Object.values(APP_GATEWAY_NAMES).includes(tool.name)));
    if (capabilities.includes('app-use')) assert.ok(catalog.nextCursor, 'Unknown direct clients retain existing pagination');
  }
});

const readResource = 'https://fixture.example/mcp', imageResource = 'https://fixture.example/mcp-image';
const readBearer = 'fixture-read-grant', imageBearer = 'fixture-image-grant';
const imageAuth = {
  allowImageGeneration: true,
  getResource: pathname => `https://fixture.example${pathname}`,
  authorizeBearer: (value, resource) => value === readBearer && resource === readResource
    ? { profile: PLANNING_READONLY_PROFILE, resource }
    : value === imageBearer && resource === imageResource ? { profile: IMAGE_CREATE_PROFILE, resource } : null,
  authenticationChallenge: pathname => `Bearer resource_metadata="https://fixture.example/.well-known/oauth-protected-resource${pathname}"`,
};

test('read and image grants remain isolated by resource; the private probe never gains image access', async t => {
  const endpoint = await fixture(t, { auth: imageAuth });
  for (const bearer of [readBearer, token]) {
    const read = await endpoint.handler(request(undefined, { headers: { authorization: `Bearer ${bearer}` } }));
    assert.equal(read.status, 200);
    assert.deepEqual((await read.json()).result.tools.map(tool => tool.name).sort(), [...names].sort());
    const image = await endpoint.handler(request(undefined, { path: '/mcp-image', headers: { authorization: `Bearer ${bearer}` } }));
    assert.equal(image.status, 401);
    assert.match(image.headers.get('www-authenticate'), /oauth-protected-resource\/mcp-image/);
  }
  assert.equal((await endpoint.handler(request(undefined, { headers: { authorization: `Bearer ${imageBearer}` } }))).status, 401);
  const image = await endpoint.handler(request(undefined, { path: '/mcp-image', headers: { authorization: `Bearer ${imageBearer}` } }));
  assert.equal(image.status, 200);
  assert.deepEqual((await image.json()).result.tools.map(tool => tool.name).sort(), [...IMAGE_CREATE_TOOLS].sort());
  const readWriteAttempt = await endpoint.handler(request(message('tools/call', {
    name: 'awiw_image_save', arguments: { environmentId: 'env', requestId: '11000000-0000-4000-8000-000000000001', fileIndex: 0 },
  }), { headers: { authorization: `Bearer ${readBearer}` } }));
  const rejected = await readWriteAttempt.json();
  assert.ok(rejected.error || rejected.result?.isError, 'read server rejects the absent image save tool');
  assert.equal(endpoint.requests.length, 0, 'denied tools and catalog discovery never reach AWIW');
});

test('image route stays unavailable when owner disables it without changing existing read access', async t => {
  const endpoint = await fixture(t, { auth: { ...imageAuth, allowImageGeneration: false } });
  assert.equal((await endpoint.handler(request(undefined, { path: '/mcp-image', headers: { authorization: `Bearer ${imageBearer}` } }))).status, 404);
  const read = await endpoint.handler(request(undefined, { headers: { authorization: `Bearer ${readBearer}` } }));
  assert.equal(read.status, 200);
  assert.deepEqual((await read.json()).result.tools.map(tool => tool.name).sort(), [...names].sort());
  assert.equal(endpoint.requests.length, 0);
});

test('image route rejects boolean validators, wrong profiles/resources and unresolved audiences before AWIW', async t => {
  for (const options of [
    { authorizeBearer: () => true },
    { authorizeBearer: () => ({ profile: PLANNING_READONLY_PROFILE, resource: imageResource }) },
    { authorizeBearer: () => ({ profile: IMAGE_CREATE_PROFILE, resource: readResource }) },
    { authorizeBearer: () => ({ profile: IMAGE_CREATE_PROFILE, resource: 'https://other.example/mcp-image' }) },
    { getResource: () => null },
    { getResource: () => 'https://fixture.example/mcp-image?extra=true' },
  ]) {
    const endpoint = await fixture(t, { auth: { ...imageAuth, ...options } });
    const response = await endpoint.handler(request(undefined, { path: '/mcp-image', headers: { authorization: `Bearer ${imageBearer}` } }));
    assert.equal(response.status, 401);
    assert.equal(endpoint.requests.length, 0);
  }
  let callbacks = 0;
  const probe = await fixture(t, { auth: { ...imageAuth, authorizeBearer: () => {
    callbacks++; return { profile: IMAGE_CREATE_PROFILE, resource: imageResource };
  } } });
  assert.equal((await probe.handler(request(undefined, { path: '/mcp-image' }))).status, 401);
  assert.equal(callbacks, 0, 'readiness bearer is never offered to the image OAuth validator');
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`resource-bound image grant serves eleven tools through the ${era} SDK and existing image owner routes`, { timeout: 15000 }, async t => {
    const requestId = '11000000-0000-4000-8000-000000000001';
    const endpoint = await fixture(t, { auth: imageAuth, respond: async ({ path, json }) => {
      if (path.endsWith('/mcp-image/catalog')) {
        json({ recipes: [{ id: 'fixture-image', available: true, defaultReady: true }] }); return true;
      }
      if (path.includes('/mcp-image/')) {
        json({ promptId: 'fixture-prompt', status: 'complete', asset: { assetId: 'image_fixture', fileIndex: 0 } }); return true;
      }
      return false;
    } });
    const { client, transport, responses } = sdkClient(t, endpoint, mode, { path: '/mcp-image', bearer: imageBearer });
    await client.connect(transport);
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name).sort(), [...IMAGE_CREATE_TOOLS].sort());
    assert.match(client.getInstructions(), /awiw_image_catalog/);
    assert.equal(endpoint.requests.length, 0);
    for (const [name, args] of [
      ['awiw_image_catalog', { environmentId: 'env' }],
      ['awiw_image_generate', { environmentId: 'env', requestId, settings: { recipeId: 'fixture-image', prompt: 'A cat in a bookshop.' } }],
      ['awiw_image_job_get', { environmentId: 'env', requestId }],
      ['awiw_image_save', { environmentId: 'env', requestId, fileIndex: 0 }],
    ]) assert.notEqual((await client.callTool({ name, arguments: args })).isError, true);
    assert.deepEqual(endpoint.requests, [
      { method: 'GET', path: '/api/comfy/environments/env/mcp-image/catalog' },
      { method: 'POST', path: '/api/comfy/environments/env/mcp-image/generate' },
      { method: 'GET', path: `/api/comfy/environments/env/mcp-image/jobs/${requestId}` },
      { method: 'POST', path: '/api/comfy/environments/env/mcp-image/save' },
    ]);
    const before = endpoint.requests.length;
    assert.equal((await client.callTool({ name: 'awiw_workflow_submit', arguments: {} }).catch(() => ({ isError: true }))).isError, true);
    assert.equal(endpoint.requests.length, before);
    assert.ok(responses.every(value => value.type === null || value.type.startsWith('application/json')));
    assert.ok(responses.every(value => value.session === null));
  });
}

test('closing while OAuth validation is pending cannot authorize a late request', async t => {
  const authorization = deferred(), entered = deferred();
  const endpoint = await fixture(t, { auth: { authorizeBearer: () => { entered.resolve(); return authorization.promise; } } });
  const call = endpoint.handler(request(undefined, { headers: { authorization: 'Bearer pending-oauth-token' } }));
  await entered.promise; await endpoint.close(); authorization.resolve(true);
  assert.equal((await call).status, 503); assert.equal(endpoint.requests.length, 0);
});

test('explicit origins are copied and checked as valid HTTP origins without paths', async t => {
  const allowedOrigins = ['claude.ai'];
  const endpoint = createRemotePlanningMcp({ baseUrl: 'http://127.0.0.1:4173', token, allowedOrigins });
  t.after(() => endpoint.close());
  allowedOrigins.push('evil.invalid');
  assert.equal((await endpoint.handler(request(undefined, { headers: { origin: 'https://claude.ai' } }))).status, 200);
  for (const origin of ['https://evil.invalid', 'https://claude.ai/path', 'https://user@claude.ai', 'ftp://claude.ai', 'null']) {
    assert.equal((await endpoint.handler(request(undefined, { headers: { origin } }))).status, 403);
  }
});

test('invalid JSON, declared and streamed oversized requests are bounded; subscriptions cannot open SSE', async t => {
  const endpoint = await fixture(t);
  assert.equal((await endpoint.handler(request('{'))).status, 400);
  assert.equal((await endpoint.handler(request(undefined, { headers: { 'content-length': String(4 * 1024 * 1024 + 1) } }))).status, 413);
  assert.equal((await endpoint.handler(request(' '.repeat(4 * 1024 * 1024 + 1)))).status, 413);
  const response = await endpoint.handler(request(message('subscriptions/listen')));
  assert.equal(response.status, 405);
  assert.match(response.headers.get('content-type'), /^application\/json/);
  assert.equal(endpoint.requests.length, 0);
});

test('one aborted legacy call leaves concurrent calls usable', { timeout: 5000 }, async t => {
  const started = deferred(), disconnected = deferred();
  const endpoint = await fixture(t, { respond: async ({ res, path }) => {
    if (!path.endsWith('/runtime')) return false;
    res.once('close', disconnected.resolve); started.resolve(); return true;
  } });
  const first = new AbortController();
  const call = endpoint.handler(request(message('tools/call', { name: 'awiw_runtime_read', arguments: { environmentId: 'env' } }), { signal: first.signal }));
  await started.promise;
  const concurrent = endpoint.handler(request());
  first.abort();
  assert.equal((await call).status, 499);
  assert.equal((await concurrent).status, 200);
  await disconnected.promise;
  assert.equal((await endpoint.handler(request(message('tools/call', { name: 'awiw_environments_list', arguments: {} })))).status, 200);
});

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`close aborts an in-flight ${era} SDK call and drains it idempotently`, { timeout: 5000 }, async t => {
    const started = deferred(), disconnected = deferred();
    const endpoint = await fixture(t, { respond: async ({ res, path }) => {
      if (!path.endsWith('/runtime')) return false;
      res.once('close', disconnected.resolve); started.resolve(); return true;
    } });
    const { client, transport } = sdkClient(t, endpoint, mode);
    await client.connect(transport);
    const result = client.callTool({ name: 'awiw_runtime_read', arguments: { environmentId: 'env' } }).catch(() => ({ isError: true }));
    await started.promise;
    const closing = endpoint.close();
    assert.equal(closing, endpoint.close());
    await closing;
    assert.equal((await result).isError, true);
    await disconnected.promise;
    assert.equal((await endpoint.handler(request())).status, 503);
  });
}

test('shutdown cancels an incomplete request body before closing without holding its reader', { timeout: 5000 }, async t => {
  const endpoint = await fixture(t), reading = deferred();
  let cancelled = 0;
  const body = new ReadableStream({ pull() { reading.resolve(); }, cancel() { cancelled++; } }, { highWaterMark: 0 });
  const wire = new Request('http://localhost:54321/mcp', { method: 'POST', body, duplex: 'half',
    headers: { host: 'localhost', authorization: `Bearer ${token}`, 'content-type': 'application/json' } });
  const result = endpoint.handler(wire);
  await reading.promise;
  await endpoint.close();
  assert.equal((await result).status, 503);
  assert.equal(cancelled, 1);
  assert.equal((await endpoint.handler(request())).status, 503);
});

test('configuration rejects remote AWIW URLs and weak or malformed bearer credentials', () => {
  for (const options of [{ token: '' }, { token: 'short' }, { token: 'x'.repeat(32) + ' bad' },
    { token, baseUrl: 'https://remote.invalid' }, { token, allowedHosts: ['*'] }, { token, allowedOrigins: ['https://claude.ai'] },
    { token, allowImageGeneration: true }, { token, allowImageGeneration: 'true' }, { token, getResource: '/mcp-image' }]) {
    assert.throws(() => createRemotePlanningMcp(options));
  }
});

test('owner-only request diagnostics retain bounded safe metadata and anonymous rejection counts, never arguments or outputs', async t => {
  const bearer = 'fixture-private-gemini-diagnostic-token', canary = 'sensitive-request-canary';
  const endpoint = await fixture(t, { auth: { toolCapabilities: ['app-use'],
    getResource: pathname => 'https://fixture.example' + pathname,
    authorizeBearer: (value, resource) => value === bearer
      ? { profile: 'partner', resource, capabilities: ['app-use'], clientProvider: 'gemini' } : null } });
  const headers = { authorization: 'Bearer ' + bearer, 'MCP-Protocol-Version': '2025-11-25' };
  await endpoint.handler(request(undefined, { path: '/mcp-image', headers: { authorization: 'Bearer invalid-token' } }));
  await endpoint.handler(request(undefined, { path: '/mcp-image', method: 'GET', headers }));
  for (let index = 0; index < 20; index++) {
    await endpoint.handler(request(message('tools/call', { name: APP_GATEWAY_NAMES.list,
      arguments: { query: canary, limit: 1 } }), { path: '/mcp-image', headers }));
  }
  const unknown = await endpoint.handler(request(message('tools/call', { name: canary, arguments: { secret: canary } }),
    { path: '/mcp-image', headers }));
  assert.ok(!(await unknown.text()).includes('requestDiagnostics'));
  await endpoint.handler(request(message(canary), { path: '/mcp-image', headers: { ...headers, 'MCP-Protocol-Version': canary } }));
  const snapshot = endpoint.diagnostic();
  assert.equal(snapshot.counts.authenticated, 22);
  assert.equal(snapshot.counts.gemini, 22);
  assert.equal(snapshot.counts.other, 0);
  assert.equal(snapshot.counts.toolCalls, 21);
  assert.equal(snapshot.counts.unauthenticated401, 1);
  assert.equal(snapshot.counts.methodRejected405, 1);
  assert.equal(snapshot.countsByMethod['tools/call'], 21);
  assert.equal(snapshot.countsByMethod.other, 1);
  assert.equal(snapshot.recent.length, 16);
  assert.ok(snapshot.recent.every(entry => entry.provider === 'gemini' && entry.acceptsJson && entry.acceptsSse));
  assert.ok(snapshot.recent.some(entry => entry.toolName === APP_GATEWAY_NAMES.list && entry.httpStatus === 200 && !entry.error));
  assert.ok(snapshot.recent.some(entry => entry.unknownTool === true && entry.error));
  assert.ok(snapshot.recent.some(entry => entry.method === 'other' && entry.protocolVersion === 'other'));
  for (const secret of [canary, bearer, token, 'argumentsJson', 'clientId']) assert.ok(!JSON.stringify(snapshot).includes(secret));
  snapshot.recent[0].provider = canary; snapshot.counts.gemini = -1;
  assert.ok(!JSON.stringify(endpoint.diagnostic()).includes(canary));
  assert.equal(endpoint.diagnostic().counts.gemini, 22);
  await endpoint.close(); assert.equal(endpoint.diagnostic(), null);
});

test('request diagnostics expose an authenticated in-flight call before its result completes', async t => {
  const entered = deferred(), release = deferred();
  const endpoint = await fixture(t, { respond: async ({ path, json }) => {
    if (!path.endsWith('/runtime')) return false;
    entered.resolve(); await release.promise;
    json({ runtime: { environmentId: 'env', state: 'ready', owned: true } }); return true;
  } });
  const call = endpoint.handler(request(message('tools/call', { name: 'awiw_runtime_read', arguments: { environmentId: 'env' } })));
  await entered.promise;
  const pending = endpoint.diagnostic();
  assert.equal(pending.counts.toolCalls, 1);
  assert.equal(pending.recent[0].provider, 'other', 'private readiness probes are never attributed to Gemini');
  assert.equal(pending.recent[0].toolName, 'awiw_runtime_read');
  assert.equal(pending.recent[0].httpStatus, null);
  release.resolve(); assert.equal((await call).status, 200);
  assert.equal(endpoint.diagnostic().recent[0].httpStatus, 200);
  assert.equal(endpoint.diagnostic().recent[0].error, false);
});
