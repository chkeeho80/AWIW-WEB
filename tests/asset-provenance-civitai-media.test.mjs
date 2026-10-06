import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createApp } from '../server.mjs';

test('current Civitai provenance reuses the cached model cover while its upstream is offline', async t => {
  const root = await mkdtemp(path.join(tmpdir(), 'awiw-provenance-cover-'));
  const folder = path.join(root, 'checkpoints'), dataDir = path.join(root, 'data');
  await mkdir(folder);
  const header = Buffer.from(JSON.stringify({ tensor: { dtype: 'F32', shape: [1], data_offsets: [0, 4] } }));
  const size = Buffer.alloc(8); size.writeBigUInt64LE(BigInt(header.length));
  await writeFile(path.join(folder, 'music.safetensors'), Buffer.concat([size, header, Buffer.alloc(4)]));
  let fetches = 0;
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: async () => { fetches++; throw new Error('Provider offline'); } }, provenanceOptions: { fetchImpl: async () => { fetches++; throw new Error('Provider offline'); } } });
  t.after(async () => {
    await app.close();
    assert.equal(path.dirname(root), tmpdir()); assert.ok(path.basename(root).startsWith('awiw-provenance-cover-'));
    await rm(root, { recursive: true, force: true });
  });
  app.activity.stop();
  const source = await app.library.addSource(folder);
  await app.library.scanSource(source.id); await app.library.waitForScan(source.id);
  const original = app.library.listModels().items[0];
  await app.library.hashModel(original.id, { profile: 'sha256' }); await app.library.waitForHash(original.id);
  const model = app.library.getModel(original.id);
  const imageUrl = 'https://image.civitai.com/example/asset/original=true/cover.jpeg';
  const version = app.civitai.storeVersion({ id: 11, modelId: 22, name: 'INT8', modelName: 'Music model', type: 'Checkpoint',
    files: [{ id: 33, name: model.file, hashes: { SHA256: model.hash.toUpperCase() } }],
    images: [{ type: 'image', url: imageUrl, width: 4, height: 6, nsfwLevel: 1 }],
  });
  const previewUrl = version.images[0].previewUrl, mediaId = previewUrl.split('/').at(-1);
  const png = await sharp({ create: { width: 4, height: 6, channels: 3, background: '#445566' } }).png().toBuffer();
  await writeFile(path.join(dataDir, 'civitai-media', mediaId), png);
  const db = new DatabaseSync(path.join(dataDir, 'civitai.sqlite3'));
  try {
    db.prepare('UPDATE media SET mime=?,path=? WHERE id=?').run('image/png', mediaId, mediaId);
    const revision = [model.id, model.path, model.sizeBytes, model.modifiedAt, model.hash].join('|');
    db.prepare('INSERT INTO matches VALUES(?,?,?)').run(model.id, revision, JSON.stringify({ status: 'matched', checkedAt: version.checkedAt, version, fileId: 33, algorithm: 'SHA256', digest: model.hash.toUpperCase() }));
  } finally { db.close(); }

  const metadataBefore = structuredClone(model.metadata), provenance = app.assetProvenance.read(model.id);
  const current = provenance.sources.find(item => item.provider === 'civitai');
  assert.equal(current.verified, true); assert.equal(current.metadata.images[0].url, imageUrl);
  assert.equal(current.metadata.images[0].previewUrl, previewUrl);
  const detail = app.modelQueries.read(model.id);
  assert.equal(detail.remotePreview, previewUrl); assert.equal(detail.remotePreviewSource, 'civitai');
  assert.equal(detail.remoteMedia.posterUrl, previewUrl); assert.equal(detail.hasPreview, false);
  assert.deepEqual(detail.metadata, metadataBefore);
  assert.equal(app.modelQueries.list({ view: 'summary' }).items[0].remotePreview, previewUrl);
  const cached = await app.civitai.handle({ method: 'GET', path: previewUrl });
  try { assert.equal(cached.file.mime, 'image/png'); assert.deepEqual(await cached.file.handle.readFile(), png); }
  finally { await cached.file.handle.close(); }
  assert.equal(fetches, 0, 'The known cover must not enter a second provenance download/cache.');

  await app.civitai.handle({ method: 'POST', path: '/api/civitai/settings', body: { mediaEnabled: false } });
  assert.equal(app.assetProvenance.read(model.id).sources[0].metadata.images[0].previewUrl, null);
  assert.equal(app.modelQueries.read(model.id).remotePreview, null);
  assert.equal(fetches, 0);
});
