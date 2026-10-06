import test from 'node:test';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { createVideoUpscaleMedia, VIDEO_UPSCALE_MEDIA_LIMITS } from '../backend/comfy-video-upscale-media.mjs';

const require = createRequire(import.meta.url), ffmpeg = require('ffmpeg-static'), ffprobe = require('@ffprobe-installer/ffprobe').path;
const status = code => error => error.statusCode === code;
async function temporary(t) {
  const folder = await fs.mkdtemp(path.join(tmpdir(), 'awiw-upscale-media-'));
  t.after(async () => {
    const resolved = path.resolve(folder);
    assert.ok(resolved.startsWith(path.resolve(tmpdir()) + path.sep) && path.basename(resolved).startsWith('awiw-upscale-media-'));
    await fs.rm(resolved, { recursive: true, force: true });
  });
  return folder;
}
function capture(binary, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] }), chunks = []; let errors = '';
    child.stdout.on('data', data => chunks.push(data)); child.stderr.on('data', data => { errors += data; }); child.on('error', reject);
    child.on('close', code => code ? reject(Error(errors)) : resolve(Buffer.concat(chunks)));
  });
}
const run = args => capture(ffmpeg, ['-v', 'error', '-nostdin', ...args]);
const probe = async filename => JSON.parse((await capture(ffprobe, ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', filename])).toString());
async function fixture(t, { frames = 20, fps = 12, size = '96x64', processWindow, spawnProcess, ...options } = {}) {
  const folder = await temporary(t), input = path.join(folder, 'original.mp4'), scratch = path.join(folder, 'scratch'); await fs.mkdir(scratch);
  await run(['-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=${fps}`, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000', '-frames:v', String(frames), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', '-threads', '1', '-n', input]);
  const original = await fs.readFile(input), [width, height] = size.split('x').map(Number), calls = [], commands = [], decodedWindows = [];
  const native = processWindow || (async (environmentId, value) => {
    calls.push({ environmentId, ...value });
    decodedWindows.push(await run(['-i', value.inputPath, '-map', '0:v:0', '-an', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']));
    const filename = path.join(folder, `native-${calls.length}.mkv`);
    await run(['-i', value.inputPath, '-map', '0:v:0', '-an', '-vf', `scale=${value.width}:${value.height}:flags=neighbor`, '-frames:v', String(value.frameCount), '-c:v', 'ffv1', '-pix_fmt', 'yuv420p', '-threads', '1', '-n', filename]);
    return { path: filename };
  });
  const media = createVideoUpscaleMedia({ processWindow: native, spawnProcess: spawnProcess || ((binary, args, spawnOptions) => { commands.push(args); return spawn(binary, args, spawnOptions); }), ...options });
  t.after(() => media.close());
  const params = { environmentId: 'env', input: { path: input, width, height, fps, duration: frames / fps, trimStart: 0, trimEnd: frames / fps }, width: width * 2, height: height * 2, fps, scratch, index: 0, settings: { engine: 'native-test', model: 'model.safetensors', vae: 'vae.safetensors', scale: 2 } };
  return { folder, input, original, scratch, calls, commands, decodedWindows, media, params };
}

test('real FFmpeg processes contiguous bounded temporal windows, trims exactly and keeps the source audio untouched', async t => {
  const f = await fixture(t, { frames: 24 }), progress = [];
  const result = await f.media.processClip({ ...f.params, input: { ...f.params.input, trimStart: .25, trimEnd: 23 / 12 }, onProgress: value => progress.push(value) });
  assert.deepEqual(f.calls.map(call => call.frameCount), [9, 9, 2]); assert.equal(f.calls.length, 3);
  assert.ok(f.calls.every(call => call.environmentId === 'env' && call.sourceWidth === 96 && call.sourceHeight === 64 && call.width === 192 && call.height === 128 && call.fps === 12 && call.frameCount <= VIDEO_UPSCALE_MEDIA_LIMITS.windowFrames));
  assert.ok(f.calls.every(call => call.signal instanceof AbortSignal && call.settings.scale === 2));
  const info = await probe(result.path), video = info.streams.find(stream => stream.codec_type === 'video');
  assert.equal(Number(video.nb_read_frames), 20); assert.equal(video.width, 192); assert.equal(video.height, 128); assert.equal(video.avg_frame_rate, '12/1');
  assert.equal(info.streams.some(stream => stream.codec_type === 'audio'), false);
  assert.equal(result.frames, 20); assert.equal(result.duration, 20 / 12); assert.equal(result.fps, 12);
  assert.equal(progress.at(-1).completedFrames, 20); assert.ok(progress.some(value => value.stage === 'normalizing')); assert.equal(progress.filter(value => value.stage === 'upscaling' && value.completedFrames === 0).length, 1);
  assert.deepEqual(await fs.readFile(f.input), f.original);
  const expectedFrames = await run(['-i', f.input, '-ss', '0.25', '-t', String(20 / 12), '-map', '0:v:0', '-an', '-vf', 'scale=96:64,setsar=1,fps=12,tpad=stop_mode=clone:stop_duration=0.08333333333333333', '-frames:v', '20', '-pix_fmt', 'rgb24', '-f', 'rawvideo', 'pipe:1']);
  assert.deepEqual(Buffer.concat(f.decodedWindows), expectedFrames, 'Every trimmed source frame enters one contiguous native window without duplicates or dropped seams.');
  assert.deepEqual(await fs.readdir(path.dirname(result.path)), ['processed.mp4']);
  assert.ok(f.commands.every(args => !args.includes('image2') && !args.includes('image2pipe')), 'No full decoded frame batch is stored in process memory.');
});

test('heterogeneous aspect ratios fit the final canvas with a real 2× native input and independent clip windows', async t => {
  const f = await fixture(t, { frames: 10, fps: 10, size: '80x120' });
  const first = await f.media.processClip({ ...f.params, width: 192, height: 128 });
  assert.equal(first.width, 84); assert.equal(first.height, 128);
  assert.ok(f.calls.every(call => call.sourceWidth === 42 && call.sourceHeight === 64 && call.width === call.sourceWidth * 2 && call.height === call.sourceHeight * 2));
  const second = await f.media.processClip({ ...f.params, width: 192, height: 128, index: 1 });
  assert.deepEqual(f.calls.map(call => [call.clipIndex, call.index, call.frameCount]), [[0, 0, 9], [0, 1, 1], [1, 0, 9], [1, 1, 1]]);
  assert.notEqual(path.dirname(first.path), path.dirname(second.path)); assert.equal(second.frames, 10);
});

test('output limits, scratch disk budget and free-space checks fail before native processing', async t => {
  let gpu = 0;
  const f = await fixture(t, { processWindow: async () => { gpu++; throw Error('GPU must not run'); }, maxScratchBytes: 1 });
  await assert.rejects(f.media.processClip({ ...f.params, width: 4096 }), status(400));
  await assert.rejects(f.media.processClip(f.params), status(413));
  assert.equal(gpu, 0); assert.deepEqual(await fs.readdir(f.scratch), []);
  const full = createVideoUpscaleMedia({ processWindow: async () => { gpu++; }, readFreeBytes: async () => 0 }); t.after(() => full.close());
  await assert.rejects(full.processClip(f.params), status(507)); assert.equal(gpu, 0); assert.deepEqual(await fs.readdir(f.scratch), []);
});

test('native outputs must preserve frame count and target dimensions, and failed clips remove only owned scratch', async t => {
  const f = await fixture(t, { processWindow: async (_, value) => {
    const filename = path.join(path.dirname(value.inputPath), '..', 'wrong-native.mkv');
    await run(['-i', value.inputPath, '-map', '0:v:0', '-an', '-frames:v', '1', '-c:v', 'ffv1', '-threads', '1', '-n', filename]);
    return { path: filename };
  } });
  await assert.rejects(f.media.processClip(f.params), status(422));
  assert.deepEqual(await fs.readdir(f.scratch), ['wrong-native.mkv']); assert.deepEqual(await fs.readFile(f.input), f.original);
  assert.ok((await fs.stat(path.join(f.scratch, 'wrong-native.mkv'))).isFile(), 'Processor output outside the owned child is not deleted.');
});

test('an abort reaches the native window processor and prevents later windows while cleaning the owned clip', async t => {
  let entered, aborted = false;
  const ready = new Promise(resolve => entered = resolve);
  const f = await fixture(t, { processWindow: async (_, value) => {
    entered(); await new Promise((resolve, reject) => value.signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(Error('Canceled'), { statusCode: 499 })); }, { once: true }));
  } });
  const controller = new AbortController(), pending = f.media.processClip({ ...f.params, signal: controller.signal });
  await ready; controller.abort(); await assert.rejects(pending, status(499));
  assert.equal(aborted, true); assert.deepEqual(await fs.readdir(f.scratch), []); assert.deepEqual(await fs.readFile(f.input), f.original);
});

test('close aborts and drains native work, and simultaneous preflight cannot launch another clip', async t => {
  let entered, aborted = false;
  const ready = new Promise(resolve => entered = resolve);
  const f = await fixture(t, { processWindow: async (_, value) => {
    entered(); await new Promise((resolve, reject) => value.signal.addEventListener('abort', () => { aborted = true; reject(Object.assign(Error('Stopped'), { statusCode: 503 })); }, { once: true }));
  } });
  const pending = f.media.processClip(f.params), rejection = assert.rejects(pending, status(503));
  await assert.rejects(f.media.processClip({ ...f.params, index: 1 }), status(429));
  await ready; await f.media.close(); await rejection;
  assert.equal(aborted, true); assert.deepEqual(await fs.readdir(f.scratch), []);
  await assert.rejects(f.media.processClip(f.params), status(503));
});

test('cancellation kills active FFmpeg and drains its close event before scratch cleanup', async t => {
  let child, started, killed = false;
  const ready = new Promise(resolve => started = resolve);
  const f = await fixture(t, { processWindow: async () => { throw Error('GPU must not run'); }, spawnProcess() {
    child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => { killed = true; setTimeout(() => child.emit('close', 1), 5); return true; };
    started(); return child;
  } });
  const controller = new AbortController(), pending = f.media.processClip({ ...f.params, signal: controller.signal });
  const rejection = assert.rejects(pending, status(499)); await ready; controller.abort(); await rejection;
  assert.equal(killed, true); assert.deepEqual(await fs.readdir(f.scratch), []);
});

test('source revision changes are rejected before a second native window and leave the original file', async t => {
  let checks = 0;
  const f = await fixture(t);
  await assert.rejects(f.media.processClip({ ...f.params, input: { ...f.params.input, assertCurrent: async () => { if (++checks > 4) throw Object.assign(Error('Source changed'), { statusCode: 409 }); } } }), status(409));
  assert.ok(f.calls.length <= 1); assert.deepEqual(await fs.readdir(f.scratch), []); assert.deepEqual(await fs.readFile(f.input), f.original);
});

test('ephemeral native results are disposed after encoding and awaited progress commits finish before each window', async t => {
  let completed = false, count = 0;
  const disposed = [], snapshots = [];
  const f = await fixture(t, { frames: 10, processWindow: async (_, value) => {
    assert.equal(completed, true, 'The native window starts only after its progress callback finishes.'); completed = false;
    const filename = path.join(path.dirname(value.inputPath), '..', `ephemeral-${++count}.mkv`);
    await run(['-i', value.inputPath, '-map', '0:v:0', '-an', '-vf', `scale=${value.width}:${value.height}`, '-frames:v', String(value.frameCount), '-c:v', 'ffv1', '-threads', '1', '-n', filename]);
    return { path: filename, async dispose() {
      snapshots.push(await fs.readdir(path.dirname(value.inputPath)));
      await fs.unlink(filename); await new Promise(resolve => setTimeout(resolve, 2)); disposed.push(filename);
    } };
  } });
  const result = await f.media.processClip({ ...f.params, async onProgress() { await new Promise(resolve => setTimeout(resolve, 2)); completed = true; } });
  assert.equal(disposed.length, 2); assert.ok(snapshots.every(files => files.some(filename => /^encoded-\d+\.mp4$/.test(filename))));
  assert.deepEqual(await fs.readdir(f.scratch), ['upscale-clip-0000']); assert.deepEqual(await fs.readdir(path.dirname(result.path)), ['processed.mp4']);
  for (const filename of disposed) await assert.rejects(fs.stat(filename), { code: 'ENOENT' });
});

test('ephemeral native result disposal runs on invalid output and cancellation before validation', async t => {
  for (const canceled of [false, true]) {
    const controller = new AbortController(); let disposals = 0;
    const f = await fixture(t, { frames: 1, processWindow: async (_, value) => {
      const filename = path.join(path.dirname(value.inputPath), '..', 'ephemeral-invalid.txt');
      await fs.writeFile(filename, 'not video');
      if (canceled) controller.abort();
      return { path: filename, async dispose() { await fs.unlink(filename); disposals++; } };
    } });
    await assert.rejects(f.media.processClip({ ...f.params, signal: controller.signal }), error => canceled ? error.statusCode === 499 : Boolean(error));
    assert.equal(disposals, 1); assert.deepEqual(await fs.readdir(f.scratch), []); assert.deepEqual(await fs.readFile(f.input), f.original);
  }
});
