// Which model makes a card: what it is made with now, and the chooser it is changed in (ui/parts/model-chooser).
import type { Card } from '../../data/director-types.ts';
import type { ChoiceKind, ModelChoice } from '../../data/model-choices.ts';
import { choiceFields, choiceKind, choiceOf } from '../../../shared/model-choice.js';
import { modelTitle, openModelChooser } from '../../parts/model-chooser/chooser.ts';
import type { ModelAnswer } from '../../parts/model-chooser/chooser.ts';
import type { Desk } from './desk.ts';
import { fileStem } from './form.ts';

export const MOST_LORAS = 8;
const OMNI = 'fasth3-omni', H3 = 'minimax-h3';
export const makesVideo = (card: Card) => card.kind === 'video' && !['join', 'motion'].includes(card.mode || '');
/** A card that a model makes: not one that only holds a file, a joined film, a movement taken over, or a spoken line. */
export const hasModel = (desk: Desk, card: Card) => !desk.view.holds(card) && (card.kind === 'image' || makesVideo(card) || card.kind === 'audio' && ['music', 'sound'].includes(card.mode || ''));

/** The way a video is made in where its card names none, and the one the server will really use. */
function videoWays(desk: Desk, card: Card) {
  const ins = desk.view.inputs(card), seen = (kinds: string[]) => ins.filter(row => kinds.includes(row.kind) && desk.media(row)).length;
  const stills = seen(['image', 'video']), pictures = seen(['image', 'character']), spoken = ins.some(row => row.kind === 'audio' && row.mode !== 'music');
  const wired = !stills && !pictures || card.start !== false && (stills === 1 || card.ends && stills === 2) && !spoken ? H3 : OMNI;
  const real = !stills && !pictures ? H3 : card.via === 'reference' ? OMNI : card.via === 'image' ? stills && !spoken ? H3 : OMNI : wired;
  return { named: card.via === 'reference' ? OMNI : card.via === 'image' ? H3 : wired, real };
}
const kindOf = (desk: Desk, card: Card): ChoiceKind => choiceKind(card, desk.view.inputs(card).some(row => ['image', 'character'].includes(row.kind) && desk.media(row)));

/** What a card is made with: its entry in the list, its name, and a word on what is wrong with it. */
export function modelOf(desk: Desk, card: Card) {
  const kind = kindOf(desk, card), list = desk.boards.models[kind], ways = kind === 'video' ? videoWays(desk, card) : null;
  const choice: ModelChoice | null = list ? choiceOf(kind, card, [...list.mine, ...list.items], ways?.named) : null;
  const note = !list || kind === 'edit' ? '' : !choice ? card.kind === 'image' && !card.modelName ? 'checkpointNeeded' : 'modelGone' : card.via === 'image' && ways?.real === OMNI ? 'videoModelNeedsStart' : '';
  return { kind, choice, note, name: choice ? modelTitle(choice) : card.modelName ? fileStem(card.modelName) : list ? '—' : '…' };
}

/** Opens the chooser over the card; what is chosen goes onto every picked card made the same way. */
export function chooseModel(desk: Desk, card: Card, element: HTMLElement) {
  const { boards } = desk, { kind } = modelOf(desk, card), shown = desk.media(card), board = boards.board!, cards = () => desk.picked.has(card.id) ? desk.pickedCards.filter(row => hasModel(desk, row) && kindOf(desk, row) === kind) : [card];
  const use = ({ choice, values, loras }: ModelAnswer) => {
    if (boards.board !== board) return;
    for (const row of cards()) {
      const fields = choiceFields(kind, choice, values) as Partial<Card>, own = fields.loras || row.loras || [], more = loras.filter(name => !own.some(lora => lora.name === name)).map(name => ({ name, strength: 1 }));
      desk.set(row, { ...fields, ...(more.length ? { loras: [...own, ...more].slice(0, MOST_LORAS) } : {}) });
    }
  };
  void openModelChooser({
    choices: boards.modelChoices, list: boards.models[kind], environmentId: board.environmentId, kind, signal: boards.signal, use, kept: () => void boards.readModels(),
    now: list => choiceOf(kind, card, [...list.mine, ...list.items], kind === 'video' ? videoWays(desk, card).named : ''), values: { steps: card.steps, cfg: card.cfg },
    ...(kind === 'image' || kind === 'video' ? { loras: { source: choice => boards.loraSource(() => [choice.file], () => card, choice), files: () => boards.loraFiles(kind), rows: card.loras || [] } } : {}),
    from: { element, title: desk.view.titleOf(card), ratio: card.kind === 'audio' ? 1.5 : 1 / desk.shape(card), picture: shown && shown.kind !== 'audio' ? shown.thumb || shown.url : undefined },
  });
}
