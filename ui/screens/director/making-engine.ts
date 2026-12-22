// Which model makes a card: the one list a person chooses from, and what the server will really use with it.
import type { Card } from '../../data/director-types.ts';
import type { Desk } from './desk.ts';
import { fileStem } from './form.ts';
import type { Choice } from './form.ts';

const OMNI = 'fasth3-omni', H3 = 'minimax-h3';
const WAYS: Record<string, Card['via']> = { [OMNI]: 'reference', [H3]: 'image' };
const RECIPE_BASES: Record<string, string> = {
  'krea2-turbo': 'Krea 2', 'qwen-image': 'Qwen Image', 'qwen-image-2.1': 'Qwen Image', 'flux1-dev': 'FLUX.1', 'flux3-image-klein': 'FLUX.3',
  'anima-base-v1': 'Anima', 'z-image-base': 'Z-Image', 'z-image-turbo': 'Z-Image Turbo',
};
export const makesVideo = (card: Card) => card.kind === 'video' && !['join', 'motion'].includes(card.mode || '');
/** The recipe a picture made from words uses; the first one stands for a list that has not come yet. */
export const recipeOf = (desk: Desk, card: Card) => desk.boards.recipes.find(row => row.id === (card.recipeId || 'krea2-turbo'));

/**
 * FastH3 Omni makes a video from references, MiniMax H3 carries on from a start picture (or from words alone). The person's own
 * models are each in the list once, by name: one saved for both ways is made the way the wiring calls for.
 */
export function videoEngine(desk: Desk, card: Card) {
  const { videoModels } = desk.boards, ins = desk.view.inputs(card), seen = (kinds: string[]) => ins.filter(row => kinds.includes(row.kind) && desk.media(row)).length;
  const stills = seen(['image', 'video']), pictures = seen(['image', 'character']), spoken = ins.some(row => row.kind === 'audio' && row.mode !== 'music');
  const wired = !stills && !pictures || card.start !== false && (stills === 1 || card.ends && stills === 2) && !spoken ? H3 : OMNI;
  // What the server will really use with the way written on the card.
  const real = !stills && !pictures ? H3 : card.via === 'reference' ? OMNI : card.via === 'image' ? stills && !spoken ? H3 : OMNI : wired;
  const now = card.videoModel ? 'own:' + card.videoModel : 'way:' + (card.via === 'reference' ? OMNI : card.via === 'image' ? H3 : wired);
  const choices: Choice[] = [['way:' + OMNI, 'FastH3 Omni'], ['way:' + H3, 'MiniMax H3'], ...videoModels.map((row): Choice => ['own:' + row.id, row.name])];
  if (!choices.some(([value]) => value === now)) choices.unshift([now, '—']);
  const note = card.videoModel && !videoModels.some(row => row.id === card.videoModel) ? 'videoModelGone' : card.via === 'image' && real === OMNI ? 'videoModelNeedsStart' : '';
  return { now, choices, note };
}
/** The chosen video model goes onto every picked video card at once. */
export function chooseVideoEngine(desk: Desk, value: string) {
  const [kind, id] = [value.slice(0, 3), value.slice(4)], own = kind === 'own' ? desk.boards.videoModels.find(row => row.id === id) : undefined;
  if (!own && !WAYS[id]) return desk.paint();
  const ways = own?.recipes.filter(row => WAYS[row]);
  for (const card of desk.pickedCards.filter(makesVideo)) desk.set(card, { videoModel: own?.id, via: !own ? WAYS[id] : ways?.length === 1 ? WAYS[ways[0]] : undefined });
}
/** The model whose LoRAs come first in the picker. */
export function loraModel(desk: Desk, card: Card) {
  if (card.kind === 'video') return { name: desk.boards.videoModels.find(row => row.id === card.videoModel)?.name || 'MiniMax H3', base: 'MiniMax H3', files: [] };
  if (card.modelName) return { name: fileStem(card.modelName), base: '', files: [card.modelName] };
  const recipe = recipeOf(desk, card);
  return { name: recipe?.name || 'Krea2 Turbo', base: RECIPE_BASES[recipe?.id || 'krea2-turbo'] || '', files: [] };
}
