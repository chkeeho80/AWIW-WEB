import { blendRows } from '../shared/model-blend.js';

const object = value => value && typeof value === 'object' && !Array.isArray(value);
const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value) ? value : undefined;
const text = (value, max = 400) => typeof value === 'string' ? value.replaceAll('\0', '').slice(0, max) : undefined;
const number = value => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined;
const filename = value => typeof value === 'string' && !/[\\/\u0000-\u001f\u007f]/.test(value) ? text(value) : undefined;
const fields = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]), ...numbers.map(key => [key, number(value?.[key])]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, item]) => item !== undefined));
const model = value => typeof value === 'string' && value.length <= 1024 && !/^[/\\]|^[A-Za-z]:/.test(value)
  && !/[:\u0000-\u001f\u007f]/.test(value) && !value.split(/[\\/]/).some(part => ['.', '..'].includes(part)) ? value : undefined;
const voicePresets = new Set(['ko-male', 'ko-female', 'en-male', 'en-female']);
const voiceSourceId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value) ? value : undefined;

// Speech that was made after a recording cannot be made again without it.
export const voiceReferenceRequired = settings => settings?.referenceSourceId !== undefined || [settings?.modelId, settings?.model]
  .some(value => ['cosyvoice3-0.5b', 'Fun-CosyVoice3-0.5B-2512'].includes(value));

// Only these opaque inputs may cross the asset boundary. Recorded cache names,
// upload IDs, URLs and the rest of the private source metadata are never sent.
export function voiceReferenceInput(value) {
  if (!object(value)) return undefined;
  if (value.kind === 'preset') return voicePresets.has(value.presetId) ? { kind: 'preset', presetId: value.presetId } : undefined;
  const revision = typeof value.revision === 'string' && /^[a-f0-9]{64}$/.test(value.revision) ? { revision: value.revision } : {};
  if (value.kind === 'asset' && id(value.assetId)) return { kind: 'asset', assetId: value.assetId, ...revision };
  if (value.kind === 'cached-source' && voiceSourceId(value.sourceId)) return { kind: 'cached-source', sourceId: value.sourceId, ...revision };
  return undefined;
}

// Never serialize the Gallery DTO directly: its source paths, raw embedded
// metadata, graphs and provider relations are outside asset reading consent.
export function assetSummary(value) {
  const assetId = id(value?.assetId) || id(value?.id);
  if (!assetId || !['image', 'video', 'audio'].includes(value?.mediaType)) return null;
  const leaf = { image: 'images', video: 'videos', audio: 'music' }[value.mediaType];
  return { assetId, ...(id(value.sourceId) ? { sourceId: value.sourceId } : {}), mediaType: value.mediaType,
    ...(filename(value.title ?? value.name ?? value.file) ? { title: filename(value.title ?? value.name ?? value.file) } : {}),
    ...fields(value, ['format', 'modified'], ['width', 'height', 'duration', 'frameRate', 'size'], ['favorite', 'hasAudio']),
    availability: ['available', 'missing', 'unverified'].includes(value.availability) ? value.availability : 'unverified',
    availabilityEvidence: 'saved-index', url: `#assets/${leaf}?asset=${encodeURIComponent(assetId)}` };
}
export function assetSearch(value) {
  return { items: (Array.isArray(value?.items) ? value.items : []).slice(0, 50).map(assetSummary).filter(Boolean),
    ...fields(value, [], ['total', 'offset', 'limit']),
    ...(['ready', 'pending', 'unavailable', 'not-configured'].includes(value?.productionLinks?.status) ? { productionLinks: {
      status: value.productionLinks.status, ...fields(value.productionLinks, [], ['count']),
      ...(value.productionLinks.reason === 'production-links-provider-unavailable' ? { reason: value.productionLinks.reason } : {}),
    } } : {}),
    searchIndex: fields(value?.searchIndex, [], ['pending', 'failed', 'metadataPending', 'metadataFailed'], ['partial']) };
}
export function assetDetail(value, input = {}) {
  const asset = assetSummary(value);
  if (!asset) return {};
  const result = { ...asset, ...fields(value, ['metadataStatus', 'preparationStatus'], [], ['reusableSettings']) };
  if (input.includeText === true && object(value?.text)) result.text = Object.fromEntries(['prompt', 'negativePrompt', 'lyrics', 'style', 'transcript', 'speech']
    .filter(key => typeof value.text[key] === 'string').map(key => [key, text(value.text[key], key === 'lyrics' ? 50000 : 16000)]));
  return result;
}
export function assetSettings(value, kind) {
  if (!object(value)) return null;
  const dimensions = fields(value, [], ['width', 'height']);
  const strings = names => Object.fromEntries(names.filter(key => typeof value[key] === 'string').map(key => [key, text(value[key], key === 'lyrics' ? 50000 : key === 'referenceText' ? 3000 : ['prompt', 'negativePrompt', 'text', 'style'].includes(key) ? 16000 : 500)]));
  const models = names => Object.fromEntries(names.filter(key => model(value[key]) !== undefined).map(key => [key, value[key]]));
  if (kind === 'image') return { ...strings(['recipeId', 'prompt', 'negativePrompt']), ...dimensions,
    ...models(['modelName', 'clipName1', 'clipName2', 'vaeName']), generation: fields(value.generation, ['sampler', 'scheduler'], ['seed', 'steps', 'cfg']),
    ...(blendRows(value.blend)?.every(row => model(row.name) !== undefined) ? { blend: blendRows(value.blend), ...(value.fromCell === true ? { fromCell: true } : {}) } : {}) };
  if (kind === 'video') return { ...strings(['recipeId', 'prompt', 'negativePrompt', 'samplingProfileId', 'decodingProfileId', 'mode', 'memoryMode']), ...dimensions,
    ...fields(value, [], ['seed', 'steps', 'cfg', 'frames', 'fps'], ['generateAudio']),
    ...(object(value.models) ? { models: Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae', 'videoDecoder']
      .filter(key => model(value.models[key]) !== undefined).map(key => [key, value.models[key]])) } : {}) };
  if (kind === 'music') return { ...strings(['recipeId', 'style', 'lyrics', 'keyscale', 'timesignature', 'language', 'planning', 'format']),
    ...models(['checkpoint']), ...fields(value, [], ['seed', 'steps', 'maxDuration', 'bpm']) };
  // Speech from the models the app had before is given back as what the present one can be asked for: its words and its manner.
  if (kind === 'voice') { const present = /^voxcpm2(:|$)/.test(value.modelId || ''), direction = value.direction || value.instruction || value.instruct;
    return { ...strings(present ? ['modelId', 'lora', 'text', 'directionWords', 'format', 'referenceText'] : ['text', 'referenceText']),
      ...(typeof direction === 'string' && direction ? { direction: text(direction, 1000) } : {}), ...(present ? fields(value, [], ['seed']) : {}) }; }
  if (kind === 'image-edit') return recordedImageEditSettings(value);
  return null;
}
// Explicit typed authoring records and retained save receipts may restore edit
// intent. Node titles, raw graphs and file paths never imply an edit recipe.
export function recordedImageEditSettings(value) {
  if (!object(value) || !['ideogram-reference-edit', 'reference-edit', 'native-inpaint', 'flux3-reference-edit', 'moss-reference-edit'].includes(value.engine)
    || !['modify', 'add', 'remove'].includes(value.operation)) return null;
  if (value.engine === 'moss-reference-edit') {
    const pins = value.mossSettings, names = ['modelName', 'clipName', 'vaeName', 'editLora'];
    if (value.generationMode !== 'whole-image' || typeof value.sourceId !== 'string' || !/^edit_[a-f0-9-]{36}$/.test(value.sourceId)
      || typeof value.sourceDigest !== 'string' || !/^[a-f0-9]{64}$/.test(value.sourceDigest) || !object(pins)
      || Object.keys(pins).some(key => ![...names, 'loraStrength', 'cfg', 'shift'].includes(key))
      || !names.every(key => typeof model(pins[key]) === 'string' && pins[key].length > 0)
      || pins.loraStrength !== 1 || pins.cfg !== 4 || pins.shift !== 5
      || typeof value.replacementPrompt !== 'string' || !value.replacementPrompt.trim()
      || value.replacementPrompt.length > 8000 || value.replacementPrompt.includes('\0')
      || value.scenePrompt !== undefined && value.scenePrompt !== ''
      || !Number.isSafeInteger(value.seed) || value.seed < 0 || !Number.isSafeInteger(value.steps) || value.steps < 1 || value.steps > 100
      || ['maskId', 'maskDataUrl', 'effectiveMaskId', 'maskFile', 'crop', 'cropFile', 'selectionBounds', 'referenceSourceId',
        'referenceFile', 'structureGuide', 'preparedId', 'promptPreparation', 'maskExpansion', 'feather', 'contextPadding', 'controlStrength']
        .some(key => value[key] !== undefined)) return null;
    return { engine: value.engine, generationMode: 'whole-image', operation: value.operation, replacementPrompt: value.replacementPrompt,
      sourceId: value.sourceId, sourceDigest: value.sourceDigest, seed: value.seed, steps: value.steps,
      mossSettings: { ...Object.fromEntries(names.map(key => [key, pins[key]])), loraStrength: 1, cfg: 4, shift: 5 } };
  }
  const result = { engine: value.engine, operation: value.operation };
  for (const [key, max] of [['replacementPrompt', 8000], ['scenePrompt', 4000]]) {
    if (value[key] === undefined) continue;
    if (typeof value[key] !== 'string' || value[key].length > max || value[key].includes('\0')) return null;
    result[key] = value[key];
  }
  if (value.operation !== 'remove' && !result.replacementPrompt?.trim()) return null;
  for (const [key, min, max] of [['seed', 0, Number.MAX_SAFE_INTEGER], ['steps', 1, 100], ['maskExpansion', 0, 32], ['feather', 0, 16], ['contextPadding', 32, 512]]) {
    if (value[key] === undefined || key === 'contextPadding' && value[key] === null) continue;
    if (!Number.isSafeInteger(value[key]) || value[key] < min || value[key] > max) return null;
    result[key] = value[key];
  }
  if (value.controlStrength !== undefined) {
    if (typeof value.controlStrength !== 'number' || !Number.isFinite(value.controlStrength)
      || (value.engine === 'native-inpaint' ? value.controlStrength <= 0 : value.controlStrength !== 1)) return null;
    result.controlStrength = value.controlStrength;
  }
  return result;
}
export function assetReuse(value) {
  const asset = assetSummary(value), kind = ['image', 'video', 'music', 'voice', 'image-edit'].includes(value?.kind) ? value.kind : null;
  if (!asset) return {};
  const settings = kind && value.reusable === true ? assetSettings(value.settings, kind) : null;
  // A second reading finds the settings already without the recording they named: the input beside them still says so.
  const referenced = kind === 'voice' && (value.referenceInput !== undefined || voiceReferenceRequired(value.settings));
  const referenceInput = referenced ? voiceReferenceInput(value.referenceInput) : undefined;
  const missingVoiceReference = referenced && !referenceInput;
  const reusable = value.reusable === true && Boolean(settings) && !missingVoiceReference;
  return { ...asset, fileVerified: value.fileVerified === true, kind, reusable,
    ...(reusable ? { settings, ...(referenceInput ? { referenceInput } : {}) } : {}),
    ...(missingVoiceReference ? { reasonCode: 'voice-reference-unavailable' } : typeof value?.reasonCode === 'string' ? { reasonCode: text(value.reasonCode, 100) } : {}),
    inputReference: { assetId: asset.assetId, mediaType: asset.mediaType },
    settingsEvidence: value.settingsEvidence === 'retained-composer-save-receipt' ? value.settingsEvidence : 'recorded-authoring-settings', settingsScope: 'bounded-authoring-fields',
    ...(kind === 'image-edit' ? { selectionRequired: settings?.engine !== 'moss-reference-edit' } : {}),
    omittedSettings: ['output destinations', 'file-backed source references', 'LoRA/refiner/upscale controls'],
    readiness: 'Check the current composer catalog before generation; a recorded model does not prove it is still installed. These bounded fields are not a complete composer backup.' };
}
export function assetPreview(value) {
  const assetId = id(value?.assetId), preview = value?.preview;
  if (!assetId || !['image/png', 'image/jpeg', 'image/webp'].includes(preview?.mimeType)
    || typeof preview?.data !== 'string' || preview.data.length > 350000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(preview.data)
    || !Number.isSafeInteger(preview.width) || preview.width < 1 || preview.width > 768
    || !Number.isSafeInteger(preview.height) || preview.height < 1 || preview.height > 768) return {};
  return { assetId, mediaType: 'image', fileVerified: value.fileVerified === true,
    preview: { mimeType: preview.mimeType, data: preview.data, width: preview.width, height: preview.height, bytes: number(preview.bytes) },
    description: 'A bounded SDR preview of the selected registered image; embedded metadata and original bytes are omitted.' };
}
