// @ts-check
import { videoFrameLimits } from './composer-video-duration.js';
import { samplingLoraMatches, samplingProfileLoras, upgradeVideoSampling } from './composer-video-sampling.js';
import { restoreVideoReferences } from './video-references.js';

/** @typedef {{name:string, strengthModel:number, strengthClip?:number, phase:string}} VideoLora */
/** @typedef {{recipeId:string, mode:string, prompt:string, negativePrompt:string, width:number, height:number, frames:number, fps:number, seed:number, steps:number, cfg:number, memoryMode:string, generateAudio:boolean, decodingProfileId:string, samplingProfileId?:string, models:Record<string,string>, loras:VideoLora[], sourceId:string, lastSourceId:string, referenceSourceIds?:string[], referenceVideoSourceIds?:string[], referenceAudioSourceIds?:string[], refImageSize?:string, guideSourceId?:string, output:{format:string,folder:string,embedWorkflow:boolean}, [key:string]:unknown}} VideoDraft */
/** @typedef {{id:string, available?:boolean, loraRequired?:boolean, matchingLoras?:string[], supportedModelBasename?:string, fixedSteps?:boolean, steps?:number, [key:string]:unknown}} SamplingProfile */
/** @typedef {{id:string, family?:string, conditioning?:string, defaults?:Partial<VideoDraft>, modes?:string[], supportsNegativePrompt?:boolean, loraSupport?:{clip?:boolean}, samplingProfiles?:SamplingProfile[], [key:string]:unknown}} VideoRecipe */

export const VIDEO_MODEL_FIELDS = [
  ['primary', 'primary', 'modelName'], ['secondary', 'secondary', 'lowNoiseModelName'],
  ['textEncoder', 'textEncoders', 'encoderName'], ['projection', 'projections', 'projection'], ['vae', 'vaes', 'vaeName'],
  ['videoDecoder', 'videoDecoders', 'videoDecoderName'],
];

/** @returns {VideoDraft} */
function defaults() {
  return {
    recipeId: '', mode: 'text', prompt: '', negativePrompt: '', width: 640, height: 384,
    frames: 49, fps: 16, seed: 0, steps: 20, cfg: 3.5, memoryMode: 'balanced',
    generateAudio: false, decodingProfileId: 'standard',
    models: { primary: '', secondary: '', textEncoder: '', projection: '', vae: '', audioVae: '', videoDecoder: '' },
    loras: [], sourceId: '', lastSourceId: '', output: { format: 'mp4', folder: '', embedWorkflow: true },
  };
}

/** @template {Partial<VideoDraft>} T @param {T} settings */
export function resetVideoSources(settings) {
  const value = { ...settings, sourceId: '', lastSourceId: '' };
  if (value.mode === 'reference') { value.referenceSourceIds = []; if(Object.hasOwn(value,'referenceVideoSourceIds'))value.referenceVideoSourceIds=[];if(Object.hasOwn(value,'referenceAudioSourceIds'))value.referenceAudioSourceIds=[]; }
  delete value.guideSourceId;
  return value;
}

// Restore only supported fields. Merely reading a draft does not persist the
// defaults; the composer still decides when a user edit commits them.
/** @param {Partial<VideoDraft>|null|undefined} value @param {VideoRecipe|null} [profile] @returns {VideoDraft} */
export function restoreVideoDraft(value, profile = null) {
  const draft = defaults();
  if (!value || typeof value !== 'object' || Array.isArray(value)) return draft;
  for (const key of ['recipeId', 'prompt', 'negativePrompt', 'sourceId', 'lastSourceId']) {
    const entry = value[key];
    if (typeof entry === 'string') draft[key] = entry.slice(0, key.includes('rompt') ? 16000 : 1024);
  }
  if (typeof value.samplingProfileId === 'string') draft.samplingProfileId = value.samplingProfileId.slice(0, 200);
  if (typeof value.decodingProfileId === 'string') draft.decodingProfileId = value.decodingProfileId.slice(0, 200);
  // A sampler other than the profile's own: chosen by hand or by a video model preset (H3 Eros Max wants lcm).
  if (typeof value.sampler === 'string' && /^[a-z0-9_]{1,64}$/i.test(value.sampler)) draft.sampler = value.sampler;
  if (typeof value.mode === 'string' && ['text', 'image', 'reference'].includes(value.mode)) draft.mode = value.mode;
  Object.assign(draft, restoreVideoReferences(value));
  if (typeof value.memoryMode === 'string' && ['balanced', 'conservative'].includes(value.memoryMode)) draft.memoryMode = value.memoryMode;
  if (typeof value.generateAudio === 'boolean') draft.generateAudio = value.generateAudio;
  for (const key of ['width', 'height', 'frames', 'fps', 'seed', 'steps', 'cfg']) {
    const entry = value[key];
    if (typeof entry === 'number' && Number.isFinite(entry) && (['seed', 'cfg'].includes(key) ? entry >= 0 : entry > 0)) draft[key] = entry;
  }
  for (const key of Object.keys(draft.models)) {
    const entry = value.models?.[key];
    if (typeof entry === 'string') draft.models[key] = entry.slice(0, 1400);
  }
  if (Array.isArray(value.loras)) draft.loras = value.loras.filter(row => row && typeof row.name === 'string' && row.name).slice(0, 16).map(row => {
    const strengthModel = Number.isFinite(row.strengthModel) ? row.strengthModel : 1;
    // An omitted text weight stays omitted until the current loader is known.
    const strengthClip = Number.isFinite(row.strengthClip) ? row.strengthClip : profile?.loraSupport ? profile.loraSupport.clip === false ? 0 : strengthModel : undefined;
    return { name: row.name.slice(0, 1400), strengthModel, ...(strengthClip === undefined ? {} : { strengthClip }), phase: ['high', 'low'].includes(row.phase) ? row.phase : 'both' };
  });
  if (typeof value.output?.folder === 'string') draft.output.folder = value.output.folder.slice(0, 180);
  if (typeof value.output?.embedWorkflow === 'boolean') draft.output.embedWorkflow = value.output.embedWorkflow;
  if (typeof value.output?.format === 'string' && ['mp4', 'webm', 'avi', 'webp'].includes(value.output.format)) draft.output.format = value.output.format;
  return upgradeVideoSampling(profile, draft);
}

/** @param {VideoRecipe|undefined} recipe @param {VideoDraft} settings */
export function videoFrameConstraints(recipe, settings) {
  const frames = videoFrameLimits(recipe, settings) || videoFrameLimits(recipe);
  return { frameStep: frames?.step || 8, frameOffset: frames?.offset ?? 1, minFrames: frames?.min ?? null, maxFrames: frames?.max ?? null };
}

/** @param {VideoDraft} settings @param {VideoRecipe|undefined} selected @param {(key:string,values?:Record<string,unknown>)=>string} tr @param {(profile:object)=>string} hint */
export function videoSamplingInfo(settings, selected, tr, hint) {
  if (selected?.family !== 'h3' && settings.recipeId !== 'minimax-h3') return null;
  const profiles = selected?.samplingProfiles || [], id = settings.samplingProfileId || 'base';
  if (!profiles.length && id === 'base') return null;
  const profile = profiles.find(item => item.id === id), info = { profile, id, reason: '', repairable: false };
  if (!profile) return { ...info, reason: tr('samplingProfileMissing') };
  if (profile.available === false || profile.loraRequired && !profile.matchingLoras?.length) return { ...info, reason: hint(profile) || tr('samplingProfileUnavailable') };
  /** @param {unknown} value */
  const basename = value => (/** @type {string} */ (String(value || '').replaceAll('\\', '/').split('/').at(-1))).toLowerCase();
  if (profile.supportedModelBasename && basename(settings.models?.primary) !== basename(profile.supportedModelBasename)) return { ...info, reason: tr('samplingModelRequired', { file: profile.supportedModelBasename }) };
  const required = (settings.loras || []).filter(row => samplingLoraMatches(profile, row));
  const other = (settings.loras || []).some(row => profiles.some(item => samplingLoraMatches(item, row)) && !samplingLoraMatches(profile, row));
  if (other || profile.loraRequired && (required.length !== 1 || !(profile.matchingLoras || []).includes(required[0].name) || required[0].strengthModel !== 1 || required[0].strengthClip !== 0 || (required[0].phase || 'both') !== 'both')) return { ...info, reason: tr('samplingLoraSetup'), repairable: true };
  if (profile.fixedSteps && settings.steps !== profile.steps) return { ...info, reason: tr('samplingFixedSteps', { steps: profile.steps }), repairable: true };
  return info;
}

/** The size of a video that starts from this picture: its shape, with about as many pixels as `size` has, within what the model takes.
    A start picture is cut to the video's shape, so a square or upright one would lose its top and bottom in a wide video.
 * @param {{ limits?: Record<string, any> | null }} recipe @param {{ width: number, height: number }} size @param {{ width?: number, height?: number }} [picture] */
export function sizeLikePicture(recipe, size, picture) {
  if (!picture?.width || !picture.height) return { width: size.width, height: size.height };
  const { width: across, height: down, maxPixels = Infinity } = recipe.limits || {}, ratio = picture.width / picture.height;
  /** @param {number} n @param {{ min?: number, max?: number, step?: number }} [side] */
  const near = (n, { min = 64, max = 4096, step = 8 } = {}, round = Math.round) => Math.min(max, Math.max(min, min + round((n - min) / step) * step));
  const width = Math.sqrt(size.width * size.height * ratio), full = { width: near(width, across), height: near(width / ratio, down) };
  return full.width * full.height <= maxPixels ? full : { width: near(width, across, Math.floor), height: near(width / ratio, down, Math.floor) };
}
/**
 * Transform an editable draft only after the composer has approved the model
 * transition. Source loading, notice approval, persistence and painting remain
 * owned by that transition's lifecycle.
 * @param {VideoDraft} draft
 * @param {{id:string,previousRecipe?:VideoRecipe,recipe?:VideoRecipe,models?:Record<string,string>,decodingProfileId?:string,input?:Partial<VideoDraft>&Pick<VideoDraft,'mode'|'sourceId'|'lastSourceId'>,firstSourceId?:string}} selection
 * @returns {VideoDraft}
 */
export function videoRecipeDraft(draft, { id, previousRecipe, recipe, models, decodingProfileId, input, firstSourceId }) {
  const next = /** @type {VideoDraft} */ (JSON.parse(JSON.stringify(draft)));
  const oldDecoding = draft.decodingProfileId || 'standard', oldDecoder = draft.models.videoDecoder;
  if (previousRecipe?.family === 'h3' && previousRecipe.id !== recipe?.id) next.loras = samplingProfileLoras(previousRecipe, next.loras, 'base');
  next.recipeId = id;
  next.lastSourceId = '';
  if (!recipe) return next;
  const values = recipe.defaults || {};
  for (const key of ['width', 'height', 'frames', 'fps', 'steps', 'cfg', 'memoryMode']) if (values[key] !== undefined) next[key] = values[key];
  next.mode = (recipe.modes || ['text']).includes(next.mode) ? next.mode : (/** @type {string[]} */ (recipe.modes))[0];
  if (recipe.supportsNegativePrompt === false) next.negativePrompt = '';
  for (const [key] of VIDEO_MODEL_FIELDS) next.models[key] = values.models?.[key] || '';
  next.generateAudio = values.generateAudio === true;
  next.models.audioVae = values.models?.audioVae || '';
  if (recipe.family === 'h3') next.samplingProfileId = values.samplingProfileId || 'base';
  else delete next.samplingProfileId;
  if (models) next.models = JSON.parse(JSON.stringify(models));
  next.decodingProfileId = recipe.family === 'h3' ? previousRecipe?.family === 'h3' ? oldDecoding : decodingProfileId || 'standard' : 'standard';
  if (recipe.family === 'h3' && previousRecipe?.family === 'h3') next.models.videoDecoder = oldDecoder || '';
  if (recipe.family !== 'h3') next.models.videoDecoder = '';
  if (recipe.modes?.includes('reference')) {
    next.sourceId = '';
    delete next.referenceVideoSourceIds;
    delete next.referenceAudioSourceIds;
    delete next.guideSourceId;
    Object.assign(next, restoreVideoReferences({ ...(input || { mode: 'reference', referenceSourceIds: firstSourceId ? [firstSourceId] : [] }), recipeId:id }));
    if(id!=='fasth3-omni'){delete next.referenceVideoSourceIds;delete next.referenceAudioSourceIds;}
  } else {
    delete next.referenceSourceIds;
    delete next.referenceVideoSourceIds;
    delete next.referenceAudioSourceIds;
    delete next.refImageSize;
    delete next.guideSourceId;
    if (input) { next.mode = input.mode; next.sourceId = input.sourceId; next.lastSourceId = input.lastSourceId; }
  }
  return next;
}
