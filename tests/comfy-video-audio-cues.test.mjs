import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { createRequire } from 'node:module';
import { normalizeAudioCues, audioCuesMixPlan } from '../backend/comfy-video-audio-cues.mjs';
import { createComfyVideoProjectMedia } from '../backend/comfy-video-project-media.mjs';
import { createDirectorMcpFilmMedia } from '../backend/director-mcp-film-media.mjs';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), run = promisify(execFile);
const sha = value => String(value).repeat(64), id = value => `b1021022-1234-4000-8000-${String(value).padStart(12, '0')}`;
const cue = (cueId = 'music') => ({ cueId, source: { kind: 'asset', assetId: cueId }, sourceRevision: sha('a'), sourceIn: .2, sourceOut: 1.2,
  timelineStart: .25, gainDb: 0, fadeIn: .1, fadeOut: .2 });
const mix = () => ({ schemaVersion: 1, cues: [cue()], original: { muted: false, gainDb: -12 } });
const measured = () => [{ duration: 2, sampleRate: 44100, channels: 1 }];

test('cue sample mapping retains source-rate trim, output placement, independent fades and unnormalized overlap', () => {
  const value = mix(); value.cues.push({ ...cue('fx'), timelineStart: .5, gainDb: 6 });
  const plan = audioCuesMixPlan(value, { audioSources: [...measured(), ...measured()], videoDuration: 2, originalHasAudio: true });
  assert.equal(plan.timeMap[0].sourceSampleStart, 8820); assert.equal(plan.timeMap[0].sourceSampleEnd, 52920);
  assert.equal(plan.timeMap[0].outputSampleStart, 12000); assert.equal(plan.timeMap[0].outputSampleEnd, 60000);
  assert.match(plan.filter, /adelay=12000S:all=1/); assert.match(plan.filter, /amix=inputs=3:.*normalize=0/);
  assert.match(plan.filter, /afade=t=out:st=0.8:d=0.2/); assert.equal(plan.semanticReview, 'not-evaluated');
  assert.equal(plan.automaticNormalization, false); assert.equal(plan.automaticDucking, false);
});

test('cue validation refuses unsafe sources, duplicate IDs, stale/unmeasured audio, implicit tail clipping and invalid fades', () => {
  for (const alter of [value => { value.cues[0].source = { kind: 'asset', path: 'C:/anything.wav' }; },
    value => value.cues.push(cue()), value => { value.cues[0].sourceRevision = 'no'; }, value => { value.original.muted = 'false'; },
    value => { value.cues[0].fadeOut = 1; }, value => { value.cues[0].gainDb = 13; }]) {
    const value = mix(); alter(value); assert.throws(() => normalizeAudioCues(value));
  }
  const late = mix(); late.cues[0].timelineStart = 1.5;
  assert.throws(() => audioCuesMixPlan(late, { audioSources: measured(), videoDuration: 2 }), /Trim it explicitly/);
  assert.throws(() => audioCuesMixPlan(mix(), { audioSources: [{ duration: 1, sampleRate: 44100 }], videoDuration: 2 }), /measured audio source/);
  assert.throws(() => audioCuesMixPlan(mix(), { audioSources: [{ duration: 2 }], videoDuration: 2 }));
  const muted = audioCuesMixPlan({ schemaVersion: 1, cues: [], original: { muted: true, gainDb: 0 } }, { audioSources: [], videoDuration: 2, originalHasAudio: true });
  assert.equal(muted.output, null);
});

async function fixture(t) {
  const root = await ensureDevelopmentDirectory(undefined, 'runs', 'director-film-audio-2026-10-22', 'media-tests');
  const dir = await mkdtemp(path.join(root, 'mix-')), owners = [], commands = [];
  t.after(async () => { for (const owner of owners.reverse()) await owner.close(); assert.equal(path.dirname(dir), root); await rm(dir, { recursive: true, force: true }); });
  const video = path.join(dir, 'video.mp4'), music = path.join(dir, 'music.wav'), sfx = path.join(dir, 'sfx.wav');
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=blue:s=128x96:r=24:d=1', '-f', 'lavfi', '-i',
    'aevalsrc=0.2*sin(2*PI*220*t):s=48000:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-threads', '1', '-n', video], { windowsHide: true });
  for (const [file, frequency, rate] of [[music, 440, 44100], [sfx, 880, 48000]])
    await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `aevalsrc=0.2*sin(2*PI*${frequency}*t):s=${rate}:d=2`, '-c:a', 'pcm_s16le', '-n', file], { windowsHide: true });
  const assets = new Map([['music', music], ['sfx', sfx]]), revisions = new Map([['music', sha('a')], ['sfx', sha('b')]]), indexed = [];
  const saver = await createDirectorFilmSave({ directory: path.join(dir, 'saves'), appRoot: dir, privateDirectory: path.join(dir, 'private'),
    gallery: { async indexSavedFilm(file, metadata) { indexed.push(metadata); assets.set('savedFilm', file); return { assetId: 'savedFilm' }; } } });
  const mediaDirectory = path.join(dir, 'private', 'media');
  const options = { directory: mediaDirectory, filmSave: saver, resolveJobFile: async () => ({ path: video }),
    resolveAssetFile: async assetId => ({ path: assets.get(assetId) }),
    resolveAudioFile: async (_env, source) => ({ path: assets.get(source.assetId), revision: revisions.get(source.assetId), mimeType: 'audio/wav' }),
    spawnProcess: undefined };
  const media = await createComfyVideoProjectMedia(options); owners.push(media);
  const adapter = createDirectorMcpFilmMedia({ media }); owners.push(adapter);
  const source = { kind: 'job', environmentId: 'env', promptId: 'clip', fileIndex: 0 }, info = await adapter.probeCandidate('env', { source });
  const audioMix = mix(); audioMix.cues.push({ ...cue('sfx'), sourceRevision: sha('b'), sourceIn: .5, sourceOut: 1.5, timelineStart: .75, gainDb: -6, fadeIn: .1, fadeOut: .1 });
  for (const item of audioMix.cues) Object.assign(item, { role: item.cueId === 'sfx' ? 'sfx' : 'music', provenance: { kind: 'registered-audio' }, requirementIds: [] });
  const input = { schemaVersion: 1, projectId: 'filmAudio', environmentId: 'env', renderPlanFingerprint: sha('f'),
    clips: [0, 1].map(n => ({ placementId: 'place' + n, shotId: 'shot' + n, candidateOperationId: id(n + 1), source, sourceRevision: info.revision, sourceIn: 0, sourceOut: 1 })),
    options: { format: 'mp4', fps: 24 }, audioMix };
  const outputFolder = path.join(dir, 'visible'); await mkdir(outputFolder);
  return { dir, owners, options, media, adapter, input, revisions, assets, indexed, outputFolder, commands,
    originals: await Promise.all([video, music, sfx].map(file => readFile(file))), originalFiles: [video, music, sfx] };
}

const samples = async file => (await run(ffmpeg, ['-v', 'error', '-i', file, '-map', '0:a:0', '-ar', '48000', '-ac', '1', '-f', 'f32le', 'pipe:1'],
  { windowsHide: true, encoding: 'buffer', maxBuffer: 3 * 1024 * 1024 })).stdout;
function amplitude(bytes, start, frequency, duration = .08) {
  const first = Math.round(start * 48000), count = Math.round(duration * 48000); let sine = 0, cosine = 0;
  for (let i = 0; i < count; i++) { const value = bytes.readFloatLE((first + i) * 4), angle = 2 * Math.PI * frequency * i / 48000; sine += value * Math.sin(angle); cosine += value * Math.cos(angle); }
  return 2 * Math.hypot(sine, cosine) / count;
}

test('actual Film FFmpeg cues overlap across a video cut with trim/gain/fades, preserve originals, save and recover exact receipts', { timeout: 30000 }, async t => {
  const f = await fixture(t), compiled = await f.adapter.compileRender(f.input);
  assert.equal(compiled.audioTimeMap[0].sourceSampleRate, 44100); assert.equal(compiled.audioTimeMap[0].outputSampleStart, 12000);
  const operation = { id: id(10), snapshot: f.input, compiled, dispatchPrepared: false };
  await f.adapter.startRender(operation, { onPrepared: async () => { operation.dispatchPrepared = true; } });
  const deadline = Date.now() + 20000; let result;
  while (Date.now() < deadline) { result = await f.adapter.inspectRender(operation); if (result.status !== 'running') break; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.equal(result.status, 'succeeded', JSON.stringify(result)); assert.equal(result.result.completed, false);
  const saved = await f.adapter.saveRender(operation, { folder: f.outputFolder }); assert.equal(saved.status, 'succeeded');
  const record = await f.media.get('env', operation.id), data = await samples(record.outputPath);
  assert.deepEqual(record.audioTimeMap, compiled.audioTimeMap); assert.equal(record.hasAudio, true);
  assert.deepEqual(f.indexed[0].film.audioMix, compiled.audioMix); assert.deepEqual(f.indexed[0].film.audioTimeMap, compiled.audioTimeMap);
  const editableCopy = await f.media.get('env', operation.id); editableCopy.audioMix.cues[0].gainDb = 12; editableCopy.audioTimeMap[0].outputSampleStart = 0;
  assert.deepEqual((await f.media.get('env', operation.id)).audioTimeMap, compiled.audioTimeMap, 'A returned DTO cannot mutate retained mix provenance.');
  assert.ok(Math.abs(amplitude(data, .1, 220) - .2 * 10 ** (-12 / 20)) < .008);
  assert.ok(amplitude(data, .1, 440) < .002); assert.ok(amplitude(data, .6, 440) > .18);
  assert.ok(amplitude(data, 1.05, 880) > .085, 'Second cue crosses video cut while overlapping first cue without automatic normalization.');
  assert.ok(amplitude(data, 1.7, 440) < .003); assert.ok(amplitude(data, .25, 440) < .13, 'Fade begins at cue placement.');
  assert.deepEqual(await Promise.all(f.originalFiles.map(file => readFile(file))), f.originals);
  await f.adapter.close(); await f.media.close();
  const restored = await createComfyVideoProjectMedia(f.options); f.owners.push(restored);
  assert.deepEqual((await restored.get('env', operation.id)).audioMix, record.audioMix);
  const reopened = createDirectorMcpFilmMedia({ media: restored }); f.owners.push(reopened);
  assert.equal((await reopened.inspectRender(operation)).status, 'succeeded');
  assert.equal((await reopened.readRendered(operation, { assetId: 'savedFilm' })).completed, false);
});

test('Film rechecks pinned audio before dispatch and a changed cue cannot reuse an old assembly or render receipt', { timeout: 30000 }, async t => {
  const f = await fixture(t), compiled = await f.adapter.compileRender(f.input);
  const changed = structuredClone(f.input); changed.audioMix.cues[0].gainDb = -3;
  assert.notEqual((await f.adapter.compileRender(changed)).assemblyKey, compiled.assemblyKey);
  const shifted = structuredClone(f.input); shifted.audioMix.cues[0].timelineStart = 1.5;
  await assert.rejects(f.adapter.compileRender(shifted), /Trim it explicitly/);
  f.revisions.set('music', sha('c')); let prepared = 0;
  await assert.rejects(f.adapter.startRender({ id: id(11), snapshot: f.input, compiled }, { onPrepared: async () => { prepared++; } }), { statusCode: 409 });
  assert.equal(prepared, 0); await assert.rejects(f.media.get('env', id(11)), { statusCode: 404 });
});

test('explicit original-audio mute and gain work without external cues and cannot be mixed with legacy soundtrack settings', { timeout: 30000 }, async t => {
  const f = await fixture(t), clips = [{ source: f.input.clips[0].source, sourceRevision: f.input.clips[0].sourceRevision, trimStart: 0, trimEnd: 1 }];
  const lowered = await f.media.export('env', { projectId: 'originalGain', clips, audioMix: { schemaVersion: 1, cues: [], original: { muted: false, gainDb: -12 } } });
  assert.ok(Math.abs(amplitude(await samples(lowered.storagePath), .4, 220) - .2 * 10 ** (-12 / 20)) < .008);
  const muted = await f.media.export('env', { projectId: 'originalMute', clips, audioMix: { schemaVersion: 1, cues: [], original: { muted: true, gainDb: 0 } } });
  assert.equal(muted.hasAudio, false);
  await assert.rejects(f.media.export('env', { projectId: 'conflict', clips, audioMix: { schemaVersion: 1, cues: [], original: { muted: true, gainDb: 0 } },
    audioTrack: { source: { kind: 'asset', assetId: 'music' } } }), /legacy soundtrack/);
});

test('a cue owner revision change during FFmpeg mixing prevents publishing a completed render or save record', { timeout: 30000 }, async t => {
  const f = await fixture(t); let changed = false, mixing = 0;
  const { readdir } = await import('node:fs/promises'), directory = path.join(f.dir, 'late-change');
  const service = await createComfyVideoProjectMedia({ ...f.options, directory,
    resolveAudioFile: async (...args) => ({ ...await f.options.resolveAudioFile(...args),
      assertCurrent: async () => { if (changed) throw Object.assign(Error('Exact cue owner changed during decoding'), { statusCode: 409 }); } }),
    spawnProcess(binary, args, options) { if (args.includes('-filter_complex')) { mixing++; changed = true; } return spawn(binary, args, options); } });
  f.owners.push(service);
  const clip = f.input.clips[0], selected = mix();
  await assert.rejects(service.export('env', { projectId: 'lateChange', exportId: id(12), clips: [{ source: clip.source, sourceRevision: clip.sourceRevision,
    trimStart: 0, trimEnd: 1 }], audioMix: { ...selected, cues: [{ ...selected.cues[0], sourceOut: .7 }] } }), { statusCode: 409 });
  assert.equal(mixing, 1); assert.deepEqual(await readdir(directory), []);
  await assert.rejects(service.get('env', id(12)), { statusCode: 404 });
  assert.deepEqual(await Promise.all(f.originalFiles.map(file => readFile(file))), f.originals);
});

test('explicit registered native video audio cue uses the video owner, pins its samples and mixes without an audio-owner fallback', { timeout: 30000 }, async t => {
  const f = await fixture(t), native = f.originalFiles[0], silent = path.join(f.dir, 'audioless.mp4');
  await run(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=128x96:r=24:d=1', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-n', silent], { windowsHide: true });
  let videoReads = 0, audioReads = 0;
  const media = await createComfyVideoProjectMedia({ ...f.options, directory: path.join(f.dir, 'native-audio-media'),
    resolveAssetFile: async assetId => { videoReads++; assert.ok(['nativeAudio', 'silent'].includes(assetId)); return { path: assetId === 'silent' ? silent : native, mimeType: 'video/mp4' }; },
    resolveAudioFile: async () => { audioReads++; throw Object.assign(Error('Audio owner permission denied'), { statusCode: 403 }); } });
  f.owners.push(media); const adapter = createDirectorMcpFilmMedia({ media }); f.owners.push(adapter);
  const source = { kind: 'video-audio', assetId: 'nativeAudio' }, receipt = await adapter.probeAudio('env', { source });
  assert.equal(receipt.sampleRate, 48000); assert.equal(receipt.sourceClock, 'decoded-audio-first-sample'); assert.equal(audioReads, 0);
  const nativeInfo = await media.probeAudio('env', { source, sourceRevision: receipt.sourceRevision }), nativeUrl = new URL(nativeInfo.url, 'http://localhost');
  const opened = await media.handle({ method: 'HEAD', path: nativeUrl.pathname, query: nativeUrl.searchParams });
  assert.equal(opened.file.mime, 'video/mp4'); assert.deepEqual(await opened.file.handle.readFile(), f.originals[0]); await opened.file.handle.close();
  const signal = await adapter.measureAudio('env', { source, sourceRevision: receipt.sourceRevision, range: { start: .1, end: .6 } });
  assert.equal(signal.source.kind, 'video-audio'); assert.equal(signal.coverage.complete, true); assert.equal(signal.completed, false);
  assert.equal(signal.coverage.clock, 'decoded-audio-first-sample'); assert.equal(signal.audioAcceptancePolicy, 'pending-owner-review');
  await assert.rejects(adapter.probeAudio('env', { source, sourceRevision: sha('c') }), { statusCode: 409 });
  const input = structuredClone(f.input); input.audioMix = { schemaVersion: 1, original: { muted: true, gainDb: 0 }, cues: [{ ...cue('nativeCue'), source,
    sourceRevision: receipt.sourceRevision, sourceIn: .1, sourceOut: .9, timelineStart: .5, role: 'ambience', provenance: { kind: 'video-native-audio' } }] };
  const compiled = await adapter.compileRender(input), operation = { id: id(13), snapshot: input, compiled };
  await adapter.startRender(operation, { onPrepared: async () => {} });
  const deadline = Date.now() + 15000; let state;
  while (Date.now() < deadline) { state = await adapter.inspectRender(operation); if (state.status !== 'running') break; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.equal(state.status, 'succeeded', JSON.stringify(state));
  const record = await media.get('env', id(13)), data = await samples(record.storagePath);
  assert.ok(amplitude(data, .2, 220) < .002, 'Original native audio is muted before the explicit cue placement.');
  assert.ok(amplitude(data, .75, 220) > .18); assert.ok(amplitude(data, 1.5, 220) < .002);
  assert.equal(record.audioTimeMap[0].source.kind, 'video-audio'); assert.equal(audioReads, 0);
  await assert.rejects(media.export('env', { projectId: 'legacyNativeAudio', clips: [{ source: f.input.clips[0].source }], audioTrack: { source } }), { statusCode: 400 });
  const before = videoReads;
  await assert.rejects(adapter.probeAudio('env', { source: { kind: 'asset', assetId: 'nativeAudio' } }), { statusCode: 403 });
  assert.equal(videoReads, before, 'An audio-owner denial is never retried through the video owner.');
  await assert.rejects(adapter.probeAudio('env', { source: { kind: 'video-audio', assetId: 'silent' } }), { statusCode: 422 });
  for (const unsafe of [{ kind: 'video-audio', assetId: '../private' }, { kind: 'video-audio', assetId: 'nativeAudio', path: native },
    { kind: 'video-audio', path: native }, { kind: 'video-audio', assetId: 'https://external/video.mp4' }])
    await assert.rejects(adapter.probeAudio('env', { source: unsafe }), { statusCode: 400 });
  assert.deepEqual(await readFile(native), f.originals[0]);
});
