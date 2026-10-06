import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { discoverManagedComfyModelPaths } from '../backend/comfy-managed-model-paths.mjs';
import { describeModelPathConfig } from '../backend/comfy-model-paths.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-managed-model-paths-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const folder = async name => { const path = join(root, name); await mkdir(path, { recursive: true }); return path; };
  return { root, folder };
}

test('managed setup references conventional registered category roots without reading or copying weights', async t => {
  const f = await fixture(t), parent = await f.folder('Assets models');
  for (const name of ['checkpoints', 'diffusion_models', 'loras']) await mkdir(join(parent, name));
  const flat = await f.folder('unclassified'), nested = await f.folder('ComfyUI/models/vae');
  const weight = join(parent, 'loras', 'untouched.safetensors'); await writeFile(weight, 'original model');
  const before = await readdir(parent);
  const result = await discoverManagedComfyModelPaths({ sources: [
    { id: 'models', path: parent }, { id: 'flat', path: flat }, { id: 'comfy', path: join(f.root, 'ComfyUI') },
  ] });
  assert.deepEqual(result.folders.map(folder => folder.role).sort(), ['checkpoints', 'diffusion_models', 'loras', 'vae']);
  assert.ok(result.folders.some(folder => folder.path === nested));
  assert.ok(result.skipped.some(folder => folder.path === flat));
  assert.equal(await readFile(weight, 'utf8'), 'original model');
  assert.deepEqual(await readdir(parent), before);
  assert.equal(result.digest, createHash('sha256').update(result.content).digest('hex'));
  assert.match(result.content, /^# AWIW managed model paths v1\n/);
});

test('component roots preserve conventional subroles and only unique generic kinds receive a canonical role', async t => {
  const f = await fixture(t), source = await f.folder('components');
  const kinds = [
    ['patch weights', 'model-patch'], ['vision weights', 'clip-vision'], ['control weights', 'controlnet'], ['word weights', 'embedding'],
    ['vae_approx', 'vae'], ['clip', 'text-encoder'], ['latent_upscale_models', 'upscaler'], ['ipadapter', 'adapter'],
    ['unknown vae', 'vae'], ['unknown encoder', 'text-encoder'], ['unknown upscale', 'upscaler'], ['unknown adapter', 'adapter'],
  ];
  const componentRoots = [];
  for (const [name, kind] of kinds) componentRoots.push({ sourceId: 'components', path: await f.folder('components/' + name), kind });
  const result = await discoverManagedComfyModelPaths({ sources: [{ id: 'components', path: source, sourceKind: 'components' }], componentRoots });
  assert.deepEqual(result.folders.map(folder => folder.role).sort(), ['clip_vision', 'controlnet', 'embeddings', 'ipadapter', 'latent_upscale_models', 'model_patches', 'text_encoders', 'vae_approx']);
  for (const name of ['unknown vae', 'unknown encoder', 'unknown upscale', 'unknown adapter']) {
    const path = join(source, name); assert.ok(!result.folders.some(folder => folder.path === path));
    assert.ok(result.skipped.some(folder => folder.path === path));
  }
});

test('AWIW download category folder names reuse their explicit checkpoint, diffusion and LoRA roles', async t => {
  const f = await fixture(t), source = await f.folder('Assets download folder');
  for (const name of ['Checkpoints', 'Diffusion', 'LoRA', 'Other']) await f.folder('Assets download folder/' + name);
  const result = await discoverManagedComfyModelPaths({ sources: [{ id: 'downloads', path: source }] });
  assert.deepEqual(result.folders.map(folder => folder.role).sort(), ['checkpoints', 'diffusion_models', 'loras']);
  assert.ok(!result.folders.some(folder => folder.path === join(source, 'Other')));
});

test('only available registered model sources and contained typed roots enter the YAML', async t => {
  const f = await fixture(t), source = await f.folder('registered'), outside = await f.folder('outside'), gallery = await f.folder('gallery/checkpoints');
  const result = await discoverManagedComfyModelPaths({ sources: [
    { id: 'models', path: source }, { id: 'gallery', path: gallery, sourceKind: 'gallery' },
    { id: 'missing', path: join(f.root, 'missing') }, { id: 'relative', path: 'loras' }, { id: 'newline', path: source + '\nloras' },
  ], componentRoots: [{ sourceId: 'models', path: outside, kind: 'controlnet' }, { sourceId: 'absent', path: gallery, kind: 'controlnet' }] });
  assert.deepEqual(result.folders, []);
  assert.equal(result.content, '');
  assert.ok(result.skipped.some(folder => folder.path === outside));
  assert.ok(result.skipped.some(folder => folder.path.includes('\n')));
});

test('linked category directories and linked ancestors are excluded from managed reuse', async t => {
  const f = await fixture(t), source = await f.folder('models'), target = await f.folder('external');
  await symlink(target, join(source, 'loras'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = await discoverManagedComfyModelPaths({ sources: [{ id: 'models', path: source }, { id: 'linked', path: join(source, 'loras') }] });
  assert.equal(result.folders.length, 0);
  assert.ok(result.skipped.some(folder => folder.path === join(source, 'loras')));
});

test('YAML quoting, aliases, duplicate scoped sources and ordering round-trip deterministically', async t => {
  const f = await fixture(t), source = await f.folder("한국 Assets #1's"), loras = await f.folder("한국 Assets #1's/loras"), unet = await f.folder("한국 Assets #1's/unet");
  const sources = [{ id: 'models', path: source }, { id: 'models', path: source }];
  const result = await discoverManagedComfyModelPaths({ sources });
  assert.deepEqual(result.folders.map(folder => folder.path).sort(), [loras, unet].sort());
  assert.deepEqual(result.folders.map(folder => folder.role).sort(), ['diffusion_models', 'loras']);
  assert.deepEqual(await discoverManagedComfyModelPaths({ sources: [...sources].reverse() }), result);
  const config = join(f.root, 'extra_model_paths.yaml'); await writeFile(config, result.content);
  const parsed = await describeModelPathConfig(config);
  assert.equal(parsed.parsed, true);
  assert.deepEqual(parsed.folders.sort(), [loras, unet].sort());
  assert.deepEqual(parsed.categories, ['diffusion_models', 'loras']);
});

test('a conflicting component type does not silently reuse the folder as a different loader role', async t => {
  const f = await fixture(t), path = await f.folder('controlnet');
  const result = await discoverManagedComfyModelPaths({ sources: [{ id: 'models', path }], componentRoots: [{ sourceId: 'models', path, kind: 'model-patch' }] });
  assert.deepEqual(result.folders, []);
  assert.ok(result.skipped.some(folder => /conflicts/.test(folder.reason)));
});
