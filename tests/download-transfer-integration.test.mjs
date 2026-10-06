import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiService } from '../backend/civitai.mjs';
import { findAria2 } from '../backend/download-aria2.mjs';
import { fileIdentity } from '../backend/civitai-download.mjs';
import { createHubFixture, tinyHubCatalog } from './fixtures/model-hub.mjs';

const sha = data => createHash('sha256').update(data).digest('hex');
const payload = () => { const data = Buffer.alloc(32 * 1024 ** 2); for (let i = 0; i < data.length; i++) data[i] = i % 251; return data; };
const stateFor = () => ({ phase: 0, transferred: [0, 0], ranges: [[], []], metadata: 0 });
const policy = aria2 => ({ engine: 'auto', thresholdMiB: 1, aria2Path: aria2.path, connections: 4 });
async function until(predicate, message = 'The expected integration state did not arrive.') {
  for (let i = 0; i < 1500; i++) { const value = await predicate(); if (value) return value; await pause(10); }
  assert.fail(message);
}
async function realAria2(t) {
  const detected = await findAria2(process.env.ARIA2_TEST_EXECUTABLE || '');
  if (!detected) t.skip('Optional real-aria2 integration: install aria2c on PATH or set ARIA2_TEST_EXECUTABLE.');
  return detected;
}
function fileResponse(data, state, options = {}) {
  const phase = state.phase, range = options.headers?.Range || options.headers?.range;
  const match = range && /^bytes=(\d+)-(\d*)$/.exec(range);
  assert.ok(!range || match, 'Only validated single ranges reach the fake provider.');
  const start = match ? Number(match[1]) : 0, end = match?.[2] ? Number(match[2]) : data.length - 1;
  assert.ok(start <= end && end < data.length);
  state.ranges[phase].push(range || null);
  const headers = { 'Content-Length': String(end - start + 1), 'Accept-Ranges': 'bytes' };
  if (range) headers['Content-Range'] = `bytes ${start}-${end}/${data.length}`;
  let offset = start, stopped = false;
  const stream = new ReadableStream({ async pull(controller) {
    await pause(phase ? 1 : 40); if (stopped) return;
    if (options.signal?.aborted) { stopped = true; controller.error(new Error('Fixture request canceled.')); return; }
    const next = Math.min(offset + 64 * 1024, end + 1); state.transferred[phase] += next - offset;
    controller.enqueue(data.subarray(offset, next)); offset = next;
    if (offset > end) { stopped = true; controller.close(); }
  }, cancel() { stopped = true; } });
  return new Response(stream, { status: range ? 206 : 200, headers });
}

function markRunning(databasePath, id, update = () => {}) {
  const db = new DatabaseSync(databasePath);
  try {
    const job = JSON.parse(db.prepare('SELECT data FROM jobs WHERE id=?').get(id).data);
    job.status = 'running'; if (job.files?.[0]) job.files[0].status = 'running';
    update(job);
    db.prepare('UPDATE jobs SET data=? WHERE id=?').run(JSON.stringify(job), id);
  } finally { db.close(); }
}

test('real aria2 Civitai hard restart recovers its owned Windows temporary control and retry resumes missing ranges', { timeout: 60000 }, async t => {
  const aria2 = await realAria2(t); if (!aria2) return;
  const bytes = payload(), state = stateFor(), base = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'awiw-civitai-aria-integration-')));
  const dataDir = path.join(base, 'data'), destination = path.join(base, 'models'); await fs.mkdir(destination);
  let scans = 0, service;
  const library = { listSources: () => [{ id: 'fixture-source', path: destination }], listResourceModels: () => [],
    listModels: () => ({ items: [], total: 0 }), scanSource: async () => { scans++; return { status: 'complete' }; } };
  const version = { id: 11, modelId: 10, name: 'Fixture version', images: [], files: [{ id: 12, name: 'fixture.safetensors', type: 'Model', sizeKB: bytes.length / 1024,
    metadata: { format: 'SafeTensor', fp: 'fp16' }, hashes: { SHA256: sha(bytes).toUpperCase() } }] };
  const options = { dataDir, library, fetchImpl: async (url, request = {}) => {
    if (String(url).includes('/api/v1/model-versions/11')) { state.metadata++; return Response.json(version); }
    if (String(url).includes('/api/v1/models/10')) return Response.json({ id: 10, name: 'Fixture model' });
    assert.ok(String(url).includes('/api/download/models/11'), 'Only fixture metadata and download paths are used.');
    return fileResponse(bytes, state, request);
  } };
  service = await createCivitaiService(options);
  t.after(async () => { await service.close(); const relative = path.relative(os.tmpdir(), base);
    assert.ok(relative && !relative.startsWith('..') && !path.isAbsolute(relative)); await fs.rm(base, { recursive: true, force: true }); });
  await service.operations.saveSettings({ downloadTransfer: policy(aria2) });
  const started = await service.operations.startDownload({ versionId: 11, fileId: 12, sourceId: 'fixture-source' });
  await until(() => state.transferred[0] >= 2 * 1024 ** 2); await pause(1200);
  await service.operations.cancelDownloadJob({ jobId: started.id });
  const canceled = await until(() => service.jobs().find(job => job.id === started.id && job.status === 'cancelled'));
  assert.equal(canceled.transfer.engine, 'aria2'); assert.equal(canceled.resumeAvailable, true);
  const stage = canceled.staging, originalIdentity = (await fs.stat(stage.path, { bigint: true })).ino;
  assert.ok((await fs.stat(stage.path + '.aria2')).size > 0); assert.ok(state.transferred[0] < bytes.length);
  await assert.rejects(fs.stat(path.join(destination, 'fixture.safetensors')), { code: 'ENOENT' }); assert.equal(scans, 0);
  await service.close();
  // aria2 1.37 can leave the saved checkpoint under .aria2__temp when Windows
  // exits before its control-file rename. Persist that exact owned receipt and
  // simulate a process ending before the final job-status write.
  const controlTemporary = stage.path + '.aria2__temp';
  await fs.rename(stage.path + '.aria2', controlTemporary);
  const controlTemporaryIdentity = fileIdentity(await fs.stat(controlTemporary, { bigint: true }));
  markRunning(path.join(dataDir, 'civitai.sqlite3'), started.id, job => {
    job.staging.controlTemporaryIdentity = controlTemporaryIdentity; delete job.staging.controlIdentity;
    job.staging.resumable = true; job.staging.sizeBytes = bytes.length; job.resumeAvailable = false;
  });
  service = await createCivitaiService(options);
  const recovered = service.jobs().find(job => job.id === started.id);
  assert.equal(recovered.status, 'interrupted'); assert.equal(recovered.resumeAvailable, true);
  assert.equal(recovered.staging.controlIdentity.ino, controlTemporaryIdentity.ino);
  assert.equal(String((await fs.stat(stage.path + '.aria2', { bigint: true })).ino), controlTemporaryIdentity.ino);
  await assert.rejects(fs.stat(controlTemporary), { code: 'ENOENT' });
  const beforeRetry = state.transferred[0]; await pause(100); assert.equal(state.transferred[0], beforeRetry, 'Restart never silently starts downloading.');
  state.phase = 1; const beforeMetadata = state.metadata, retried = await service.operations.retryJob({ jobId: started.id });
  const complete = await until(() => service.jobs().find(job => job.id === retried.id && ['complete', 'failed'].includes(job.status)));
  assert.equal(complete.status, 'complete', complete.error); assert.equal(complete.committed, true); assert.equal(complete.transfer.resumed, true);
  assert.ok(state.metadata > beforeMetadata, 'Retry rechecks provider metadata.');
  assert.ok(state.ranges[1].some(range => range && Number(/^bytes=(\d+)/.exec(range)[1]) > 0), 'Retry requests missing ranges.');
  assert.ok(state.transferred[1] < bytes.length, `Resume transferred ${state.transferred[1]} of ${bytes.length} bytes.`);
  const target = path.join(destination, 'fixture.safetensors'); assert.equal(sha(await fs.readFile(target)), sha(bytes));
  assert.equal((await fs.stat(target, { bigint: true })).ino, originalIdentity); assert.equal(scans, 1);
  assert.deepEqual(await fs.readdir(destination), ['fixture.safetensors']);
});

test('real aria2 Model Hub cancellation survives restart and fresh review resumes the exact file before publication', { timeout: 60000 }, async t => {
  const aria2 = await realAria2(t); if (!aria2) return;
  const bytes = payload(), state = stateFor(), { catalog } = tinyHubCatalog(), spec = catalog.bundles[0].components[0].variants[0];
  spec.sizeBytes = bytes.length; spec.sha256 = sha(bytes);
  const f = await createHubFixture(t, { serviceOptions: { catalog, getDownloadTransfer: () => policy(aria2) },
    fetchOptions: { download: (url, options) => fileResponse(bytes, state, options) } });
  f.payloads.set(spec.path, bytes);
  const request = { ...f.request, files: f.request.files.slice(0, 1) }, review = await f.service().operations.reviewDownload(request);
  const started = await f.service().operations.startDownload({ reviewId: review.reviewId });
  await until(() => state.transferred[0] >= 2 * 1024 ** 2); await pause(1200);
  await f.service().operations.cancelDownload(started.id);
  const canceled = await until(async () => (await f.service().operations.listJobs()).find(job => job.id === started.id && job.status === 'canceled'));
  assert.equal(canceled.transfer.engine, 'aria2'); assert.equal(canceled.resumeAvailable, true); assert.equal(canceled.retryMode, 'resume-incomplete-files');
  const folder = path.dirname(canceled.files[0].destination), named = (await fs.readdir(folder)).find(name => name.endsWith('.part'));
  const stage = path.join(folder, named), originalIdentity = (await fs.stat(stage, { bigint: true })).ino;
  assert.ok((await fs.stat(stage + '.aria2')).size > 0); assert.ok(state.transferred[0] < bytes.length);
  await assert.rejects(fs.stat(canceled.files[0].destination), { code: 'ENOENT' });
  await f.service().close(); markRunning(path.join(f.dataDir, 'comfy-model-hub', 'hub.sqlite3'), started.id); await f.reopen();
  const recovered = (await f.service().operations.listJobs()).find(job => job.id === started.id);
  assert.equal(recovered.status, 'interrupted'); assert.equal(recovered.resumeAvailable, true);
  const beforeRetry = state.transferred[0]; await pause(100); assert.equal(state.transferred[0], beforeRetry);
  state.phase = 1; const beforeMetadata = f.calls.filter(call => call.url.includes('/api/models/')).length;
  const retried = await f.service().operations.retryDownload(started.id);
  const complete = await until(async () => (await f.service().operations.listJobs()).find(job => job.id === retried.id && ['complete', 'failed'].includes(job.status)));
  assert.equal(complete.status, 'complete', complete.error); assert.equal(complete.transfer.resumed, true);
  assert.ok(f.calls.filter(call => call.url.includes('/api/models/')).length > beforeMetadata, 'Retry creates a fresh official-file review.');
  assert.ok(state.ranges[1].some(range => range && Number(/^bytes=(\d+)/.exec(range)[1]) > 0));
  assert.ok(state.transferred[1] < bytes.length, `Resume transferred ${state.transferred[1]} of ${bytes.length} bytes.`);
  const target = complete.files[0].destination; assert.equal(sha(await fs.readFile(target)), sha(bytes));
  assert.equal((await fs.stat(target, { bigint: true })).ino, originalIdentity); assert.equal(complete.completedBytes, bytes.length);
  assert.deepEqual(await fs.readdir(folder), [spec.filename]);
});
