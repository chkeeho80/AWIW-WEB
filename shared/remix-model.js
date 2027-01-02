// Which image model draws a remix: the one the person chose, else the best of those on this PC at one odd idea.
import { findChoice } from './model-choice.js';

/** Where the choice is kept (shared/app-choices.js): the id of an entry of the list of image models. */
export const REMIX_MODEL = 'awiw.remix.model';
const BEST = ['krea2-turbo', 'z-image-turbo', 'moss-image-sft'];

/** @param {{ items: any[], mine: any[] }} list @param {string} [chosen] An id of the list, or a name only one of it has. */
export function remixModel(list, chosen) {
  const ready = list.items.filter(row => !row.why), mine = findChoice(list, chosen);
  return mine && !mine.why ? mine : BEST.map(recipe => ready.find(row => row.standard && row.recipe === recipe)).find(Boolean) || ready.find(row => row.standard) || ready[0] || null;
}
