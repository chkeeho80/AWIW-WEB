// Songs, voices and sounds a person makes by hand on a canvas: what each card asks for, or why it cannot be made. The rules only;
// nothing is read or started here. (What is made of it: canvas-direct.mjs.)
import { fail } from './app-error.mjs';
import { REPAINT, SONG_MODELS, SOUND_MODEL, songLanguage, SPEECH, SPEECH_MOST, VOICE_COPIER } from '../shared/canvas-direct-sound.js';

const seeded = (card, seed) => card.lock && Number.isSafeInteger(card.settings?.seed) ? card.settings.seed : seed;
const noWords = () => fail(409, 'Write what this card should make.', 'canvas_no_words');

/** A song: its style and lyrics, as long as asked (ACE-Step) or at most that long (YuE2, which ends a song itself). */
export function planSong(card, seed) {
  const settings = card.settings || {}, recipeId = settings.recipeId || SONG_MODELS.usual, model = SONG_MODELS.all[recipeId], lyrics = settings.lyrics || '';
  if (!settings.prompt?.trim()) throw noWords(); if (!model) throw fail(409, 'The song model chosen on this card no longer exists. Choose another.', 'canvas_model_gone');
  const [least, most] = model.seconds, seconds = Math.min(most, Math.max(least, settings.seconds || 60)), own = { ...settings, recipeId, seconds, seed: seeded(card, seed), ...(model.score ? { language: settings.language || songLanguage(lyrics) } : {}) };
  return { way: 'song', settings: own, words: settings.prompt.trim(), longer: model.ends && settings.whenCut !== 'keep', body: songBody(own) };
}
const songBody = ({ recipeId, prompt, lyrics, seconds, seed, steps, bpm, keyscale, timesignature, language }) => ({ recipeId, style: prompt.trim(), lyrics: lyrics || '', maxDuration: seconds, seed, ...(steps ? { steps } : {}),
  ...(SONG_MODELS.all[recipeId].score ? { ...(bpm ? { bpm } : {}), ...(keyscale ? { keyscale } : {}), ...(timesignature ? { timesignature } : {}), language } : {}) });
/** A stretch of a finished song sung anew, or more of it after its end: ACE-Step does both, whatever model made the song. */
export function planRepaint(take, { from, to, more }, seed) {
  const had = take.settings, whole = take.seconds, [least, most] = REPAINT.seconds; if (!(whole > 0)) throw fail(409, 'How long this song is could not be read.', 'canvas_nothing_made');
  const begin = more ? Math.max(0, whole - REPAINT.lead) : from, end = more ? whole + Math.min(more, most - REPAINT.lead) : to;
  if (!(end - begin >= least && end - begin <= most + .01)) throw fail(409, `Between ${least} and ${most} seconds can be sung again at a time.`, 'canvas_length');
  return { way: 'song', settings: { ...had, seed }, words: had.prompt, longer: false, of: take.id, did: more ? 'longer' : 'part',
    body: { ...songBody({ ...had, recipeId: REPAINT.recipe, steps: had.recipeId === REPAINT.recipe ? had.steps : undefined, seconds: more ? end : whole, seed, language: had.language || songLanguage(had.lyrics) }), taskType: 'repaint', repaintingStart: begin, repaintingEnd: end } };
}
export function planSound(card, seed) {
  const settings = card.settings || {}, [least, most] = SOUND_MODEL.seconds; if (!settings.prompt?.trim()) throw noWords();
  const own = { ...settings, seconds: Math.min(most, Math.max(least, settings.seconds || 10)), seed: seeded(card, seed) };
  return { way: 'sound', settings: own, words: own.prompt.trim(), body: { recipeId: SOUND_MODEL.id, style: own.prompt.trim(), maxDuration: own.seconds, seed: own.seed, ...(own.steps ? { steps: own.steps } : {}) } };
}
/** Words said aloud: by one of a model's own speakers, or as a recording sounds — one wired in, or one the app brings. */
export function planSpeech(card, inputs, seed) {
  const settings = card.settings || {}, text = settings.prompt?.trim(), heard = inputs.find(row => row.role === 'voice'), modelId = heard ? VOICE_COPIER : settings.modelId || SPEECH.usual, model = SPEECH.all[modelId];
  if (!text) throw noWords(); if (!model) throw fail(409, 'The voice model chosen on this card no longer exists. Choose another.', 'canvas_model_gone');
  if (text.length > SPEECH_MOST) throw fail(409, `A voice card says at most ${SPEECH_MOST} characters at a time.`, 'canvas_length');
  const own = { ...settings, modelId, seed: seeded(card, seed) };
  return { way: 'speech', settings: own, words: text, heard, preset: model.copies && !heard ? settings.voiceId || SPEECH.recorded : '',
    body: { modelId, text, language: settings.language || 'Auto', seed: own.seed, ...(model.copies ? {} : { voice: settings.speaker || SPEECH.speaker, ...(model.mood && settings.instruction?.trim() ? { instruction: settings.instruction.trim().slice(0, 500) } : {}) }) } };
}
