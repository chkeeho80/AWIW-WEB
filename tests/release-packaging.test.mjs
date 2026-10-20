import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFile, mkdir, mkdtemp, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { buildRelease, collectProductFiles, isProductReleaseFile, productionDependencies, releasePolicy, verifyRelease } from '../tools/build-release.mjs';
import { ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs'), root = await mkdtemp(join(parent, 'packaging-test-'));
  t.after(async () => {
    const local = relative(parent, resolve(root)); assert.ok(local.startsWith('packaging-test-') && !local.includes(sep) && !local.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  for (const path of releasePolicy.requiredFiles) {
    await mkdir(join(root, path, '..'), { recursive: true });
    await writeFile(join(root, path), path.endsWith('.json') ? '{}' : 'fixture product');
  }
  for (const [tree, name] of Object.entries(releasePolicy.manifestTrees || {})) {
    if (releasePolicy.manifestProfiles?.[tree]) {
      const manifest = JSON.parse(await readFile(join(workspaceRoot, tree, name), 'utf8'));
      for (const entry of manifest.files) { await mkdir(join(root, tree, entry.path, '..'), { recursive: true }); await copyFile(join(workspaceRoot, tree, entry.path), join(root, tree, entry.path)); }
      await copyFile(join(workspaceRoot, tree, name), join(root, tree, name)); continue;
    }
    const files = [];
    for (const path of releasePolicy.requiredFiles.filter(path => path.startsWith(tree + '/') && path !== tree + '/' + name)) {
      const bytes = await readFile(join(root, path));
      files.push({ path: path.slice(tree.length + 1), bytes: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') });
    }
    await writeFile(join(root, tree, name), JSON.stringify({ profile: 'node-only', manifest_version: 1, preserved_user_prompt_files: [], files }));
  }
  const packageJson = { name: 'fixture', version: '1.0.0', type: 'module', dependencies: { 'runtime-package': '1.0.0' }, devDependencies: { 'development-package': '1.0.0' } };
  await writeFile(join(root, 'package.json'), JSON.stringify(packageJson));
  await writeFile(join(root, 'package-lock.json'), JSON.stringify({ name: 'fixture', version: '1.0.0', lockfileVersion: 3, packages: { '': packageJson,
    'node_modules/runtime-package': { version: '1.0.0' }, 'node_modules/development-package': { version: '1.0.0', dev: true },
    'node_modules/optional-package': { version: '1.0.0', optional: true } } }));
  for (const name of ['runtime-package', 'development-package']) {
    await mkdir(join(root, 'node_modules', name), { recursive: true });
    await writeFile(join(root, 'node_modules', name, 'package.json'), JSON.stringify({ name, version: '1.0.0', license: 'MIT' }));
    await writeFile(join(root, 'node_modules', name, 'index.js'), 'export default true;');
  }
  await writeFile(join(root, 'fixture-node'), 'fixture executable');
  await writeFile(join(root, 'fixture-license'), 'fixture license');
  return root;
}

test('release allowlist excludes developer artifacts, user data, model weights and credentials', () => {
  for (const path of ['backend/mcp-tunnel-dpapi.ps1', 'backend/mcp-tunnel-expand.ps1', 'tools/install-ace-edit-nodes.mjs']) {
    assert.equal(isProductReleaseFile(path), true, path);
    assert.ok(releasePolicy.requiredFiles.includes(path), path);
  }
  for (const path of ['backend/library.mjs', 'src/app.js', 'public/icons/LICENSE-0.468.0', 'resources/awiw-comfy-nodes/__init__.py', 'resources/voice-presets/ko-male.wav', 'resources/voice-presets/en-female.wav']) assert.equal(isProductReleaseFile(path), true, path);
  for (const path of ['.development/releases/proof.json', '.awiw-data/library.sqlite3', 'runtimes/ComfyUI/main.py', 'output/comfy/generated.png', 'tests/proof.mjs', 'tools/build-release.mjs', 'docs/notes.md', 'scripts/benchmark-assets.mjs', 'resources/model.safetensors', 'backend/.env', 'backend/secrets.json', 'backend/private.key', '../server.mjs', 'resources/private.wav', 'resources/voice-presets/test-recording.wav']) assert.equal(isProductReleaseFile(path), false, path);
});

test('only the reviewed ACE calibration hash may cross the model-weight exclusion through its exact resource manifest', async t => {
  const root = await fixture(t), tree = 'resources/awiw-ace-edit-nodes', name = 'pack-manifest.json';
  const file = tree + '/data/silence_latent.pt';
  assert.equal(isProductReleaseFile(file), false, 'arbitrary model scanning still excludes .pt');
  assert.ok((await collectProductFiles(root)).some(entry => entry.local === file));
  const path = join(root, tree, name), manifest = JSON.parse(await readFile(path, 'utf8'));
  const changed = Buffer.from('unreviewed tensor'); await writeFile(join(root, file), changed);
  const row = manifest.files.find(entry => entry.path === 'data/silence_latent.pt'); row.bytes = changed.length; row.sha256 = createHash('sha256').update(changed).digest('hex');
  await writeFile(path, JSON.stringify(manifest));
  await assert.rejects(collectProductFiles(root), /unsafe or runtime data entry/);
});

test('release disclosure records declared package licenses and actual included notices without claiming legal review', async t => {
  const root = await fixture(t), license = 'Fixture upstream notice';
  await writeFile(join(root, 'node_modules/runtime-package/LICENSE'), license);
  const first = await buildRelease({ root, nodeExecutable: join(root, 'fixture-node'), nodeLicenseFile: join(root, 'fixture-license'), rebuildFrontend: false });
  const disclosure = JSON.parse(await readFile(join(first.output, 'third-party-notices.json'), 'utf8'));
  assert.equal(disclosure.legalReviewPerformed, false);
  assert.equal(disclosure.node.licenseFile, 'node/LICENSE');
  assert.equal(disclosure.dependencies[0].declaredLicense, 'MIT');
  assert.deepEqual(disclosure.dependencies[0].licenseFiles.map(file => file.path), ['node_modules/runtime-package/LICENSE']);
  assert.match(disclosure.dependencies[0].licenseFiles[0].sha256, /^[a-f0-9]{64}$/);
  assert.equal(disclosure.dependencies[0].noticeStatus, 'included-files');
  await rm(join(root, 'node_modules/runtime-package/LICENSE'));
  const second = await buildRelease({ root, nodeExecutable: join(root, 'fixture-node'), nodeLicenseFile: join(root, 'fixture-license'), rebuildFrontend: false });
  const missing = JSON.parse(await readFile(join(second.output, 'third-party-notices.json'), 'utf8'));
  assert.equal(missing.dependencies[0].declaredLicense, 'MIT');
  assert.deepEqual(missing.dependencies[0].licenseFiles, []);
  assert.equal(missing.dependencies[0].noticeStatus, 'no-license-file-in-payload');
  await rm(join(second.output, 'third-party-notices.json'));
  await assert.rejects(verifyRelease(second.output), /missing/);
});

test('standalone release contains only product files, locked production packages and explicit runtime', async t => {
  const root = await fixture(t);
  const excluded = ['.awiw-data/user.sqlite3', 'output/comfy/generated.png', '.development/scratch/private.json', 'resources/model.gguf', 'backend/.env', 'tests/private.json', 'node_modules/runtime-package/tests/private.json', 'resources/awiw-comfy-nodes/features/ModelStudio/data/model_presets.json', 'resources/awiw-comfy-nodes/features/SystemPromptLibrary/prompts/private.txt'];
  for (const path of excluded) { await mkdir(join(root, path, '..'), { recursive: true }); await writeFile(join(root, path), 'must not ship'); }
  const result = await buildRelease({ root, nodeExecutable: join(root, 'fixture-node'), nodeLicenseFile: join(root, 'fixture-license'), rebuildFrontend: false });
  const manifest = JSON.parse(await readFile(join(result.output, 'release-manifest.json'), 'utf8'));
  assert.ok(result.output.startsWith(join(root, '.development', 'releases') + sep));
  for (const path of excluded) assert.equal(manifest.files.some(file => file.path === path), false, path);
  assert.ok(manifest.files.some(file => file.path === 'node_modules/runtime-package/index.js'));
  assert.equal(manifest.files.some(file => file.path.includes('development-package')), false);
  assert.equal(manifest.files.some(file => file.path.startsWith('node/')), true);
  assert.deepEqual(result.optionalDependenciesNotInstalled, [{ path: 'node_modules/optional-package', version: '1.0.0' }]);
  assert.equal(JSON.parse(await readFile(join(result.output, 'package.json'), 'utf8')).devDependencies, undefined);
  assert.equal((await verifyRelease(result.output)).files, manifest.files.length);
});

test('node resources require their reviewed manifest and cannot ship preserved private prompts or altered defaults', async t => {
  const root = await fixture(t), path = join(root, 'resources/awiw-comfy-nodes/node-only-manifest.json');
  const original = JSON.parse(await readFile(path, 'utf8'));
  await writeFile(path, JSON.stringify({ ...original, preserved_user_prompt_files: ['features/SystemPromptLibrary/prompts/private.txt'] }));
  await assert.rejects(collectProductFiles(root), /private node files/);
  await writeFile(path, JSON.stringify(original));
  await writeFile(join(root, 'resources/awiw-comfy-nodes/__init__.py'), 'Modified product or user content');
  await assert.rejects(collectProductFiles(root), /failed verification/);
});

test('release verification detects payload tampering, missing files and unexpected secrets', async t => {
  const root = await fixture(t);
  const first = await buildRelease({ root, nodeExecutable: join(root, 'fixture-node'), nodeLicenseFile: join(root, 'fixture-license'), rebuildFrontend: false });
  await writeFile(join(first.output, '.env'), 'do not ship');
  await assert.rejects(verifyRelease(first.output), /Unexpected or excluded/);
  const second = await buildRelease({ root, nodeExecutable: join(root, 'fixture-node'), nodeLicenseFile: join(root, 'fixture-license'), rebuildFrontend: false });
  await writeFile(join(second.output, 'server.mjs'), 'changed');
  await assert.rejects(verifyRelease(second.output), /no longer matches/);
});

test('packaging rejects a missing required dependency and a lockfile version mismatch', async t => {
  const root = await fixture(t);
  await writeFile(join(root, 'node_modules/runtime-package/package.json'), JSON.stringify({ name: 'runtime-package', version: '2.0.0' }));
  await assert.rejects(productionDependencies(root), /differs from its lockfile/);
  await rm(join(root, 'node_modules/runtime-package'), { recursive: true });
  await assert.rejects(productionDependencies(root), /not installed/);
});

test('packaging rejects linked product source directories', async t => {
  const root = await fixture(t), linked = join(root, 'src'), outside = join(root, 'preserved-source');
  await mkdir(outside);
  try { await symlink(outside, linked, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Host does not allow fixture links.'); return; } throw error; }
  await assert.rejects(collectProductFiles(root), /ordinary directory/);
  const core = join(root, 'resources/awiw-comfy-nodes/_awiw_core'), preserved = join(root, 'preserved-core');
  await rename(core, preserved);
  await symlink(preserved, core, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(collectProductFiles(root), /Linked artifact/);
});
