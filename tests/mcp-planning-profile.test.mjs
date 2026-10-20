import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { parseMcpArgs, MCP_HELP } from '../mcp/cli.mjs';
import { MCP_SCOPE_FLAGS, MCP_SCOPE_NAMES } from '../mcp/scopes.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { PLANNING_READONLY_PROFILE as profile, PLANNING_READONLY_TOOLS as names,
  selectMcpProfileTools } from '../mcp/profiles.mjs';

const cwd = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const tunnelEntry = fileURLToPath(new URL('../mcp/tunnel-stdio.mjs', import.meta.url));

test('planning profile is opt-in, exact and incompatible with every change scope', () => {
  assert.deepEqual(parseMcpArgs([]), {});
  assert.deepEqual(parseMcpArgs(['--profile', profile]), { profile });
  assert.deepEqual(parseMcpArgs(['--url', 'http://localhost:4173', '--profile', profile, '--timeout-ms', '12000']),
    { url: 'http://localhost:4173', profile, timeoutMs: 12000 });
  for (const args of [['--profile'], ['--profile', ''], ['--profile', 'default'], ['--profile', 'constructor'],
    ['--profile', profile, '--profile', profile], ['--profile=' + profile], ['--help', '--profile', profile]]) {
    assert.throws(() => parseMcpArgs(args));
  }
  for (const [flag, scope] of Object.entries(MCP_SCOPE_FLAGS)) {
    assert.deepEqual(parseMcpArgs([flag]), { [scope]: true }, 'normal independent scopes stay compatible');
    assert.throws(() => parseMcpArgs(['--profile', profile, flag]));
    assert.throws(() => parseMcpArgs([flag, '--profile', profile]));
    assert.throws(() => createAwiwMcpServer({ http: {}, profile, [scope]: true }));
  }
  assert.match(MCP_HELP, /--profile planning-readonly/);
});

test('planning catalog fails closed on missing, duplicated or no-longer-read-only definitions', () => {
  const tools = createAwiwTools({ request() { throw new Error('Discovery cannot call AWIW'); } });
  assert.equal(tools.length, 81);
  assert.equal(selectMcpProfileTools(tools), tools, 'default selection does not change the existing catalog');
  const selected = selectMcpProfileTools(tools, profile);
  assert.deepEqual(selected.map(tool => tool.name).sort(), [...names].sort());
  assert.equal(createAwiwTools({}, Object.fromEntries(MCP_SCOPE_NAMES.map(name => [name, true]))).length, 155);
  assert.throws(() => selectMcpProfileTools(tools, 'other'));
  assert.throws(() => selectMcpProfileTools(tools.filter(tool => tool.name !== names[0]), profile));
  assert.throws(() => selectMcpProfileTools([...tools, selected[0]], profile));
  for (const annotation of [{ readOnlyHint: false }, { destructiveHint: true }]) {
    assert.throws(() => selectMcpProfileTools(tools.map(tool => tool.name === names[0]
      ? { ...tool, annotations: { ...tool.annotations, ...annotation } } : tool), profile));
  }
});

async function fixture(t) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push({ method: req.method, path, body: raw ? JSON.parse(raw) : undefined, headers: { ...req.headers } });
    const json = (data, status = 200) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (path === '/api/mcp/audit') return json({ recorded: true }, 202);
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
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { requests, url: `http://127.0.0.1:${server.address().port}` };
}

function assertPlanningAudit(requests, tunnel, expectedNames) {
  const audit = requests.filter(request => request.path === '/api/mcp/audit');
  assert.equal(audit.length, tunnel ? expectedNames.length * 2 : 0);
  if (!tunnel) return;
  const ids = new Set();
  for (let index = 0; index < expectedNames.length; index++) {
    const pair = audit.slice(index * 2, index * 2 + 2);
    assert.deepEqual(pair.map(request => request.body.phase), ['started', 'completed']);
    assert.equal(pair[0].body.id, pair[1].body.id);
    assert.equal(ids.has(pair[0].body.id), false, 'Each actual tool call has a distinct audit identity');
    ids.add(pair[0].body.id);
    for (const request of pair) {
      assert.equal(request.method, 'POST');
      assert.equal(request.headers['x-awiw-request'], '1');
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.cookie, undefined);
      assert.deepEqual(Object.keys(request.body).sort(), ['actor', 'at', 'id', 'phase', 'toolName']);
      assert.match(request.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.equal(new Date(request.body.at).toISOString(), request.body.at);
      assert.equal(request.body.toolName, expectedNames[index]);
      assert.deepEqual(request.body.actor, { version: 1, kind: 'managed-tunnel', provider: 'chatgpt', approvalMetadata: 'managed-client', humanConfirmationVerified: false });
    }
  }
  assert.doesNotMatch(JSON.stringify(audit), /FixtureNode|Hello|fixture-only-control-key|fixture-only-provider-key|CONTROL_PLANE_API_KEY|OPENAI_API_KEY/);
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`real ${era} SDK sees only seven planning tools on normal and fixed tunnel STDIO`, { timeout: 30000 }, async t => {
    const f = await fixture(t);
    for (const tunnel of [false, true]) {
      const client = new Client({ name: 'planning-fixture', version: '1' }, { versionNegotiation: { mode } });
      const transport = new StdioClientTransport({ command: process.execPath, cwd, stderr: 'pipe',
        args: tunnel ? [tunnelEntry] : [entry, '--url', f.url, '--profile', profile],
        ...(tunnel ? { env: { AWIW_TUNNEL_AWIW_URL: f.url, CONTROL_PLANE_API_KEY: 'fixture-only-control-key',
          OPENAI_API_KEY: 'fixture-only-provider-key' } } : {}),
      });
      let stderr = ''; transport.stderr.on('data', data => { stderr += data; });
      try {
        const before = f.requests.length;
        await client.connect(transport);
        assert.equal(client.getProtocolEra(), era);
        const catalog = await client.listTools();
        assert.deepEqual(catalog.tools.map(tool => tool.name).sort(), [...names].sort());
        assert.equal(f.requests.length, before, 'discovery makes no HTTP calls');
        assert.match(client.getInstructions(), /Only seven read\/check tools/);
        assert.doesNotMatch(client.getInstructions(), /Studio|Curate|enabled/);
        const calls = [
          ['awiw_environments_list', {}], ['awiw_runtime_read', { environmentId: 'env' }],
          ['awiw_model_hub_list', { environmentId: 'env' }],
          ['awiw_model_hub_bundle_get', { environmentId: 'env', bundleId: 'fixture' }],
          ['awiw_nodes_search', { environmentId: 'env', query: 'Fixture' }],
          ['awiw_node_describe', { environmentId: 'env', classType: 'FixtureNode' }],
          ['awiw_workflow_validate', { environmentId: 'env', workflow: { '1': { class_type: 'FixtureNode', inputs: { text: 'Hello' } } } }],
        ];
        for (const [name, args] of calls) {
          const result = await client.callTool({ name, arguments: args });
          assert.notEqual(result.isError, true, `${name}, HTTP requests ${f.requests.length}: ${JSON.stringify(result)}`);
          if (name === 'awiw_workflow_validate') assert.equal(result.structuredContent.data.nativeValidation, 'not-run');
        }
        const afterReads = f.requests.length;
        for (const name of ['awiw_settings_read', 'awiw_activity_log_read', 'awiw_workflow_submit', 'awiw_model_hub_download_start']) {
          const result = await client.callTool({ name, arguments: {} }).catch(() => ({ isError: true }));
          assert.equal(result.isError, true);
        }
        assert.equal(f.requests.length, afterReads, 'excluded tools never reach the HTTP owner');
        const requests = f.requests.slice(before), feature = requests.filter(request => request.path !== '/api/mcp/audit');
        assert.deepEqual(feature.map(({ method, path }) => ({ method, path })), [
          { method: 'GET', path: '/api/comfy/environments' },
          { method: 'GET', path: '/api/comfy/environments/env/runtime' },
          { method: 'GET', path: '/api/comfy/model-hub/catalog' },
          { method: 'GET', path: '/api/comfy/model-hub/bundles/fixture' },
          { method: 'GET', path: '/api/comfy/environments/env/nodes' },
          { method: 'GET', path: '/api/comfy/environments/env/nodes/FixtureNode' },
          { method: 'POST', path: '/api/comfy/environments/env/validate-workflow' },
        ]);
        assert.deepEqual(requests.map(request => request.path), feature.flatMap(request => tunnel
          ? ['/api/mcp/audit', request.path, '/api/mcp/audit'] : [request.path]));
        assertPlanningAudit(requests, tunnel, calls.map(([name]) => name));
        assert.equal(stderr, '');
      } finally { await client.close(); }
    }
  });
}

function runChild(args, env = {}) {
  return new Promise((resolve, reject) => {
    // Only OS runtime environment plus synthetic fixture credentials; never copy
    // the developer's provider keys into a child or assertion output.
    const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) =>
      ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT'].includes(name.toUpperCase())));
    const child = spawn(process.execPath, args, { cwd, env: { ...safeEnv, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let stdout = '', stderr = '';
    child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
    child.once('error', reject); child.once('close', code => resolve({ code, stdout, stderr })); child.stdin.end();
  });
}

test('fixed tunnel entry scrubs credentials and URL before importing STDIO, without affecting the parent', { timeout: 10000 }, async () => {
  const keys = ['CONTROL_PLANE_API_KEY', 'OPENAI_API_KEY', 'OPENAI_ADMIN_KEY', 'ANTHROPIC_API_KEY',
    'AWS_SESSION_TOKEN', 'CIVITAI_API_KEY', 'CUSTOM_UNKNOWN_SECRET', 'AWIW_TUNNEL_AWIW_URL'];
  const source = `process.argv = [process.execPath, ${JSON.stringify(tunnelEntry)}];
    await import(${JSON.stringify(new URL('../mcp/tunnel-stdio.mjs', import.meta.url).href)});
    process.stderr.write('FIXTURE_ENV:' + JSON.stringify(${JSON.stringify(keys)}.map(name => Object.hasOwn(process.env, name))) + '\\n');`;
  const result = await runChild(['--input-type=module', '--eval', source],
    Object.fromEntries(keys.map(name => [name, name === 'AWIW_TUNNEL_AWIW_URL' ? 'http://127.0.0.1:4173' : 'fixture-only-secret'])));
  assert.equal(result.code, 0, result.stderr);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /FIXTURE_ENV:\[false,false,false,false,false,false,false,false\]/);
  assert.doesNotMatch(result.stderr, /fixture-only-secret/);
});

test('fixed tunnel entry rejects caller flags and non-loopback URLs with safe errors', { timeout: 10000 }, async () => {
  for (const [args, env] of [
    [[tunnelEntry, '--allow-execution'], {}], [[tunnelEntry, '--profile', profile], {}],
    [[tunnelEntry, '--url', 'http://127.0.0.1:4173'], {}],
    [[tunnelEntry], { AWIW_TUNNEL_AWIW_URL: 'https://private.invalid/?token=fixture-only-secret' }],
    [[tunnelEntry], { AWIW_TUNNEL_AWIW_URL: 'http://127.0.0.1:0' }],
    [[tunnelEntry], { AWIW_TUNNEL_AWIW_URL: 'http://127.0.0.1:4173/api/settings' }],
  ]) {
    const result = await runChild(args, env);
    assert.equal(result.code, 1); assert.equal(result.stdout, '');
    assert.match(result.stderr, /Cannot start the AWIW planning tunnel/);
    assert.doesNotMatch(result.stderr, /fixture-only-secret|private\.invalid|\/api\/settings/);
  }
});
