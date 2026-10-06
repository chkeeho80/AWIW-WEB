import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, realpath, lstat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { createComfyNodePack } from '../backend/comfy-node-pack.mjs';
import { createComfyNodePackService } from '../backend/comfy-node-pack-service.mjs';
import { MCP_SCOPE_FLAGS } from '../mcp/scopes.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const entry = fileURLToPath(new URL('../mcp/stdio.mjs', import.meta.url));
const cwd = fileURLToPath(new URL('../', import.meta.url));
const environmentId = 'node-pack-environment', peerId = 'node-pack-peer';
const privateValue = 'node-pack-protocol-private-token', privatePrompt = 'my-private-story.txt';
const digest = value => createHash('sha256').update(value).digest('hex');
const publicOnly = value => assert.doesNotMatch(JSON.stringify(value), /node-pack-protocol-private-token|my-private-story|"(?:path|root|python|token|targetPath|backupPath|changedFiles|preservedFiles|reason|raw)":/);
const assertError = (reply, status) => { assert.equal(reply.isError, true); assert.equal(reply.structuredContent.error.status, status); publicOnly(reply); };

async function fixture(t) {
  const base = await realpath(await mkdtemp(join(tmpdir(), 'awiw-node-pack-protocol-'))), root = join(base, 'ComfyUI'), bundle = join(base, 'bundle');
  const target = join(root, 'custom_nodes', 'Anythingwhatiwant'), requests = [], activities = [];
  const put = async (path, data) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, data); };
  await put(join(root, 'main.py'), 'raise RuntimeError("must never execute ComfyUI")\n');
  await put(join(root, 'folder_paths.py'), 'raise RuntimeError("must never import ComfyUI")\n');
  const environments = [{ id: environmentId, root, python: process.execPath, token: '', url: 'http://127.0.0.1:8188/', name: 'Fixture' },
    { id: peerId, root, token: '', url: 'http://127.0.0.1:8189/', name: 'Same-root peer' }];
  let runtime = 'stopped', busy = false, contents, dropped = null;
  const setBundle = async version => {
    contents = { '__init__.py': '# bundled node entry; never execute\n',
      'contracts/awiw_contracts.json': JSON.stringify({ pack: { version, distribution: 'node-only' } }),
      'nodes/runtime.py': version === '1.0.0' ? '# old runtime\n' : '# updated runtime\n',
      [version === '1.0.0' ? 'nodes/obsolete.py' : 'nodes/new.py']: '# runtime file\n' };
    for (const [path, data] of Object.entries(contents)) await put(join(bundle, path), data);
    const manifest = { profile: 'node-only', manifest_version: 1, version, preserved_user_prompt_files: [],
      files: Object.entries(contents).map(([path, data]) => ({ path, bytes: Buffer.byteLength(data), sha256: digest(data) })) };
    await put(join(bundle, 'node-only-manifest.json'), JSON.stringify(manifest));
  };
  await setBundle('1.0.0');
  const service = createComfyNodePackService({ pack: createComfyNodePack({ bundleDir: bundle }),
    getEnvironment(id) { const found = environments.find(row => row.id === id); if (!found) throw Object.assign(new Error(privateValue), { statusCode: 404 }); return found; },
    getEnvironments: () => environments, probe: async () => runtime, runtimeActive: () => false, isBusy: () => busy,
    request: async () => ({ Anythingwhatiwant: { private: privateValue } }), onActivity: event => activities.push(event) });
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1'); let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    requests.push({ method: req.method, path: url.pathname, body });
    const send = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json',
      ...(status >= 400 ? { Connection: 'close' } : {}) }); res.end(JSON.stringify(value)); };
    try {
      const reply = await service.handle({ method: req.method, path: url.pathname, query: url.searchParams, body });
      if (!reply) return send({ error: privateValue }, 404);
      if (dropped && url.pathname.endsWith(dropped)) { dropped = null; res.destroy(); return; }
      send({ ...reply.data, path: base, token: privateValue, reason: privateValue, raw: { preservedFiles: [privatePrompt] } }, reply.status ?? 200);
    } catch (error) { send({ error: { message: privateValue, path: base, token: privateValue } }, error.statusCode ?? 500); }
  });
  await listenForFetch(server);
  t.after(async () => {
    server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await service.close();
    const child = relative(await realpath(tmpdir()), await realpath(base));
    assert.ok(child && !child.startsWith('..') && !isAbsolute(child)); await rm(base, { recursive: true, force: true });
  });
  return { root, target, base, requests, activities, put, setBundle, url: `http://127.0.0.1:${server.address().port}`,
    setRuntime(value) { runtime = value; }, setBusy(value) { busy = value; }, dropNext(suffix) { dropped = suffix; } };
}

async function connect(t, url, mode = 'legacy', flags = ['--allow-comfy-node-pack']) {
  const client = new Client({ name: 'awiw-node-pack-protocol-test', version: '1' }, { versionNegotiation: { mode } });
  const transport = new StdioClientTransport({ command: process.execPath, args: [entry, '--url', url, ...flags], cwd, stderr: 'pipe' });
  let stderr = ''; transport.stderr.on('data', chunk => { stderr += String(chunk); });
  t.after(async () => { await client.close(); assert.equal(stderr, ''); });
  await client.connect(transport);
  const call = (suffix, args = { environmentId }) => client.callTool({ name: 'awiw_comfy_node_pack_' + suffix, arguments: args });
  const data = async (suffix, args) => { const reply = await call(suffix, args); assert.notEqual(reply.isError, true, JSON.stringify(reply));
    publicOnly(reply); return reply.structuredContent.data; };
  return { client, call, data };
}

for (const [era, mode] of [['legacy', 'legacy'], ['modern', { pin: '2026-07-28' }]])
  test(`official ${era} SDK installs and updates a genuine temporary pack while preserving private prompts`, async t => {
    const f = await fixture(t), { client, call, data } = await connect(t, f.url, mode);
    assert.equal(client.getProtocolEra(), era); assert.equal(client.getServerVersion().version, '0.23.0');
    assert.equal((await client.listTools()).tools.length, 84); assert.equal(f.requests.length, 0);
    const missing = await data('status'); assert.equal(missing.state, 'missing'); assert.equal(missing.canInstall, true);
    const installed = await data('install'); assert.equal(installed.installedNow, true); assert.equal(installed.state, 'installed');
    assert.equal((await data('install')).installedNow, false);
    const privateFile = join(f.target, 'features', 'SystemPromptLibrary', 'prompts', privatePrompt);
    await f.put(privateFile, 'Private user story; retain exact bytes.'); await f.setBundle('1.0.1');
    const available = await data('status'); assert.equal(available.state, 'update-available'); assert.equal(available.canUpdate, true);
    const reviewed = await data('update_preview');
    assert.deepEqual([reviewed.fromVersion, reviewed.toVersion, reviewed.addedFileCount, reviewed.changedFileCount,
      reviewed.removedFileCount, reviewed.preservedUserPromptCount], ['1.0.0', '1.0.1', 1, 2, 1, 1]);
    assertError(await call('update_apply', { environmentId: peerId, reviewId: reviewed.reviewId }), 409);
    const applied = await data('update_apply', { environmentId, reviewId: reviewed.reviewId });
    assert.equal(applied.updatedNow, true); assert.equal(applied.backupAvailable, true); assert.equal(applied.previousVersion, '1.0.0');
    assert.equal(await readFile(privateFile, 'utf8'), 'Private user story; retain exact bytes.');
    assert.equal(await readFile(join(f.target, 'nodes', 'runtime.py'), 'utf8'), '# updated runtime\n');
    assertError(await call('update_apply', { environmentId, reviewId: reviewed.reviewId }), 409);
    const backupRoots = await readdir(join(f.root, '.awiw-node-backups')); assert.equal(backupRoots.length, 1);
    const backup = join(f.root, '.awiw-node-backups', backupRoots[0], 'Anythingwhatiwant');
    assert.equal(await readFile(join(backup, 'nodes', 'runtime.py'), 'utf8'), '# old runtime\n');
    assert.equal(await readFile(join(backup, 'features', 'SystemPromptLibrary', 'prompts', privatePrompt), 'utf8'), 'Private user story; retain exact bytes.');
    assert.equal(f.activities.length, 2); assert.equal((await data('status')).bundleVersion, '1.0.1');
    assert.match(await readFile(join(f.root, 'main.py'), 'utf8'), /must never execute/);
  });

test('official SDK discovery keeps AWIW pack writes separate from runtime and other Comfy maintenance scopes', async t => {
  const f = await fixture(t), defaults = await connect(t, f.url, 'legacy', []);
  const names = (await defaults.client.listTools()).tools.map(tool => tool.name);
  assert.equal(names.length, 81); assert.ok(names.includes('awiw_comfy_node_pack_status'));
  assert.equal(names.includes('awiw_comfy_node_pack_install'), false);
  const other = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS).filter(flag => flag !== '--allow-comfy-node-pack'));
  const otherNames = (await other.client.listTools()).tools.map(tool => tool.name);
  assert.equal(otherNames.length, 152); assert.equal(otherNames.includes('awiw_comfy_node_pack_update_apply'), false);
  const all = await connect(t, f.url, 'legacy', Object.keys(MCP_SCOPE_FLAGS));
  assert.equal((await all.client.listTools()).tools.length, 155); assert.equal(f.requests.length, 0); assert.equal(f.activities.length, 0);
});

test('official SDK rejects malformed identifiers and extra paths or commands before any HTTP request', async t => {
  const f = await fixture(t), { call } = await connect(t, f.url), reviewId = randomUUID();
  for (const [suffix, input] of [['status', { environmentId: '../other' }], ['install', { environmentId, path: f.root }],
    ['update_preview', { environmentId, command: privateValue }], ['update_apply', { environmentId, reviewId, root: f.root }],
    ['update_apply', { environmentId, reviewId: reviewId.toUpperCase() }], ['update_apply', { environmentId, reviewId: '../review' }]]) {
    const reply = await call(suffix, input); assert.equal(reply.isError, true); publicOnly(reply);
  }
  assert.equal(f.requests.length, 0); assert.equal(f.activities.length, 0);
});

test('runtime uncertainty, busy peers and edited installed files block genuine pack changes', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  f.setRuntime('unknown'); const unknown = await data('status'); assert.equal(unknown.runtime, 'unknown'); assert.equal(unknown.canInstall, false);
  assertError(await call('install'), 409); await assert.rejects(lstat(f.target), error => error.code === 'ENOENT');
  f.setRuntime('stopped'); f.setBusy(true); assertError(await call('install'), 409);
  f.setBusy(false); await data('install'); await f.setBundle('1.0.1');
  const review = await data('update_preview'); await f.put(join(f.target, 'nodes', 'runtime.py'), '# owner edited code\n');
  assertError(await call('update_apply', { environmentId, reviewId: review.reviewId }), 409);
  assert.equal(await readFile(join(f.target, 'nodes', 'runtime.py'), 'utf8'), '# owner edited code\n');
  assert.equal((await data('status')).state, 'existing');
  assert.equal(f.activities.length, 1); await assert.rejects(lstat(join(f.root, '.awiw-node-backups')), error => error.code === 'ENOENT');
});

test('a lost accepted install reply recovers by exact status without another installation or exposing raw server errors', async t => {
  const f = await fixture(t), { call, data } = await connect(t, f.url);
  f.dropNext('/install'); const lost = await call('install'); assert.equal(lost.isError, true); publicOnly(lost);
  assert.match(lost.structuredContent.error.message, /node_pack_status/);
  const recovered = await data('status'); assert.equal(recovered.state, 'installed'); assert.equal(recovered.bundleVersion, '1.0.0');
  assert.equal(f.requests.filter(row => row.path.endsWith('/install')).length, 1); assert.equal(f.activities.length, 1);
  assertError(await call('status', { environmentId: 'unknown-environment' }), 404);
});
