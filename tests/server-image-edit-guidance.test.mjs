import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import sharp from 'sharp';
import { createApp } from '../server.mjs';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';

test('HTTP edit guidance reads the actual immutable edit store even with Comfy offline and protects environment ownership', async t => {
  const dataDir = await mkdtemp(join(tmpdir(), 'awiw-edit-guidance-http-')), calls = [];
  const runtime = { status: async () => ({ status: 'ready', runtime: { installed: true }, models: [{ id: 'vision', name: 'Vision', installed: true, bytes: 1024, vision: { installed: true, bytes: 1024 } }] }),
    async generate(args) { calls.push(args); await args.beforeLoad({ modelBytes: 1024, signal: args.signal }); return { summary: 'A colored tabletop image.', subjects: { personVisible: false, poseUsable: false, poseEvidence: '' }, recommendations: [{ method: 'modify', reason: 'A distinct region can be masked for color changes.' }, { method: 'grayscale', reason: 'The tonal arrangement can guide recoloring.' }], cautions: [] }; } };
  const app = await createApp({ dataDir, civitaiOptions: { fetchImpl: () => { throw new Error('No remote access allowed.'); } }, serviceFactories: {
    promptAi: async () => ({ runtime, handle: () => null, activityJobs: () => [], async close() {} }),
  } });
  t.after(async () => { await app.close(); assert.ok(resolve(dataDir).startsWith(resolve(tmpdir()) + sep)); assert.ok(dataDir.includes('awiw-edit-guidance-http-')); await rm(dataDir, { recursive: true, force: true }); });
  const { item } = await app.comfy.environments.save({ name: 'Offline editing fixture', url: 'http://127.0.0.1:9/' });
  const { item: other } = await app.comfy.environments.save({ name: 'Other environment', url: 'http://127.0.0.1:10/' });
  const buffer = await sharp({ create: { width: 32, height: 16, channels: 3, background: '#447788' } }).png().toBuffer();
  const source = await app.comfy.imageEdits.source(item.id, { imageDataUrl: 'data:image/png;base64,' + buffer.toString('base64'), name: 'Actual imported image.png' });
  const read = await app.comfy.imageEdits.readSourceImage(item.id, source.id); assert.equal(read.name, source.name); assert.equal(read.width, 32);
  await assert.rejects(app.comfy.imageEdits.readSourceImage(other.id, source.id), error => error.statusCode === 404);
  await listenForFetch(app.server);
  const prefix = `http://127.0.0.1:${app.server.address().port}/api/comfy/environments/${item.id}/image/edit/guidance/`;
  const post = (path, body = {}) => fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-AWIW-Request': '1' }, body: JSON.stringify(body) });
  const status = await fetch(prefix + 'status'); assert.equal(status.status, 200); assert.equal((await status.json()).analysisModelId, 'vision');
  const response = await post(prefix + 'analyze', { sourceId: source.id, language: 'ko' }); assert.equal(response.status, 202);
  const initial = (await response.json()).run;
  let result; for (let i = 0; i < 100; i++) { result = (await (await fetch(prefix + 'runs/' + initial.id)).json()).run; if (result.status === 'complete') break; await tick(); }
  assert.equal(result.status, 'complete', result.error); assert.equal(result.source.id, source.id); assert.equal(result.source.name, source.name); assert.equal(result.source.width, 32);
  assert.deepEqual(result.analysis.subjects, { personVisible: false, poseUsable: false, poseEvidence: '' });
  assert.equal(calls.length, 1); assert.equal(calls[0].cpuOnly, true); assert.match(calls[0].messages[0].content, /Korean/);
  const wrong = await fetch(prefix.replace(item.id, other.id) + 'runs/' + initial.id); assert.equal(wrong.status, 404);
  const wrongCancel = await post(prefix.replace(item.id, other.id) + 'runs/' + initial.id + '/cancel'); assert.equal(wrongCancel.status, 404);
  const wrongSource = await post(prefix.replace(item.id, other.id) + 'analyze', { sourceId: source.id }); assert.equal(wrongSource.status, 404); assert.equal(calls.length, 1);
  const injected = await post(prefix + 'analyze', { sourceId: source.id, sourcePath: 'C:\\private.png' }); assert.equal(injected.status, 400);
  const unknown = await fetch(prefix.replace(item.id, 'missing') + 'status'); assert.equal(unknown.status, 404);
});
