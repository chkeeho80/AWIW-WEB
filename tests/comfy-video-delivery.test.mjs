import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as delay } from 'node:timers/promises';
import { createComfyVideoDelivery } from '../backend/comfy-video-delivery.mjs';

const mime = { webm: 'video/webm', avi: 'video/x-msvideo', webp: 'image/webp' };
async function fixture(t, options = {}) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-delivery-test-')), directory = path.join(folder, 'records'), output = path.join(folder, 'output'), privateDir = path.join(folder, 'private');
  await fs.mkdir(output); await fs.mkdir(privateDir);
  const job = { promptId: 'prompt-1', environmentId: 'env', origin: 'composer-video', status: 'complete', settings: { output: { format: 'webm' } }, files: [{ filename: 'Clip_00001.mp4', subfolder: 'AWIW/Video/Test', type: 'output', url: '/api/comfy/output/original' }], ...options.job };
  let calls = 0, reads = 0; const exports = new Map();
  const media = {
    async export(environmentId, body) {
      calls++; if (options.export) return options.export(environmentId, body);
      assert.equal(environmentId, 'env'); assert.deepEqual(body.clips, [{ promptId: 'prompt-1', fileIndex: 0 }]);
      const record = { id: body.exportId, status: 'complete', format: body.format, mimeType: mime[body.format], filename: `${body.name}.${body.format}`, url: `/api/comfy/environments/env/video/project-exports/${body.exportId}/file`, width: 80, height: 80, fps: 12, duration: 1, ...(options.hasAudio !== undefined ? { hasAudio: options.hasAudio } : {}) };
      const file = path.join(privateDir, `${record.id}.${record.format}`); await fs.writeFile(file, `${body.format} selected output`); exports.set(record.id, { record, file }); return record;
    },
    get(environmentId, id) { if (!exports.has(id)) throw Object.assign(new Error('Not found'), { statusCode: 404 }); return exports.get(id).record; },
    async open(environmentId, id) { const item = exports.get(id); assert.ok(item); return { handle: await fs.open(item.file, 'r'), path: item.file, filename: item.record.filename, mime: item.record.mimeType }; },
  };
  const services = [];
  const create = async (overrides = {}) => {
    const service = await createComfyVideoDelivery({ directory, media, getJob: async (env, id) => { reads++; assert.equal(env, 'env'); assert.equal(id, 'prompt-1'); return job; }, getOutputLocation: async () => ({ root: output, browseable: true }), ...options.service, ...overrides }); services.push(service); return service;
  };
  t.after(async () => {
    await Promise.all(services.map(service => service.close())); const target = path.resolve(folder);
    assert.ok(target.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(target).startsWith('awiw-delivery-test-'));
    await fs.rm(target, { recursive: true, force: true });
  });
  return { folder, directory, output, privateDir, job, media, create, calls: () => calls, reads: () => reads, exports };
}
async function finished(service, job) {
  for (let index = 0; index < 300; index++) { const result = await service.apply(job); if (result.delivery && !['processing', 'interrupted'].includes(result.delivery.status)) return result; await delay(5); }
  throw new Error('Delivery did not finish.');
}

test('chosen format is delivered once beside its MP4 without overwriting another file and persists after restart', async t => {
  const f = await fixture(t), sub = path.join(f.output, 'AWIW/Video/Test'); await fs.mkdir(sub, { recursive: true });
  f.job.stage = { id: 'complete', nodeId: null, nodeType: null };
  f.job.progress = { status: 'success', percent: 100, completed: 16, total: 16, endedAt: 9000, node: { id: '16', value: 10, max: 10, percent: 100 } };
  const existing = path.join(sub, 'Clip_00001.webm'); await fs.writeFile(existing, 'Keep existing file');
  const service = await f.create(), snapshot = structuredClone(f.job);
  const [first, second] = await Promise.all([service.apply(f.job), service.apply(f.job)]);
  assert.equal(first.status, 'running'); assert.equal(second.phase, 'saving'); assert.equal(first.delivery.status, 'processing');
  assert.deepEqual(first.stage, { id: 'saving', nodeId: null, nodeType: null });
  assert.equal(first.progress.status, 'running'); assert.equal(first.progress.percent, null); assert.equal(first.progress.node, null); assert.equal(first.progress.endedAt, null);
  assert.equal(first.progress.completed, null); assert.equal(first.progress.total, null);
  const done = await finished(service, f.job); assert.equal(done.status, 'complete'); assert.equal(done.delivery.status, 'complete'); assert.equal(done.delivery.localSaved, true);
  assert.equal(done.stage.id, 'complete'); assert.equal(done.progress.percent, 100);
  assert.equal(f.calls(), 1); assert.equal(f.reads(), 1); assert.equal(done.files.length, 2); assert.equal(done.files[0].role, 'preview'); assert.equal(done.files[1].role, 'download');
  assert.equal(done.files[1].filename, 'Clip_00001_1.webm'); assert.equal(await fs.readFile(done.files[1].localPath, 'utf8'), 'webm selected output');
  assert.equal(await fs.readFile(existing, 'utf8'), 'Keep existing file'); assert.deepEqual(f.job, snapshot);
  assert.ok((await fs.readdir(sub)).every(file => !file.startsWith('.awiw-delivery-')));
  await service.close(); const resumed = await f.create(), restored = await resumed.apply(f.job);
  assert.equal(restored.delivery.status, 'complete'); assert.equal(restored.files[1].localPath, done.files[1].localPath); assert.equal(f.calls(), 1);
});

test('MP4 and unfinished jobs remain untouched and never invoke conversion', async t => {
  const f = await fixture(t), service = await f.create();
  for (const job of [{ ...f.job, status: 'running' }, { ...f.job, settings: { output: { format: 'mp4' } } }, { ...f.job, origin: 'composer-image' }]) assert.equal(await service.apply(job), job);
  assert.equal(f.calls(), 0); assert.equal(f.reads(), 0);
});

test('delivery reports the converted format audio state without changing its canonical preview', async t => {
  for (const format of ['webm', 'avi', 'webp']) {
    const f = await fixture(t, { hasAudio: format !== 'webp', job: { settings: { output: { format } } } }), service = await f.create();
    f.job.files[0].hasAudio = true; const before = structuredClone(f.job), result = await finished(service, f.job);
    assert.equal(result.files[0].hasAudio, true); assert.equal(result.files[0].role, 'preview');
    assert.equal(result.files[1].hasAudio, format !== 'webp'); assert.equal(result.files[1].format, format);
    assert.deepEqual(f.job, before); assert.equal(f.calls(), 1);
    await service.close(); const restored = await f.create(); assert.equal((await restored.apply(f.job)).files[1].hasAudio, format !== 'webp');
  }
});

test('unavailable remote output location keeps the selected format downloadable in AWIW', async t => {
  const f = await fixture(t), service = await f.create({ getOutputLocation: async () => ({ browseable: false, root: null }) });
  const result = await finished(service, f.job);
  assert.equal(result.delivery.status, 'complete'); assert.equal(result.delivery.localSaved, false); assert.match(result.delivery.warning, /available in AWIW/); assert.equal(result.files[1].mimeType, 'video/webm');
  assert.deepEqual(await fs.readdir(f.output), []); assert.equal(f.calls(), 1);
});

test('traversal and blocked output subfolders preserve originals and retain the private download', async t => {
  for (const subfolder of ['../../outside', 'blocked']) {
    await t.test(subfolder, async t => {
      const f = await fixture(t); f.job.files[0].subfolder = subfolder;
      const blocked = path.join(f.output, 'blocked'); await fs.writeFile(blocked, 'Existing user file');
      const service = await f.create(), result = await finished(service, f.job);
      assert.equal(result.delivery.status, 'complete'); assert.equal(result.delivery.localSaved, false); assert.match(result.delivery.warning, /copy.*failed/);
      assert.equal(result.files.length, 2); assert.equal(await fs.readFile(blocked, 'utf8'), 'Existing user file');
      assert.deepEqual(await fs.readdir(f.output), ['blocked']);
    });
  }
});

test('a linked output subfolder cannot redirect delivery outside the configured root', async t => {
  const f = await fixture(t), outside = path.join(f.folder, 'outside'); await fs.mkdir(outside);
  try { await fs.symlink(outside, path.join(f.output, 'linked'), 'junction'); }
  catch (error) { if (['EPERM', 'EACCES'].includes(error.code)) { t.skip('Creating a test junction is not permitted.'); return; } throw error; }
  f.job.files[0].subfolder = 'linked'; const service = await f.create(), result = await finished(service, f.job);
  assert.equal(result.delivery.localSaved, false); assert.match(result.delivery.warning, /linked folders/); assert.deepEqual(await fs.readdir(outside), []);
});

test('conversion failure remains visible with the MP4 intact and does not retry on polling or restart', async t => {
  const f = await fixture(t, { export: async () => { throw new Error('Encoder unavailable'); } }), service = await f.create();
  const result = await finished(service, f.job);
  assert.equal(result.status, 'complete'); assert.equal(result.delivery.status, 'failed'); assert.match(result.delivery.error, /Encoder unavailable/); assert.deepEqual(result.files, f.job.files);
  for (let i = 0; i < 5; i++) await service.apply(f.job); assert.equal(f.calls(), 1);
  await service.close(); const resumed = await f.create(); assert.equal((await resumed.apply(f.job)).delivery.status, 'failed'); assert.equal(f.calls(), 1);
});

test('interrupted local copy resumes from an already converted export without regenerating or converting again', async t => {
  const f = await fixture(t); let entered, release;
  const ready = new Promise(resolve => { entered = resolve; }), gate = new Promise(resolve => { release = resolve; });
  const service = await f.create({ getOutputLocation: async () => { entered(); await gate; return { root: f.output, browseable: true }; } });
  await service.apply(f.job); await ready; const closing = service.close(); release(); await closing;
  assert.equal(f.calls(), 1); const resumed = await f.create(), done = await finished(resumed, f.job);
  assert.equal(done.delivery.status, 'complete'); assert.equal(done.delivery.localSaved, true); assert.equal(f.calls(), 1);
  assert.equal(await fs.readFile(done.files[1].localPath, 'utf8'), 'webm selected output');
});

test('shutdown aborts an active conversion and a later service retries delivery only', async t => {
  let entered; const ready = new Promise(resolve => { entered = resolve; }); let failOnce = true;
  const f = await fixture(t), original = f.media.export.bind(f.media);
  f.media.export = async (env, body) => {
    if (!failOnce) return original(env, body); failOnce = false; entered();
    return new Promise((resolve, reject) => body.signal.addEventListener('abort', () => reject(new Error('Conversion interrupted')), { once: true }));
  };
  const service = await f.create(); await service.apply(f.job); await ready; await service.close();
  const resumed = await f.create(), result = await finished(resumed, f.job);
  assert.equal(result.delivery.status, 'complete'); assert.equal(result.files[0].url, f.job.files[0].url); assert.equal(f.calls(), 1);
});
