import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createHubFixture } from './fixtures/model-hub.mjs';
import { createVideoStorageInspector, videoStorageVolumes, storageForVideoPath } from '../backend/comfy-video-storage.mjs';

const inventory = () => ({
  physical: [{ UniqueId: 'ssd-id', SerialNumber: 'SSD123', MediaType: 'SSD' }, { UniqueId: 'hdd-id', SerialNumber: 'HDD456', MediaType: 3 }],
  disks: [{ Number: 0, UniqueId: 'ssd-id', SerialNumber: 'SSD123' }, { Number: 1, UniqueId: 'hdd-id', SerialNumber: 'HDD456' }],
  partitions: [{ DiskNumber: 0, AccessPaths: ['C:\\'] }, { DiskNumber: 1, AccessPaths: ['D:\\', 'C:\\mounted-media\\'] }],
});

test('storage classification follows physical identity and longest volume mount, not drive letters', () => {
  const volumes = videoStorageVolumes(inventory());
  assert.equal(storageForVideoPath('D:\\models\\model.safetensors', volumes).mediaType, 'hdd');
  assert.equal(storageForVideoPath('C:\\models\\model.safetensors', volumes).mediaType, 'ssd');
  assert.equal(storageForVideoPath('C:\\mounted-media\\models\\model.safetensors', volumes).mediaType, 'hdd');
  assert.equal(storageForVideoPath('C:\\mounted-media-other\\model.safetensors', volumes).mediaType, 'ssd');
  assert.deepEqual(storageForVideoPath('Z:\\model.safetensors', volumes), { mediaType: 'unknown', drive: null });
  const ambiguous = inventory(); ambiguous.physical.push({ ...ambiguous.physical[1] });
  assert.equal(storageForVideoPath('D:\\model.safetensors', videoStorageVolumes(ambiguous)).mediaType, 'unknown');
  const unmatched = inventory(); unmatched.disks[1].UniqueId = ''; unmatched.disks[1].SerialNumber = '';
  assert.equal(storageForVideoPath('D:\\model.safetensors', videoStorageVolumes(unmatched)).mediaType, 'unknown');
});

test('video storage resolves exact filenames through Launcher extras and replacement roots', async t => {
  const f = await createHubFixture(t), extra = path.join(f.base, 'extra'), replacement = path.join(f.base, 'replacement');
  await mkdir(path.join(extra, 'diffusion_models', 'Video'), { recursive: true }); await mkdir(path.join(replacement, 'vae'), { recursive: true });
  const filename = path.join(extra, 'diffusion_models', 'Video', 'custom.safetensors'), vae = path.join(replacement, 'vae', 'video_vae.safetensors');
  await writeFile(filename, 'fixture'); await writeFile(vae, 'fixture');
  const yaml = path.join(f.base, 'extra-video.yaml');
  await writeFile(yaml, `video:\n  base_path: ${JSON.stringify(extra.replaceAll('\\', '/'))}\n  diffusion_models: diffusion_models\n`);
  f.context.launchConfig = { modelsDirectory: replacement, extraModelPathsConfigs: [yaml] };
  // The fixture's replacement models are on its SSD mount even when the
  // temporary workspace lives on another drive (for example D: on CI).
  const disks = inventory(); disks.partitions[0].AccessPaths.push(replacement + path.sep); disks.partitions[1].AccessPaths.push(extra + path.sep);
  let queries = 0;
  const inspector = createVideoStorageInspector({ getContext: () => f.context, queryInventory: async () => { queries++; return disks; } }); t.after(() => inspector.close());
  const request = [{ role: 'diffusion_models', name: 'Video/custom.safetensors' }, { role: 'vae', name: 'video_vae.safetensors' }, { role: 'diffusion_models', name: 'custom.safetensors' }];
  const data = await inspector.inspect('environment', request);
  assert.equal(data.models[0].path, filename); assert.equal(data.models[1].path, vae);
  if (process.platform === 'win32') { assert.equal(data.models[0].mediaType, 'hdd'); assert.equal(data.models[1].mediaType, 'ssd'); }
  assert.equal(data.models[2].path, null, 'basename-only guessing is not allowed');
  await inspector.inspect('environment', request); assert.equal(queries, 1);
});

test('unknown or denied device inventory stays unknown, shares in-flight work and backs off', async t => {
  const f = await createHubFixture(t); let queries = 0, clock = 1000;
  const inspector = createVideoStorageInspector({ getContext: () => f.context, clock: () => clock, queryInventory: async () => { queries++; await new Promise(resolve => setTimeout(resolve, 10)); throw new Error('Access denied'); } }); t.after(() => inspector.close());
  const request = [{ role: 'diffusion_models', name: 'missing.safetensors' }];
  const responses = await Promise.all([inspector.inspect('env', request), inspector.inspect('env', request)]);
  assert.equal(queries, 1); assert.equal(responses[0].models[0].mediaType, 'unknown'); assert.match(responses[0].issues[0], /unknown/);
  await inspector.inspect('env', request); assert.equal(queries, 1);
  clock += 31000; await inspector.inspect('env', request); assert.equal(queries, 2);
});

test('unresolved model configuration does not scan arbitrary paths or claim HDD status', async t => {
  let queried = false;
  const inspector = createVideoStorageInspector({ getContext: () => { throw new Error('ComfyUI folder not configured'); }, queryInventory: () => { queried = true; return inventory(); } }); t.after(() => inspector.close());
  const result = await inspector.inspect('env', [{ role: 'diffusion_models', name: '../secret' }, { role: 'diffusion_models', name: 'model.safetensors' }]);
  assert.equal(queried, false); assert.equal(result.models.length, 1); assert.equal(result.models[0].mediaType, 'unknown'); assert.equal(result.models[0].path, null);
});

test('duplicate execution filenames are reported as ambiguous instead of choosing an arbitrary path', async t => {
  const f = await createHubFixture(t), first = path.join(f.base, 'first'), second = path.join(f.base, 'second');
  await mkdir(first); await mkdir(second); await writeFile(path.join(first, 'model.safetensors'), 'a'); await writeFile(path.join(second, 'model.safetensors'), 'b');
  const inspector = createVideoStorageInspector({ getContext: () => f.context, resolvePaths: async () => ({ fingerprint: 'fixture', folders: { diffusion_models: [{ path: first }, { path: second }] } }), queryInventory: async () => inventory() }); t.after(() => inspector.close());
  const result = await inspector.inspect('env', [{ role: 'diffusion_models', name: 'model.safetensors' }]);
  assert.equal(result.models[0].path, null); assert.equal(result.models[0].ambiguous, true); assert.equal(result.models[0].candidates.length, 2);
});
