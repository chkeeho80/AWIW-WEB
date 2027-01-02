// Which image model draws a remix: the one the person chose, or one drawn by lot from the several they chose; else the best of those on
// this PC at one odd idea.
import { findChoice } from './model-choice.js';

/** Where the choice is kept (shared/app-choices.js): the id of an entry of the list of image models, and for a model of an unknown family
 *  the way the person said it is made. Several stand on a line each. */
export const REMIX_MODEL = 'awiw.remix.model';
const AS = ' as ', LINE = '\n';
const BEST = ['krea2-turbo', 'z-image-turbo', 'moss-image-sft'];

/** What is kept for the choices of the chooser.
 * @param {{ items: any[] }} list @param {{ id: string, recipe?: string }[]} choices */
export const keptModels = (list, choices) => choices.map(({ id, recipe }) => list.items.find(row => row.id === id)?.why === 'unknown-family' ? id + AS + recipe : id).join(LINE);

/** The models one is drawn from by lot: those chosen that can be used now, and without any the best one here. None when nothing is ready.
 * @param {{ items: any[], mine: any[], recipes?: any[] }} list @param {string | string[]} [chosen] What was kept, or ids and names of the list. */
export function remixModels(list, chosen = '') {
  const rows = (Array.isArray(chosen) ? chosen : chosen.split(LINE)).map(one => usable(list, one)).filter(Boolean), ready = list.items.filter(row => !row.why);
  const best = BEST.map(recipe => ready.find(row => row.standard && row.recipe === recipe)).find(Boolean) || ready.find(row => row.standard) || ready[0];
  return rows.length ? rows.filter((row, at) => rows.findIndex(({ id }) => id === row.id) === at) : best ? [best] : [];
}
function usable(list, chosen) {
  const [id, way] = chosen.split(AS), mine = findChoice(list, chosen) || findChoice(list, id), told = mine?.why === 'unknown-family' && list.recipes?.find(row => row.id === way);
  if (told) { const { id: recipe, name, ...own } = told; return { ...mine, ...own, recipe, why: '' }; }
  return mine && !mine.why ? mine : null;
}
