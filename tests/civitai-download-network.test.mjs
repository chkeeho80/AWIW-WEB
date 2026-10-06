import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { tmpdir } from 'node:os';
import { createHash } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { createCivitaiService } from '../backend/civitai.mjs';

const bytes = Buffer.from('verified fixture model bytes after a successful retry');
const digest = createHash('sha256').update(bytes).digest('hex').toUpperCase();
const sensitive = 'https://private.invalid/model?token=fixture-secret 192.168.1.20';
const redirectUrl = 'https://files.fixture.r2.cloudflarestorage.com/model?signature=fixture-download-signature';

async function until(read, description) {
  for (let n = 0; n < 200; n++) { const value = await read(); if (value) return value; await pause(5); }
  assert.fail(description);
}
async function fixture(t) {
  const root = await fs.mkdtemp(join(tmpdir(), 'awiw-download-network-'));
  const destination = join(root, 'models'); await fs.mkdir(destination);
  const state = { mode: 'success', scans: 0, transfers: 0, partialBytes: null, streamCancelled: false, redirectCancellations: 0, downloadUrls: [] };
  const source = { id: 'fixture-source', path: destination };
  const library = {
    listModels: () => ({ items: [], total: 0 }), listSources: () => [source],
    scanSource: async () => { state.scans++; return { status: 'complete' }; },
  };
  const fetchImpl = async url => {
    if (url.includes('/api/v1/model-versions/')) return Response.json({
      id: 11, modelId: 10, name: 'Fixture version', images: [],
      files: [{ id: 12, name: 'fixture.safetensors', type: 'Model', sizeKB: bytes.length / 1024,
        metadata: { format: 'SafeTensor', fp: 'fp16' }, hashes: { SHA256: state.hash || digest } }],
    });
    if (url.includes('/api/v1/models/10')) return Response.json({ id: 10, name: 'Fixture model' });
    if (url !== redirectUrl) assert.match(url, /^https:\/\/civitai\.com\/api\/download\/models\/11/);
    state.transfers++; state.downloadUrls.push(url);
    if (state.mode === 'redirect-cleanup-error' && url !== redirectUrl) return new Response(new ReadableStream({
      cancel() { state.redirectCancellations++; throw new Error(sensitive); },
    }), { status: 302, headers: { location: redirectUrl } });
    if (state.mode === 'fetch-error') throw new TypeError(sensitive, { cause: Object.assign(new Error(sensitive), { code: 'ECONNRESET' }) });
    if (state.mode === 'body-error') {
      let sent = false;
      return new Response(new ReadableStream({ async pull(controller) {
        if (!sent) { sent = true; controller.enqueue(bytes.subarray(0, 4)); return; }
        const part = (await fs.readdir(destination)).find(name => name.endsWith('.part'));
        state.partialBytes = part ? await fs.readFile(join(destination, part)) : null;
        controller.error(new TypeError(sensitive, { cause: Object.assign(new Error(sensitive), { code: 'UND_ERR_SOCKET' }) }));
      } }, { highWaterMark: 0 }), { headers: { 'content-length': String(bytes.length) } });
    }
    if (state.mode === 'waiting') return new Response(new ReadableStream({
      start(controller) { controller.enqueue(bytes.subarray(0, 4)); },
      cancel() { state.streamCancelled = true; },
    }), { headers: { 'content-length': String(bytes.length) } });
    return new Response(bytes, { headers: { 'content-length': String(bytes.length) } });
  };
  const service = await createCivitaiService({ dataDir: join(root, 'data'), library, fetchImpl });
  t.after(async () => {
    await service.close();
    assert.equal(dirname(root), tmpdir()); assert.ok(basename(root).startsWith('awiw-download-network-'));
    await fs.rm(root, { recursive: true, force: true });
  });
  const call = (path, body = {}) => service.handle({ method: 'POST', path: '/api/civitai' + path, body });
  const start = async () => (await call('/download', { versionId: 11, fileId: 12, sourceId: source.id })).data;
  const finish = id => until(() => {
    const job = service.jobs().find(item => item.id === id);
    return job && !['queued', 'running'].includes(job.status) ? job : null;
  }, 'The isolated download did not finish');
  return { service, state, destination, call, start, finish };
}

for (const mode of ['fetch-error', 'body-error']) {
  test(`download ${mode} stores a safe failure, cleans partial bytes and permits a verified retry`, async t => {
    const f = await fixture(t); f.state.mode = mode;
    const first = await f.start(), failed = await f.finish(first.id);
    assert.equal(failed.status, 'failed'); assert.notEqual(failed.committed, true);
    assert.match(failed.error, mode === 'fetch-error' ? /interrupted \(ECONNRESET\)/ : /interrupted \(UND_ERR_SOCKET\)/);
    assert.doesNotMatch(JSON.stringify(failed), /fixture-secret|private\.invalid|192\.168/);
    if (mode === 'body-error') assert.deepEqual(f.state.partialBytes, bytes.subarray(0, 4), 'The transport must fail after bytes were written, not only before the first read.');
    assert.deepEqual(await fs.readdir(f.destination), []); assert.equal(f.state.scans, 0);

    f.state.mode = 'success';
    const retried = (await f.call(`/jobs/${first.id}/retry`)).data, complete = await f.finish(retried.id);
    assert.notEqual(retried.id, first.id); assert.equal(complete.status, 'complete'); assert.equal(complete.committed, true);
    assert.equal(complete.result.sha256, digest); assert.equal(f.state.scans, 1);
    assert.deepEqual(await fs.readdir(f.destination), ['fixture.safetensors']);
    assert.deepEqual(await fs.readFile(join(f.destination, 'fixture.safetensors')), bytes);
    assert.equal(f.service.jobs().find(job => job.id === first.id).status, 'failed');
  });
}

test('download cancellation releases a stalled reader, removes partial files and permits retry', async t => {
  const f = await fixture(t); f.state.mode = 'waiting';
  const first = await f.start();
  await until(async () => {
    const part = (await fs.readdir(f.destination)).find(name => name.endsWith('.part'));
    return part && (await fs.stat(join(f.destination, part))).size === 4;
  }, 'The isolated download did not write its first bytes');
  await f.call(`/jobs/${first.id}/cancel`);
  const cancelled = await f.finish(first.id);
  assert.equal(cancelled.status, 'cancelled'); assert.equal(f.state.streamCancelled, true);
  assert.notEqual(cancelled.committed, true); assert.equal(f.state.scans, 0);
  assert.deepEqual(await fs.readdir(f.destination), []);
  f.state.mode = 'success';
  const retried = (await f.call(`/jobs/${first.id}/retry`)).data;
  assert.equal((await f.finish(retried.id)).status, 'complete');
  assert.deepEqual(await fs.readFile(join(f.destination, 'fixture.safetensors')), bytes);
});

test('download checksum failures remain domain failures after transfer errors are normalized', async t => {
  const f = await fixture(t); f.state.hash = 'A'.repeat(64);
  const first = await f.start(), failed = await f.finish(first.id);
  assert.equal(failed.status, 'failed'); assert.match(failed.error, /did not match its SHA256/);
  assert.doesNotMatch(failed.error, /could not be reached|connection.*interrupted/i);
  assert.deepEqual(await fs.readdir(f.destination), []); assert.equal(f.state.scans, 0);
});

test('redirect-body disposal errors do not expose credentials or prevent a permitted verified transfer', async t => {
  const f = await fixture(t); f.state.mode = 'redirect-cleanup-error';
  const first = await f.start(), complete = await f.finish(first.id);
  assert.equal(complete.status, 'complete'); assert.equal(complete.committed, true);
  assert.equal(complete.result.sha256, digest); assert.equal(f.state.scans, 1);
  assert.equal(f.state.redirectCancellations, 1); assert.equal(f.state.transfers, 2);
  assert.equal(f.state.downloadUrls[1], redirectUrl);
  assert.doesNotMatch(JSON.stringify(complete), /fixture-secret|private\.invalid|192\.168|fixture-download-signature/);
  assert.deepEqual(await fs.readdir(f.destination), ['fixture.safetensors']);
  assert.deepEqual(await fs.readFile(join(f.destination, 'fixture.safetensors')), bytes);
});
