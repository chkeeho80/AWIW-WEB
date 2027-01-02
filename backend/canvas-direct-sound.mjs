// Songs, voices and sounds a person makes by hand on a canvas: what each card asks for, or why it cannot be made. The rules only;
// nothing is read or started here. (What is made of it: canvas-direct.mjs.)
import { fail } from './app-error.mjs';
import { statedTempo } from '../shared/music-duration.js';
import { REPAINT, SONG_MODELS, songRecipe, SOUND_MODEL, songLanguage, SPEECH } from '../shared/canvas-direct-sound.js';

const seeded = (card, seed) => card.lock && Number.isSafeInteger(card.settings?.seed) ? card.settings.seed : seed;
const noWords = () => fail(409, 'Write what this card should make.', 'canvas_no_words');

/** A song: its style and lyrics, as long as asked (ACE Music) or at most that long (YuE2, which ends a song itself). */
export function planSong(card, seed) {
  const settings = card.settings || {}, recipeId = songRecipe(settings.recipeId), model = SONG_MODELS.all[recipeId];
  if (!settings.prompt?.trim()) throw noWords(); if (!model) throw fail(409, 'The song model chosen on this card no longer exists. Choose another.', 'canvas_model_gone');
  const [least, most] = model.seconds, seconds = Math.min(most, Math.max(least, settings.seconds || 60)), own = { ...settings, recipeId, seconds, seed: seeded(card, seed), ...(recipeId === settings.recipeId || !settings.recipeId ? {} : { steps: undefined }) };
  return { way: 'song', settings: own, words: settings.prompt.trim(), longer: model.ends && settings.whenCut !== 'keep', body: songBody(own) };
}
const songBody = ({ recipeId, prompt, lyrics, seconds, seed, steps, bpm, keyscale, timesignature, language }) => ({ recipeId, style: prompt.trim(), lyrics: lyrics || '', maxDuration: seconds, seed, ...(steps ? { steps } : {}),
  ...(recipeId === REPAINT.recipe ? { ...(bpm ? { bpm } : {}), ...(keyscale ? { keyscale } : {}), ...(timesignature ? { timesignature } : {}), language } : {}) });
/** A stretch of a finished song sung anew, or more of it after its end: ACE-Step does both, whatever model made the song. */
export function planRepaint(take, { from, to, more }, seed) {
  const had = take.settings, whole = take.seconds, [least, most] = REPAINT.seconds; if (!(whole > 0)) throw fail(409, 'How long this song is could not be read.', 'canvas_nothing_made');
  const begin = more ? Math.max(0, whole - REPAINT.lead) : from, end = more ? whole + Math.min(more, most - REPAINT.lead) : to;
  if (!(end - begin >= least && end - begin <= most + .01)) throw fail(409, `Between ${least} and ${most} seconds can be sung again at a time.`, 'canvas_length');
  return { way: 'song', settings: { ...had, seed }, words: had.prompt, longer: false, of: take.id, did: more ? 'longer' : 'part',
    body: { ...songBody({ ...had, bpm: had.bpm || statedTempo(had.prompt || ''), recipeId: REPAINT.recipe, steps: had.recipeId === REPAINT.recipe ? had.steps : undefined, seconds: more ? end : whole, seed, language: had.language || songLanguage(had.lyrics) }), taskType: 'repaint', repaintingStart: begin, repaintingEnd: end } };
}
export function planSound(card, seed) {
  const settings = card.settings || {}, [least, most] = SOUND_MODEL.seconds; if (!settings.prompt?.trim()) throw noWords();
  const own = { ...settings, seconds: Math.min(most, Math.max(least, settings.seconds || 10)), seed: seeded(card, seed) };
  return { way: 'sound', settings: own, words: own.prompt.trim(), body: { recipeId: SOUND_MODEL.id, style: own.prompt.trim(), maxDuration: own.seconds, seed: own.seed, ...(own.steps ? { steps: own.steps } : {}) } };
}
/** Words said aloud as the direction tells: in the voice of what is wired in, in a kept one, or in a new one. */
export function planSpeech(card, inputs, seed) {
  const settings = card.settings || {}, text = settings.prompt?.trim(), direction = settings.direction?.trim() || '', heard = inputs.find(row => row.role === 'voice');
  if (!text) throw noWords(); if (text.length > SPEECH.most) throw fail(409, `A voice card says at most ${SPEECH.most} characters at a time.`, 'canvas_length');
  const own = { ...settings, modelId: settings.modelId || SPEECH.id, seed: seeded(card, seed) };
  return { way: 'speech', settings: own, words: text, heard, kept: heard ? '' : settings.voiceId || '',
    body: { modelId: own.modelId, ...(settings.lora ? { lora: settings.lora } : {}), text, direction, seed: own.seed } };
}
