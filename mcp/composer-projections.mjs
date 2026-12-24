import { IMAGE_EDIT_REGION_LIMITS } from '../backend/comfy-image-edit-region-options.mjs';
const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : undefined;
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const choice = value => typeof value === 'string' && value.length <= 1024 && !/[:\x00-\x1f\x7f]|^[\\/]/.test(value)
  && !value.split(/[\\/]/).some(part => ['.', '..'].includes(part));
const many = (value, project, max = 100) => (Array.isArray(value) ? value : []).slice(0, max).map(project).filter(value => value !== undefined);
const select = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, Number.isFinite(value?.[key]) ? value[key] : undefined]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const safeChoices = value => many(value, item => choice(item) ? item : undefined);
// A transcription is a Voice authoring work, not a media or Prompt asset (one saved earlier as an asset links to the Voice composer too).
// Keep the owner receipt narrow; callers cannot supply another destination.
export function voiceTranscriptWork(value) {
  if (value?.type !== 'voice-work' || typeof value.workId !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(value.workId)) return undefined;
  return { type: 'voice-work', workId: value.workId, route: '#composer/voice',
    ...(typeof value.text === 'string' ? { text: text(value.text, 64000) } : {}),
    ...(typeof value.savedAt === 'string' && Number.isFinite(Date.parse(value.savedAt)) ? { savedAt: value.savedAt } : {}) };
}
const limits = value => Object.fromEntries(Object.entries(value || {}).slice(0, 40).filter(([key]) => /^[A-Za-z][A-Za-z0-9]*$/.test(key))
  .map(([key, val]) => [key, Number.isFinite(val) ? val : select(val, [], ['min', 'max', 'step', 'offset'])]));
const strings = ['recipeId', 'mode', 'memoryMode', 'samplingProfileId', 'decodingProfileId', 'refImageSize', 'planning', 'format', 'language', 'keyscale', 'timesignature', 'engine', 'operation', 'modelId', 'lora', 'voice', 'taskType', 'sourceAssetId', 'sourceRevision'];
const numbers = ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg', 'maxDuration', 'bpm', 'maskExpansion', 'feather', 'contextPadding', 'controlStrength', 'repaintingStart', 'repaintingEnd'];
const contextFuseMethods = ['pyramid', 'relative', 'flat', 'overlap-linear'];
function contextWindowsSettings(value) {
  if (!value || !Number.isSafeInteger(value.contextLength) || value.contextLength < 22 || value.contextLength > 16384
    || (value.contextLength - 5) % 17 !== 0 || !Number.isSafeInteger(value.overlap) || value.overlap < 5
    || value.overlap >= value.contextLength || (value.overlap - 5) % 17 !== 0 || !contextFuseMethods.includes(value.fuseMethod)
    || typeof value.freeNoise !== 'boolean' || typeof value.splitConditionsToWindows !== 'boolean') return undefined;
  return select(value, ['fuseMethod'], ['contextLength', 'overlap'], ['freeNoise', 'splitConditionsToWindows']);
}
function contextWindowsSupport(value) {
  const result = select(value, [], [], ['available', 'experimental', 'runtimeCompatibilityVerified']);
  if (value?.node === 'MiniMaxH3ContextWindows') result.node = value.node;
  if (value?.scope === 'overlapping-windows-within-one-native-sampling-not-cross-shot-memory') result.scope = value.scope;
  const defaults = contextWindowsSettings(value?.defaults);
  if (defaults) result.defaults = defaults;
  if (Array.isArray(value?.missingNodes)) result.missingNodes = safeChoices(value.missingNodes).slice(0, 16);
  if (value?.limits) result.limits = {
    contextLength: select(value.limits.contextLength, [], ['min', 'max', 'step', 'offset']),
    overlap: select(value.limits.overlap, [], ['min', 'max', 'step', 'offset']),
    fuseMethods: many(value.limits.fuseMethods, method => contextFuseMethods.includes(method) ? method : undefined, 4),
  };
  if (value?.documentation === 'https://github.com/Comfy-Org/ComfyUI/blob/master/comfy_extras/nodes_context_windows.py') result.documentation = value.documentation;
  return result;
}
export function composerSettings(value) {
  const result = { ...select(value, strings, numbers, ['generateAudio']) };
  for (const key of ['prompt', 'negativePrompt', 'style', 'lyrics', 'text', 'instruction', 'direction', 'directionWords', 'replacementPrompt', 'scenePrompt', 'referenceText']) if (typeof value?.[key] === 'string') result[key] = text(value[key], key === 'lyrics' ? 50000 : 16000);
  for (const field of ['referenceSourceIds', 'referenceVideoSourceIds', 'referenceAudioSourceIds']) if (Array.isArray(value?.[field])) result[field] = value[field].filter(id).slice(0, field === 'referenceSourceIds' ? 9 : 3);
  if (choice(value?.checkpoint)) result.checkpoint = value.checkpoint;
  if (value?.models) result.models = Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae', 'videoDecoder'].filter(key => choice(value.models[key])).map(key => [key, value.models[key]]));
  if (Array.isArray(value?.loras)) result.loras = many(value.loras, row => choice(row?.name) ? { name: row.name, ...select(row, ['phase'], ['strengthModel', 'strengthClip']) } : undefined, 16);
  const contextWindows = contextWindowsSettings(value?.contextWindows);
  if (contextWindows) result.contextWindows = contextWindows;
  return result;
}
const recipe = value => ({ ...select(value, ['id', 'name', 'family', 'preferredEngine'], ['maxReferenceImages'],
  ['available', 'ready', 'setupRequired', 'supportsInstrumental', 'supportsLastFrame', 'supportsReferenceImages', 'supportsReferenceVideos', 'supportsReferenceAudio', 'supportsGuideImage', 'supportsCfg', 'supportsNegativePrompt', 'supportsContextWindows']),
  ...(value?.referenceLimits ? { referenceLimits: limits(value.referenceLimits), referenceNote: text(value.referenceNote, 1400) } : {}),
  ...(value?.durationNote ? { durationNote: text(value.durationNote, 1400) } : {}),
  defaults: composerSettings(value?.defaults), limits: limits(value?.limits), modes: safeChoices(value?.modes),
  models: Array.isArray(value?.models) ? safeChoices(value.models) : Object.fromEntries(Object.entries(value?.models || {}).slice(0, 16).map(([key, list]) => [key, safeChoices(list)])),
  ...(Array.isArray(value?.formats) ? { formats: safeChoices(value.formats) } : {}),
  ...(value?.repaint ? { repaint: { ...select(value.repaint, ['reason', 'runtimeProfile'], [], ['supported', 'ready', 'extend']),
    ...(Array.isArray(value.repaint.missingNodes) ? { missingNodes: safeChoices(value.repaint.missingNodes) } : {}) } } : {}),
  samplingProfiles: many(value?.samplingProfiles, row => ({ ...select(row, ['id', 'name', 'sampler', 'scheduler'], ['steps'], ['available', 'fixedSteps']), matchingLoras: safeChoices(row?.matchingLoras) }), 16),
  decodingProfiles: many(value?.decodingProfiles, row => select(row, ['id', 'name'], [], ['available']), 16),
  audioSupport: select(value?.audioSupport, [], [], ['available']),
  ...(value?.guideImageSupport ? { guideImageSupport: select(value.guideImageSupport, [], [], ['available']) } : {}),
  ...(value?.contextWindowsSupport ? { contextWindowsSupport: contextWindowsSupport(value.contextWindowsSupport) } : {}),
  ...(value?.loraSupport ? { loraSupport: { ...select(value.loraSupport, [], [], ['available', 'clip']), phases: safeChoices(value.loraSupport.phases) } } : {}),
});

export function composerCatalog(value, input) {
  const result = { composer: input.composer, ...(input.environmentId ? { environmentId: input.environmentId } : {}),
    environment: select(value?.environment, ['id', 'name', 'connection']), recipes: many(value?.recipes, recipe, 32) };
  if (input.composer === 'voice') {
    const profile = row => ({ ...select(row, ['id', 'modelId', 'name'], [], ['ready', 'available']), languages: safeChoices(row?.languages),
      voices: many(row?.voices, item => typeof item === 'string' ? item : select(item, ['id', 'name', 'gender', 'language']), 40) });
    result.ttsModels = many(value?.ttsModels, profile, 16);
    for (const key of ['tts', 'stt', 'asr', 'whisper']) if (value?.[key]) result[key] = profile(value[key]);
    result.voicePresets = many(value?.voicePresets?.items || value?.voicePresets, row => select(row, ['id', 'name', 'language', 'gender'], ['duration']), 40);
    Object.assign(result, select(value, [], ['maxTranscriptionSeconds', 'maxSpeechCharacters', 'referenceMinSeconds', 'referenceMaxSeconds', 'activeRunCount']));
  }
  if (input.composer === 'image-edit') {
    result.editing = Object.fromEntries(['referenceEdit', 'nativeInpaint', 'flux3ReferenceEdit'].filter(key => value?.editing?.[key]).map(key => [key, select(value.editing[key], [], [], ['available'])]));
    result.selection = select(value?.selection, [], [], ['available']);
    result.regionControls = structuredClone(IMAGE_EDIT_REGION_LIMITS);
    result.controlStrength = { default: 1, customEngine: 'native-inpaint', customMinimumExclusive: 0, referenceEdit: 'omit-or-1', flux3ReferenceEdit: 'omit-or-1' };
  }
  return result;
}

export function composerJob(value, input) {
  const result = { composer: input.composer, requestId: input.requestId,
    ...(input.environmentId ? { environmentId: input.environmentId } : {}),
    ...select(value, ['status', 'phase', 'recipeId'], ['progress'], ['reused']),
    ...(input.composer === 'voice' && ['tts', 'stt'].includes(value?.kindOfVoice || value?.kind) ? { kind: value.kindOfVoice || value.kind } : {}),
    nativeId: id(value?.nativeId) ? value.nativeId : null, deduplication: 'retained-admission-history',
    settings: composerSettings(value?.settings),
    outputs: many(value?.outputs, row => {
      if (!Number.isSafeInteger(row?.index) || row.index < 0 || !['image', 'video', 'audio', 'text'].includes(row.kind)) return undefined;
      return { index: row.index, kind: row.kind,
        ...(id(row.assetId) ? { assetId: row.assetId } : {}),
        ...(typeof row.text === 'string' ? { text: text(row.text, 64000) } : {}) };
    }),
  };
  if (id(value?.asset?.assetId)) result.asset = { assetId: value.asset.assetId, ...(id(value.asset.sourceId) ? { sourceId: value.asset.sourceId } : {}),
    ...(Number.isSafeInteger(value.asset.fileIndex) ? { fileIndex: value.asset.fileIndex } : {}),
    url: `#${input.composer === 'video' ? 'assets/videos' : input.composer === 'image-edit' ? 'assets/images' : (value.kindOfVoice || value.kind) === 'stt' ? 'composer/voice' : 'assets/music'}?asset=${encodeURIComponent(value.asset.assetId)}` };
  const work = input.composer === 'voice' && result.kind === 'stt' ? voiceTranscriptWork(value?.work) : undefined;
  if (work) result.work = { ...work, url: work.route };
  if (value?.recoveryRequired === true) result.recoveryRequired = true;
  return result;
}
