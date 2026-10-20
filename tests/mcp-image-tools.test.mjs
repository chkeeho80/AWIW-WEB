import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { createImageTools } from '../mcp/image-tools.mjs';
import { createAwiwTools } from '../mcp/tools.mjs';
import { createAwiwMcpServer } from '../mcp/server.mjs';
import { parseMcpArgs } from '../mcp/cli.mjs';
import { MCP_SCOPE_FLAGS, MCP_SCOPE_NAMES } from '../mcp/scopes.mjs';
import { IMAGE_CREATE_PROFILE as profile, IMAGE_CREATE_TOOLS as names, IMAGE_CREATE_MUTATION_TOOLS,
  PLANNING_READONLY_PROFILE, PLANNING_READONLY_TOOLS, selectMcpProfileTools } from '../mcp/profiles.mjs';

const requestId = '11000000-0000-4000-8000-000000000001';
const cwd = fileURLToPath(new URL('../', import.meta.url));
const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const tunnelEntry = fileURLToPath(new URL('../mcp/tunnel-stdio.mjs', import.meta.url));
const input = { environmentId: 'fixture-env', requestId, settings: { recipeId: 'fixture-image', prompt: 'A cat reading in a sunny bookstore.', width: 512, height: 512,
  modelName: 'fixture/model.safetensors', generation: { seed: 1, steps: 4, cfg: 1, sampler: 'euler', scheduler: 'simple' } }, name: 'MCP fixture' };
const catalog = { environment: { id: 'fixture-env', name: 'Fixture', connection: 'connected', url: 'http://private.invalid', credential: 'private-secret', system: { argv: ['C:/private/main.py'] } },
  recipes: [{ id: 'fixture-image', name: 'Fixture image', available: true, defaultReady: true, manualReady: true, setupRequired: false, reasonCode: '',
    defaults: { width: 512, height: 512, steps: 4, cfg: 1, seed: 0, sampler: 'euler', scheduler: 'simple', privatePath: 'C:/private/defaults' },
    modelFields: { modelName: { kind: 'diffusion_model', selected: 'fixture/model.safetensors', choices: ['fixture/model.safetensors', 'C:/private/model.safetensors', '/private/model', '../private/model'], path: 'C:/private/model' } },
    defaultOutputSubfolder: 'private-output', processing: { upscale: { path: 'C:/private/upscale' } }, components: [{ kind: 'model', name: 'fixture/model.safetensors', status: 'ready', candidates: ['C:/private'] }] }],
  options: { samplers: ['euler'], schedulers: ['simple'], output: { root: 'C:/private/output' } } };
const receipt = { environmentId: 'hostile-env', requestId: 'hostile-request', promptId: 'fixture-prompt', status: 'complete', recipeId: 'fixture-image', settings: { ...input.settings, output: { path: 'C:/private/output' }, graph: { private: true } },
  outputs: [{ index: 0, kind: 'images', filename: 'fixture.png', url: 'https://private.invalid/token' }, { index: 1, kind: 'audio', filename: 'voice.wav' }],
  graph: { private: true }, rawError: 'private-secret', path: 'C:/private/output',
  asset: { assetId: 'image_fixture', sourceId: 'source_fixture', fileIndex: 0, url: 'https://private.invalid/asset', path: 'C:/private/saved.png' } };

test('image profile is exact, separately enabled and rejects every broader change scope', () => {
  assert.deepEqual(parseMcpArgs(['--profile', profile]), { profile });
  assert.equal(createAwiwTools({}).length, 81);
  assert.equal(createAwiwTools({}, Object.fromEntries(MCP_SCOPE_NAMES.map(name => [name, true]))).length, 155);
  const tools = createAwiwTools({}, { profile });
  assert.equal(tools.length, 85);
  assert.deepEqual(selectMcpProfileTools(tools, profile).map(tool => tool.name).sort(), [...names].sort());
  assert.deepEqual(selectMcpProfileTools(tools, PLANNING_READONLY_PROFILE).map(tool => tool.name).sort(), [...PLANNING_READONLY_TOOLS].sort());
  assert.throws(() => selectMcpProfileTools(createAwiwTools({}), profile));
  for (const [flag, scope] of Object.entries(MCP_SCOPE_FLAGS)) {
    assert.throws(() => parseMcpArgs(['--profile', profile, flag]));
    assert.throws(() => createAwiwMcpServer({ http: {}, profile, [scope]: true }));
  }
  for (const name of names) {
    const selected = selectMcpProfileTools(tools, profile);
    assert.throws(() => selectMcpProfileTools(selected.filter(tool => tool.name !== name), profile));
    assert.throws(() => selectMcpProfileTools([...selected, selected.find(tool => tool.name === name)], profile));
    assert.throws(() => selectMcpProfileTools(selected.map(tool => tool.name === name
      ? { ...tool, annotations: { ...tool.annotations, readOnlyHint: IMAGE_CREATE_MUTATION_TOOLS.includes(name) } } : tool), profile));
  }
});

test('image tools map only the fixed catalog, bounded recipe generation, exact job and save routes', async () => {
  const requests = [], controller = new AbortController();
  const tools = createImageTools({ request: async (request, options) => { requests.push({ request, options }); return request.path.endsWith('/catalog') ? catalog : receipt; } });
  const byName = name => tools.find(tool => tool.name === name);
  const listed = await byName('awiw_image_catalog').execute({ environmentId: input.environmentId });
  assert.equal(listed.recipes[0].available, true);
  assert.deepEqual(listed.recipes[0].modelFields.modelName.choices, ['fixture/model.safetensors']);
  assert.deepEqual(listed.options, { samplers: ['euler'], schedulers: ['simple'] });
  assert.doesNotMatch(JSON.stringify(listed), /private|credential|system|processing|defaultOutput/);
  const generated = await byName('awiw_image_generate').execute(input, { signal: controller.signal });
  assert.deepEqual(requests[1], { request: { method: 'POST', path: '/api/comfy/environments/fixture-env/mcp-image/generate', body: { requestId, settings: input.settings, name: 'MCP fixture' } }, options: { signal: controller.signal } });
  assert.equal(generated.requestId, requestId); assert.equal(generated.environmentId, input.environmentId);
  assert.deepEqual(generated.outputs, [{ index: 0, kind: 'images', filename: 'fixture.png', url: '/api/comfy/environments/fixture-env/output?promptId=fixture-prompt&index=0' }]);
  assert.deepEqual(generated.asset, { assetId: 'image_fixture', sourceId: 'source_fixture', fileIndex: 0, url: '#assets/images?asset=image_fixture' });
  assert.doesNotMatch(JSON.stringify(generated), /private|graph|rawError|hostile/);
  await byName('awiw_image_job_get').execute({ environmentId: input.environmentId, requestId });
  assert.deepEqual(requests[2].request, { path: `/api/comfy/environments/fixture-env/mcp-image/jobs/${requestId}` });
  await byName('awiw_image_save').execute({ environmentId: input.environmentId, requestId, fileIndex: 0 });
  assert.deepEqual(requests[3].request, { method: 'POST', path: '/api/comfy/environments/fixture-env/mcp-image/save', body: { requestId, fileIndex: 0 } });
});

test('image schema rejects graph, paths, extras and resource expansion before reaching HTTP', async () => {
  let requests = 0;
  const tools = createImageTools({ request: async () => { requests++; return receipt; } });
  const generate = tools.find(tool => tool.name === 'awiw_image_generate');
  for (const value of [
    { ...input, workflow: {} }, { ...input, output: {} }, { ...input, executionBinding: {} },
    { ...input, requestId: requestId.toUpperCase().replace('11000000', 'AA000000') }, { ...input, requestId: 'not-a-uuid' },
    { ...input, settings: { ...input.settings, output: {} } }, { ...input, settings: { ...input.settings, loras: [] } },
    { ...input, settings: { ...input.settings, includeRefiner: true } }, { ...input, settings: { ...input.settings, includeUpscale: true } },
    { ...input, settings: { ...input.settings, modelName: 'C:/private/model' } }, { ...input, settings: { ...input.settings, clipName1: '../private/model' } },
    ...[0, 255, 513, 2056].map(width => ({ ...input, settings: { ...input.settings, width } })),
    ...[{ steps: 101 }, { cfg: 31 }, { seed: -1 }, { batch_size: 2 }].map(generation => ({ ...input, settings: { ...input.settings, generation } })),
  ]) await assert.rejects(generate.execute(value));
  for (const tool of tools) {
    const valid = tool.name === 'awiw_image_catalog' ? { environmentId: input.environmentId }
      : tool.name === 'awiw_image_generate' ? input : { environmentId: input.environmentId, requestId, ...(tool.name === 'awiw_image_save' ? { fileIndex: 0 } : {}) };
    await assert.rejects(tool.execute({ ...valid, path: 'C:/private' }));
  }
  assert.equal(requests, 0);
});

test('actual dotted recipe IDs and empty unused model selectors remain valid', async () => {
  const requests = [];
  const generate = createImageTools({ request: async request => { requests.push(request); return receipt; } }).find(tool => tool.name === 'awiw_image_generate');
  await generate.execute({ ...input, settings: { ...input.settings, recipeId: 'qwen-image-2.1', clipName2: '' } });
  assert.equal(requests[0].body.settings.recipeId, 'qwen-image-2.1');
  assert.equal(requests[0].body.settings.clipName2, '');
});

async function fixture(t) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const chunk of req) raw += chunk;
    const path = new URL(req.url, 'http://127.0.0.1').pathname;
    requests.push({ method: req.method, path, body: raw ? JSON.parse(raw) : undefined, headers: { ...req.headers } });
    const answer = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (path === '/api/mcp/audit') return answer(202, { recorded: true });
    if (path.endsWith('/mcp-image/catalog')) return answer(200, catalog);
    if (path.endsWith('/mcp-image/generate') && JSON.parse(raw).settings.prompt === 'fixture-error') return answer(504, { message: 'sk-private-provider-secret C:/private/file' });
    if (path.includes('/mcp-image/')) return answer(req.method === 'POST' ? 202 : 200, receipt);
    answer(404, {});
  });
  await listenForFetch(server);
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  return { requests, url: `http://127.0.0.1:${server.address().port}` };
}

function assertImageAudit(requests, tunnel) {
  const audit = requests.filter(request => request.path === '/api/mcp/audit');
  const expectedNames = ['awiw_image_catalog', 'awiw_image_generate', 'awiw_image_job_get', 'awiw_image_save', 'awiw_image_generate'];
  assert.equal(audit.length, tunnel ? expectedNames.length * 2 : 0);
  if (!tunnel) return;
  const ids = new Set();
  for (let index = 0; index < expectedNames.length; index++) {
    const pair = audit.slice(index * 2, index * 2 + 2), failed = index === expectedNames.length - 1;
    assert.deepEqual(pair.map(request => request.body.phase), ['started', failed ? 'failed' : 'completed']);
    assert.equal(pair[0].body.id, pair[1].body.id);
    assert.equal(ids.has(pair[0].body.id), false, 'Each invocation has a unique audit identity');
    ids.add(pair[0].body.id);
    for (const request of pair) {
      assert.equal(request.method, 'POST');
      assert.equal(request.headers['x-awiw-request'], '1');
      assert.equal(request.headers.authorization, undefined);
      assert.equal(request.headers.cookie, undefined);
      assert.deepEqual(Object.keys(request.body).sort(), ['actor', 'at', 'id', 'phase', ...(request.body.phase === 'failed' ? ['statusCode'] : []), 'toolName']);
      assert.match(request.body.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
      assert.equal(new Date(request.body.at).toISOString(), request.body.at);
      assert.equal(request.body.toolName, expectedNames[index]);
      assert.deepEqual(request.body.actor, { version: 1, kind: 'managed-tunnel', provider: 'chatgpt', approvalMetadata: 'managed-client', humanConfirmationVerified: false });
      if (request.body.phase === 'failed') assert.equal(request.body.statusCode, 504);
    }
  }
  assert.doesNotMatch(JSON.stringify(audit), /fixture-env|fixture-error|sunny bookstore|private|fixture-only-secret|OPENAI_API_KEY|11000000-0000-4000-8000-000000000001/);
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) {
  test(`real ${era} SDK image profile exposes only eleven tools on STDIO and owner-selected tunnel`, { timeout: 30000 }, async t => {
    const f = await fixture(t);
    for (const tunnel of [false, true]) {
      const client = new Client({ name: 'image-fixture', version: '1' }, { versionNegotiation: { mode } });
      const transport = new StdioClientTransport({ command: process.execPath, cwd, stderr: 'pipe',
        args: tunnel ? [tunnelEntry] : [entry, '--url', f.url, '--profile', profile],
        ...(tunnel ? { env: { AWIW_TUNNEL_AWIW_URL: f.url, AWIW_TUNNEL_PROFILE: profile, OPENAI_API_KEY: 'fixture-only-secret' } } : {}),
      });
      let stderr = ''; transport.stderr.on('data', data => { stderr += data; });
      try {
        const before = f.requests.length;
        await client.connect(transport);
        const catalog = await client.listTools();
        assert.equal(client.getProtocolEra(), era);
        assert.deepEqual(catalog.tools.map(tool => tool.name).sort(), [...names].sort());
        assert.equal(f.requests.length, before, 'registration never calls the owner');
        assert.match(client.getInstructions(), /awiw_image_catalog/);
        assert.doesNotMatch(client.getInstructions(), /Only seven read\/check tools/);
        for (const [name, args] of [
          ['awiw_image_catalog', { environmentId: input.environmentId }], ['awiw_image_generate', input],
          ['awiw_image_job_get', { environmentId: input.environmentId, requestId }],
          ['awiw_image_save', { environmentId: input.environmentId, requestId, fileIndex: 0 }],
        ]) {
          const result = await client.callTool({ name, arguments: args });
          assert.notEqual(result.isError, true, JSON.stringify(result));
          assert.doesNotMatch(JSON.stringify(result), /private|graph|rawError|hostile/);
        }
        const count = f.requests.length;
        for (const name of ['awiw_workflow_submit', 'awiw_job_cancel', 'awiw_runtime_start', 'awiw_settings_read', 'awiw_model_hub_download_start']) {
          const result = await client.callTool({ name, arguments: {} }).catch(() => ({ isError: true }));
          assert.equal(result.isError, true);
        }
        assert.equal(f.requests.length, count);
        const failure = await client.callTool({ name: 'awiw_image_generate', arguments: { ...input, settings: { ...input.settings, prompt: 'fixture-error' } } });
        assert.equal(failure.isError, true);
        assert.match(failure.structuredContent.error.message, /awiw_image_job_get.*original.*requestId/);
        assert.doesNotMatch(JSON.stringify(failure), /private-provider|C:\/private/);
        const requests = f.requests.slice(before), feature = requests.filter(request => request.path !== '/api/mcp/audit');
        assert.deepEqual(feature.map(({ method, path, body }) => ({ method, path, body })), [
          { method: 'GET', path: '/api/comfy/environments/fixture-env/mcp-image/catalog', body: undefined },
          { method: 'POST', path: '/api/comfy/environments/fixture-env/mcp-image/generate', body: { requestId, settings: input.settings, name: input.name } },
          { method: 'GET', path: `/api/comfy/environments/fixture-env/mcp-image/jobs/${requestId}`, body: undefined },
          { method: 'POST', path: '/api/comfy/environments/fixture-env/mcp-image/save', body: { requestId, fileIndex: 0 } },
          { method: 'POST', path: '/api/comfy/environments/fixture-env/mcp-image/generate', body: { requestId, settings: { ...input.settings, prompt: 'fixture-error' }, name: input.name } },
        ]);
        assert.deepEqual(requests.map(request => request.path), feature.flatMap(request => tunnel
          ? ['/api/mcp/audit', request.path, '/api/mcp/audit'] : [request.path]));
        assertImageAudit(requests, tunnel);
        assert.equal(stderr, '');
      } finally { await client.close(); }
    }
  });
}

test('managed tunnel rejects unsupported owner profiles and all caller arguments before HTTP', { timeout: 10000 }, async () => {
  for (const [args, selected] of [[[tunnelEntry], 'all'], [[tunnelEntry], 'image-create --allow-execution'], [[tunnelEntry, '--profile', profile], profile]]) {
    const result = await new Promise((resolve, reject) => {
      const safeEnv = Object.fromEntries(Object.entries(process.env).filter(([name]) => ['PATH', 'SYSTEMROOT', 'WINDIR', 'TEMP', 'TMP', 'PATHEXT'].includes(name.toUpperCase())));
      const child = spawn(process.execPath, args, { cwd, env: { ...safeEnv, AWIW_TUNNEL_PROFILE: selected }, stdio: ['pipe', 'pipe', 'pipe'] });
      let stdout = '', stderr = '';
      child.stdout.on('data', data => { stdout += data; }); child.stderr.on('data', data => { stderr += data; });
      child.once('error', reject); child.once('close', code => resolve({ code, stdout, stderr })); child.stdin.end();
    });
    assert.equal(result.code, 1); assert.equal(result.stdout, '');
    assert.match(result.stderr, /Cannot start the AWIW planning tunnel/);
    assert.doesNotMatch(result.stderr, /allow-execution|image-create/);
  }
});
