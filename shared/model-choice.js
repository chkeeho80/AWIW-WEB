// Which model a thing is made with, chosen once and meant the same everywhere: on a canvas card, in Create, and by the AI tools.
// A choice (backend/model-choices.mjs lists them) is a model file, a model a person saved with its values, or one of the ways a
// picture is changed. What it puts on a canvas card, and which choice a card stands for, is written here only.

import { OFFICIAL_PRESETS } from '../resources/awiw-comfy-nodes/web/_awiw_core/official_presets.js';

/** How a model of one family is made, by the folder the library keeps it in and its family there: as the makers' presets say. */
export const FAMILY_RECIPES = Object.freeze(Object.fromEntries(['checkpoints', 'diffusion'].map(group => [group,
  Object.freeze(Object.fromEntries(OFFICIAL_PRESETS.filter(row => row.group === group).flatMap(row => (row.folders || []).map(family => [family, row.id]))))])));
export const PICTURE_RECIPE = 'krea2-turbo', SONG_RECIPE = 'yue2', SOUND_RECIPE = 'stable-audio-3-sfx';
/** The way a video is made in, as a card writes it, and its model's recipe. */
export const VIDEO_WAYS = Object.freeze({ 'fasth3-omni': 'reference', 'minimax-h3': 'image' });

const same = (a, b) => String(a || '').replaceAll('\\', '/').toLowerCase() === String(b || '').replaceAll('\\', '/').toLowerCase();
/** What a list a card is chosen from is called: a picture made from other pictures has its own.
 * @returns {'edit'|'image'|'music'|'video'} */
export const choiceKind = (card, pictures) => card.kind === 'image' ? pictures ? 'edit' : 'image' : card.kind === 'audio' ? 'music' : 'video';

/** One entry of a list by its id, or by its name when only one is called so. */
export function findChoice(list, wanted) {
  if (!wanted) return null;
  const all = [...list.items, ...list.mine], named = all.filter(row => row.name.toLowerCase() === String(wanted).trim().toLowerCase());
  return all.find(row => same(row.id, wanted)) || (named.length === 1 ? named[0] : null);
}

/** A list as an AI reads it: what can be used, each called by its name, or by its id where a name is shared. */
export function choiceNames(list) {
  const all = [...list.items, ...list.mine];
  return all.filter(row => !row.why && row.name).map(row => ({ model: all.filter(other => other.name.toLowerCase() === row.name.toLowerCase()).length === 1 ? row.name : row.id,
    ...(row.family ? { family: row.family } : {}), ...(row.preset ? { saved: true } : {}), ...(row.steps ? { steps: row.steps } : {}), ...(row.cfg !== undefined ? { cfg: row.cfg } : {}),
    ...(row.recipes?.length === 1 ? { madeFrom: VIDEO_WAYS[row.recipes[0]] === 'reference' ? 'a starting picture or reference pictures' : 'words, or a starting and a last picture' } : {}) }));
}

/** What a kept picture model brings besides its numbers and LoRAs: its sampler and scheduler, and its own text encoders and VAE. */
export function choicePicked({ preset, sampler, scheduler, files } = {}) {
  const all = preset ? { ...(sampler ? { sampler } : {}), ...(scheduler ? { scheduler } : {}), ...files } : {};
  return Object.keys(all).length ? all : undefined;
}

/** The fields a choice puts on a canvas card; undefined takes a field off. Values are kept only where they are not the model's own. */
export function choiceFields(kind, choice, values = {}) {
  if (kind === 'edit') return { editEngine: choice.engine || undefined };
  const own = key => Number.isFinite(values[key]) && values[key] !== choice[key] ? values[key] : undefined;
  // (A model saved with its values gives a picture or a song all of them; a video card names the saved model itself.)
  const kept = key => choice.preset && Number.isFinite(choice[key]) ? values[key] ?? choice[key] : own(key);
  if (kind === 'music') return choice.recipe === SOUND_RECIPE ? { mode: 'sound', recipeId: undefined, steps: kept('steps') }
    : { mode: 'music', recipeId: choice.recipe === SONG_RECIPE ? undefined : choice.recipe, steps: kept('steps') };
  if (kind === 'video') return { videoModel: choice.preset || undefined, modelName: choice.preset || choice.standard ? undefined : choice.file,
    via: choice.recipes.length === 1 ? VIDEO_WAYS[choice.recipes[0]] : undefined, steps: own('steps') };
  return { recipeId: choice.recipe, modelName: choice.standard ? undefined : choice.file, steps: kept('steps'), cfg: kept('cfg'), picked: choicePicked(choice),
    ...(choice.loras?.length ? { loras: choice.loras.map(row => ({ name: row.name, strength: row.strengthModel ?? 1 })) } : {}) };
}

/** The choice a card stands for; one saved with exactly the card's values is shown under its own name. `way` is the recipe its wiring calls for, where the card says nothing itself. */
export function choiceOf(kind, card, choices, way = '') {
  if (kind === 'edit') return choices.find(row => (row.engine || '') === (card.editEngine || '')) || null;
  const by = card.picked || card, kept = row => row.preset && row.steps === card.steps && row.cfg === card.cfg && ['sampler', 'scheduler'].every(key => !row[key] || !by[key] || row[key] === by[key]);
  if (kind === 'music') { const recipe = card.mode === 'sound' ? SOUND_RECIPE : card.recipeId || SONG_RECIPE, made = choices.filter(row => row.recipe === recipe); return made.find(kept) || made.find(row => !row.preset) || null; }
  if (kind === 'video') return choices.find(row => card.videoModel ? row.preset === card.videoModel : !row.preset && (card.modelName ? same(row.file, card.modelName) : row.standard && row.recipes.includes(way))) || null;
  const recipe = card.recipeId || PICTURE_RECIPE, usual = choices.find(row => row.standard && row.recipe === recipe);
  const made = choices.filter(row => (row.recipe === recipe || row.why === 'unknown-family') && (card.modelName ? same(row.file, card.modelName) : row.standard || row.preset && usual && same(row.file, usual.file)));
  return made.find(kept) || made.find(row => !row.preset) || null;
}
