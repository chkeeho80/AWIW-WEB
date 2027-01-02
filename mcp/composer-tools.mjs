import * as z from 'zod/v4';
import { createHttpTool, environmentFields, readonlyHints, selectedFields, identifier } from './tool-support.mjs';
import { composerCatalog, composerJob } from './composer-projections.mjs';
import { ACE_MUSIC, ACE_REPAINT } from '../shared/music-engine-drafts.js';
import { IMAGE_EDIT_REGION_LIMITS } from '../backend/comfy-image-edit-region-options.mjs';

const requestId = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const text = maximum => z.string().max(maximum).regex(/^[^\0]*$/);
const choice = text(1024).refine(value => !/[:\x00-\x1f\x7f]|^[\\/]/.test(value)
  && !value.split(/[\\/]/).some(part => ['.', '..'].includes(part)), 'Choose an installed catalog file, not a path or URL.');
const integer = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const positive = z.number().positive().finite();
const name = text(160).trim().min(1).regex(/^[^\r\n]*$/);
const box = z.strictObject({ x: integer, y: integer, width: integer.min(1), height: integer.min(1) });
const models = z.strictObject(Object.fromEntries(['primary', 'secondary', 'textEncoder', 'projection', 'vae', 'audioVae', 'videoDecoder'].map(key => [key, choice.optional()])));
export const videoContextWindowsSchema = z.strictObject({
  contextLength: z.number().int().min(22).max(16384).refine(value => (value - 5) % 17 === 0, 'Use 17*n+5 native frames.'),
  overlap: z.number().int().min(5).max(16384).refine(value => (value - 5) % 17 === 0, 'Use 17*n+5 native frames.'),
  fuseMethod: z.enum(['pyramid', 'relative', 'flat', 'overlap-linear']), freeNoise: z.boolean(), splitConditionsToWindows: z.boolean(),
}).refine(value => value.overlap < value.contextLength, 'The overlap must be shorter than the context window.');
const videoSettings = z.strictObject({
  recipeId: text(100).min(1), mode: z.enum(['text', 'image', 'reference']).optional(),
  prompt: text(16000).trim().min(1), negativePrompt: text(16000).optional(),
  width: integer.min(1).optional(), height: integer.min(1).optional(), frames: integer.min(1).optional(), fps: positive.optional(),
  seed: integer.optional(), steps: integer.min(1).optional(), cfg: z.number().finite().optional(),
  memoryMode: z.enum(['balanced', 'conservative']).optional(), models: models.optional(),
  generateAudio: z.boolean().optional(), samplingProfileId: text(100).optional(), decodingProfileId: text(100).optional(),
  referenceSourceIds: z.array(identifier).max(9).optional(), referenceVideoSourceIds: z.array(identifier).max(3).optional(), referenceAudioSourceIds: z.array(identifier).max(3).optional(),
  refImageSize: z.enum(['match', 'max']).optional(),
  contextWindows: videoContextWindowsSchema.describe('Optional experimental native H3 overlapping sampling windows. Omit to retain existing behavior; this is not cross-shot memory. Live native bounds and choices are checked before generation.').optional(),
  loras: z.array(z.strictObject({ name: choice, strengthModel: z.number().finite().optional(), strengthClip: z.number().finite().optional(), phase: z.enum(['both', 'high', 'low']).optional() })).max(16).optional(),
});
const soundFormat = z.enum(['flac', 'mp3', 'wav']).describe('File type; the catalog lists what this ComfyUI can save. Leave it out for the usual one.');
const musicSettings = z.strictObject({
  recipeId: z.enum(['yue2', ACE_MUSIC.id, ACE_REPAINT.id, 'stable-audio-3-sfx']).describe('New songs: yue2 (sung songs) or ace-music-flash (instrumentals, and songs; it fills maxDuration). ace-step-1.5 only edits a finished song and needs taskType "repaint".'), checkpoint: choice.optional(), style: text(10000).trim().min(1), lyrics: text(50000).optional(),
  maxDuration: positive.optional(), seed: integer.optional(), steps: integer.min(1).optional(),
  planning: z.enum(['full', 'melody', 'off']).optional(), format: soundFormat.optional(),
  bpm: integer.optional(), keyscale: text(100).optional(), timesignature: text(100).optional(), language: text(100).optional(),
  taskType: z.enum(['text2music', 'repaint']).optional(),
  sourceAssetId: identifier.optional(), sourceRevision: identifier.optional(),
  repaintingStart: z.number().finite().min(0).describe('Start of the selected repair region in seconds. ACE Repaint repairs a 3–90 second interval.').optional(),
  repaintingEnd: positive.describe('End of the selected 3–90 second repair region in seconds; include the entire new ending when extending.').optional(),
}).superRefine((value, context) => {
  if (value.taskType === 'repaint') {
    if (value.recipeId !== ACE_REPAINT.id) context.addIssue({ code: 'custom', path: ['recipeId'], message: 'Repaint requires an available ACE-Step editing recipe.' });
    if (!value.sourceAssetId) context.addIssue({ code: 'custom', path: ['sourceAssetId'], message: 'Choose a registered audio asset to edit.' });
    if (value.maxDuration === undefined) context.addIssue({ code: 'custom', path: ['maxDuration'], message: 'Choose the final total duration explicitly for Repaint.' });
    if (value.repaintingStart === undefined || value.repaintingEnd === undefined
      || value.repaintingEnd - value.repaintingStart < 3 || value.repaintingEnd - value.repaintingStart > 90) {
      context.addIssue({ code: 'custom', path: ['repaintingEnd'], message: 'Choose a 3–90 second edit interval.' });
    }
    if (value.maxDuration !== undefined && value.repaintingEnd > value.maxDuration) context.addIssue({ code: 'custom', path: ['maxDuration'], message: 'The final duration must contain the complete edit interval.' });
  } else if (value.recipeId === ACE_REPAINT.id) {
    context.addIssue({ code: 'custom', path: ['recipeId'], message: 'ACE-Step 1.5 only edits a finished song. Choose ace-music-flash or yue2 for a new one, or taskType repaint.' });
  } else if (['sourceAssetId', 'sourceRevision', 'repaintingStart', 'repaintingEnd'].some(key => value[key] !== undefined)) {
    context.addIssue({ code: 'custom', path: ['taskType'], message: 'Choose Repaint explicitly when supplying source audio or an edit interval.' });
  }
});
const editSettings = z.strictObject({
  engine: z.enum(['reference-edit', 'native-inpaint', 'flux3-reference-edit']), operation: z.enum(['modify', 'add', 'remove']),
  replacementPrompt: text(8000).optional(), scenePrompt: text(4000).optional(), seed: integer.optional(), steps: integer.min(1).max(100).optional(),
  maskExpansion: z.number().int().min(IMAGE_EDIT_REGION_LIMITS.maskExpansion.min).max(IMAGE_EDIT_REGION_LIMITS.maskExpansion.max)
    .describe('Optional selection expansion in pixels. Omit to retain the existing editor default.').optional(),
  feather: z.number().int().min(IMAGE_EDIT_REGION_LIMITS.feather.min).max(IMAGE_EDIT_REGION_LIMITS.feather.max)
    .describe('Optional edge softness in pixels. Omit to retain the existing editor default.').optional(),
  contextPadding: z.number().int().min(IMAGE_EDIT_REGION_LIMITS.contextPadding.min).max(IMAGE_EDIT_REGION_LIMITS.contextPadding.max).nullable()
    .describe('Omit or use null for automatic existing-editor context. An explicit pixel padding must be 32–512; zero is invalid.').optional(),
  controlStrength: z.number().finite().describe('Union/native-inpaint-only positive control strength. FLUX.3 and Qwen reference edits accept only the unchanged default 1; normally omit this field.').optional(),
}).superRefine((value, context) => {
  if (value.controlStrength !== undefined && (value.engine === 'native-inpaint' ? value.controlStrength <= 0 : value.controlStrength !== 1)) {
    context.addIssue({ code: 'custom', path: ['controlStrength'], message: 'Only Union supports a custom positive control strength. Omit this setting for FLUX.3 or Qwen reference editing.' });
  }
});
const voiceSettings = z.strictObject({ modelId: text(130).optional(), lora: text(160).optional(), text: text(3000).optional(),
  direction: text(1000).describe('For speech: who speaks and how, in English, e.g. "A woman in her sixties with a small, hoarse voice, tired but smiling, very slowly". Without a reference it makes a new voice; with one it keeps that voice and changes only the manner. Other languages are put into English by the app AI.').optional(),
  language: text(40).describe('For transcription only.').optional(), seed: integer.max(2147483647).optional(), referenceText: text(3000).optional() });
export const composerSchemas = Object.freeze({
  video: z.strictObject({ ...environmentFields, requestId, settings: videoSettings, name: name.optional(),
    sourceAssetId: identifier.optional(), lastAssetId: identifier.optional(), referenceAssetIds: z.array(identifier).min(1).max(9).optional(), guideAssetId: identifier.optional() }),
  music: z.strictObject({ ...environmentFields, requestId, settings: musicSettings, name: name.optional() }),
  'image-edit': z.strictObject({ ...environmentFields, requestId, settings: editSettings, name: name.optional(), assetId: identifier,
    selection: box, referenceAssetId: identifier.optional() }),
  voice: z.strictObject({ requestId, kind: z.enum(['tts', 'stt']), settings: voiceSettings, name: name.optional(),
    sourceAssetId: identifier.optional(), referenceAssetId: identifier.optional(), presetId: identifier.optional(), voiceId: identifier.optional() }),
});
// Sound effects run on the Music Composer's Stable Audio 3 recipe; the sfx tools
// fix that recipe so a sound request can never start a song.
export const sfxSettingsSchema = z.strictObject({ style: text(2000).trim().min(1).describe('The sound to make, in English: source, action, space and texture, e.g. "heavy wooden door creaks open slowly in a stone hall".'),
  maxDuration: z.number().finite().min(1).max(120).describe('Length in seconds (1-120). Short effects are usually 2-10 seconds.').optional(),
  seed: integer.optional(), steps: integer.min(1).max(100).optional(), format: soundFormat.optional() });
export const sfxRequestSchema = z.strictObject({ ...environmentFields, requestId, settings: sfxSettingsSchema, name: name.optional() });
export const composerSaveSchema = z.strictObject({ environmentId: identifier.optional(), requestId, fileIndex: integer.optional(), name: name.optional() });
const readonly = { ...readonlyHints, openWorldHint: true };
const mutation = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true };
const descriptions = {
  video: 'Video Composer, including recipe-supported registered image, video and audio references. This creates one video; a film of several cuts is made on a Director canvas.',
  music: 'Music Composer with its installed YuE2 or ACE Music engine; leave the lyrics out for an instrumental, with ACE Music, and say tempo and key in the style. Repaint (recipe ace-step-1.5, any song) edits a registered sourceAssetId over repaintingStart/repaintingEnd seconds; maxDuration is the final total duration, including an extension when the live recipe.repaint.extend capability allows it. Read recipe.repaint.ready before editing. Keep original audio outside the edit range; never substitute a fresh song or a same-seed longer rerun for a source-preserving repair. Existing source audio and prior results remain unchanged.',
  'image-edit': 'Image Composer editing of an existing image asset and an explicit pixel rectangle. The existing crop, mask and compositing path preserves the original image. Normally omit optional region/control fields to use the editor defaults; custom controlStrength is Union-only, and explicit contextPadding is 32–512 px, never zero.',
  voice: 'Voice Composer for one speech utterance or one transcription. Speech (VoxCPM2) takes the exact words in settings.text and an English settings.direction saying who speaks and how. To keep one voice over several lines give one reference: voiceId (a kept voice from voice_voices_list), a registered audio asset or a bundled preset. With a reference and no direction it speaks just as the recording does and needs settings.referenceText, the exact words said in it. Each new seed without a reference is a different voice, so make several requests to let the user choose. No microphone access.',
};

// Capability selection happens centrally. These definitions never grant their
// own access and never accept graphs, uploads, disk paths or external URLs.
export function createComposerTools(http) {
  return Object.keys(composerSchemas).flatMap(kind => {
    const prefix = kind.replaceAll('-', '_'), label = kind === 'image-edit' ? 'Image editing' : kind[0].toUpperCase() + kind.slice(1);
    const query = input => kind === 'voice' ? {} : { environmentId: input.environmentId };
    const location = `/api/mcp-composers/${kind}`;
    const fields = kind === 'voice' ? {} : environmentFields;
    return [
      createHttpTool(http, { name: `${prefix}_catalog`, title: `${label} recipes and readiness`,
        description: `Read live readiness, installed model choices and settings for ${descriptions[kind]} Read this before generation. No runtime start, download or file change. Hardware guidance is not a proven support guarantee.`,
        inputSchema: z.strictObject(fields), request: input => ({ path: `${location}/catalog`, query: query(input) }),
        project: (value, input) => composerCatalog(value, { ...input, composer: kind }), annotations: readonly }),
      createHttpTool(http, { name: `${prefix}_generate`, title: `Generate with ${label}`,
        description: `Use the existing ${descriptions[kind]} Supply a stable lowercase UUID requestId. Retained admission records recover accepted results after connection loss; check ${prefix}_job_get with the same ID after an uncertain reply. Never blindly issue a new ID or regenerate after a missing record. A cancelled MCP wait does not stop accepted work. No raw graph, disk path, arbitrary URL, download or model installation. Call ${prefix}_save explicitly for an Assets receipt.`,
        inputSchema: composerSchemas[kind], request: input => ({ method: 'POST', path: `${location}/generate`, body: input }),
        project: (value, input) => composerJob(value, { ...input, composer: kind }), annotations: mutation }),
      createHttpTool(http, { name: `${prefix}_job_get`, title: `Read one MCP ${label} request`,
        description: `Read only the ${label} request admitted by this exact requestId. Reconcile accepted native results without another generation. Returns bounded result references, safe settings and a saved asset or Voice transcription work receipt; never raw graphs, arbitrary jobs, provider errors or private output paths.`,
        inputSchema: z.strictObject({ ...fields, requestId }), request: input => ({ path: `${location}/jobs/${encodeURIComponent(input.requestId)}`, query: query(input) }),
        project: (value, input) => composerJob(value, { ...input, composer: kind }), annotations: readonly }),
      createHttpTool(http, { name: `${prefix}_save`, title: kind === 'voice' ? 'Save completed Voice speech or transcription' : `Save completed ${label} result to Assets`,
        description: `Save only the exact completed result of an MCP-admitted ${label} request through the existing Composer save path. fileIndex selects a recorded native output for Video/Music; leave it out when there is only one. Voice saves speech to audio Assets and transcription to a Voice saved work, not Prompt assets; image editing saves the materialized edited result. Existing assets and original sources are preserved. Repeat the same request after a lost save reply; never generate again to recover a save.${kind === 'voice' ? ' Reopen a returned work.workId with awiw_app_composer_work_get (kind voice); use snapshot.transcript as settings.text for a new speech request. awiw_app_composer_work_open selects the saved work, and composer_work_save preserves reviewed edits using the current revision. A transcript saved earlier as a Prompt asset keeps its asset; its link now opens the Voice composer.' : ''}`,
        inputSchema: z.strictObject({ ...fields, requestId, fileIndex: integer.optional(), name: name.optional() }),
        request: input => ({ method: 'POST', path: `${location}/save`, body: selectedFields(input, ['environmentId', 'requestId', 'fileIndex', 'name']) }),
        project: (value, input) => composerJob(value, { ...input, composer: kind }), annotations: mutation }),
    ];
  }).concat(createSfxTools(http));
}

function createSfxTools(http) {
  const location = '/api/mcp-composers/music';
  const soundOnly = value => ({ ...value, recipes: (value?.recipes || []).filter(recipe => recipe?.id === 'stable-audio-3-sfx') });
  return [
    createHttpTool(http, { name: 'sfx_catalog', title: 'Sound effect model readiness',
      description: 'Read live readiness of the Stable Audio 3 sound effect model (the Music Composer recipe stable-audio-3-sfx). Read this before generating. No runtime start, download or file change.',
      inputSchema: z.strictObject(environmentFields), request: input => ({ path: location + '/catalog', query: { environmentId: input.environmentId } }),
      project: (value, input) => composerCatalog(soundOnly(value), { ...input, composer: 'music' }), annotations: readonly }),
    createHttpTool(http, { name: 'sfx_generate', title: 'Generate a sound effect',
      description: 'Make one sound effect (foley, ambience, impact, nature, machine, UI sound) from an English description with Stable Audio 3. Not for songs or speech: use music_generate or voice_generate. Supply a stable lowercase UUID requestId; after an uncertain reply read sfx_job_get with the same ID instead of generating again. Call sfx_save for an Assets receipt. No download or model installation.',
      inputSchema: sfxRequestSchema, request: input => ({ method: 'POST', path: location + '/generate',
        body: { environmentId: input.environmentId, requestId: input.requestId, settings: { ...input.settings, recipeId: 'stable-audio-3-sfx' }, ...(input.name ? { name: input.name } : {}) } }),
      project: (value, input) => composerJob(value, { ...input, composer: 'music' }), annotations: mutation }),
    createHttpTool(http, { name: 'sfx_job_get', title: 'Read one sound effect request',
      description: 'Read the sound effect request admitted by this exact requestId: status, output indexes and a saved asset receipt. Never generates again.',
      inputSchema: z.strictObject({ ...environmentFields, requestId }), request: input => ({ path: location + '/jobs/' + encodeURIComponent(input.requestId), query: { environmentId: input.environmentId } }),
      project: (value, input) => composerJob(value, { ...input, composer: 'music' }), annotations: readonly }),
    createHttpTool(http, { name: 'sfx_save', title: 'Save a finished sound effect to Assets',
      description: 'Save the exact completed sound effect of an sfx_generate request to audio Assets. fileIndex selects the recorded output; leave it out when there is only one. Repeat the same call after a lost reply; never generate again to recover a save.',
      inputSchema: z.strictObject({ ...environmentFields, requestId, fileIndex: integer.optional(), name: name.optional() }),
      request: input => ({ method: 'POST', path: location + '/save', body: selectedFields(input, ['environmentId', 'requestId', 'fileIndex', 'name']) }),
      project: (value, input) => composerJob(value, { ...input, composer: 'music' }), annotations: mutation }),
  ];
}
