import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { createCivitaiService } from '../backend/civitai.mjs';
import { writeAll, fileIdentity } from '../backend/civitai-download.mjs';
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const bytes = Buffer.from('a complete verified model download fixture');
const digest = createHash('sha256').update(bytes).digest('hex').toUpperCase();

async function fixture(t) {
  const temp = await fs.mkdtemp(join(tmpdir(), 'awiw-civitai-download-')), destination = join(temp, 'models'), dataDir = join(temp, 'data'); await fs.mkdir(destination);
  const state = { scans: 0, calls: [], mode: 'success', source: { id: 'source-fixture', path: destination }, bodyStarted: false };
  const library = { listModels: () => ({ items: [], total: 0 }), listSources: () => state.source ? [state.source] : [], scanSource: async () => { state.scans++; if (state.scanError) throw new Error('fixture scan error'); if (state.scanWait) await state.scanWait; return { status: 'complete' }; } };
  const fetchImpl = async (url, options) => {
    state.calls.push({ url, headers: options.headers });
    if (url.includes('/api/v1/model-versions/')) return Response.json({ id: 11, modelId: 10, name: 'V1', files: [{ id: 12, name: state.filename || 'download.safetensors', type: 'Model', sizeKB: bytes.length / 1024, metadata: { format: 'SafeTensor', fp: 'fp16' }, hashes: { SHA256: state.hash || digest } }], images: [] });
    if (url.includes('/api/v1/models/10')) return Response.json({ id: 10, name: 'Fixture model' });
    if (url.includes('/api/download/models/') && state.redirect) return new Response(null, { status: 302, headers: { location: state.redirect } });
    state.bodyStarted = true;
    if (state.mode === 'waiting') {
      return new Response(new ReadableStream({ start(controller) { state.stream = controller; controller.enqueue(bytes.subarray(0, 4)); }, cancel() { state.streamCanceled = true; } }), { headers: { 'content-length': String(bytes.length) } });
    }
    if (state.mode === 'network-error') return new Response(new ReadableStream({ start(controller) { controller.enqueue(bytes.subarray(0, 4)); setTimeout(() => controller.error(new Error('fixture connection lost')), 10); } }));
    if (state.mode === 'collision') { await fs.writeFile(join(destination, 'download.safetensors'), 'keep existing user file'); }
    if (state.mode === 'remove-source') state.source = null;
    return new Response(bytes, { headers: { 'content-length': String(state.length ?? bytes.length) } });
  };
  let service = await createCivitaiService({ dataDir, library, fetchImpl });
  const call = (path, body = {}) => service.handle({ method: 'POST', path: '/api/civitai' + path, body });
  async function finish(id) { for (let i = 0; i < 500; i++) { const job = service.jobs().find(job => job.id === id); if (job && !['queued', 'running'].includes(job.status)) return job; await pause(5); } throw new Error('Download fixture did not finish'); }
  t.after(async () => { await service.close(); await fs.rm(temp, { recursive: true, force: true }); });
  return { state, temp, dataDir, destination, call, finish, get service() { return service; }, async reopen(before) { await service.close(); if (before) await before(); service = await createCivitaiService({ dataDir, library, fetchImpl }); } };
}

test('download writes all partial writes and aborts before writing further bytes', async () => {
  const output = []; const handle = { async write(chunk, offset, length) { const count = Math.min(3, length); output.push(Buffer.from(chunk.subarray(offset, offset + count))); return { bytesWritten: count }; } };
  await writeAll(handle, bytes); assert.deepEqual(Buffer.concat(output), bytes);
  await assert.rejects(writeAll({ write: async () => ({ bytesWritten: 0 }) }, bytes), /written completely/);
  const abort = new AbortController(); let writes = 0;
  await assert.rejects(writeAll({ write: async () => { writes++; abort.abort(); return { bytesWritten: 1 }; } }, bytes, abort.signal)); assert.equal(writes, 1);
});

test('verified download publishes a complete file, scans it, cleans its stage and persists a terminal receipt', async t => {
  const f = await fixture(t), job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data;
  const result = await f.finish(job.id); assert.equal(result.status, 'complete'); assert.equal(result.committed, true); assert.equal(result.completed, bytes.length); assert.equal(result.result.sha256, digest);
  assert.deepEqual(await fs.readFile(join(f.destination, 'download.safetensors')), bytes); assert.deepEqual(await fs.readdir(f.destination), ['download.safetensors']); assert.equal(f.state.scans, 1);
  await f.reopen(); assert.equal(f.service.jobs()[0].status, 'complete');
});

test('bad checksum, truncated length and disconnected stream clean partial files without exposing a model', async t => {
  const f = await fixture(t);
  for (const scenario of [{ hash: 'A'.repeat(64) }, { length: bytes.length + 1 }, { mode: 'network-error' }]) {
    Object.assign(f.state, { hash: digest, length: bytes.length, mode: 'success' }, scenario);
    const job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data, result = await f.finish(job.id);
    assert.equal(result.status, 'failed'); assert.deepEqual(await fs.readdir(f.destination), []); assert.equal(f.state.scans, 0);
  }
});

test('cancellation releases a blocked stream and duplicate/retry races cannot write the same destination', async t => {
  const f = await fixture(t); f.state.mode = 'waiting';
  const job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data;
  await assert.rejects(f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' }), /already being downloaded/);
  await assert.rejects(f.call(`/jobs/${job.id}/retry`), /still running/);
  while (!f.state.bodyStarted) await pause(2);
  await pause(10); await f.call(`/jobs/${job.id}/cancel`); const canceled = await f.finish(job.id);
  assert.equal(canceled.status, 'cancelled'); assert.equal(f.state.streamCanceled, true); assert.deepEqual(await fs.readdir(f.destination), []);
  f.state.mode = 'success'; const retry = (await f.call(`/jobs/${job.id}/retry`)).data; const complete = await f.finish(retry.id); assert.equal(complete.status, 'complete'); assert.deepEqual(await fs.readFile(join(f.destination, 'download.safetensors')), bytes);
});

test('publication never overwrites a late destination, and removed sources cannot receive a new file', async t => {
  const f = await fixture(t); f.state.mode = 'collision';
  let job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data; assert.equal((await f.finish(job.id)).status, 'failed');
  assert.equal(await fs.readFile(join(f.destination, 'download.safetensors'), 'utf8'), 'keep existing user file'); assert.deepEqual(await fs.readdir(f.destination), ['download.safetensors']);
  f.state.filename = 'second.safetensors'; f.state.mode = 'remove-source';
  job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data; const result = await f.finish(job.id); assert.equal(result.status, 'failed'); assert.match(result.error, /folder changed/); assert.deepEqual(await fs.readdir(f.destination), ['download.safetensors']);
});

test('late cancellation and scan failure preserve the completed verified download instead of creating a false retry failure', async t => {
  const f = await fixture(t); let release; f.state.scanWait = new Promise(resolve => { release = resolve; });
  const job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data;
  while (!f.state.scans) await pause(2);
  await f.call(`/jobs/${job.id}/cancel`); release(); const result = await f.finish(job.id); assert.equal(result.status, 'complete'); assert.equal(result.committed, true);
  f.state.filename = 'second.safetensors'; f.state.scanWait = null; f.state.scanError = true;
  const second = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data, complete = await f.finish(second.id); assert.equal(complete.status, 'complete'); assert.match(complete.warning, /another scan/); assert.deepEqual(await fs.readFile(join(f.destination, 'second.safetensors')), bytes);
});

test('redirects strip provider credentials and unsafe destinations are rejected before download', async t => {
  const f = await fixture(t); await f.call('/settings', { apiKey: 'fixture-secret' }); f.state.redirect = 'https://files.example.r2.cloudflarestorage.com/model';
  const job = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data; assert.equal((await f.finish(job.id)).status, 'complete');
  const redirectCall = f.state.calls.find(call => call.url === f.state.redirect); assert.equal(redirectCall.headers.Authorization, undefined);
  f.state.filename = 'second.safetensors'; f.state.redirect = 'http://169.254.169.254/private';
  const bad = (await f.call('/download', { versionId: 11, fileId: 12, sourceId: 'source-fixture' })).data; const failed = await f.finish(bad.id); assert.equal(failed.status, 'failed'); assert.match(failed.error, /unsupported host/); assert.equal(f.state.calls.some(call => call.url.startsWith('http://169.254.')), false);
});

test('restart reconciles an atomically published file and cleans only the exact recorded staging inode', async t => {
  const f = await fixture(t), rootInfo = await fs.stat(f.destination), id = 'job_' + randomUUID(), temporary = join(f.destination, '.awiw-' + id + '.part'), target = join(f.destination, 'recovered.safetensors');
  await fs.writeFile(temporary, bytes); const identity = fileIdentity(await fs.stat(temporary)); await fs.link(temporary, target);
  const job = { id, kind: 'download', status: 'running', stage: 'publishing', payload: { versionId: 11, fileId: 12, sourceId: 'source-fixture' }, destination: target, verifiedDigest: digest, staging: { root: f.destination, path: temporary, rootIdentity: fileIdentity(rootInfo), fileIdentity: identity, verifiedIdentity: identity } };
  await f.reopen(async () => { const db = new DatabaseSync(join(f.dataDir, 'civitai.sqlite3')); db.prepare('INSERT INTO jobs VALUES(?,?)').run(id, JSON.stringify(job)); db.close(); });
  const recovered = f.service.jobs().find(job => job.id === id); assert.equal(recovered.status, 'complete'); assert.equal(recovered.committed, true); assert.deepEqual(await fs.readdir(f.destination), ['recovered.safetensors']);
  assert.deepEqual(await fs.readFile(target), bytes);
});
