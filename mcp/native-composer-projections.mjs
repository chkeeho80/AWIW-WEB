import { imageCatalog, imageJob } from './image-projections.mjs';
import { composerSettings, composerJob, composerCatalog, voiceTranscriptWork } from './composer-projections.mjs';
import { nativeChoice } from '../backend/native-composer-contracts.mjs';
import { voiceTranscriptionTiming } from '../backend/voice-transcription-timing.mjs';

const id = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const text = (value, max = 200) => typeof value === 'string' ? value.slice(0, max) : undefined;
const list = (value, project, max = 100) => (Array.isArray(value) ? value : []).slice(0, max).map(project).filter(item => item !== undefined);
const select = (value, strings = [], numbers = [], booleans = []) => Object.fromEntries([
  ...strings.map(key => [key, text(value?.[key])]),
  ...numbers.map(key => [key, Number.isFinite(value?.[key]) ? value[key] : undefined]),
  ...booleans.map(key => [key, typeof value?.[key] === 'boolean' ? value[key] : undefined]),
].filter(([, value]) => value !== undefined));
const choices = (value, input = {}) => (Array.isArray(value) ? value : []).slice(input.choiceOffset || 0, (input.choiceOffset || 0) + (input.choiceLimit || 100)).filter(item => nativeChoice.safeParse(item).success);
const box = value => select(value, [], ['x', 'y', 'width', 'height']);
const model = value => select(value, ['id', 'modelId', 'name', 'provider', 'compatibility'], [], ['ready', 'available', 'canAnalyze', 'canRemix', 'experimental']);
const controls = value => ({...select(value, [], ['maskExpansion', 'feather', 'contextPadding']),...(value?.contextPadding===null?{contextPadding:null}:{})});
export function nativeImageSettings(value) {
  const result = { ...composerSettings(value), ...select(value, ['recipeId'], [], ['includeRefiner', 'includeUpscale', 'fromCell']), ...(typeof value?.promptSent === 'string' ? { promptSent: text(value.promptSent, 16000) } : {}) };
  for (const key of ['modelName', 'clipName1', 'clipName2', 'vaeName']) if (nativeChoice.safeParse(value?.[key]).success) result[key] = value[key];
  if (value?.generation) result.generation = select(value.generation, ['sampler', 'scheduler'], ['seed', 'steps', 'cfg']);
  if (Array.isArray(value?.loras)) result.loras = list(value.loras, row => nativeChoice.safeParse(row?.name).success ? { name: row.name, ...select(row, [], ['strengthModel', 'strengthClip']) } : undefined, 64);
  if (Array.isArray(value?.blend)) result.blend = list(value.blend, row => nativeChoice.safeParse(row?.name).success ? { name: row.name, ...select(row, [], ['share']) } : undefined, 3);
  if (value?.refiner) result.refiner = select(value.refiner, ['mode'], ['strength']);
  if (value?.upscale) result.upscale = select(value.upscale, ['target'], ['tileSize', 'tileOverlap']);
  if (value?.output) result.output = select(value.output, ['format'], ['quality', 'pngCompression'], ['embedWorkflow']);
  if(value?.remix)result.remix=Object.fromEntries(['runId','candidateId','analysisId'].filter(key=>id(value.remix[key])).map(key=>[key,value.remix[key]]));
  const truncatedFields = ['prompt', 'negativePrompt'].filter(key => typeof value?.[key] === 'string' && value[key].length > 16000 || value?.truncatedFields?.includes(key));
  if (truncatedFields.length) result.truncatedFields = truncatedFields;
  return result;
}
export function nativeImageCatalog(value, input) {
  const paged=value?.projection==='native-image-catalog-v1',pageInput=paged?{...input,choiceOffset:0}:input;
  value={...value,recipes:(Array.isArray(value?.recipes)?value.recipes:[]).filter(row=>!input.recipeId||row.id===input.recipeId)};
  const result = imageCatalog(value, input), selected=input.choiceField || 'modelChoices';
  result.recipes.forEach((row, index) => {
    const original = value.recipes[index];
    Object.assign(row, select(original, [], [], ['optionalRefiner', 'optionalUpscale']));
    for (const key of Object.keys(row.modelFields)) {
      row.modelFields[key].choices = input.recipeId && selected===key ? choices(original.modelFields[key].choices, pageInput) : [];
      row.modelFields[key].choiceCount = paged?original.modelFields[key].choiceCount:original.modelFields[key].choices?.length || 0;
    }
    row.modelChoices = input.recipeId && selected==='modelChoices' ? choices(original.modelChoices, pageInput) : []; row.modelChoiceCount = paged?original.modelChoiceCount:original.modelChoices?.length || 0;
    row.vaeChoices = input.recipeId && selected==='vaeChoices' ? choices(original.vaeChoices, pageInput) : []; row.vaeChoiceCount = paged?original.vaeChoiceCount:original.vaeChoices?.length || 0;
  });
  result.options.loras = selected==='loras' ? choices(value?.options?.loras, pageInput) : [];
  result.options.loraCount = paged?value.options.loraCount:value?.options?.loras?.length || 0;
  result.choiceField=selected;result.choiceOffset = input.choiceOffset || 0; result.choiceLimit = input.choiceLimit || 30;
  return {...result,projection:'native-image-catalog-v1'};
}
export const nativeImageJob = (value, input) => ({ ...imageJob(value, input), ...(value?.settings ? { settings: nativeImageSettings(value.settings) } : {}) });
export const nativeImagePrepared = value => ({ ...select(value, ['recipeId'], [], ['prepared']), settings: nativeImageSettings(value?.settings) });
export const nativeBlendCells = value => ({ ...select(value, ['promptId', 'status', 'error'], ['drawn']), cells: list(value?.cells, cell => typeof cell === 'string' ? cell.slice(0, 8) : undefined, 66), ...(value?.settings ? { settings: nativeImageSettings(value.settings) } : {}) });
export function nativeComposerSettings(value) {
  return { ...composerSettings(value),...controls(value), ...select(value, ['sourceId', 'generationMode', 'referenceSourceId', 'maskId', 'effectiveMaskId', 'preparedId']),
    ...(value?.outputSize ? { outputSize: select(value.outputSize, [], ['width', 'height']) } : {}),
    ...(Array.isArray(value?.loras) ? { loras: list(value.loras, row => nativeChoice.safeParse(row?.name).success ? { name: row.name, ...select(row, [], ['strengthModel', 'strengthClip']) } : undefined, 64) } : {}),
    ...(nativeMossSettings(value?.mossSettings)?{mossSettings:nativeMossSettings(value.mossSettings)}:{}),
    ...(/^[a-f0-9]{64}$/.test(value?.sourceDigest)?{sourceDigest:value.sourceDigest}:{}),
    ...(value?.structureGuide ? { structureGuide: select(value.structureGuide, ['mode', 'guideId'], ['lowThreshold', 'highThreshold']) } : {}) };
}
function nativeMossSettings(value) {
  const names=['modelName','clipName','vaeName','editLora'];
  if(!value||!names.every(key=>nativeChoice.safeParse(value[key]).success)||value.loraStrength!==1||value.cfg!==4||value.shift!==5)return undefined;
  return {...Object.fromEntries(names.map(key=>[key,value[key]])),loraStrength:1,cfg:4,shift:5};
}
export function nativeComposerJob(value, input) {
  const failure = ['failed', 'unknown'].includes(value?.status) ? nativeComposerFailure(value?.failure, input) : undefined;
  return { ...composerJob(value, input), ...select(value, ['purpose', 'sourceId', 'referenceSourceId'],[],['saveConflict']), settings: nativeComposerSettings(value?.settings), ...(failure ? { failure } : {}) };
}

// These are fixed public diagnostics, never raw owner text, workflow, stack or
// path. Old receipts without a recorded failure remain without one.
export function nativeComposerFailure(value, input = {}) {
  if (!value || value.requestId !== input.requestId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(input.requestId || '')
    || !['preparing', 'native-not-dispatched', 'unknown'].includes(value.phase)
    || !['IMAGE_EDIT_SOURCE_NOT_FOUND', 'NATIVE_COMPOSER_REQUEST_FAILED', 'NATIVE_COMPOSER_SUBMISSION_UNKNOWN'].includes(value.code)) return undefined;
  const unknown = value.phase === 'unknown';
  const sourceMissing = !unknown && input.composer === 'image-edit' && value.code === 'IMAGE_EDIT_SOURCE_NOT_FOUND';
  const recovery = input.composer === 'image-edit' ? 'awiw_image_edit_native_request_get'
    : input.composer === 'voice' ? 'awiw_voice_native_request_get' : null;
  return { code: unknown ? 'NATIVE_COMPOSER_SUBMISSION_UNKNOWN' : sourceMissing ? value.code : 'NATIVE_COMPOSER_REQUEST_FAILED',
    phase: value.phase, requestId: input.requestId, automaticRetry: false, recoveryRequired: unknown,
    ...(Number.isSafeInteger(value.httpStatus) && value.httpStatus >= 400 && value.httpStatus <= 599 ? { httpStatus: value.httpStatus } : {}),
    nextAction: sourceMissing ? 'prepare-image-edit-source' : 'recover-original-composer-request',
    ...(recovery ? { recoveryReadReference: { toolName: recovery, arguments: { requestId: input.requestId,
      ...(id(input.environmentId) ? { environmentId: input.environmentId } : {}) } } } : {}),
    ...(sourceMissing ? { sourceOwner: 'image-edit-cache', preparationReference: { toolName: 'awiw_image_edit_source_prepare',
      arguments: { ...(id(input.environmentId) ? { environmentId: input.environmentId } : {}) },
      stillRequired: ['source: registered image asset, recorded generated output or existing image-edit source'],
      instruction: 'Prepare the intended original through this editing owner. A Video source ID is not an image-edit cache ID. No transfer, generation or retry was performed.' } } : {}) };
}

// Never forward raw owner jobs/catalogs: those contain workflow graphs, local
// paths, runtime configuration and error messages. Pixels remain exact local
// source/result references; callers cannot choose a filesystem path or URL.
export function nativeArtifact(value, input = {}) {
  if (!id(value?.id)) return undefined;
  return { id: value.id, ...select(value, ['name', 'sourceId', 'mode', 'extractor', 'language', 'gender', 'assetId', 'presetId', 'mime', 'revision'], ['width', 'height', 'size', 'duration', 'lowThreshold', 'highThreshold']),
    ...(typeof value.referenceText === 'string' ? { referenceText: text(value.referenceText, 3000) } : {}),
    ...(input.environmentId ? { environmentId: input.environmentId } : {}) };
}
export function nativeArtifacts(value, input) {
  return Object.fromEntries(['source', 'reference', 'mask', 'guide', 'result'].filter(key => value?.[key]).map(key => [key, nativeArtifact(value[key], input)]));
}
export function nativeRegion(value, input) {
  return { ...select(value, ['sourceId']), ...nativeArtifacts(value, input), crop: box(value?.crop), selectionBounds: box(value?.selectionBounds), effectiveBounds: box(value?.effectiveBounds), controls: controls(value?.controls) };
}
export function nativeResources(value) {
  return { ...select(value, ['status', 'engine', 'checkedAt'], [], ['canGenerate']),
    issues: list(value?.issues, row => select(row, ['code', 'severity', 'action'])),
    hardware: Object.fromEntries(['ram', 'gpu', 'cpu'].filter(key => value?.hardware?.[key]).map(key => [key, select(value.hardware[key], ['name', 'device'], ['totalBytes', 'freeBytes', 'usedBytes', 'count'], ['fresh'])])),
    memoryMode: select(value?.memoryMode, ['id']),
  };
}
export function nativeEditCatalog(value, input) {
  const capability = row => ({ ...select(row, ['engine', 'model', 'preferredEngine', 'reasonCode', 'modelBundleId', 'editBundleId', 'generationMode'], ['defaultSteps'], ['available', 'importAvailable', 'maskSupported', 'multiReferenceSupported']),
    ...(row?.outputSize ? { outputSize: select(row.outputSize, [], ['min', 'max', 'step'], ['available', 'fullFrameOnly']) } : {}),
    ...(row?.loraSupport ? { loraSupport: select(row.loraSupport, ['choiceSource'], ['maxCount'], ['available', 'model', 'clip', 'fullFrameOnly']) } : {}),
    ...(Array.isArray(row?.missingNodes) ? { missingNodes: choices(row.missingNodes) } : {}),
    ...(Array.isArray(row?.modes) ? { modes: list(row.modes, item => select(item, ['mode', 'label'], [], ['available', 'importAvailable']), 16) } : {}) });
  return { environmentId: input.environmentId, environment: select(value?.environment, ['id', 'name', 'connection']),
    selection: capability(value?.selection), structureGuide: capability(value?.structureGuide),
    editing: { ...capability(value?.editing), ...Object.fromEntries(['ideogramReferenceEdit', 'referenceEdit', 'nativeInpaint', 'flux3ReferenceEdit', 'mossReferenceEdit', 'nativeGuidedGeneration'].filter(key => value?.editing?.[key]).map(key => [key, capability(value.editing[key])])),
      ...(Array.isArray(value?.editing?.spokenEngines) ? { spokenEngines: choices(value.editing.spokenEngines), keepRest: value.editing.keepRest === true } : {}) },
    resourceAssessment: nativeResources(value?.resourceAssessment) };
}
export function nativeEditJob(value, input) {
  return { environmentId: input.environmentId, ...select(value, ['promptId', 'purpose', 'status', 'phase'], [], ['outputsFinalized']),
    ...nativeArtifacts(value, input), ...(Array.isArray(value?.places) ? nativePlaces(value, input) : {}), settings: nativeComposerSettings(value?.settings) };
}
export function nativePlaces(value, input) {
  return Array.isArray(value?.places) ? { places: list(value.places, row => ({ name: text(row?.name, 20), mask: nativeArtifact(row?.mask, input) }), 12) } : nativeEditJob(value, input);
}
export function nativeAiStatus(value, input = {}) {
  return { ...select(value, ['code', 'execution', 'runtimeStatus', 'analysisModelId', 'remixModelId', 'modelId'], [], ['available', 'manualAvailable', 'analysisReady', 'remixReady', 'runtimeBusy']),
    ...(input.environmentId ? { environmentId: input.environmentId } : {}), model:model(value?.model),vision:select(value?.vision,['modelId'],[],['available']),models: list(value?.models, model),
    groups: list(value?.groups, row => ({ ...select(row, ['id', 'label']), modelIds: list(row?.models, item => id(item?.id) ? item.id : undefined, 100) }), 8),
    ...(value?.activeRun ? { activeRun: nativeAiRun(value.activeRun) } : {}),
    ...(Array.isArray(value?.runs) ? { runs: list(value.runs, row => select(row, ['id', 'kind', 'status', 'phase', 'sourceId', 'environmentId', 'createdAt', 'updatedAt']), 100) } : {}) };
}
export function nativePromptPrepared(value) {
  const prompts = input => ({ replacementPrompt: text(input?.replacementPrompt, 8000) || '', scenePrompt: text(input?.scenePrompt, 4000) || '' });
  return { ...select(value, ['preparedId', 'engine', 'operation', 'generationMode', 'method', 'modelId', 'preparedAt'], ['version']), original: prompts(value?.original), prepared: prompts(value?.prepared),
    ...(value?.context ? { context: { ...select(value.context, ['sourceId', 'referenceSourceId']), crop: box(value.context.crop), selectionBounds: box(value.context.selectionBounds), controls: controls(value.context.controls) } } : {}) };
}
const categories = ['subject', 'composition', 'background', 'lighting', 'color', 'style', 'mood'];
export function nativeAiRun(value) {
  value = value?.run || value;
  const result = { ...select(value, ['id', 'kind', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt', 'errorCode'], ['repairAttempts', 'completedStages', 'totalStages'], ['cancelRequested']),
    input: { ...select(value?.input, ['environmentId', 'sourceId', 'modelId', 'analysisId', 'locale', 'language']),
      ...(Array.isArray(value?.input?.keep) ? { keep: value.input.keep.filter(key => categories.includes(key)) } : {}),
      ...(Array.isArray(value?.input?.change) ? { change: value.input.change.filter(key => categories.includes(key)) } : {}),
      ...(typeof value?.input?.idea === 'string' ? { idea: text(value.input.idea, 4000) } : {}) },
    source: select(value?.source, ['id', 'sourceId', 'environmentId', 'name', 'sha256'], ['width', 'height']), model: model(value?.model) };
  if (value?.analysis) result.analysis = { ...(typeof value.analysis.prompt === 'string' ? { prompt: text(value.analysis.prompt, 16000), traits: Object.fromEntries(categories.map(key => [key, text(value.analysis.traits?.[key], 700) || ''])) } : {}),
    ...(typeof value.analysis.summary === 'string' ? { summary: text(value.analysis.summary, 220), subjects: { ...select(value.analysis.subjects, [], [], ['personVisible', 'poseUsable']), poseEvidence: text(value.analysis.subjects?.poseEvidence, 120) },
      recommendations: list(value.analysis.recommendations, row => ({ ...select(row, ['method']), reason: text(row.reason, 180) }), 3), cautions: list(value.analysis.cautions, row => text(row, 140), 2) } : {}) };
  if (Array.isArray(value?.candidates)) result.candidates = list(value.candidates, row => ({ ...select(row, ['id', 'title']), summary: text(row.summary, 2000), positivePrompt: text(row.positivePrompt, 16000),
    keep: list(row.keep, item => text(item, 1000), 7), change: list(row.change, item => text(item, 1000), 7) }), 3);
  return result;
}
export function nativeVoiceRun(value) {
  value = value?.run || value;
  return { ...select(value, ['id', 'kind', 'purpose', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt', 'sourceId', 'referenceSourceId'], ['progress']),
    settings: composerSettings(value?.settings),
    ...(value?.source ? { source: nativeArtifact(value.source) } : {}), ...(value?.referenceSource ? { referenceSource: nativeArtifact(value.referenceSource) } : {}),
    ...(value?.result ? { result: { ...select(value.result, ['language', 'modelId'], ['duration', 'sampleRate', 'samples']), ...(typeof value.result.text === 'string' ? { text: text(value.result.text, 64000) } : {}), ...(value?.kind === 'stt' && value.result.timing?.status === 'unavailable' ? { timing: voiceTranscriptionTiming(value.result.modelId) } : {}) } } : {}),
    ...(id(value?.saved?.assetId) ? { asset: { assetId: value.saved.assetId } } : {}),
    ...(value?.kind === 'stt' && voiceTranscriptWork(value?.saved) ? { work: { ...voiceTranscriptWork(value.saved), url: '#composer/voice' } } : {}),
    ...(value?.transcriptSave ? {savedTranscript:{text:text(value.transcriptSave.text,64000),title:text(value.transcriptSave.title,160)}}:{}) };
}
export function nativeVoiceCatalog(value) {
  const result=composerCatalog(value,{composer:'voice'});
  const profile=row=>({...model(row),...select(row,['label','bundleId','compatibility'],[],['modelReady','runtimeReady','supportsInstruction','requiresReference']),languages:list(row?.languages,item=>text(item,40),100),voices:list(row?.voices,item=>typeof item==='string'?text(item,40):select(item,['id','name','language','gender']),40),...(row?.reference?{reference:select(row.reference,[],['minSeconds','maxSeconds','maxBytes'],['requiresTranscript'])}:{})});
  result.ttsModels=list(value?.ttsModels,profile,16);
  for(const key of ['tts','stt','asr','whisper','aligner'])if(value?.[key])result[key]=profile(value[key]);
  result.voicePresets=list(value?.voicePresets?.items||value?.voicePresets,row=>select(row,['id','name','language','gender'],['duration'],['ready']),40);
  return {...result,...nativeVoiceSetup({setup:value?.setup})};
}
export function nativeVoiceSetup(value) { return { setup: value?.setup ? { ...select(value.setup, ['id', 'kind', 'status', 'phase', 'createdAt', 'updatedAt', 'finishedAt'], ['progress']), settings: select(value.setup.settings, ['modelId']) } : null }; }
export const nativeSourcePage = value => ({ ...select(value, [], ['total', 'offset', 'limit']), items: list(value?.items, item => {const artifact=nativeArtifact(item); if(!artifact)return undefined;const {referenceText:_text,...metadata}=artifact;return metadata;}) });
export const nativeVoicePage = value => ({ ...select(value, [], ['total', 'offset', 'limit']), items: list(value?.items, item => {
  const receipt = item?.kind === 'stt' ? voiceTranscriptWork(item?.work) : undefined;
  const work = receipt ? { type: receipt.type, workId: receipt.workId, route: receipt.route, url: receipt.route } : undefined;
  return { ...select(item, ['id', 'kind', 'purpose', 'modelId', 'status', 'phase', 'createdAt', 'updatedAt', 'sourceId', 'referenceSourceId']),
    ...(id(item?.asset?.assetId) ? { asset: { assetId: item.asset.assetId } } : {}), ...(work ? { work } : {}) };
}) });
export const nativeMusicReceipt = value => ({ ...select(value, ['assetId', 'sourceId', 'environmentId', 'promptId'], ['fileIndex']) });
