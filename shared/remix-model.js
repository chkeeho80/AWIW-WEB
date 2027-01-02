// Which image model draws a remix: the one the person chose, else the best of those on this PC at one odd idea.
import { findChoice } from './model-choice.js';

/** Where the choice is kept (shared/app-choices.js): the id of an entry of the list of image models, and for a model of an unknown family
 *  the way the person said it is made. */
export const REMIX_MODEL = 'awiw.remix.model';
const AS = ' as ';
const BEST = ['krea2-turbo', 'z-image-turbo', 'moss-image-sft'];

/** What is kept for a choice of the chooser.
 * @param {{ items: any[] }} list @param {{ id: string, recipe?: string }} choice */
export const keptModel = (list, { id, recipe }) => list.items.find(row => row.id === id)?.why === 'unknown-family' ? id + AS + recipe : id;

/** @param {{ items: any[], mine: any[], recipes?: any[] }} list @param {string} [chosen] What was kept, an id of the list, or a name only one of it has. */
export function remixModel(list, chosen) {
  const ready = list.items.filter(row => !row.why), [id, way] = String(chosen || '').split(AS), mine = findChoice(list, chosen) || findChoice(list, id), told = mine?.why === 'unknown-family' && list.recipes?.find(row => row.id === way);
  if (told) { const { id: recipe, name, ...own } = told; return { ...mine, ...own, recipe, why: '' }; }
  return mine && !mine.why ? mine : BEST.map(recipe => ready.find(row => row.standard && row.recipe === recipe)).find(Boolean) || ready.find(row => row.standard) || ready[0] || null;
}
