import assert from 'node:assert/strict';
import { test } from 'node:test';
import { promises as fs } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { initializeLibrarySchema } from '../backend/library-schema.mjs';

const migration = 'model-patch-components-v1';
const readModels = db => db.prepare('SELECT * FROM models ORDER BY id').all().map(row => ({ ...row }));

function insertModel(db, id, relative, { sourceId = 'patch-source', group = 'other', kind = 'Other', componentKind = '' } = {}) {
  const values = {
    id, source_id: sourceId, relative_path: relative, relative_key: relative.toLowerCase(),
    name: id, file: path.basename(relative), folder: path.dirname(relative), extension: '.safetensors',
    size_bytes: 1234, modified_at: '2026-10-01T00:00:00Z', signature: `${id}:cached-revision`,
    group_id: group, kind, base: 'Qwen Image 2.1', format: 'safetensors', seen_token: 'old-scan',
    component_kind: componentKind, family: 'OTHER', metadata_revision: 7,
    metadata: JSON.stringify({ notes: 'Original metadata', prompt: 'Keep this prompt' }),
    metadata_details: JSON.stringify({ metadataSources: ['local-sidecar'], provenance: { runId: 'creation-run', recipeVersion: 4 } }),
    hash: 'a'.repeat(64), hash_status: 'ready', hash_profile_version: 1,
    hashes: JSON.stringify([{ algorithm: 'SHA256', digest: 'a'.repeat(64), source: 'computed' }]),
    preview_relative: `${id}.png`, preview_mime: 'image/png', preview_cache: `${id}-cached.webp`,
    dependency_signature: 'original-sidecar-and-preview-revision',
  };
  const fields = Object.keys(values);
  db.prepare(`INSERT INTO models(${fields.join(',')}) VALUES(${fields.map(() => '?').join(',')})`).run(...Object.values(values));
}

test('Model Patch migration upgrades cached assets and preserves overrides, generation groups and identity across reopen', async t => {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-component-patch-migration-'));
  let library = await createLibrary({ dataDir: root });
  t.after(async () => {
    await library.close();
    const relative = path.relative(path.resolve(tmpdir()), path.resolve(root));
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
    assert.ok(path.basename(root).startsWith('awiw-component-patch-migration-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  await library.close();

  const sourcePath = path.join(root, 'absent-models', 'model_patches');
  const otherPath = path.join(root, 'absent-models', 'controlnet');
  const db = new DatabaseSync(path.join(root, 'library.sqlite3'));
  db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status) VALUES(?,?,?,?,?,'ready')")
    .run('patch-source', sourcePath, sourcePath.toLowerCase(), 'Model patches', 'original-root-identity');
  db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status) VALUES(?,?,?,?,?,'ready')")
    .run('other-source', otherPath, otherPath.toLowerCase(), 'ControlNet', 'other-root-identity');
  insertModel(db, 'union', 'Qwen-Image-2.1-Fun-Controlnet-Union.safetensors');
  insertModel(db, 'typed-union', 'typed-union.safetensors', { kind: 'ControlNet', componentKind: 'controlnet' });
  insertModel(db, 'manual-adapter', path.join('custom', 'custom.safetensors'), { componentKind: 'adapter' });
  insertModel(db, 'nested-manual', path.join('custom', 'nested', 'nested.safetensors'), { componentKind: 'controlnet' });
  insertModel(db, 'outside-manual', path.join('custom-neighbor', 'normal.safetensors'));
  for (const group of ['checkpoints', 'diffusion', 'loras']) {
    insertModel(db, `protected-${group}`, `${group}.safetensors`, { group });
  }
  insertModel(db, 'other-component', 'control.safetensors', { sourceId: 'other-source', kind: 'ControlNet', componentKind: 'controlnet' });
  for (const [folder, kind] of [[path.join(sourcePath, 'custom'), 'adapter'], [path.join(sourcePath, 'custom', 'nested'), 'controlnet']]) {
    db.prepare('INSERT INTO component_roots(source_id,path,path_key,kind) VALUES(?,?,?,?)').run('patch-source', folder, folder.toLowerCase(), kind);
  }
  // Simulate the pre-upgrade cache while retaining all other migration history.
  db.prepare('DELETE FROM library_migrations WHERE name=?').run(migration);
  const before = readModels(db);
  const sources = db.prepare('SELECT * FROM sources ORDER BY id').all();
  const roots = db.prepare('SELECT * FROM component_roots ORDER BY path').all();
  const familyMarker = db.prepare('SELECT * FROM library_migrations WHERE name=?').get('qwen-image-21-family-v1');
  db.close();

  await assert.rejects(fs.stat(sourcePath), cause => cause.code === 'ENOENT');
  library = await createLibrary({ dataDir: root });
  assert.equal(library.getModel('union').componentKind, 'model-patch');
  assert.equal(library.getModel('typed-union').componentKind, 'model-patch');
  assert.equal(library.getModel('outside-manual').componentKind, 'model-patch');
  assert.equal(library.getModel('manual-adapter').componentKind, 'adapter');
  assert.equal(library.getModel('nested-manual').componentKind, 'controlnet');
  for (const group of ['checkpoints', 'diffusion', 'loras']) assert.equal(library.getModel(`protected-${group}`).componentKind, '');
  assert.equal(library.getModel('other-component').componentKind, 'controlnet');
  assert.equal(library.listSources({ scope: 'components' }).find(source => source.id === 'patch-source').modelCount, 5);
  assert.equal(library.listSources({ scope: 'models' }).find(source => source.id === 'patch-source').modelCount, 3);
  await library.close();

  const after = new DatabaseSync(path.join(root, 'library.sqlite3'));
  const migrated = readModels(after);
  const expectedChanged = new Set(['union', 'typed-union', 'outside-manual']);
  assert.deepEqual(migrated, before.map(row => expectedChanged.has(row.id) ? { ...row, component_kind: 'model-patch' } : row));
  assert.deepEqual(after.prepare('SELECT * FROM sources ORDER BY id').all(), sources);
  assert.deepEqual(after.prepare('SELECT * FROM component_roots ORDER BY path').all(), roots);
  assert.deepEqual(after.prepare('SELECT * FROM library_migrations WHERE name=?').get('qwen-image-21-family-v1'), familyMarker);
  const marker = after.prepare('SELECT * FROM library_migrations WHERE name=?').get(migration);
  assert.ok(marker.applied_at);
  after.close();

  library = await createLibrary({ dataDir: root });
  await library.close();
  const repeated = new DatabaseSync(path.join(root, 'library.sqlite3'));
  assert.deepEqual(readModels(repeated), migrated);
  assert.deepEqual(repeated.prepare('SELECT * FROM library_migrations WHERE name=?').all(migration), [marker]);
  repeated.close();
  await assert.rejects(fs.stat(sourcePath), cause => cause.code === 'ENOENT');
});

test('Model Patch migration rolls back classification and its marker together when schema initialization fails', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeLibrarySchema(db);
  const sourcePath = path.resolve('absent-models', 'model_patches');
  db.prepare("INSERT INTO sources(id,path,path_key,name,identity,status) VALUES(?,?,?,?,?,'ready')")
    .run('patch-source', sourcePath, sourcePath.toLowerCase(), 'Model patches', 'original-root');
  insertModel(db, 'union', 'union.safetensors');
  db.prepare('DELETE FROM library_migrations WHERE name=?').run(migration);
  const before = readModels(db);
  const execute = db.exec.bind(db), failure = new Error('Injected migration failure');
  db.exec = sql => {
    if (sql === 'PRAGMA user_version=4') throw failure;
    return execute(sql);
  };
  assert.throws(() => initializeLibrarySchema(db), cause => cause === failure);
  db.exec = execute;
  assert.deepEqual(readModels(db), before);
  assert.equal(db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration), undefined);
  initializeLibrarySchema(db);
  assert.equal(db.prepare('SELECT component_kind FROM models WHERE id=?').get('union').component_kind, 'model-patch');
  assert.ok(db.prepare('SELECT 1 FROM library_migrations WHERE name=?').get(migration));
});
