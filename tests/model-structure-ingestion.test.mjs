import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { createLibrary } from '../backend/library.mjs';
import { inspectModel } from '../backend/metadata.mjs';
import { modelSummary } from '../backend/model-summary.mjs';
import { createModelQueries } from '../backend/model-queries.mjs';
import { createModelPurposeCatalog } from '../backend/model-purpose-catalog.mjs';
import { createModelAssetCatalog } from '../backend/model-asset-catalog.mjs';
import { lotusHeader } from './helpers/model-structure-fixtures.mjs';

async function sparseModel(filename, tensors = lotusHeader(), metadata = {}) {
  let offset = 0;
  const header = { __metadata__: metadata };
  for (const [key, tensor] of Object.entries(tensors)) {
    const bytes = tensor.shape.reduce((total, dimension) => total * dimension, 2);
    header[key] = { dtype: 'F16', shape: tensor.shape, data_offsets: [offset, offset + bytes] }; offset += bytes;
  }
  const encoded = Buffer.from(JSON.stringify(header)), length = Buffer.alloc(8);
  length.writeBigUInt64LE(BigInt(encoded.length));
  const handle = await fs.open(filename, 'w');
  try { await handle.write(Buffer.concat([length, encoded])); await handle.truncate(8 + encoded.length + offset); }
  finally { await handle.close(); }
}

async function fixture(t) {
  const temporary = await fs.realpath(tmpdir()), root = await fs.mkdtemp(path.join(temporary, 'awiw-model-structure-ingestion-'));
  const folder = path.join(root, 'imports'), dataDir = path.join(root, 'data'); await fs.mkdir(folder);
  const library = await createLibrary({ dataDir });
  const identity = value => value;
  const queries = createModelQueries({ library, civitai: { decorate: identity, decorateSummaries: identity }, hashEnrichment: { decorateModel: identity }, assetProvenance: { decorate: identity } });
  const assets = createModelAssetCatalog({ library, modelQueries: queries });
  t.after(async () => {
    assets.close(); await library.close();
    const relative = path.relative(temporary, root);
    assert.ok(relative && !path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep) && path.basename(root).startsWith('awiw-model-structure-ingestion-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const scan = async (source, options) => { await library.scanSource(source.id, options); const done = await library.waitForScan(source.id); assert.equal(done.status, 'ready', done.error); return done; };
  return { root, folder, dataDir, library, assets, queries, scan, catalog: createModelPurposeCatalog() };
}

test('renamed task-conditioned imports keep the same structural purpose through inspection, indexing, summaries and candidates', async t => {
  const f = await fixture(t), names = ['holiday-backup.safetensors', 'unrelated-object.safetensors'];
  for (const [index, filename] of names.entries()) {
    const full = path.join(f.folder, filename); await sparseModel(full, lotusHeader(index ? 8 : 4));
    const detail = await inspectModel(full, { sourceRoot: f.folder });
    assert.equal(detail.metadataError, null); assert.equal(detail.modelStructure.architecture, 'lotus-task-unet');
    assert.deepEqual(f.catalog.classify(detail).purposes, ['image']);
  }
  const source = await f.library.addSource(f.folder); await f.scan(source);
  const full = f.library.listModels({ sort: 'name' }), summary = f.library.listModels({ sort: 'name', view: 'summary' });
  assert.deepEqual(summary.items, full.items.map(modelSummary)); assert.equal(full.total, 2);
  const candidates = f.library.findModelPurposeCandidates({ names }); assert.equal(candidates.length, 2);
  for (const row of [...full.items, ...summary.items, ...candidates]) {
    assert.equal(row.modelStructure.role, 'image-processing'); assert.equal(row.modelStructure.evidence.length, 8);
    assert.deepEqual(f.catalog.classify(row).purposes, ['image']);
  }
  const browser = await f.assets.list({ purpose: 'image' }); assert.equal(browser.total, 2);
  for (const row of browser.items) { assert.equal(row.modelUsage, 'image-processing'); assert.equal(row.purposeEvidence[0].source, 'model-structure'); }
  assert.equal((await f.assets.list({ purpose: 'unknown' })).total, 0);
});

test('revision-one cache is reinspected within its selected scope while retaining IDs, file signatures and verified hashes', async t => {
  const f = await fixture(t), filename = path.join(f.folder, 'opaque-name.safetensors');
  await sparseModel(filename); await sparseModel(path.join(f.folder, 'not-requested.safetensors'));
  const source = await f.library.addSource(f.folder); await f.scan(source);
  const row = f.library.listModels().items.find(item => item.path === filename);
  await f.library.hashModel(row.id, { profile: 'sha256' }); await f.library.waitForHash(row.id);
  const db = new DatabaseSync(path.join(f.dataDir, 'library.sqlite3'));
  try {
    const before = db.prepare('SELECT id,signature,hash,hashes,hash_status,hash_profile_version,modified_at,size_bytes FROM models WHERE id=?').get(row.id);
    assert.equal(before.hash_status, 'ready'); assert.match(before.hash, /^[a-f0-9]{64}$/);
    for (const stored of db.prepare('SELECT id,metadata_details FROM models').all()) {
      const details = JSON.parse(stored.metadata_details); delete details.modelStructure;
      db.prepare('UPDATE models SET metadata_revision=1,metadata_details=? WHERE id=?').run(JSON.stringify(details), stored.id);
    }
    assert.deepEqual(f.catalog.classify(f.library.getModel(row.id)).purposes, ['unknown']);
    await f.scan(source, { paths: [filename] });
    const after = db.prepare('SELECT id,signature,hash,hashes,hash_status,hash_profile_version,modified_at,size_bytes FROM models WHERE id=?').get(row.id);
    assert.deepEqual(after, before, 'An inspection-cache upgrade must not rewrite file identity or hash state.');
    assert.equal(db.prepare('SELECT metadata_revision FROM models WHERE id=?').get(row.id).metadata_revision, 2);
    const untouched = db.prepare('SELECT metadata_revision,availability FROM models WHERE id<>?').get(row.id);
    assert.deepEqual({ ...untouched }, { metadata_revision: 1, availability: 'available' });
    assert.deepEqual(f.catalog.classify(f.library.getModel(row.id)).purposes, ['image']);
    assert.equal(f.library.findModelPurposeCandidates({ names: [path.basename(filename)] })[0].modelStructure.role, 'image-processing');
  } finally { db.close(); }
});

test('an incomplete or shape-conflicting structure remains unclassified despite a suggestive name or metadata declaration', async t => {
  const f = await fixture(t), missing = lotusHeader(), conflicting = lotusHeader();
  delete missing['conv_out.weight']; conflicting['conv_out.weight'].shape = [8, 320, 3, 3];
  for (const [name, header] of [['lotus-depth.safetensors', missing], ['sam3-selection.safetensors', conflicting]]) {
    const filename = path.join(f.folder, name);
    await sparseModel(filename, header, { architecture: 'lotus-task-unet', purpose: 'image', modelStructure: JSON.stringify({ version: 1, source: 'tensor', role: 'image-processing' }) });
    const inspection = await inspectModel(filename, { sourceRoot: f.folder });
    assert.equal(inspection.metadataError, null, 'The fixture is structurally valid safetensors, with insufficient classification evidence.');
    assert.equal(inspection.modelStructure, undefined);
  }
  const source = await f.library.addSource(f.folder); await f.scan(source);
  for (const row of f.library.listModels().items) { assert.equal(row.modelStructure, undefined); assert.deepEqual(f.catalog.classify(row).purposes, ['unknown']); }
  assert.equal((await f.assets.list({ purpose: 'unknown' })).total, 2);
  assert.equal((await f.assets.list({ purpose: 'image' })).total, 0);
});
