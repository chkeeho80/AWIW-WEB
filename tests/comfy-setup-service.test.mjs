import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createComfyService } from '../backend/comfy.mjs';

async function fixture(t, overrides = {}) {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-comfy-setup-service-'));
  const root = resolve(dataDir, 'selected-comfy'), calls = [];
  const inspection = { root, installationType: 'venv', version: 'test', python: { path: join(root, 'venv', 'python'), exists: true } };
  const service = await createComfyService({ dataDir,
    setupSystemInspector: async input => { calls.push(['system', input]); return { platform: 'test', gpus: [], issues: [{ code: 'gpu-unavailable' }] }; },
    setupInstallationInspector: async input => { calls.push(['inspect', input]); return inspection; }, ...overrides,
  });
  t.after(async () => { await service.close(); assert.ok(dataDir.startsWith(join(tmpdir(), 'awiw-comfy-setup-service-'))); await rm(dataDir, { recursive: true, force: true }); });
  return { root, dataDir, calls, inspection, call: (path, body, method = 'POST') => service.handle({ method, path: '/api/comfy' + path, body }) };
}

test('setup inspection and hardware scan never register or start an environment', async t => {
  const f = await fixture(t);
  assert.equal((await f.call('/setup/system', { path: f.dataDir })).data.platform, 'test');
  assert.equal((await f.call('/setup/inspect', { path: f.root })).data.root, f.root);
  assert.deepEqual((await f.call('/environments', {}, 'GET')).data.items, []);
  await assert.rejects(readFile(join(f.dataDir, 'comfy', 'state.json')), { code: 'ENOENT' });
  assert.deepEqual(f.calls.map(([kind]) => kind), ['system', 'inspect']);
});

test('registration rechecks files, uses the selected Python and loopback port, and survives reload', async t => {
  const f = await fixture(t);
  const item = (await f.call('/setup/register', { name: 'My Comfy', root: f.root, python: f.inspection.python.path, url: 'http://localhost:8191', setup: { root: 'untrusted' } })).data;
  assert.equal(item.root, f.root); assert.equal(item.python, f.inspection.python.path);
  assert.equal(item.url, 'http://127.0.0.1:8191/'); assert.equal(item.connection, 'unchecked');
  assert.equal(f.calls[0][0], 'inspect'); assert.equal(f.calls[0][1].path, f.root);
  const persisted = JSON.parse(await readFile(join(f.dataDir, 'comfy', 'state.json'), 'utf8'));
  assert.equal(persisted.environments.length, 1); assert.equal(persisted.environments[0].name, 'My Comfy');
  assert.deepEqual(persisted.jobs, []); assert.equal(persisted.environments[0].setup, undefined);
  await assert.rejects(f.call('/setup/register', { root: f.root }), error => error.statusCode === 409);
  const edited = (await f.call('/setup/register', { id: item.id, name: 'Renamed', root: f.root, port: 8192 })).data;
  assert.equal(edited.id, item.id); assert.equal(edited.url, 'http://127.0.0.1:8192/');
});

test('registration blocks unresolved Python, invalid ports and remote entry', async t => {
  const f = await fixture(t);
  for (const route of ['/setup/system', '/setup/inspect', '/setup/register']) await assert.rejects(f.call(route, null), error => error.statusCode === 400);
  f.inspection.python.exists = false;
  await assert.rejects(f.call('/setup/register', { root: f.root }), error => error.statusCode === 400);
  f.inspection.python.exists = true;
  for (const body of [{ port: 0 }, { port: 65536 }, { port: 1.5 }, { port: 'wrong' }, { url: 'broken' }, { url: 'https://remote.example:8188' }, { url: 'http://localhost:8188/prefix' }]) {
    await assert.rejects(f.call('/setup/register', { root: f.root, ...body }), error => error.statusCode === 400);
  }
  assert.deepEqual((await f.call('/environments', {}, 'GET')).data.items, []);
});

test('legacy automatic installation is unavailable through the public Comfy service', async t => {
  const f = await fixture(t);
  await assert.rejects(f.call('/environments/unused/review', { kind: 'install', target: join(f.dataDir, 'never-created') }), error => error.statusCode === 410 && /official installation guide/.test(error.message));
});
