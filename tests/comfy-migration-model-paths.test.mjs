import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { createMigratedComfyModelPathConfig } from '../backend/comfy-migration-model-paths.mjs';
import { describeModelPathConfig } from '../backend/comfy-model-paths.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-migrated-model-paths-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = async name => { const path = join(root, name); await mkdir(path, { recursive: true }); return path; };
  return { root, folder, managedDirectory: join(root, 'awiw', 'launch-configs') };
}

test('reviewed category folders produce deterministic quoted YAML without touching weights or external settings', async t => {
  const f = await fixture(t), loras = await f.folder("한국 Assets #1's/loras"), clip = await f.folder('models/clip');
  const weight = join(loras, 'test.safetensors'), externalConfig = join(f.root, 'external.yaml');
  await writeFile(weight, 'original model bytes'); await writeFile(externalConfig, 'original settings');
  const sources = [{ id: 'one', path: loras, category: 'loras' }, { id: 'two', path: clip, category: 'clip' }, { id: 'one', path: loras, category: 'loras' }];
  const result = await createMigratedComfyModelPathConfig({ managedDirectory: f.managedDirectory, sources });
  assert.ok(!relative(f.managedDirectory, result.configPath).startsWith('..'));
  assert.equal(result.reused, false); assert.equal(result.folders.length, 2);
  const parsed = await describeModelPathConfig(result.configPath);
  assert.equal(parsed.parsed, true); assert.deepEqual(parsed.categories, ['loras', 'text_encoders']);
  assert.deepEqual(parsed.folders.sort(), [loras, clip].sort());
  const second = await createMigratedComfyModelPathConfig({ managedDirectory: f.managedDirectory, sources: sources.reverse() });
  assert.equal(second.configPath, result.configPath); assert.equal(second.reused, true);
  assert.equal(await readFile(weight, 'utf8'), 'original model bytes'); assert.equal(await readFile(externalConfig, 'utf8'), 'original settings');
  assert.deepEqual(await readdir(f.managedDirectory), [result.configPath.split(/[\\/]/).at(-1)]);
});

test('exclusive YAML publication accepts concurrent identical requests and preserves conflicting edits', async t => {
  const f = await fixture(t), path = await f.folder('loras'), request = { managedDirectory: f.managedDirectory, sources: [{ path, category: 'loras' }] };
  const results = await Promise.all([createMigratedComfyModelPathConfig(request), createMigratedComfyModelPathConfig(request)]);
  assert.equal(results[0].configPath, results[1].configPath); assert.equal(results.filter(row => row.reused).length, 1);
  await writeFile(results[0].configPath, 'user-edited configuration');
  await assert.rejects(createMigratedComfyModelPathConfig(request), /changed.*preserved/);
  assert.equal(await readFile(results[0].configPath, 'utf8'), 'user-edited configuration');
  assert.equal((await readdir(f.managedDirectory)).length, 1);
});

test('unreviewed categories, linked folders and relative paths cannot silently become model mappings', async t => {
  const f = await fixture(t), path = await f.folder('source');
  await assert.rejects(createMigratedComfyModelPathConfig({ managedDirectory: f.managedDirectory, sources: [{ path, category: 'base_path' }] }), /No imported model/);
  await assert.rejects(createMigratedComfyModelPathConfig({ managedDirectory: f.managedDirectory, sources: [{ path: 'relative', category: 'loras' }] }), /absolute path/);
  const linked = join(f.root, 'linked'); await symlink(path, linked, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createMigratedComfyModelPathConfig({ managedDirectory: f.managedDirectory, sources: [{ path: linked, category: 'loras' }] }), /linked or redirected/);
  const managedLink = join(f.root, 'managed-link'); await symlink(path, managedLink, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(createMigratedComfyModelPathConfig({ managedDirectory: join(managedLink, 'yaml'), sources: [{ path, category: 'loras' }] }), /linked or redirected/);
  assert.deepEqual(await readdir(path), []);
});
