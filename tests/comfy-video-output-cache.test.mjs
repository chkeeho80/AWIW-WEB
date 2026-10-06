import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createComfyVideoOutputCache } from '../backend/comfy-video-output-cache.mjs';

async function fixture(t, options = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-video-cache-'));
  let count = 0;
  const files = [{ filename: 'clip.mp4', subfolder: 'AWIW/Video', type: 'output' }];
  const service = await createComfyVideoOutputCache({ directory,
    getEnvironment(id) { assert.equal(id, 'env'); return { url: 'http://127.0.0.1:8188/', token: 'test-token' }; },
    async getJob(env, id) { if (id !== 'owned') throw Object.assign(new Error('Not owned'), { statusCode: 404 }); return { status: 'complete', files }; },
    validateUrl: async url => new URL(url),
    fetcher: async (url, init) => { count++; assert.equal(url.searchParams.get('filename'), 'clip.mp4'); assert.equal(init.redirect, 'manual'); assert.equal(init.headers.Authorization, 'Bearer test-token'); return new Response('video-output'); },
    ...options,
  });
  t.after(async () => { await service.close(); assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep)); await rm(directory, { recursive: true, force: true }); });
  return { directory, service, count: () => count };
}

test('timeline video cache streams one owned output once and reuses its local bytes', async t => {
  const f = await fixture(t);
  const [a, b] = await Promise.all([f.service.resolve('env', 'owned', 0), f.service.resolve('env', 'owned', 0)]);
  assert.equal(a.path, b.path); assert.equal(f.count(), 1);
  assert.equal(await readFile(a.path, 'utf8'), 'video-output');
  await f.service.resolve('env', 'owned', 0); assert.equal(f.count(), 1);
  assert.equal((await readdir(f.directory)).length, 1);
});

test('timeline video cache never fetches foreign jobs or non-video outputs', async t => {
  const f = await fixture(t);
  await assert.rejects(f.service.resolve('env', 'foreign', 0), { statusCode: 404 });
  await assert.rejects(f.service.resolve('env', 'owned', -1), { statusCode: 400 });
  await assert.rejects(f.service.resolve('env', 'owned', 1), { statusCode: 404 });
  assert.equal(f.count(), 0);
});

test('only original native video outputs carry their recorded fixed-frame timing into exports', async t => {
  const settings = { width: 512, height: 768, fps: 16, frames: 241 }, files = [{ filename: 'clip.mp4' }, { filename: 'clip.mp4', role: 'download' }];
  let job = { status: 'complete', origin: 'composer-video', settings, files };
  const f = await fixture(t, { getJob: async () => job });
  const source = await f.service.resolve('env', 'owned', 0);
  assert.deepEqual(source.generation, settings);
  source.generation.frames = 1;
  assert.equal((await f.service.resolve('env', 'owned', 0)).generation.frames, 241, 'The caller cannot mutate the recorded generation.');
  assert.equal((await f.service.resolve('env', 'owned', 1)).generation, undefined);
  job = { ...job, origin: 'workspace' };
  assert.equal((await f.service.resolve('env', 'owned', 0)).generation, undefined);
  job = { ...job, origin: 'composer-video', settings: { ...settings, fps: '16' } };
  assert.equal((await f.service.resolve('env', 'owned', 0)).generation, undefined);
});

test('timeline cache rejects oversize streams and leaves no partially published file', async t => {
  const f = await fixture(t, { maxBytes: 8 });
  await assert.rejects(f.service.resolve('env', 'owned', 0), { statusCode: 413 });
  assert.deepEqual(await readdir(f.directory), []);
});

test('a failed download remains retryable and never publishes truncated bytes', async t => {
  let calls = 0;
  const f = await fixture(t, { fetcher: async () => { calls++; return calls === 1 ? new Response(null, { status: 302, headers: { location: 'https://example.com' } }) : new Response('complete'); } });
  await assert.rejects(f.service.resolve('env', 'owned', 0), { statusCode: 502 });
  assert.deepEqual(await readdir(f.directory), []);
  const file = await f.service.resolve('env', 'owned', 0);
  assert.equal(await readFile(file.path, 'utf8'), 'complete');
});

test('closing aborts an in-flight cache download and prevents new work', async t => {
  let started;
  const ready = new Promise(resolve => { started = resolve; });
  const f = await fixture(t, { fetcher: async (url, { signal }) => new Promise((resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Stopped', 'AbortError')), { once: true }); started();
  }) });
  const download = f.service.resolve('env', 'owned', 0);
  const rejected = assert.rejects(download, { statusCode: 502 });
  await ready; await f.service.close(); await rejected;
  await assert.rejects(f.service.resolve('env', 'owned', 0), { statusCode: 503 });
  assert.deepEqual(await readdir(f.directory), []);
});

test('shutdown during URL validation cannot start a late untracked download', async t => {
  let entered, release, fetched = false;
  const ready = new Promise(resolve => { entered = resolve; });
  const gate = new Promise(resolve => { release = resolve; });
  const f = await fixture(t, { validateUrl: async url => { entered(); await gate; return new URL(url); }, fetcher: async () => { fetched = true; return new Response('video'); } });
  const result = assert.rejects(f.service.resolve('env', 'owned', 0), { statusCode: 503 });
  await ready; const closed = f.service.close(); release(); await closed; await result;
  assert.equal(fetched, false);
});
