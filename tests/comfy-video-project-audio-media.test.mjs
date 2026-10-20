import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createComfyVideoProjectMedia } from '../backend/comfy-video-project-media.mjs';
import { createDirectorFilmSave } from '../backend/director-film-save.mjs';
import { audioMixPlan } from '../backend/comfy-video-audio-filter.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), ffprobe = require('@ffprobe-installer/ffprobe').path;
const status = code => error => error.statusCode === code;
async function temporary(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-project-audio-'));
  t.after(async () => {
    const resolved = path.resolve(folder);
    assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('awiw-project-audio-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return folder;
}
function run(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const chunks = []; let errors = '';
    child.stdout.on('data', data => chunks.push(data)); child.stderr.on('data', data => { errors += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(errors)) : resolve(Buffer.concat(chunks)));
  });
}
async function video(file, { duration = 1, audio = false } = {}) {
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', `color=c=blue:s=96x64:r=10:d=${duration}`,
    ...(audio ? ['-f', 'lavfi', '-i', `aevalsrc=0.2*sin(2*PI*220*t):s=48000:d=${duration}`] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', ...(audio ? ['-c:a', 'aac', '-b:a', '192k'] : []), '-threads', '1', '-n', file]);
}
async function soundtrack(file) {
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'aevalsrc=if(lt(t\\,0.5)\\,0.2*sin(2*PI*440*t)\\,0.2*sin(2*PI*880*t)):s=48000:d=2.5', '-c:a', 'pcm_s16le', '-threads', '1', '-n', file]);
}
const metadata = async file => JSON.parse((await run(ffprobe, ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', file])).toString());
const samples = file => run(ffmpeg, ['-v', 'error', '-nostdin', '-i', file, '-map', '0:a:0', '-ar', '48000', '-ac', '1', '-f', 'f32le', 'pipe:1']);
function amplitude(bytes, start, frequency, duration = .1) {
  const first = Math.round(start * 48000), count = Math.round(duration * 48000); let sine = 0, cosine = 0;
  for (let index = 0; index < count; index++) {
    assert.ok((first + index) * 4 + 4 <= bytes.length, 'Audio must cover the requested timeline point.');
    const value = bytes.readFloatLE((first + index) * 4), angle = 2 * Math.PI * frequency * index / 48000;
    sine += value * Math.sin(angle); cosine += value * Math.cos(angle);
  }
  return 2 * Math.hypot(sine, cosine) / count;
}

test('soundtrack assembly identity resolves pinned files without spawning and the film saves with its mixed audio', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'), music = path.join(folder, 'music.wav');
  await video(input, { audio: true }); await soundtrack(music);
  const source = { kind: 'upload', uploadId: 'director_score' }, commands = [], indexed = [];
  let revision = 'a'.repeat(64);
  const filmSave = await createDirectorFilmSave({ directory: path.join(folder, 'private', 'saves'), appRoot: path.join(folder, 'app'),
    gallery: { async indexSavedFilm(file) { indexed.push(file); return { assetId: 'film_asset' }; } } });
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'private', 'media'), filmSave,
    resolveJobFile: async () => ({ path: input }), resolveAudioFile: async () => ({ path: music, filename: 'music.wav', mimeType: 'audio/wav', revision }),
    spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } });
  t.after(() => service.close());
  const clips = [{ source: { kind: 'job', promptId: 'director_take', fileIndex: 0 }, trimStart: 0, trimEnd: 1 }];
  const audioTrack = { source, sourceInfo: { revision }, trimStart: .5, trimEnd: 1.5, volumeDb: -18, originalVolumeDb: 0, fadeIn: .1, fadeOut: .2 };
  const assemblyKey = await service.assemblyKey('env', { clips, format: 'mp4', audioTrack });
  assert.match(assemblyKey, /^[a-f0-9]{64}$/);
  assert.equal(await service.assemblyKey('env', { clips, format: 'mp4', audioTrack }), assemblyKey);
  assert.notEqual(await service.assemblyKey('env', { clips, format: 'mp4', audioTrack: { ...audioTrack, volumeDb: -12 } }), assemblyKey);
  revision = 'b'.repeat(64);
  await assert.rejects(service.assemblyKey('env', { clips, format: 'mp4', audioTrack }), status(409));
  assert.notEqual(await service.assemblyKey('env', { clips, format: 'mp4', audioTrack: { ...audioTrack, sourceInfo: { revision } } }), assemblyKey);
  assert.equal(commands.length, 0, 'Hashing verifies file identity without starting FFprobe outside its queue.');
  revision = audioTrack.sourceInfo.revision;
  const exported = await service.export('env', { projectId: 'director_film', name: 'Director film', clips, format: 'mp4', audioTrack, assemblyKey });
  const saved = await service.saveFilm('env', exported.id);
  assert.equal(saved.saveStatus, 'saved'); assert.equal(saved.assetId, 'film_asset'); assert.equal(saved.hasAudio, true);
  assert.equal(saved.assemblyKey, assemblyKey); assert.equal(saved.audioTrack.sourceInfo.revision, revision);
  assert.equal(saved.audioTrack.sourceInfo.duration, 2.5); assert.deepEqual(indexed, [saved.outputPath]);
  assert.equal((await metadata(saved.outputPath)).streams.find(stream => stream.codec_type === 'audio').codec_name, 'aac');
  assert.deepEqual(await fs.readFile(saved.outputPath), await fs.readFile(saved.storagePath));
});

test('trimmed soundtrack aligns, fades and mixes original audio without implicit normalization in all audio export formats', async t => {
  const folder = await temporary(t), original = path.join(folder, 'original.mp4'), silent = path.join(folder, 'silent.mp4'), music = path.join(folder, 'music.wav');
  await video(original, { audio: true }); await video(silent); await soundtrack(music);
  const before = await Promise.all([original, silent, music].map(file => fs.readFile(file))), source = { kind: 'upload', uploadId: 'upload_music' }, revision = 'a'.repeat(64);
  const directory = path.join(folder, 'media');
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async (_, id) => ({ path: id === 'original' ? original : silent }),
    resolveAudioFile: async (environmentId, selected) => { assert.equal(environmentId, 'env'); assert.deepEqual(selected, source); return { path: music, filename: 'music.wav', mimeType: 'audio/wav', revision }; } });
  t.after(() => service.close());
  const info = await service.probeAudio('env', { source });
  assert.equal(info.duration, 2.5); assert.equal(info.revision, revision); assert.equal(info.mimeType, 'audio/wav');
  const playback = new URL(info.url, 'http://localhost');
  assert.match(playback.pathname, /project-audio-sources\/upload\/upload_music\/file$/);
  const openedMusic = await service.handle({ method: 'HEAD', path: playback.pathname, query: playback.searchParams });
  assert.equal(openedMusic.file.mime, 'audio/wav'); assert.deepEqual(await openedMusic.file.handle.readFile(), before[2]); await openedMusic.file.handle.close();
  const audioTrack = { source, sourceInfo: { ...info, duration: 999, filename: 'untrusted.wav' }, trimStart: .75, trimEnd: 2.25, offset: .5, volumeDb: -6, fadeIn: .3, fadeOut: .3, originalVolumeDb: -12 };
  const clips = [{ promptId: 'original', fileIndex: 0 }, { promptId: 'silent', fileIndex: 0 }];
  const records = [];
  for (const [format, codec] of [['mp4', 'aac'], ['webm', 'opus'], ['avi', 'pcm_s16le']]) {
    const record = await service.export('env', { projectId: 'soundtrack', clips, format, audioTrack }); records.push(record);
    assert.equal(record.hasAudio, true); assert.equal(record.audioTrack.sourceInfo.duration, 2.5); assert.equal(record.audioTrack.sourceInfo.filename, 'music.wav');
    assert.deepEqual(record.audioTrack.source, source); assert.equal(record.audioTrack.originalVolumeDb, -12);
    const output = await service.open('env', record.id); await output.handle.close();
    assert.ok(Math.abs(Number((await metadata(output.path)).streams.find(stream => stream.codec_type === 'video').duration ?? record.duration) - 2) < .04);
    const stream = (await metadata(output.path)).streams.find(stream => stream.codec_type === 'audio'); assert.equal(stream.codec_name, codec);
    const data = await samples(output.path);
    assert.ok(Math.abs(data.length / 4 / 48000 - 2) < .05, `${format} audio follows the complete video duration.`);
    assert.ok(Math.abs(amplitude(data, .15, 220) - .2 * 10 ** (-12 / 20)) < .007, `${format} preserves the chosen original-audio gain.`);
    assert.ok(amplitude(data, .15, 880) < .002, `${format} keeps soundtrack silent before its offset.`);
    const peak = amplitude(data, 1.1, 880);
    assert.ok(Math.abs(peak - .2 * 10 ** (-6 / 20)) < .008, `${format} soundtrack level must not be divided by amix's input count: ${peak}`);
    assert.ok(amplitude(data, .5, 880) < peak * .3, `${format} fade-in starts after delay, not before it.`);
    assert.ok(amplitude(data, 1.88, 880) < peak * .3, `${format} fade-out reaches the final timeline edge.`);
    assert.ok(amplitude(data, 1.1, 220) < .003, `${format} the silent second clip cannot inherit original audio.`);
    assert.ok(amplitude(data, 1.1, 440) < .002, `${format} soundtrack must use the selected source trim.`);
    if (record.previewUrl) {
      assert.equal(record.previewHasAudio, true); const preview = await service.open('env', record.id, 'preview'); await preview.handle.close();
      assert.ok(amplitude(await samples(preview.path), 1.1, 880) > .09, 'AVI companion preview includes the same soundtrack.');
    }
  }
  assert.deepEqual(await Promise.all([original, silent, music].map(file => fs.readFile(file))), before);
  await service.close();
  const restored = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: original }) }); t.after(() => restored.close());
  for (const record of records) {
    const copy = await restored.get('env', record.id); assert.deepEqual(copy.audioTrack, record.audioTrack);
    copy.audioTrack.source.uploadId = 'caller-change'; copy.audioTrack.sourceInfo.filename = 'caller-change';
    assert.equal((await restored.get('env', record.id)).audioTrack.source.uploadId, 'upload_music'); assert.equal((await restored.get('env', record.id)).audioTrack.sourceInfo.filename, 'music.wav');
  }
  assert.ok((await fs.readdir(directory)).every(name => !name.startsWith('work-')));
});

test('audio alone fills a silent video and short timeline overlap scales fades to finish smoothly', async t => {
  const folder = await temporary(t), input = path.join(folder, 'silent.mp4'), music = path.join(folder, 'music.wav');
  await video(input, { duration: 1.5 }); await soundtrack(music);
  const source = { kind: 'asset', assetId: 'music_one' }, commands = [];
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }),
    resolveAudioFile: async () => ({ path: music, filename: 'music.wav', mimeType: 'audio/wav' }),
    spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); } }); t.after(() => service.close());
  const result = await service.export('env', { projectId: 'fades', format: 'webm', clips: [{ promptId: 'silent', fileIndex: 0 }],
    audioTrack: { source, trimStart: .5, trimEnd: 2.5, offset: .5, volumeDb: 0, fadeIn: 1, fadeOut: 1 } });
  const output = await service.open('env', result.id); await output.handle.close(); const data = await samples(output.path);
  assert.equal(result.hasAudio, true); assert.ok(amplitude(data, .1, 880) < .002);
  assert.ok(amplitude(data, .95, 880) > .17, 'Both fades shrink to half a second, reaching their full level at the audible midpoint.');
  assert.ok(amplitude(data, 1.38, 880) < .05, 'The shortened source tail still fades before the video ends.');
  const mix = commands.find(args => args.includes('-filter_complex')); assert.ok(mix);
  assert.equal(mix[mix.indexOf('-c:v') + 1], 'copy', 'Attaching audio preserves the assembled video packets.');
  assert.equal(mix[mix.indexOf('-filter_complex_threads') + 1], '2');
  assert.ok(!mix[mix.indexOf('-filter_complex') + 1].includes('amix'), 'A silent video uses only its soundtrack, without an unnecessary silent input.');
});

test('invalid track formats, stale revisions and nonoverlapping audio fail before video encoding or upscaling', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'), music = path.join(folder, 'music.wav'), directory = path.join(folder, 'media');
  await video(input); await soundtrack(music); const commands = []; let revision = 'a'.repeat(64), processed = 0;
  const source = { kind: 'asset', assetId: 'music_one' };
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: input }),
    resolveAudioFile: async () => ({ path: music, filename: 'music.wav', mimeType: 'audio/wav', revision }),
    spawnProcess(binary, args, options) { commands.push(args); return spawn(binary, args, options); },
    upscale: { validate: async () => ({}), run: async (_, operation) => operation(), processClip: async () => { processed++; throw Error('Invalid track should not reach upscaling.'); } } }); t.after(() => service.close());
  const clips = [{ promptId: 'source', fileIndex: 0 }], info = await service.probeAudio('env', { source }); commands.length = 0;
  await assert.rejects(service.export('env', { projectId: 'bad-format', clips, format: 'webp', audioTrack: { source } }), error => error.statusCode === 400 && /cannot contain audio/.test(error.message));
  assert.equal(commands.length, 0, 'WebP audio refusal happens before probing or decoding.');
  await assert.rejects(service.export('env', { projectId: 'bad-overlap', clips, upscale: {}, audioTrack: { source, offset: 1 } }), error => error.statusCode === 400 && /no audible overlap/.test(error.message));
  await assert.rejects(service.export('env', { projectId: 'bad-trim', clips, audioTrack: { source, trimEnd: 9 } }), status(400));
  revision = 'b'.repeat(64);
  await assert.rejects(service.export('env', { projectId: 'stale', clips, audioTrack: { source, sourceInfo: info } }), status(409));
  const url = new URL(info.url, 'http://localhost'); await assert.rejects(service.handle({ method: 'HEAD', path: url.pathname, query: url.searchParams }), status(409));
  assert.equal(processed, 0); assert.ok(commands.every(args => !args.includes('-c:v'))); assert.deepEqual(await fs.readdir(directory), []);
  for (const value of [{ source: { kind: 'asset', assetId: '../private' } }, { source: { kind: 'upload', uploadId: 'audio', path: music } }, { source: { kind: 'url', url: 'https://example.com/audio.wav' } }]) {
    await assert.rejects(service.probeAudio('env', value), status(400));
  }
});

test('audio changed during final mixing never publishes an output or leftover scratch files', async t => {
  const folder = await temporary(t), input = path.join(folder, 'input.mp4'), music = path.join(folder, 'music.wav'), directory = path.join(folder, 'media');
  await video(input); await soundtrack(music); let current = true;
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: input }),
    resolveAudioFile: async () => ({ path: music, mimeType: 'audio/wav', assertCurrent: async () => { if (!current) throw Object.assign(Error('Audio changed'), { statusCode: 409 }); } }),
    spawnProcess(binary, args, options) { const child = spawn(binary, args, options); if (args.includes('-filter_complex')) child.on('close', () => { current = false; }); return child; } });
  t.after(() => service.close());
  await assert.rejects(service.export('env', { projectId: 'changed', clips: [{ promptId: 'source', fileIndex: 0 }], audioTrack: { source: { kind: 'upload', uploadId: 'music' } } }), status(409));
  assert.deepEqual(await fs.readdir(directory), []);
});

test('final soundtrack mixing also follows an upscaled timeline and keeps its original clip audio', async t => {
  const folder = await temporary(t), input = path.join(folder, 'original.mp4'), music = path.join(folder, 'music.wav');
  await video(input, { audio: true }); await soundtrack(music); const calls = [];
  const settings = { engine: 'seedvr2', model: 'seedvr2.safetensors', vae: 'seedvr2_vae.safetensors', scale: 2 };
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => ({ path: input }),
    resolveAudioFile: async () => ({ path: music, filename: 'music.wav', mimeType: 'audio/wav' }),
    upscale: {
      validate: async () => settings, run: async (_, operation) => operation(),
      async processClip(value) { calls.push(value.index); const file = path.join(value.scratch, 'restored.mp4');
        await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'lavfi', '-i', 'color=c=red:s=192x128:r=10:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', file]);
        return { path: file };
      },
    } }); t.after(() => service.close());
  const result = await service.export('env', { projectId: 'upscaled-audio', upscale: settings, clips: [{ promptId: 'original', fileIndex: 0 }],
    audioTrack: { source: { kind: 'asset', assetId: 'music' }, trimStart: .5, trimEnd: 1.5, volumeDb: -6, originalVolumeDb: -12 } });
  assert.deepEqual(calls, [0]); assert.equal(result.width, 192); assert.equal(result.height, 128); assert.equal(result.hasAudio, true);
  assert.equal(result.audioTrack.source.assetId, 'music'); assert.equal(result.upscale.scale, 2);
  const output = await service.open('env', result.id); await output.handle.close(); const data = await samples(output.path);
  assert.ok(Math.abs(amplitude(data, .2, 880) - .2 * 10 ** (-6 / 20)) < .008);
  assert.ok(Math.abs(amplitude(data, .2, 220) - .2 * 10 ** (-12 / 20)) < .008);
});

test('audio filter rejects empty overlap and proportionally clamps both fades without changing user settings', () => {
  const track = { source: { kind: 'asset', assetId: 'music' }, trimStart: 0, trimEnd: 4, offset: 1, fadeIn: 2, fadeOut: 2, volumeDb: -12, originalVolumeDb: -6 };
  const before = structuredClone(track), plan = audioMixPlan(track, { audioDuration: 5, videoDuration: 2 });
  assert.equal(plan.audibleDuration, 1); assert.equal(plan.fadeIn, .5); assert.equal(plan.fadeOut, .5); assert.equal(plan.trimEnd, 1);
  assert.deepEqual(track, before); assert.throws(() => audioMixPlan(track, { audioDuration: 5, videoDuration: 1 }), status(400));
});

test('muted originals are absent from the existing soundtrack audio graph',()=>{
  const track={source:{kind:'asset',assetId:'voice'},volumeDb:0,originalVolumeDb:0,originalMuted:true};
  const muted=audioMixPlan(track,{audioDuration:2,videoDuration:3,originalHasAudio:true});
  assert.ok(!muted.filter.includes('[0:a:0]'));assert.ok(!muted.filter.includes('amix'));assert.ok(!muted.filter.includes('alimiter'));
  const audible=audioMixPlan({...track,originalMuted:false},{audioDuration:2,videoDuration:3,originalHasAudio:true});
  assert.ok(audible.filter.includes('[0:a:0]'));assert.ok(audible.filter.includes('amix'));
});

test('removed voice-over export settings are rejected before source resolution or processing', async t => {
  const folder=await temporary(t);let resolutions=0,processes=0;
  const service=await createComfyVideoProjectMedia({directory:path.join(folder,'media'),resolveJobFile:async()=>{resolutions++;throw Error('Not called');},spawnProcess(){processes++;throw Error('Not called');}});t.after(()=>service.close());
  await assert.rejects(service.export('env',{projectId:'old-voice-over',clips:[],voiceVideo:{version:1}}),status(400));
  assert.equal(resolutions,0);assert.equal(processes,0);
});

test('old voice-over export receipts stay readable and cannot be saved as Director films', async t => {
  const folder=await temporary(t),directory=path.join(folder,'media'),id=randomUUID();await fs.mkdir(directory);
  const record={version:1,id,projectId:'historical-voice-over',environmentId:'env',format:'mp4',status:'complete',clips:[],
    voiceVideo:{version:1,videoAssetId:'image_video',audioAssetId:'image_voice',videoRevision:'a'.repeat(64),audioRevision:'b'.repeat(64),settings:{offset:0,volumeDb:0,originalVolumeDb:-12,originalMuted:false}}};
  await fs.writeFile(path.join(directory,id+'.json'),JSON.stringify(record));await fs.writeFile(path.join(directory,id+'.mp4'),'previously rendered video');
  const service=await createComfyVideoProjectMedia({directory,resolveJobFile:async()=>{throw Error('Not called');},filmSave:{view(){assert.fail('A historical voice video must not become a Director film');}}});t.after(()=>service.close());
  const detail=await service.get('env',id);assert.deepEqual(detail.voiceVideo,record.voiceVideo);assert.equal(detail.fileAvailable,true);
  await assert.rejects(service.saveFilm('env',id),status(503));
});

test('malformed audio revisions fail before source resolution or external processing', async t => {
  const folder = await temporary(t), source = { kind: 'asset', assetId: 'music' };
  let resolutions = 0, processes = 0;
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), resolveJobFile: async () => { throw Error('Video is unused.'); },
    resolveAudioFile: async () => { resolutions++; throw Error('Malformed pins cannot resolve a source.'); },
    spawnProcess() { processes++; throw Error('Malformed pins cannot spawn a process.'); } }); t.after(() => service.close());
  for (const revision of ['v1', 'a'.repeat(63), 'a'.repeat(65), 'g'.repeat(64), 'A'.repeat(64), 'a'.repeat(64) + '\n']) {
    await assert.rejects(service.probeAudio('env', { source, sourceRevision: revision }), status(400));
    await assert.rejects(service.handle({ method: 'GET', path: '/api/comfy/environments/env/video/project-audio-sources/asset/music/file', query: new URLSearchParams({ revision }) }), status(400));
  }
  assert.equal(resolutions, 0); assert.equal(processes, 0);
});
