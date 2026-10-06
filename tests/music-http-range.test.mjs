import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { createApp } from '../server.mjs';

test('recorded music supports seeking, HEAD and downloading through the shared file transport', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'awiw-music-http-'));
  const file = join(directory, 'song.flac'), bytes = Buffer.from('fLaC-recorded-audio-transport-fixture');
  await writeFile(file, bytes);
  const app = await createApp({ dataDir: join(directory, 'data') });
  t.after(async () => {
    await app.close();
    assert.ok(resolve(directory).startsWith(resolve(tmpdir()) + sep));
    await rm(directory, { recursive: true, force: true });
  });
  const original = app.comfy.handle;
  const route = '/api/comfy/environments/music-fixture/output';
  app.comfy.handle = async request => request.path === route
    ? { file: { handle: await open(file, 'r'), mime: 'audio/flac' } }
    : original(request);
  await listenForFetch(app.server);
  const url = `http://127.0.0.1:${app.server.address().port}${route}`;
  const response = await fetch(url, { headers: { Range: 'bytes=4-11' } });
  assert.equal(response.status, 206);
  assert.equal(response.headers.get('accept-ranges'), 'bytes');
  assert.equal(response.headers.get('content-type'), 'audio/flac');
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes.subarray(4, 12));
  const head = await fetch(url, { method: 'HEAD' });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get('content-length'), String(bytes.length));
  assert.equal((await head.arrayBuffer()).byteLength, 0);
  const outside = await fetch(url, { headers: { Range: 'bytes=999-' } });
  assert.equal(outside.status, 416);
  assert.equal(outside.headers.get('content-range'), `bytes */${bytes.length}`);
  assert.deepEqual(Buffer.from(await (await fetch(url)).arrayBuffer()), bytes);
});
