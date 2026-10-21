import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { createDirectorMcpFilmMedia } from '../backend/director-mcp-film-media.mjs';
import { directorMcpExecutionDigest as digest } from '../backend/director-mcp-fingerprint.mjs';
import { createComfyVideoProjectMedia } from '../backend/comfy-video-project-media.mjs';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';
import { createDirectorMcpEvidence } from '../backend/director-mcp-evidence.mjs';
import { createComfyService } from '../backend/comfy.mjs';
import { createComfyVideoOutputCache } from '../backend/comfy-video-output-cache.mjs';
import { createServer } from 'node:http';
import { listenForFetch } from './helpers/fetch-safe-listener.mjs';
import { createComfyVideoSources } from '../backend/comfy-video-sources.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const uuid = n => `b3021022-1111-4000-8000-${String(n).padStart(12, '0')}`;
const sha = n => n.toString(16).padStart(64, '0');
const src = n => ({ kind: 'job', environmentId: 'env', promptId: 'native-' + n, fileIndex: 0 });
const sourceKey = (env, source) => digest(source.kind === 'job' ? { ...source, environmentId: source.environmentId || env } : source);
const snapshot = () => ({ schemaVersion: 1, projectId: 'film-work', environmentId: 'env', renderPlanFingerprint: sha(99),
  clips: [{ placementId: 'place-one', shotId: 'shot-one', candidateOperationId: uuid(1), source: src(1), sourceRevision: sha(1), sourceIn: .1, sourceOut: .53 },
    { placementId: 'place-two', shotId: 'shot-two', candidateOperationId: uuid(2), source: src(2), sourceRevision: sha(2), sourceIn: .2, sourceOut: .7, timelineStart: 10 / 24 }],
  options: { format: 'mp4', fps: 24 } });
const png = 'data:image/png;base64,' + Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]).toString('base64');
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
async function waitFor(check) { const deadline = performance.now() + 10000;
  while (performance.now() < deadline) { const found = await check(); if (found) return found; await pause(5); } assert.fail('Exact Film operation did not settle.'); }
async function directory(t, beforeCleanup) {
  const root = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b3-2026-10-22', 'film-media-tests');
  const dir = await mkdtemp(path.join(root, 'media-'));
  t.after(async () => { await beforeCleanup?.(); assert.equal(path.dirname(dir), root); assert.ok(path.basename(dir).startsWith('media-')); await rm(dir, { recursive: true, force: true }); });
  return dir;
}
async function fixture(t) {
  const dir = await directory(t), records = new Map(), probes = new Map([[sourceKey('env', src(1)), { revision: sha(1), width: 128, height: 96, duration: 1, fps: 24, hasAudio: true }],
    [sourceKey('env', src(2)), { revision: sha(2), width: 128, height: 96, duration: 1, fps: 24, hasAudio: false }]]);
  const state = { exports: [], prepared: 0, copies: 0, saveCalls: 0, canceled: [], controls: {}, extraction: [] };
  const probe = async (env, value) => { if (value.signal?.aborted) throw Object.assign(Error('Canceled fixture probe'), { statusCode: 499 });
    const row = probes.get(sourceKey(env, value.source)); if (!row) throw Object.assign(Error('Missing fixture source'), { statusCode: 404 });
    if (value.sourceRevision && value.sourceRevision !== row.revision) throw Object.assign(Error('Changed fixture source'), { statusCode: 409 }); return structuredClone(row); };
  const media = {
    probe,
    async frame(env, value) { const info = await probe(env, value); return { dataUrl: png, width: 128, height: 96, time: Math.min(value.time, info.duration - 1 / info.fps) }; },
    async assemblyKey(env, value) { for (const clip of value.clips) await probe(env, clip); return digest({ env, value }); },
    async get(env, id) { const record = records.get(id); if (!record || record.environmentId !== env) throw Object.assign(Error('Missing fixture render'), { statusCode: 404 }); return structuredClone(record); },
    async export(env, value) {
      state.exports.push(value);
      if (state.controls.hold) await new Promise((resolve, reject) => {
        const abort = () => { state.canceled.push(value.exportId); reject(Object.assign(Error('Exact fixture render canceled'), { statusCode: 499 })); };
        value.signal.addEventListener('abort', abort, { once: true });
        state.controls.releases ??= new Map(); state.controls.releases.set(value.exportId, () => { value.signal.removeEventListener('abort', abort); resolve(); });
      });
      const record = { id: value.exportId, projectId: value.projectId, environmentId: env, status: 'complete', assemblyKey: value.assemblyKey,
        clips: structuredClone(value.clips), width: value.width, height: value.height, fps: value.fps, format: value.format,
        duration: value.clips.reduce((sum, clip) => sum + Math.max(1, Math.round((clip.trimEnd - clip.trimStart) * value.fps)) / value.fps, 0),
        hasAudio: true, fileAvailable: true, url: '/fixture/' + value.exportId, filename: 'film.mp4', mimeType: 'video/mp4' };
      records.set(value.exportId, record); await writeFile(path.join(dir, value.exportId + '.json'), JSON.stringify(record));
      if (state.controls.lostAck) throw Error('Lost fixture ACK after completed media journal');
      return structuredClone(record);
    },
    async saveFilm(env, id) {
      state.saveCalls++; const row = records.get(id); assert.equal(row.environmentId, env);
      if (!row.assetId) { state.copies++; row.assetId = 'image_saved_film'; row.outputCopies = [{ assetId: row.assetId }]; }
      row.saveStatus = state.controls.saveFailure ? 'failed' : 'saved'; row.outputAvailable = true;
      probes.set(sourceKey(env, { kind: 'asset', assetId: row.assetId }), { revision: sha(333), width: row.width, height: row.height, fps: row.fps, duration: row.duration, hasAudio: row.hasAudio });
      return structuredClone(row);
    },
    async temporalIndex(env, value) { state.extraction.push(['index', env, value]); return { frameCount: 24, range: { start: 0, end: 1 } }; },
    async frameSheet(env, value) { state.extraction.push(['sheet', env, value]); return { dataUrl: png, frames: value.frameIndices }; },
    async audioSegment(env, value) { state.extraction.push(['audio', env, value]); return { dataUrl: 'data:audio/wav;base64,AAAA', duration: value.end - value.start }; },
  };
  let adapter = createDirectorMcpFilmMedia({ media });
  t.after(async () => { for (const release of state.controls.releases?.values() || []) release(); await adapter.close(); });
  return { get adapter() { return adapter; }, media, state, records, probes,
    async operation(n = 10, input = snapshot()) { return { id: uuid(n), snapshot: input, compiled: await adapter.compileRender(input), dispatchPrepared: false }; },
    async start(op, options = {}) { return adapter.startRender(op, { onPrepared: async () => { state.prepared++; op.dispatchPrepared = true; }, ...options }); },
    async restart(op) { await adapter.close(); if (op) records.set(op.id, JSON.parse(await readFile(path.join(dir, op.id + '.json'), 'utf8'))); adapter = createDirectorMcpFilmMedia({ media }); } };
}

test('Film compilation pins exact native IDs and maps sequential cuts using output-frame rounding', async t => {
  const f = await fixture(t), value = await f.adapter.compileRender(snapshot());
  assert.equal(value.timeMap[0].frameCount, 10); assert.equal(value.timeMap[1].frameStart, 10); assert.equal(value.timeMap[1].frameCount, 12);
  assert.equal(value.measurement.duration, 22 / 24); assert.equal(value.clips[0].source.promptId, 'native-1');
  assert.deepEqual(value.outputOptions, { format: 'mp4', width: 128, height: 96, fps: 24 });
  assert.equal(value.snapshotFingerprint, digest(snapshot())); assert.equal(f.state.exports.length, 0);
  assert.equal(value.timeMap[1].candidateOperationId, uuid(2));
});

test('out-of-range trims gaps duplicate placements arbitrary paths and unsupported settings fail before rendering', async t => {
  const f = await fixture(t);
  for (const mutate of [value => { value.clips[0].sourceOut = 1.01; }, value => { value.clips[1].timelineStart += .1; },
    value => { value.clips[1].placementId = value.clips[0].placementId; }, value => { value.clips[0].source = { kind: 'job', path: 'C:/not-owned.mp4' }; },
    value => { value.options.filter = 'arbitrary ffmpeg'; }, value => { value.options.fps = 61; }, value => { value.options.width = 127; }]) {
    const value = snapshot(); mutate(value); await assert.rejects(f.adapter.compileRender(value));
  }
  assert.equal(f.state.exports.length, 0);
});

test('source revision changes reject compilation frame evidence and late start before onPrepared', async t => {
  const f = await fixture(t), op = await f.operation(); f.probes.get(sourceKey('env', src(1))).revision = sha(999);
  await assert.rejects(f.adapter.probeCandidate('env', { source: src(1), sourceRevision: sha(1) }), { statusCode: 409 });
  await assert.rejects(f.adapter.frameCandidate('env', { source: src(1), sourceRevision: sha(1), time: .2 }), { statusCode: 409 });
  await assert.rejects(f.start(op), { statusCode: 409 }); assert.equal(f.state.prepared, 0); assert.equal(f.state.exports.length, 0);
});

test('concurrent same-operation admission submits once and returns the same immutable receipt', async t => {
  const f = await fixture(t), op = await f.operation(); f.state.controls.hold = true;
  const [one, two] = await Promise.all([f.start(op), f.start(op)]);
  assert.deepEqual(one.receipt, two.receipt); assert.equal(f.state.exports.length, 1); assert.equal(f.state.prepared, 1);
  assert.equal(one.status, 'running'); f.state.controls.releases.get(op.id)();
  const done = await waitFor(async () => { const value = await f.adapter.inspectRender(op); return value.status === 'succeeded' && value; });
  assert.equal(done.result.completed, false); assert.equal(done.result.reviewStatus, 'not-evaluated');
  assert.ok(Math.abs(done.result.measurement.duration - 22 / 24) < 1e-9); assert.deepEqual(done.receipt.timeMap, op.compiled.timeMap);
});

test('changed snapshots compilations and foreign completed journals cannot be adopted', async t => {
  const f = await fixture(t), op = await f.operation(); await f.start(op); await waitFor(async () => (await f.adapter.inspectRender(op)).status === 'succeeded');
  const changed = structuredClone(op); changed.snapshot.clips[0].sourceIn = 0;
  await assert.rejects(f.adapter.inspectRender(changed), { statusCode: 409 });
  const altered = structuredClone(op); altered.compiled.clips[0].trimEnd = .4;
  await assert.rejects(f.adapter.inspectRender(altered), { statusCode: 409 });
  f.records.get(op.id).projectId = 'another-work'; await assert.rejects(f.adapter.inspectRender(op), { code: 'director_film_render_owner_mismatch' });
});

test('a completed journal with a short or missing physical render is never adopted as success', async t => {
  const f = await fixture(t), op = await f.operation(); await f.start(op); await waitFor(async () => (await f.adapter.inspectRender(op)).status === 'succeeded');
  f.records.get(op.id).duration = .2; await assert.rejects(f.adapter.inspectRender(op), { code: 'director_film_render_owner_mismatch' });
  f.records.get(op.id).duration = op.compiled.measurement.duration; f.records.get(op.id).fileAvailable = false;
  assert.equal((await f.adapter.inspectRender(op)).status, 'unknown');
  f.records.delete(op.id); await waitFor(async () => (await f.adapter.inspectRender(op)).status === 'unknown'); assert.equal(f.state.exports.length, 1);
});

test('lost completion ACK and restart recover only the fixed export UUID without another render', async t => {
  const f = await fixture(t), op = await f.operation(); f.state.controls.lostAck = true; await f.start(op);
  await waitFor(async () => (await f.adapter.inspectRender(op)).status === 'succeeded'); await f.restart(op);
  const recovered = await f.start(op); assert.equal(recovered.status, 'succeeded'); assert.equal(recovered.receipt.exportId, op.id);
  assert.equal(f.state.exports.length, 1); assert.equal(f.state.prepared, 1);
});

test('prepared operation without an exact completed or live render remains unknown and never resubmits', async t => {
  const f = await fixture(t), op = await f.operation(); op.dispatchPrepared = true; await f.restart();
  assert.equal((await f.adapter.inspectRender(op)).status, 'unknown');
  assert.equal((await f.start(op)).status, 'unknown'); assert.equal((await f.adapter.cancelRender(op)).status, 'unknown');
  assert.equal(f.state.exports.length, 0); assert.equal(f.state.prepared, 0);
});

test('cancel aborts only the exact Film render while another operation continues', async t => {
  const f = await fixture(t), one = await f.operation(11), two = await f.operation(12); f.state.controls.hold = true;
  await Promise.all([f.start(one), f.start(two)]); await f.adapter.cancelRender(one);
  await waitFor(async () => (await f.adapter.inspectRender(one)).status === 'canceled');
  assert.deepEqual(f.state.canceled, [one.id]); assert.equal((await f.adapter.inspectRender(two)).status, 'running');
  f.state.controls.releases.get(two.id)(); await waitFor(async () => (await f.adapter.inspectRender(two)).status === 'succeeded');
});

test('cancel during the durable admission callback blocks late media dispatch', async t => {
  const f = await fixture(t), op = await f.operation(), entered = deferred(), release = deferred();
  const starting = f.start(op, { onPrepared: async () => { entered.resolve(); await release.promise; } });
  starting.catch(() => {}); await entered.promise; await f.adapter.cancelRender(op); release.resolve();
  await assert.rejects(starting, { statusCode: 499 }); assert.equal(f.state.exports.length, 0);
});

test('failed durable callback never starts rendering or silently retries the same operation', async t => {
  const f = await fixture(t), op = await f.operation();
  await assert.rejects(f.start(op, { onPrepared: async () => { throw Error('Synthetic SQL commit failure'); } }), /Synthetic SQL/);
  await assert.rejects(f.start(op), /Synthetic SQL/); assert.equal(f.state.exports.length, 0);
});

test('a synchronous uncertain dispatch is retained as unknown and cannot resubmit the same operation', async t => {
  const f = await fixture(t), op = await f.operation(); let invoked = 0;
  f.media.export = () => { invoked++; throw Error('Synthetic lost synchronous media dispatch acknowledgement'); };
  await assert.rejects(f.start(op), /Synthetic lost/);
  assert.equal((await f.adapter.inspectRender(op)).status, 'unknown');
  await assert.rejects(f.start(op)); assert.equal(invoked, 1);
});

test('partial save failure stays failed and retries index the same output copy before whole-Film evidence', async t => {
  const f = await fixture(t), op = await f.operation(); await f.start(op); await waitFor(async () => (await f.adapter.inspectRender(op)).status === 'succeeded');
  await assert.rejects(f.adapter.readRendered(op), { code: 'director_film_asset_not_saved' });
  f.state.controls.saveFailure = true; assert.equal((await f.adapter.saveRender(op)).status, 'failed');
  f.state.controls.saveFailure = false; const saved = await f.adapter.saveRender(op); await f.adapter.saveRender(op);
  assert.equal(f.state.copies, 1); assert.equal(saved.status, 'succeeded'); assert.equal(saved.result.completed, false);
  const read = await f.adapter.readRendered(op, { assetId: saved.result.assetId, sourceRevision: saved.result.sourceRevision });
  assert.equal(read.source.kind, 'asset'); assert.equal(read.sourceRevision, sha(333)); assert.ok(Math.abs(read.measurement.duration - 22 / 24) < 1e-9);
  const frame = await f.adapter.readRendered(op, { sourceRevision: read.sourceRevision, time: .2 });
  assert.equal(frame.dataUrl, png); assert.equal(frame.reviewStatus, 'not-evaluated');
  await assert.rejects(f.adapter.readRendered(op, { assetId: 'foreign-asset' }), { statusCode: 409 });
  await assert.rejects(f.adapter.readRendered(op, { sourceRevision: sha(666) }), { statusCode: 409 });
  op.result = structuredClone(saved.result); f.probes.get(sourceKey('env', saved.result.source)).revision = sha(444);
  await assert.rejects(f.adapter.readRendered(op), { statusCode: 409 }, 'Saved owner revision is enforced even when the caller omits it.');
});

test('private evidence wrappers forward only exact pinned sources and range checks', async t => {
  const f = await fixture(t), input = { source: src(1), sourceRevision: sha(1) };
  const index = await f.adapter.temporalIndex('env', input); assert.equal(index.sourceRevision, sha(1));
  await f.adapter.frameSheet('env', { ...input, frameIndices: [0, 12, 23], columns: 3 });
  await f.adapter.audioSegment('env', { ...input, start: .1, end: .9 });
  assert.deepEqual(f.state.extraction.map(value => value[0]), ['index', 'sheet', 'audio']);
  await assert.rejects(f.adapter.audioSegment('env', { ...input, start: .1, end: 1.01 }), { statusCode: 400 });
  await assert.rejects(f.adapter.temporalIndex('env', { ...input, source: { ...src(1), environmentId: 'another-env' } }), { statusCode: 400 });
  assert.equal(index.completed, false);
});

test('close aborts and drains an exact pending frame derivation before any source-cache mutation', async t => {
  const f = await fixture(t), entered = deferred(); let cacheWrites = 0;
  f.media.temporalIndex = async (env, value) => { entered.resolve(); return new Promise((resolve, reject) => {
    value.signal.addEventListener('abort', () => reject(Object.assign(Error('Exact source decode canceled'), { statusCode: 499 })), { once: true });
  }); };
  const adapter = createDirectorMcpFilmMedia({ media: f.media, sources: { source: async () => { cacheWrites++; assert.fail('The canceled decoded frame must not be cached.'); }, read: async () => assert.fail('No cached frame exists.') } });
  const pending = adapter.deriveFrameSource('env', { source: src(1), sourceRevision: sha(1), sourceIn: .1, sourceOut: .53, edge: 'end' });
  const rejected = assert.rejects(pending, { statusCode: 499 }); await entered.promise;
  await adapter.close(); await rejected; assert.equal(cacheWrites, 0);
  await assert.rejects(adapter.deriveFrameSource('env', { source: src(1), sourceRevision: sha(1), sourceIn: .1, sourceOut: .53, edge: 'end' }), { statusCode: 503 });
});

test('actual shared FFmpeg media and Film saver preserve cuts audio originals and saved-asset reuse', { timeout: 30000 }, async t => {
  const owned = [], dir = await directory(t, async () => { for (const owner of owned.reverse()) await owner.close(); });
  const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static');
  const clipsDir = path.join(dir, 'sources'); await mkdir(clipsDir);
  const originals = new Map();
  for (const [n, color] of [[1, 'red'], [2, 'blue']]) {
    const file = path.join(clipsDir, 'source-' + n + '.mp4');
    await promisify(execFile)(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', `color=c=${color}:s=128x96:r=24:d=1`, '-f', 'lavfi', '-i', `sine=frequency=${n * 220}:duration=1`,
      '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-y', file], { windowsHide: true });
    originals.set('native-' + n, file);
  }
  const assets = new Map(), outputFolder = path.join(dir, 'visible-output'); await mkdir(outputFolder);
  let copies = 0;
  const saver = await createDirectorFilmSave({ directory: path.join(dir, 'saver'), appRoot: dir, privateDirectory: path.join(dir, 'private'),
    gallery: { async indexSavedFilm(file) { const id = 'image_real_film_' + ++copies; assets.set(id, file); return { assetId: id }; } } });
  const media = await createComfyVideoProjectMedia({ directory: path.join(dir, 'media'), filmSave: saver,
    resolveJobFile: async (env, id, index) => { assert.equal(env, 'env'); assert.equal(index, 0); return { path: originals.get(id), filename: id + '.mp4', mimeType: 'video/mp4' }; },
    resolveAssetFile: async id => ({ path: assets.get(id), filename: 'saved-film.mp4', mimeType: 'video/mp4' }) });
  owned.push(media);
  let renderFailure; const exportMedia = media.export;
  media.export = (...args) => exportMedia(...args).catch(error => { renderFailure = error; throw error; });
  const sourceDirectory = path.join(dir, 'video-source-cache');
  const sources = await createComfyVideoSources({ directory: sourceDirectory, getEnvironment: id => ({ id }), request: async () => { assert.fail('Deriving a frame does not upload or generate.'); } });
  owned.push(sources);
  const adapter = createDirectorMcpFilmMedia({ media, sources }); owned.push(adapter);
  const input = snapshot();
  for (const clip of input.clips) clip.sourceRevision = (await adapter.probeCandidate('env', { source: clip.source })).revision;
  const op = { id: uuid(50), snapshot: input, compiled: await adapter.compileRender(input), dispatchPrepared: false };
  await adapter.startRender(op, { onPrepared: async () => { op.dispatchPrepared = true; } });
  const rendered = await waitFor(async () => { const value = await adapter.inspectRender(op);
    if (value.status === 'failed') assert.fail(renderFailure?.stack || JSON.stringify(value.error)); return value.status === 'succeeded' && value; });
  assert.ok(Math.abs(rendered.result.measurement.duration - 22 / 24) <= 1 / 24); assert.equal(rendered.result.measurement.hasAudio, true);
  const saved = await adapter.saveRender(op, { folder: outputFolder }); assert.equal(saved.status, 'succeeded');
  const whole = await adapter.readRendered(op, { assetId: saved.result.assetId, sourceRevision: saved.result.sourceRevision, time: .5 });
  assert.ok(whole.dataUrl.startsWith('data:image/png;base64,')); assert.equal(whole.sourceRevision, saved.result.sourceRevision);
  const evidence = createDirectorMcpEvidence({ media: adapter }), exactSource = { environmentId: 'env', source: saved.result.source, sourceRevision: saved.result.sourceRevision };
  const temporal = await evidence.prepare({ ...exactSource, kind: 'temporal', range: { start: 0, end: saved.result.measurement.duration } });
  assert.equal(temporal.fullFrameCoverage, true);
  const images = await evidence.read(temporal, 0); assert.equal(images.content[0].type, 'image'); assert.equal(images.content[0].mimeType, 'image/jpeg');
  const audio = await evidence.prepare({ ...exactSource, kind: 'audio', range: { start: .1, end: .5 } });
  const sound = await evidence.read(audio, 0); assert.equal(sound.content[0].type, 'audio'); assert.equal(sound.content[0].mimeType, 'audio/wav');
  const derivative = { source: input.clips[0].source, sourceRevision: input.clips[0].sourceRevision, sourceIn: .1, sourceOut: .53, edge: 'end' };
  const [cached, replay] = await Promise.all([adapter.deriveFrameSource('env', derivative), adapter.deriveFrameSource('env', derivative)]);
  assert.equal(adapter.derivedReferenceIdempotent, true); assert.equal(cached.id, replay.id); assert.equal(cached.frameIndex, 12); assert.equal(cached.time, .5);
  const image = await sources.read('env', cached.sourceId); assert.equal(image.digest, cached.revision);
  const restarted = createDirectorMcpFilmMedia({ media, sources }); owned.push(restarted);
  assert.equal((await restarted.deriveFrameSource('env', derivative)).id, cached.id, 'Existing source artifact journal, not only a live map, makes retry idempotent.');
  const startFrame = await restarted.deriveFrameSource('env', { ...derivative, edge: 'start' });
  assert.equal(startFrame.frameIndex, 2); assert.equal(startFrame.time, 2 / 24); assert.notEqual(startFrame.id, cached.id);
  await assert.rejects(sources.source('env', { dataUrl: whole.dataUrl, artifactKey: cached.artifactKey }), { statusCode: 400 });
  await assert.rejects(sources.source('env', { dataUrl: whole.dataUrl }, { artifactKey: 'public-bypass' }), { statusCode: 400 });
  await writeFile(path.join(sourceDirectory, cached.sourceId + '.png'), Buffer.from('Synthetic corrupted cached source'));
  await assert.rejects(restarted.deriveFrameSource('env', derivative), { statusCode: 409 }); await restarted.close();
  for (const file of originals.values()) assert.ok((await readFile(file)).length > 0);
});

test('actual 95-frame fractional output supports bounded whole and boundary evidence and its exact last displayed reference', { timeout: 30000 }, async t => {
  const owned = [], dir = await directory(t, async () => { for (const owner of owned.reverse()) await owner.close(); });
  const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), original = path.join(dir, '95-frames.mp4');
  await promisify(execFile)(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=128x96:r=24', '-frames:v', '95',
    '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', original], { windowsHide: true });
  const before = await readFile(original), source = { kind: 'asset', assetId: 'image_fractional' };
  const media = await createComfyVideoProjectMedia({ directory: path.join(dir, 'media'), resolveJobFile: async () => assert.fail('No job or generation is needed.'),
    resolveAssetFile: async id => { assert.equal(id, source.assetId); return { path: original, mimeType: 'video/mp4' }; } }); owned.push(media);
  const sources = await createComfyVideoSources({ directory: path.join(dir, 'source-cache'), getEnvironment: id => ({ id }),
    request: async () => assert.fail('Reference extraction never uploads or generates.') }); owned.push(sources);
  const adapter = createDirectorMcpFilmMedia({ media, sources }); owned.push(adapter);
  const measured = await adapter.probeCandidate('env', { source }), request = { environmentId: 'env', source, sourceRevision: measured.revision, kind: 'temporal' };
  assert.equal(measured.duration, 3.958333); assert.equal(measured.fps, 24);
  const evidence = createDirectorMcpEvidence({ media: adapter });
  for (const [startFrame, endFrame] of [[0, 95], [0, 64], [32, 95]]) {
    const range = Object.freeze({ start: startFrame / 24, end: endFrame / 24 }), manifest = await evidence.prepare({ ...request, range });
    assert.equal(manifest.range.end, Math.min(range.end, measured.duration));
    assert.deepEqual(manifest.parts.flatMap(p => p.frameIndices), Array.from({ length: endFrame - startFrame }, (_, i) => i + startFrame));
    assert.equal(manifest.fullFrameCoverage, true); assert.equal(range.end, endFrame / 24);
    if (endFrame === 95) assert.deepEqual(manifest.requestedRange, range);
    for (let i = 0; i < manifest.parts.length; i++) {
      const issued = await evidence.read(manifest, i); assert.equal(issued.content[0].type, 'image');
      assert.equal(issued.content[0].mimeType, 'image/jpeg'); assert.equal(issued.sourceRevision, measured.revision);
    }
  }
  await assert.rejects(evidence.prepare({ ...request, range: { start: 0, end: measured.duration + .000002 } }), { statusCode: 400 });
  const derivedRequest = Object.freeze({ source, sourceRevision: measured.revision, sourceIn: 0, sourceOut: 95 / 24, edge: 'end' });
  const reference = await adapter.deriveFrameSource('env', derivedRequest);
  assert.equal(reference.frameIndex, 94); assert.equal(reference.time, 94 / 24);
  assert.equal(derivedRequest.sourceOut, 95 / 24); assert.equal(reference.requestedRange.end, 95 / 24);
  assert.equal(reference.displayedRange.end, measured.duration);
  const cached = await sources.read('env', reference.sourceId);
  const direct = (await promisify(execFile)(ffmpeg, ['-v', 'error', '-i', original, '-vf', 'select=eq(n\\,94)',
    '-fps_mode', 'passthrough', '-frames:v', '1', '-f', 'image2pipe', '-c:v', 'png', 'pipe:1'], { windowsHide: true, encoding: 'buffer', maxBuffer: 1024 * 1024 })).stdout;
  const sharp = (await import('sharp')).default;
  assert.deepEqual(await sharp(cached.buffer).raw().toBuffer(), await sharp(direct).raw().toBuffer(), 'The derived image is actual frame94, never a duplicated or invented frame95.');
  await assert.rejects(adapter.deriveFrameSource('env', { ...derivedRequest, sourceOut: measured.duration + .000002 }), { statusCode: 400 });
  assert.deepEqual(await readFile(original), before, 'Evidence and cached reference extraction leave the original output bytes unchanged.');
});

test('terminal B2 child retains native source beyond 2000 jobs after unpin and after full Comfy restart', { timeout: 30000 }, async t => {
  const dir = await directory(t), require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), clip = path.join(dir, 'fixture-original.mp4');
  await promisify(execFile)(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=128x96:r=24:d=0.5', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-y', clip], { windowsHide: true });
  const bytes = await readFile(clip); let views = 0, cacheOptions;
  const server = createServer(async (req, res) => {
    for await (const _ of req) { /* Drain synthetic API requests. */ }
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/object_info') return res.end(JSON.stringify({ FixtureOutput: { input: { required: { text: ['STRING'] } }, output: [], output_node: true } }));
    if (req.url === '/system_stats') return res.end(JSON.stringify({ system: {}, devices: [] }));
    if (req.url === '/prompt') return res.end(JSON.stringify({ prompt_id: 'ordinary-after-window', number: 1 }));
    if (req.url === '/queue') return res.end(JSON.stringify({ queue_pending: [], queue_running: [] }));
    if (req.url.startsWith('/history')) return res.end('{}');
    if (req.url.startsWith('/view?')) { views++; res.setHeader('Content-Type', 'video/mp4'); return res.end(bytes); }
    res.statusCode = 404; res.end('{}');
  });
  await listenForFetch(server);
  let service;
  const dataDir = path.join(dir, 'app-data'), factoryOptions = { dataDir,
    serviceFactories: { videoOutputCache: options => { cacheOptions = options; return createComfyVideoOutputCache(options); },
      video: () => ({ close() {}, handle: async () => null, isPreparing: () => false, async generate(env, body, admission) {
        await admission.assertExecutionAdmission();
        const native = admission.jobReservation;
        Object.assign(native, { id: 'original-native', promptId: 'original-native', environmentId: env, origin: 'composer-video', status: 'complete', outputsFinalized: true,
          settings: body.settings, files: [{ filename: 'original.mp4', subfolder: '', type: 'output', mimeType: 'video/mp4' }] });
        await service.mcpComposerAdmission.persist(); return { prompt_id: native.promptId, job: structuredClone(native), settings: body.settings };
      } }) } };
  service = await createComfyService(factoryOptions);
  t.after(async () => { await service.close(); server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); });
  const env = (await service.handle({ method: 'POST', path: '/api/comfy/environments', body: { name: 'Retained source fixture', url: `http://127.0.0.1:${server.address().port}` } })).data;
  const key = { workId: 'film-retention', operationId: uuid(80), fingerprint: sha(80) }, reservationKey = { kind: 'video', environmentId: env.id, requestId: key.operationId, ...key };
  const row = await service.mcpComposerAdmission.reserve(reservationKey); await service.mcpComposerAdmission.pinDirector(reservationKey);
  const scene = { id: 'retained-shot', name: 'Retained exact source', random: false, continuation: null, trimStart: 0, trimEnd: .5,
    settings: { recipeId: 'ltx23', mode: 'text', prompt: 'Synthetic retention fixture', width: 128, height: 96, frames: 12, fps: 24, seed: 1, models: { primary: 'fixture' }, output: { format: 'mp4' } } };
  await service.videos.projects.directorExternal.ensure(env.id, { ...key, scene, autoReleaseMemory: false });
  await service.videos.projects.directorExternal.start(env.id, key, { jobReservation: row, assertExecutionAdmission: async () => { row.mcpComposerDispatchPrepared = true; await service.mcpComposerAdmission.persist(); } });
  await waitFor(async () => (await service.videos.projects.directorExternal.get(env.id, key, { jobReservation: row })).run?.status === 'complete');
  await service.mcpComposerAdmission.unpinDirector(reservationKey);
  const source = { kind: 'job', environmentId: env.id, promptId: 'original-native', fileIndex: 0 };
  const before = await service.videos.directorFilmMedia.probeSource(env.id, { source }); assert.equal(views, 1);
  const ordinaryRows = await Promise.all(Array.from({ length: 2001 }, (_, n) => service.mcpComposerAdmission.reserve({ kind: 'music', environmentId: env.id, requestId: uuid(1000 + n), fingerprint: sha(1000 + n) })));
  for (const value of ordinaryRows) value.status = 'complete'; await service.mcpComposerAdmission.persist();
  await service.execution.submit(env.id, { workflow: { 1: { class_type: 'FixtureOutput', inputs: { text: 'Trigger existing history prune only' } } } });
  assert.equal(service.mcpComposerAdmission.find(reservationKey).retainUntilDirectorSettled, false);
  assert.equal(service.videos.projects.referencedPromptIds().has('original-native'), true);
  await service.close(); service = await createComfyService(factoryOptions);
  const after = await service.videos.directorFilmMedia.probeSource(env.id, { source, sourceRevision: before.sourceRevision });
  assert.equal(after.sourceRevision, before.sourceRevision); assert.equal(views, 1, 'The existing immutable output cache is reused without downloading or copying another original.');
  const preserved = await service.videos.projects.directorExternal.get(env.id, key, { jobReservation: service.mcpComposerAdmission.find(reservationKey) });
  assert.equal(preserved.candidate.promptId, 'original-native');
  await service.close();
  const cache = await createComfyVideoOutputCache({ ...cacheOptions, getEnvironment: () => env,
    getJob: async () => { throw Object.assign(Error('Synthetic genuinely absent native receipt'), { statusCode: 404 }); } });
  await assert.rejects(cache.resolve(env.id, 'original-native', 0), { statusCode: 404 }, 'A cache file alone never fabricates missing native provenance.'); await cache.close();
});
