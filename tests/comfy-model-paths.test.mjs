import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createComfyModelPathConfig, describeModelPathConfig, inspectComfyModelPaths } from '../backend/comfy-model-paths.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-model-paths-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const env = { root: join(root, 'ComfyUI') }, folder = join(root, '추가 models #1'), managedDirectory = join(root, 'awiw', 'launch-configs');
  await mkdir(join(env.root, 'models'), { recursive: true });
  await mkdir(folder);
  const create = selected => createComfyModelPathConfig(env, selected || folder, { managedDirectory });
  return { root, env, folder, managedDirectory, create };
}

test('model categories come from installed directories, the Comfy example, aliases and current fallbacks', async t => {
  const f = await fixture(t);
  await mkdir(join(f.env.root, 'models', 'new_runtime_category'));
  await mkdir(join(f.env.root, 'models', 'SEEDVR2'));
  await mkdir(join(f.env.root, 'models', 'base_path'));
  const example = [
    '#comfyui:', '#  base_path: path/to/comfyui/', '#  text_encoders: |', '#    models/clip/', '#    models/text_encoders/',
    '#  future_encoder: models/future_weights/', '#  custom_nodes: custom_nodes/', '#  datasets: datasets/',
    '#a1111:', '#  accidental_a1111: models/Stable-diffusion/',
  ].join('\n');
  await writeFile(join(f.env.root, 'extra_model_paths.yaml.example'), example);
  const directories = ['clip', 'text_encoders', 'unet', 'diffusion_models', 't2i_adapter', 'controlnet', 'detection', 'photomaker', 'latent_upscale_models', 'future_weights', 'new_runtime_category', 'SEEDVR2', 'custom_nodes', 'datasets', 'base_path', 'is_default', 'Stable-diffusion', 'unrecognized'];
  for (const name of directories) await mkdir(join(f.folder, name));
  await writeFile(join(f.folder, 'clip', 'model.safetensors'), 'model unchanged');
  const result = await f.create(), text = await readFile(result.path, 'utf8');
  assert.deepEqual(result.categories, ['SEEDVR2', 'controlnet', 'detection', 'diffusion_models', 'future_encoder', 'latent_upscale_models', 'new_runtime_category', 'photomaker', 'text_encoders']);
  assert.match(text, /text_encoders: \|\n    clip\n    text_encoders\n/);
  assert.match(text, /diffusion_models: \|\n    diffusion_models\n    unet\n/);
  assert.match(text, /controlnet: \|\n    controlnet\n    t2i_adapter\n/);
  assert.match(text, /future_encoder: "future_weights"/);
  assert.doesNotMatch(text, /custom_nodes|datasets|is_default|accidental_a1111|unrecognized/);
  assert.equal((text.match(/base_path:/g) || []).length, 1);
  assert.equal(await readFile(join(f.env.root, 'extra_model_paths.yaml.example'), 'utf8'), example);
  assert.equal(await readFile(join(f.folder, 'clip', 'model.safetensors'), 'utf8'), 'model unchanged');
  assert.equal(result.managed, true);
});

test('selecting a Comfy installation uses its models child and repeated mapping generation is idempotent', async t => {
  const f = await fixture(t);
  await mkdir(join(f.env.root, 'models', 'loras'));
  await writeFile(join(f.env.root, 'main.py'), '# not executed');
  const first = await f.create(f.env.root), original = await readFile(first.path, 'utf8');
  const repeated = await f.create(join(f.env.root, 'models'));
  assert.equal(first.folder, join(f.env.root, 'models'));
  assert.deepEqual(first.categories, ['loras']);
  assert.equal(first.path, repeated.path);
  assert.equal(repeated.reused, true);
  assert.equal(repeated.completeRootMapping, true);
  assert.equal((await readdir(f.managedDirectory)).length, 1);
  await mkdir(join(f.env.root, 'models', 'model_patches'));
  const stale = await inspectComfyModelPaths(f.env, { extraModelPathsConfigs: [first.path] }, { managedDirectory: f.managedDirectory });
  assert.equal(stale.configs[0].managed, true);
  assert.equal(stale.configs[0].completeRootMapping, false);
  const expanded = await f.create(f.env.root);
  assert.notEqual(expanded.path, first.path);
  assert.deepEqual(expanded.categories, ['loras', 'model_patches']);
  assert.equal(await readFile(first.path, 'utf8'), original);
});

test('automatic and explicit config descriptors preserve originals and round-trip generated folder names', async t => {
  const f = await fixture(t);
  await mkdir(join(f.folder, 'loras'));
  const created = await f.create();
  const autoPath = join(f.env.root, 'extra_model_paths.yaml');
  const auto = `comfyui:\n  base_path: ${JSON.stringify(f.env.root.replaceAll('\\', '/'))}\n  loras: models/loras/\n`;
  await writeFile(autoPath, auto);
  await writeFile(join(f.env.root, 'extra_model_paths.yml'), 'ignored:\n  base_path: ignored\n  loras: loras\n');
  const external = join(f.root, 'external.yaml');
  await writeFile(external, `hdd :\n  base_path : ${JSON.stringify(f.folder.replaceAll('\\', '/'))} # comment\n  clip : clip\n  LLM : LLM\n`);
  const info = await inspectComfyModelPaths(f.env, { extraModelPathsConfigs: [created.path, external] }, { managedDirectory: f.managedDirectory });
  assert.equal(info.defaultModelsDirectory, join(f.env.root, 'models'));
  assert.equal(info.automaticConfigs.length, 1);
  assert.equal(info.automaticConfigs[0].path, autoPath);
  assert.equal(info.automaticConfigs[0].folder, join(f.env.root, 'models'));
  assert.equal(info.automaticConfigs[0].managed, false);
  assert.deepEqual(info.configs[0], Object.fromEntries(Object.entries(created).filter(([key]) => key !== 'reused')));
  assert.equal(info.configs[1].folder, f.folder);
  assert.deepEqual(info.configs[1].categories, ['LLM', 'text_encoders']);
  assert.equal(info.configs[1].managed, false);
  assert.equal(info.configs[1].completeRootMapping, false);
  assert.equal(await readFile(autoPath, 'utf8'), auto);
});

test('unfamiliar, missing and oversized external configs remain visible without pretending they were parsed', async t => {
  const f = await fixture(t), unsupported = join(f.root, 'advanced.yaml'), oversized = join(f.root, 'huge.yaml'), missing = join(f.root, 'missing.yaml');
  await writeFile(unsupported, 'paths: &anchor\n  base_path: /external\n  loras: [one, two]\n');
  await writeFile(oversized, 'x'.repeat(1024 * 1024 + 1));
  const info = await inspectComfyModelPaths(f.env, { extraModelPathsConfigs: [unsupported, missing, oversized] });
  assert.equal(info.configs.length, 3);
  assert.deepEqual(info.configs.map(row => [row.exists, row.readable, row.parsed]), [[true, true, false], [false, false, false], [true, false, false]]);
  assert.ok(info.configs.every(row => row.folder === '' && !row.managed));
  assert.equal(await readFile(unsupported, 'utf8'), 'paths: &anchor\n  base_path: /external\n  loras: [one, two]\n');
});

test('generated files are never overwritten after external edits and roots with no model categories are rejected', async t => {
  const f = await fixture(t);
  await mkdir(join(f.folder, 'custom_nodes'));
  await mkdir(join(f.folder, 'datasets'));
  await assert.rejects(f.create(), /No ComfyUI model category/);
  await mkdir(join(f.folder, 'loras'));
  const result = await f.create();
  await writeFile(result.path, '# externally edited\n');
  await assert.rejects(f.create(), { statusCode: 409 });
  assert.equal(await readFile(result.path, 'utf8'), '# externally edited\n');
});

test('category directory links are accepted using directory metadata without copying or traversing models', async t => {
  const f = await fixture(t), target = join(f.root, 'linked models');
  await mkdir(target);
  await writeFile(join(target, 'weights.safetensors'), 'untouched linked model');
  await symlink(target, join(f.folder, 'loras'), process.platform === 'win32' ? 'junction' : 'dir');
  const result = await f.create();
  assert.deepEqual(result.categories, ['loras']);
  assert.match(await readFile(result.path, 'utf8'), /loras: "loras"/);
  assert.equal(await readFile(join(target, 'weights.safetensors'), 'utf8'), 'untouched linked model');
});

test('multiple literal base folders and relative paths are summarized without exposing non-path values', async t => {
  const f = await fixture(t), file = join(f.root, 'two.yaml');
  await writeFile(file, "first:\n  base_path: 'models one'\n  loras: loras\nsecond:\n  base_path: 'models two'\n  diffusion_models: diffusion_models\n");
  const info = await describeModelPathConfig(file);
  assert.equal(info.folder, '');
  assert.deepEqual(info.folders, [join(f.root, 'models one'), join(f.root, 'models two')]);
  assert.deepEqual(info.categories, ['diffusion_models', 'loras']);
});

test('an external base path is complete only when every current category and alias path is covered', async t => {
  const f = await fixture(t), autoPath = join(f.env.root, 'extra_model_paths.yaml');
  for (const name of ['loras', 'checkpoints', 'clip', 'text_encoders']) await mkdir(join(f.folder, name));
  const header = `external:\n  base_path: ${JSON.stringify(f.folder.replaceAll('\\', '/'))}\n`;
  await writeFile(autoPath, header + '  loras: loras\n');
  let result = await inspectComfyModelPaths(f.env);
  assert.equal(result.automaticConfigs[0].folder, f.folder);
  assert.equal(result.automaticConfigs[0].completeRootMapping, false);

  // Having the right category names is insufficient when an alias subfolder
  // remains unmapped or a category points somewhere else.
  await writeFile(autoPath, header + '  loras: loras\n  checkpoints: wrong-folder\n  text_encoders: text_encoders\n');
  result = await inspectComfyModelPaths(f.env);
  assert.equal(result.automaticConfigs[0].completeRootMapping, false);
  const complete = header + '  loras: loras\n  checkpoints: checkpoints\n  text_encoders: |\n    text_encoders\n    clip\n';
  await writeFile(autoPath, complete);
  result = await inspectComfyModelPaths(f.env);
  assert.equal(result.automaticConfigs[0].completeRootMapping, true);
  assert.equal(result.automaticConfigs[0].managed, false);
  assert.equal(await readFile(autoPath, 'utf8'), complete);
});

test('editing a generated YAML down to a partial mapping removes its full-root reuse guarantee', async t => {
  const f = await fixture(t);
  for (const name of ['loras', 'vae']) await mkdir(join(f.folder, name));
  const created = await f.create();
  const partial = (await readFile(created.path, 'utf8')).replace('  vae: "vae"\n', '');
  await writeFile(created.path, partial);
  const info = await inspectComfyModelPaths(f.env, { extraModelPathsConfigs: [created.path] }, { managedDirectory: f.managedDirectory });
  assert.equal(info.configs[0].managed, true);
  assert.equal(info.configs[0].completeRootMapping, false);
  assert.equal(await readFile(created.path, 'utf8'), partial);
});
