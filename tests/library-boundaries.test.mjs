import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { initializeLibrarySchema } from '../backend/library-schema.mjs';
import { createLibrary } from '../backend/library.mjs';
import { modelSummary } from '../backend/model-summary.mjs';

const schema = db => db.prepare('SELECT type,name,tbl_name,sql FROM sqlite_schema ORDER BY type,name').all();
const insertSource = (db, id, folder, status = 'ready') => db.prepare(
  'INSERT INTO sources(id,path,path_key,name,identity,status) VALUES(?,?,?,?,?,?)',
).run(id, folder, folder.toLowerCase(), id, 'saved-root', status);

function insertModel(db, id, { sourceId = 'source', hash = 'a'.repeat(64), family = 'OTHER' } = {}) {
  db.prepare(`INSERT INTO models(
    id,source_id,relative_path,relative_key,name,file,folder,extension,size_bytes,
    modified_at,signature,group_id,kind,base,format,seen_token,family,hash,hash_status,hash_profile_version
  ) VALUES(?,?,?,?,?,?,'','.safetensors',256,'2026-01-01','saved-file',
    'diffusion','Diffusion','Unknown','safetensors','saved-scan',?,?,'ready',1)`).run(
    id, sourceId, id + '.safetensors', id + '.safetensors', id, id + '.safetensors', family, hash,
  );
}

test('library schema initialization is idempotent and preserves indexed identity, hashes and migration markers', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeLibrarySchema(db);
  insertSource(db, 'source', path.resolve('absent-models'));
  insertModel(db, 'cached-model');
  const before = {
    schema: schema(db),
    sources: db.prepare('SELECT * FROM sources').all(),
    models: db.prepare('SELECT * FROM models').all(),
    migrations: db.prepare('SELECT * FROM library_migrations').all(),
  };
  initializeLibrarySchema(db);
  assert.deepEqual(schema(db), before.schema);
  assert.deepEqual(db.prepare('SELECT * FROM sources').all(), before.sources);
  assert.deepEqual(db.prepare('SELECT * FROM models').all(), before.models);
  assert.deepEqual(db.prepare('SELECT * FROM library_migrations').all(), before.migrations);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 4);
  assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  assert.equal(db.prepare('PRAGMA busy_timeout').get().timeout, 5000);
  assert.deepEqual(before.schema.filter(row => row.type === 'index' && row.sql).map(row => row.name), [
    'model_deletion_retained_revision', 'models_component_kind', 'models_domain', 'models_family',
    'models_file_name', 'models_file_size', 'models_group', 'models_source', 'models_verified_sha256',
  ]);
  assert.deepEqual(before.migrations.map(row => row.name), ['qwen-image-21-family-v1', 'model-patch-components-v1', 'voice-model-packages-v1']);
});

test('an interrupted additive migration rolls back without taking connection ownership or losing legacy hashes', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  initializeLibrarySchema(db);
  insertSource(db, 'source', path.resolve('absent-models'));
  insertModel(db, 'cached-model');
  db.exec('ALTER TABLE models DROP COLUMN metadata_details; ALTER TABLE models DROP COLUMN hashes; ALTER TABLE models DROP COLUMN hash_profile_version; PRAGMA user_version=0;');
  const before = { schema: schema(db), models: db.prepare('SELECT * FROM models').all() };
  const execute = db.exec.bind(db);
  const failure = new Error('Injected migration interruption');
  db.exec = sql => {
    if (sql === 'PRAGMA user_version=4') throw failure;
    return execute(sql);
  };
  assert.throws(() => initializeLibrarySchema(db), cause => cause === failure);
  db.exec = execute;
  assert.deepEqual(schema(db), before.schema);
  assert.deepEqual(db.prepare('SELECT * FROM models').all(), before.models);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, 0);
  initializeLibrarySchema(db);
  const model = db.prepare('SELECT id,source_id,hash,hash_profile_version FROM models').get();
  assert.deepEqual({ ...model }, { id: 'cached-model', source_id: 'source', hash: 'a'.repeat(64), hash_profile_version: 1 });
});

test('library creation closes its owned connection when query initialization fails and keeps the original cause', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-library-boundaries-'));
  t.after(async () => {
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith('awiw-library-boundaries-'));
    await rm(root, { recursive: true, force: true });
  });
  const register = DatabaseSync.prototype.function;
  const failure = new Error('Injected query initialization failure');
  let owned;
  DatabaseSync.prototype.function = function (name, ...args) {
    if (name === 'awiw_model_revision') { owned = this; throw failure; }
    return register.call(this, name, ...args);
  };
  try {
    await assert.rejects(createLibrary({ dataDir: root }), cause => cause === failure);
    assert.ok(owned);
    assert.throws(() => owned.prepare('SELECT 1'), /not open/i);
  } finally {
    DatabaseSync.prototype.function = register;
  }
  const reopened = await createLibrary({ dataDir: root });
  assert.deepEqual(reopened.listSources(), []);
  await reopened.close();
});

test('query initialization and connection cleanup failures both remain visible to the caller', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-library-boundaries-'));
  t.after(async () => {
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith('awiw-library-boundaries-'));
    await rm(root, { recursive: true, force: true });
  });
  const register = DatabaseSync.prototype.function, close = DatabaseSync.prototype.close;
  const failure = new Error('Injected query initialization failure'), cleanup = new Error('Injected cleanup failure');
  let owned;
  DatabaseSync.prototype.function = function (name, ...args) {
    if (name === 'awiw_model_revision') { owned = this; throw failure; }
    return register.call(this, name, ...args);
  };
  DatabaseSync.prototype.close = function () {
    if (this === owned) throw cleanup;
    return close.call(this);
  };
  try {
    await assert.rejects(createLibrary({ dataDir: root }), cause => {
      assert.ok(cause instanceof AggregateError);
      assert.equal(cause.cause, failure);
      assert.deepEqual(cause.errors, [failure, cleanup]);
      return true;
    });
  } finally {
    DatabaseSync.prototype.function = register;
    DatabaseSync.prototype.close = close;
    if (owned) close.call(owned);
  }
});

async function queryFixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-library-boundaries-'));
  const library = await createLibrary({ dataDir: root });
  const db = new DatabaseSync(path.join(root, 'library.sqlite3'));
  const civitai = new DatabaseSync(path.join(root, 'civitai.sqlite3'));
  const provenance = new DatabaseSync(path.join(root, 'asset-provenance.sqlite3'));
  civitai.exec('CREATE TABLE matches(asset_id TEXT PRIMARY KEY,revision TEXT NOT NULL,data TEXT NOT NULL)');
  provenance.exec('CREATE TABLE sources(sha256 TEXT NOT NULL,hidden INTEGER NOT NULL,data TEXT NOT NULL)');
  t.after(async () => {
    civitai.close(); provenance.close(); db.close(); await library.close();
    assert.equal(path.dirname(root), tmpdir());
    assert.ok(path.basename(root).startsWith('awiw-library-boundaries-'));
    await rm(root, { recursive: true, force: true });
  });
  const sourcePath = path.join(root, 'absent-models');
  insertSource(db, 'source', sourcePath);
  insertSource(db, 'offline-source', path.join(root, 'offline-models'), 'error');
  const ids = ['current', 'stale', 'retained', 'malformed', 'archive', 'hidden', 'unverified', 'offline'];
  ids.forEach((id, index) => insertModel(db, id, {
    hash: index.toString(16).repeat(64), sourceId: id === 'offline' ? 'offline-source' : 'source',
  }));
  const revision = id => {
    const model = library.getModel(id);
    return [model.id, model.path, model.sizeBytes, model.modifiedAt, model.hash].join('|');
  };
  const addMatch = (id, status, fileRevision = revision(id)) => {
    const value = { status, version: { baseModel: 'Qwen Image 2.1', modelName: 'Catalog sunrise', name: 'Verified version' } };
    civitai.prepare('INSERT INTO matches VALUES(?,?,?)').run(id, fileRevision, JSON.stringify(value));
  };
  addMatch('current', 'matched');
  addMatch('stale', 'matched', 'old-file-revision');
  addMatch('retained', 'unavailable');
  addMatch('offline', 'matched');
  civitai.prepare('INSERT INTO matches VALUES(?,?,?)').run('malformed', revision('malformed'), '{broken');
  for (const id of ['archive', 'hidden', 'unverified', 'offline']) {
    const hash = library.getModel(id).hash;
    provenance.prepare('INSERT INTO sources VALUES(?,?,?)').run(hash, id === 'hidden' ? 1 : 0, JSON.stringify({
      verified: id !== 'unverified', metadata: { name: 'Archive moonlight', version: 'Cached version' },
    }));
  }
  library.attachCivitaiMetadata();
  library.attachProvenanceMetadata();
  return { library, db };
}

test('library reads retain current provider revisions and verified provenance while excluding stale, hidden and offline evidence', async t => {
  const { library, db } = await queryFixture(t);
  const before = db.prepare('SELECT * FROM models ORDER BY id').all();
  const ids = query => library.listModels({ ...query, sort: 'name' }).items.map(item => item.id);
  assert.deepEqual(ids({ metadata: 'synced' }), ['archive', 'current', 'retained']);
  assert.deepEqual(ids({ metadata: 'missing' }), ['hidden', 'malformed', 'offline', 'stale', 'unverified']);
  assert.deepEqual(ids({ q: 'Catalog sunrise' }), ['current', 'retained']);
  assert.deepEqual(ids({ q: 'Archive moonlight' }), ['archive']);
  assert.deepEqual(ids({ family: 'QWEN21' }), ['current', 'retained']);
  assert.equal(library.getModel('current').family, 'QWEN21');
  assert.equal(library.getModel('stale').family, 'OTHER');
  assert.equal(library.getModel('offline').availability, 'unverified');
  const purposeCandidates=library.findModelPurposeCandidates({names:['current.safetensors','stale.safetensors','retained.safetensors','offline.safetensors']});
  assert.deepEqual(purposeCandidates.map(item=>item.id),['current','retained','stale']);
  assert.equal(purposeCandidates.find(item=>item.id==='current').familySource,'civitai');
  assert.equal(purposeCandidates.find(item=>item.id==='retained').family,'QWEN21');
  assert.equal(purposeCandidates.find(item=>item.id==='stale').family,'OTHER');
  for (const query of [{}, { metadata: 'synced' }, { q: 'Archive moonlight' }, { family: 'QWEN21', limit: 1 }, { offset: 1, limit: 2 }]) {
    const full = library.listModels(query), summary = library.listModels({ ...query, view: 'summary' });
    assert.deepEqual(summary.items, full.items.map(modelSummary));
    assert.equal(summary.total, full.total);
    assert.deepEqual(summary.facets, full.facets);
  }
  assert.deepEqual(db.prepare('SELECT * FROM models ORDER BY id').all(), before, 'Queries must not mutate indexed file identities or hash state.');
});

test('resource and identity reads keep availability rules and close rejection at the library service boundary', async t => {
  const { library } = await queryFixture(t);
  const model = library.getModel('offline');
  const resource = library.listResourceModels().find(item => item.id === 'offline');
  assert.equal(resource.availability, 'unverified');
  assert.equal(resource.path, model.path);
  assert.equal(resource.hashes[0].digest, model.hash.toUpperCase());
  assert.deepEqual(library.findModelsBySha256(model.hash.toUpperCase()).map(item => item.availability), ['unverified']);
  assert.deepEqual(library.findModelIdentityCandidates({ sha256s: [model.hash] }), []);
  const candidates = library.findModelIdentityCandidates({ sizeBytes: [256, 256] });
  assert.equal(candidates.length, 7);
  assert.ok(candidates.every(item => item.signature === 'saved-file'));
  await library.close();
  for (const read of [() => library.listModels(), () => library.getModel('current'), () => library.listResourceModels(), () => library.findModelsBySha256(model.hash), () => library.findModelIdentityCandidates(), () => library.findModelPurposeCandidates()]) {
    assert.throws(read, cause => cause.statusCode === 503);
  }
});
