// Cards made by hand: what they are made with now, what stops them, and what they are made of. (What is sent: shared/canvas-direct.js.)
import type { Board, Card, Kind, Role, Settings, Size, Song, Take, Wire } from '../../data/director-types.ts';
import { shownTake, takeShown } from '../../data/director-board.ts';
import type { ModelChoice } from '../../data/model-choices.ts';
import { beforeLarger, careFor, EDITORS, engineOf, fittingMaker, inputKey, kindOf, makerTrouble, MOST_PICTURES, rolesFor, VIDEO_MAKERS, videoSize, wireRole, wordsSent, wornIn } from '../../../shared/canvas-direct.js';
import { CANVAS_RECIPE_SETS, CANVAS_RECIPES } from '../../../shared/canvas-recipes.js';
import { faceAndBody, FACE_SIZE } from '../../../shared/canvas-direct-person.js';
import { ACE_REPAINT } from '../../../shared/music-engine-drafts.js';
import { SONG_MODELS, songAs, songRecipe, SOUND_MODEL, SPEECH } from '../../../shared/canvas-direct-sound.js';
import { spoken } from '../../../shared/spoken-lines.js';
import { choiceKind, choiceOf } from '../../../shared/model-choice.js';
import * as start from '../../../shared/canvas-direct-start.js';
import { modelTitle, openModelChooser } from '../../parts/model-chooser/chooser.ts';
import { t } from '../../../shared/i18n.js';
import '../../../shared/locales/canvas-direct.js';
import type { Desk } from './desk.ts';

export const say = (key: string, values?: Record<string, unknown>): string => t('canvasDirect.' + key, values);
export const SHAPES = start.SHAPES as unknown as Record<string, Size>, { MOST_LORAS } = start;
/** One part of an opened card, for the room there is: a rem as large as the canvas allows. */
export const unitOf = (width: number, height: number) => Math.min(40, Math.max(11.5, Math.min(width / 1920, height / 1080) * 16));

/** The kinds of card a person puts down, as the board keeps them. */
export type DirectKind = 'image' | 'video' | 'song' | 'voice' | 'sound' | 'person' | 'join';
export const DIRECT_KINDS = start.DIRECT_KINDS as Record<DirectKind, { kind: Kind; mode?: string }>;
export const isSound = (card: Card) => card.kind === 'audio';
/** What a new card starts with: the usual model, one size, and what is ticked from the start. */
export const startingCard = (kind: DirectKind, by: { prompt?: string; ratio?: string; recipeId?: string; nobody?: boolean } = {}) => start.startingCard(kind, by) as Partial<Card>;
/** A shape and a long side, as numbers the card's models take. */
export const sizeFor = (card: Card, shape: string, long: number) => start.sizeFor(card.kind, shape, long);
export const shapeOf = (settings: Settings) => start.shapeOf(settings);

/** The size it will come out in: as asked, or as the picture it changes (the models keep that one's shape). */
export function plannedSize(desk: Desk, card: Card): Size | null {
  const { settings } = card, kind = kindOf(card); if (kind === 'song') return [100, 74]; if (isSound(card)) return [100, 46]; if (card.kind === 'text') return [4, 5]; if (kind === 'person') return [FACE_SIZE.width, FACE_SIZE.height];
  if (kind === 'join') { const first = materials(desk.board!, card).find(row => row.role === 'clip')?.card; return first ? sizeSeen(desk, first) || plannedSize(desk, first) : null; }
  if (!settings) return null;
  if (card.kind === 'video') {
    const rows = materials(desk.board!, card), first = !settings.resize && (rows.find(row => ['start', 'from'].includes(row.role)) || VIDEO_MAKERS[makerOf(desk, card) as 'scail-2']?.follow && rows.find(row => row.card.kind !== 'video')), seen = first && (sizeSeen(desk, first.card) || plannedSize(desk, first.card));
    return videoSize(seen || [settings.width || 16, settings.height || 9], Math.max(settings.width || 1344, settings.height || 0)) as Size;
  }
  const base = materials(desk.board!, card).sort((a, b) => Number(b.role === 'base') - Number(a.role === 'base'))[0], from = takesSize(desk, card) && (settings.resize || !fromPictures(desk.board!, card)) ? null : desk.media(base?.card || card), part = base?.wire.view?.box;
  return from?.size ? part ? [from.size[0] * part[2], from.size[1] * part[3]] : from.size : settings.width && settings.height ? [settings.width, settings.height] : null;
}
const sizeSeen = (desk: Desk, card: Card) => { const shown = desk.media(card); return shown && (shown.size || card.size); };
/** Whether a size can be asked for at all. */
export const takesSize = (desk: Desk, card: Card) => !materials(desk.board!, card).length || Boolean(editorOf(card.settings)?.size);
/** Whether LoRAs can go in: with no picture, or one alone (a person with a body is two). */
export function takesLoras(desk: Desk, card: Card) { const rows = materials(desk.board!, card); return !rows.length || rows.length === 1 && Boolean(editorOf(card.settings)?.size) && !(rows[0].role === 'person' && bodyOf(desk, rows[0].card)); }

export type Material = { wire: Wire; card: Card; role: Role };
export const materials = (board: Board, card: Card): Material[] => board.wires.filter(wire => wire.to === card.id).map(wire => ({ wire, card: board.nodes.find(row => row.id === wire.from)!, role: wire.role! })).filter(row => row.card);
export const rolesOf = (from: Card, to: Card): Role[] => rolesFor(from, to) as Role[];
/** What one more of these would be there, with what is wired in already; none: it cannot go in. */
export const roleFor = (board: Board, from: Card, to: Card) => wireRole({ id: '' }, from, to, board.wires) as Role | null;
/** Whether one more of these can go in. */
export const goesIn = (board: Board, from: Card, to: Card) => Boolean(roleFor(board, from, to));
/** Something is wired in: another model makes it, from what is there. */
export const fromPictures = (board: Board, card: Card) => card.kind === 'image' && materials(board, card).length > 0;

const flat = (card: Card, settings: Settings) => ({ ...card, recipeId: settings.recipeId, modelName: settings.modelName || undefined, steps: settings.generation?.steps, cfg: settings.generation?.cfg, editEngine: engineOf(settings) });
/** The stretch of what a card shows that is used, in frames; none: all of it. */
export const useOf = (board: Board, card: Card) => shownTake(board, card.id)?.use || (board.takes?.[card.id]?.length ? undefined : card.use);
const rolesIn = (board: Board, card: Card) => materials(board, card).map(row => row.role);
/** The way a video card's model makes it with what is wired in; the first it has where none of them can. */
export function makerOf(desk: Desk, card: Card, settings = card.settings || {}): string {
  const roles = rolesIn(desk.board!, card), chosen = settings.videoModel || settings.modelName ? modelIn(desk, card, settings).choice?.recipes : settings.recipeId ? [settings.recipeId] : undefined;
  return fittingMaker(roles, chosen) || chosen?.find(id => id in VIDEO_MAKERS) || 'minimax-h3';
}
/** The model these values stand for, in the list for how the card is made. */
export function modelIn(desk: Desk, card: Card, settings = card.settings || {}, edits = fromPictures(desk.board!, card)) {
  const kind = card.kind === 'character' ? 'image' : choiceKind(card, edits);
  if (kindOf(card) === 'voice') return { kind, list: undefined, choice: null, name: speechName(settings.modelId) };
  const whole = desk.boards.models[kind], able = (row: ModelChoice) => kindOf(card) === 'sound' ? row.recipe === SOUND_MODEL.id : Boolean(row.recipe && row.recipe in SONG_MODELS.all), list = kind === 'music' && whole ? { ...whole, items: whole.items.filter(able), mine: whole.mine.filter(able) } : whole;
  // (A song ACE-Step 1.5 once made is told by its name; its card makes the next one with ACE Music.)
  const made = kind === 'music' && settings !== card.settings && settings.recipeId === ACE_REPAINT.id;
  const way = kind === 'video' && !settings.videoModel && !settings.modelName ? makerOf(desk, card, settings) : '';
  const own = kind === 'music' ? { ...card, recipeId: songRecipe(settings.recipeId), steps: settings.steps } : kind === 'video' ? { ...card, videoModel: settings.videoModel, modelName: settings.modelName } : flat(card, settings), choice: ModelChoice | null = list ? choiceOf(kind, own, [...list.mine, ...list.items], way) : null;
  return { kind, list, choice, name: made ? ACE_REPAINT.name : choice ? modelTitle(choice) : '' };
}
/** The model a voice card speaks with: the app's own, or one the person brought, named by its folder. */
const speechName = (id = '') => id.split(':')[1] || SPEECH.name;
/** Why the card's model cannot take what is wired in, in words, and the model that can. */
export function unfit(desk: Desk, card: Card): { why: string; fit: string; name: string } | null {
  if (card.kind !== 'video') return null;
  const roles = rolesIn(desk.board!, card), trouble = makerTrouble(makerOf(desk, card), roles) as { why: string; roles?: string[]; n?: number } | null; if (!trouble) return null;
  // (Which model was tried says little here: a last picture is taken only by one that takes no person, voice or movement.)
  if (roles.includes('end') && !fittingMaker(roles) && fittingMaker(roles.filter(role => role !== 'end'))) return { why: say('fit.end', { roles: [...new Set(roles)].filter(role => ['person', 'ref', 'speech', 'motion'].includes(role)).map(role => say('role.' + role)).join(', ') }), fit: '', name: '' };
  const fit = card.settings?.recipeId || card.settings?.modelName || card.settings?.videoModel ? fittingMaker(roles) : '', name = modelIn(desk, card).name;
  return { why: say('fit.' + trouble.why, { name, roles: (trouble.roles || []).map(role => say('role.' + role)).join(', '), n: trouble.n }), fit, name: fit ? modelIn(desk, card, { recipeId: fit }).name : '' };
}
/** The seed a card's values hold: a picture's stands among its own numbers. */
export const seedOf = (card: Card, settings: Settings = {}) => card.kind === 'image' ? settings.generation?.seed : settings.seed;
const withSeed = (card: Card, settings: Settings = {}, seed: number): Settings => card.kind === 'image' ? { ...settings, generation: { ...settings.generation, seed } } : { ...settings, seed };
const newSeed = () => Math.floor(Math.random() * 2147483647);
export const editorOf = (settings: Settings = {}) => (EDITORS as Record<string, { steps: number; paint?: boolean; size?: boolean; loras?: boolean; whole?: boolean }>)[engineOf(settings)];

/** Everything the card's words are made of now. */
function sending(desk: Desk, card: Card) {
  const rows = materials(desk.board!, card), roles = rows.map(row => row.role), named = (row: Material) => ({ as: row.role as string, name: row.card.title || '', worn: row.role === 'ref' ? wornIn(shownTake(desk.board!, row.card.id)?.settings?.prompt) : '' }), people = rows.filter(row => row.role === 'person');
  if (!['image', 'video'].includes(kindOf(card))) return { parts: [], roles };
  if (card.kind !== 'video') return { parts: [...rows.filter(row => row.role === 'base'), ...rows.filter(row => row.role !== 'base')].flatMap(row => [named(row), ...(row.role === 'person' && bodyOf(desk, row.card) ? [{ as: 'body', name: row.card.title || '' }] : [])]), roles };
  const maker = makerOf(desk, card), of = (...as: string[]) => rows.filter(row => as.includes(row.role)), { speakers } = spoken(card.settings?.prompt || '', people.map(row => row.card.title || '')), voiced = people.filter(row => hasVoice(desk, row.card)), own = card.care?.includes('voice') && !of('speech').length;
  const parts = maker !== 'fasth3-omni' ? [] : [...of('start', 'from').map(named), ...of('ref').map(named), ...people.flatMap(row => [named(row), ...(bodyOf(desk, row.card) ? [{ as: 'body', name: row.card.title || '' }] : [])]), ...of('motion').map(named),
    ...of('speech').map((_, at) => ({ as: 'speech', name: people[speakers[at]]?.card.title || '', who: at + 1 })), ...(own ? people.flatMap((row, who) => voiced.includes(row) && speakers.includes(who) ? [{ as: 'speech', name: row.card.title || '', who: speakers.indexOf(who) + 1 }] : []).slice(0, 3) : [])];
  return { parts, roles, maker, voices: voiced.length, people: people.map(row => row.card.title || '') };
}
export const wordsOf = (desk: Desk, card: Card) => wordsSent({ kind: card.kind, text: card.settings?.prompt, care: card.care, own: card.ownCare, ...sending(desk, card) });
/** What can be asked to be minded for this card as it is now. */
export function mindable(desk: Desk, card: Card) { const { roles, maker, voices, people } = sending(desk, card); return careFor(kindOf(card), { roles, maker, voices, lines: spoken(card.settings?.prompt || '', people).lines.length }) as { id: string; say: string }[]; }
/** More people who speak here have a voice of their own than a video takes. */
export function voicesOver(desk: Desk, card: Card) { if (kindOf(card) !== 'video' || !card.care?.includes('voice')) return false; const people = materials(desk.board!, card).filter(row => row.role === 'person'), { speakers } = spoken(card.settings?.prompt || '', people.map(row => row.card.title || '')); return speakers.filter(who => people[who] && hasVoice(desk, people[who].card)).length > 3; }
/** The upper body made for a person, and the voice kept with them. */
function bodyOf(desk: Desk, card: Card) {
  if (card.characterId) return faceAndBody(card.pictures).body?.assetId || '';
  const take = shownTake(desk.board!, card.id), body = take?.build ? take.bodies?.[take.build] : undefined; return body ? `${body.promptId}:${body.index}` : '';
}
export const hasVoice = (desk: Desk, card: Card) => Boolean(card.characterId && desk.boards.hasVoice(card.characterId));

/** The blanks a recipe leaves to be filled in. */
const BLANKS = [...CANVAS_RECIPES.map(row => row.prompt), ...CANVAS_RECIPE_SETS.map(row => row.video.prompt)].flatMap(row => row.match(/\[[^\]]+\]/g) || []);
/** Why it cannot be made now, in words; '' when nothing stops it. */
export function stopping(desk: Desk, card: Card) {
  const rows = materials(desk.board!, card), empty = rows.find(row => !desk.media(row.card)), { settings = {} } = card, model = modelIn(desk, card);
  const kind = kindOf(card), words = settings.prompt?.trim(), blank = BLANKS.find(row => words?.includes(row)); if (blank) return say('needBlank', { blank });
  if (kind === 'join') return rows.filter(row => row.role === 'clip' && desk.media(row.card)).length < 2 ? say('needClips') : '';
  if (kind === 'person') return words ? '' : say('needWho');
  if (kind === 'voice') { const from = rows[0]?.card; if (from?.kind === 'character' && !hasVoice(desk, from)) return say('noVoice', { name: nameOf(desk, from) }); if (from && from.kind !== 'character' && !desk.media(from)) return say('needInput', { name: nameOf(desk, from) }); return !words ? say('needSaid') : words.length > SPEECH.most ? say('saidMost', { n: SPEECH.most }) : ''; }
  if (empty) return say('needInput', { name: nameOf(desk, empty.card) });
  if (model.list && !model.choice) return say(settings.modelName || settings.videoModel ? 'gone' : 'noModel');
  if (kind === 'song' || kind === 'sound') return words ? '' : say(kind === 'song' ? 'needStyle' : 'needSound');
  if (card.kind === 'video') return unfit(desk, card)?.why || (settings.prompt?.trim() || VIDEO_MAKERS[makerOf(desk, card) as 'scail-2'].follow ? '' : say('needWords'));
  if (rows.length > MOST_PICTURES) return say('many', { n: MOST_PICTURES });
  if (rows.length && settings.loras?.length && !(rows.length === 1 && editorOf(settings)?.loras)) return say('noLora');
  return settings.prompt?.trim() ? '' : say('needWords');
}
/** A voice is wired in and nothing is written for it to say: the model would make words up. */
export const unsaid = (desk: Desk, card: Card) => kindOf(card) === 'video' && rolesIn(desk.board!, card).includes('speech') && Boolean(card.settings?.prompt?.trim()) && !spoken(card.settings!.prompt!).lines.length;
export const nameOf = (desk: Desk, card: Card) => card.title || (kindOf(card) in DIRECT_KINDS ? say('kind.' + kindOf(card)) : desk.view.titleOf(card));
/** What is known of the song a card brought in, its lines as they are written on the card; null before it was listened to. */
export function heardSong(desk: Desk, card: Card): Song | null {
  const song = desk.board!.songs?.[card.id]; return song && desk.view.holds(card) && song.key === desk.media(card)?.key ? songAs(song, card.settings?.lyrics) as Song | null : null;
}
/** What it shows was made from something that is no longer what is wired in. */
export function outOfDate(desk: Desk, card: Card) {
  const take = shownTake(desk.board!, card.id); if (!take?.inputs) return false;
  // (A picture or video that was only made larger is still the one this was made from; a film is joined of the larger one.)
  const mediaKey = (from: Card, role: string) => {
    const key = desk.media(from)?.key || '', small = joins ? undefined : beforeLarger(board.takes?.[from.id], shownTake(board, from.id)) as Take | undefined, was = small && takeShown(board, small).key || key;
    return was !== key && take.inputs!.some(row => row.role === role && row.key.startsWith(inputKey(role, was))) ? was : key;
  };
  // (A voice kept with a character changes only there.)
  const board = desk.board!, joins = kindOf(card) === 'join', key = ({ card: from, role, wire }: Material) => role === 'voice' && from.kind === 'character' ? take.inputs!.find(row => row.role === 'voice')?.key || '' : inputKey(role, mediaKey(from, role) + (from.kind === 'character' && bodyOf(desk, from) ? '+' + bodyOf(desk, from) : ''), joins ? undefined : useOf(desk.board!, from), wire.view);
  const now = materials(board, card).filter(row => !joins || desk.media(row.card)).map(row => `${row.role} ${key(row)}`).sort().join('|');
  return now !== take.inputs.map(row => `${row.role} ${row.key}`).sort().join('|');
}
/** Its words, when words alone make it. */
export const weavesWords = (desk: Desk, card: Card) => ['song', 'voice', 'sound', 'join'].includes(kindOf(card)) || materials(desk.board!, card).length ? '' : (card.settings?.prompt || '').replace(/\s+/g, ' ').trim().slice(0, 600);
/** The card and all that is made from it, in the order to make them again. */
export function onwards(board: Board, id: string) {
  const seen: string[] = [], walk = (at: string) => { if (seen.includes(at)) return; board.wires.filter(wire => wire.from === at).forEach(wire => walk(wire.to)); seen.push(at); };
  walk(id); return seen.reverse().filter(at => board.takes?.[at]?.length);
}
/** A take's values, as they are put back on its card. */
export const valuesOf = (take: Take): Partial<Card> => ({ settings: structuredClone(take.settings), care: [...take.care || []], ownCare: [...take.ownCare || []] });

/** The seed of what is shown is held, or let go. */
export function lockSeed(desk: Desk, card: Card) {
  if (card.lock) return desk.set(card, { lock: undefined });
  const take = shownTake(desk.board!, card.id); desk.set(card, { lock: true, settings: withSeed(card, card.settings, seedOf(card, take?.settings) ?? newSeed()) });
}
/** What is shown, again, with everything it was made with: something in it is then changed a little. */
export function changeALittle(desk: Desk, card: Card) { desk.set(card, { ...valuesOf(shownTake(desk.board!, card.id)!), lock: true }); desk.toast(say('lockSaid')); }

export function chooseModelFor(desk: Desk, card: Card, element: HTMLElement) {
  const { boards } = desk, board = boards.board!, { kind, list } = modelIn(desk, card), shown = desk.media(card), settings = card.settings ||= {};
  void openModelChooser({
    choices: boards.modelChoices, list, environmentId: board.environmentId, kind, signal: boards.signal, kept: () => void boards.readModels(), now: () => modelIn(desk, card).choice, values: { steps: kind !== 'image' ? settings.steps : settings.generation?.steps, cfg: settings.generation?.cfg },
    ...(kind === 'image' || kind === 'video' ? { loras: { source: (choice: ModelChoice) => boards.loraSource(() => [choice.file], () => card, choice), files: () => boards.loraFiles(kind), rows: settings.loras || [] } } : {}),
    from: { element, title: nameOf(desk, card), ratio: (settings.width || 1) / (settings.height || 1), picture: shown?.thumb },
    use: ({ choice, values, loras }) => {
      if (boards.board !== board) return;
      desk.setValues(card, start.choiceSettings(kind, choice, { values, settings, more: loras }) as Partial<Settings>);
    },
  });
}
