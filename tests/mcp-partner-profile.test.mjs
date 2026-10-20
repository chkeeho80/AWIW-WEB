import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { MCP_CAPABILITIES, MCP_CAPABILITY_IDS, PARTNER_PROFILE, normalizeMcpCapabilities,
  scopesForCapabilities, capabilitiesFromScopes, partnerToolNames, partnerMutationToolNames,
  CREATIVE_CAPABILITY, CREATIVE_SCOPE, LEGACY_MCP_CAPABILITY_IDS, expandMcpCapabilities,
  CREATIVE_TOOL_REGISTRY, createCreativeToolRegistry } from '../mcp/capabilities.mjs';
import { PLANNING_READONLY_TOOLS, IMAGE_CREATE_TOOLS, selectMcpProfileTools } from '../mcp/profiles.mjs';
import { MCP_SCOPE_FLAGS, MCP_SCOPE_NAMES } from '../mcp/scopes.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';

const profile = PARTNER_PROFILE;
const cwd = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const tunnelEntry = fileURLToPath(new URL('../mcp/tunnel-stdio.mjs', import.meta.url));

test('Partner capabilities are strict, canonical and explicit, without changing existing profiles', () => {
  assert.deepEqual(normalizeMcpCapabilities(undefined), []);
  assert.deepEqual(normalizeMcpCapabilities(['image-create', 'assets-read']), ['assets-read', 'image-create']);
  assert.deepEqual(partnerToolNames(), [...PLANNING_READONLY_TOOLS]);
  assert.deepEqual(partnerToolNames(['image-create']), [...IMAGE_CREATE_TOOLS]);
  assert.equal(partnerToolNames(LEGACY_MCP_CAPABILITY_IDS).length, 31);
  assert.equal(partnerToolNames([CREATIVE_CAPABILITY]).length, 31);
  assert.deepEqual(expandMcpCapabilities([CREATIVE_CAPABILITY]), [...LEGACY_MCP_CAPABILITY_IDS]);
  assert.deepEqual(scopesForCapabilities([CREATIVE_CAPABILITY]), [CREATIVE_SCOPE]);
  assert.deepEqual(scopesForCapabilities(['image-create', 'assets-read']), ['awiw:assets:read', 'awiw:image:create']);
  assert.deepEqual(capabilitiesFromScopes('openid awiw:image:create awiw:assets:read unknown'), ['assets-read', 'image-create']);
  for (const bad of [null, '', true, {}, ['unknown'], ['assets-read', 'assets-read'], ['constructor'], [1], [CREATIVE_CAPABILITY, 'assets-read']]) {
    assert.throws(() => normalizeMcpCapabilities(bad));
    assert.throws(() => createAwiwMcpServer({ http: {}, profile, capabilities: bad }));
  }
  for (const oldProfile of [undefined, 'planning-readonly', 'image-create']) {
    assert.throws(() => createAwiwMcpServer({ http: {}, profile: oldProfile, capabilities: ['assets-read'] }));
  }
  assert.equal(createAwiwTools({}).length, 81);
  assert.equal(createAwiwTools({}, Object.fromEntries(MCP_SCOPE_NAMES.map(name => [name, true]))).length, 155);
  for (const [flag, scope] of Object.entries(MCP_SCOPE_FLAGS)) {
    assert.throws(() => parseMcpArgs(['--profile', profile, flag]));
    assert.throws(() => createAwiwMcpServer({ http: {}, profile, capabilities: ['assets-read'], [scope]: true }));
  }
});

test('all Partner permission combinations select exactly their operations and fail closed on contract drift', () => {
  for (let bits = 0; bits < 2 ** LEGACY_MCP_CAPABILITY_IDS.length; bits++) {
    const capabilities = LEGACY_MCP_CAPABILITY_IDS.filter((_name, index) => bits & (1 << index));
    const tools = createAwiwTools({ request() { throw new Error('Discovery must not call AWIW'); } }, { profile, capabilities });
    const selected = selectMcpProfileTools(tools, profile, capabilities);
    const names = partnerToolNames(capabilities);
    assert.deepEqual(selected.map(tool => tool.name).sort(), [...names].sort());
    const mutations = partnerMutationToolNames(capabilities);
    for (const tool of selected) {
      assert.equal(tool.annotations.readOnlyHint, !mutations.includes(tool.name));
      assert.equal(tool.annotations.destructiveHint, false);
    }
    const first = selected[0];
    assert.throws(() => selectMcpProfileTools(selected.slice(1), profile, capabilities));
    assert.throws(() => selectMcpProfileTools([...selected, first], profile, capabilities));
    assert.throws(() => selectMcpProfileTools(selected.map(tool => tool === first
      ? { ...tool, annotations: { ...tool.annotations, readOnlyHint: false } } : tool), profile, capabilities));
  }
  for (const capability of MCP_CAPABILITIES) {
    assert.ok(Object.isFrozen(capability));
    assert.ok(capability.mutationTools.every(name => capability.toolNames.includes(name)));
  }
});

test('stable creative scope admits future explicitly classified creative tools without extending legacy grants', () => {
  const originalScopes = `awiw:planning:read ${CREATIVE_SCOPE}`;
  const grantedCapabilities = capabilitiesFromScopes(originalScopes);
  assert.deepEqual(grantedCapabilities, [CREATIVE_CAPABILITY]);
  const baseTools = selectMcpProfileTools(createAwiwTools({}, { profile, capabilities: grantedCapabilities }), profile, grantedCapabilities);
  const name = 'awiw_image_variation_generate';
  const futureRegistry = createCreativeToolRegistry([...CREATIVE_TOOL_REGISTRY.descriptors, { name, domain: 'image', effect: 'create' }]);
  const futureTool = { name, annotations: { readOnlyHint: false, destructiveHint: false }, execute() {} };
  const selected = selectMcpProfileTools([...baseTools, futureTool], profile, grantedCapabilities, { creativeRegistry: futureRegistry });
  assert.equal(selected.length, 32); assert.ok(selected.some(tool => tool.name === name));
  assert.deepEqual(scopesForCapabilities(grantedCapabilities), [CREATIVE_SCOPE], 'future tools do not require a new scope');
  const legacy = selectMcpProfileTools([...baseTools, futureTool], profile, [...LEGACY_MCP_CAPABILITY_IDS], { creativeRegistry: futureRegistry });
  assert.equal(legacy.length, 31); assert.equal(legacy.some(tool => tool.name === name), false, 'existing per-feature grants retain their frozen tool families');
  assert.throws(() => selectMcpProfileTools(baseTools, profile, grantedCapabilities, { creativeRegistry: futureRegistry }), /contract changed/);
  assert.throws(() => selectMcpProfileTools([...baseTools, { ...futureTool, annotations: { readOnlyHint: false, destructiveHint: true } }], profile, grantedCapabilities, { creativeRegistry: futureRegistry }));
  assert.throws(() => capabilitiesFromScopes(`${originalScopes} awiw:image:create`));
});

test('creative registry fails closed for unclassified, destructive, installation and external publication operations', () => {
  for (const descriptor of [
    { name: 'awiw_image_variation_generate' },
    { name: 'awiw_image_delete', domain: 'image', effect: 'save' },
    { name: 'awiw_asset_remove', domain: 'assets', effect: 'create' },
    { name: 'awiw_image_install', domain: 'image', effect: 'create' },
    { name: 'awiw_model_download', domain: 'install', effect: 'create' },
    { name: 'awiw_image_publish', domain: 'image', effect: 'save' },
    { name: 'awiw_image_send', domain: 'image', effect: 'create' },
    { name: 'awiw_image_settings', domain: 'image', effect: 'read' },
    { name: 'awiw_image_variation_generate', domain: 'image', effect: 'create', autoClassify: true },
  ]) assert.throws(() => createCreativeToolRegistry([...CREATIVE_TOOL_REGISTRY.descriptors, descriptor]));
  assert.throws(() => createCreativeToolRegistry([{ name: 'awiw_image_variation_generate', domain: 'image', effect: 'create' }]));
});

test('Partner CLI requires an explicit profile and does not silently expand old permissions', () => {
  assert.deepEqual(parseMcpArgs(['--profile', profile]), { profile });
  assert.deepEqual(parseMcpArgs(['--profile', profile, '--capabilities', 'image-create,assets-read']),
    { profile, capabilities: ['assets-read', 'image-create'] });
  for (const args of [
    ['--capabilities', 'assets-read'], ['--profile', 'image-create', '--capabilities', 'assets-read'],
    ['--profile', profile, '--capabilities', ''], ['--profile', profile, '--capabilities', 'assets-read,'],
    ['--profile', profile, '--capabilities', 'assets-read,assets-read'],
    ['--profile', profile, '--capabilities', 'assets-read', '--capabilities', 'assets-content'],
  ]) assert.throws(() => parseMcpArgs(args));
});

async function fixture(t) {
  const requests = [];
  const state = { preview: { mimeType: 'image/webp', data: 'UklGRg==', width: 16, height: 16, bytes: 4 } };
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push({ method: req.method, path, body: raw ? JSON.parse(raw) : undefined, headers: { ...req.headers } });
    if (path === '/api/mcp/audit') { res.writeHead(202, { 'content-type': 'application/json' }); res.end('{"recorded":true}'); return; }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ assetId: 'image_fixture', mediaType: 'image', availability: 'available', fileVerified: true,
      preview: state.preview }));
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { requests, state, url: `http://127.0.0.1:${server.address().port}` };
}

function assertPreviewAudit(requests, tunnel) {
  const audit = requests.filter(request => request.path === '/api/mcp/audit');
  assert.equal(audit.length, tunnel ? 2 : 0, 'Only managed remote calls emit owner audit events');
  if (!tunnel) return;
  assert.deepEqual(audit.map(request => request.body.phase), ['started', 'completed']);
  assert.equal(audit[0].body.id, audit[1].body.id);
  for (const request of audit) {
    assert.equal(request.method, 'POST');
    assert.equal(request.headers['x-awiw-request'], '1');
    assert.equal(request.headers.authorization, undefined);
    assert.equal(request.headers.cookie, undefined);
    assert.deepEqual(Object.keys(request.body).sort(), ['actor', 'at', 'id', 'phase', 'toolName']);
    assert.match(request.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
    assert.equal(new Date(request.body.at).toISOString(), request.body.at);
    assert.equal(request.body.toolName, 'awiw_asset_preview');
    assert.deepEqual(request.body.actor, { version: 1, kind: 'managed-tunnel', provider: 'chatgpt', approvalMetadata: 'managed-client', humanConfirmationVerified: false });
  }
  assert.doesNotMatch(JSON.stringify(audit), /image_fixture|UklGRg|fixture-only-secret|OPENAI_API_KEY/);
}

for (const tunnel of [false, true]) for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`real ${era} SDK ${tunnel ? 'managed tunnel' : 'STDIO'} registers only selected capabilities`, { timeout: 30000 }, async t => {
    const f = await fixture(t);
    for (const capabilities of [[], ['assets-content'], ['assets-read', 'image-create'], [...LEGACY_MCP_CAPABILITY_IDS], [CREATIVE_CAPABILITY]]) {
      const effectiveCapabilities = expandMcpCapabilities(capabilities);
      const client = new Client({ name: 'partner-fixture', version: '1' }, { versionNegotiation: { mode } });
      const transport = new StdioClientTransport({ command: process.execPath, cwd, stderr: 'pipe',
        args: tunnel ? [tunnelEntry] : [entry, '--url', f.url, '--profile', profile,
          ...(capabilities.length ? ['--capabilities', capabilities.join(',')] : [])],
        ...(tunnel ? { env: { AWIW_TUNNEL_AWIW_URL: f.url, AWIW_TUNNEL_PROFILE: profile,
          AWIW_TUNNEL_CAPABILITIES: JSON.stringify(capabilities), OPENAI_API_KEY: 'fixture-only-secret' } } : {}),
      });
      let stderr = ''; transport.stderr.on('data', data => { stderr += data; });
      try {
        const before = f.requests.length;
        await client.connect(transport);
        assert.equal(client.getProtocolEra(), era);
        const catalog = await client.listTools();
        assert.deepEqual(catalog.tools.map(tool => tool.name).sort(), partnerToolNames(capabilities).sort());
        assert.equal(f.requests.length, before, 'capability discovery never contacts AWIW');
        assert.match(client.getInstructions(), /Explicitly selected permissions/);
        for (const name of ['awiw_workflow_submit', 'awiw_model_hub_download_start', 'awiw_runtime_start', 'awiw_task_control']) {
          const denied = await client.callTool({ name, arguments: {} }).catch(() => ({ isError: true }));
          assert.equal(denied.isError, true);
        }
        if (!effectiveCapabilities.includes('assets-content')) {
          const denied = await client.callTool({ name: 'awiw_asset_preview', arguments: { assetId: 'image_fixture' } }).catch(() => ({ isError: true }));
          assert.equal(denied.isError, true);
        }
        assert.equal(f.requests.length, before, 'unselected operations never reach the owner');
        if (effectiveCapabilities.includes('assets-content')) {
          const preview = await client.callTool({ name: 'awiw_asset_preview', arguments: { assetId: 'image_fixture' } });
          assert.notEqual(preview.isError, true, JSON.stringify(preview));
          const requests = f.requests.slice(before), feature = requests.filter(request => request.path !== '/api/mcp/audit');
          assert.deepEqual(requests.map(request => request.path), tunnel
            ? ['/api/mcp/audit', '/api/mcp/assets/preview/image_fixture', '/api/mcp/audit']
            : ['/api/mcp/assets/preview/image_fixture']);
          assert.deepEqual(feature.map(({ method, path, body }) => ({ method, path, body })), [{ method: 'GET', path: '/api/mcp/assets/preview/image_fixture', body: undefined }]);
          assertPreviewAudit(requests, tunnel);
          assert.equal(preview.content[1].type, 'image');
          assert.equal(preview.content[1].mimeType, 'image/webp');
          assert.equal(preview.content[1].data, f.state.preview.data);
          assert.doesNotMatch(preview.content[0].text, /UklGRg/);
          assert.equal(Object.hasOwn(preview.structuredContent.data.preview, 'data'), false);
        }
        assert.equal(stderr, '');
      } finally { await client.close(); }
    }
  });
}

test('managed tunnel rejects malformed capability state and never prints secrets', { timeout: 15000 }, async () => {
  for (const [selectedProfile, selectedCapabilities] of [
    ['planning-readonly', '["assets-read"]'], ['image-create', '[]'],
    [profile, 'not-json'], [profile, 'null'], [profile, '["unknown"]'], [profile, '["assets-read","assets-read"]'],
  ]) {
    const result = await new Promise((resolve, reject) => {
      const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT'].includes(name.toUpperCase())));
      const child = spawn(process.execPath, [tunnelEntry], { cwd, env: { ...safeEnv,
        AWIW_TUNNEL_PROFILE: selectedProfile, AWIW_TUNNEL_CAPABILITIES: selectedCapabilities,
        OPENAI_API_KEY: 'fixture-only-secret' }, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
      child.once('error', reject); child.once('close', code => resolve({ code, stdout, stderr })); child.stdin.end();
    });
    assert.equal(result.code, 1); assert.equal(result.stdout, '');
    assert.match(result.stderr, /Cannot start the AWIW planning tunnel/);
    assert.doesNotMatch(result.stderr, /fixture-only-secret|not-json|unknown/);
  }
});
