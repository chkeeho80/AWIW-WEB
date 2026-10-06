import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyRuntime } from '../backend/comfy-runtime.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'fixture', presetId = 'manual-preset';
const prefix = `/api/comfy/environments/${environmentId}/launch-options/mcp/presets`;
const privateValue = 'launcher-private-value';

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-launcher-protocol-')));
  const root = join(base, 'ComfyUI'), dir = join(base, 'state');
  const outputDirectory = join(base, 'output'), modelsDirectory = join(base, 'models');
  for (const path of [join(root, 'comfy'), dir, outputDirectory, modelsDirectory]) await mkdir(path, { recursive: true });
  await writeFile(join(root, 'main.py'), '# temporary installation\n');
  const flags = ['--normalvram', '--highvram', '--disable-dynamic-vram', '--lowvram', '--novram', '--cpu', '--gpu-only',
    '--enable-manager', '--disable-manager-ui', '--enable-manager-legacy-ui', '--use-sage-attention', '--use-flash-attention',
    '--use-pytorch-cross-attention', '--use-split-cross-attention', '--use-quad-cross-attention', '--use-ck-attention',
    '--disable-smart-memory', '--output-directory', '--models-directory', '--extra-model-paths-config', '--reserve-vram'];
  await writeFile(join(root, 'comfy', 'cli_args.py'), flags.map(flag => `parser.add_argument("${flag}")`).join('\n'));
  const yaml = join(base, 'extra.yaml'); await writeFile(yaml, 'models:\n  base_path: .\n');
  const config = { memory: 'normal_vram', manager: 'disabled', attention: 'automatic', disableSmartMemory: false,
    outputDirectory, modelsDirectory, extraModelPathsConfigs: [yaml], advancedArguments: '--reserve-vram 0.25', customLegacyField: privateValue };
  await writeFile(join(dir, 'runtime.json'), JSON.stringify({ environments: { [environmentId]: {
    selectedPresetId: presetId, defaultPresetId: 'default', presets: [{ id: presetId, name: 'Manual preset', config, updatedAt: '2026-10-01T00:00:00Z' }],
  } }, runs: [] }));
  const environment = { id: environmentId, name: 'Temporary Launcher', root, python: process.execPath, url: 'http://127.0.0.1:1/' };
  const options = { dir, getEnv: id => id === environmentId ? environment : undefined,
    spawnProcess() { assert.fail('Preset configuration cannot spawn a process'); } };
  let service = await createComfyRuntime(options), dropSave = false;
  const requests = [];
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method: req.method, path: url.pathname, body });
    const send = (data, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json', ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(data)); };
    try {
      const reply = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!reply) return send({ error: privateValue }, 404);
      if (dropSave && url.pathname === prefix + '/save') { dropSave = false; res.destroy(); return; }
      send(reply.data, reply.status ?? 200);
    } catch (error) { send({ error: { message: privateValue, root } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const target = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(target && !target.startsWith('..') && !isAbsolute(target)); await rm(base, { recursive: true, force: true });
  });
  return { base, dir, config, requests, url: `http://127.0.0.1:${server.address().port}`,
    dropNextSave() { dropSave = true; }, async restart() { await service.close(); service = await createComfyRuntime(options); },
    async stored() { return JSON.parse(await readFile(join(dir, 'runtime.json'), 'utf8')); } };
}

async function connect(t, url, mode = 'legacy', flags = ['--allow-launcher-presets']) {
  const client = new Client({ name: 'awiw-launcher-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  transport.stderr.on('data', () => {}); t.after(() => client.close()); await client.connect(transport);
  const call = (name, args = {}) => client.callTool({ name: `awiw_runtime_preset_${name}`, arguments: { environmentId, ...args } });
  const data = async (name, args = {}) => { const reply = await call(name, args); assert.notEqual(reply.isError, true, JSON.stringify(reply)); assertPublic(reply); return reply.structuredContent.data; };
  return { client, call, data };
}
function assertPublic(value) { assert.doesNotMatch(JSON.stringify(value), /launcher-private-value|"(?:root|python|command|args|config|path|advancedArguments)"\s*:\s*(?:"|\[|\{)/); }
function assertError(reply, status) { assert.equal(reply.isError, true); assert.equal(reply.structuredContent.error.status, status); assertPublic(reply); }

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]]) test(`official ${era} SDK edits real Launcher presets while retaining manual fields and generation history`, async t => {
  const f = await fixture(t), { client, call, data } = await connect(t, f.url, mode);
  assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
  assert.equal((await client.listTools()).tools.length, 85); assert.equal(f.requests.length, 0);
  const initial = await data('get', { presetId }); assert.equal(initial.settings.memory, 'normal_vram');
  assert.equal(initial.retained.extraModelPathsConfigCount, 1);
  const preview = await data('preview', { presetId, expectedRevision: initial.revision, settings: { memory: 'high_vram', disableSmartMemory: true } });
  assert.equal(preview.valid, true); assert.equal(preview.revision, initial.revision);
  assert.deepEqual((await f.stored()).environments[environmentId].presets[0].config, f.config);
  const requestId = randomUUID();
  const created = await data('save', { mode: 'create', basePresetId: presetId, expectedRevision: initial.revision, requestId,
    name: 'Copied configuration', settings: { memory: 'high_vram' } });
  assert.equal(created.presetId, requestId); assert.equal(created.selected, true);
  const storedConfig = (await f.stored()).environments[environmentId].presets.find(item => item.id === requestId).config;
  assert.deepEqual({ ...storedConfig, memory: f.config.memory }, { ...f.config, previewMethod: 'default' });
  assertError(await call('select', { presetId, expectedRevision: initial.revision }), 409);
  const builtin = await data('get', { presetId: 'default' });
  const selected = await data('select', { presetId: 'default', expectedRevision: builtin.revision }); assert.equal(selected.selected, true);
  const copy = await data('get', { presetId: requestId });
  const defaulted = await data('default', { presetId: requestId, expectedRevision: copy.revision }); assert.equal(defaulted.default, true); assert.equal(defaulted.selected, true);
  const removed = await data('delete', { presetId: requestId, expectedRevision: defaulted.revision });
  assert.equal(removed.deleted, true); assert.equal(removed.selectedPresetId, 'default'); assert.equal(removed.defaultPresetId, 'default');
  assertError(await call('get', { presetId: requestId }), 404);
  await f.restart(); const retained = await data('get', { presetId }); assert.equal(retained.settings.memory, 'normal_vram');
  assert.deepEqual((await f.stored()).runs, []);
});

test('default reads, independent preset write and full scope discovery do not contact or start the application', async t => {
  const f = await fixture(t), first = await connect(t, f.url, 'legacy', []);
  const names = (await first.client.listTools()).tools.map(tool => tool.name); assert.equal(names.length, 81);
  assert.ok(names.includes('awiw_runtime_preset_get')); assert.ok(names.includes('awiw_runtime_preset_preview'));
  assert.equal(names.includes('awiw_runtime_preset_save'), false); assert.equal(f.requests.length, 0);
  const processOnly = await connect(t, f.url, 'legacy', ['--allow-runtime-control']);
  assert.equal((await processOnly.client.listTools()).tools.some(tool => tool.name === 'awiw_runtime_preset_save'), false);
  const all = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS)); assert.equal((await all.client.listTools()).tools.length, 155);
  assert.equal(f.requests.length, 0);
});

test('a lost creation reply is recovered by the stable preset ID after owner restart, without creating a second preset', async t => {
  const f = await fixture(t), { data, call } = await connect(t, f.url);
  const base = await data('get', { presetId }), requestId = randomUUID();
  const input = { mode: 'create', basePresetId: presetId, expectedRevision: base.revision, requestId, name: 'Recoverable preset', settings: { manager: 'background' } };
  f.dropNextSave(); const lost = await call('save', input); assert.equal(lost.isError, true); assertPublic(lost);
  assert.match(lost.structuredContent.error.message, /original requestId/);
  await f.restart(); const accepted = await data('get', { presetId: requestId }); assert.equal(accepted.settings.manager, 'background');
  const replay = await call('save', input); assertError(replay, 409);
  const rows = (await f.stored()).environments[environmentId].presets;
  assert.equal(rows.length, 2); assert.equal(rows.filter(row => row.id === requestId).length, 1);
});

test('raw arguments, paths, mixed create/update fields and malformed revisions are rejected before HTTP', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), revision = 'a'.repeat(64);
  const invalid = [
    ['preview', { presetId, expectedRevision: revision, settings: { advancedArguments: '--execute anything' } }],
    ['save', { mode: 'update', presetId, expectedRevision: revision, name: 'Name', settings: { outputDirectory: f.base } }],
    ['save', { mode: 'create', presetId, basePresetId: presetId, expectedRevision: revision, requestId: randomUUID(), name: 'Name', settings: {} }],
    ['select', { presetId, expectedRevision: revision.toUpperCase() }],
    ['delete', { presetId: '../default', expectedRevision: revision }],
  ];
  for (const [name, args] of invalid) assert.equal((await call(name, args)).isError, true);
  assert.equal(f.requests.length, 0);
});
