import { restoreVideoDraft } from './composer-video-settings.js';
import { resolveVideoDuration } from './composer-video-duration.js';
import { CHARACTER_BASE_REFERENCE_ROLES, CHARACTER_BODY_REFERENCE_ROLES, characterIsDeleted } from './character-studio-state.js';

export const INFLUENCER_RECIPE_ID = 'minimax-h3-ref2va';
export const INFLUENCER_PRESETS = [
  { id: 'talkWalk', icon: 'move-right', prompt: 'Walk naturally toward the camera as it tracks backward at the same pace, with a relaxed upright posture, natural steps and gentle arm movement.' },
  { id: 'pianoSong', icon: 'music', prompt: 'Sit naturally at a piano, play the keys with both hands using distinct finger movements, and sing a short original melody while continuing to play.' },
  { id: 'dance', icon: 'activity', prompt: 'Perform a short coordinated dance phrase: two clear side steps, a matching arm sequence, a small weight shift, then finish in a relaxed balanced pose.' },
  { id: 'challenge', icon: 'sparkles', prompt: 'Perform a short fitness challenge: take two controlled alternating steps, raise both arms in a coordinated phrase, lower them, and finish with a natural confident smile.' },
];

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

/** Approval is mandatory, including for the selected canonical face. Legacy angles stay in the character store only. */
export function selectInfluencerReferences(character, { includeBodyReferences = false } = {}) {
  if (characterIsDeleted(character) || !character?.canonicalId || !character.candidates?.some(row => row.assetId === character.canonicalId)) return [];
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
  const rows = references.filter(row => row?.approved === true && (!bodyRole(row.role) || includeBodyReferences === true));
  if (rows.length > 9 || rows.some(row => ![...CHARACTER_BASE_REFERENCE_ROLES, ...CHARACTER_BODY_REFERENCE_ROLES].includes(row?.role))) throw fail('INPUT_INVALID', 'Use up to nine approved primary character references.');
  return rows;
}

/** H3 reference-image prompt. Picture numbering follows exactly the native referenceSourceIds order. */
export function buildInfluencerPrompt({ preset, action, location, dialogue, duration = '10', includeBodyReferences = false } = {}, references = []) {
  const selected = presetFor(preset), movement = text(action, 4000, 'action') || selected.prompt;
  const place = text(location, 1000, 'location'), line = text(dialogue, 3000, 'dialogue');
  const rows = promptReferences(references, includeBodyReferences), seconds = Number(duration);
  if (![5, 8, 10].includes(seconds)) throw fail('DURATION_UNSUPPORTED', 'Choose a supported 5, 8 or 10 second duration.');
  const identity = rows.length ? rows.map((row, index) => `<Picture ${index + 1}> shows this same person: ${roleNames[row.role]}.${bodyRole(row.role) ? ' Use this image for body shape and skin, not scene clothing.' : ''}`).join(' ') : 'Choose approved references of one character before creating the video work.';
  const speech = line ? selected.id === 'pianoSong'
    ? `<Subject 1> (S1) sings these exact original lyrics while playing: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The singing voice comes from the visible character.`
    : `<Subject 1> (S1) speaks this exact line naturally: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The speaking voice comes from the visible character.` : '';
  const clothing = 'Follow any scene clothing described below. Where no clothing change is specified, use the clothing in the approved clothed references.';
  const bodyScope = rows.some(row => bodyRole(row.role)) ? 'The body reference images define anatomy, proportions and natural skin only. They do not specify an unclothed scene; use the scene clothing.' : '';
  return [
    'subject_definitions:\n<Subject 1> is the same adult character in every selected reference image. ' + identity + ' Preserve the facial identity, apparent age, eyes, nose, lips, jaw, hairstyle, hair color, skin details and coherent body proportions. These are identity references, not a required first frame.',
    `summary:\n[reference generation] Create one continuous ${seconds}-second vertical 9:16 scene featuring only <Subject 1>. ${movement}`,
    'retention_analysis:\n<Subject 1> (appears in [Shot 1]): fully_preserved - retain the same character throughout the action. ' + clothing + (bodyScope ? ' ' + bodyScope : ''),
    'detailed_description:\n[Shot 1] ' + (place ? `Location and atmosphere: ${place}. ` : 'Use one coherent setting suited to the action. ') + movement + ' ' + clothing + ' Keep the face recognizable through movement, natural physical contact, coherent hands and stable object geometry. Use a clear portrait composition with enough space for the described action. Keep one continuous take, without cuts, identity changes, added people, captions, watermark or logo.' + (speech ? '\n' + speech : ''),
    'overall_soundscape:\n' + (line || selected.id === 'pianoSong' ? 'Coherent diegetic sound from the visible action and character. No additional narrator or unrelated voiceover.' : 'Natural ambience and sound from the visible action.'),
    'non_diegetic_music:\nN/A',
  ].join('\n\n');
}

function supportsDimension(range, value) {
  return range && [range.min, range.max, range.step].every(Number.isSafeInteger) && range.step > 0
    && value >= range.min && value <= range.max && value % range.step === 0;
}

/** Only the existing H3 Ref2VA multi-reference owner accepts this draft. Output stays 9:16. */
export function buildInfluencerSettings(recipe, draft = {}, referenceSourceIds, references = []) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw fail('INPUT_INVALID', 'Use the current influencer scene settings.');
  if (recipe?.available !== true || recipe.id !== INFLUENCER_RECIPE_ID) throw fail('RECIPE_UNAVAILABLE', 'Choose the available H3 Ref2VA reference video model.');
  if (!recipe.modes?.includes('reference')) throw fail('REFERENCE_MODE_UNSUPPORTED', 'This model must support multiple reference images.');
  const rows = promptReferences(references, draft.includeBodyReferences);
  if (!Array.isArray(referenceSourceIds) || referenceSourceIds.length < 1 || referenceSourceIds.length > 9
    || referenceSourceIds.some(value => !identifier(value)) || new Set(referenceSourceIds).size !== referenceSourceIds.length
    || rows.length !== referenceSourceIds.length || rows.length !== references.length) throw fail('SOURCE_REQUIRED', 'Prepare the ordered approved character references in the video source store.');
  const width = 576, height = 1024, limits = recipe.limits;
  if (!supportsDimension(limits?.width, width) || !supportsDimension(limits?.height, height)
    || limits?.maxPixels !== undefined && (!Number.isSafeInteger(limits.maxPixels) || width * height > limits.maxPixels)) throw fail('PORTRAIT_UNSUPPORTED', 'This model does not support the required 576 by 1024 portrait output.');
  const selected = presetFor(draft.preset), dialogue = text(draft.dialogue, 3000, 'dialogue');
  const audioRequested = Boolean(dialogue) || selected.id === 'pianoSong' || draft.voice === true || typeof draft.voice === 'string' && Boolean(draft.voice.trim());
  if (audioRequested && recipe.audioSupport?.available !== true) throw fail('AUDIO_UNAVAILABLE', 'This action needs native audio, which is unavailable for the selected model.');
  const settings = restoreVideoDraft(recipe.defaults, recipe);
  settings.recipeId = INFLUENCER_RECIPE_ID;
  settings.mode = 'reference';
  settings.sourceId = '';
  settings.lastSourceId = '';
  settings.referenceSourceIds = [...referenceSourceIds];
  if (draft.refImageSize !== undefined && !['match', 'max'].includes(draft.refImageSize)) throw fail('INPUT_INVALID', 'Choose a supported reference image resize policy.');
  settings.refImageSize = draft.refImageSize || 'match';
  delete settings.guideSourceId;
  settings.width = width;
  settings.height = height;
  settings.prompt = buildInfluencerPrompt(draft, rows);
  settings.generateAudio = audioRequested;
  if (audioRequested && (!settings.models.audioVae || !recipe.models?.audioVaes?.includes(settings.models.audioVae))) throw fail('AUDIO_MODEL_REQUIRED', 'Select the compatible native audio VAE in the video model defaults.');
  const seconds = Number(draft.duration ?? 10), fps = recipe.defaults?.fps;
  if (![5, 8, 10].includes(seconds) || !Number.isSafeInteger(fps) || fps <= 0) throw fail('DURATION_UNSUPPORTED', 'Choose a supported 5, 8 or 10 second duration and catalog frame rate.');
  const duration = resolveVideoDuration(recipe, seconds, fps, { generateAudio: audioRequested });
  if (!duration.valid) throw fail('DURATION_UNSUPPORTED', 'The requested duration is outside this model and audio mode frame bounds.');
  settings.fps = fps;
  settings.frames = duration.frames;
  return settings;
}
