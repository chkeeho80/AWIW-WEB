import { restoreVideoDraft } from './composer-video-settings.js';
import { resolveVideoDuration, videoDurationOptions } from './composer-video-duration.js';
import { samplingProfileLoras } from './composer-video-sampling.js';
import { videoDecodingSelection } from './composer-video-decoding.js';
import { CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, CHARACTER_STORED_REFERENCE_ROLES, characterIsDeleted, characterVersionView, characterVersionNeedsRepresentative } from './character-studio-state.js';

export const INFLUENCER_RECIPE_ID = 'fasth3-omni';
export const INFLUENCER_VOICE_MODES = Object.freeze(['none', 'speech', 'singing']);
export const INFLUENCER_AUDIO_MODES = Object.freeze(['silent', 'ambient', 'speech', 'singing']);
export const INFLUENCER_OUTPUT_FORMATS = Object.freeze(['mp4', 'webm', 'avi', 'webp']);
export const INFLUENCER_ASPECT_PRESETS = Object.freeze([
  Object.freeze({ id: 'portrait', width: 576, height: 1024 }),
  Object.freeze({ id: 'landscape', width: 1024, height: 576 }),
  Object.freeze({ id: 'square', width: 768, height: 768 }),
]);
// New short-video controls offer the native portrait preset; older works keep
// their authored dimensions and remain readable/compilable through the same owner.
export const INFLUENCER_PORTRAIT_PRESETS = Object.freeze(INFLUENCER_ASPECT_PRESETS.filter(item => item.id === 'portrait'));
export const INFLUENCER_PRESETS = [
  { id: 'talkWalk', icon: 'move-right', prompt: 'Walk naturally toward the camera as it tracks backward at the same pace, with a relaxed upright posture, natural steps and gentle arm movement.' },
  { id: 'pianoSong', icon: 'music', prompt: 'Sit naturally at a piano and play a short melody with both hands using distinct finger movements.' },
  { id: 'dance', icon: 'activity', prompt: 'Perform a short coordinated dance phrase: two clear side steps, a matching arm sequence, a small weight shift, then finish in a relaxed balanced pose.' },
  { id: 'challenge', icon: 'sparkles', prompt: 'Perform a short fitness challenge: take two controlled alternating steps, raise both arms in a coordinated phrase, lower them, and finish with a natural confident smile.' },
];

// Optional authoring examples, separate from the retained draft preset IDs.
// Choosing an example does not change voice delivery or supply spoken words.
export const INFLUENCER_ACTION_EXAMPLES = Object.freeze([
  ...INFLUENCER_PRESETS.map((item, index) => Object.freeze({
    id: ['walking', 'piano', 'dance', 'challenge'][index], prompt: item.prompt, presetId: item.id,
  })),
  ...[
    { id: 'greeting', prompt: 'Face the camera with a friendly expression, make eye contact, raise one hand in a small natural wave, then lower it and settle into a relaxed pose.' },
    { id: 'selfIntroduction', prompt: 'Face the camera as if introducing yourself, with a warm expression, a small nod and restrained conversational hand gestures. Keep the movements natural and leave any spoken words to the separately supplied dialogue.' },
    { id: 'dailyVlog', prompt: 'Capture a casual daily-vlog moment: walk a few relaxed steps through the scene, briefly notice something nearby, then turn back toward the camera with a natural smile.' },
    { id: 'productShowcase', prompt: 'Present an item held in one hand, bring it slightly closer to the camera, turn it once so its shape can be seen, then return to a comfortable pose without covering the face.' },
    { id: 'outfitCheck', prompt: 'Stand in a clear full-body view, take one small step back, make a gentle quarter turn to show the existing outfit, then face the camera again in a relaxed balanced pose.' },
    { id: 'humming', prompt: 'Pause in a relaxed posture and gently hum a short wordless tune, with subtle breathing and a small natural head movement. Do not add spoken words or lyrics.' },
  ].map(item => Object.freeze({ ...item, presetId: 'talkWalk' })),
]);

const fail = (code, message) => Object.assign(new Error(message), { code: `INFLUENCER_${code}` });
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,199}$/.test(value);
const bodyRole = role => CHARACTER_BODY_REFERENCE_ROLES.includes(role);
const roleNames = {
  portrait: 'close portrait and facial identity', front: 'front view', back: 'back view',
  fullbody: 'full-body front proportions', fullbodyBack: 'full-body back proportions',
  profileLeft: 'left facial profile', profileRight: 'right facial profile',
  bodyFront: 'front body proportions and skin details', bodyBack: 'back body proportions and skin details',
};
function text(value, maximum, name) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.length > maximum || value.includes('\0')) throw fail('INPUT_INVALID', `Use a bounded ${name}.`);
  return value.trim();
}
function presetFor(value) {
  const selected = INFLUENCER_PRESETS.find(item => item.id === (value || 'talkWalk'));
  if (!selected) throw fail('INPUT_INVALID', 'Choose an available action preset.');
  return selected;
}

const draftDefaults = () => ({ version: 1, name: '', characterId: '', referenceRole: 'portrait', includeBodyReferences: false,
  refImageSize: 'match', preset: 'talkWalk', location: '', action: '', dialogue: '', voiceMode: 'none', duration: '10',
  environmentId: '', recipeId: INFLUENCER_RECIPE_ID, width: 576, height: 1024, generateAudio: true,
  samplingProfileId: 'fasth3-omni-8step', seed: 0, random: false, steps: null, cfg: null, fps: null,
  decodingProfileId: 'standard', memoryMode: 'balanced', output: { format: 'mp4', folder: '', embedWorkflow: true }, promptOverride: '',
  wardrobe: '', locationAssetId: '', timeOfDay: '', lighting: '', shotSize: 'medium', endShotSize: '', cameraAngle: 'eye-level', cameraMotion: 'static', showSafeArea: true, timeline: [] });
const plain = value => Boolean(value && typeof value === 'object' && !Array.isArray(value));

/** Presentation derived from retained fields, never an automatic draft rewrite. */
export function influencerAudioMode(draft = {}) {
  if (draft?.generateAudio === false) return 'silent';
  const voice = INFLUENCER_VOICE_MODES.includes(draft?.voiceMode) ? draft.voiceMode
    : typeof draft?.dialogue === 'string' && draft.dialogue.trim() ? draft.preset === 'pianoSong' ? 'singing' : 'speech' : 'none';
  return voice === 'none' ? 'ambient' : voice;
}

/** One explicit sound choice updates the existing contract and keeps unused words. */
export function applyInfluencerAudioMode(draft, mode) {
  if (!plain(draft) || !INFLUENCER_AUDIO_MODES.includes(mode)) throw fail('INPUT_INVALID', 'Choose silence, scene sound, speech or singing.');
  return { ...draft, generateAudio: mode !== 'silent', voiceMode: mode === 'silent' || mode === 'ambient' ? 'none' : mode };
}
const outputFolder = value => typeof value === 'string' && value.length <= 180 && !/[\\\0<>:"|?*%]/.test(value)
  && !value.startsWith('/') && !value.split('/').some(part => part === '.' || part === '..' || /[. ]$/.test(part) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part));
function numeric(value, { integer = false, min = 0, max = Number.MAX_SAFE_INTEGER } = {}) {
  return typeof value === 'number' && Number.isFinite(value) && (!integer || Number.isSafeInteger(value)) && value >= min && value <= max;
}

/** Pure draft migration. Missing legacy random retains the original fixed-seed behavior. */
export function normalizeInfluencerDraft(value) {
  if (!plain(value) || value.version !== 1) throw fail('INPUT_INVALID', 'Use a version 1 AI Influencer draft.');
  const next = draftDefaults();
  // Missing model/profile fields in saved version-1 works belong to the old
  // Ref2VA defaults. Reading history must never turn them into FastH3 work.
  if (value.recipeId === undefined) next.recipeId = 'minimax-h3-ref2va';
  if (value.samplingProfileId === undefined && value.recipeId !== INFLUENCER_RECIPE_ID) next.samplingProfileId = 'base';
  const fields = { name: 160, characterId: 200, referenceRole: 100, refImageSize: 20, preset: 100,
    location: 2000, action: 2000, dialogue: 2000, duration: 40, environmentId: 200, recipeId: 200,
    samplingProfileId: 200, decodingProfileId: 200, memoryMode: 30, promptOverride: 16000,
    wardrobe: 1000, locationAssetId: 200 };
  for (const [key, maximum] of Object.entries(fields)) if (value[key] !== undefined) {
    if (typeof value[key] !== 'string' || value[key].length > maximum || value[key].includes('\0')) throw fail('INPUT_INVALID', 'Invalid scene field: ' + key + '.');
    next[key] = value[key];
  }
  for (const key of ['includeBodyReferences', 'generateAudio', 'random', 'showSafeArea']) if (value[key] !== undefined) {
    if (typeof value[key] !== 'boolean') throw fail('INPUT_INVALID', 'Invalid scene option: ' + key + '.');
    next[key] = value[key];
  }
  const choices = { timeOfDay: ['', 'morning', 'day', 'sunset', 'night'], lighting: ['', 'window', 'studio', 'soft', 'natural'],
    shotSize: ['closeup', 'bust', 'medium', 'full'], endShotSize: ['', 'closeup', 'bust', 'medium', 'full'],
    cameraAngle: ['eye-level', 'high-angle', 'low-angle', 'profile45'], cameraMotion: ['static', 'push-in', 'pull-back', 'sideways', 'handheld'] };
  for (const [key, allowed] of Object.entries(choices)) if (value[key] !== undefined) {
    if (!allowed.includes(value[key])) throw fail('INPUT_INVALID', 'Invalid framing option: ' + key + '.');
    next[key] = value[key];
  }
  if (value.locationAssetId && !identifier(value.locationAssetId)) throw fail('INPUT_INVALID', 'Choose a location image asset.');
  if (value.timeline !== undefined) {
    if (!Array.isArray(value.timeline) || value.timeline.length > 64) throw fail('INPUT_INVALID', 'Use up to 64 timed segments per cut.');
    const seen = new Set();
    next.timeline = value.timeline.map(row => {
      if (!plain(row) || !identifier(row.id) || seen.has(row.id) || !['action', 'dialogue', 'camera', 'sound'].includes(row.track)
        || !numeric(row.start, { max: 600 }) || !numeric(row.end, { max: 600 }) || row.end <= row.start
        || typeof row.text !== 'string' || row.text.length > 2000 || row.text.includes('\0')) throw fail('INPUT_INVALID', 'Use unique timed segments with valid start and end times.');
      seen.add(row.id); return { id: row.id, track: row.track, start: row.start, end: row.end, text: row.text };
    });
  }
  if (value.cutPlan !== undefined) {
    const plan = value.cutPlan;
    if (!plain(plan) || plan.version !== 1 || !identifier(plan.activeCutId) || !Array.isArray(plan.items) || !plan.items.length || plan.items.length > 32) throw fail('INPUT_INVALID', 'Use a cut plan with up to 32 cuts.');
    const seen = new Set();
    const items = plan.items.map(row => {
      if (!plain(row) || !identifier(row.id) || seen.has(row.id) || typeof row.title !== 'string' || row.title.length > 160
        || !plain(row.draft) || row.draft.cutPlan !== undefined || !plain(row.trim)
        || !numeric(row.trim.start, { max: 600 }) || row.trim.end !== null && (!numeric(row.trim.end, { max: 600 }) || row.trim.end <= row.trim.start)
        || row.retiredAt !== undefined && (typeof row.retiredAt !== 'string' || !Number.isFinite(Date.parse(row.retiredAt)))) throw fail('INPUT_INVALID', 'Check the saved cut plan.');
      seen.add(row.id);
      return { id: row.id, title: row.title, draft: normalizeInfluencerDraft(row.draft), trim: { ...row.trim }, ...(row.retiredAt ? { retiredAt: row.retiredAt } : {}) };
    });
    if (!items.some(row => row.id === plan.activeCutId && !row.retiredAt)) throw fail('INPUT_INVALID', 'Choose an active cut.');
    next.cutPlan = { version: 1, activeCutId: plan.activeCutId, items };
  }
  if (value.voiceMode === undefined) next.voiceMode = next.dialogue.trim() ? next.preset === 'pianoSong' ? 'singing' : 'speech' : 'none';
  else if (INFLUENCER_VOICE_MODES.includes(value.voiceMode)) next.voiceMode = value.voiceMode;
  else throw fail('INPUT_INVALID', 'Choose no voice, speech or singing.');
  for (const key of ['width', 'height', 'seed']) if (value[key] !== undefined) {
    if (!numeric(value[key], { integer: true, min: key === 'seed' ? 0 : 32, max: key === 'seed' ? Number.MAX_SAFE_INTEGER : 8192 })) throw fail('INPUT_INVALID', 'Invalid scene number: ' + key + '.');
    next[key] = value[key];
  }
  for (const key of ['steps', 'cfg', 'fps']) if (value[key] !== undefined && value[key] !== null) {
    if (!numeric(value[key], { integer: key !== 'cfg', min: key === 'cfg' ? 0 : 1, max: key === 'steps' ? 1000 : key === 'fps' ? 240 : 100 })) throw fail('INPUT_INVALID', 'Invalid scene number: ' + key + '.');
    next[key] = value[key];
  }
  if (value.output !== undefined) {
    if (!plain(value.output) || Object.keys(value.output).some(key => !['format', 'folder', 'embedWorkflow'].includes(key))) throw fail('INPUT_INVALID', 'Use supported video output fields.');
    if (value.output.format !== undefined) {
      if (!INFLUENCER_OUTPUT_FORMATS.includes(value.output.format)) throw fail('INPUT_INVALID', 'Choose a supported video format.');
      next.output.format = value.output.format;
    }
    if (value.output.folder !== undefined) {
      if (!outputFolder(value.output.folder)) throw fail('INPUT_INVALID', 'Choose a relative folder inside the Video output root.');
      next.output.folder = value.output.folder;
    }
    if (value.output.embedWorkflow !== undefined) {
      if (typeof value.output.embedWorkflow !== 'boolean') throw fail('INPUT_INVALID', 'Choose whether to include workflow metadata.');
      next.output.embedWorkflow = value.output.embedWorkflow;
    }
  }
  // Old preview-only selection values remain readable; actual generation uses
  // only the nine active roles selected below and never revives retired angles.
  if (!INFLUENCER_PRESETS.some(item => item.id === next.preset) || !CHARACTER_STORED_REFERENCE_ROLES.includes(next.referenceRole)
    || !['match', 'max'].includes(next.refImageSize) || !['balanced', 'conservative'].includes(next.memoryMode)
    || ['characterId', 'environmentId', 'recipeId', 'samplingProfileId', 'decodingProfileId'].some(key => next[key] && !identifier(next[key]))
    || !/^\d+(?:\.\d+)?$/.test(next.duration) || !(Number(next.duration) > 0 && Number(next.duration) <= 120)) throw fail('INPUT_INVALID', 'Check the scene settings and requested duration.');
  return next;
}

/** New works randomize through the existing Video owner; reads never generate a seed. */
export function createInfluencerDraft(overrides = {}) {
  if (!plain(overrides) || overrides.output !== undefined && !plain(overrides.output)) throw fail('INPUT_INVALID', 'Use scene draft fields and supported output options.');
  const defaults = draftDefaults();
  return normalizeInfluencerDraft({ ...defaults, random: true, ...overrides,
    ...(overrides.voiceMode === undefined && overrides.dialogue !== undefined ? { voiceMode: undefined } : {}),
    output: { ...defaults.output, ...overrides.output } });
}

/** Live duration bounds, with unsupported suggestions omitted and authored values retained. */
export function influencerDurationOptions(recipe, draft = {}) {
  const fps = draft.fps ?? recipe?.defaults?.fps;
  const result = videoDurationOptions(recipe, { fps, requestedSeconds: Number(draft.duration ?? '10'), generateAudio: draft.generateAudio !== false });
  const candidates = [5, 8, 10, ...(result.valid ? [Number(result.minSeconds.toFixed(2)), Number(result.maxSeconds.toFixed(2))] : [])];
  const options = [...new Set(candidates)].sort((a, b) => a - b).flatMap(seconds => {
    const duration = resolveVideoDuration(recipe, seconds, fps, { generateAudio: draft.generateAudio !== false });
    return duration.valid ? [{ value: String(seconds), seconds, actualSeconds: duration.seconds, frames: duration.frames, valid: true }] : [];
  });
  return { ...result, options };
}

/** Approval is mandatory, including for the selected canonical face. Legacy angles stay in the character store only. */
export function selectInfluencerReferences(character, { includeBodyReferences = false, characters = [] } = {}) {
  character = characterVersionView(character, characters);
  if (characterIsDeleted(character) || !character?.canonicalId || characterVersionNeedsRepresentative(character) || !character.candidates?.some(row => row.assetId === character.canonicalId)) return [];
  const roles = [...CHARACTER_BASE_REFERENCE_ROLES, ...(includeBodyReferences === true ? CHARACTER_BODY_REFERENCE_ROLES : [])];
  const seen = new Set();
  return roles.flatMap(role => {
    const row = character.references?.[role];
    const belongs = row?.canonicalId === character.canonicalId
      || ['portrait', 'front'].includes(role) && row?.assetId === character.canonicalId && !row.canonicalId;
    if (row?.approved !== true || !identifier(row.assetId) || !belongs || seen.has(row.assetId)) return [];
    seen.add(row.assetId);
    return [{ ...row, role }];
  });
}

function promptReferences(references, includeBodyReferences) {
  if (!Array.isArray(references)) throw fail('INPUT_INVALID', 'Use the selected approved character references.');
  const rows = references.filter(row => row?.role === 'location' || row?.approved === true && (!bodyRole(row.role) || includeBodyReferences === true));
  if (rows.length > 9 || rows.filter(row => row.role === 'location').length > 1 || rows.some(row => ![...CHARACTER_BASE_REFERENCE_ROLES, ...CHARACTER_BODY_REFERENCE_ROLES, 'location'].includes(row?.role))) throw fail('INPUT_INVALID', 'Use up to nine references in total, including the optional location image.');
  return rows;
}

/** H3 reference-image prompt. Picture numbering follows exactly the native referenceSourceIds order. */
export function buildInfluencerPrompt({ preset, action, location, dialogue, voiceMode, generateAudio = true, width = 576, height = 1024, duration = '10', includeBodyReferences = false, promptOverride,
  wardrobe = '', timeOfDay = '', lighting = '', shotSize = '', endShotSize = '', cameraAngle = '', cameraMotion = '', timeline = [] } = {}, references = []) {
  const selected = presetFor(preset);let movement = text(action, 4000, 'action') || selected.prompt;
  const place = text(location, 1000, 'location'), line = text(dialogue, 3000, 'dialogue');
  const rows = promptReferences(references, includeBodyReferences), seconds = Number(duration);
  if (!(Number.isFinite(seconds) && seconds > 0 && seconds <= 120)) throw fail('DURATION_UNSUPPORTED', 'Use a positive requested duration within the live recipe bounds.');
  const delivery = voiceMode ?? (line ? selected.id === 'pianoSong' ? 'singing' : 'speech' : 'none');
  if (!INFLUENCER_VOICE_MODES.includes(delivery)) throw fail('INPUT_INVALID', 'Choose no voice, speech or singing.');
  if (generateAudio === false && delivery !== 'none' && line) throw fail('VOICE_AUDIO_REQUIRED', 'Enable scene sound to speak or sing the supplied words.');
  const events = normalizeInfluencerDraft({ version: 1, timeline }).timeline || [];
  if (!text(action, 4000, 'action') && events.some(row => row.track === 'action' && row.text.trim())) movement = 'Perform the ordered action in cut_timeline once, without restarting the whole sequence at a time boundary.';
  if (events.some(row => row.end > seconds)) throw fail('TIMELINE_RANGE', 'A timed segment extends past this cut. Adjust its end time or increase the cut duration.');
  const spoken = events.filter(row => row.track === 'dialogue' && row.text.trim());
  if (spoken.length && (generateAudio === false || delivery === 'none')) throw fail('VOICE_AUDIO_REQUIRED', 'Choose speech or singing for timed dialogue.');
  if (generateAudio === false && events.some(row => row.track === 'sound' && row.text.trim())) throw fail('VOICE_AUDIO_REQUIRED', 'Enable scene sound for timed sounds.');
  const timed = events.filter(row => row.text.trim()).sort((a, b) => a.start - b.start || a.end - b.end).map(row => {
    const content = row.track === 'dialogue' ? `<Subject 1> ${delivery === 'singing' ? 'sings' : 'speaks'} these exact words: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(row.text) ? 'Korean' : 'English'}] ${row.text.trim()}</d>` : row.text.trim();
    return `[${row.start.toFixed(2)}-${row.end.toFixed(2)} seconds · ${row.track}] ${content}`;
  }).join('\n');
  const timing = timed ? '\n\ncut_timeline:\nFollow these ordered events within the same continuous shot. Times are relative to this cut; do not repeat the whole action at each time boundary. Only words inside <d> are dialogue; all other text is production direction.\n' + timed : '';
  const override = text(promptOverride, 16000, 'complete prompt');
  if (override) return override + timing;
  if (!numeric(width, { integer: true, min: 1, max: 8192 }) || !numeric(height, { integer: true, min: 1, max: 8192 })) throw fail('INPUT_INVALID', 'Use valid output dimensions.');
  const gcd = (left, right) => right ? gcd(right, left % right) : left;
  const divisor = gcd(width, height), ratio = `${width / divisor}:${height / divisor}`;
  const aspect = width === height ? 'square 1:1' : `${width > height ? 'landscape' : 'vertical'} ${ratio}`;
  const identity = rows.length ? rows.map((row, index) => row.role === 'location' ? `<Picture ${index + 1}> is a reference for the location, objects and atmosphere only. Do not copy a person from it or use it as facial identity.` : `<Picture ${index + 1}> shows this same person: ${roleNames[row.role]}.${bodyRole(row.role) ? ' Use this image for body shape and skin, not scene clothing.' : ''}`).join(' ') : 'Choose approved references of one character before creating the video work.';
  const speech = !spoken.length && line && delivery !== 'none' ? delivery === 'singing'
    ? `<Subject 1> (S1) sings these exact original lyrics${selected.id === 'pianoSong' ? ' while playing' : ''}: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The singing voice comes from the visible character.`
    : `<Subject 1> (S1) speaks this exact line naturally: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The speaking voice comes from the visible character.` : '';
  const clothing = text(wardrobe, 1000, 'wardrobe') ? 'Scene clothing: ' + wardrobe.trim() + '. Keep this outfit consistent throughout this cut.' : 'Follow any scene clothing described below. Where no clothing change is specified, use the clothing in the approved clothed references.';
  const framingNames = { closeup: 'face close-up', bust: 'upper-body shot', medium: 'medium shot', full: 'full-body shot' };
  const filming = [shotSize && `Start framing: ${framingNames[shotSize] || shotSize}.`, endShotSize && `End framing: ${framingNames[endShotSize] || endShotSize}.`, cameraAngle && `Camera angle: ${cameraAngle}.`, cameraMotion && `Camera movement: ${cameraMotion}.`, timeOfDay && `Time of day: ${timeOfDay}.`, lighting && `Lighting: ${lighting}.`].filter(Boolean).join(' ');
  const bodyScope = rows.some(row => bodyRole(row.role)) ? 'The body reference images define anatomy, proportions and natural skin only. They do not specify an unclothed scene; use the scene clothing.' : '';
  return [
    'subject_definitions:\n<Subject 1> is the same adult character in every selected reference image. ' + identity + ' Preserve the facial identity, apparent age, eyes, nose, lips, jaw, hairstyle, hair color, skin details and coherent body proportions. These are identity references, not a required first frame.',
    `summary:\n[reference generation] Create one continuous ${seconds}-second ${aspect} scene featuring only <Subject 1>. ${movement}`,
    'retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same character throughout the action. ' + clothing + (bodyScope ? ' ' + bodyScope : ''),
    'detailed_description:\n[Shot 1] ' + (place ? `Location and atmosphere: ${place}. ` : 'Use one coherent setting suited to the action. ') + movement + ' ' + clothing + ' ' + filming + ' Keep the face recognizable through movement, natural physical contact, coherent hands and stable object geometry. Use a clear composition matching the requested aspect ratio with enough space for the described action. Keep one continuous take, without cuts, identity changes, added people, captions, watermark or logo.' + (speech ? '\n' + speech : ''),
    'overall_soundscape:\n' + (generateAudio === false ? 'N/A. Silent output.' : speech || spoken.length ? 'Coherent diegetic sound from the visible action and character. No additional narrator or unrelated voiceover.' : 'Natural ambience and sound from the visible action, including explicitly requested nonverbal vocal sounds. Do not add spoken dialogue, sung lyrics or unrelated voiceover.'),
    'non_diegetic_music:\nN/A',
  ].join('\n\n') + timing;
}

function supportsDimension(range, value) {
  return range && [range.min, range.max, range.step].every(Number.isSafeInteger) && range.step > 0
    && value >= range.min && value <= range.max && value % range.step === 0;
}

/** Compile one exact scene through the selected FastH3 reference recipe. */
export function buildInfluencerSettings(recipe, draft = {}, referenceSourceIds, references = []) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw fail('INPUT_INVALID', 'Use the current influencer scene settings.');
  const normalized = normalizeInfluencerDraft({ ...draft, version: draft.version ?? 1 });
  if (normalized.recipeId === 'minimax-h3-ref2va') throw fail('RECIPE_RETIRED', 'This saved work uses retired H3 Ref2VA. Select FastH3 Omni explicitly before generating another take.');
  if (recipe?.available !== true || recipe.id !== INFLUENCER_RECIPE_ID || normalized.recipeId !== recipe.id) throw fail('RECIPE_UNAVAILABLE', 'Choose the available FastH3 Omni reference video model.');
  if (!recipe.modes?.includes('reference')) throw fail('REFERENCE_MODE_UNSUPPORTED', 'This model must support multiple reference images.');
  const rows = promptReferences(references, normalized.includeBodyReferences);
  if (!Array.isArray(referenceSourceIds) || referenceSourceIds.length < 1 || referenceSourceIds.length > 9
    || referenceSourceIds.some(value => !identifier(value)) || new Set(referenceSourceIds).size !== referenceSourceIds.length
    || rows.length !== referenceSourceIds.length || rows.length !== references.length) throw fail('SOURCE_REQUIRED', 'Prepare the ordered approved character references in the video source store.');
  const { width, height, generateAudio } = normalized, limits = recipe.limits;
  if (!supportsDimension(limits?.width, width) || !supportsDimension(limits?.height, height)
    || limits?.maxPixels !== undefined && (!Number.isSafeInteger(limits.maxPixels) || width * height > limits.maxPixels)) throw fail('PORTRAIT_UNSUPPORTED', 'This model does not support the requested output dimensions.');
  if (generateAudio && recipe.audioSupport?.available !== true) throw fail('AUDIO_UNAVAILABLE', 'This action needs native audio, which is unavailable for the selected model.');
  const settings = restoreVideoDraft(recipe.defaults, recipe);
  settings.recipeId = INFLUENCER_RECIPE_ID;
  settings.mode = 'reference';
  settings.sourceId = '';
  settings.lastSourceId = '';
  settings.referenceSourceIds = [...referenceSourceIds];
  settings.refImageSize = normalized.refImageSize;
  delete settings.guideSourceId;
  settings.width = width;
  settings.height = height;
  settings.prompt = buildInfluencerPrompt(normalized, rows);
  settings.generateAudio = generateAudio;
  if (generateAudio && (!settings.models.audioVae || !recipe.models?.audioVaes?.includes(settings.models.audioVae))) throw fail('AUDIO_MODEL_REQUIRED', 'Select the compatible native audio VAE in the video model defaults.');
  const profileId = normalized.samplingProfileId, profiles = recipe.samplingProfiles || [], profile = profiles.find(row => row.id === profileId);
  if ((!profile && (profiles.length || profileId !== 'base')) || profile?.available === false || profile?.loraRequired && !profile.matchingLoras?.length) throw fail('SAMPLING_UNAVAILABLE', 'Choose an installed sampling profile from this recipe.');
  if (profile?.supportedModelBasename && String(settings.models.primary).replaceAll('\\', '/').split('/').at(-1).toLowerCase() !== profile.supportedModelBasename.toLowerCase()) throw fail('SAMPLING_UNAVAILABLE', 'The selected sampling profile requires its matching video model.');
  settings.samplingProfileId = profileId;
  settings.loras = samplingProfileLoras(recipe, settings.loras, profileId);
  settings.steps = normalized.steps ?? profile?.steps ?? settings.steps;
  if (profile?.fixedSteps && settings.steps !== profile.steps || !numeric(settings.steps, { integer: true, min: limits?.steps?.min ?? 1, max: limits?.steps?.max ?? 1000 })) throw fail('SAMPLING_UNAVAILABLE', 'Use the step count supported by this sampling profile.');
  const cfg = normalized.cfg ?? settings.cfg;
  if (normalized.cfg !== null && recipe.supportsCfg === false && cfg !== recipe.defaults?.cfg || !numeric(cfg, { min: limits?.cfg?.min ?? 0, max: limits?.cfg?.max ?? 100 })) throw fail('INPUT_INVALID', 'Use the fixed guidance setting required by this video recipe.');
  settings.cfg = cfg;
  settings.seed = normalized.seed; settings.memoryMode = normalized.memoryMode; settings.output = { ...normalized.output };
  settings.decodingProfileId = normalized.decodingProfileId;
  const decoding = videoDecodingSelection(recipe, settings);
  if (!decoding.supported || decoding.missing || decoding.profile?.available === false) throw fail('DECODING_UNAVAILABLE', 'Choose an installed video decoder from this recipe.');
  const seconds = Number(normalized.duration), fps = normalized.fps ?? recipe.defaults?.fps;
  if (!Number.isSafeInteger(fps) || fps <= 0 || normalized.fps !== null && fps !== recipe.defaults?.fps) throw fail('DURATION_UNSUPPORTED', 'Use the frame rate required by this video recipe.');
  const duration = resolveVideoDuration(recipe, seconds, fps, { generateAudio });
  if (!duration.valid) throw fail('DURATION_UNSUPPORTED', 'The requested duration is outside this model and audio mode frame bounds.');
  settings.fps = fps;
  settings.frames = duration.frames;
  return settings;
}
