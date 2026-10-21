import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import sharp from 'sharp';
import { createComfyVideoProjectMedia } from '../backend/comfy-video-project-media.mjs';
import { ensureDevelopmentDirectory } from '../tools/development-paths.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), ffprobe = require('@ffprobe-installer/ffprobe').path;
const status = code => error => error.statusCode === code;
const revision = 'a'.repeat(64), source = { kind: 'job', promptId: 'owned_take', fileIndex: 0 };
const deferred = () => { let resolve; const promise = new Promise(yes => { resolve = yes; }); return { promise, resolve }; };
function run(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let stderr = '', size = 0; const chunks = [];
    child.stdout.on('data', chunk => { size += chunk.length; assert.ok(size <= 20 * 1024 * 1024); chunks.push(chunk); });
    child.stderr.on('data', chunk => { stderr += chunk; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(stderr)) : resolve(Buffer.concat(chunks)));
  });
}
async function temporary(t) {
  const parent = await ensureDevelopmentDirectory(undefined, 'runs', 'director-mcp-stage-b3-2026-10-22', 'media-tests');
  const folder = await fs.mkdtemp(path.join(parent, 'fixture-'));
  t.after(async () => {
    const relative = path.relative(parent, folder);
    assert.ok(relative && !path.isAbsolute(relative) && !relative.startsWith('..'));
    await fs.rm(folder, { recursive: true, force: true });
  });
  return folder;
}
const meta = () => ({ streams: [{ codec_type: 'video', codec_name: 'h264', width: 96, height: 64,
  avg_frame_rate: '24/1', r_frame_rate: '24/1', duration: '2', start_time: '0' }], format: { duration: '2', format_name: 'mov,mp4' } });
const frameData = () => ({ streams: [{ time_base: '1/24000' }], frames: Array.from({ length: 48 }, (_, index) => ({
  best_effort_timestamp: 7000 + index * 1000, best_effort_timestamp_time: String((7000 + index * 1000) / 24000), pkt_duration_time: '0.0416667' })) });
async function fake(t, options = {}) {
  const folder = await temporary(t), file = path.join(folder, 'owned.mp4'); await fs.writeFile(file, 'owned fixture bytes');
  const calls = [], started = deferred(), encodeStarted = deferred(), state = { frames: frameData(), metadata: meta(), output: undefined, hold: false,
    errorOutput: '', changeDuring: false, encodeOutput: undefined, holdEncode: false, changeEncode: false, encodeErrorOutput: '', child: null, ...options };
  const service = await createComfyVideoProjectMedia({ directory: path.join(folder, 'media'), maxPending: options.maxPending ?? 16,
    resolveJobFile: async () => ({ path: file, revision }), ffmpegPath: 'fake-ffmpeg', ffprobePath: 'fake-ffprobe',
    spawnProcess(binary, args, spawnOptions) {
      calls.push({ binary, args, spawnOptions });
      const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); let finished = false;
      child.kill = () => { if (!finished) { finished = true; queueMicrotask(() => child.emit('close', 0)); } };
      state.child = child;
      queueMicrotask(async () => {
        const encode = binary === 'fake-ffmpeg';
        if (args.includes('-show_frames')) started.resolve();
        if (encode) encodeStarted.resolve();
        if (state.hold && args.includes('-show_frames')) return;
        if (state.holdEncode && encode) return;
        if (state.changeDuring && args.includes('-show_frames')) await fs.writeFile(file, 'changed source bytes while decoding');
        if (state.changeEncode && encode) await fs.writeFile(file, 'changed source bytes during evidence encoding');
        const data = encode ? state.encodeOutput ?? Buffer.alloc(0) : args.includes('-show_frames') ? state.output ?? Buffer.from(JSON.stringify(state.frames)) : Buffer.from(JSON.stringify(state.metadata));
        if (state.errorOutput && args.includes('-show_frames')) child.stderr.write(state.errorOutput);
        if (state.encodeErrorOutput && encode) child.stderr.write(state.encodeErrorOutput);
        child.stdout.write(data); if (!finished) { finished = true; child.emit('close', 0); }
      });
      return child;
    } });
  t.after(() => service.close()); return { folder, file, service, calls, state, started, encodeStarted };
}

test('temporal index uses every actual decoder PTS in display order rather than fps times duration', async t => {
  const f = await fake(t); f.state.frames.frames = [{ best_effort_timestamp: 7000 }, { best_effort_timestamp: 8000 },
    { best_effort_timestamp: 12000 }, { best_effort_timestamp: 14000 }];
  const result = await f.service.temporalIndex('env', { source, sourceRevision: revision });
  assert.equal(result.fullFrameCoverage, true); assert.equal(result.frames.length, 4);
  assert.deepEqual(result.frames.map(row => row.index), [0, 1, 2, 3]);
  assert.deepEqual(result.frames.map(row => row.pts), [7000, 8000, 12000, 14000]);
  assert.deepEqual(result.frames.map(row => row.time), [0, 1000 / 24000, 5000 / 24000, 7000 / 24000]);
  assert.equal(result.firstPts, 7000); assert.equal(result.timeBase, '1/24000');
  assert.equal(result.measurement.duration, 2); assert.equal(result.measurement.fps, 24);
  assert.notEqual(result.frames.length, result.measurement.fps * result.measurement.duration);
  const decode = f.calls.find(call => call.args.includes('-show_frames'));
  assert.equal(decode.spawnOptions.shell, false); assert.equal(decode.args.includes('-ss'), false);
  assert.equal(decode.args[decode.args.indexOf('-select_streams') + 1], 'v:0');
});

test('duplicate presentation timestamps keep both decoded indices without deduplication', async t => {
  const f = await fake(t); f.state.frames.frames[1].best_effort_timestamp = 7000;
  const result = await f.service.temporalIndex('env', { source, sourceRevision: revision });
  assert.equal(result.frames.length, 48); assert.equal(result.frames[1].index, 1); assert.equal(result.frames[1].time, 0);
});

test('invalid, incomplete, unordered, oversized or decoder-error indices never claim full coverage', async t => {
  for (const variant of ['missing-pts', 'unordered', 'missing-time-base', 'empty', 'too-many', 'bytes', 'decode-error']) await t.test(variant, async t => {
    const f = await fake(t);
    if (variant === 'missing-pts') delete f.state.frames.frames[3].best_effort_timestamp;
    if (variant === 'unordered') f.state.frames.frames[3].best_effort_timestamp = 0;
    if (variant === 'missing-time-base') f.state.frames.streams = [];
    if (variant === 'empty') f.state.frames.frames = [];
    if (variant === 'too-many') f.state.frames.frames = Array(100001).fill({});
    if (variant === 'bytes') f.state.output = Buffer.alloc(16 * 1024 * 1024 + 1);
    if (variant === 'decode-error') f.state.errorOutput = 'corrupt decoded packet';
    await assert.rejects(f.service.temporalIndex('env', { source, sourceRevision: revision }), status(['too-many', 'bytes'].includes(variant) ? 413 : 422));
  });
});

test('evidence rejects raw paths, extra fields, stale revisions and invalid frame or audio ranges before decode', async t => {
  const f = await fake(t);
  for (const body of [{ source, sourceRevision: revision, path: f.file }, { source: { ...source, path: f.file }, sourceRevision: revision },
    { source }, { source, sourceRevision: 'not-a-revision' }]) await assert.rejects(f.service.temporalIndex('env', body), status(400));
  await assert.rejects(f.service.temporalIndex('env', { source, sourceRevision: 'b'.repeat(64) }), status(409));
  for (const indices of [[], [0, 2], [2, 1], [0, 0], Array.from({ length: 17 }, (_, i) => i), [-1]])
    await assert.rejects(f.service.frameSheet('env', { source, sourceRevision: revision, frameIndices: indices }), status(400));
  for (const [start, end] of [[-1, 1], [2, 1], [0, 31], [0, Infinity]])
    await assert.rejects(f.service.audioSegment('env', { source, sourceRevision: revision, start, end }), status(400));
  assert.equal(f.calls.length, 0);
  assert.equal(await f.service.handle({ method: 'GET', path: '/api/comfy/environments/env/video/temporal-index' }), null);
});

test('evidence obeys the shared serialized queue, cancellation and source-change guards', async t => {
  await t.test('queue busy and cancel', async t => {
    const f = await fake(t, { hold: true, maxPending: 1 }), controller = new AbortController();
    const pending = f.service.temporalIndex('env', { source, sourceRevision: revision, signal: controller.signal });
    const rejection = assert.rejects(pending, status(499)); await f.started.promise;
    await assert.rejects(f.service.temporalIndex('env', { source, sourceRevision: revision }), status(429));
    controller.abort(); await rejection;
  });
  await t.test('source changed during decode', async t => {
    const f = await fake(t, { changeDuring: true });
    await assert.rejects(f.service.temporalIndex('env', { source, sourceRevision: revision }), status(409));
  });
  await t.test('closing cancels the exact queued decoder', async t => {
    const f = await fake(t, { hold: true });
    const pending = f.service.temporalIndex('env', { source, sourceRevision: revision });
    const rejection = assert.rejects(pending, status(503)); await f.started.promise; await f.service.close(); await rejection;
  });
});

function pcmWav(samples = 16000) {
  const bytes = Buffer.alloc(44 + samples * 2);
  bytes.write('RIFF'); bytes.writeUInt32LE(bytes.length - 8, 4); bytes.write('WAVEfmt ', 8); bytes.writeUInt32LE(16, 16);
  bytes.writeUInt16LE(1, 20); bytes.writeUInt16LE(1, 22); bytes.writeUInt32LE(16000, 24); bytes.writeUInt32LE(32000, 28);
  bytes.writeUInt16LE(2, 32); bytes.writeUInt16LE(16, 34); bytes.write('data', 36); bytes.writeUInt32LE(samples * 2, 40);
  return bytes;
}

test('one exact frame may retain a 2048-pixel reference width while multi-cell evidence keeps its smaller cap', async t => {
  const f = await fake(t); f.state.metadata.streams[0].width = 1920; f.state.metadata.streams[0].height = 1080;
  for (const options of [{ frameIndices: [0], columns: 1, cellWidth: 2049 }, { frameIndices: [0], columns: 2, cellWidth: 2048 },
    { frameIndices: [0, 1], columns: 1, cellWidth: 2048 }, { frameIndices: [0, 1], columns: 2, cellWidth: 1025 }])
    await assert.rejects(f.service.frameSheet('env', { source, sourceRevision: revision, ...options }), status(400));
  assert.equal(f.calls.length, 0);
  f.state.encodeOutput = await sharp({ create: { width: 2048, height: 1152, channels: 3, background: 'red' } }).png().toBuffer();
  const result = await f.service.frameSheet('env', { source, sourceRevision: revision, frameIndices: [17], columns: 1, cellWidth: 2048 });
  assert.equal(result.width, 2048); assert.equal(result.height, 1152); assert.deepEqual(result.frameIndices, [17]);
  assert.equal(result.rows, 1); assert.equal(result.columns, 1); assert.deepEqual(result.blankTileIndices, []);
});

test('frame and audio evidence reject malformed, oversized, short or decoding-error payloads', async t => {
  const png = await sharp({ create: { width: 96, height: 64, channels: 3, background: 'red' } }).png().toBuffer();
  for (const kind of ['sheet', 'audio']) for (const variant of ['invalid', 'bytes', 'decode-error', 'wrong-range']) await t.test(`${kind} ${variant}`, async t => {
    const f = await fake(t), output = kind === 'sheet' ? png : pcmWav();
    if (kind === 'audio') f.state.metadata.streams.push({ codec_type: 'audio' });
    f.state.encodeOutput = variant === 'invalid' ? Buffer.from('not media') : variant === 'bytes' ? Buffer.alloc(16 * 1024 * 1024 + 1)
      : variant === 'wrong-range' ? kind === 'sheet' ? await sharp(png).resize(64, 64).png().toBuffer() : pcmWav(4000) : output;
    if (variant === 'decode-error') f.state.encodeErrorOutput = 'bad output decoder frame';
    const promise = kind === 'sheet' ? f.service.frameSheet('env', { source, sourceRevision: revision, frameIndices: [0], cellWidth: 96 })
      : f.service.audioSegment('env', { source, sourceRevision: revision, start: 0, end: 1 });
    await assert.rejects(promise, status(variant === 'bytes' ? 413 : 422));
  });
});

test('both evidence encoders retain cancellation, exact-source mutation and queue protections after indexing', async t => {
  for (const kind of ['sheet', 'audio']) for (const variant of ['cancel', 'source-change']) await t.test(`${kind} ${variant}`, async t => {
    const f = await fake(t, { holdEncode: variant === 'cancel', changeEncode: variant === 'source-change', maxPending: 1 });
    if (kind === 'audio') { f.state.metadata.streams.push({ codec_type: 'audio' }); f.state.encodeOutput = pcmWav(); }
    else f.state.encodeOutput = await sharp({ create: { width: 96, height: 64, channels: 3, background: 'red' } }).png().toBuffer();
    const controller = new AbortController(), request = { source, sourceRevision: revision, signal: controller.signal };
    const promise = kind === 'sheet' ? f.service.frameSheet('env', { ...request, frameIndices: [0], cellWidth: 96 })
      : f.service.audioSegment('env', { ...request, start: 0, end: 1 });
    const rejection = assert.rejects(promise, status(variant === 'cancel' ? 499 : 409));
    await f.encodeStarted.promise;
    if (variant === 'cancel') {
      await assert.rejects(f.service.temporalIndex('env', { source, sourceRevision: revision }), status(429)); controller.abort();
    }
    await rejection;
  });
});

async function realFixture(t, { audio = false } = {}) {
  const folder = await temporary(t), file = path.join(folder, 'ordered.mp4'), frames = path.join(folder, 'frames'); await fs.mkdir(frames);
  for (let index = 0; index < 48; index++) {
    const color = ['#ff0000', '#00ff00', '#0000ff'][index % 3];
    await sharp({ create: { width: 96, height: 64, channels: 3, background: color } }).png().toFile(path.join(frames, `frame-${String(index).padStart(3, '0')}.png`));
  }
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-framerate', '24', '-i', path.join(frames, 'frame-%03d.png'),
    ...(audio ? ['-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=2'] : []),
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-bf', '3', ...(audio ? ['-c:a', 'aac'] : []), '-threads', '1', '-n', file]);
  const calls = [], directory = path.join(folder, 'media');
  const service = await createComfyVideoProjectMedia({ directory, resolveJobFile: async () => ({ path: file }),
    spawnProcess(binary, args, options) { calls.push(args); return spawn(binary, args, options); } });
  t.after(() => service.close()); const info = await service.probe('env', { source }); calls.length = 0;
  return { folder, file, frames, directory, service, calls, info };
}

test('real FFmpeg B-frame decode yields all 48 frames and exact contiguous sheet order with explicit blank tiles', async t => {
  const f = await realFixture(t), before = await fs.readFile(f.file);
  const index = await f.service.temporalIndex('env', { source, sourceRevision: f.info.revision });
  assert.equal(index.frames.length, 48); assert.equal(index.frames[0].time, 0);
  assert.ok(Math.abs(index.frames.at(-1).time - 47 / 24) < 1e-7);
  assert.ok(index.frames.every((row, position) => row.index === position && (!position || row.pts > index.frames[position - 1].pts)));
  const sheet = await f.service.frameSheet('env', { source, sourceRevision: f.info.revision, frameIndices: [12, 13, 14, 15, 16, 17], cellWidth: 96, columns: 4 });
  assert.deepEqual(sheet.frameIndices, [12, 13, 14, 15, 16, 17]); assert.deepEqual(sheet.blankTileIndices, [6, 7]);
  assert.equal(sheet.width, 384); assert.equal(sheet.height, 128); assert.equal(sheet.cellHeight, 64);
  const { data, info } = await sharp(Buffer.from(sheet.data, 'base64')).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const pixel = (column, row) => [...data.subarray(((row * 64 + 32) * info.width + column * 96 + 48) * 3, ((row * 64 + 32) * info.width + column * 96 + 48) * 3 + 3)];
  for (let tile = 0; tile < 6; tile++) {
    const values = pixel(tile % 4, Math.floor(tile / 4));
    assert.ok(values[tile % 3] > 200, 'Each exact decoder frame occupies its requested chronological tile.');
    assert.ok(values.filter((_, channel) => channel !== tile % 3).every(value => value < 30));
  }
  assert.ok(pixel(2, 1).every(value => value < 3)); assert.ok(pixel(3, 1).every(value => value < 3));
  const command = f.calls.find(args => args.includes('-vf'));
  assert.equal(command.includes('-ss'), false); assert.match(command[command.indexOf('-vf') + 1], /select=between\(n/);
  await assert.rejects(f.service.frameSheet('env', { source, sourceRevision: f.info.revision, frameIndices: [48] }), status(400));
  assert.deepEqual(await fs.readFile(f.file), before); assert.deepEqual(await fs.readdir(f.directory), []);
});

test('real variable-frame-rate media retains the actual nonuniform timestamps and every decoded frame', async t => {
  const f = await realFixture(t), target = path.join(f.folder, 'vfr.mp4'), list = path.join(f.frames, 'sequence.txt');
  const durations = [.04, .08, .12, .04, .16, .08];
  await fs.writeFile(list, durations.map((duration, index) => `file 'frame-${String(index).padStart(3, '0')}.png'\nduration ${duration}`).join('\n') + "\nfile 'frame-005.png'\n");
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-f', 'concat', '-safe', '0', '-i', list, '-fps_mode', 'vfr', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', target]);
  const service = await createComfyVideoProjectMedia({ directory: path.join(f.folder, 'vfr-media'), resolveJobFile: async () => ({ path: target }) }); t.after(() => service.close());
  const info = await service.probe('env', { source }), result = await service.temporalIndex('env', { source, sourceRevision: info.revision });
  const truth = JSON.parse((await run(ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-show_frames', '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', target])).toString());
  assert.equal(result.frames.length, truth.frames.length); assert.ok(result.frames.length >= 6);
  result.frames.forEach((frame, index) => assert.ok(Math.abs(frame.time - Number(truth.frames[index].best_effort_timestamp_time)) < 1e-6));
  const gaps = result.frames.slice(1).map((frame, index) => Math.round((frame.time - result.frames[index].time) * 1000));
  assert.ok(new Set(gaps).size > 1, 'A uniform fps estimate must not replace real VFR frame times.');
});

test('real native video audio is decoded into bounded mono 16 kHz WAV without altering the original', async t => {
  const f = await realFixture(t, { audio: true }), before = await fs.readFile(f.file);
  const result = await f.service.audioSegment('env', { source, sourceRevision: f.info.revision, start: .25, end: 1.25 });
  assert.equal(result.sampleRate, 16000); assert.equal(result.channels, 1); assert.equal(result.sampleCount, 16000);
  assert.equal(result.duration, 1); assert.equal(result.sourceRevision, f.info.revision);
  const wav = Buffer.from(result.data, 'base64'); assert.equal(wav.toString('ascii', 8, 12), 'WAVE');
  assert.ok(wav.length < 40000); const command = f.calls.find(args => args.includes('pcm_s16le'));
  assert.equal(command[command.indexOf('-map') + 1], '0:a:0');
  assert.deepEqual(await fs.readFile(f.file), before); assert.deepEqual(await fs.readdir(f.directory), []);
  await assert.rejects(f.service.audioSegment('env', { source, sourceRevision: f.info.revision, start: 1, end: 3 }), status(400));
});

test('a video without actual audio cannot produce purported listening evidence', async t => {
  const f = await realFixture(t);
  await assert.rejects(f.service.audioSegment('env', { source, sourceRevision: f.info.revision, start: 0, end: 1 }), status(422));
  assert.equal(f.calls.some(args => args.includes('pcm_s16le')), false);
});

function pcmSamples(wav) {
  for (let offset = 12; offset + 8 <= wav.length;) {
    const length = wav.readUInt32LE(offset + 4), start = offset + 8;
    if (wav.toString('ascii', offset, offset + 4) === 'data') return Array.from({ length: Math.min(length, wav.length - start) / 2 }, (_, index) => wav.readInt16LE(start + index * 2));
    offset = start + length + length % 2;
  }
  throw Error('No PCM samples.');
}

test('native audio preserves leading track silence relative to a nonzero first video PTS', async t => {
  const f = await realFixture(t), file = path.join(f.folder, 'delayed-audio.mp4');
  await run(ffmpeg, ['-v', 'error', '-nostdin', '-i', f.file, '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000:duration=1.5',
    '-filter_complex', '[0:v:0]setpts=PTS+5/TB[v];[1:a:0]asetpts=PTS+5.5/TB[a]', '-map', '[v]', '-map', '[a]',
    '-fps_mode', 'passthrough', '-c:v', 'libx264', '-c:a', 'aac', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', file]);
  const service = await createComfyVideoProjectMedia({ directory: path.join(f.folder, 'delayed-media'), resolveJobFile: async () => ({ path: file }) });
  t.after(() => service.close()); const info = await service.probe('env', { source });
  const index = await service.temporalIndex('env', { source, sourceRevision: info.revision });
  assert.equal(index.firstPts * Number(index.timeBase.split('/')[0]) / Number(index.timeBase.split('/')[1]), 5);
  const result = await service.audioSegment('env', { source, sourceRevision: info.revision, start: .25, end: 1.25 });
  const samples = pcmSamples(Buffer.from(result.data, 'base64'));
  const rms = values => Math.sqrt(values.reduce((total, sample) => total + sample * sample, 0) / values.length);
  assert.equal(samples.length, 16000);
  assert.ok(rms(samples.slice(0, 2500)) < 5, 'The first part of the selected video range is native silence; do not move the delayed voice to its start.');
  assert.ok(rms(samples.slice(6000, 15000)) > 1000, 'The native track becomes audible at its actual later video time.');
});
