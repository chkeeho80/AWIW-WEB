const DEFAULT_FRAME_GRID = Object.freeze({ step: 8, offset: 1 });
const positive = value => Number.isFinite(value) && value > 0;
const same = (left, right) => Math.abs(left - right) < 1e-9;

function frameRange({ minFrames, maxFrames, frameStep, frameOffset }) {
  const step = Math.max(1, frameStep);
  if (![minFrames, maxFrames, step, frameOffset].every(Number.isSafeInteger)
    || minFrames <= 0 || maxFrames < minFrames) return null;
  const minimum = Math.ceil((minFrames - frameOffset) / step) * step + frameOffset;
  const maximum = Math.floor((maxFrames - frameOffset) / step) * step + frameOffset;
  return minimum <= maximum ? { minFrames: minimum, maxFrames: maximum, frameStep: step, frameOffset } : null;
}

/** The selected nodes' effective frame input bounds, not a model or memory recommendation. */
export function videoFrameLimits(recipe, { generateAudio = false } = {}) {
  const limits = recipe?.limits || {};
  if (!limits.frames || typeof limits.frames !== 'object') return null;
  let frames = { ...DEFAULT_FRAME_GRID, ...limits.frames };
  if (generateAudio && Object.hasOwn(limits, 'framesWithAudio')) {
    if (!limits.framesWithAudio) return null;
    frames = { ...frames, ...limits.framesWithAudio,
      min: Math.max(frames.min, limits.framesWithAudio.min ?? frames.min),
      max: Math.min(frames.max, limits.framesWithAudio.max ?? frames.max) };
  }
  const range = frameRange({ minFrames: frames.min, maxFrames: frames.max, frameStep: frames.step, frameOffset: frames.offset });
  return range ? { min: range.minFrames, max: range.maxFrames, step: range.frameStep, offset: range.frameOffset } : null;
}

export function videoFpsLimits(recipe, { generateAudio = false } = {}) {
  const limits = recipe?.limits || {};
  if (Object.hasOwn(limits, 'fps') && !limits.fps) return null;
  let fps = { ...limits.fps };
  if (generateAudio && Object.hasOwn(limits, 'fpsWithAudio')) {
    if (!limits.fpsWithAudio) return null;
    fps = { min: Math.max(fps.min ?? 1, limits.fpsWithAudio.min), max: Math.min(fps.max ?? Number.MAX_SAFE_INTEGER, limits.fpsWithAudio.max) };
  }
  return [fps.min, fps.max].every(value => value === undefined || Number.isSafeInteger(value) && value > 0)
    && !(fps.min !== undefined && fps.max !== undefined && fps.min > fps.max) ? fps : null;
}

function snappedFrames(seconds, fps, range) {
  return Math.max(range.minFrames, Math.min(range.maxFrames,
    Math.round((seconds * fps - range.frameOffset) / range.frameStep) * range.frameStep + range.frameOffset));
}

/** Align authored duration to the model grid without replacing it with a supported limit. */
export function requestedVideoFrameCount(seconds, fps, { frameStep = 8, frameOffset = 1 } = {}) {
  if (!positive(seconds) || !positive(fps) || !Number.isSafeInteger(fps)
    || !Number.isSafeInteger(frameStep) || frameStep < 1 || !Number.isSafeInteger(frameOffset) || frameOffset < 0 || frameOffset >= frameStep) return null;
  const target = seconds * fps;
  if (!Number.isFinite(target) || target > Number.MAX_SAFE_INTEGER) return null;
  const minimum = frameOffset || frameStep;
  const frames = Math.max(minimum, Math.round((target - frameOffset) / frameStep) * frameStep + frameOffset);
  return Number.isSafeInteger(frames) && frames > 0 ? frames : null;
}

// Bounded compatibility helper. Authored duration uses requestedVideoFrameCount.
export function snapVideoFrameCount(seconds, fps, { frameStep = 8, frameOffset = 1, minFrames = 9, maxFrames = 257 } = {}) {
  if (!(positive(seconds) && positive(fps))) return minFrames;
  const range = frameRange({ frameStep, frameOffset, minFrames, maxFrames });
  return range ? snappedFrames(seconds, fps, range) : minFrames;
}

function durationContext(recipe, requestedFps, generateAudio) {
  const frames = videoFrameLimits(recipe, { generateAudio }), fpsRange = videoFpsLimits(recipe, { generateAudio });
  const range = frames && frameRange({ minFrames: frames.min, maxFrames: frames.max, frameStep: frames.step, frameOffset: frames.offset });
  const fixedFps = positive(fpsRange?.min) && fpsRange.min === fpsRange.max;
  const fps = requestedFps ?? recipe?.defaults?.fps ?? (fixedFps ? fpsRange.min : 24);
  const fpsValid = fpsRange !== null && positive(fps) && Number.isInteger(fps)
    && (!positive(fpsRange.min) || fps >= fpsRange.min)
    && (!positive(fpsRange.max) || fps <= fpsRange.max);
  return { valid: Boolean(range && fpsValid), fps, fixedFps, fpsRange,
    ...(fixedFps ? { requiredFps: fpsRange.min } : {}),
    ...(range || { minFrames: null, maxFrames: null, frameStep: null, frameOffset: null }),
    minSeconds: range && fpsValid ? range.minFrames / fps : null,
    maxSeconds: range && fpsValid ? range.maxFrames / fps : null,
    inputMaxSeconds: range && fpsValid ? recipe?.id === 'fasth3-omni' ? Math.ceil(range.maxFrames / fps) : range.maxFrames / fps : null };
}

function resolveDuration(seconds, context) {
  if (!context.valid || !positive(seconds)) return { valid: false, requestedSeconds: seconds,
    fps: context.fps, frames: null, seconds: null, adjusted: false, clamped: false };
  const frames = requestedVideoFrameCount(seconds, context.fps, context);
  if (frames === null) return { valid: false, requestedSeconds: seconds, fps: context.fps, frames: null, seconds: null, adjusted: false, clamped: false };
  const actualSeconds = frames / context.fps;
  const valid = frames >= context.minFrames && frames <= context.maxFrames
    && seconds >= context.minSeconds - .0051 && seconds <= (context.inputMaxSeconds ?? context.maxSeconds) + .0051;
  return { valid, requestedSeconds: seconds, fps: context.fps, frames, seconds: actualSeconds,
    adjusted: !same(seconds, actualSeconds),
    clamped: false };
}

/** Preserve a custom request and report support separately from grid alignment. */
export function resolveVideoDuration(recipe, seconds, fps, { generateAudio = false } = {}) {
  return resolveDuration(seconds, durationContext(recipe, fps, generateAudio));
}

/** Current app bounds and the authored request; no length presets are inferred. */
export function videoDurationOptions(recipe, { fps, frames, requestedSeconds, generateAudio = false } = {}) {
  const context = durationContext(recipe, fps, generateAudio);
  const sourceFrames = frames ?? recipe?.defaults?.frames ?? context.minFrames;
  const current = resolveDuration(requestedSeconds ?? sourceFrames / context.fps, context);
  return { ...context, current };
}
