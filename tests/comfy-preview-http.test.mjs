import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { createComfyPreviewResponder } from '../backend/comfy-preview-http.mjs';
import { BASE_PREVIEW_MAX_BYTES, PREVIEW_MAX_BYTES } from '../backend/comfy-preview.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

const image = { buffer: Buffer.from([255, 216, 255, 224]), mime: 'image/jpeg' };
const response = () => Object.assign(new EventEmitter(), { writeHead() {}, end() {}, destroy() { this.destroyed = true; this.emit('close'); } });

test('slow preview deliveries are bounded and their capacity is released on disconnect and timeout', async () => {
  const serve = createComfyPreviewResponder({ maxResponses: 1, timeoutMs: 10 }), first = response();
  serve({ method: 'GET' }, first, image, {});
  assert.throws(() => serve({ method: 'GET' }, response(), image, {}), error => error.statusCode === 429);
  first.destroy();
  const second = response(); serve({ method: 'GET' }, second, image, {});
  await pause(20); assert.equal(second.destroyed, true);
  const third = response(); serve({ method: 'HEAD' }, third, image, {}); third.emit('finish');
  assert.throws(() => serve({ method: 'GET' }, response(), { ...image, mime: 'text/html' }, {}), error => error.statusCode === 502);
});

test('decoded base images have a separate bounded byte limit and must match their raster MIME signature', () => {
  const serve = createComfyPreviewResponder(), buffer = Buffer.alloc(PREVIEW_MAX_BYTES + 1);
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(buffer);
  assert.throws(() => serve({ method: 'GET' }, response(), { buffer, mime: 'image/png' }, {}), error => error.statusCode === 502);
  const base = response(); serve({ method: 'GET' }, base, { buffer, mime: 'image/png', kind: 'base' }, {}); base.emit('finish');
  assert.throws(() => serve({ method: 'GET' }, response(), { buffer: Buffer.alloc(BASE_PREVIEW_MAX_BYTES + 1), mime: 'image/png', kind: 'base' }, {}), error => error.statusCode === 502);
  assert.throws(() => serve({ method: 'GET' }, response(), { buffer: Buffer.from('<html>'), mime: 'image/png', kind: 'base' }, {}), error => error.statusCode === 502);
});

test('the real HTTP edge returns native image bytes with no-store and an empty HEAD body, retaining same-origin checks', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-preview-http-'));
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl() { throw new Error('No external requests in preview fixture'); } },
    serviceFactories: { comfy: async options => {
      const service = await createComfyService(options), handle = service.handle;
      service.handle = async request => request.path === '/api/comfy/environments/fixture/preview' ? image : handle(request);
      return service;
    } } });
  t.after(async () => { await app.close(); await rm(dataDir, { recursive: true, force: true }); });
  await listenForFetch(app.server);
  const url = `http://127.0.0.1:${app.server.address().port}/api/comfy/environments/fixture/preview`;
  const get = await fetch(url);
  assert.equal(get.status, 200); assert.equal(get.headers.get('content-type'), 'image/jpeg');
  assert.equal(get.headers.get('cache-control'), 'no-store'); assert.equal(get.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await get.arrayBuffer()), image.buffer);
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200); assert.equal(Number(head.headers.get('content-length')), image.buffer.length); assert.equal((await head.arrayBuffer()).byteLength, 0);
  const foreign = await fetch(url, { headers: { Origin: 'https://elsewhere.invalid', 'Sec-Fetch-Site': 'cross-site' } });
  assert.equal(foreign.status, 403);
});
