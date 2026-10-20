import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, writeFile, rm, rename, readdir, symlink, unlink } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import sharp from 'sharp';
import { createMcpImageEditSave } from '../backend/mcp-image-edit-save.mjs';
import { createGalleryService } from '../backend/gallery.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const requestId = '019a1111-2222-4333-8444-555555555555', resultId = 'edit_019a1111-2222-4333-8444-555555555555';
const signature = info => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].map(String).join(':');
const deferred = () => { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; };

async function fixture(t, { realGallery = false, lostReply = false } = {}) {
  const base = await ensureDevelopmentDirectory(process.cwd(), 'partner-assets-2026-10-19', 'edit-save-fixtures'), directory = await mkdtemp(join(base, 'fixture-'));
  const outputDirectory = join(directory, 'output', 'Image edits', 'MCP'), calls = [], cache = new Map();
  const buffer = await sharp({ create: { width: 48, height: 32, channels: 4, background: { r: 43, g: 99, b: 201, alpha: .35 } } }).png().withMetadata({ comments: ['exact materialized alpha'] }).toBuffer();
  let job = { status: 'complete', outputsFinalized: true, promptId: 'native-job', result: { id: resultId }, files: [{ filename: 'wrong-native.png', type: 'output' }] }, hold, failed = false;
  const gallery = realGallery ? await createGalleryService({ dataDir: join(directory, 'data'), preparationDelayMs: 60000 }) : null;
  const imageEdits = { getJob: async (environmentId, promptId) => { calls.push(['getJob', environmentId, promptId]); await hold?.promise; return job; },
    readSourceImage: async (environmentId, sourceId) => { calls.push(['readSourceImage', environmentId, sourceId]); return { buffer, name: 'wrong/name.png', width: 48, height: 32 }; } };
  const indexImageAsset = async (filename, options) => {
    calls.push(['index', filename, options]);
    const stat = await import('node:fs/promises').then(module => module.lstat(filename, { bigint: true })); assert.equal(options.expectedSignature, signature(stat));
    const receipt = gallery ? await gallery.indexImageAsset(filename, options) : cache.get(filename) || { assetId: 'image_fixture', sourceId: 'gallery_source_fixture' }; cache.set(filename, receipt);
    if (lostReply && !failed) { failed = true; throw Object.assign(new Error('Synthetic lost reply'), { statusCode: 504 }); }
    return receipt;
  };
  const create = () => createMcpImageEditSave({ outputDirectory, imageEdits, indexImageAsset }); let service = await create();
  t.after(async () => { await service.close(); await gallery?.close(); assert.ok(resolve(directory).startsWith(resolve(base) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { directory, outputDirectory, imageEdits, indexImageAsset, calls, buffer, gallery, get service() { return service; }, changeJob(value) { job = value; },
    hold() { hold = deferred(); return hold; }, async restart() { await service.close(); service = await create(); } };
}

test('exports exact materialized alpha PNG and existing Gallery registration reuses one asset across restart', async t => {
  const f = await fixture(t, { realGallery: true });
  const first = await f.service.save('environment', 'native-job', { requestId, name: 'Edited cat' }), target = join(f.outputDirectory, requestId + '.png');
  assert.ok(first.assetId); assert.ok(first.sourceId); assert.deepEqual(await readFile(target), f.buffer, 'no re-encoding or native pre-composite output can replace the materialized bytes');
  assert.equal((await sharp(await readFile(target)).metadata()).hasAlpha, true);
  assert.ok(f.calls.some(call => call[0] === 'readSourceImage' && call[2] === resultId));
  assert.equal(f.gallery.listImages().total, 1);
  assert.deepEqual(await f.service.save('environment', 'native-job', { requestId }), first);
  await f.restart(); assert.deepEqual(await f.service.save('environment', 'native-job', { requestId }), first);
  assert.equal(f.gallery.listImages().total, 1); assert.deepEqual(await readdir(f.outputDirectory), [requestId + '.png']);
});

test('response lost after indexing reconciles by the same fixed file and asset without overwriting it', async t => {
  const f = await fixture(t, { lostReply: true, realGallery: true });
  await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 504 });
  assert.equal(f.gallery.listImages().total, 1); const assetId = f.gallery.listImages().items[0].id;
  await f.restart(); const receipt = await f.service.save('environment', 'native-job', { requestId });
  assert.equal(receipt.assetId, assetId); assert.equal(f.gallery.listImages().total, 1); assert.deepEqual(await readFile(join(f.outputDirectory, requestId + '.png')), f.buffer);
});

test('simultaneous save shares one operation and refuses another job reusing that in-flight request', async t => {
  const f = await fixture(t), hold = f.hold();
  const a = f.service.save('environment', 'native-job', { requestId }), b = f.service.save('environment', 'native-job', { requestId });
  await assert.rejects(f.service.save('other-env', 'native-job', { requestId }), { statusCode: 409 }); hold.resolve();
  assert.deepEqual(await a, await b); assert.equal(f.calls.filter(value => value[0] === 'index').length, 1);
});

test('unsupported selectors, incomplete jobs, wrong results and existing different bytes never write or index', async t => {
  const f = await fixture(t);
  for (const [environment, prompt, value] of [[undefined, 'native-job', { requestId }], ['environment', undefined, { requestId }], ['environment', 'native-job', { requestId: '../private' }], ['environment', 'native-job', { requestId, path: 'C:/private' }]]) await assert.rejects(f.service.save(environment, prompt, value), { statusCode: 400 });
  for (const job of [{ status: 'running', outputsFinalized: false }, { status: 'complete', outputsFinalized: false, result: { id: resultId } }, { status: 'complete', outputsFinalized: true, result: { id: 'other-source' } }, { status: 'complete', outputsFinalized: true, promptId: 'other-job', result: { id: resultId } }]) { f.changeJob(job); await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 409 }); }
  assert.deepEqual(await readdir(f.outputDirectory), []); assert.equal(f.calls.filter(value => value[0] === 'index').length, 0);
  f.changeJob({ status: 'complete', outputsFinalized: true, promptId: 'native-job', result: { id: resultId } });
  const target = join(f.outputDirectory, requestId + '.png'); await writeFile(target, Buffer.from('user file'));
  await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 409 }); assert.equal(await readFile(target, 'utf8'), 'user file');
  const replaced = Buffer.from(f.buffer); replaced[replaced.length - 1] ^= 1; await writeFile(target, replaced);
  await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 409 }); assert.deepEqual(await readFile(target), replaced, 'same-sized different bytes also cannot be overwritten');
});

test('redirected or replaced output directory fails closed without exporting to the new root', async t => {
  const f = await fixture(t), old = f.outputDirectory + '-original';
  await rename(f.outputDirectory, old); await mkdir(f.outputDirectory);
  await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 409 }); assert.deepEqual(await readdir(f.outputDirectory), []);
  const redirected = join(f.directory, 'linked-output');
  try { await symlink(old, redirected, 'junction'); } catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) return; throw error; }
  await assert.rejects(createMcpImageEditSave({ outputDirectory: join(redirected, 'nested'), imageEdits: f.imageEdits, indexImageAsset: f.indexImageAsset }), { statusCode: 403 });
  await unlink(redirected);
});

test('close drains an accepted save and refuses further admissions', async t => {
  const f = await fixture(t), hold = f.hold(), saving = f.service.save('environment', 'native-job', { requestId });
  const closing = f.service.close(); await assert.rejects(f.service.save('environment', 'native-job', { requestId }), { statusCode: 503 });
  hold.resolve(); assert.ok((await saving).assetId); await closing;
});
