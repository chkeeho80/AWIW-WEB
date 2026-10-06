import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join, relative, resolve, sep, isAbsolute } from 'node:path';
import { tmpdir } from 'node:os';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { createAssetMovesService } from '../backend/asset-moves.mjs';
import { createAssetDeletionsService } from '../backend/asset-deletions.mjs';

const deferred = () => Promise.withResolvers();
const noNetwork = () => { throw new Error('Shutdown file tests must stay offline.'); };

async function fixture(t, kind) {
  const directory = await fs.mkdtemp(join(tmpdir(), 'awiw-file-shutdown-'));
  const dataDir = join(directory, 'data'), source = join(directory, 'source'), destination = join(directory, 'destination');
  await Promise.all([fs.mkdir(source), fs.mkdir(destination)]);
  const file = join(source, 'original.png');
  const bytes = await sharp({ create: { width: 4, height: 6, channels: 3, background: '#537868' } }).png().toBuffer();
  await fs.writeFile(file, bytes);
  const entered = deferred(), finish = deferred(), stopped = deferred();
  const app = await createApp({
    dataDir, civitaiOptions: { fetchImpl: noNetwork },
    httpShutdownOptions: { graceMs: 30, onDiagnostic() {} },
    serviceFactories: {
      gallery: async options => {
        const gallery = await createGalleryService({ ...options, preparationDelayMs: 60_000 }), stop = gallery.stop;
        gallery.stop = () => { stopped.resolve(); return stop(); };
        return gallery;
      },
      assetMoves: options => createAssetMovesService({ ...options, io: {
        link: (...args) => fs.link(...args),
        async unlink(path) { await fs.unlink(path); if (path === file) { entered.resolve(); await finish.promise; } },
      } }),
      assetDeletions: options => createAssetDeletionsService({ ...options,
        async removeFile(path, options) { await options.validate(); await fs.unlink(path); entered.resolve(); await finish.promise; },
      }),
    },
  });
  t.after(async () => {
    finish.resolve(); await app.close();
    const rel = relative(resolve(tmpdir()), resolve(directory));
    assert.ok(rel && !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep));
    await fs.rm(directory, { recursive: true, force: true });
  });
  const from = await app.gallery.addSource(source, { watch: false }), to = await app.gallery.addSource(destination, { watch: false });
  await app.gallery.waitForScans();
  const image = app.gallery.listImages().items[0];
  const { review } = kind === 'move' ? await app.assetMoves.review({ items: [{ kind: 'image', assetId: image.id }], destination: { sourceId: to.id } })
    : await app.assetDeletions.review({ kind: 'image', assetId: image.id, mode: 'permanent', deleteMetadata: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  const client = httpRequest({ host: '127.0.0.1', port: app.server.address().port,
    path: '/api/asset-' + (kind === 'move' ? 'moves' : 'deletions') + '/apply', method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' } });
  const disconnected = new Promise(resolve => client.once('close', resolve));
  client.on('error', () => {}); client.end(JSON.stringify({ reviewId: review.id, nonce: review.nonce }));
  t.after(() => client.destroy());
  await entered.promise;
  let closed = false;
  const closing = app.close().then(() => { closed = true; });
  await stopped.promise; await disconnected;
  assert.equal(closed, false, 'Disconnecting the HTTP response must not dispose Gallery before index commit.');
  finish.resolve(); await closing;
  return { dataDir, file, destination, bytes, from, to, image, review };
}

test('accepted image move finishes its durable index after shutdown disconnects the HTTP client', { timeout: 10_000 }, async t => {
  const f = await fixture(t, 'move'), db = new DatabaseSync(join(f.dataDir, 'gallery.sqlite3'), { readOnly: true });
  try {
    assert.deepEqual({ ...db.prepare('SELECT source_id,file,availability FROM images WHERE id=?').get(f.image.id) },
      { source_id: f.to.id, file: 'original.png', availability: 'available' });
    const receipt = JSON.parse(db.prepare('SELECT result FROM gallery_move_receipts WHERE operation_id=?').get(f.review.id + ':0').result);
    assert.equal(receipt.path, join(f.destination, 'original.png'));
    assert.deepEqual(await fs.readFile(receipt.path), f.bytes);
    await assert.rejects(fs.stat(f.file), { code: 'ENOENT' });
  } finally { db.close(); }
  const moves = new DatabaseSync(join(f.dataDir, 'asset-moves.sqlite3'), { readOnly: true });
  try { assert.equal(JSON.parse(moves.prepare('SELECT payload FROM moves WHERE id=?').get(f.review.id).payload).status, 'completed'); }
  finally { moves.close(); }
});

test('accepted image deletion records missing availability after shutdown disconnects the HTTP client', { timeout: 10_000 }, async t => {
  const f = await fixture(t, 'delete'), db = new DatabaseSync(join(f.dataDir, 'gallery.sqlite3'), { readOnly: true });
  try {
    assert.equal(db.prepare('SELECT availability FROM images WHERE id=?').get(f.image.id).availability, 'missing');
    const receipt = JSON.parse(db.prepare('SELECT result FROM gallery_deletion_receipts WHERE operation_id=?').get(f.review.id).result);
    assert.equal(receipt.availability, 'missing');
    await assert.rejects(fs.stat(f.file), { code: 'ENOENT' });
  } finally { db.close(); }
  const deletions = new DatabaseSync(join(f.dataDir, 'asset-deletions.sqlite3'), { readOnly: true });
  try { assert.equal(JSON.parse(deletions.prepare('SELECT payload FROM deletions WHERE id=?').get(f.review.id).payload).status, 'completed'); }
  finally { deletions.close(); }
});
