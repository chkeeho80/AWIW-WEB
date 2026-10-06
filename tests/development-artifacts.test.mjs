import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, watch, writeFileSync } from 'node:fs';
import { lstat, mkdir, mkdtemp, readFile, rename, rm, rmdir, symlink, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { archiveDevelopmentArtifacts, fileDigest, inventoryWorkspace, planDevelopmentRelocation, relocateDevelopmentArtifacts, restoreDevelopmentArtifacts, restoreDevelopmentRelocation } from '../tools/development-artifacts.mjs';
import { containedPath, ensureDevelopmentDirectory, workspaceRoot } from '../tools/development-paths.mjs';

async function fixture(t) {
  const parent = await ensureDevelopmentDirectory(workspaceRoot, 'runs');
  const root = await mkdtemp(join(parent, 'artifact-test-'));
  t.after(async () => {
    const local = relative(parent, resolve(root));
    assert.ok(local.startsWith('artifact-test-') && !local.includes(sep) && !local.includes('..'));
    await rm(root, { recursive: true, force: true });
  });
  return root;
}

test('artifact inventory separates user/runtime/source data and preserves referenced legacy output', async t => {
  const root = await fixture(t);
  for (const name of ['docs', '.tmp', '.awiw-data', 'runtimes', 'tests']) await mkdir(join(root, name));
  await writeFile(join(root, 'docs', 'proof.md'), '[Evidence](../.tmp/proof.json)');
  await writeFile(join(root, '.tmp', 'proof.json'), 'historical proof');
  await writeFile(join(root, '.awiw-check.json'), 'temporary');
  await writeFile(join(root, '.awiw-data', 'user.db'), 'user data must survive');
  const inventory = await inventoryWorkspace(root), byName = name => inventory.entries.find(item => item.path === name);
  assert.equal(byName('.awiw-check.json').archiveEligible, true);
  assert.equal(byName('.tmp').archiveEligible, false);
  assert.deepEqual(byName('.tmp').references, ['docs/proof.md']);
  assert.equal(byName('.awiw-data').category, 'runtime-or-user-data');
  assert.equal(byName('tests').category, 'development-source');
});

test('archive creates verified recovery snapshots before relocation and restores without losing any artifact', async t => {
  const root = await fixture(t), source = join(root, '.awiw-check.json');
  await writeFile(source, '{"proof":true}');
  await mkdir(join(root, '.codex-temp'));
  await writeFile(join(root, '.codex-temp', 'proof.log'), 'old log');
  const before = await fileDigest(source), result = await archiveDevelopmentArtifacts(root);
  assert.equal(result.archived, 2);
  await assert.rejects(readFile(source), { code: 'ENOENT' });
  const manifest = JSON.parse(await readFile(result.manifestPath, 'utf8'));
  for (const entry of manifest.entries) assert.equal(entry.status, 'archived');
  const file = manifest.entries.find(entry => entry.original === '.awiw-check.json');
  assert.equal(await fileDigest(join(root, file.snapshot)), before);
  assert.equal(await fileDigest(join(root, file.archived)), before);
  assert.equal((await restoreDevelopmentArtifacts(result.manifestPath, root)).restored, 2);
  assert.equal(await fileDigest(source), before);
  assert.equal(await readFile(join(root, '.codex-temp', 'proof.log'), 'utf8'), 'old log');
  // Recovery copies are retained even after restoration.
  assert.equal(await fileDigest(join(root, file.snapshot)), before);
});

test('restore refuses changed recovery data and occupied original paths', async t => {
  const root = await fixture(t), source = join(root, '.awiw-proof.json');
  await writeFile(source, 'original');
  const { manifestPath } = await archiveDevelopmentArtifacts(root);
  await writeFile(source, 'new work');
  await assert.rejects(restoreDevelopmentArtifacts(manifestPath, root), /already exists/);
  assert.equal(await readFile(source, 'utf8'), 'new work');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  await writeFile(join(root, manifest.entries[0].snapshot), 'modified snapshot');
  await assert.rejects(restoreDevelopmentArtifacts(manifestPath, root), /snapshot changed/);
  assert.equal(await readFile(source, 'utf8'), 'new work');
});

test('development outputs reject traversal and linked output roots', async t => {
  const root = await fixture(t), outside = join(root, 'preserved');
  await mkdir(outside);
  assert.throws(() => containedPath(root, '..', 'escape'), /inside/);
  try { await symlink(outside, join(root, '.development'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Host does not allow fixture links.'); return; } throw error; }
  await assert.rejects(ensureDevelopmentDirectory(root, 'runs'), /linked/);
});

test('inventory does not treat atomic .tmp filename extensions as legacy directory consumers', async t => {
  const root = await fixture(t);
  await mkdir(join(root, 'backend'));
  await mkdir(join(root, '.tmp'));
  await writeFile(join(root, 'backend', 'atomic.mjs'), "const file = path + '.tmp'; const other = `${path}.tmp`; const temporary = 'manifest.tmp';");
  let inventory = await inventoryWorkspace(root);
  assert.equal(inventory.entries.find(entry => entry.path === '.tmp').archiveEligible, true);
  await writeFile(join(root, 'backend', 'consumer.mjs'), "const old = join(root, '.tmp', 'proof.json');");
  inventory = await inventoryWorkspace(root);
  assert.deepEqual(inventory.entries.find(entry => entry.path === '.tmp').references, ['backend/consumer.mjs']);
});

test('relocation plan is read only and only includes approved directories and rename probes', async t => {
  const root = await fixture(t);
  await mkdir(join(root, 'runtimes'), { recursive: true });
  await mkdir(join(root, 'runtimes', '.awiw-rename-probe-one'));
  await mkdir(join(root, 'runtimes', 'native'));
  await mkdir(join(root, '.tmp'));
  const plan = await planDevelopmentRelocation(root);
  assert.deepEqual(plan.entries.filter(entry => entry.status === 'planned').map(entry => entry.original), ['.tmp', 'runtimes/.awiw-rename-probe-one']);
  await assert.rejects(lstat(join(root, '.development')), { code: 'ENOENT' });
  assert.equal((await lstat(join(root, '.tmp'))).isDirectory(), true);
});

test('approved relocation keeps hashes and empty directories without duplicate snapshots and can be reversed', async t => {
  const root = await fixture(t);
  const pairs = [
    ['.tmp', '.development/legacy/tmp'], ['.test-data', '.development/legacy/test-data'],
    ['.codex-temp', '.development/legacy/codex-temp'], ['runtimes/comfyui-smoke', '.development/fixtures/managed-comfy-smoke'],
    ['runtimes/.awiw-rename-probe-example', '.development/scratch/runtime-rename-probes/.awiw-rename-probe-example'],
  ];
  for (const [original] of pairs) {
    await mkdir(join(root, original, 'empty', 'nested'), { recursive: true });
    await writeFile(join(root, original, 'proof.bin'), Buffer.from([0, 1, 127, 255]));
  }
  // Explicit relocation is permitted after documentation references are updated by the caller.
  await mkdir(join(root, 'docs'));
  await writeFile(join(root, 'docs', 'reference.md'), '[Evidence](../.tmp/proof.bin)');
  await mkdir(join(root, 'output'));
  await writeFile(join(root, 'output', 'user.png'), 'keep user data');
  const result = await relocateDevelopmentArtifacts(root);
  assert.equal(result.relocated, pairs.length);
  const manifest = JSON.parse(await readFile(result.manifestPath, 'utf8'));
  assert.equal(manifest.status, 'complete');
  assert.equal(manifest.entries.some(entry => entry.snapshot), false);
  for (const [original, target] of pairs) {
    await assert.rejects(lstat(join(root, original)), { code: 'ENOENT' });
    const record = manifest.entries.find(entry => entry.original === original);
    assert.equal(record.status, 'relocated');
    assert.deepEqual(record.before.directories, ['empty', 'empty/nested']);
    assert.equal(record.before.files[0].sha256, await fileDigest(join(root, target, 'proof.bin')));
    assert.equal((await lstat(join(root, target, 'empty', 'nested'))).isDirectory(), true);
  }
  assert.equal(await readFile(join(root, 'output', 'user.png'), 'utf8'), 'keep user data');
  assert.equal((await restoreDevelopmentRelocation(result.manifestPath, root)).restored, pairs.length);
  for (const [original, target] of pairs) {
    assert.deepEqual(await readFile(join(root, original, 'proof.bin')), Buffer.from([0, 1, 127, 255]));
    await assert.rejects(lstat(join(root, target)), { code: 'ENOENT' });
  }
  assert.equal((await restoreDevelopmentRelocation(result.manifestPath, root)).restored, 0);
});

test('occupied relocation destinations prevent every source move', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.tmp'));
  await mkdir(join(root, '.test-data'));
  await mkdir(join(root, '.development', 'legacy', 'test-data'), { recursive: true });
  await writeFile(join(root, '.tmp', 'keep'), 'original');
  await writeFile(join(root, '.development', 'legacy', 'test-data', 'keep'), 'existing work');
  await assert.rejects(relocateDevelopmentArtifacts(root), /destination already exists/);
  assert.equal(await readFile(join(root, '.tmp', 'keep'), 'utf8'), 'original');
  assert.equal((await lstat(join(root, '.test-data'))).isDirectory(), true);
  assert.equal(await readFile(join(root, '.development', 'legacy', 'test-data', 'keep'), 'utf8'), 'existing work');
});

for (const mutation of ['source', 'destination']) test(`a ${mutation} changed during relocation rolls preceding moves back without overwriting work`, async t => {
  const root = await fixture(t), targetParent = join(root, '.development', 'legacy');
  await mkdir(targetParent, { recursive: true });
  await mkdir(join(root, '.tmp'));
  await mkdir(join(root, '.test-data'));
  await writeFile(join(root, '.tmp', 'first'), 'first');
  await writeFile(join(root, '.test-data', 'second'), 'second');
  let injected = false;
  // Mutate the next item only after the first rename really happened.
  const watcher = watch(targetParent, (event, filename) => {
    if (event !== 'rename' || String(filename) !== 'tmp' || injected) return;
    injected = true;
    if (mutation === 'source') writeFileSync(join(root, '.test-data', 'second'), 'edited while moving');
    else { mkdirSync(join(targetParent, 'test-data')); writeFileSync(join(targetParent, 'test-data', 'new'), 'new work'); }
  });
  t.after(() => watcher.close());
  let manifestPath;
  await assert.rejects(relocateDevelopmentArtifacts(root), error => {
    manifestPath = error.manifestPath;
    return mutation === 'source' ? /changed before relocation/.test(error.message) : /destination already exists/.test(error.message);
  });
  assert.equal(injected, true);
  assert.equal(await readFile(join(root, '.tmp', 'first'), 'utf8'), 'first');
  await assert.rejects(lstat(join(targetParent, 'tmp')), { code: 'ENOENT' });
  assert.equal(await readFile(join(root, '.test-data', 'second'), 'utf8'), mutation === 'source' ? 'edited while moving' : 'second');
  if (mutation === 'destination') assert.equal(await readFile(join(targetParent, 'test-data', 'new'), 'utf8'), 'new work');
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  assert.equal(manifest.status, 'failed');
  assert.equal(manifest.entries[0].status, 'rolled-back');
});

test('relocation recovery refuses edited artifacts, new original work and changed empty folder structure', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.tmp', 'empty'), { recursive: true });
  await writeFile(join(root, '.tmp', 'proof.txt'), 'original');
  const { manifestPath } = await relocateDevelopmentArtifacts(root), target = join(root, '.development', 'legacy', 'tmp');
  await writeFile(join(target, 'proof.txt'), 'changed');
  await assert.rejects(restoreDevelopmentRelocation(manifestPath, root), /artifact changed/);
  await writeFile(join(target, 'proof.txt'), 'original');
  await mkdir(join(target, 'additional-empty'));
  await assert.rejects(restoreDevelopmentRelocation(manifestPath, root), /artifact changed/);
  // This is an explicitly identified, empty test fixture directory.
  await rmdir(join(target, 'additional-empty'));
  await mkdir(join(root, '.tmp'));
  await writeFile(join(root, '.tmp', 'new.txt'), 'new work');
  await assert.rejects(restoreDevelopmentRelocation(manifestPath, root), /destination already exists/);
  assert.equal(await readFile(join(root, '.tmp', 'new.txt'), 'utf8'), 'new work');
  assert.equal(await readFile(join(target, 'proof.txt'), 'utf8'), 'original');
});

test('interrupted moving records are recoverable before and after the rename', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.tmp'));
  await mkdir(join(root, '.test-data'));
  await writeFile(join(root, '.tmp', 'a'), 'a');
  await writeFile(join(root, '.test-data', 'b'), 'b');
  const { manifestPath } = await relocateDevelopmentArtifacts(root);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  for (const record of manifest.entries) record.status = 'moving';
  await rename(join(root, '.development', 'legacy', 'test-data'), join(root, '.test-data'));
  await writeFile(manifestPath, JSON.stringify(manifest));
  assert.equal((await restoreDevelopmentRelocation(manifestPath, root)).restored, 2);
  assert.equal(await readFile(join(root, '.tmp', 'a'), 'utf8'), 'a');
  assert.equal(await readFile(join(root, '.test-data', 'b'), 'utf8'), 'b');
});

test('forged recovery manifests cannot target product or user directories', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.tmp'));
  await writeFile(join(root, '.tmp', 'a'), 'a');
  await mkdir(join(root, 'backend'));
  await writeFile(join(root, 'backend', 'product.mjs'), 'product');
  const { manifestPath } = await relocateDevelopmentArtifacts(root);
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
  manifest.entries[0].original = 'backend';
  await writeFile(manifestPath, JSON.stringify(manifest));
  await assert.rejects(restoreDevelopmentRelocation(manifestPath, root), /approved/);
  assert.equal(await readFile(join(root, 'backend', 'product.mjs'), 'utf8'), 'product');
  await assert.rejects(restoreDevelopmentRelocation(join(root, 'outside-manifest.json'), root), /inside/);
});

test('linked relocation sources and destination ancestors are preserved', async t => {
  const root = await fixture(t);
  await mkdir(join(root, '.tmp'));
  await mkdir(join(root, '.test-data'));
  await mkdir(join(root, 'outside'));
  await writeFile(join(root, 'outside', 'proof'), 'preserved');
  try { await symlink(join(root, 'outside'), join(root, '.tmp', 'linked'), process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Host does not allow fixture links.'); return; } throw error; }
  await assert.rejects(relocateDevelopmentArtifacts(root), /Linked artifact/);
  assert.equal((await lstat(join(root, '.test-data'))).isDirectory(), true);
  assert.equal(await readFile(join(root, 'outside', 'proof'), 'utf8'), 'preserved');
  await symlink(join(root, 'outside'), join(root, '.development', 'legacy'), process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(planDevelopmentRelocation(root), /Linked artifact/);
});
