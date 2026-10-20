import assert from 'node:assert/strict';
import test from 'node:test';
import { requestedVideoFrameCount, resolveVideoDuration, snapVideoFrameCount, videoDurationOptions, videoFrameLimits, videoFpsLimits } from '../src/composer-video-duration.js';

const recipe = (frames, fps = { min: 8, max: 60 }, defaults = { frames: 49, fps: 24 }) => ({ limits: { frames, fps }, defaults });
const ltx = recipe({ min: 9, max: 241, step: 8, offset: 1 });
const h3 = recipe({ min: 124, max: 362, step: 17, offset: 5 }, { min: 24, max: 24 }, { frames: 124, fps: 24 });
const nativeLtx = { ...recipe({ min: 1, max: 16377, step: 8, offset: 1 }),
  limits: { frames: { min: 1, max: 16377, step: 8, offset: 1 }, fps: { min: 8, max: 60 },
    framesWithAudio: { min: 1, max: 993, step: 8, offset: 1 }, fpsWithAudio: { min: 8, max: 30 } } };

test('native node bounds allow authored 60 seconds while generated audio applies its narrower frame range without shortening it', () => {
  const before = structuredClone(nativeLtx);
  const silent = videoDurationOptions(nativeLtx, { fps: 24, frames: 1441, requestedSeconds: 60, generateAudio: false });
  assert.equal(silent.maxFrames, 16377);assert.equal(silent.current.valid, true);assert.equal(silent.current.frames, 1441);
  const audible = videoDurationOptions(nativeLtx, { fps: 24, frames: 1441, requestedSeconds: 60, generateAudio: true });
  assert.equal(audible.maxFrames, 993);assert.equal(audible.current.valid, false);assert.equal(audible.current.frames, 1441);
  assert.equal(audible.current.requestedSeconds, 60);assert.equal(audible.current.clamped, false);
  assert.equal(resolveVideoDuration(nativeLtx, 60, 24, { generateAudio: true }).frames, 1441);
  assert.deepEqual(nativeLtx, before);
});

test('selected audio FPS limits and exact native frame grids remain independent from hardware and model guidance', () => {
  assert.deepEqual(videoFpsLimits(nativeLtx, { generateAudio: true }), { min: 8, max: 30 });
  assert.equal(videoDurationOptions(nativeLtx, { fps: 60, frames: 121, generateAudio: false }).valid, true);
  assert.equal(videoDurationOptions(nativeLtx, { fps: 60, frames: 121, generateAudio: true }).valid, false);
  const raw = { limits: { frames: { min: 1, max: 16384, step: 8, offset: 1 } } };
  assert.deepEqual(videoFrameLimits(raw), { min: 1, max: 16377, step: 8, offset: 1 });
  assert.equal(videoDurationOptions(h3, { frames: 379, fps: 24, generateAudio: true }).current.valid, false);
});

test('explicitly unavailable video or audio bounds never fall back to the old 241 frame cap', () => {
  for (const limits of [{ ...nativeLtx.limits, frames: null }, { ...nativeLtx.limits, framesWithAudio: null }, { ...nativeLtx.limits, fpsWithAudio: null }]) {
    const result = videoDurationOptions({ limits }, { fps: 24, frames: 1441, generateAudio: true });
    assert.equal(result.valid, false);assert.equal(result.current.valid, false);assert.notEqual(result.maxFrames, 241);
  }
  assert.equal(videoFrameLimits({ limits: { frames: null } }), null);
  for (const missing of [undefined, {}, { limits: {} }, { limits: { frames: {} } }]) {
    assert.equal(videoFrameLimits(missing), null);assert.equal(videoDurationOptions(missing, { fps: 24, frames: 49 }).valid, false);
  }
  assert.equal(videoDurationOptions({ limits: { ...nativeLtx.limits, framesWithAudio: null } }, { fps: 24, frames: 1441, generateAudio: false }).current.valid, true);
});

test('model context reports its fixed FPS and supported bounds without inventing duration choices', () => {
  const before = structuredClone(h3), result = videoDurationOptions(h3, { frames: 141, fps: 24 });
  assert.equal(result.valid, true); assert.equal(result.fixedFps, true); assert.equal(result.fps, 24);
  assert.equal(result.minSeconds, 124 / 24); assert.equal(result.maxSeconds, 362 / 24);
  assert.equal(Object.hasOwn(result, 'presets'), false);
  assert.equal(result.current.frames, 141); assert.equal(result.current.seconds, 141 / 24); assert.equal(result.current.valid, true);
  assert.deepEqual(h3, before);
});

test('a 60-second request retains 1441 requested frames instead of silently becoming the 241-frame app maximum', () => {
  const frames = requestedVideoFrameCount(60, 24);
  assert.equal(frames, 1441);
  const result = videoDurationOptions(ltx, { fps: 24, frames, requestedSeconds: 60 });
  assert.equal(result.valid, true, 'The app support context remains usable even when this request is unsupported.');
  assert.equal(result.current.valid, false); assert.equal(result.current.requestedSeconds, 60);
  assert.equal(result.current.frames, 1441); assert.equal(result.current.seconds, 1441 / 24); assert.equal(result.current.fps, 24);
  assert.equal(result.current.clamped, false); assert.equal(result.maxFrames, 241);
  assert.deepEqual(resolveVideoDuration(ltx, 60, 24), result.current);
  assert.equal(Object.hasOwn(result, 'presets'), false);
});

test('ordinary custom durations align to the selected model frame grid and retain the selected FPS', () => {
  assert.equal(requestedVideoFrameCount(7, 24), 169);
  const result = resolveVideoDuration(ltx, 7, 24);
  assert.deepEqual(result, { valid: true, requestedSeconds: 7, fps: 24, frames: 169,
    seconds: 169 / 24, adjusted: true, clamped: false });
  const wan = recipe({ min: 9, max: 241, step: 4, offset: 1 }, undefined, { frames: 49, fps: 16 });
  const wanResult = resolveVideoDuration(wan, 7, 16);
  assert.equal(wanResult.frames, 113); assert.equal(wanResult.fps, 16); assert.equal(wanResult.valid, true);
});

test('H3 requests below the trained preset minimum or above its app maximum are preserved and reported unsupported', () => {
  const tooShort = resolveVideoDuration(h3, 1, 24), tooLong = resolveVideoDuration(h3, 60, 24);
  assert.equal(tooShort.frames, 22); assert.equal(tooShort.seconds, 22 / 24); assert.equal(tooShort.requestedSeconds, 1);
  assert.equal(tooLong.frames, 1433); assert.equal(tooLong.seconds, 1433 / 24); assert.equal(tooLong.requestedSeconds, 60);
  for (const result of [tooShort, tooLong]) { assert.equal(result.valid, false); assert.equal(result.clamped, false); }
  const within = resolveVideoDuration(h3, 10, 24);
  assert.deepEqual(within, { valid: true, requestedSeconds: 10, fps: 24, frames: 243, seconds: 10.125, adjusted: true, clamped: false });
  assert.equal(resolveVideoDuration(h3, 243 / 24, 24).adjusted, false);
});

test('unsupported fixed FPS is reported without silently replacing it with the required value', () => {
  const result = videoDurationOptions(h3, { fps: 30, requestedSeconds: 10 });
  assert.equal(result.valid, false); assert.equal(result.fps, 30); assert.equal(result.requiredFps, 24);
  assert.equal(result.current.valid, false); assert.equal(result.current.requestedSeconds, 10); assert.equal(result.current.frames, null);
  assert.equal(Object.hasOwn(result, 'presets'), false);
});

test('new model support bounds align independently from requests on the same custom frame grid', () => {
  const future = recipe({ min: 99, max: 114, step: 5, offset: 3 });
  const result = videoDurationOptions(future, { fps: 25, frames: 105 });
  assert.equal(result.minFrames, 103); assert.equal(result.maxFrames, 113); assert.equal(result.current.frames, 103);
  const longer = resolveVideoDuration(future, 6, 25);
  assert.equal(longer.frames, 148); assert.equal(longer.valid, false); assert.equal(longer.clamped, false);
  assert.equal(longer.requestedSeconds, 6); assert.equal(longer.seconds, 148 / 25);
});

test('only the smallest positive technical grid point is used for tiny requests, without a trained-minimum clamp', () => {
  assert.equal(requestedVideoFrameCount(.001, 24), 1);
  assert.equal(requestedVideoFrameCount(.001, 24, { frameStep: 17, frameOffset: 5 }), 5);
  assert.equal(requestedVideoFrameCount(.001, 24, { frameStep: 8, frameOffset: 0 }), 8);
  assert.equal(resolveVideoDuration(ltx, .001, 24).frames, 1);
  assert.equal(resolveVideoDuration(ltx, .001, 24).valid, false);
});

test('invalid or overflowing authored requests never yield an apparently valid frame count', () => {
  for (const seconds of [0, -1, NaN, Infinity, Number.MAX_SAFE_INTEGER]) {
    assert.equal(requestedVideoFrameCount(seconds, 24), null);
    const result = resolveVideoDuration(ltx, seconds, 24);
    assert.equal(result.valid, false); assert.equal(result.frames, null); assert.equal(result.seconds, null); assert.equal(result.clamped, false);
  }
  for (const fps of [0, -1, NaN, Infinity, 23.5]) assert.equal(requestedVideoFrameCount(7, fps), null);
  for (const grid of [{ frameStep: 0 }, { frameStep: 1.5 }, { frameOffset: -1 }, { frameStep: 8, frameOffset: 8 }]) {
    assert.equal(requestedVideoFrameCount(7, 24, grid), null);
  }
});

test('no support context, including narrow or impossible frame ranges, exposes fabricated duration presets', () => {
  for (const limits of [{ min: 103, max: 104, step: 5, offset: 3 }, { min: 103, max: 110, step: 5, offset: 3 },
    { min: 20, max: 10, step: 4, offset: 1 }, { min: 10, max: 11, step: 8, offset: 1 }]) {
    const result = videoDurationOptions(recipe(limits));
    assert.equal(Object.hasOwn(result, 'presets'), false);
    if (result.minFrames === null) { assert.equal(result.valid, false); assert.equal(result.current.valid, false); }
  }
});

test('bounded snapping remains an explicitly separate compatibility helper rather than the authored duration calculation', () => {
  assert.equal(requestedVideoFrameCount(60, 24), 1441);
  assert.equal(snapVideoFrameCount(60, 24, { maxFrames: 241 }), 241);
  const original = (seconds, fps, { frameStep = 8, frameOffset = 1, minFrames = 9, maxFrames = 257 } = {}) => {
    if (!(Number.isFinite(seconds) && seconds > 0 && Number.isFinite(fps) && fps > 0)) return minFrames;
    const step = Math.max(1, frameStep), offset = frameOffset;
    const minimum = Math.ceil((minFrames - offset) / step) * step + offset;
    const maximum = Math.floor((maxFrames - offset) / step) * step + offset;
    return Math.max(minimum, Math.min(maximum, Math.round((seconds * fps - offset) / step) * step + offset));
  };
  for (const grid of [{}, { frameStep: 4, frameOffset: 1, minFrames: 9, maxFrames: 241 },
    { frameStep: 17, frameOffset: 5, minFrames: 124, maxFrames: 362 }]) {
    for (const fps of [8, 16, 24, 25, 60]) for (const seconds of [-1, 0, .1, 1, 3.42, 5.8, 10, 15, 100]) {
      assert.equal(snapVideoFrameCount(seconds, fps, grid), original(seconds, fps, grid));
    }
  }
});
