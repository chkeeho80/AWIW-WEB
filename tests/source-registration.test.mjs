import test from 'node:test';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { registerSourceBatch } from '../backend/source-registration.mjs';
import { createApp } from '../server.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=', 'base64');
function model() {
  const header = Buffer.from(JSON.stringify({ __metadata__: { ss_base_model_version: 'sdxl_base_v1-0' }, tensor: { dtype: 'F32', shape: [1], data_offsets: [0, 4] } }));
  const length = Buffer.alloc(8); length.writeBigUInt64LE(BigInt(header.length));
  return Buffer.concat([length, header, Buffer.alloc(4)]);
}
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'awiw-source-batch-')), dataDir = join(root, 'data');
  let app, url;
  async function start() { app = await createApp({ dataDir }); await listenForFetch(app.server); url = 'http://127.0.0.1:' + app.server.address().port; }
  await start();
  t.after(async () => { await app.close(); const target = resolve(root); assert.ok(target.startsWith(resolve(tmpdir()) + sep) && target.includes('awiw-source-batch-')); await rm(target, { recursive: true, force: true }); });
  return { root, get app() { return app; }, get url() { return url; }, async restart() { await app.close(); await start(); }, async request(route, method = 'GET', body) {
    const response = await fetch(url + route, { method, headers: method === 'GET' ? {} : { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: response.status, data: await response.json() };
  } };
}
async function waitModels(ctx) {
  for (let attempt = 0; attempt < 200; attempt++) {
    const { data } = await ctx.request('/api/model-sources');
    if (data.items.every(source => source.status !== 'scanning')) { assert.ok(data.items.every(source => source.status === 'ready')); return; }
    await new Promise(done => setTimeout(done, 10));
  }
  throw new Error('Model scans did not complete');
}

test('batch source helper distinguishes registration failure from a registered source whose scan needs retry', async () => {
  const calls = [];
  const result = await registerSourceBatch(['good', 'missing', 'scan-fails', 'last'], {
    async register(path) { calls.push('register:' + path); if (path === 'missing') throw new Error('Missing folder'); return { id: path }; },
    async scan(id) { calls.push('scan:' + id); if (id === 'scan-fails') throw new Error('Retry scan'); return { id, status: 'scanning' }; }
  });
  assert.deepEqual(calls, ['register:good', 'scan:good', 'register:missing', 'register:scan-fails', 'scan:scan-fails', 'register:last', 'scan:last']);
  assert.equal(result.registered, 3); assert.equal(result.failed, 1);
  assert.deepEqual(result.items[2], { path: 'scan-fails', status: 'registered', source: { id: 'scan-fails' }, scanStarted: false, error: 'Retry scan' });
  assert.equal(result.items[3].scanStarted, true);
  for (const paths of [[], Array(101).fill('a'), ['good', null], ['good', ''], ['good', 'a\0b'], ['good', 'a'.repeat(32769)]]) {
    let touched = false;
    await assert.rejects(registerSourceBatch(paths, { register() { touched = true; }, scan() {} }), error => error.statusCode === 400);
    assert.equal(touched, false, 'Malformed batches must not partially register');
  }
});

for (const kind of ['models', 'gallery']) test(`${kind}: multiple folders register and scan, partial failures stay explicit, retry/restart preserve successful sources and originals`, async t => {
  const ctx = await fixture(t), first = join(ctx.root, 'First 폴더'), second = join(ctx.root, 'Elsewhere', 'Second'), missing = join(ctx.root, 'Not created');
  await mkdir(join(first, 'Nested'), { recursive: true }); await mkdir(second, { recursive: true });
  const original = kind === 'models' ? model() : png, extension = kind === 'models' ? '.safetensors' : '.png';
  for (const folder of [first, second]) await writeFile(join(folder, 'Asset' + extension), original);
  const sourceRoute = kind === 'models' ? '/api/model-sources' : '/api/gallery/sources';
  const listRoute = kind === 'models' ? '/api/models' : '/api/gallery/images';
  const response = await ctx.request(sourceRoute + '/batch', 'POST', { paths: [first, missing, second, join(first, 'Nested'), first] });
  assert.equal(response.status, 200); assert.equal(response.data.registered, 2); assert.equal(response.data.failed, 3);
  assert.deepEqual(response.data.items.map(item => item.status), ['registered', 'error', 'registered', 'error', 'error']);
  assert.ok(response.data.items.filter(item => item.status === 'error').every(item => item.error));
  assert.ok(response.data.items.filter(item => item.status === 'registered').every(item => item.source.id && item.scanStarted));
  if (kind === 'models') await waitModels(ctx); else await ctx.app.gallery.waitForPreparation();
  const before = (await ctx.request(sourceRoute)).data.items;
  assert.equal(before.length, 2); assert.equal((await ctx.request(listRoute)).data.total, 2);
  await mkdir(missing); await writeFile(join(missing, 'Recovered' + extension), original);
  const retry = await ctx.request(sourceRoute + '/batch', 'POST', { paths: [missing] });
  assert.equal(retry.data.registered, 1); assert.equal(retry.data.failed, 0);
  if (kind === 'models') await waitModels(ctx); else await ctx.app.gallery.waitForPreparation();
  const ids = (await ctx.request(sourceRoute)).data.items.map(item => item.id).sort();
  await ctx.restart();
  assert.deepEqual((await ctx.request(sourceRoute)).data.items.map(item => item.id).sort(), ids);
  assert.equal((await ctx.request(listRoute)).data.total, 3);
  for (const folder of [first, second]) assert.deepEqual(await readFile(join(folder, 'Asset' + extension)), original);
});

test('batch routes retain local write protection and validate the entire request shape before registration', async t => {
  const ctx = await fixture(t), folder = join(ctx.root, 'Allowed folder'); await mkdir(folder);
  for (const route of ['/api/model-sources/batch', '/api/gallery/sources/batch']) {
    assert.equal((await ctx.request(route)).status, 405);
    assert.equal((await fetch(ctx.url + route, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ paths: [folder] }) })).status, 403);
    assert.equal((await fetch(ctx.url + route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1', Origin: 'https://example.com' }, body: JSON.stringify({ paths: [folder] }) })).status, 403);
    assert.equal((await ctx.request(route, 'POST', { paths: [folder, null] })).status, 400);
    assert.equal((await ctx.request(route, 'POST', { paths: [] })).status, 400);
    assert.equal((await ctx.request(route, 'POST', { paths: Array(101).fill(folder) })).status, 400);
    assert.equal((await ctx.request(route.replace('/batch', ''))).data.items.length, 0);
    const manyMissing = Array.from({ length: 12 }, (_, i) => join(ctx.root, 'missing-' + i + '-'.repeat(800)));
    assert.ok(Buffer.byteLength(JSON.stringify({ paths: manyMissing })) > 8192);
    const result = await ctx.request(route, 'POST', { paths: manyMissing });
    assert.equal(result.status, 200); assert.equal(result.data.failed, 12, 'Per-folder failures survive a batch larger than the old single-path body limit');
  }
});
