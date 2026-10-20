import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createComfyMusicSources } from '../backend/comfy-music-sources.mjs';

async function fixture(t) {
  const root = await fs.mkdtemp(path.join(tmpdir(), 'awiw-music-source-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cache = path.join(root, 'cache'), comfy = path.join(root, 'comfy'), original = path.join(root, 'original.flac');
  const bytes = Buffer.from('This fixture is copied, never synthesized.'); await fs.writeFile(original, bytes); await fs.mkdir(path.join(comfy, 'input'), { recursive: true });
  let revision = 'a'.repeat(64), available = true, reads = 0;
  const options = { directory: cache, resolveAsset: async assetId => { assert.equal(assetId, 'image_original'); if (!available) throw Object.assign(Error('Source missing'), { statusCode: 409 }); reads++;
    const expected = revision; return { path: original, filename: 'Original.flac', mimeType: 'audio/flac', revision: expected,
      assertCurrent: async () => { if (!available || expected !== revision) throw Object.assign(Error('Source changed'), { statusCode: 409 }); } }; },
  inspectAudio: async () => ({ duration: 40, sampleRate: 48000, channels: 2 }) };
  const service = await createComfyMusicSources(options); t.after(() => service.close());
  const environment = { id: 'studio', url: 'http://127.0.0.1:8189', root: comfy };
  const connection = { system: { system: { os: process.platform, argv: [path.join(comfy, 'main.py')] } } };
  return { root, cache, comfy, original, bytes, options, service, environment, connection, get reads() { return reads; }, change: () => { revision = 'b'.repeat(64); }, missing: () => { available = false; } };
}

test('Music sources preserve original audio, deduplicate concurrent imports, survive restart and expose safe readonly metadata', async t => {
  const f = await fixture(t);
  const [first, second] = await Promise.all([f.service.source('studio', { assetId: 'image_original' }), f.service.source('studio', { assetId: 'image_original' })]);
  assert.equal(first.id, second.id); assert.equal(first.duration, 40); assert.equal(first.revision, 'a'.repeat(64));
  assert.equal(first.name, 'Original.flac'); assert.equal(first.assetId, 'image_original'); assert.ok(first.url.endsWith('/file'));
  assert.equal(JSON.stringify(first).includes(f.root), false); assert.equal(Object.hasOwn(first, 'path'), false);
  assert.deepEqual(await fs.readFile(f.original), f.bytes);
  const opened = await f.service.open('studio', first.id); try { assert.equal(opened.mime, 'audio/flac'); assert.deepEqual(await opened.handle.readFile(), f.bytes); } finally { await opened.handle.close(); }
  await f.service.close(); const restarted = await createComfyMusicSources(f.options); t.after(() => restarted.close());
  assert.deepEqual(await restarted.get('studio', first.id), first);
  await assert.rejects(restarted.get('other', first.id), error => error.statusCode === 404);
});

test('Music source staging binds exact registered revision and validates local input ownership without overwriting another file', async t => {
  const f = await fixture(t), source = await f.service.source('studio', { assetId: 'image_original' }); let guards = 0;
  assert.deepEqual(await f.service.readiness(f.environment, f.connection), { ready: true });
  const staged = await f.service.stage('studio', source.assetId, f.environment, f.connection, { expectedRevision: source.revision, beforeMutation: async () => { guards++; } });
  assert.match(staged.file, /^awiw_music_[a-f0-9]{64}\.flac$/); assert.equal(staged.revision, source.revision); assert.ok(guards >= 2);
  const target = path.join(f.comfy, 'input', staged.file); assert.deepEqual(await fs.readFile(target), f.bytes); assert.deepEqual(await fs.readFile(f.original), f.bytes);
  assert.ok((await fs.readdir(path.join(f.comfy, 'input'))).includes(staged.file), 'native flat LoadAudio enumeration can discover the prepared file');
  assert.equal(staged.file.includes('/'), false);
  assert.equal((await f.service.stage('studio', source.assetId, f.environment, f.connection, { expectedRevision: source.revision })).file, staged.file);
  await fs.writeFile(target, Buffer.alloc(f.bytes.length, 1));
  await assert.rejects(f.service.stage('studio', source.assetId, f.environment, f.connection, { expectedRevision: source.revision }), error => error.statusCode === 409);
  assert.deepEqual(await fs.readFile(target), Buffer.alloc(f.bytes.length, 1), 'a conflicting native input is never overwritten');
  f.change(); await assert.rejects(f.service.inspect('studio', source.assetId, source.revision), error => error.statusCode === 409);
});

test('Music sources reject raw paths, stale/missing originals, changed caches and unbound remote inputs', async t => {
  const f = await fixture(t);
  for (const body of [{ assetId: 'image_original', path: f.original }, { assetId: '../escape' }, { dataUrl: 'data:audio/flac;base64,AA==' }]) await assert.rejects(f.service.source('studio', body), error => error.statusCode === 400);
  const source = await f.service.source('studio', { assetId: 'image_original' });
  assert.equal((await f.service.readiness({ ...f.environment, url: 'https://example.org' }, f.connection)).ready, false);
  await assert.rejects(f.service.stage('studio', source.assetId, { ...f.environment, url: 'https://example.org' }, f.connection), error => error.statusCode === 409);
  await fs.writeFile(path.join(f.cache, source.id + '.flac'), 'changed'); await assert.rejects(f.service.get('studio', source.id), error => error.statusCode === 409);
  f.missing(); await assert.rejects(f.service.source('studio', { assetId: 'image_original' }), error => error.statusCode === 409);
});
