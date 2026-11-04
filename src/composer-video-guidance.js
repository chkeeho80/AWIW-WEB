import { videoDurationOptions, requestedVideoFrameCount } from './composer-video-duration.js';

const GiB = 1024 ** 3;
const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0;
const memory = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
const familyOf = recipe => recipe?.family || ({ ltx23: 'ltx23', 'wan22-i2v': 'wan22', 'minimax-h3': 'h3', 'minimax-h3-ref2va': 'h3' })[recipe?.id];

// This compares recorded resource settings, not the artistic quality of a take.
// Prompt, seed, input IDs and length intentionally vary between observations.
function conditions(settings = {}) {
  const audio = settings.generateAudio === true;
  return JSON.stringify({
    recipeId: settings.recipeId, mode: settings.mode, width: settings.width, height: settings.height, fps: settings.fps,
    steps: settings.steps, cfg: settings.cfg, memoryMode: settings.memoryMode || 'balanced', generateAudio: audio,
    samplingProfileId: settings.samplingProfileId || 'base', decodingProfileId: settings.decodingProfileId || 'standard',
    models: Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', ...(audio ? ['audioVae'] : []), ...(settings.decodingProfileId && settings.decodingProfileId !== 'standard' ? ['videoDecoder'] : [])]
      .map(key => [key, settings.models?.[key] || ''])),
    loras: (settings.loras || []).map(row => ({ name: row.name, strengthModel: row.strengthModel,
      strengthClip: row.strengthClip ?? row.strengthModel, phase: row.phase || 'both' })),
  });
}

function modelRange(recipe, custom) {
  const family = familyOf(recipe);
  if (family === 'h3') return { kind: 'h3-trained', minSeconds: 124 / 24, maxSeconds: 362 / 24,
    sourceUrl: 'https://docs.comfy.org/tutorials/video/minimax/minimax-h3-native', appliesToCurrentPath: !custom };
  if (family === 'ltx23') return { kind: 'ltx-fast', minSeconds: null, maxSeconds: 20,
    sourceUrl: 'https://ltx.io/blog/how-to-generate-20-second-ai-videos', appliesToCurrentPath: false };
  if (family === 'wan22') return { kind: 'wan-default', minSeconds: null, maxSeconds: 81 / 16,
    sourceUrl: 'https://github.com/Wan-Video/Wan2.2/blob/main/wan/configs/shared_config.py', appliesToCurrentPath: false };
  return { kind: 'unknown', minSeconds: null, maxSeconds: null, sourceUrl: '', appliesToCurrentPath: false };
}

/** Advice only. Never expands recipe limits or changes generation settings. */
export function videoDurationGuidance({ draft = {}, recipe, catalog, environmentId, environmentName = '', requestedSeconds } = {}) {
  const context = catalog?.durationGuidance?.environmentId === environmentId ? catalog.durationGuidance : null;
  const rawHardware = context?.hardware || {};
  const hardware = { ...rawHardware, gpuName: typeof rawHardware.gpuName === 'string' ? rawHardware.gpuName : '',
    vramBytes: memory(rawHardware.vramBytes), vramFreeBytes: memory(rawHardware.vramFreeBytes),
    ramBytes: memory(rawHardware.ramBytes), ramFreeBytes: memory(rawHardware.ramFreeBytes) };
  const hardwareKnown = positive(hardware.vramBytes) && positive(hardware.ramBytes) && hardware.deviceType !== 'cpu';
  const options = videoDurationOptions(recipe, { fps: draft.fps, frames: draft.frames, requestedSeconds, generateAudio: draft.generateAudio === true });
  const family = familyOf(recipe), nativeRange = recipe?.durationLimits?.scope === 'technical-node-range' || ['ltx23', 'wan22'].includes(family);
  const videoOnly = draft.generateAudio ? videoDurationOptions(recipe, { fps: draft.fps, frames: draft.frames }) : options;
  const appRange = recipe && options.valid ? { minFrames: options.minFrames, maxFrames: options.maxFrames,
    minSeconds: options.minSeconds, maxSeconds: options.maxSeconds, fps: options.fps,
    kind: recipe?.durationLimits?.scope === 'locally-tested-extension' ? 'preset' : nativeRange ? 'node-input' : family === 'h3' ? 'trained-policy' : 'preset',
    audioLimited: draft.generateAudio === true && videoOnly.valid && options.maxFrames < videoOnly.maxFrames } : null;
  const seconds = positive(draft.fps) && positive(draft.frames) ? draft.frames / draft.fps : null;
  const requested = requestedSeconds === undefined ? seconds : requestedSeconds;
  // The UI prints hundredths; permit only its display rounding, not an out-of-range request.
  const outside = !appRange || !positive(requested) || !options.current.valid || options.current.frames !== draft.frames
    || requested < appRange.minSeconds - .0051 || requested > (options.inputMaxSeconds ?? appRange.maxSeconds) + .0051;
  const custom = Boolean(draft.models?.primary && draft.models.primary !== recipe?.defaults?.models?.primary);
  const fields = familyOf(recipe) === 'wan22' ? ['primary', 'secondary', 'textEncoder', 'vae']
    : familyOf(recipe) === 'ltx23' ? ['primary', 'textEncoder', 'projection', 'vae'] : ['primary', 'textEncoder', 'vae'];
  if (draft.generateAudio) fields.push('audioVae');
  if (family === 'h3' && draft.decodingProfileId && draft.decodingProfileId !== 'standard') fields.push('videoDecoder');
  const missing = fields.some(key => !draft.models?.[key]);
  const expected = conditions(draft);
  const observations = (Array.isArray(context?.observations) ? context.observations : []).filter(item =>
    item.recipeId === recipe?.id && item.settings?.recipeId === draft.recipeId && conditions(item.settings) === expected
    && positive(item.seconds) && positive(item.frames) && Math.abs(item.seconds - item.frames / draft.fps) < .01
    && (!item.environmentId || item.environmentId === environmentId));
  const matching = observations.filter(item => hardwareKnown && hardware.fingerprint && item.hardwareMatch === true);
  const historical = observations.filter(item => !matching.includes(item));
  const maxSeconds = matching.length ? Math.max(...matching.map(item => item.seconds)) : null;
  const currentObserved = matching.some(item => item.frames === draft.frames && Math.abs(item.seconds - seconds) < .01);
  let recommendation = null;
  if (appRange && hardwareKnown && !missing && positive(draft.width) && positive(draft.height)) {
    const usable = matching.filter(item => item.frames >= appRange.minFrames && item.frames <= appRange.maxFrames
      && (item.frames - options.frameOffset) % options.frameStep === 0);
    const observedFrames = usable.length ? Math.max(...usable.map(item => item.frames)) : null;
    if (observedFrames) recommendation = { frames: observedFrames, seconds: observedFrames / draft.fps,
      basis: 'matching-run', memoryMode: draft.memoryMode || 'balanced' };
  }
  const notes = [];
  if (!hardwareKnown) notes.push('hardware-unknown');
  if (hardware.vramFreeBytes !== null && hardware.vramFreeBytes < GiB) notes.push('free-memory-low');
  if (hardware.ramBytes !== null && hardware.ramBytes < 32 * GiB || hardware.ramFreeBytes !== null && hardware.ramFreeBytes < 4 * GiB) notes.push('ram-pressure');
  if (positive(draft.width) && positive(draft.height) && draft.width * draft.height > 640 * 384) notes.push('larger-resolution');
  if (draft.generateAudio) notes.push('audio-enabled');
  if (draft.generateAudio && (recipe?.limits?.framesWithAudio === null || recipe?.limits?.fpsWithAudio === null)) notes.push('audio-input-unavailable');
  if (draft.memoryMode === 'conservative') notes.push('offload-slower');
  if (custom) notes.push('custom-model');
  if (missing) notes.push('model-components-missing');
  if (observations.length) notes.push('history-not-maximum');
  const familyFrames = family === 'ltx23' && options.valid ? requestedVideoFrameCount(20, draft.fps, options) : null;
  if (familyFrames !== null && draft.frames > familyFrames) notes.push('beyond-model-guidance');
  notes.push('extension-not-connected');
  if (outside) notes.push('input-outside-preset');
  return {
    environment: { id: environmentId || '', name: environmentName || environmentId || '', checkedAt: context?.checkedAt || null, hardware },
    current: { width: draft.width, height: draft.height, fps: draft.fps, frames: draft.frames, seconds,
      requestedSeconds: requested, generateAudio: draft.generateAudio === true, memoryMode: draft.memoryMode },
    appRange, model: modelRange(recipe, custom), recommendation,
    verified: { matching, historical, maxSeconds },
    status: outside ? 'outside-preset' : !hardwareKnown ? 'unknown-hardware' : currentObserved ? 'observed' : 'unverified',
    notes,
  };
}
