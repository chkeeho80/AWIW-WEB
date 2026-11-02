import { restoreVideoDraft } from './composer-video-settings.js';
import { resolveVideoDuration } from './composer-video-duration.js';

export const INFLUENCER_PRESETS = [
  { id: 'talkWalk', icon: 'move-right', prompt: 'Walk naturally toward the camera as it tracks backward at the same pace, with a relaxed upright posture, natural steps and gentle arm movement.' },
  { id: 'pianoSong', icon: 'music', prompt: 'Sit naturally at a piano, play the keys with both hands using distinct finger movements, and sing a short original melody while continuing to play.' },
  { id: 'dance', icon: 'activity', prompt: 'Perform a short coordinated dance phrase: two clear side steps, a matching arm sequence, a small weight shift, then finish in a relaxed balanced pose.' },
  { id: 'challenge', icon: 'sparkles', prompt: 'Perform a short fitness challenge: take two controlled alternating steps, raise both arms in a coordinated phrase, lower them, and finish with a natural confident smile.' },
];

const fail = (code, message) => Object.assign(new Error(message), { code: `INFLUENCER_${code}` });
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

/** Prompt data only; the source remains a starting frame rather than a trained identity. */
export function buildInfluencerPrompt({ preset, action, location, dialogue } = {}) {
  const selected = presetFor(preset), movement = text(action, 4000, 'action') || selected.prompt;
  const place = text(location, 1000, 'location'), line = text(dialogue, 3000, 'dialogue');
  const speech = line ? selected.id === 'pianoSong'
    ? `The depicted character (S1) sings these exact original lyrics while playing: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The singing voice comes from the visible character.`
    : `The depicted character (S1) speaks this exact line naturally: <d>[${/[\uac00-\ud7af\u1100-\u11ff]/u.test(line) ? 'Korean' : 'English'}] ${line}</d>. The speaking voice comes from the visible character.` : '';
  return [
    'One continuous vertical 9:16 short video with the exact same person as the source image. Preserve the source facial identity, apparent age, eye color, nose, lips, jaw, skin details, hairstyle, hair color, body proportions and clothing throughout the entire clip.',
    `Action: ${movement}`,
    place ? `Location: ${place}.` : 'Keep a coherent setting consistent with the starting image.',
    'Keep the face recognizable during movement, with consistent anatomy, natural physical contact and stable object geometry. Use smooth camera movement and a clear portrait composition. One continuous take, no cuts, no identity change, no added people, captions, watermark or logo.',
    speech,
    line || selected.id === 'pianoSong' ? 'Use coherent diegetic sound from the depicted action and character, with no additional narrator or unrelated voiceover.' : '',
  ].filter(Boolean).join('\n\n');
}

function supportsDimension(range, value) {
  return range && [range.min, range.max, range.step].every(Number.isSafeInteger) && range.step > 0
    && value >= range.min && value <= range.max && value % range.step === 0;
}

/** Build one existing Image-to-Video draft from catalog defaults. Never changes portrait aspect to fit. */
export function buildInfluencerSettings(recipe, draft = {}, sourceId) {
  if (!draft || typeof draft !== 'object' || Array.isArray(draft)) throw fail('INPUT_INVALID', 'Use the current influencer scene settings.');
  if (recipe?.available !== true || typeof recipe.id !== 'string') throw fail('RECIPE_UNAVAILABLE', 'Choose an available video model.');
  if (!recipe.modes?.includes('image')) throw fail('IMAGE_MODE_UNSUPPORTED', 'This video model does not accept a starting image.');
  if (typeof sourceId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(sourceId)) throw fail('SOURCE_REQUIRED', 'Prepare the selected character in the existing video source store.');
  const width = 576, height = 1024, limits = recipe.limits;
  if (!supportsDimension(limits?.width, width) || !supportsDimension(limits?.height, height)
    || limits?.maxPixels !== undefined && (!Number.isSafeInteger(limits.maxPixels) || width * height > limits.maxPixels)) throw fail('PORTRAIT_UNSUPPORTED', 'This model does not support the required 576 by 1024 portrait canvas.');
  const selected = presetFor(draft.preset), dialogue = text(draft.dialogue, 3000, 'dialogue');
  const audioRequested = Boolean(dialogue) || selected.id === 'pianoSong' || draft.voice === true || typeof draft.voice === 'string' && Boolean(draft.voice.trim());
  if (audioRequested && recipe.audioSupport?.available !== true) throw fail('AUDIO_UNAVAILABLE', 'This action needs native audio, which is unavailable for the selected model.');
  const settings = restoreVideoDraft(recipe.defaults, recipe);
  settings.recipeId = recipe.id;
  settings.mode = 'image';
  settings.sourceId = sourceId;
  settings.lastSourceId = '';
  delete settings.referenceSourceIds;
  delete settings.refImageSize;
  delete settings.guideSourceId;
  settings.width = width;
  settings.height = height;
  settings.prompt = buildInfluencerPrompt(draft);
  settings.generateAudio = audioRequested;
  if (audioRequested && (!settings.models.audioVae || !recipe.models?.audioVaes?.includes(settings.models.audioVae))) throw fail('AUDIO_MODEL_REQUIRED', 'Select a compatible native audio VAE in the video model defaults.');
  const seconds = Number(draft.duration ?? 8), fps = recipe.defaults?.fps;
  if (![5, 8, 10].includes(seconds) || !Number.isSafeInteger(fps) || fps <= 0) throw fail('DURATION_UNSUPPORTED', 'Choose a supported 5, 8 or 10 second duration and catalog frame rate.');
  const duration = resolveVideoDuration(recipe, seconds, fps, { generateAudio: audioRequested });
  if (!duration.valid) throw fail('DURATION_UNSUPPORTED', 'The requested duration is outside this model and audio mode\'s frame bounds.');
  settings.fps = fps;
  settings.frames = duration.frames;
  return settings;
}
