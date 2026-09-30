import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createGalleryService } from '../backend/gallery.mjs';
import { createComfyVideoAssetResolver } from '../backend/comfy-video-asset-resolver.mjs';

const status = code => error => error.statusCode === code;
async function fixture(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-video-asset-')), root = path.join(folder, 'originals');
  await fs.mkdir(root);
  const file = path.join(root, 'clip.mp4'), bytes = Buffer.from('synthetic file; resolver validates identity and type, FFprobe validates stream later');
  await fs.writeFile(file, bytes);
  await fs.writeFile(path.join(root, 'still.png'), Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  const gallery = await createGalleryService({ dataDir: path.join(folder, 'gallery'), preparationDelayMs: 60000, watchDebounceMs: 60000 });
  const source = await gallery.addSource(root);
  await gallery.waitForScans();
  await gallery.handle({ method: 'POST', path: `/api/gallery/sources/${source.id}/watch`, body: { enabled: false } });
  const asset = gallery.listImages().items.find(item => item.file === 'clip.mp4');
  const resolver = createComfyVideoAssetResolver({ gallery });
  t.after(async () => {
    await gallery.close();
    const resolved = path.resolve(folder);
    assert.ok(path.dirname(resolved) === path.resolve(tmpdir()) && path.basename(resolved).startsWith('awiw-video-asset-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return { folder, root, file, bytes, gallery, source, asset, resolver };
}

test('registered Gallery video resolves by opaque ID without reading video-sized buffers or changing the original', async t => {
  const x = await fixture(t), opened = await x.resolver.resolve(x.asset.id);
  assert.equal(opened.path, x.file);
  assert.equal(opened.filename, 'clip.mp4');
  assert.equal(opened.mimeType, 'video/mp4');
  assert.match(opened.revision, /^[a-f0-9]{64}$/);
  await opened.assertCurrent();
  assert.deepEqual(await fs.readFile(x.file), x.bytes);
  assert.equal((await x.resolver.resolve(x.asset.id)).revision, opened.revision);
  for (const id of ['../clip.mp4', x.file, 'https://example.com/clip.mp4', { path: x.file }]) await assert.rejects(x.resolver.resolve(id), status(400));
  const image = x.gallery.listImages().items.find(item => item.file === 'still.png');
  await assert.rejects(x.resolver.resolve(image.id), status(400));
  await assert.rejects(x.resolver.resolve('image_missing'), status(404));
});

test('stale, rescanned and missing originals never silently satisfy an old source revision', async t => {
  const x = await fixture(t), original = await x.resolver.resolve(x.asset.id);
  await fs.appendFile(x.file, 'changed');
  await assert.rejects(original.assertCurrent(), status(409));
  await assert.rejects(x.resolver.resolve(x.asset.id), status(409));
  await x.gallery.scanSource(x.source.id); await x.gallery.waitForScans();
  const changed = await x.resolver.resolve(x.asset.id);
  assert.notEqual(changed.revision, original.revision);
  await assert.rejects(original.assertCurrent(), status(409));
  await fs.rename(x.file, path.join(x.root, 'moved.mp4'));
  await assert.rejects(changed.assertCurrent(), status(409));
  await x.gallery.scanSource(x.source.id); await x.gallery.waitForScans();
  await assert.rejects(x.resolver.resolve(x.asset.id), status(409));
  assert.ok((await fs.stat(path.join(x.root, 'moved.mp4'))).size > 0, 'Resolver never deletes originals');
});

test('a replaced Gallery root cannot redirect an asset through a junction', async t => {
  const x = await fixture(t), old = await x.resolver.resolve(x.asset.id);
  const moved = path.join(x.folder, 'actual-originals');
  await fs.rename(x.root, moved);
  try { await fs.symlink(moved, x.root, process.platform === 'win32' ? 'junction' : 'dir'); }
  catch (error) { if (error.code === 'EPERM') { t.skip('Directory links are unavailable'); return; } throw error; }
  await assert.rejects(x.resolver.resolve(x.asset.id), error => [403, 409].includes(error.statusCode));
  await assert.rejects(old.assertCurrent(), error => [403, 409].includes(error.statusCode));
  assert.deepEqual(await fs.readFile(path.join(moved, 'clip.mp4')), x.bytes);
});

test('unavailable registration and out-of-root records fail before opening a file', async t => {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-video-asset-'));
  t.after(async () => { assert.ok(path.dirname(path.resolve(folder)) === path.resolve(tmpdir())); await fs.rm(folder, { recursive: true, force: true }); });
  let asset = { id: 'image_one', path: path.join(folder, 'clip.mp4'), root: path.join(folder, 'root'), name: 'clip.mp4', availability: 'missing' }, calls = 0;
  const resolver = createComfyVideoAssetResolver({ gallery: { getDeletionAsset: () => asset, handle() { calls++; assert.fail('Unsafe original must never be opened'); } } });
  await assert.rejects(resolver.resolve('image_one'), status(409));
  asset = { ...asset, availability: 'available' };
  await assert.rejects(resolver.resolve('image_one'), status(403));
  assert.equal(calls, 0);
});
